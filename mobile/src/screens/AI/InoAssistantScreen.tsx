import React, { useState, useRef, useEffect } from "react";
import {
  View,
  Text,
  Image,
  TouchableOpacity,
  TextInput,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  StatusBar,
  ScrollView,
  Animated,
  Alert,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation, useRoute, RouteProp } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { RootStackParamList } from "../../navigation/types";
import ApiClient from "../../api/client";
import * as Speech from "expo-speech";
import { useAudioPlayer, useAudioPlayerStatus } from "expo-audio";
import * as FileSystem from "expo-file-system/legacy";
import * as Haptics from "expo-haptics";
import InoVoiceModal from "../../components/InoVoiceModal";

// Exact words/phrases checked against the normalized text
const FOUL_WORDS = [
  // Filipino — single words
  "putangina","putang ina","puta","gago","gaga","bobo","boba","tanga","ulol","pakyu","punyeta","inutil",
  "leche","letse","pisti","lintik","hindot","kantot","jakol","tite","puke","bilat","pepe",
  "tarantado","hunghang","hayop","bwisit","putcha","pota","yawa","bogo","tang ina","tangina",
  "tang ina mo","putang ina mo","gago ka","tanga ka","ulol ka","bobo ka",
  // English
  "fuck","shit","asshole","bitch","bastard","cunt","dick","pussy","cock",
  "motherfucker","nigger","faggot","retard",
];

function containsFoulWord(text: string): boolean {
  // Normalize: lowercase, collapse whitespace
  const lower = text.toLowerCase().trim().replace(/\s+/g, " ");
  // Also check with all spaces removed (catches "t a n g i n a", "Tang ina" → "tangina")
  const noSpaces = lower.replace(/\s/g, "");

  return FOUL_WORDS.some((word) => {
    // Phrase match in normal text
    if (lower.includes(word)) return true;
    // Match the space-stripped word against space-stripped input
    const wordNoSpaces = word.replace(/\s/g, "");
    if (noSpaces.includes(wordNoSpaces)) return true;
    return false;
  });
}

const BRAND_GREEN = "#194132";
const SOFT_BG = "#f0f7f4";
const USER_BUBBLE = "#194132";
const USER_TEXT = "#ffffff";
const BOT_BUBBLE = "#ffffff";
const BOT_TEXT = "#1a1a2e";

type RouteProps = RouteProp<RootStackParamList, "InoAssistant">;

type Message = {
  id: string;
  role: "user" | "assistant";
  text: string;
};

// ─── Animated typing dots ────────────────────────────────────────────────────
const TypingDots = () => {
  const anim1 = useRef(new Animated.Value(0)).current;
  const anim2 = useRef(new Animated.Value(0)).current;
  const anim3 = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const make = (anim: Animated.Value, delay: number) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(delay),
          Animated.timing(anim, { toValue: 1, duration: 280, useNativeDriver: true }),
          Animated.timing(anim, { toValue: 0, duration: 280, useNativeDriver: true }),
          Animated.delay(Math.max(0, 560 - delay)),
        ])
      );

    const a1 = make(anim1, 0);
    const a2 = make(anim2, 140);
    const a3 = make(anim3, 280);
    a1.start(); a2.start(); a3.start();
    return () => { a1.stop(); a2.stop(); a3.stop(); };
  }, []);

  const dot = (anim: Animated.Value) => ({
    width: 7, height: 7, borderRadius: 3.5,
    backgroundColor: "#2d6a4f", marginHorizontal: 2,
    opacity: anim,
    transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [0, -5] }) }],
  });

  return (
    <View style={{ flexDirection: "row", alignItems: "center", paddingVertical: 3 }}>
      <Animated.View style={dot(anim1)} />
      <Animated.View style={dot(anim2)} />
      <Animated.View style={dot(anim3)} />
    </View>
  );
};

// ─── Main Screen ─────────────────────────────────────────────────────────────
const InoAssistantScreen = () => {
  const navigation = useNavigation();
  const { params } = useRoute<RouteProps>();
  const {
    name,
    food_image,
    currentStep = 0,
    instructions = [],
    matched_ingredients = [],
    missing_ingredients = [],
    ingredients = [],
    servings,
  } = params ?? {};

  const [messages, setMessages] = useState<Message[]>([
    {
      id: "0",
      role: "assistant",
      text: name
        ? `Hi! I'm Ino 👋 I can see you're on Step ${currentStep + 1} of ${instructions.length} for ${name}. Ask me anything — I'm here to help!`
        : "Hi! I'm Ino, your AI cooking assistant. Ask me anything about cooking, recipes, or ingredients!",
    },
  ]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [ttsEnabled, setTtsEnabled] = useState(true);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [voiceOpen, setVoiceOpen] = useState(false);

  const flatListRef = useRef<FlatList>(null);
  const ttsPlayer = useAudioPlayer(null);
  const ttsStatus = useAudioPlayerStatus(ttsPlayer);

  // Quick reply chips — contextual
  const quickReplies = [
    ...(missing_ingredients.length > 0 ? [{ id: "missing", label: "What am I missing?" }] : []),
    { id: "tip", label: "Give me a tip 💡" },
    { id: "sub", label: "Can I substitute?" },
    { id: "time", label: "How long for this?" },
    { id: "explain", label: "Explain this step" },
  ];

  // ── Clear speaking indicator when audio finishes ───────────────────────────
  useEffect(() => {
    if (ttsStatus.didJustFinish) {
      setSpeakingId(null);
    }
  }, [ttsStatus.didJustFinish]);

  // ── Cleanup on unmount ─────────────────────────────────────────────────────
  useEffect(() => {
    return () => { stopTts(); };
  }, []);

  // ── Auto-scroll ────────────────────────────────────────────────────────────
  useEffect(() => {
    if (messages.length > 0) {
      setTimeout(() => flatListRef.current?.scrollToEnd({ animated: true }), 100);
    }
  }, [messages]);

  // ── TTS ────────────────────────────────────────────────────────────────────
  const stopTts = () => {
    try { ttsPlayer.pause(); ttsPlayer.seekTo(0); } catch {}
    Speech.stop();
    setSpeakingId(null);
  };

  const speakWithElevenLabs = async (text: string, messageId?: string) => {
    stopTts();
    if (messageId) setSpeakingId(messageId);
    try {
      const response = await ApiClient.post<{ audio: string; error?: string }>("/ino/speak", { text });
      const base64 = response.data.audio;
      if (!base64) throw new Error("Empty audio");

      const uri = `${FileSystem.cacheDirectory}ino_tts_${Date.now()}.mp3`;
      await FileSystem.writeAsStringAsync(uri, base64, { encoding: "base64" });

      ttsPlayer.replace({ uri });
      ttsPlayer.play();
    } catch {
      setSpeakingId(null);
      Speech.speak(text, { language: "en-US", pitch: 1.05, rate: 0.92 });
    }
  };

  const toggleTts = () => {
    if (ttsEnabled) stopTts();
    setTtsEnabled((v) => !v);
    Haptics.selectionAsync();
  };

  // ── Send message ───────────────────────────────────────────────────────────
  const sendMessage = async (override?: string) => {
    const text = (override ?? input).trim();
    if (!text || isLoading) return;

    if (containsFoulWord(text)) {
      Alert.alert("Inappropriate Language", "Please keep the conversation respectful.");
      return;
    }

    stopTts();
    if (!override) setInput("");

    const userMsg: Message = { id: Date.now().toString(), role: "user", text };
    setMessages((prev) => [...prev, userMsg]);
    setIsLoading(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

    try {
      const ingredientDetails = (ingredients || [])
        .map((ing) => `${ing.name}: ${ing.amount} ${ing.unit}`.trim())
        .join(", ");

      const response = await ApiClient.post<{ reply: string }>("/ino/chat", {
        message: text,
        history: messages.slice(-10),
        context: {
          recipeName: name,
          currentStep,
          totalSteps: instructions.length,
          stepText: instructions[currentStep] ?? "",
          ingredients: ingredientDetails || matched_ingredients.join(", "),
          haveIngredients: matched_ingredients,
          needIngredients: missing_ingredients,
          servings: servings ?? 4,
        },
      });

      const reply = response.data.reply || "Sorry, I couldn't get a response. Try again!";
      const replyId = (Date.now() + 1).toString();
      setMessages((prev) => [
        ...prev,
        { id: replyId, role: "assistant", text: reply },
      ]);

      // Auto-play voice for every Ino reply
      if (ttsEnabled) {
        speakWithElevenLabs(reply, replyId);
      }
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: (Date.now() + 1).toString(),
          role: "assistant",
          text: "Connection error. Check your internet and try again.",
        },
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  // ── Quick reply tap ────────────────────────────────────────────────────────
  const handleChip = (label: string) => {
    Haptics.selectionAsync();
    sendMessage(label);
  };

  // ── Render helpers ─────────────────────────────────────────────────────────
  const renderFormatted = (text: string, color: string) => {
    const parts = text.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g);
    return (
      <Text style={{ fontSize: 16, color, lineHeight: 24 }}>
        {parts.map((part, i) => {
          if (part.startsWith("**") && part.endsWith("**"))
            return <Text key={i} style={{ fontWeight: "700", color }}>{part.slice(2, -2)}</Text>;
          if (part.startsWith("*") && part.endsWith("*"))
            return <Text key={i} style={{ fontStyle: "italic", color }}>{part.slice(1, -1)}</Text>;
          return <Text key={i}>{part}</Text>;
        })}
      </Text>
    );
  };

  const renderMessage = ({ item }: { item: Message }) => {
    const isUser = item.role === "user";
    const isSpeaking = speakingId === item.id;
    return (
      <View
        style={{
          flexDirection: "row",
          justifyContent: isUser ? "flex-end" : "flex-start",
          marginBottom: 12,
          paddingHorizontal: 16,
          alignItems: "flex-end",
          gap: 8,
        }}
      >
        {!isUser && (
          <Image
            source={require("../../../assets/images/ino.png")}
            style={{ width: 36, height: 36 }}
            resizeMode="contain"
          />
        )}

        <TouchableOpacity
          activeOpacity={isUser ? 1 : 0.8}
          onPress={!isUser ? () => speakWithElevenLabs(item.text, item.id) : undefined}
          style={{
            maxWidth: "75%",
            backgroundColor: isUser ? USER_BUBBLE : BOT_BUBBLE,
            borderRadius: 20,
            borderBottomLeftRadius: isUser ? 20 : 5,
            borderBottomRightRadius: isUser ? 5 : 20,
            paddingHorizontal: 16,
            paddingVertical: 13,
            shadowColor: isUser ? BRAND_GREEN : "#000",
            shadowOpacity: isUser ? 0.22 : 0.07,
            shadowOffset: { width: 0, height: 2 },
            shadowRadius: 8,
            elevation: isUser ? 4 : 2,
          }}
        >
          {renderFormatted(item.text, isUser ? USER_TEXT : BOT_TEXT)}
          {!isUser && isSpeaking && (
            <View style={{ marginTop: 7, flexDirection: "row", alignItems: "center", gap: 4 }}>
              <Ionicons name="volume-high" size={13} color={BRAND_GREEN} />
              <Text style={{ fontSize: 11, color: BRAND_GREEN, fontWeight: "600" }}>Speaking...</Text>
            </View>
          )}
        </TouchableOpacity>

        {isUser && <View style={{ width: 36 }} />}
      </View>
    );
  };

  const stepLabel = `Step ${currentStep + 1} of ${instructions.length}`;

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: SOFT_BG }}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      keyboardVerticalOffset={0}
    >
      <StatusBar barStyle="light-content" backgroundColor={BRAND_GREEN} />

      {/* ── Header ── */}
      <SafeAreaView style={{ backgroundColor: BRAND_GREEN }} edges={["top"]}>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            paddingHorizontal: 16,
            paddingVertical: 12,
          }}
        >
          <TouchableOpacity
            onPress={() => { stopTts(); navigation.goBack(); }}
            style={{
              width: 36, height: 36, borderRadius: 18,
              backgroundColor: "rgba(255,255,255,0.15)",
              alignItems: "center", justifyContent: "center",
              marginRight: 10,
            }}
          >
            <Ionicons name="chevron-back" size={22} color="#fff" />
          </TouchableOpacity>

          <Image
            source={require("../../../assets/images/ino.png")}
            style={{ width: 48, height: 48, marginRight: 10 }}
            resizeMode="contain"
          />

          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 18, fontWeight: "800", color: "#fff", letterSpacing: 0.2 }}>
              Ino
            </Text>
            <Text style={{ fontSize: 13, color: "rgba(255,255,255,0.75)", marginTop: 1 }}>
              Cooking Assistant · {stepLabel}
            </Text>
          </View>

          {/* Voice Mode */}
          <TouchableOpacity
            onPress={() => { stopTts(); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); setVoiceOpen(true); }}
            style={{
              width: 40, height: 40, borderRadius: 20,
              backgroundColor: "rgba(0,180,255,0.18)",
              alignItems: "center", justifyContent: "center",
              borderWidth: 1.5,
              borderColor: "rgba(0,180,255,0.45)",
              marginRight: 6,
            }}
          >
            <Ionicons name="mic" size={20} color="#38bdf8" />
          </TouchableOpacity>

          {/* TTS Toggle */}
          <TouchableOpacity
            onPress={toggleTts}
            style={{
              width: 40, height: 40, borderRadius: 20,
              backgroundColor: ttsEnabled ? "rgba(255,255,255,0.22)" : "rgba(255,255,255,0.1)",
              alignItems: "center", justifyContent: "center",
              borderWidth: ttsEnabled ? 1.5 : 0,
              borderColor: "rgba(255,255,255,0.45)",
            }}
          >
            <Ionicons
              name={ttsEnabled ? "volume-high" : "volume-mute-outline"}
              size={20}
              color="#fff"
            />
          </TouchableOpacity>
        </View>
      </SafeAreaView>

      {/* ── Recipe context card ── */}
      {(food_image || name) && (
        <View
          style={{
            marginHorizontal: 16, marginTop: 14,
            backgroundColor: "#fff", borderRadius: 18, overflow: "hidden",
            shadowColor: "#000", shadowOpacity: 0.08,
            shadowOffset: { width: 0, height: 3 }, shadowRadius: 10, elevation: 4,
          }}
        >
          {food_image && (
            <Image source={{ uri: food_image }} style={{ width: "100%", height: 130 }} resizeMode="cover" />
          )}
          <View style={{ padding: 14 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 5 }}>
              <View
                style={{
                  backgroundColor: "#e8f5ee", borderRadius: 6,
                  paddingHorizontal: 8, paddingVertical: 2,
                }}
              >
                <Text style={{ fontSize: 12, fontWeight: "700", color: BRAND_GREEN }}>
                  {stepLabel}
                </Text>
              </View>
            </View>
            <Text style={{ fontSize: 17, fontWeight: "800", color: BRAND_GREEN, marginBottom: 4 }}>
              {name}
            </Text>
            <Text style={{ fontSize: 14, color: "#6b7280", lineHeight: 20 }} numberOfLines={3}>
              {instructions[currentStep] ?? ""}
            </Text>
          </View>
        </View>
      )}

      {/* ── Chat + Input ── */}
      <View style={{ flex: 1 }}>
        <FlatList
          ref={flatListRef}
          data={messages}
          keyExtractor={(item) => item.id}
          renderItem={renderMessage}
          style={{ flex: 1, marginTop: 14 }}
          contentContainerStyle={{ paddingBottom: 6 }}
          showsVerticalScrollIndicator={false}
          ListFooterComponent={
            isLoading ? (
              <View
                style={{
                  flexDirection: "row", alignItems: "flex-end",
                  paddingHorizontal: 16, paddingBottom: 8, gap: 8,
                }}
              >
                <Image
                  source={require("../../../assets/images/ino.png")}
                  style={{ width: 36, height: 36 }}
                  resizeMode="contain"
                />
                <View
                  style={{
                    backgroundColor: "#fff", borderRadius: 20, borderBottomLeftRadius: 5,
                    paddingHorizontal: 18, paddingVertical: 13,
                    shadowColor: "#000", shadowOpacity: 0.07,
                    shadowOffset: { width: 0, height: 2 }, shadowRadius: 8, elevation: 2,
                  }}
                >
                  <TypingDots />
                </View>
              </View>
            ) : null
          }
        />

        {/* ── Quick reply chips ── */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: 14, paddingVertical: 8, gap: 8 }}
          style={{ flexGrow: 0 }}
        >
          {quickReplies.map((chip) => (
            <TouchableOpacity
              key={chip.id}
              onPress={() => handleChip(chip.label)}
              disabled={isLoading}
              style={{
                backgroundColor: "#fff",
                borderRadius: 20,
                paddingHorizontal: 14,
                paddingVertical: 9,
                borderWidth: 1.5,
                borderColor: isLoading ? "#e5e7eb" : "#b7ddc9",
                shadowColor: "#000",
                shadowOpacity: 0.05,
                shadowOffset: { width: 0, height: 1 },
                shadowRadius: 3,
                elevation: 1,
              }}
            >
              <Text
                style={{
                  fontSize: 14,
                  fontWeight: "600",
                  color: isLoading ? "#9ca3af" : BRAND_GREEN,
                }}
              >
                {chip.label}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        {/* ── Input bar ── */}
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            marginHorizontal: 14,
            marginBottom: Platform.OS === "ios" ? 14 : 16,
            marginTop: 2,
            backgroundColor: "#fff",
            borderRadius: 30,
            paddingHorizontal: 12,
            paddingVertical: 8,
            gap: 8,
            shadowColor: "#000",
            shadowOpacity: 0.08,
            shadowOffset: { width: 0, height: -1 },
            shadowRadius: 10,
            elevation: 6,
            borderWidth: 1,
            borderColor: "#e5e7eb",
          }}
        >
          <TextInput
            style={{
              flex: 1,
              fontSize: 16,
              color: "#111827",
              maxHeight: 110,
              paddingTop: 0,
              paddingBottom: 0,
            }}
            placeholder="Ask Ino anything..."
            placeholderTextColor="#b0b8c1"
            value={input}
            onChangeText={setInput}
            onSubmitEditing={() => sendMessage()}
            returnKeyType="send"
            multiline
          />

          <TouchableOpacity
            onPress={() => sendMessage()}
            disabled={!input.trim() || isLoading}
            style={{
              width: 42, height: 42, borderRadius: 21,
              backgroundColor: input.trim() && !isLoading ? BRAND_GREEN : "#e5e7eb",
              alignItems: "center",
              justifyContent: "center",
              shadowColor: BRAND_GREEN,
              shadowOpacity: input.trim() && !isLoading ? 0.3 : 0,
              shadowOffset: { width: 0, height: 3 },
              shadowRadius: 6,
              elevation: input.trim() && !isLoading ? 4 : 0,
            }}
          >
            <Ionicons
              name="send"
              size={18}
              color={input.trim() && !isLoading ? "#fff" : "#9ca3af"}
              style={{ marginLeft: 2 }}
            />
          </TouchableOpacity>
        </View>
      </View>

      {/* ── Voice Mode ── */}
      <InoVoiceModal
        visible={voiceOpen}
        onClose={() => setVoiceOpen(false)}
        recipeName={name}
        currentStep={currentStep}
        totalSteps={instructions.length}
        instructions={instructions}
        matchedIngredients={matched_ingredients}
        missingIngredients={missing_ingredients}
        servings={servings}
        history={messages}
      />
    </KeyboardAvoidingView>
  );
};

export default InoAssistantScreen;

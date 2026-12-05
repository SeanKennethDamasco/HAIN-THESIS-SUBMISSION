import React, { useState, useRef, useEffect } from "react";
import {
  View,
  TouchableOpacity,
  TextInput,
  FlatList,
  Platform,
  StatusBar,
  ScrollView,
  Animated,
} from "react-native";
import KeyboardAvoidingView from "../../components/KeyboardAvoidingView";
import Image from "../../components/CachedImage";
import Text from "../../components/Text";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation, useRoute, RouteProp, useIsFocused } from "@react-navigation/native";
import InoMascot, { InoMascotHandle } from "../../components/mascot/InoMascot";
import { INO_FEATURES } from "../../config/inoFeatures";
import { Ionicons } from "@expo/vector-icons";
import { RootStackParamList } from "../../navigation/types";
import ApiClient from "../../api/client";
import * as Speech from "expo-speech";
import { stripEmojiForSpeech } from "../../utils/validation";
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from "expo-audio";
import * as FileSystem from "expo-file-system/legacy";
import * as Haptics from "expo-haptics";
import InoVoiceModal from "../../components/InoVoiceModal";
import { handlePlanLimitError } from "../../utils/planUpsell";
import { containsBlockedSubstring as containsFoulWord } from "../../constants/blockedWords";
import { hainAlert } from "../../components/hainAlert";
import { LinearGradient } from "expo-linear-gradient";
import * as Clipboard from "expo-clipboard";
import InoText from "../../components/InoText";
import { plainInoText } from "../../utils/inoText";
import { useAuthStore } from "../../store/authStore";
import AiDisclaimer from "../../components/AiDisclaimer";

const BRAND_GREEN = "#194132";
const MINT = "#2d6a4f";
const INK = "#111827";
const MUTED = "#6b7280";
const LINE = "#e7ece9";

type RouteProps = RouteProp<RootStackParamList, "InoAssistant">;

/** A HAIN library recipe Ino based its answer on (from /ino/chat). */
export type InoRecipe = {
  recipe_id: string;
  name: string;
  cuisine: string | null;
  region: string | null;
  food_image: string | null;
  cooking_time: string;
  servings: number;
  have: string[];
  missing: string[];
  ingredients: Array<{ name: string; amount: number | string; unit: string }>;
};

type Message = {
  id: string;
  role: "user" | "assistant";
  text: string;
  /** Recipes from HAIN's library behind this reply (RAG), shown as cards. */
  recipes?: InoRecipe[];
  /** HAIN had nothing that fit, so Ino answered from its own knowledge. */
  fromKnowledge?: boolean;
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

  const isCooking = !!name && instructions.length > 0;
  const user = useAuthStore((s) => s.user);
  const firstName =
    user?.first_name?.trim() || user?.display_name?.split(" ")[0] || user?.username || "";

  // Suggestion chips — contextual (cooking a recipe vs. opened from the feed)
  type Chip = { id: string; label: string; icon: React.ComponentProps<typeof Ionicons>["name"]; color: string };
  const quickReplies: Chip[] = isCooking
    ? [
        ...(missing_ingredients.length > 0
          ? [{ id: "missing", label: "What am I missing?", icon: "cart-outline" as const, color: "#dc2626" }]
          : []),
        { id: "explain", label: "Explain this step", icon: "book-outline", color: "#7c3aed" },
        { id: "tip", label: "Give me a tip", icon: "bulb-outline", color: "#d97706" },
        { id: "sub", label: "Can I substitute?", icon: "swap-horizontal-outline", color: "#2563eb" },
        { id: "time", label: "How long for this?", icon: "timer-outline", color: "#ea580c" },
      ]
    : [
        { id: "cook", label: "What can I cook today?", icon: "restaurant-outline", color: "#16a34a" },
        { id: "tip", label: "Give me a cooking tip", icon: "bulb-outline", color: "#d97706" },
        { id: "sub", label: "Ingredient substitutes", icon: "swap-horizontal-outline", color: "#2563eb" },
        { id: "healthy", label: "Healthy meal ideas", icon: "leaf-outline", color: "#059669" },
        { id: "budget", label: "Budget-friendly ulam", icon: "wallet-outline", color: "#7c3aed" },
      ];
  const hasConversation = messages.some((m) => m.role === "user");

  // ── Continue the saved chat for this recipe ────────────────────────────────
  // The server saves every exchange; earlier messages go before today's
  // greeting (and anything typed while they load). Ino's memory then includes
  // them too, since history is sent from `messages`.
  useEffect(() => {
    let cancelled = false;
    ApiClient.get<{ messages: { role: "user" | "assistant"; text: string }[] }>("/ino/history", {
      params: name ? { recipe: name } : {},
    })
      .then((response) => {
        const saved = response.data?.messages ?? [];
        if (cancelled || saved.length === 0) return;
        setMessages((prev) => [
          ...saved.map((m, i) => ({ id: `saved-${i}`, role: m.role, text: m.text })),
          ...prev,
        ]);
      })
      .catch(() => {
        // Offline or not available — start a fresh chat, as before.
      });
    return () => {
      cancelled = true;
    };
  }, [name]);

  // ── Clear speaking indicator when audio finishes ───────────────────────────
  useEffect(() => {
    if (ttsStatus.didJustFinish) {
      setSpeakingId(null);
    }
  }, [ttsStatus.didJustFinish]);

  // ── Cleanup on unmount ─────────────────────────────────────────────────────
  useEffect(() => {
    return () => {
      // useAudioPlayer releases the player on unmount — don't touch it then.
      playerReleasedRef.current = true;
      Speech.stop();
    };
  }, []);

  // ── Auto-scroll ────────────────────────────────────────────────────────────
  useEffect(() => {
    if (messages.length > 0) {
      setTimeout(() => flatListRef.current?.scrollToEnd({ animated: true }), 100);
    }
  }, [messages]);

  // ── TTS ────────────────────────────────────────────────────────────────────
  // The player can already be released (e.g. while leaving the screen), so
  // both the sync pause and the async seek must swallow their errors.
  const playerReleasedRef = useRef(false);
  const stopTts = () => {
    if (!playerReleasedRef.current) {
      try { ttsPlayer.pause(); } catch {}
      try { Promise.resolve(ttsPlayer.seekTo(0)).catch(() => {}); } catch {}
    }
    Speech.stop();
    setSpeakingId(null);
  };

  const speakWithElevenLabs = async (text: string, messageId?: string) => {
    stopTts();
    if (messageId) setSpeakingId(messageId);
    // iPhone: play even when the ring/silent switch is on silent — otherwise
    // iOS mutes Ino without any error (applies to the fallback voice too).
    await setAudioModeAsync({
      allowsRecording: false,
      playsInSilentMode: true,
      shouldPlayInBackground: false,
    }).catch(() => {});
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
      Speech.speak(stripEmojiForSpeech(text), { language: "en-US", pitch: 1.05, rate: 0.92 });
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
      hainAlert("Inappropriate Language", "Please keep the conversation respectful.");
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

      const response = await ApiClient.post<{ reply: string; recipes?: InoRecipe[]; fromKnowledge?: boolean }>("/ino/chat", {
        message: text,
        history: messages.slice(-20),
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
        {
          id: replyId,
          role: "assistant",
          text: reply,
          recipes: response.data.recipes ?? [],
          fromKnowledge: !!response.data.fromKnowledge,
        },
      ]);

      // Auto-play voice for every Ino reply
      if (ttsEnabled) {
        speakWithElevenLabs(reply, replyId);
      }
    } catch (error: any) {
      const limitHit = !!error?.response?.data?.limit_reached;
      setMessages((prev) => [
        ...prev,
        {
          id: (Date.now() + 1).toString(),
          role: "assistant",
          text: limitHit
            ? "That's all your Ino prompts for today. They reset at midnight, or upgrade to keep chatting now."
            : "Connection error. Check your internet and try again.",
        },
      ]);
      if (limitHit) handlePlanLimitError(error);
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
  const renderFormatted = (text: string, color: string, size = 15.5) => (
    <InoText text={text} style={{ fontSize: size, color, lineHeight: size * 1.55 }} boldStyle={{ color }} />
  );

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const copyMessage = async (item: Message) => {
    await Clipboard.setStringAsync(item.role === "user" ? item.text : plainInoText(item.text)).catch(() => {});
    Haptics.selectionAsync();
    setCopiedId(item.id);
    setTimeout(() => setCopiedId((id) => (id === item.id ? null : id)), 1500);
  };

  const ActionPill = ({
    icon,
    label,
    onPress,
    active,
  }: {
    icon: React.ComponentProps<typeof Ionicons>["name"];
    label: string;
    onPress: () => void;
    active?: boolean;
  }) => (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityLabel={label}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 5,
        paddingHorizontal: 11,
        paddingVertical: 6,
        borderRadius: 999,
        backgroundColor: active ? "#EEF8F5" : "#fff",
        borderWidth: 1,
        borderColor: active ? "#c6e0d4" : LINE,
      }}
    >
      <Ionicons name={icon} size={14} color={active ? BRAND_GREEN : MUTED} />
      <Text style={{ fontSize: 12, fontWeight: "600", color: active ? BRAND_GREEN : MUTED }}>{label}</Text>
    </TouchableOpacity>
  );

  // Opens a HAIN recipe Ino suggested (the full recipe loads by its id).
  const openRecipe = (r: InoRecipe) =>
    (navigation as any).navigate("SuggestionDetail", {
      recipeId: r.recipe_id,
      name: r.name,
      description: "",
      food_image: r.food_image ?? undefined,
      cooking_time: r.cooking_time,
      servings: r.servings || 4,
      region: r.region ?? r.cuisine ?? "",
      matched_ingredients: r.have,
      missing_ingredients: r.missing,
      ingredients: r.ingredients ?? [],
      instructions: [],
    });

  // The HAIN recipes behind an answer — tap to open.
  const renderRecipeCards = (recipes: InoRecipe[]) => (
    <View style={{ marginTop: 12 }}>
      <Text style={{ fontSize: 11.5, fontWeight: "700", color: MUTED, letterSpacing: 0.6, marginBottom: 8 }}>
        FROM HAIN'S RECIPES
      </Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingRight: 8 }}>
        {recipes.map((r) => (
          <TouchableOpacity
            key={r.recipe_id}
            activeOpacity={0.85}
            onPress={() => openRecipe(r)}
            accessibilityLabel={`Open ${r.name}`}
            style={{ width: 168, borderRadius: 16, borderWidth: 1, borderColor: LINE, backgroundColor: "#fff", overflow: "hidden" }}
          >
            {r.food_image ? (
              <Image source={{ uri: r.food_image }} style={{ width: "100%", height: 92 }} contentFit="cover" />
            ) : (
              <View style={{ height: 92, alignItems: "center", justifyContent: "center", backgroundColor: "#f3f6f4" }}>
                <Ionicons name="restaurant-outline" size={26} color="#9ca3af" />
              </View>
            )}
            <View style={{ padding: 10 }}>
              <Text numberOfLines={2} style={{ fontSize: 13.5, fontWeight: "700", color: INK, minHeight: 36 }}>
                {r.name}
              </Text>
              <Text numberOfLines={1} style={{ fontSize: 11.5, color: MUTED, marginTop: 4 }}>
                {r.have.length > 0
                  ? `Uses ${r.have.length} of your ingredients`
                  : [r.cuisine, r.cooking_time].filter(Boolean).join(" · ")}
              </Text>
            </View>
          </TouchableOpacity>
        ))}
      </ScrollView>
    </View>
  );

  const renderMessage = ({ item, index }: { item: Message; index: number }) => {
    // The greeting is replaced by the welcome screen.
    if (index === 0 && item.role === "assistant") return null;
    const isUser = item.role === "user";

    if (isUser) {
      return (
        <View style={{ alignItems: "flex-end", paddingHorizontal: 18, marginBottom: 18 }}>
          <View
            style={{
              maxWidth: "82%",
              backgroundColor: "#fff",
              borderRadius: 18,
              borderTopRightRadius: 6,
              paddingHorizontal: 15,
              paddingVertical: 11,
              borderWidth: 1,
              borderColor: LINE,
              shadowColor: "#0b1f17",
              shadowOpacity: 0.05,
              shadowOffset: { width: 0, height: 2 },
              shadowRadius: 8,
              elevation: 1,
            }}
          >
            {renderFormatted(item.text, INK, 15)}
          </View>
        </View>
      );
    }

    const isSpeaking = speakingId === item.id;
    return (
      <View style={{ paddingHorizontal: 18, marginBottom: 22 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 8 }}>
          <View
            style={{
              width: 26, height: 26, borderRadius: 13, backgroundColor: "#EEF8F5",
              alignItems: "center", justifyContent: "center",
            }}
          >
            <Image source={require("../../../assets/images/ino.png")} style={{ width: 20, height: 20 }} contentFit="contain" />
          </View>
          <Text style={{ fontSize: 14, fontWeight: "700", color: INK }}>Ino</Text>
          {isSpeaking && (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 4, marginLeft: 2 }}>
              <Ionicons name="volume-high" size={13} color={MINT} />
              <Text style={{ fontSize: 11.5, color: MINT, fontWeight: "600" }}>Speaking…</Text>
            </View>
          )}
        </View>
        {renderFormatted(item.text, "#1f2937")}
        {!!item.recipes?.length && renderRecipeCards(item.recipes)}
        {item.fromKnowledge && (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 5, marginTop: 10 }}>
            <Ionicons name="sparkles-outline" size={13} color={MUTED} />
            <Text style={{ fontSize: 12, color: MUTED }}>From Ino's own cooking knowledge — not in HAIN's recipes yet</Text>
          </View>
        )}
        <View style={{ flexDirection: "row", gap: 8, marginTop: 12 }}>
          <ActionPill
            icon={copiedId === item.id ? "checkmark" : "copy-outline"}
            label={copiedId === item.id ? "Copied" : "Copy"}
            active={copiedId === item.id}
            onPress={() => copyMessage(item)}
          />
          <ActionPill
            icon={isSpeaking ? "stop-circle-outline" : "volume-medium-outline"}
            label={isSpeaking ? "Stop" : "Listen"}
            active={isSpeaking}
            onPress={() => (isSpeaking ? stopTts() : speakWithElevenLabs(item.text, item.id))}
          />
        </View>
      </View>
    );
  };

  // ── Live Ino on the welcome screen (INO_FEATURES.inChat) ──────────────────
  const isFocused = useIsFocused();
  const chatIno = useRef<InoMascotHandle>(null);
  useEffect(() => {
    if (!INO_FEATURES.inChat || !isFocused) return;
    // Wave hello (no bubble: the greeting text right below already says hi).
    const t = setTimeout(() => chatIno.current?.play("greeting"), 450);
    return () => clearTimeout(t);
  }, [isFocused]);

  // ── Breathing glow behind Ino on the welcome screen ───────────────────────
  const orbPulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(orbPulse, { toValue: 1, duration: 1800, useNativeDriver: true }),
        Animated.timing(orbPulse, { toValue: 0, duration: 1800, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [orbPulse]);

  const welcome = (
    <View style={{ alignItems: "center", paddingHorizontal: 24, paddingTop: 28, paddingBottom: 12 }}>
      <View style={{ width: 150, height: 150, alignItems: "center", justifyContent: "center" }}>
        <Animated.View
          style={{
            position: "absolute",
            width: 150, height: 150, borderRadius: 75,
            backgroundColor: "#bfe3d1",
            opacity: orbPulse.interpolate({ inputRange: [0, 1], outputRange: [0.35, 0.7] }),
            transform: [{ scale: orbPulse.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1.06] }) }],
          }}
        />
        <LinearGradient
          colors={["#e8f6ee", "#9fd4b9", "#2d6a4f"]}
          start={{ x: 0.2, y: 0.1 }}
          end={{ x: 0.9, y: 1 }}
          style={{
            width: 118, height: 118, borderRadius: 59,
            alignItems: "center", justifyContent: "center",
            shadowColor: MINT, shadowOpacity: 0.35, shadowRadius: 18, shadowOffset: { width: 0, height: 10 },
            elevation: 8,
          }}
        >
          {INO_FEATURES.inChat ? (
            // Chef hat pokes out of the orb a little.
            <View style={{ marginTop: -18 }}>
              <InoMascot
                ref={chatIno}
                size={104}
                active={isFocused}
                sleepAfterMs={0}
                tapMessages={["Ask me anything!", "What are we cooking?", "Kain tayo!", "I'm all ears!"]}
              />
            </View>
          ) : (
            <Image source={require("../../../assets/images/ino.png")} style={{ width: 78, height: 78 }} contentFit="contain" />
          )}
        </LinearGradient>
      </View>

      <Text
        style={{
          marginTop: 22, fontSize: 25, lineHeight: 33, fontWeight: "700",
          color: INK, textAlign: "center",
        }}
      >
        {firstName ? `Hi ${firstName}, how can I help you today?` : "Hi! How can I help you today?"}
      </Text>
      <Text style={{ marginTop: 8, fontSize: 14, lineHeight: 21, color: MUTED, textAlign: "center" }}>
        {isCooking
          ? `You're on step ${currentStep + 1} of ${instructions.length} for ${name}. Ask me anything.`
          : "Ask me about recipes, ingredients or what to cook — type or just talk."}
      </Text>

      <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 9, marginTop: 22 }}>
        {quickReplies.map((chip) => (
          <TouchableOpacity
            key={chip.id}
            onPress={() => handleChip(chip.label)}
            disabled={isLoading}
            activeOpacity={0.8}
            style={{
              flexDirection: "row", alignItems: "center", gap: 7,
              backgroundColor: "#fff", borderRadius: 999,
              paddingHorizontal: 14, paddingVertical: 9,
              borderWidth: 1, borderColor: LINE,
              shadowColor: "#0b1f17", shadowOpacity: 0.05, shadowRadius: 6, shadowOffset: { width: 0, height: 2 },
              elevation: 1,
            }}
          >
            <Ionicons name={chip.icon} size={16} color={chip.color} />
            <Text style={{ fontSize: 13.5, fontWeight: "600", color: "#374151" }}>{chip.label}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );

  const canSend = !!input.trim() && !isLoading;

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <StatusBar barStyle="dark-content" backgroundColor="#e6f2ec" />
      <LinearGradient
        colors={["#e2f1e9", "#f3f9f6", "#ffffff"]}
        locations={[0, 0.35, 1]}
        style={{ flex: 1 }}
      >
        <SafeAreaView style={{ flex: 1 }} edges={["top", "bottom"]}>
          {/* ── Header ── */}
          <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingTop: 6, paddingBottom: 8 }}>
            <TouchableOpacity
              onPress={() => { stopTts(); navigation.goBack(); }}
              accessibilityLabel="Back"
              style={headerButton}
            >
              <Ionicons name="chevron-back" size={20} color={INK} />
            </TouchableOpacity>

            <View style={{ flex: 1, alignItems: "center", paddingHorizontal: 8 }}>
              <Text style={{ fontSize: 17, fontWeight: "700", color: INK }}>Ino</Text>
              <Text style={{ fontSize: 12, color: MUTED, marginTop: 1 }} numberOfLines={1}>
                {isCooking ? "Cooking assistant" : "AI cooking assistant"}
              </Text>
            </View>

            <TouchableOpacity
              onPress={toggleTts}
              accessibilityLabel={ttsEnabled ? "Turn off voice replies" : "Turn on voice replies"}
              style={headerButton}
            >
              <Ionicons
                name={ttsEnabled ? "volume-high-outline" : "volume-mute-outline"}
                size={19}
                color={ttsEnabled ? BRAND_GREEN : "#9ca3af"}
              />
            </TouchableOpacity>
          </View>

          {/* ── Now cooking (cooking mode) ── */}
          {isCooking && hasConversation && (
            <View style={nowCooking.card}>
              <View style={nowCooking.thumb}>
                {food_image ? (
                  <Image source={{ uri: food_image }} style={{ width: "100%", height: "100%" }} contentFit="cover" />
                ) : (
                  <Ionicons name="restaurant-outline" size={18} color={BRAND_GREEN} />
                )}
              </View>
              <View style={nowCooking.body}>
                <Text style={nowCooking.title} numberOfLines={1}>{name}</Text>
                <Text style={nowCooking.step} numberOfLines={1}>
                  <Text style={{ fontWeight: "700", color: BRAND_GREEN }}>Step {currentStep + 1}</Text>
                  {instructions[currentStep] ? `  ·  ${instructions[currentStep]}` : ""}
                </Text>
                {/* Progress through the recipe's steps */}
                <View style={nowCooking.segments}>
                  {instructions.map((_, i) => (
                    <View
                      key={i}
                      style={[
                        nowCooking.segment,
                        { backgroundColor: i <= currentStep ? BRAND_GREEN : "rgba(25,65,50,0.15)" },
                      ]}
                    />
                  ))}
                </View>
              </View>
            </View>
          )}

          {/* ── Conversation ── */}
          <FlatList
            ref={flatListRef}
            data={messages}
            keyExtractor={(item) => item.id}
            renderItem={renderMessage}
            style={{ flex: 1 }}
            contentContainerStyle={{ paddingTop: 8, paddingBottom: 8, flexGrow: 1 }}
            ListHeaderComponent={hasConversation ? null : welcome}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            ListFooterComponent={
              isLoading ? (
                <View style={{ paddingHorizontal: 18, marginBottom: 16, alignItems: "flex-start" }}>
                  <View
                    style={{
                      flexDirection: "row", alignItems: "center", gap: 8,
                      backgroundColor: "#fff", borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8,
                      borderWidth: 1, borderColor: LINE,
                    }}
                  >
                    <TypingDots />
                    <Text style={{ fontSize: 13, color: MUTED, fontWeight: "600" }}>Thinking…</Text>
                  </View>
                </View>
              ) : null
            }
          />

          {/* ── Quick chips once the chat has started ── */}
          {hasConversation && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 8, gap: 8 }}
              style={{ flexGrow: 0 }}
            >
              {quickReplies.map((chip) => (
                <TouchableOpacity
                  key={chip.id}
                  onPress={() => handleChip(chip.label)}
                  disabled={isLoading}
                  activeOpacity={0.8}
                  style={{
                    flexDirection: "row", alignItems: "center", gap: 6,
                    backgroundColor: "#fff", borderRadius: 999,
                    paddingHorizontal: 12, paddingVertical: 7,
                    borderWidth: 1, borderColor: LINE, opacity: isLoading ? 0.5 : 1,
                  }}
                >
                  <Ionicons name={chip.icon} size={14} color={chip.color} />
                  <Text style={{ fontSize: 12.5, fontWeight: "600", color: "#374151" }}>{chip.label}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          )}

          {/* ── Composer ── */}
          <View
            style={{
              marginHorizontal: 14,
              marginBottom: Platform.OS === "ios" ? 6 : 12,
              backgroundColor: "#fff",
              borderRadius: 24,
              paddingLeft: 16,
              paddingRight: 8,
              paddingTop: 12,
              paddingBottom: 8,
              borderWidth: 1,
              borderColor: LINE,
              shadowColor: "#0b1f17",
              shadowOpacity: 0.08,
              shadowOffset: { width: 0, height: 6 },
              shadowRadius: 18,
              elevation: 6,
            }}
          >
            <TextInput
              style={{ fontSize: 15.5, color: INK, maxHeight: 110, minHeight: 24, paddingTop: 0, paddingBottom: 0, paddingRight: 8 }}
              placeholder="Ask Ino anything…"
              placeholderTextColor="#9ca3af"
              value={input}
              onChangeText={setInput}
              onSubmitEditing={() => sendMessage()}
              returnKeyType="send"
              multiline
            />
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 8 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <Text style={{ fontSize: 12, color: MUTED, fontWeight: "600" }}>Ino · HAIN</Text>
              </View>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <TouchableOpacity
                  onPress={() => { stopTts(); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); setVoiceOpen(true); }}
                  accessibilityLabel="Talk to Ino"
                  style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: "#f3f4f6", alignItems: "center", justifyContent: "center" }}
                >
                  <Ionicons name="mic-outline" size={19} color="#374151" />
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => sendMessage()}
                  disabled={!canSend}
                  accessibilityLabel="Send"
                  style={{
                    width: 38, height: 38, borderRadius: 19,
                    backgroundColor: canSend ? BRAND_GREEN : "#e5e7eb",
                    alignItems: "center", justifyContent: "center",
                  }}
                >
                  <Ionicons name="arrow-up" size={20} color={canSend ? "#fff" : "#9ca3af"} />
                </TouchableOpacity>
              </View>
            </View>
          </View>
          {/* Like ChatGPT: a quiet reminder under the composer */}
          <AiDisclaimer style={{ marginBottom: Platform.OS === "ios" ? 4 : 10 }} />
        </SafeAreaView>
      </LinearGradient>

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
        onExchange={(userText, reply, recipes, fromKnowledge) => {
          const now = Date.now();
          setMessages((prev) => [
            ...prev,
            { id: `${now}-voice-user`, role: "user", text: userText },
            { id: `${now}-voice-ino`, role: "assistant", text: reply, recipes: recipes ?? [], fromKnowledge },
          ]);
        }}
      />
    </KeyboardAvoidingView>
  );
};

const NOW_COOKING_H = 86;
const nowCooking = {
  // Smaller radius, taller card; the photo fills its full height, square.
  card: {
    flexDirection: "row" as const,
    alignItems: "stretch" as const,
    height: NOW_COOKING_H,
    marginHorizontal: 16,
    marginTop: 2,
    marginBottom: 8,
    borderRadius: 12,
    overflow: "hidden" as const,
    backgroundColor: "rgba(255,255,255,0.78)",
    borderWidth: 1,
    borderColor: "rgba(25,65,50,0.08)",
  },
  thumb: {
    width: NOW_COOKING_H,
    height: "100%" as const,
    backgroundColor: "#EEF8F5",
    alignItems: "center" as const,
    justifyContent: "center" as const,
  },
  body: { flex: 1, justifyContent: "center" as const, paddingHorizontal: 14 },
  title: { fontSize: 15.5, fontWeight: "800" as const, color: "#111827" },
  step: { fontSize: 12.5, color: "#6b7280", marginTop: 2 },
  segments: { flexDirection: "row" as const, gap: 4, marginTop: 9 },
  segment: { flex: 1, height: 4, borderRadius: 2 },
};

const headerButton = {
  width: 40,
  height: 40,
  borderRadius: 20,
  backgroundColor: "#fff",
  borderWidth: 1,
  borderColor: "#e5ebe8",
  alignItems: "center" as const,
  justifyContent: "center" as const,
};

export default InoAssistantScreen;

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
  ActivityIndicator,
  StatusBar,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation, useRoute, RouteProp } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { RootStackParamList } from "../../navigation/types";

// ── Mistral config ────────────────────────────────────────────────────────────
const MISTRAL_API_KEY = "MISTRAL_API_KEY_REDACTED";
const INO_AGENT_ID = "ag_019dd2239ce976c7a5031cdc3a8b9268"; // Replace with your new Ino agent ID
// ─────────────────────────────────────────────────────────────────────────────

const BRAND_GREEN = "#194132";
const BRAND_BG = "#EEF8F5";

type RouteProps = RouteProp<RootStackParamList, "InoAssistant">;

type Message = {
  id: string;
  role: "user" | "assistant";
  text: string;
};

const InoAssistantScreen = () => {
  const navigation = useNavigation();
  const { params } = useRoute<RouteProps>();
  const { name, food_image, currentStep = 0, instructions = [], matched_ingredients = [], ingredients = [], servings } =
    params ?? {};

  const [messages, setMessages] = useState<Message[]>([
    {
      id: "0",
      role: "assistant",
      text: name
        ? `Hi! I'm Ino, your cooking assistant. I can see you're on Step ${currentStep + 1} of ${instructions.length} for ${name}. Ask me anything — I'm here to help!`
        : `Hi! I'm Ino, your AI cooking assistant. Ask me anything about cooking, recipes, or ingredients!`,
    },
  ]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const flatListRef = useRef<FlatList>(null);

  // Build context from current cooking state
  const buildSystemContext = () => {
    const stepsList = instructions
      .map((s, i) => `Step ${i + 1}: ${s}`)
      .join("\n");
    const ingredientDetails = (ingredients || [])
      .map((ing) => `${ing.name}: ${ing.amount} ${ing.unit}`.trim())
      .join(", ");
    return `Recipe: ${name}\nServings: ${servings ?? 4}\nIngredients with amounts: ${ingredientDetails || (matched_ingredients || []).join(", ")}\nAll steps:\n${stepsList}\nUser is currently on: Step ${currentStep + 1}: ${instructions[currentStep] ?? ""}`;
  };

  const sendMessage = async () => {
    const text = input.trim();
    if (!text || isLoading) return;

    const userMsg: Message = { id: Date.now().toString(), role: "user", text };
    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setIsLoading(true);

    try {
      // Build full conversation history for context
      const history = messages.map((m) => ({
        role: m.role,
        content: m.text,
      }));

      const res = await fetch("https://api.mistral.ai/v1/agents/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${MISTRAL_API_KEY}`,
        },
        body: JSON.stringify({
          agent_id: INO_AGENT_ID,
          messages: [
            { role: "user", content: buildSystemContext() },
            ...history,
            { role: "user", content: text },
          ],
        }),
      });

      const data = await res.json();
      const reply: string =
        data?.choices?.[0]?.message?.content ??
        "Sorry, I couldn't get a response. Try again!";

      setMessages((prev) => [
        ...prev,
        { id: (Date.now() + 1).toString(), role: "assistant", text: reply },
      ]);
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

  useEffect(() => {
    if (messages.length > 0) {
      setTimeout(
        () => flatListRef.current?.scrollToEnd({ animated: true }),
        100,
      );
    }
  }, [messages]);

  // Parses **bold** and *italic* markers into styled inline Text spans
  const renderFormatted = (text: string, baseColor: string) => {
    const parts = text.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g);
    return (
      <Text style={{ fontSize: 16, color: baseColor, lineHeight: 26 }}>
        {parts.map((part, i) => {
          if (part.startsWith("**") && part.endsWith("**")) {
            return (
              <Text key={i} style={{ fontWeight: "700", color: baseColor }}>
                {part.slice(2, -2)}
              </Text>
            );
          }
          if (part.startsWith("*") && part.endsWith("*")) {
            return (
              <Text key={i} style={{ fontStyle: "italic", color: baseColor }}>
                {part.slice(1, -1)}
              </Text>
            );
          }
          return <Text key={i}>{part}</Text>;
        })}
      </Text>
    );
  };

  const renderMessage = ({ item }: { item: Message }) => {
    const isUser = item.role === "user";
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
        {/* Ino avatar for assistant messages */}
        {!isUser && (
          <Image
            source={require("../../../assets/images/ino.png")}
            style={{ width: 28, height: 28, borderRadius: 14 }}
            resizeMode="contain"
          />
        )}

        <View
          style={{
            maxWidth: "75%",
            backgroundColor: isUser ? "#fef3e2" : "white",
            borderRadius: 18,
            borderBottomLeftRadius: isUser ? 18 : 4,
            borderBottomRightRadius: isUser ? 4 : 18,
            paddingHorizontal: 14,
            paddingVertical: 10,
            shadowColor: "#000",
            shadowOpacity: 0.04,
            shadowRadius: 4,
            elevation: 1,
          }}
        >
          {renderFormatted(item.text, isUser ? "#92400e" : "#1f2937")}
        </View>
      </View>
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: BRAND_BG }}>
      <StatusBar barStyle="dark-content" backgroundColor={BRAND_BG} />
      <SafeAreaView style={{ flex: 1 }} edges={["top", "bottom"]}>
        {/* ── Header ── */}
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            paddingHorizontal: 16,
            paddingVertical: 12,
            borderBottomWidth: 1,
            borderBottomColor: "#e5e7eb",
          }}
        >
          <TouchableOpacity
            onPress={() => navigation.goBack()}
            style={{ marginRight: 12 }}
          >
            <Ionicons name="chevron-back" size={24} color="#374151" />
          </TouchableOpacity>

          <Image
            source={require("../../../assets/images/ino.png")}
            style={{ width: 44, height: 44, marginRight: 10 }}
            resizeMode="contain"
          />
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 18, fontWeight: "700", color: "#111827" }}>
              Ino
            </Text>
            <Text style={{ fontSize: 14, color: "#6b7280" }}>
              Cooking Assistant · Step {currentStep + 1} of{" "}
              {instructions.length}
            </Text>
          </View>
        </View>

        {/* ── Recipe context card ── */}
        <View
          style={{
            marginHorizontal: 16,
            marginTop: 14,
            backgroundColor: "white",
            borderRadius: 16,
            overflow: "hidden",
            shadowColor: "#000",
            shadowOpacity: 0.05,
            shadowRadius: 6,
            elevation: 2,
          }}
        >
          {food_image && (
            <Image
              source={{ uri: food_image }}
              style={{ width: "100%", height: 140 }}
              resizeMode="cover"
            />
          )}
          <View style={{ padding: 12 }}>
            <Text
              style={{
                fontSize: 18,
                fontWeight: "700",
                color: BRAND_GREEN,
              }}
            >
              {name}
            </Text>
            <Text
              style={{
                fontSize: 15,
                color: "#6b7280",
                marginTop: 4,
                lineHeight: 22,
              }}
            >
              {instructions[currentStep] ?? ""}
            </Text>
          </View>
        </View>

        {/* ── Chat messages ── */}
        <FlatList
          ref={flatListRef}
          data={messages}
          keyExtractor={(item) => item.id}
          renderItem={renderMessage}
          style={{ flex: 1, marginTop: 12 }}
          contentContainerStyle={{ paddingBottom: 8 }}
          showsVerticalScrollIndicator={false}
        />

        {/* Loading bubble */}
        {isLoading && (
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              paddingHorizontal: 16,
              paddingBottom: 8,
              gap: 8,
            }}
          >
            <Image
              source={require("../../../assets/images/ino.png")}
              style={{ width: 28, height: 28, borderRadius: 14 }}
              resizeMode="contain"
            />
            <View
              style={{
                backgroundColor: "white",
                borderRadius: 18,
                borderBottomLeftRadius: 4,
                paddingHorizontal: 16,
                paddingVertical: 12,
              }}
            >
              <ActivityIndicator size="small" color={BRAND_GREEN} />
            </View>
          </View>
        )}

        {/* ── Input bar ── */}
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          keyboardVerticalOffset={0}
        >
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              marginHorizontal: 16,
              marginBottom: 12,
              marginTop: 4,
              backgroundColor: "#f3f4f6",
              borderRadius: 28,
              paddingHorizontal: 16,
              paddingVertical: 8,
              gap: 10,
            }}
          >
            <TextInput
              style={{
                flex: 1,
                fontSize: 15,
                color: "#111827",
                maxHeight: 100,
              }}
              placeholder="Type a Message"
              placeholderTextColor="#9ca3af"
              value={input}
              onChangeText={setInput}
              onSubmitEditing={sendMessage}
              returnKeyType="send"
              multiline
            />
            <TouchableOpacity
              onPress={sendMessage}
              disabled={!input.trim() || isLoading}
              style={{
                width: 36,
                height: 36,
                borderRadius: 18,
                backgroundColor: input.trim() ? BRAND_GREEN : "#d1d5db",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Ionicons
                name="send"
                size={16}
                color="white"
                style={{ marginLeft: 2 }}
              />
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
};

export default InoAssistantScreen;

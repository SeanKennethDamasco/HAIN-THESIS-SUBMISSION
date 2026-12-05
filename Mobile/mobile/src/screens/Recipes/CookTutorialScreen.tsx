import React, { useState } from "react";
import {
  View,
  ScrollView,
  TouchableOpacity,
  Dimensions,
  StatusBar,
  StyleSheet,
} from "react-native";
import Image from "../../components/CachedImage";
import Text from "../../components/Text";
import { Ionicons } from "@expo/vector-icons";
import { useNavigation, useRoute, RouteProp } from "@react-navigation/native";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { RootStackParamList } from "../../navigation/types";

type CookTutorialRouteProp = RouteProp<RootStackParamList, "CookTutorial">;
type CookTutorialNavProp = NativeStackNavigationProp<
  RootStackParamList,
  "CookTutorial"
>;

const { width } = Dimensions.get("window");

interface Step {
  title: string;
  bullets: string[];
}

const parseInstructions = (instructions: string | undefined): Step[] => {
  if (!instructions) return [];

  // Split by newline-delimited numbered items: "1. ...\n2. ..."
  const lines = instructions
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);

  const steps: Step[] = [];

  for (const line of lines) {
    // Match "1. Step 1: Title. sentence..." or "1. sentence"
    const numbered = line.match(/^\d+\.\s*(.+)$/);
    if (!numbered) continue;

    const content = numbered[1].trim();

    // Try to extract a step title like "Step 1: Title"
    const stepTitleMatch = content.match(/^(Step\s+\d+:\s*[^.]+)\.\s*(.+)?$/i);

    let title: string;
    let body: string;

    if (stepTitleMatch) {
      title = stepTitleMatch[1].trim();
      body = stepTitleMatch[2]?.trim() ?? "";
    } else {
      // Use first ~40 chars as title, rest as body
      const dotIdx = content.indexOf(". ");
      if (dotIdx > 0 && dotIdx < 50) {
        title = content.slice(0, dotIdx);
        body = content.slice(dotIdx + 2);
      } else {
        title = content.length > 50 ? content.slice(0, 47) + "..." : content;
        body = content;
      }
    }

    // Split body into bullet sentences
    const bullets = body
      .split(/\.\s+/)
      .map((s) => s.replace(/\.$/, "").trim())
      .filter((s) => s.length > 2);

    if (bullets.length === 0 && body.trim()) {
      bullets.push(body.trim().replace(/\.$/, ""));
    }

    steps.push({ title, bullets });
  }

  return steps;
};

const CookTutorialScreen = () => {
  const navigation = useNavigation<CookTutorialNavProp>();
  const route = useRoute<CookTutorialRouteProp>();
  const { meal } = route.params;

  const fullRecipe = meal.full_recipe ?? {};
  const title = fullRecipe.title ?? meal.name ?? "Recipe";
  const steps = parseInstructions(fullRecipe.instructions);
  const [currentStep, setCurrentStep] = useState(0);

  const totalSteps = steps.length;
  const step = steps[currentStep];

  return (
    <View style={{ flex: 1, backgroundColor: "#f0f7f4" }}>
      <StatusBar barStyle="dark-content" backgroundColor="#f0f7f4" />

      {/* ── Header ── */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          paddingTop: 52,
          paddingHorizontal: 20,
          paddingBottom: 12,
          backgroundColor: "#f0f7f4",
        }}
      >
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={{
            width: 36,
            height: 36,
            borderRadius: 18,
            backgroundColor: "#fff",
            justifyContent: "center",
            alignItems: "center",
          }}
        >
          <Ionicons name="chevron-back" size={22} color="#374151" />
        </TouchableOpacity>

        <Text
          style={{ fontSize: 17, fontWeight: "700", color: "#1f2937", flex: 1, textAlign: "center", marginHorizontal: 8 }}
          numberOfLines={1}
        >
          {title}
        </Text>

        {/* Chatbot / Ino icon */}
        <TouchableOpacity
          onPress={() => navigation.navigate("CookingAssistant", {
            name: meal.full_recipe?.title ?? meal.name ?? "Recipe",
            instructions: meal.full_recipe?.instructions ? [meal.full_recipe.instructions] : [],
            matched_ingredients: [],
            missing_ingredients: [],
          })}
          style={{
            width: 36,
            height: 36,
            borderRadius: 18,
            backgroundColor: "#fff",
            justifyContent: "center",
            alignItems: "center",
          }}
        >
          <Ionicons name="chatbubble-ellipses-outline" size={20} color="#CD6C37" />
        </TouchableOpacity>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 40 }}
      >
        {/* ── Image with play overlay ── */}
        <View
          style={{
            marginHorizontal: 20,
            borderRadius: 16,
            overflow: "hidden",
            height: 200,
            backgroundColor: "#d1d5db",
          }}
        >
          {meal.image_url ? (
            <Image
              source={{ uri: meal.image_url }}
              style={{ width: "100%", height: "100%" }}
              resizeMode="cover"
            />
          ) : (
            <View style={{ flex: 1, justifyContent: "center", alignItems: "center", backgroundColor: "#e5e7eb" }}>
              <Ionicons name="restaurant-outline" size={60} color="#9ca3af" />
            </View>
          )}
          {/* Dim overlay + play button */}
          <View
            style={{
              ...StyleSheet.absoluteFill,
              backgroundColor: "rgba(0,0,0,0.25)",
              justifyContent: "center",
              alignItems: "center",
            }}
          >
            <View
              style={{
                width: 52,
                height: 52,
                borderRadius: 26,
                backgroundColor: "rgba(0,0,0,0.55)",
                justifyContent: "center",
                alignItems: "center",
              }}
            >
              <Ionicons name="play" size={24} color="#fff" style={{ marginLeft: 3 }} />
            </View>
          </View>
        </View>

        {/* ── Instructions heading ── */}
        <Text
          style={{
            fontSize: 20,
            fontWeight: "700",
            color: "#CD6C37",
            marginTop: 20,
            marginBottom: 14,
            marginHorizontal: 20,
          }}
        >
          Instructions
        </Text>

        {/* ── Step Card ── */}
        {totalSteps === 0 ? (
          <View style={{ marginHorizontal: 20, padding: 20, backgroundColor: "#fff", borderRadius: 16, alignItems: "center" }}>
            <Ionicons name="document-text-outline" size={40} color="#d1d5db" />
            <Text style={{ color: "#9ca3af", marginTop: 8 }}>No instructions available.</Text>
          </View>
        ) : (
          <>
            {steps.map((s, idx) => {
              const isActive = idx === currentStep;
              return (
                <View
                  key={`step-${idx}`}
                  style={{
                    marginHorizontal: 20,
                    marginBottom: 12,
                    backgroundColor: "#fff",
                    borderRadius: 16,
                    padding: 16,
                    borderWidth: isActive ? 2 : 1,
                    borderColor: isActive ? "#3b82f6" : "#e5e7eb",
                    opacity: isActive ? 1 : 0.55,
                  }}
                >
                  <Text style={{ fontSize: 15, fontWeight: "700", color: "#1f2937", marginBottom: 10 }}>
                    {s.title}
                  </Text>
                  {s.bullets.map((bullet, bi) => (
                    <View key={`b-${bi}`} style={{ flexDirection: "row", marginBottom: 7 }}>
                      <View
                        style={{
                          width: 8,
                          height: 8,
                          borderRadius: 4,
                          backgroundColor: "#CD6C37",
                          marginTop: 5,
                          marginRight: 10,
                          flexShrink: 0,
                        }}
                      />
                      <Text style={{ fontSize: 14, color: "#374151", lineHeight: 20, flex: 1 }}>
                        {bullet}
                      </Text>
                    </View>
                  ))}
                </View>
              );
            })}
          </>
        )}
      </ScrollView>

      {/* ── Bottom Navigation ── */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          paddingHorizontal: 20,
          paddingVertical: 16,
          paddingBottom: 32,
          backgroundColor: "#f0f7f4",
          borderTopWidth: 1,
          borderColor: "#e5e7eb",
        }}
      >
        {/* Previous */}
        <TouchableOpacity
          onPress={() => setCurrentStep((s) => Math.max(0, s - 1))}
          disabled={currentStep === 0}
          style={{
            paddingHorizontal: 24,
            paddingVertical: 12,
            borderRadius: 50,
            backgroundColor: currentStep === 0 ? "#d1d5db" : "#9CB5A5",
          }}
        >
          <Text
            style={{
              fontSize: 14,
              fontWeight: "600",
              color: currentStep === 0 ? "#9ca3af" : "#fff",
            }}
          >
            Previous
          </Text>
        </TouchableOpacity>

        {/* Dot indicators */}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          {totalSteps > 0 &&
            Array.from({ length: Math.min(totalSteps, 7) }).map((_, i) => {
              const dotIdx =
                totalSteps <= 7
                  ? i
                  : Math.round((i / 6) * (totalSteps - 1));
              const isActive = dotIdx === currentStep;
              return (
                <View
                  key={`dot-${i}`}
                  style={{
                    width: isActive ? 10 : 8,
                    height: isActive ? 10 : 8,
                    borderRadius: 5,
                    backgroundColor: isActive ? "#194132" : "#9CB5A5",
                  }}
                />
              );
            })}
        </View>

        {/* Next */}
        <TouchableOpacity
          onPress={() =>
            setCurrentStep((s) => Math.min(totalSteps - 1, s + 1))
          }
          disabled={currentStep === totalSteps - 1}
          style={{
            paddingHorizontal: 28,
            paddingVertical: 12,
            borderRadius: 50,
            backgroundColor:
              currentStep === totalSteps - 1 ? "#d1d5db" : "#194132",
          }}
        >
          <Text
            style={{
              fontSize: 14,
              fontWeight: "600",
              color:
                currentStep === totalSteps - 1 ? "#9ca3af" : "#fff",
            }}
          >
            Next
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};

export default CookTutorialScreen;

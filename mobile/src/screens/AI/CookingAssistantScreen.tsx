import React, { useState, useEffect } from "react";
import {
  View,
  Text,
  Image,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Modal,
  StyleSheet,
  Alert,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation, useRoute, RouteProp } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import YoutubePlayer from "react-native-youtube-iframe";
import { RootStackParamList } from "../../navigation/types";
import ApiClient from "../../api/client";
import { pantryApi } from "../../api/pantryApi";
import { groceryApi } from "../../api/groceryApi";

type RouteProps = RouteProp<RootStackParamList, "CookingAssistant">;

// ─── Constants ────────────────────────────────────────────────────────────────
const BRAND  = "#1B4332";
const ORANGE = "#E8763A";

function parseStep(raw: string): { label: string; content: string } {
  const match = raw.match(/^Step\s*(\d+)\s*:\s*(.+)$/is);
  if (match) return { label: `Step ${match[1]}`, content: match[2].trim() };
  return { label: "", content: raw.trim() };
}

// ─── Screen ───────────────────────────────────────────────────────────────────
const CookingAssistantScreen = () => {
  const navigation = useNavigation();
  const { params } = useRoute<RouteProps>();
  const { name, instructions, food_image, matched_ingredients, missing_ingredients } = params;

  const [currentStep, setCurrentStep] = useState(0);
  const [videoId, setVideoId]         = useState<string | null>(null);
  const [videoLoading, setVideoLoading] = useState(true);
  const [playing, setPlaying]         = useState(false);

  // Ingredient action sheet
  const [showActionSheet, setShowActionSheet]       = useState(false);
  const [selectedIngredient, setSelectedIngredient] = useState("");
  const [actionLoading, setActionLoading]           = useState<"pantry" | "grocery" | null>(null);

  const steps      = (instructions || []).map(parseStep);
  const totalSteps = steps.length;
  const hasSteps   = totalSteps > 0;
  const current    = hasSteps ? steps[currentStep] : null;

  // ── Fetch YouTube video ───────────────────────────────────────────────────
  useEffect(() => {
    const fetchVideo = async () => {
      try {
        const res = await ApiClient.get<{ videoId: string | null }>(
          `/meals/youtube-video?name=${encodeURIComponent(name)}`
        );
        if (res.data.videoId) {
          setVideoId(res.data.videoId);
          setPlaying(true);
        }
      } catch {
        // fallback to food image
      } finally {
        setVideoLoading(false);
      }
    };
    fetchVideo();
  }, [name]);

  const goNext = () => { if (currentStep < totalSteps - 1) setCurrentStep((s) => s + 1); };
  const goPrev = () => { if (currentStep > 0) setCurrentStep((s) => s - 1); };

  // ── Ingredient actions ────────────────────────────────────────────────────
  const handleIngredientPress = (ingredientName: string) => {
    setSelectedIngredient(ingredientName);
    setShowActionSheet(true);
  };

  const handleAddToPantry = async () => {
    try {
      setActionLoading("pantry");
      await pantryApi.createPantryItem({ name: selectedIngredient });
      setShowActionSheet(false);
      Alert.alert("Added to Pantry!", `"${selectedIngredient}" is now in your pantry.`);
    } catch {
      Alert.alert("Error", "Could not add to Pantry. Please try again.");
    } finally {
      setActionLoading(null);
    }
  };

  const handleAddToGrocery = async () => {
    try {
      setActionLoading("grocery");
      await groceryApi.addGroceryItem({ name: selectedIngredient, recipe_source: name });
      setShowActionSheet(false);
      Alert.alert("Added to Grocery List!", `"${selectedIngredient}" has been added.`);
    } catch {
      Alert.alert("Error", "Could not add to Grocery List. Please try again.");
    } finally {
      setActionLoading(null);
    }
  };

  // ── Video frame ───────────────────────────────────────────────────────────
  const renderVideoFrame = () => {
    if (videoLoading) {
      return (
        <View style={styles.videoPlaceholder}>
          <ActivityIndicator size="large" color={BRAND} />
          <Text style={styles.videoLoadingText}>Finding video...</Text>
        </View>
      );
    }
    if (videoId) {
      return (
        <YoutubePlayer
          height={240}
          videoId={videoId}
          play={playing}
          initialPlayerParams={{ autoplay: 1 }}
          onChangeState={(state: string) => {
            if (state === "ended") setPlaying(false);
          }}
          webViewProps={{
            allowsInlineMediaPlayback: true,
            allowsFullscreenVideo: true,
            mediaPlaybackRequiresUserAction: false,
          }}
        />
      );
    }
    return (
      <View style={styles.videoPlaceholder}>
        {food_image ? (
          <Image source={{ uri: food_image }} style={StyleSheet.absoluteFill} resizeMode="cover" />
        ) : (
          <Ionicons name="restaurant-outline" size={48} color="#9ca3af" />
        )}
      </View>
    );
  };

  // ─────────────────────────────────────────────────────────────────────────
  return (
    <SafeAreaView style={styles.container}>

      {/* ── Header ── */}
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={styles.headerIconBtn}
        >
          <Ionicons name="chevron-back" size={20} color="#374151" />
        </TouchableOpacity>
        <Text style={styles.headerTitle} numberOfLines={1}>{name}</Text>
        <View style={styles.headerIconBtn}>
          <Ionicons name="hardware-chip-outline" size={20} color={BRAND} />
        </View>
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: 120 }}
        showsVerticalScrollIndicator={false}
      >
        {/* ── Video / Image frame ── */}
        <View style={styles.videoFrame}>{renderVideoFrame()}</View>

        {/* ── Video note ── */}
        <View style={styles.videoNote}>
          <Ionicons name="information-circle-outline" size={15} color="#6b7280" />
          <Text style={styles.videoNoteText}>
            Use this video as guidance alongside the step-by-step instructions below.
          </Text>
        </View>

        {/* ── You Have / You Need columns ── */}
        <View style={styles.ingredientColumns}>
          {/* You Have */}
          <View style={styles.ingredientCard}>
            <View style={styles.ingredientCardHeader}>
              <View style={[styles.ingredientIconWrap, { backgroundColor: "#dcfce7" }]}>
                <Ionicons name="checkmark" size={14} color="#16a34a" />
              </View>
              <Text style={styles.ingredientCardTitle}>You have</Text>
            </View>
            {matched_ingredients && matched_ingredients.length > 0 ? (
              matched_ingredients.map((ing, i) => (
                <View key={i} style={styles.ingredientListItem}>
                  <View style={[styles.dot, { backgroundColor: "#4ade80" }]} />
                  <Text style={styles.ingredientListText} numberOfLines={1}>{ing}</Text>
                </View>
              ))
            ) : (
              <Text style={styles.ingredientEmptyText}>None matched</Text>
            )}
          </View>

          {/* You Need — tappable items */}
          <View style={styles.ingredientCard}>
            <View style={styles.ingredientCardHeader}>
              <View style={[styles.ingredientIconWrap, { backgroundColor: "#ffedd5" }]}>
                <Ionicons name="cart-outline" size={14} color={ORANGE} />
              </View>
              <Text style={styles.ingredientCardTitle}>You need</Text>
            </View>
            {missing_ingredients && missing_ingredients.length > 0 ? (
              missing_ingredients.map((ing, i) => (
                <TouchableOpacity
                  key={i}
                  onPress={() => handleIngredientPress(ing)}
                  activeOpacity={0.65}
                  style={styles.ingredientListItem}
                >
                  <View style={[styles.dot, { backgroundColor: ORANGE }]} />
                  <Text style={styles.ingredientListText} numberOfLines={1}>{ing}</Text>
                  <Ionicons name="add-circle-outline" size={15} color={ORANGE} style={{ marginLeft: 2 }} />
                </TouchableOpacity>
              ))
            ) : (
              <Text style={styles.ingredientEmptyText}>All ingredients available!</Text>
            )}
          </View>
        </View>

        {/* ── Instructions ── */}
        <View style={styles.instructionsSection}>
          <Text style={styles.instructionsTitle}>Instructions</Text>

          {hasSteps && current ? (
            <View style={styles.stepCard}>
              {current.label ? (
                <Text style={styles.stepLabel}>{current.label}</Text>
              ) : null}
              {current.content
                .split(/(?<=[.!?])\s+/)
                .filter((s) => s.trim().length > 0)
                .map((sentence, i) => (
                  <View key={i} style={styles.sentenceRow}>
                    <View style={styles.sentenceDot} />
                    <Text style={styles.sentenceText}>{sentence.trim()}</Text>
                  </View>
                ))}
            </View>
          ) : (
            <View style={styles.stepCardEmpty}>
              <Ionicons name="document-text-outline" size={40} color="#d1d5db" />
              <Text style={styles.stepCardEmptyText}>No instructions available</Text>
            </View>
          )}
        </View>
      </ScrollView>

      {/* ── Step Navigation Controls ── */}
      <View style={styles.navBar}>
        {totalSteps > 1 ? (
          <View style={styles.navRow}>
            {/* Previous */}
            <TouchableOpacity
              onPress={goPrev}
              disabled={currentStep === 0}
              style={[
                styles.navBtn,
                currentStep === 0 ? styles.navBtnDisabled : styles.navBtnOutline,
              ]}
            >
              <Text style={[
                styles.navBtnText,
                currentStep === 0 ? styles.navBtnTextDisabled : styles.navBtnTextOutline,
              ]}>
                Previous
              </Text>
            </TouchableOpacity>

            {/* Progress dots */}
            <View style={styles.dotsRow}>
              {steps.slice(0, 8).map((_, i) => (
                <TouchableOpacity key={i} onPress={() => setCurrentStep(i)} activeOpacity={0.7}>
                  <View
                    style={[
                      styles.dot,
                      i === currentStep
                        ? { width: 12, height: 12, backgroundColor: BRAND }
                        : { width: 7, height: 7, backgroundColor: "#d1d5db" },
                    ]}
                  />
                </TouchableOpacity>
              ))}
              {totalSteps > 8 && (
                <Text style={styles.stepCounter}>{currentStep + 1}/{totalSteps}</Text>
              )}
            </View>

            {/* Next / Done */}
            <TouchableOpacity
              onPress={currentStep === totalSteps - 1 ? () => navigation.goBack() : goNext}
              style={[styles.navBtn, styles.navBtnFilled]}
            >
              <Text style={[styles.navBtnText, styles.navBtnTextFilled]}>
                {currentStep === totalSteps - 1 ? "Done" : "Next"}
              </Text>
            </TouchableOpacity>
          </View>
        ) : (
          <TouchableOpacity
            onPress={() => navigation.goBack()}
            style={[styles.navBtn, styles.navBtnFilled, { flex: 1 }]}
          >
            <Text style={[styles.navBtnText, styles.navBtnTextFilled]}>Done</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* ── Ingredient Action Sheet ── */}
      <Modal
        visible={showActionSheet}
        transparent
        animationType="slide"
        onRequestClose={() => setShowActionSheet(false)}
      >
        <TouchableOpacity
          style={styles.overlay}
          activeOpacity={1}
          onPress={() => { if (!actionLoading) setShowActionSheet(false); }}
        >
          <View style={styles.sheet}>
            <View style={styles.sheetHandle} />
            <Text style={styles.sheetTitle} numberOfLines={2}>{selectedIngredient}</Text>
            <Text style={styles.sheetSubtitle}>What would you like to do?</Text>

            <TouchableOpacity
              onPress={handleAddToPantry}
              disabled={actionLoading !== null}
              activeOpacity={0.85}
              style={[styles.sheetBtn, { backgroundColor: BRAND }]}
            >
              {actionLoading === "pantry" ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <>
                  <Ionicons name="leaf-outline" size={20} color="#fff" style={{ marginRight: 10 }} />
                  <Text style={styles.sheetBtnText}>Add to Pantry</Text>
                </>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              onPress={handleAddToGrocery}
              disabled={actionLoading !== null}
              activeOpacity={0.85}
              style={[styles.sheetBtn, { backgroundColor: ORANGE }]}
            >
              {actionLoading === "grocery" ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <>
                  <Ionicons name="cart-outline" size={20} color="#fff" style={{ marginRight: 10 }} />
                  <Text style={styles.sheetBtnText}>Add to Grocery List</Text>
                </>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => setShowActionSheet(false)}
              disabled={actionLoading !== null}
              style={styles.cancelBtn}
            >
              <Text style={styles.cancelText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>
    </SafeAreaView>
  );
};

// ─── Styles ───────────────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#EEF8F5" },

  // Header
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 12,
  },
  headerIconBtn: {
    width: 36, height: 36, borderRadius: 18,
    backgroundColor: "#fff",
    borderWidth: 1, borderColor: "#e5e7eb",
    alignItems: "center", justifyContent: "center",
    shadowColor: "#000", shadowOpacity: 0.06, shadowRadius: 3, elevation: 2,
  },
  headerTitle: {
    flex: 1, textAlign: "center",
    fontSize: 16, fontWeight: "700", color: "#1f2937",
    marginHorizontal: 8,
  },

  // Video
  videoFrame: {
    marginHorizontal: 16,
    borderRadius: 18,
    overflow: "hidden",
    backgroundColor: "#d1d5db",
    height: 240,
  },
  videoPlaceholder: {
    flex: 1, alignItems: "center", justifyContent: "center",
    backgroundColor: "#e5e7eb",
  },
  videoLoadingText: { color: "#9ca3af", fontSize: 12, marginTop: 8 },

  // Video note
  videoNote: {
    marginHorizontal: 16, marginTop: 10,
    flexDirection: "row", alignItems: "flex-start", gap: 6,
  },
  videoNoteText: { flex: 1, fontSize: 13, color: "#6b7280", lineHeight: 18 },

  // Ingredient columns
  ingredientColumns: {
    flexDirection: "row",
    marginHorizontal: 16,
    marginTop: 16,
    gap: 12,
  },
  ingredientCard: {
    flex: 1,
    backgroundColor: "#fff",
    borderRadius: 18,
    padding: 16,
    shadowColor: "#000", shadowOpacity: 0.05, shadowRadius: 4,
    elevation: 2,
    borderWidth: 1, borderColor: "#f1f5f9",
  },
  ingredientCardHeader: {
    flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 12,
  },
  ingredientIconWrap: {
    width: 28, height: 28, borderRadius: 14,
    alignItems: "center", justifyContent: "center",
  },
  ingredientCardTitle: { fontSize: 15, fontWeight: "700", color: "#1f2937" },
  ingredientListItem: {
    flexDirection: "row", alignItems: "center", gap: 7, marginBottom: 8,
  },
  ingredientListText: { flex: 1, fontSize: 13, color: "#374151" },
  ingredientEmptyText: { fontSize: 13, color: "#9ca3af", fontStyle: "italic" },
  dot: { width: 8, height: 8, borderRadius: 4, flexShrink: 0 },

  // Instructions
  instructionsSection: { paddingHorizontal: 16, marginTop: 20 },
  instructionsTitle: {
    fontSize: 20, fontWeight: "800", color: BRAND, marginBottom: 14,
  },
  stepCard: {
    backgroundColor: "#fff",
    borderRadius: 18, padding: 20,
    shadowColor: "#000", shadowOpacity: 0.05, shadowRadius: 4, elevation: 2,
  },
  stepLabel: { fontSize: 17, fontWeight: "700", color: "#1f2937", marginBottom: 14 },
  sentenceRow: { flexDirection: "row", alignItems: "flex-start", marginBottom: 14 },
  sentenceDot: {
    width: 10, height: 10, borderRadius: 5,
    backgroundColor: ORANGE, marginTop: 6, marginRight: 12, flexShrink: 0,
  },
  sentenceText: { flex: 1, fontSize: 15, color: "#374151", lineHeight: 22 },
  stepCardEmpty: {
    backgroundColor: "#fff", borderRadius: 18, padding: 20,
    alignItems: "center",
    shadowColor: "#000", shadowOpacity: 0.05, shadowRadius: 4, elevation: 2,
  },
  stepCardEmptyText: { color: "#9ca3af", fontSize: 14, marginTop: 12 },

  // Nav bar
  navBar: {
    position: "absolute", bottom: 0, left: 0, right: 0,
    paddingHorizontal: 20, paddingBottom: 30, paddingTop: 14,
    backgroundColor: "#EEF8F5",
    borderTopWidth: 1, borderTopColor: "#d1fae5",
  },
  navRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  dotsRow: {
    flex: 1, flexDirection: "row", alignItems: "center",
    justifyContent: "center", gap: 5, flexWrap: "wrap", marginHorizontal: 8,
  },
  navBtn: { paddingHorizontal: 22, paddingVertical: 12, borderRadius: 30 },
  navBtnOutline: { borderWidth: 1.5, borderColor: "#d1d5db", backgroundColor: "#fff" },
  navBtnDisabled: { backgroundColor: "#f3f4f6" },
  navBtnFilled: { backgroundColor: BRAND },
  navBtnText: { fontSize: 14, fontWeight: "600" },
  navBtnTextOutline: { color: "#374151" },
  navBtnTextDisabled: { color: "#9ca3af" },
  navBtnTextFilled: { color: "#fff" },
  stepCounter: { fontSize: 11, color: "#9ca3af", marginLeft: 4 },

  // Action Sheet Modal
  overlay: {
    flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "flex-end",
  },
  sheet: {
    backgroundColor: "#fff",
    borderTopLeftRadius: 24, borderTopRightRadius: 24,
    paddingHorizontal: 24, paddingBottom: 36, paddingTop: 12,
  },
  sheetHandle: {
    width: 40, height: 4, borderRadius: 2,
    backgroundColor: "#e5e7eb",
    alignSelf: "center", marginBottom: 20,
  },
  sheetTitle:    { fontSize: 18, fontWeight: "700", color: "#111827", marginBottom: 4 },
  sheetSubtitle: { fontSize: 14, color: "#9ca3af", marginBottom: 24 },
  sheetBtn: {
    flexDirection: "row", alignItems: "center", justifyContent: "center",
    borderRadius: 16, paddingVertical: 16, marginBottom: 12,
  },
  sheetBtnText: { color: "#fff", fontSize: 16, fontWeight: "700" },
  cancelBtn:  { alignItems: "center", paddingVertical: 14, marginTop: 4 },
  cancelText: { fontSize: 15, color: "#6b7280", fontWeight: "600" },
});

export default CookingAssistantScreen;

import React, { useEffect, useState, useCallback } from "react";
import {
  View,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Modal,
  StyleSheet,
} from "react-native";
import Image from "../../components/CachedImage";
import Text from "../../components/Text";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useNavigation, useRoute, RouteProp } from "@react-navigation/native";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { FeedStackParamList } from "../../navigation/types";
import { OfficialRecipe, feedApi } from "../../api/feedApi";
import { pantryApi } from "../../api/pantryApi";
import { recipesApi } from "../../api/recipesApi";
import { hainAlert } from "../../components/hainAlert";
import { useAuthStore } from "../../store/authStore";
import { confirmDietFit } from "../../utils/dietConflict";
import { showPantryChange } from "../../components/PantryChangePopup";
import { addIngredientToGrocery } from "../../utils/addToGrocery";

import { useFormatAmount } from "../../utils/formatAmount";
import MeasurementToggle from "../../components/MeasurementToggle";
import { SkeletonDetail } from "../../components/Skeleton";
// ─── Types ────────────────────────────────────────────────────────────────────
type RouteP  = RouteProp<FeedStackParamList, "OfficialRecipeDetail">;
type FeedNav = NativeStackNavigationProp<FeedStackParamList>;

interface IngredientState {
  name:     string;
  amount:   string;
  unit?:    string;
  inPantry: boolean;
}

// Parses a leading numeric quantity off an amount string ("2", "1.5 cups",
// "1/2 tsp") so it can be scaled with the servings counter. Amounts that
// aren't a plain/decimal number up front (fractions, "to taste", etc.) are
// left untouched — safer than guessing at a scaled value.
function parseLeadingAmount(amount: string): { value: number; rest: string } | null {
  const match = amount.trim().match(/^(\d+(?:\.\d+)?)\s*(.*)$/);
  if (!match) return null;
  return { value: parseFloat(match[1]), rest: match[2] };
}

function scaleAmount(amount: string, scale: number): string {
  if (!amount || scale === 1) return amount;
  const parsed = parseLeadingAmount(amount);
  if (!parsed) return amount;
  const scaled = parsed.value * scale;
  const rounded = Math.round(scaled * 100) / 100;
  const display = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
  return parsed.rest ? `${display} ${parsed.rest}` : display;
}

// ─── Constants ────────────────────────────────────────────────────────────────
const BRAND  = "#1B4332";
const ORANGE = "#E8763A";
const HERO_H = 300;

// ─── Screen ───────────────────────────────────────────────────────────────────
const OfficialRecipeDetailScreen = () => {
  const fmtAmount = useFormatAmount();
  const insets = useSafeAreaInsets();
  const feedNav = useNavigation<FeedNav>();
  const route   = useRoute<RouteP>();
  const { recipeId } = route.params;

  // ── State ─────────────────────────────────────────────────────────────────
  const [recipe, setRecipe]           = useState<OfficialRecipe | null>(null);
  const [isLoading, setIsLoading]     = useState(true);
  const [ingredients, setIngredients] = useState<IngredientState[]>([]);
  const [isBookmarked, setIsBookmarked] = useState(false);
  const [isBookmarking, setIsBookmarking] = useState(false);
  const [servings, setServings]       = useState(1);
  const [baseServings, setBaseServings] = useState(1);

  // Action modal (centered)
  const [showModal, setShowModal]               = useState(false);
  const [selectedIngredient, setSelectedIngredient] = useState("");
  const [actionLoading, setActionLoading]       = useState<"pantry" | "grocery" | null>(null);

  // ── Load recipe + pantry ──────────────────────────────────────────────────
  const loadData = useCallback(async () => {
    try {
      setIsLoading(true);
      const [recipeData, pantryItems] = await Promise.all([
        feedApi.getOfficialRecipe(recipeId),
        pantryApi.getPantryItems().catch(() => []),
      ]);

      setRecipe(recipeData);
      // `servings` can come back from the API as a numeric string — always
      // coerce with Number() so the +/- stepper does real arithmetic
      // instead of string concatenation (e.g. "6" + 1 === "61").
      const parsedServings = Number(recipeData.servings);
      if (recipeData.servings && !isNaN(parsedServings) && parsedServings > 0) {
        setServings(parsedServings);
        setBaseServings(parsedServings);
      }

      const pantrySet = new Set(
        pantryItems.map((p) => p.ingredient_name.toLowerCase().trim())
      );

      const mapped: IngredientState[] = Array.isArray(recipeData.ingredients)
        ? recipeData.ingredients.map((ing: any) => {
            const name   = typeof ing === "string" ? ing : (ing.name  ?? "");
            const amount = typeof ing === "string" ? ""  : String(ing.amount ?? "");
            const unit   = typeof ing === "string" ? ""  : String(ing.unit ?? "");
            return { name, amount, unit, inPantry: pantrySet.has(name.toLowerCase().trim()) };
          })
        : [];

      setIngredients(mapped);
    } catch {
      hainAlert("Error", "Could not load recipe details.");
    } finally {
      setIsLoading(false);
    }
  }, [recipeId]);

  useEffect(() => { loadData(); }, [loadData]);

  // ── Servings counter ──────────────────────────────────────────────────────
  const decServings = () => setServings((s) => Math.max(1, Number(s) - 1));
  const incServings = () => setServings((s) => Number(s) + 1);
  const servingsScale = servings / (baseServings || 1);

  // ── Save recipe (bookmark) ────────────────────────────────────────────────
  const handleToggleBookmark = async () => {
    if (!recipeId || isBookmarking) return;
    setIsBookmarking(true);
    try {
      if (isBookmarked) {
        await recipesApi.unbookmarkRecipe(recipeId);
        setIsBookmarked(false);
      } else {
        await recipesApi.bookmarkRecipe(recipeId);
        setIsBookmarked(true);
      }
    } catch {
      hainAlert("Error", "Could not save this recipe. Try again.");
    } finally {
      setIsBookmarking(false);
    }
  };

  // ── Action handlers ───────────────────────────────────────────────────────
  const openModal = (name: string) => {
    setSelectedIngredient(name);
    setShowModal(true);
  };

  const handleAddToPantry = async () => {
    // e.g. "Pork" for a Vegetarian: ask first.
    const diets = useAuthStore.getState().user?.dietary_restrictions;
    if (!(await confirmDietFit([selectedIngredient], diets))) return;
    try {
      setActionLoading("pantry");
      await pantryApi.createPantryItem({ name: selectedIngredient });
      setIngredients((prev) =>
        prev.map((i) => i.name === selectedIngredient ? { ...i, inPantry: true } : i)
      );
      setShowModal(false);
      showPantryChange({ action: "added", names: [selectedIngredient] });
    } catch {
      hainAlert("Error", "Could not add to Pantry. Please try again.");
    } finally {
      setActionLoading(null);
    }
  };

  const handleAddToGrocery = async () => {
    // Close this sheet first; the shared flow asks which folder to use and
    // only reports success once the item is saved there.
    setShowModal(false);
    await addIngredientToGrocery(selectedIngredient);
  };

  const handleCook = () => {
    if (!recipe) return;
    feedNav.navigate("CookingAssistant", {
      name:                recipe.title,
      instructions:        Array.isArray(recipe.instructions) ? recipe.instructions : [],
      food_image:          recipe.image,
      matched_ingredients: ingredients.filter((i) => i.inPantry).map((i) => i.name),
      missing_ingredients: ingredients.filter((i) => !i.inPantry).map((i) => i.name),
      // Amounts let "Update Pantry" work out what's left after cooking.
      ingredients: ingredients.map((i) => ({ name: i.name, amount: i.amount, unit: i.unit ?? "" })),
    });
  };

  // ── Loading / Error ───────────────────────────────────────────────────────
  if (isLoading) {
    return (
      <View style={{ flex: 1, backgroundColor: "#fff" }}>
        <SkeletonDetail heroHeight={300} />
      </View>
    );
  }

  if (!recipe) {
    return (
      <View style={styles.center}>
        <Text style={{ color: "#9ca3af" }}>Recipe not found.</Text>
      </View>
    );
  }

  const instructionList: string[] = Array.isArray(recipe.instructions) ? recipe.instructions : [];

  // top offset for floating buttons (status bar safe)
  const btnTop = (insets.top || 0) + 12;

  // ─────────────────────────────────────────────────────────────────────────
  return (
    <View style={styles.root}>

      {/* ── Hero image — full width, from very top ── */}
      <View style={[styles.hero, { height: HERO_H }]}>
        {recipe.image ? (
          <Image source={{ uri: recipe.image }} style={StyleSheet.absoluteFill} resizeMode="cover" />
        ) : (
          <View style={[StyleSheet.absoluteFill, styles.heroFallback]}>
            <Ionicons name="restaurant-outline" size={64} color="#9ca3af" />
          </View>
        )}
        {/* dark gradient at bottom of hero */}
        <View style={styles.heroGrad} />

        {/* Floating back button */}
        <TouchableOpacity
          onPress={() => feedNav.goBack()}
          style={[styles.floatBtn, { top: btnTop, left: 16 }]}
          activeOpacity={0.85}
        >
          <Ionicons name="chevron-back" size={20} color="#374151" />
        </TouchableOpacity>

        {/* Floating save (bookmark) button — saves to Pantry → Saved Recipes */}
        <TouchableOpacity
          onPress={handleToggleBookmark}
          disabled={isBookmarking}
          style={[styles.floatBtn, { top: btnTop, right: 16 }]}
          activeOpacity={0.85}
        >
          <Ionicons
            name={isBookmarked ? "bookmark" : "bookmark-outline"}
            size={20}
            color={isBookmarked ? "#E8763A" : "#374151"}
          />
        </TouchableOpacity>
      </View>

      {/* ── Scrollable content ── */}
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: 100 }]}
        showsVerticalScrollIndicator={false}
      >
        {/* Title + cuisine */}
        <Text style={styles.title}>{recipe.title}</Text>
        {(recipe.cuisine || recipe.region) && (
          <Text style={styles.cuisine}>
            {[recipe.cuisine, recipe.region].filter(Boolean).join(" ")} Recipe
          </Text>
        )}

        {/* ── Time + Ingredient count row ── */}
        <View style={styles.metaRow}>
          <View style={styles.metaItem}>
            <Ionicons name="time-outline" size={16} color={ORANGE} />
            <Text style={styles.metaText}>{recipe.cookingTime ?? "—"}</Text>
          </View>
          <View style={styles.metaDivider} />
          <View style={styles.metaItem}>
            <Ionicons name="restaurant-outline" size={16} color={ORANGE} />
            <Text style={styles.metaText}>{ingredients.length} Ing</Text>
          </View>
        </View>

        {/* ── Ingredients header + Servings counter ── */}
        <View style={styles.ingHeader}>
          <Text style={styles.ingHeaderLabel}>Ingredients</Text>
          <View style={styles.servingsRow}>
            <Text style={styles.servingsLabel}>Servings</Text>
            <TouchableOpacity onPress={decServings} style={styles.servingsBtn} activeOpacity={0.7}>
              <Ionicons name="remove" size={16} color="#374151" />
            </TouchableOpacity>
            <Text style={styles.servingsCount}>{servings}</Text>
            <TouchableOpacity onPress={incServings} style={styles.servingsBtn} activeOpacity={0.7}>
              <Ionicons name="add" size={16} color="#374151" />
            </TouchableOpacity>
          </View>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 8, paddingHorizontal: 20, marginBottom: 10 }}>
          <Text style={{ fontSize: 12, color: "#9ca3af" }}>Show amounts as</Text>
          <MeasurementToggle />
        </View>

        {/* ── Ingredient list ── */}
        {ingredients.length === 0 ? (
          <Text style={styles.emptyText}>No ingredients listed.</Text>
        ) : (
          ingredients.map((ing, i) => (
            <View key={i} style={styles.ingRow}>
              {/* Left: leaf icon */}
              <View style={styles.leafWrap}>
                <Ionicons name="leaf-outline" size={16} color="#9ca3af" />
              </View>

              {/* Middle: name + missing label */}
              <View style={styles.ingInfo}>
                <Text style={styles.ingName} numberOfLines={1}>{ing.name}</Text>
                {!ing.inPantry && (
                  <Text style={styles.missingLabel}>Missing ingredient</Text>
                )}
              </View>

              {/* Amount — scaled to the current servings count */}
              {!!ing.amount && (
                <Text style={styles.ingAmount}>{fmtAmount(scaleAmount(ing.amount, servingsScale))}</Text>
              )}

              {/* Check (in pantry) or Plus (missing) */}
              {ing.inPantry ? (
                <View
                  style={{ width: 32, height: 32, alignItems: "center", justifyContent: "center" }}
                  accessibilityLabel={`${ing.name} is in your pantry`}
                >
                  <Ionicons name="checkmark" size={22} color="#16A34A" />
                </View>
              ) : (
                <TouchableOpacity
                  onPress={() => openModal(ing.name)}
                  activeOpacity={0.75}
                  style={styles.plusBtn}
                >
                  <Ionicons name="add" size={18} color="#fff" />
                </TouchableOpacity>
              )}
            </View>
          ))
        )}
      </ScrollView>

      {/* ── Cook Button — fixed at bottom ── */}
      <View style={[styles.cookBar, { paddingBottom: insets.bottom + 20 }]}>
        <TouchableOpacity
          onPress={handleCook}
          activeOpacity={0.85}
          style={styles.cookBtn}
        >
          <Text style={styles.cookText}>Cook</Text>
        </TouchableOpacity>
      </View>

      {/* ── Centered Action Modal ── */}
      <Modal
        visible={showModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowModal(false)}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => { if (!actionLoading) setShowModal(false); }}
        >
          {/* Prevent taps on the card from closing */}
          <TouchableOpacity activeOpacity={1} style={styles.modalCard}>
            {/* Ingredient name */}
            <View style={styles.modalIconWrap}>
              <Ionicons name="leaf-outline" size={28} color={ORANGE} />
            </View>
            <Text style={styles.modalTitle} numberOfLines={2}>{selectedIngredient}</Text>
            <Text style={styles.modalSubtitle}>What would you like to do?</Text>

            {/* Add to Pantry */}
            <TouchableOpacity
              onPress={handleAddToPantry}
              disabled={actionLoading !== null}
              activeOpacity={0.85}
              style={[styles.modalBtn, { backgroundColor: BRAND }]}
            >
              {actionLoading === "pantry" ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <>
                  <Ionicons name="leaf-outline" size={18} color="#fff" style={{ marginRight: 8 }} />
                  <Text style={styles.modalBtnText}>Add to Pantry</Text>
                </>
              )}
            </TouchableOpacity>

            {/* Add to Grocery List */}
            <TouchableOpacity
              onPress={handleAddToGrocery}
              disabled={actionLoading !== null}
              activeOpacity={0.85}
              style={[styles.modalBtn, { backgroundColor: ORANGE }]}
            >
              {actionLoading === "grocery" ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <>
                  <Ionicons name="cart-outline" size={18} color="#fff" style={{ marginRight: 8 }} />
                  <Text style={styles.modalBtnText}>Add to Grocery List</Text>
                </>
              )}
            </TouchableOpacity>

            {/* Cancel */}
            <TouchableOpacity
              onPress={() => setShowModal(false)}
              disabled={actionLoading !== null}
              style={styles.modalCancel}
              activeOpacity={0.7}
            >
              <Text style={styles.modalCancelText}>Cancel</Text>
            </TouchableOpacity>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
    </View>
  );
};

// ─── Styles ───────────────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  root:   { flex: 1, backgroundColor: "#fff" },
  center: { flex: 1, backgroundColor: "#fff", alignItems: "center", justifyContent: "center" },

  // Hero
  hero:        { width: "100%", backgroundColor: "#e5e7eb" },
  heroFallback:{ flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: "#f3f4f6" },
  heroGrad: {
    position: "absolute", bottom: 0, left: 0, right: 0, height: 60,
    backgroundColor: "rgba(0,0,0,0.06)",
  },

  // Floating header buttons on image
  floatBtn: {
    position: "absolute",
    zIndex: 20,
    width: 36, height: 36, borderRadius: 18,
    backgroundColor: "rgba(255,255,255,0.92)",
    alignItems: "center", justifyContent: "center",
    shadowColor: "#000", shadowOpacity: 0.15, shadowRadius: 6, elevation: 4,
  },

  // Scrollable content
  scrollContent: { paddingHorizontal: 20, paddingTop: 20 },

  // Title block
  title:   { fontSize: 24, fontWeight: "800", color: "#111827", lineHeight: 30 },
  cuisine: { fontSize: 13, color: "#9ca3af", marginTop: 4, marginBottom: 14 },

  // Meta row (time + ing count)
  metaRow: {
    flexDirection: "row", alignItems: "center",
    marginBottom: 20,
  },
  metaItem:    { flexDirection: "row", alignItems: "center", gap: 5 },
  metaText:    { fontSize: 14, fontWeight: "600", color: ORANGE },
  metaDivider: { width: 1, height: 16, backgroundColor: "#e5e7eb", marginHorizontal: 14 },

  // Ingredients header + servings
  ingHeader: {
    flexDirection: "row", alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 14,
  },
  ingHeaderLabel: { fontSize: 17, fontWeight: "700", color: "#111827" },
  servingsRow: {
    flexDirection: "row", alignItems: "center", gap: 10,
  },
  servingsLabel: { fontSize: 13, color: "#9ca3af", marginRight: 2 },
  servingsBtn: {
    width: 28, height: 28, borderRadius: 14,
    borderWidth: 1.5, borderColor: "#d1d5db",
    alignItems: "center", justifyContent: "center",
    backgroundColor: "#fff",
  },
  servingsCount: { fontSize: 15, fontWeight: "700", color: "#111827", minWidth: 18, textAlign: "center" },

  // Empty
  emptyText: { textAlign: "center", color: "#9ca3af", fontSize: 14, paddingVertical: 24 },

  // Ingredient rows
  ingRow: {
    flexDirection: "row", alignItems: "center",
    paddingVertical: 12,
    borderBottomWidth: 1, borderBottomColor: "#f3f4f6",
    gap: 12,
  },
  leafWrap: {
    width: 36, height: 36, borderRadius: 18,
    backgroundColor: "#f3f4f6",
    alignItems: "center", justifyContent: "center",
    flexShrink: 0,
  },
  ingInfo:     { flex: 1 },
  ingName:     { fontSize: 14, fontWeight: "600", color: "#111827" },
  missingLabel:{ fontSize: 12, color: ORANGE, marginTop: 1 },
  ingAmount:   { fontSize: 13, color: "#6b7280", flexShrink: 0 },

  // Check / Plus buttons
  plusBtn: {
    width: 34, height: 34, borderRadius: 17,
    backgroundColor: ORANGE,
    alignItems: "center", justifyContent: "center",
    flexShrink: 0,
  },

  cookBar: {
    position: "absolute", bottom: 0, left: 0, right: 0,
    paddingHorizontal: 20, paddingTop: 16,
    backgroundColor: "#fff",
    borderTopWidth: 1, borderTopColor: "#f3f4f6",
  },
  cookBtn: {
    backgroundColor: BRAND,
    borderRadius: 999,
    paddingVertical: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  cookText: { color: "#fff", fontSize: 16, fontWeight: "700" },

  // Centered modal
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.65)",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 32,
  },
  modalCard: {
    width: "100%",
    backgroundColor: "#fff",
    borderRadius: 24,
    paddingHorizontal: 24,
    paddingVertical: 28,
    alignItems: "center",
    shadowColor: "#000",
    shadowOpacity: 0.18,
    shadowRadius: 20,
    elevation: 12,
  },
  modalIconWrap: {
    width: 56, height: 56, borderRadius: 28,
    backgroundColor: "#FEF0E7",
    alignItems: "center", justifyContent: "center",
    marginBottom: 14,
  },
  modalTitle: {
    fontSize: 17, fontWeight: "700", color: "#111827",
    textAlign: "center", marginBottom: 4,
  },
  modalSubtitle: {
    fontSize: 13, color: "#9ca3af",
    textAlign: "center", marginBottom: 22,
  },
  modalBtn: {
    width: "100%",
    flexDirection: "row", alignItems: "center", justifyContent: "center",
    borderRadius: 14, paddingVertical: 15,
    marginBottom: 10,
  },
  modalBtnText: { color: "#fff", fontSize: 15, fontWeight: "700" },
  modalCancel:  { paddingVertical: 10, marginTop: 2 },
  modalCancelText: { fontSize: 14, color: "#9ca3af", fontWeight: "500" },
});

export default OfficialRecipeDetailScreen;

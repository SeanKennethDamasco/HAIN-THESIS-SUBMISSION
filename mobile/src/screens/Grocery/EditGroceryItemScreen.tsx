import React, { useState, useRef, useEffect, useCallback } from "react";
import {
  View,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Modal,
  Platform,
  LayoutAnimation,
  UIManager,
  ActivityIndicator,
  Animated,
  PanResponder,
} from "react-native";
import KeyboardAvoidingView from "../../components/KeyboardAvoidingView";
import Image from "../../components/CachedImage";
import Text from "../../components/Text";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import {
  useNavigation,
  useRoute,
  NavigationProp,
  RouteProp,
} from "@react-navigation/native";
import { RootStackParamList } from "../../navigation/types";
import { usePantryStore } from "../../store/pantryStore";
import { parseGroceryMeta, useGroceryStore } from "../../store/groceryStore";
import { useModalStore } from "../../store/modalStore";
import {
  PANTRY_CATEGORIES,
  CategoryIcon,
  GROCERY_TO_PANTRY_CATEGORY,
  suggestPantryCategory,
} from "../../constants/groceryCategories";
import {
  groceryApi,
  GroceryItem as APIGroceryItem,
} from "../../api/groceryApi";
import { pantryApi, MealSuggestion } from "../../api/pantryApi";
import recipesApi from "../../api/recipesApi";
import DateTimePicker from "@react-native-community/datetimepicker";
import { hainAlert, hainConfirm } from "../../components/hainAlert";
import { showPantryChange } from "../../components/PantryChangePopup";
import { showPlanLimit } from "../../utils/planUpsell";
import { useAuthStore } from "../../store/authStore";
import { containsBlockedWord } from "../../constants/blockedWords";
import { onOfflineSynced } from "../../utils/offlineSync";
import PendingSyncBadge from "../../components/PendingSyncBadge";

import SheetModal, { SheetSlide, SheetPage } from "../../components/SheetModal";
import { useFormatAmount } from "../../utils/formatAmount";
import AmountInput from "../../components/AmountInput";
import { QUANTITY_UNITS, QuantityUnit, amountKeyboardFor, validateAmountForUnit } from "../../constants/units";
import { SkeletonList } from "../../components/Skeleton";
if (
  Platform.OS === "android" &&
  UIManager.setLayoutAnimationEnabledExperimental
) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

// ─── Types ────────────────────────────────────────────────────────────────────

type ItemState = "unchecked" | "checked" | "added";

// Shared with the pantry and recipe forms (constants/units).
const UNIT_OPTIONS = QUANTITY_UNITS;
type UnitType = QuantityUnit;

type GroceryItem = {
  id: string;
  name: string;
  category: string;
  quantity: string;
  unit: UnitType;
  bestBefore: string;
  bestBeforeDate: Date;
  count: number;
  state: ItemState;
};

type PantryModalItem = {
  id: string;
  name: string;
  category: string;
  quantity: string;
  unit: UnitType;
  bestBefore: string;
  bestBeforeDate: Date;
  showDatePicker: boolean;
  showUnitPicker: boolean;
  showCategoryPicker: boolean;
};

// ─── Constants ────────────────────────────────────────────────────────────────

type MCIcon = React.ComponentProps<typeof MaterialCommunityIcons>["name"];

const FOLDER_ICON_COLOR = "#c2622a";

// ─── Food Validation ──────────────────────────────────────────────────────────
// Block clearly non-food items. Check runs client-side before any API call.

const NON_FOOD_KEYWORDS = [
  // Hygiene / personal care
  "soap", "shampoo", "conditioner", "lotion", "moisturizer", "perfume",
  "cologne", "deodorant", "toothbrush", "toothpaste", "mouthwash", "razor",
  "feminine pad", "diaper", "sanitary",
  // Cleaning
  "detergent", "bleach", "fabric softener", "dishwashing", "cleaning",
  "disinfectant", "floor wax", "toilet bowl", "feather duster", "broom",
  "mop", "sponge", "scrubber",
  // Electronics / appliances
  "phone", "charger", "laptop", "computer", "tablet", "earphone", "speaker",
  "battery", "bulb", "cable", "electronics",
  // Clothing / accessories
  "shirt", "pants", "dress", "shorts", "underwear", "socks", "shoes",
  "sandals", "jacket", "hat", "bag", "belt", "wallet",
  // Stationery / misc
  "pen", "pencil", "notebook", "paper", "book", "scissors", "tape",
  "glue", "folder",
];

const isFoodItem = (name: string): boolean => {
  const lower = name.toLowerCase().trim();
  return !NON_FOOD_KEYWORDS.some((kw) => lower.includes(kw));
};

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Strip parenthetical qualifiers and normalize for comparison.
 *  "chicken breast (boneless)" → "chicken breast"
 *  "siling haba (long green pepper)" → "siling haba"
 */
const normalizeName = (name: string): string =>
  name.toLowerCase().replace(/\s*\(.*?\)/g, "").trim();

/** Returns true if grocery item name fuzzy-matches a pantry item name. */
const isInPantry = (groceryName: string, pantryNames: string[]): boolean => {
  const g = normalizeName(groceryName);
  return pantryNames.some((p) => {
    const pn = normalizeName(p);
    return pn === g || pn.includes(g) || g.includes(pn);
  });
};

/** Format quantity string: "355.000" → "355", "2.500" → "2.5", "2.75" → "2.75" */
const formatQty = (q: string): string => {
  const n = parseFloat(q);
  if (isNaN(n)) return q;
  return String(parseFloat(n.toFixed(3)));
};

const toValidUnit = (unit: string | null | undefined): UnitType => {
  if (unit && (UNIT_OPTIONS as readonly string[]).includes(unit)) {
    return unit as UnitType;
  }
  return "g";
};

/**
 * Map a backend GroceryItem to the local UI GroceryItem type.
 * Category is resolved from notes.category first, then API category, then fallback.
 * is_purchased: true  → state "added"  (stays visible in ADDED TO PANTRY — Rule 3)
 * is_purchased: false → state "unchecked"
 */
const mapApiItem = (
  apiItem: APIGroceryItem,
  fallbackCategory: string,
): GroceryItem => {
  const meta = parseGroceryMeta(apiItem.notes);
  return {
    id: apiItem.grocery_item_id,
    name: apiItem.ingredient_name,
    category: meta.category || apiItem.category || fallbackCategory,
    quantity: apiItem.quantity ?? "",
    unit: toValidUnit(apiItem.unit),
    bestBefore: "",
    bestBeforeDate: new Date(),
    count: 1,
    state: apiItem.is_purchased ? "added" : "unchecked",
  };
};

// ─── SwipeableGroceryItem ─────────────────────────────────────────────────────

type SwipeableGroceryItemProps = {
  item: GroceryItem;
  onToggle: (id: string) => void;
  onStepCount: (id: string, delta: number) => void;
  onDelete: (id: string) => void;
  onEdit: (item: GroceryItem) => void;
  showDivider: boolean;
};

const ITEM_ACTIONS_WIDTH = 128; // edit (64) + delete (64)

const SwipeableGroceryItem: React.FC<SwipeableGroceryItemProps> = ({
  item,
  onToggle,
  onStepCount,
  onDelete,
  onEdit,
  showDivider,
}) => {
  const fmtAmount = useFormatAmount();
  const translateX = useRef(new Animated.Value(0)).current;
  const isOpenRef = useRef(false);

  const snapTo = (open: boolean) => {
    isOpenRef.current = open;
    Animated.spring(translateX, {
      toValue: open ? -ITEM_ACTIONS_WIDTH : 0,
      useNativeDriver: true,
      friction: 8,
      tension: 70,
      restDisplacementThreshold: 0.1,
      restSpeedThreshold: 0.1,
    }).start();
  };

  const panResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_e, gs) =>
        Math.abs(gs.dx) > 10 && Math.abs(gs.dx) > Math.abs(gs.dy) * 2.5,
      onPanResponderMove: (_e, gs) => {
        const base = isOpenRef.current ? -ITEM_ACTIONS_WIDTH : 0;
        const next = base + gs.dx;
        translateX.setValue(Math.min(0, Math.max(-ITEM_ACTIONS_WIDTH, next)));
      },
      onPanResponderRelease: (_e, gs) => {
        const base = isOpenRef.current ? -ITEM_ACTIONS_WIDTH : 0;
        const current = base + gs.dx;
        // Swipe reveals and stays open — deleting only happens via an
        // explicit tap on the trash button, never from a full swipe.
        snapTo(current < -ITEM_ACTIONS_WIDTH / 2);
      },
      // Once the swipe has started, don't let the list scroll take it over.
      onPanResponderTerminationRequest: () => false,
      onPanResponderTerminate: () => snapTo(isOpenRef.current),
    }),
  ).current;

  const isChecked = item.state === "checked";
  const isAdded   = item.state === "added";

  return (
    <View>
      <View style={{ overflow: "hidden" }}>
        {/* Edit + delete zone */}
        <View
          style={{
            position: "absolute",
            top: 0, bottom: 0, left: 0, right: 0,
            flexDirection: "row",
            alignItems: "stretch",
            justifyContent: "flex-end",
          }}
        >
          <TouchableOpacity
            onPress={() => { snapTo(false); onEdit(item); }}
            style={{ backgroundColor: "#194132", width: 64, alignItems: "center", justifyContent: "center" }}
          >
            <Ionicons name="pencil-outline" size={20} color="#fff" />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => { snapTo(false); onDelete(item.id); }}
            style={{ backgroundColor: "#ef4444", width: 64, alignItems: "center", justifyContent: "center" }}
          >
            <Ionicons name="trash-outline" size={20} color="#fff" />
          </TouchableOpacity>
        </View>

        {/* Swipeable card */}
        <Animated.View
          style={{ transform: [{ translateX }], backgroundColor: "#fff" }}
          {...panResponder.panHandlers}
        >
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              paddingHorizontal: 16,
              paddingVertical: 14,
            }}
          >
            {/* Checkbox / added indicator */}
            {isAdded ? (
              <View
                style={{
                  width: 22, height: 22, borderRadius: 6,
                  backgroundColor: "#bbf7d0",
                  alignItems: "center", justifyContent: "center",
                  marginRight: 12,
                }}
              >
                <Ionicons name="checkmark" size={13} color="#15803d" />
              </View>
            ) : (
              <TouchableOpacity
                onPress={() => onToggle(item.id)}
                style={{
                  width: 22, height: 22, borderRadius: 6,
                  borderWidth: 1.5,
                  borderColor: "#c2622a",
                  backgroundColor: isChecked ? "#c2622a" : "#fff",
                  alignItems: "center", justifyContent: "center",
                  marginRight: 12,
                }}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                {isChecked && <Ionicons name="checkmark" size={13} color="#fff" />}
              </TouchableOpacity>
            )}

            {/* Name — tap to check off, long-press to edit */}
            <TouchableOpacity
              onPress={() => !isAdded && onToggle(item.id)}
              onLongPress={() => !isAdded && onEdit(item)}
              delayLongPress={350}
              style={{ flex: 1, marginRight: 8, flexDirection: "row", alignItems: "center" }}
              activeOpacity={isAdded ? 1 : 0.7}
            >
              <Text
                style={{
                  flexShrink: 1,
                  fontSize: 15,
                  color: isAdded || isChecked ? "#9ca3af" : "#1f2937",
                  textDecorationLine: isAdded || isChecked ? "line-through" : "none",
                }}
                numberOfLines={1}
              >
                {item.name}
              </Text>
              <PendingSyncBadge id={item.id} compact />
            </TouchableOpacity>

            {/* Quantity + unit (only if set) */}
            {item.quantity ? (
              <Text
                style={{
                  fontSize: 13,
                  color: isAdded || isChecked ? "#9ca3af" : "#6b7280",
                  marginRight: 8,
                }}
              >
                {fmtAmount(formatQty(item.quantity))}{item.unit}
              </Text>
            ) : null}

            {/* Right: count stepper or Added ✓ */}
            {isAdded ? (
              <Text style={{ fontSize: 12, color: "#194132" }}>Added ✓</Text>
            ) : (
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  borderWidth: 1,
                  borderColor: "#e5e7eb",
                  borderRadius: 999,
                  overflow: "hidden",
                }}
              >
                <TouchableOpacity
                  onPress={() => onStepCount(item.id, -1)}
                  style={{ paddingHorizontal: 8, paddingVertical: 4 }}
                  hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                >
                  <Text style={{ fontSize: 14, color: "#6b7280", lineHeight: 16 }}>−</Text>
                </TouchableOpacity>
                <Text
                  style={{
                    fontSize: 13, fontWeight: "600", color: "#1f2937",
                    minWidth: 16, textAlign: "center",
                  }}
                >
                  {item.count}
                </Text>
                <TouchableOpacity
                  onPress={() => onStepCount(item.id, 1)}
                  style={{ paddingHorizontal: 8, paddingVertical: 4 }}
                  hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                >
                  <Text style={{ fontSize: 14, color: "#6b7280", lineHeight: 16 }}>+</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        </Animated.View>
      </View>

      {showDivider && (
        <View style={{ height: 1, backgroundColor: "#f3f4f6", marginHorizontal: 16 }} />
      )}
    </View>
  );
};

// ─── Main Component ───────────────────────────────────────────────────────────

export default function EditGroceryItemScreen() {
  const fmtAmount = useFormatAmount();
  const route      = useRoute<RouteProp<RootStackParamList, "GroceryItem">>();
  const navigation = useNavigation<NavigationProp<RootStackParamList>>();
  const { folderId, folderName, folderCategory } = route.params;
  const { showModal } = useModalStore();
  const { folders } = useGroceryStore();
  const folder = folders.find((f) => f.id === folderId);
  const isMealFolder = folderCategory === "Meals & Recipe";
  const { addItemsBatch, isLoading: isPantryLoading } = usePantryStore();

  const [items, setItems]               = useState<GroceryItem[]>([]);
  const [isLoadingItems, setIsLoading]  = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [recipeIdeas, setRecipeIdeas]           = useState<MealSuggestion[]>([]);
  const [isLoadingRecipeIdeas, setIsLoadingRecipeIdeas] = useState(false);
  // Recipe Ideas is a Pro feature. Free and Basic users see blurred preview
  // cards (plain recipe photos — no AI call, so it doesn't use their weekly
  // AI suggestions) and an offer to upgrade when they tap.
  const subscriptionTier = useAuthStore((s) => s.user?.subscription_tier ?? "free");
  const canSeeRecipeIdeas = subscriptionTier === "pro" || subscriptionTier === "premium";
  const [lockedPreviewImages, setLockedPreviewImages] = useState<string[]>([]);

  const uncheckedItems = items.filter((i) => i.state === "unchecked");
  const checkedItems   = items.filter((i) => i.state === "checked");
  const addedItems     = items.filter((i) => i.state === "added");
  const hasChecked     = checkedItems.length > 0;

  const [showAddItemModal,     setShowAddItemModal]     = useState(false);
  const [showAddToPantryModal, setShowAddToPantryModal] = useState(false);
  const [showResetConfirm,     setShowResetConfirm]     = useState(false);

  // ── Add/Edit Item modal state ──────────────────────────────────────────────
  const [newItemName,           setNewItemName]           = useState("");
  const [newItemNameError,      setNewItemNameError]      = useState("");
  const [newItemQuantity,       setNewItemQuantity]       = useState("");
  const [newItemUnit,           setNewItemUnit]           = useState<UnitType>("g");
  const [showNewItemUnitPicker, setShowNewItemUnitPicker] = useState(false);
  const [newItemCount,          setNewItemCount]          = useState(1);
  const [editingItemId,         setEditingItemId]         = useState<string | null>(null);
  // Items filled in with "Add another item", saved together at the end.
  const [queuedItems, setQueuedItems] = useState<
    { key: string; name: string; quantity: string; unit: UnitType; count: number }[]
  >([]);

  // ── Add to Pantry modal state ──────────────────────────────────────────────
  const [pantryItems, setPantryItems]   = useState<PantryModalItem[]>([]);
  const iosDatePickerItemId             = useRef<string | null>(null);

  // ── Edit Item modal state ──────────────────────────────────────────────────
  const [editingItem,        setEditingItem]        = useState<GroceryItem | null>(null);
  const [editItemName,       setEditItemName]       = useState("");
  const [editItemNameError,  setEditItemNameError]  = useState("");
  const [editItemQuantity,   setEditItemQuantity]   = useState("");
  const [editItemUnit,       setEditItemUnit]       = useState<UnitType>("g");
  const [showEditUnitPicker, setShowEditUnitPicker] = useState(false);
  const [isSavingEdit,       setIsSavingEdit]       = useState(false);

  // ─── Load items from backend ───────────────────────────────────────────────

  const loadGroceryItems = useCallback(async () => {
    setIsLoading(true);
    try {
      const [apiItems, currentPantry] = await Promise.all([
        groceryApi.getGroceryItems(),
        import("../../api/pantryApi").then((m) => m.pantryApi.getPantryItems()),
      ]);
      // Filter by folderId stored in notes JSON — this is the authoritative link.
      const filtered = apiItems.filter(
        (item) => parseGroceryMeta(item.notes).folderId === folderId,
      );
      const pantryNames = currentPantry.map((p: any) => p.ingredient_name as string);
      LayoutAnimation.configureNext(
        LayoutAnimation.create(250, "easeInEaseOut", "opacity"),
      );
      setItems(
        filtered.map((a) => {
          const mapped = mapApiItem(a, folderCategory);
          const inPantry = isInPantry(mapped.name, pantryNames);
          // Pantry is the source of truth:
          // - in pantry → "added" regardless of DB flag
          // - NOT in pantry → "unchecked" (even if DB says is_purchased)
          return { ...mapped, state: inPantry ? "added" as const : "unchecked" as const };
        }),
      );
    } catch {
      hainAlert("Error", "Failed to load grocery items.");
    } finally {
      setIsLoading(false);
    }
  }, [folderId, folderCategory]);

  useEffect(() => {
    loadGroceryItems();
  }, [loadGroceryItems]);

  // Offline changes just reached the server — reload so rows get their real ids.
  useEffect(() => onOfflineSynced(() => { loadGroceryItems(); }), [loadGroceryItems]);

  // Surface recipe ideas based on this folder's items (skip meal folders —
  // those already came from a specific recipe).
  useEffect(() => {
    if (isMealFolder || items.length === 0) {
      setRecipeIdeas([]);
      return;
    }
    let cancelled = false;
    if (!canSeeRecipeIdeas) {
      // Locked: just a few recipe photos to blur behind the lock — from the
      // cached recipe list, not the AI.
      const firstItem = items[0]?.name;
      const toImages = (list: { food_image?: string }[]) =>
        list.map((r) => r.food_image).filter((u): u is string => !!u).slice(0, 3);
      recipesApi
        .getRecipes({ search: firstItem, limit: 6 })
        .then(async (found) => {
          const images = toImages(found);
          return images.length > 0 ? images : toImages(await recipesApi.getRecipes({ limit: 6 }));
        })
        .then((images) => {
          if (!cancelled) setLockedPreviewImages(images);
        })
        .catch(() => {
          if (!cancelled) setLockedPreviewImages([]);
        });
      return () => {
        cancelled = true;
      };
    }
    setIsLoadingRecipeIdeas(true);
    const ingredientNames = Array.from(new Set(items.map((i) => i.name)));
    pantryApi
      .suggestForIngredients(ingredientNames)
      .then((suggestions) => {
        if (!cancelled) setRecipeIdeas(suggestions.slice(0, 5));
      })
      .catch(() => {
        if (!cancelled) setRecipeIdeas([]);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingRecipeIdeas(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isMealFolder, items.length, canSeeRecipeIdeas]);

  const showRecipeIdeasUpsell = () =>
    hainAlert(
      "Unlock Recipe Ideas",
      "Upgrade to HAIN Pro to see dishes you can cook with this grocery list, plus unlimited AI meal suggestions and meal plans.",
      [
        { text: "Not now", style: "cancel" },
        {
          text: "See Plans",
          onPress: () =>
            navigation.navigate("Main", {
              screen: "ProfileTab",
              params: { screen: "Subscriptions", params: { initialPlan: "pro" } },
            }),
        },
      ],
      { icon: "lock-closed-outline", variant: "confirm" },
    );

  const openRecipeIdea = (suggestion: MealSuggestion) => {
    navigation.navigate("SuggestionDetail", {
      recipeId: suggestion.recipe_id,
      suggestionId: suggestion.suggestion_id,
      name: suggestion.name,
      description: suggestion.description,
      food_image: suggestion.food_image,
      cooking_time: suggestion.cooking_time,
      servings: suggestion.servings,
      region: suggestion.region,
      matched_ingredients: suggestion.matched_ingredients,
      missing_ingredients: suggestion.missing_ingredients,
      ingredients: suggestion.ingredients,
      instructions: suggestion.instructions,
    });
  };

  // ─── Handlers ─────────────────────────────────────────────────────────────

  const handleToggleItem = (id: string) => {
    LayoutAnimation.configureNext(
      LayoutAnimation.create(200, "easeInEaseOut", "opacity"),
    );
    setItems((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        if (item.state === "unchecked") return { ...item, state: "checked" };
        if (item.state === "checked")   return { ...item, state: "unchecked" };
        return item;
      }),
    );
  };

  const handleStepCount = (id: string, delta: number) => {
    setItems((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, count: Math.max(1, item.count + delta) } : item,
      ),
    );
  };

  /**
   * Optimistically removes item from UI, then deletes from backend.
   * If the API call fails, re-syncs from backend so the item reappears.
   */
  const handleDeleteItem = (id: string) => {
    const item = items.find((i) => i.id === id);
    hainAlert(
      "Delete Item",
      `Are you sure you want to delete "${item?.name ?? "this item"}" from this list?`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Delete", style: "destructive", onPress: () => doDeleteItem(id) },
      ],
    );
  };

  const doDeleteItem = (id: string) => {
    LayoutAnimation.configureNext(
      LayoutAnimation.create(200, "easeInEaseOut", "opacity"),
    );
    setItems((prev) => prev.filter((item) => item.id !== id));
    groceryApi.deleteGroceryItem(id).catch(() => {
      hainAlert("Error", "Failed to delete item.");
      loadGroceryItems();
    });
  };

  const handleEditItem = (item: GroceryItem) => {
    setEditingItem(item);
    setEditItemName(item.name);
    setEditItemNameError("");
    setEditItemQuantity(item.quantity || "");
    setEditItemUnit(item.unit || "g");
    setShowEditUnitPicker(false);
  };

  const handleConfirmEditItem = async () => {
    if (!editingItem) return;
    const trimmedName = editItemName.trim();
    const renamed = trimmedName !== editingItem.name;
    if (renamed) {
      const nameError = validateGroceryItemName(trimmedName);
      if (nameError) {
        setEditItemNameError(nameError);
        return;
      }
    }
    const quantityError = validateAmountForUnit(editItemQuantity, editItemUnit);
    if (quantityError) {
      hainAlert("Check the Quantity", quantityError);
      return;
    }
    setIsSavingEdit(true);
    try {
      const updated = await groceryApi.updateGroceryItem(editingItem.id, {
        ...(renamed ? { name: trimmedName } : {}),
        quantity: editItemQuantity.trim(),
        unit: editItemUnit,
      });
      setItems((prev) =>
        prev.map((i) =>
          i.id === editingItem.id
            ? {
                ...i,
                name: renamed ? updated?.ingredient_name || trimmedName : i.name,
                quantity: editItemQuantity.trim(),
                unit: editItemUnit,
              }
            : i,
        ),
      );
      setEditingItem(null);
    } catch {
      hainAlert("Error", "Failed to update item.");
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleReset = () => {
    setItems((prev) => prev.map((item) => ({ ...item, state: "unchecked" })));
    setShowResetConfirm(false);
  };

  const handleAddToPantry = () => {
    if (!hasChecked) return;
    setPantryItems(
      checkedItems.map((item) => {
        // The item's own name decides first ("Tofu" → Others, "Soy sauce" →
        // Condiments), then the folder's category. Folders like Meals & Recipe
        // or Shop hold mixed items, so their category alone isn't used.
        const pantryCategory =
          suggestPantryCategory(item.name) ??
          GROCERY_TO_PANTRY_CATEGORY[item.category] ??
          "Others";
        return {
          id: item.id,
          name: item.name,
          category: pantryCategory,
          quantity: item.quantity || String(item.count),
          unit: item.unit,
          bestBefore: "",
          bestBeforeDate: new Date(),
          showDatePicker: false,
          showUnitPicker: false,
          showCategoryPicker: false,
        };
      }),
    );
    setShowAddToPantryModal(true);
  };

  const handleConfirmAddToPantry = async () => {
    const badAmount = pantryItems.find((i) => validateAmountForUnit(i.quantity, i.unit));
    if (badAmount) {
      hainAlert("Check the Quantity", `${badAmount.name}: ${validateAmountForUnit(badAmount.quantity, badAmount.unit)}`);
      return;
    }

    // Validate: every item must have a pantry category selected.
    const missing = pantryItems.find((i) => !i.category);
    if (missing) {
      hainAlert(
        "Category Required",
        `Please select a pantry category for "${missing.name}" before continuing.`,
      );
      return;
    }

    setIsSubmitting(true);
    try {
      // 1. Build the batch payload — one entry per pantry item.
      const pantryPayloads = pantryItems.map((pItem) => ({
        name: pItem.name,
        category: pItem.category || undefined,
        quantity: pItem.quantity || undefined,
        unit: pItem.quantity ? pItem.unit : undefined,
        expiryDate: pItem.bestBefore
          ? pItem.bestBeforeDate.toISOString().split("T")[0]
          : undefined,
      }));

      // 2. Create all pantry items with a single server refresh at the end.
      //    This avoids N intermediate refreshes and the isLoading flicker
      //    that caused transient duplicate pantry_id key warnings.
      await addItemsBatch(pantryPayloads);

      // 3. Mark all grocery items as purchased in parallel (independent calls).
      await Promise.all(pantryItems.map((pItem) => groceryApi.markAsPurchased(pItem.id)));

      // 4. Move checked items to "added" — they stay visible (Rule 3).
      LayoutAnimation.configureNext(
        LayoutAnimation.create(200, "easeInEaseOut", "opacity"),
      );
      setItems((prev) =>
        prev.map((item) =>
          item.state === "checked" ? { ...item, state: "added" } : item,
        ),
      );
      setShowAddToPantryModal(false);

      // Check if ALL items are now added (none left unchecked)
      const allDone = uncheckedItems.length === 0;

      if (isMealFolder && allDone) {
        showModal({
          title: "Ready to Cook! 🍳",
          message: `All ingredients for "${folderName}" are in your pantry. Want to cook this meal now?`,
          imageUrl: folder?.imageUrl,
          buttons: [
            {
              label: "Later",
              style: "secondary",
              onPress: () => {},
            },
            {
              label: "Cook Now!",
              style: "primary",
              onPress: async () => {
                const mealName = folderName.replace(/ Ingredient List$/i, "").trim();
                let resolvedRecipeId = folder?.recipeId;
                // If recipeId not stored in folder, search by meal name via /meals/browse
                if (!resolvedRecipeId) {
                  try {
                    const results = await recipesApi.getRecipes({ search: mealName, limit: 1 });
                    resolvedRecipeId = results[0]?.id;
                  } catch {
                    // proceed without recipeId — screen will show fallback
                  }
                }
                navigation.navigate("SuggestionDetail", {
                  recipeId: resolvedRecipeId,
                  name: mealName,
                  description: "",
                  food_image: folder?.imageUrl,
                  cooking_time: "",
                  servings: 4,
                  region: "",
                  matched_ingredients: [],
                  missing_ingredients: [],
                  ingredients: [],
                  instructions: [],
                });
              },
            },
          ],
        });
      } else {
        showPantryChange({ action: "added", names: pantryItems.map((p) => p.name) });
      }
    } catch {
      showModal({
        title: "Something went wrong",
        message: "Failed to add some items. Please try again.",
        buttons: [{ label: "OK", style: "secondary", onPress: () => {} }],
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const updatePantryItem = (id: string, patch: Partial<PantryModalItem>) => {
    setPantryItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    );
  };

  // Clears the fields for the next item (keeps items already queued).
  const resetAddItemFields = () => {
    setNewItemName("");
    setNewItemNameError("");
    setNewItemQuantity("");
    setNewItemUnit("g");
    setShowNewItemUnitPicker(false);
    setNewItemCount(1);
  };

  const closeAddItemModal = async () => {
    if (queuedItems.length > 0) {
      const discard = await hainConfirm(
        "Discard Items?",
        `You have ${queuedItems.length} item${queuedItems.length > 1 ? "s" : ""} ready to add. Close without adding ${queuedItems.length > 1 ? "them" : "it"}?`,
        { confirmText: "Discard", cancelText: "Keep Editing", destructive: true },
      );
      if (!discard) return;
    }
    setShowAddItemModal(false);
    resetAddItemFields();
    setEditingItemId(null);
    setQueuedItems([]);
  };

  // One clean food item per entry — no commas/lists or foul words.
  const validateGroceryItemName = (name: string): string | null => {
    if (!name) return "Please enter an item name";
    if (/[,;\n]/.test(name)) return 'Add one item at a time. Use "Add another item" for more.';
    if (containsBlockedWord(name)) return "Please use an appropriate item name.";
    if (!isFoodItem(name)) return "Only food items are allowed in Grocery List";
    return null;
  };

  // "Add another item": keep this one in the list and clear the form.
  const handleAddAnotherItem = () => {
    const trimmed = newItemName.trim();
    const error = validateGroceryItemName(trimmed);
    if (error) {
      setNewItemNameError(error);
      return;
    }
    const amountError = validateAmountForUnit(newItemQuantity, newItemUnit);
    if (amountError) {
      hainAlert("Check the Quantity", amountError);
      return;
    }
    if (queuedItems.some((q) => q.name.toLowerCase() === trimmed.toLowerCase())) {
      setNewItemNameError(`"${trimmed}" is already in this list.`);
      return;
    }
    setQueuedItems((prev) => [
      ...prev,
      {
        key: `${Date.now()}-${prev.length}`,
        name: trimmed,
        quantity: newItemQuantity.trim(),
        unit: newItemUnit,
        count: newItemCount,
      },
    ]);
    resetAddItemFields();
  };

  const openEditItemModal = (item: GroceryItem) => {
    setEditingItemId(item.id);
    setNewItemName(item.name);
    setNewItemQuantity(item.quantity || "");
    setNewItemUnit(item.unit);
    setNewItemCount(item.count);
    setShowAddItemModal(true);
  };

  const handleConfirmAddItem = async () => {
    const trimmed = newItemName.trim();
    // Adding only the queued items (the form was left empty) is fine.
    if (!editingItemId && !trimmed && queuedItems.length > 0) {
      await saveNewItems([]);
      return;
    }
    const nameError = validateGroceryItemName(trimmed);
    if (nameError) {
      setNewItemNameError(nameError);
      return;
    }
    const amountError = validateAmountForUnit(newItemQuantity, newItemUnit);
    if (amountError) {
      hainAlert("Check the Quantity", amountError);
      return;
    }
    if (!editingItemId) {
      if (queuedItems.some((q) => q.name.toLowerCase() === trimmed.toLowerCase())) {
        setNewItemNameError(`"${trimmed}" is already in this list.`);
        return;
      }
      await saveNewItems([
        {
          key: "current",
          name: trimmed,
          quantity: newItemQuantity.trim(),
          unit: newItemUnit,
          count: newItemCount,
        },
      ]);
      return;
    }
    setIsSubmitting(true);
    try {
      if (editingItemId) {
        const updated = await groceryApi.updateGroceryItem(editingItemId, {
          name: trimmed,
          quantity: newItemQuantity.trim() || undefined,
          unit: newItemQuantity.trim() ? newItemUnit : undefined,
        });
        LayoutAnimation.configureNext(
          LayoutAnimation.create(200, "easeInEaseOut", "opacity"),
        );
        const mapped = mapApiItem(updated, folderCategory);
        setItems((prev) =>
          prev.map((it) =>
            it.id === editingItemId
              ? { ...mapped, state: it.state, count: newItemCount }
              : it,
          ),
        );
        closeAddItemModal();
      }
    } catch (err: any) {
      console.error("EDIT GROCERY ERROR", err?.response?.data ?? err?.message ?? err);
      hainAlert("Error", "Failed to update item. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  // Saves the queued items plus `extra` (the item still in the form), one by
  // one. If one fails, the ones before it stay saved and the rest stay in
  // the list so the user can retry.
  const saveNewItems = async (extra: typeof queuedItems) => {
    const toSave = [...queuedItems, ...extra];
    setIsSubmitting(true);
    let saved = 0;
    try {
      for (const entry of toSave) {
        const payload = {
          name: entry.name,
          category: folderCategory !== "No Category" ? folderCategory : undefined,
          quantity: entry.quantity || undefined,
          unit: entry.quantity ? entry.unit : undefined,
          // folderId and category stored in notes for folder-item linking
          notes: JSON.stringify({ folderId, category: folderCategory }),
        };
        const created = await groceryApi.addGroceryItem(payload);
        LayoutAnimation.configureNext(
          LayoutAnimation.create(200, "easeInEaseOut", "opacity"),
        );
        const newItem = mapApiItem(created, folderCategory);
        setItems((prev) => [...prev, { ...newItem, count: entry.count }]);
        saved += 1;
      }
      setQueuedItems([]);
      setShowAddItemModal(false);
      resetAddItemFields();
    } catch (err: any) {
      console.error("ADD GROCERY ERROR", err?.response?.data ?? err?.message ?? err);
      const remaining = toSave.slice(saved);
      setQueuedItems(remaining.map((q, i) => ({ ...q, key: `${Date.now()}-${i}` })));
      resetAddItemFields();
      if (err?.response?.data?.limit_reached) {
        setShowAddItemModal(false);
        showPlanLimit({
          message: `${saved > 0 ? `${saved} item${saved > 1 ? "s were" : " was"} added. ` : ""}Your plan allows ${err.response.data.limit} grocery items.`,
        });
        return;
      }
      hainAlert(
        "Couldn't Add Item",
        `${saved > 0 ? `${saved} item${saved > 1 ? "s were" : " was"} added. ` : ""}"${remaining[0]?.name ?? "An item"}" wasn't added: ${err?.response?.data?.error || "please try again."}`,
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  // ─── Section renderer ──────────────────────────────────────────────────────

  const renderSection = (
    label: string,
    sectionItems: GroceryItem[],
    isFirst: boolean,
  ) => {
    if (sectionItems.length === 0) return null;
    return (
      <View key={label} style={{ marginTop: isFirst ? 0 : 20 }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
          <Text
            style={{
              fontSize: 11, fontWeight: "700", color: "#9ca3af",
              letterSpacing: 0.8, textTransform: "uppercase",
            }}
          >
            {label}
          </Text>
          {isFirst && (
            <View style={{ flexDirection: "row", alignItems: "center" }}>
              <Ionicons name="swap-horizontal" size={12} color="#9ca3af" />
              <Text style={{ fontSize: 11, color: "#9ca3af", marginLeft: 4 }}>
                Swipe to edit/remove an item
              </Text>
            </View>
          )}
        </View>
        <View style={{ height: 1, backgroundColor: "#e5e7eb", marginBottom: 12 }} />
        <View
          style={{
            backgroundColor: "#fff",
            borderRadius: 16,
            overflow: "hidden",
            shadowColor: "#000",
            shadowOffset: { width: 0, height: 2 },
            shadowOpacity: 0.06,
            shadowRadius: 8,
            elevation: 2,
          }}
        >
          {sectionItems.map((item, index) => (
            <SwipeableGroceryItem
              key={item.id}
              item={item}
              onToggle={handleToggleItem}
              onStepCount={handleStepCount}
              onDelete={handleDeleteItem}
              onEdit={handleEditItem}
              showDivider={index < sectionItems.length - 1}
            />
          ))}
        </View>
      </View>
    );
  };

  // ─── Add Item Modal ────────────────────────────────────────────────────────

  const renderAddItemModal = () => (
    <SheetModal
      visible={showAddItemModal}
      animationType="slide"
      onRequestClose={closeAddItemModal}
        statusBarTranslucent
      >
        <SheetPage onBackdropPress={closeAddItemModal}>
      <SafeAreaView style={{ flex: 1, backgroundColor: "#fff" }} edges={["bottom"]}>
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === "ios" ? "padding" : "height"}
        >
          {/* Header */}
          <View
            style={{
              flexDirection: "row", alignItems: "center",
              paddingHorizontal: 20, paddingVertical: 14,
              borderBottomWidth: 1, borderBottomColor: "#f3f4f6",
            }}
          >
            <TouchableOpacity
              onPress={closeAddItemModal}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            >
              <Ionicons name="close" size={26} color="#374151" />
            </TouchableOpacity>
            <View style={{ flex: 1, alignItems: "center" }}>
              <Text style={{ fontSize: 17, fontWeight: "700", color: "#1f2937" }}>
                {editingItemId ? "Edit Item" : "Add Item"}
              </Text>
            </View>
            <View style={{ width: 26 }} />
          </View>

          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 24, paddingBottom: 120 }}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {/* Items already filled in with "Add another item" */}
            {!editingItemId && queuedItems.length > 0 && (
              <View style={{ marginBottom: 20 }}>
                <Text style={{ fontSize: 13, fontWeight: "600", color: "#6b7280", marginBottom: 8 }}>
                  Ready to add ({queuedItems.length})
                </Text>
                <View style={{ gap: 8 }}>
                  {queuedItems.map((q) => (
                    <View
                      key={q.key}
                      style={{
                        flexDirection: "row", alignItems: "center",
                        backgroundColor: "#fff7ed", borderRadius: 12,
                        paddingVertical: 10, paddingLeft: 12, paddingRight: 8,
                      }}
                    >
                      {/* Neutral icon: a folder can hold any kind of
                          ingredient, so its category icon would mislabel them. */}
                      <View style={{ marginRight: 10 }}>
                        <CategoryIcon label="No Category" size={22} color={FOLDER_ICON_COLOR} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 14, fontWeight: "600", color: "#1f2937" }} numberOfLines={1}>
                          {q.name}
                        </Text>
                        <Text style={{ fontSize: 12, color: "#9ca3af" }} numberOfLines={1}>
                          {[q.quantity ? `${fmtAmount(q.quantity)} ${q.unit}` : null, `× ${q.count}`]
                            .filter(Boolean)
                            .join(" · ")}
                        </Text>
                      </View>
                      <TouchableOpacity
                        onPress={() => setQueuedItems((prev) => prev.filter((x) => x.key !== q.key))}
                        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                        accessibilityLabel={`Remove ${q.name}`}
                      >
                        <Ionicons name="close-circle" size={22} color="#9ca3af" />
                      </TouchableOpacity>
                    </View>
                  ))}
                </View>
              </View>
            )}

            {/* Name */}
            <View style={{ marginBottom: 16 }}>
              <Text style={{ fontSize: 13, fontWeight: "600", color: "#374151", marginBottom: 6 }}>
                Item Name
              </Text>
              <TextInput
                style={{
                  backgroundColor: "#f9fafb", borderRadius: 10,
                  borderWidth: 1, borderColor: newItemNameError ? "#ef4444" : "#e5e7eb",
                  paddingHorizontal: 12, height: 42, fontSize: 14, color: "#1f2937",
                }}
                placeholder="e.g. Pork, Garlic, Soy Sauce"
                placeholderTextColor="#9ca3af"
                value={newItemName}
                onChangeText={(v) => {
                  setNewItemName(v);
                  if (newItemNameError) setNewItemNameError("");
                }}
                autoFocus
                returnKeyType="next"
              />
              {newItemNameError ? (
                <Text style={{ fontSize: 12, color: "#ef4444", marginTop: 4 }}>
                  {newItemNameError}
                </Text>
              ) : null}
            </View>

            {/* Quantity + Unit */}
            <View style={{ marginBottom: 16 }}>
              <Text style={{ fontSize: 13, fontWeight: "600", color: "#374151", marginBottom: 6 }}>
                Quantity{" "}
                <Text style={{ fontWeight: "400", color: "#9ca3af" }}>(optional)</Text>
              </Text>
              <View style={{ flexDirection: "row", gap: 8 }}>
                <AmountInput
                  style={{
                    flex: 1, backgroundColor: "#f9fafb", borderRadius: 10,
                    borderWidth: 1, borderColor: "#e5e7eb",
                    paddingHorizontal: 12, height: 42, fontSize: 14, color: "#1f2937",
                  }}
                  placeholder="Quantity"
                  placeholderTextColor="#9ca3af"
                  value={newItemQuantity}
                  onChangeText={setNewItemQuantity}
                  keyboardType={amountKeyboardFor(newItemUnit)}
                  returnKeyType="done"
                />
                <TouchableOpacity
                  style={{
                    backgroundColor: "#f9fafb", borderRadius: 10,
                    borderWidth: 1, borderColor: "#e5e7eb",
                    paddingHorizontal: 12, height: 42, width: 90,
                    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
                  }}
                  onPress={() => setShowNewItemUnitPicker((v) => !v)}
                >
                  <Text style={{ fontSize: 14, color: "#1f2937" }}>{newItemUnit}</Text>
                  <Ionicons
                    name={showNewItemUnitPicker ? "chevron-up" : "chevron-down"}
                    size={14} color="#6b7280"
                  />
                </TouchableOpacity>
              </View>
              {showNewItemUnitPicker && (
                <View
                  style={{
                    backgroundColor: "#fff", borderRadius: 10,
                    borderWidth: 1, borderColor: "#e5e7eb",
                    marginTop: 6, overflow: "hidden",
                  }}
                >
                  {UNIT_OPTIONS.map((unit) => (
                    <TouchableOpacity
                      key={unit}
                      style={{
                        paddingHorizontal: 16, paddingVertical: 10,
                        borderBottomWidth: 1, borderBottomColor: "#f3f4f6",
                        backgroundColor: newItemUnit === unit ? "#fff7ed" : "#fff",
                      }}
                      onPress={() => { setNewItemUnit(unit); setShowNewItemUnitPicker(false); }}
                    >
                      <Text
                        style={{
                          fontSize: 14,
                          color: newItemUnit === unit ? "#c2622a" : "#374151",
                          fontWeight: newItemUnit === unit ? "600" : "400",
                        }}
                      >
                        {unit}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}
            </View>

            {/* Count stepper */}
            <View style={{ marginBottom: 16 }}>
              <Text style={{ fontSize: 13, fontWeight: "600", color: "#374151", marginBottom: 6 }}>
                Count
              </Text>
              <View
                style={{
                  flexDirection: "row", alignItems: "center", alignSelf: "flex-start",
                  borderWidth: 1, borderColor: "#e5e7eb", borderRadius: 999, overflow: "hidden",
                }}
              >
                <TouchableOpacity
                  onPress={() => setNewItemCount((c) => Math.max(1, c - 1))}
                  style={{ paddingHorizontal: 12, paddingVertical: 6 }}
                >
                  <Text style={{ fontSize: 16, color: "#6b7280", lineHeight: 20 }}>−</Text>
                </TouchableOpacity>
                <Text
                  style={{
                    fontSize: 15, fontWeight: "700", color: "#1f2937",
                    minWidth: 28, textAlign: "center",
                  }}
                >
                  {newItemCount}
                </Text>
                <TouchableOpacity
                  onPress={() => setNewItemCount((c) => c + 1)}
                  style={{ paddingHorizontal: 12, paddingVertical: 6 }}
                >
                  <Text style={{ fontSize: 16, color: "#6b7280", lineHeight: 20 }}>+</Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Add another item — keeps this one and clears the form */}
            {!editingItemId && (
              <TouchableOpacity
                onPress={handleAddAnotherItem}
                disabled={!newItemName.trim()}
                style={{
                  flexDirection: "row", alignItems: "center", justifyContent: "center",
                  gap: 8, marginTop: 8,
                  borderWidth: 1.5, borderColor: "#c2622a", borderStyle: "dashed",
                  borderRadius: 12, paddingVertical: 12,
                  opacity: newItemName.trim() ? 1 : 0.4,
                }}
              >
                <Ionicons name="add-circle-outline" size={20} color="#c2622a" />
                <Text style={{ fontSize: 14, fontWeight: "600", color: "#c2622a" }}>
                  Add another item
                </Text>
              </TouchableOpacity>
            )}
          </ScrollView>

          {/* Add button */}
          <View
            style={{
              paddingHorizontal: 20, paddingBottom: 16, paddingTop: 8,
              borderTopWidth: 1, borderTopColor: "#f3f4f6",
            }}
          >
            <TouchableOpacity
              onPress={handleConfirmAddItem}
              disabled={isSubmitting}
              style={{
                backgroundColor: "#c2622a", borderRadius: 999,
                paddingVertical: 16, alignItems: "center",
                opacity: isSubmitting ? 0.7 : 1,
              }}
            >
              {isSubmitting ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <Text style={{ color: "#fff", fontSize: 16, fontWeight: "700" }}>
                  {editingItemId
                    ? "Save Changes"
                    : queuedItems.length + (newItemName.trim() ? 1 : 0) > 1
                      ? `Add ${queuedItems.length + (newItemName.trim() ? 1 : 0)} Items`
                      : "Add Item"}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
        </SheetPage>
      </SheetModal>
  );

  // ─── Edit Item Modal ──────────────────────────────────────────────────────

  const renderEditItemModal = () => (
    <Modal
      visible={editingItem !== null}
      transparent
      animationType="fade"
      onRequestClose={() => setEditingItem(null)}
      statusBarTranslucent
    >
      <TouchableOpacity
        style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.65)", justifyContent: "center", alignItems: "center" }}
        activeOpacity={1}
        onPress={() => setEditingItem(null)}
      >
        <TouchableOpacity activeOpacity={1} style={{ backgroundColor: "#fff", borderRadius: 20, padding: 24, width: "85%", shadowColor: "#000", shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.15, shadowRadius: 16, elevation: 10 }}>
          <Text style={{ fontSize: 18, fontWeight: "800", color: "#1f2937", marginBottom: 4 }} numberOfLines={1}>
            Edit Item
          </Text>
          <Text style={{ fontSize: 13, fontWeight: "600", color: "#374151", marginTop: 16, marginBottom: 6 }}>
            Item Name
          </Text>
          <TextInput
            style={{
              backgroundColor: "#f9fafb", borderRadius: 10,
              borderWidth: 1, borderColor: editItemNameError ? "#DC2626" : "#e5e7eb",
              paddingHorizontal: 12, height: 42, fontSize: 14, color: "#1f2937",
            }}
            placeholder="e.g. Garlic"
            placeholderTextColor="#9ca3af"
            value={editItemName}
            onChangeText={(t) => {
              setEditItemName(t);
              if (editItemNameError) setEditItemNameError("");
            }}
            maxLength={60}
            returnKeyType="done"
          />
          {!!editItemNameError && (
            <Text style={{ fontSize: 12, color: "#DC2626", marginTop: 4 }}>{editItemNameError}</Text>
          )}
          <Text style={{ fontSize: 13, fontWeight: "600", color: "#374151", marginTop: 16, marginBottom: 6 }}>
            Quantity <Text style={{ fontWeight: "400", color: "#9ca3af" }}>(optional)</Text>
          </Text>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <AmountInput
              style={{
                flex: 1, backgroundColor: "#f9fafb", borderRadius: 10,
                borderWidth: 1, borderColor: "#e5e7eb",
                paddingHorizontal: 12, height: 42, fontSize: 14, color: "#1f2937",
              }}
              placeholder="Quantity"
              placeholderTextColor="#9ca3af"
              value={editItemQuantity}
              onChangeText={setEditItemQuantity}
              keyboardType={amountKeyboardFor(editItemUnit)}
              returnKeyType="done"
            />
            <TouchableOpacity
              style={{
                backgroundColor: "#f9fafb", borderRadius: 10,
                borderWidth: 1, borderColor: "#e5e7eb",
                paddingHorizontal: 12, height: 42, width: 90,
                flexDirection: "row", alignItems: "center", justifyContent: "space-between",
              }}
              onPress={() => setShowEditUnitPicker((v) => !v)}
            >
              <Text style={{ fontSize: 14, color: "#1f2937" }}>{editItemUnit}</Text>
              <Ionicons
                name={showEditUnitPicker ? "chevron-up" : "chevron-down"}
                size={14} color="#6b7280"
              />
            </TouchableOpacity>
          </View>
          {showEditUnitPicker && (
            <View
              style={{
                backgroundColor: "#fff", borderRadius: 10,
                borderWidth: 1, borderColor: "#e5e7eb",
                marginTop: 6, overflow: "hidden", maxHeight: 180,
              }}
            >
              <ScrollView>
                {UNIT_OPTIONS.map((unit) => (
                  <TouchableOpacity
                    key={unit}
                    style={{
                      paddingHorizontal: 16, paddingVertical: 10,
                      borderBottomWidth: 1, borderBottomColor: "#f3f4f6",
                      backgroundColor: editItemUnit === unit ? "#fff7ed" : "#fff",
                    }}
                    onPress={() => { setEditItemUnit(unit); setShowEditUnitPicker(false); }}
                  >
                    <Text
                      style={{
                        fontSize: 14,
                        color: editItemUnit === unit ? "#c2622a" : "#374151",
                        fontWeight: editItemUnit === unit ? "600" : "400",
                      }}
                    >
                      {unit}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          )}

          <View style={{ flexDirection: "row", gap: 12, marginTop: 20 }}>
            <TouchableOpacity
              onPress={() => setEditingItem(null)}
              style={{ flex: 1, paddingVertical: 14, borderRadius: 12, backgroundColor: "#f3f4f6", alignItems: "center" }}
            >
              <Text style={{ fontSize: 15, fontWeight: "600", color: "#6b7280" }}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={handleConfirmEditItem}
              disabled={isSavingEdit}
              style={{ flex: 1, paddingVertical: 14, borderRadius: 12, backgroundColor: "#194132", alignItems: "center", opacity: isSavingEdit ? 0.6 : 1 }}
            >
              {isSavingEdit ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <Text style={{ fontSize: 15, fontWeight: "700", color: "#ffffff" }}>Save</Text>
              )}
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </TouchableOpacity>
    </Modal>
  );

  // ─── Add to Pantry Modal ──────────────────────────────────────────────────

  const renderAddToPantryModal = () => (
    <SheetModal
      visible={showAddToPantryModal}
      animationType="slide"
      onRequestClose={() => setShowAddToPantryModal(false)}
        statusBarTranslucent
      >
        <SheetPage onBackdropPress={() => setShowAddToPantryModal(false)}>
      <SafeAreaView style={{ flex: 1, backgroundColor: "#fff" }} edges={["bottom"]}>
        {/* Header */}
        <View
          style={{
            flexDirection: "row", alignItems: "center",
            paddingHorizontal: 20, paddingVertical: 14,
            borderBottomWidth: 1, borderBottomColor: "#f3f4f6",
          }}
        >
          <TouchableOpacity
            onPress={() => setShowAddToPantryModal(false)}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          >
            <Ionicons name="close" size={26} color="#374151" />
          </TouchableOpacity>
          <View style={{ flex: 1, alignItems: "center" }}>
            <Text style={{ fontSize: 17, fontWeight: "700", color: "#1f2937" }}>
              Add to Pantry
            </Text>
            <Text style={{ fontSize: 12, color: "#9ca3af", marginTop: 1 }}>
              {pantryItems.length} item{pantryItems.length !== 1 ? "s" : ""}
            </Text>
          </View>
          <View style={{ width: 26 }} />
        </View>

        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: 120 }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          {pantryItems.map((pItem, index) => (
            <View key={pItem.id}>
              {index > 0 && (
                <View style={{ height: 1, backgroundColor: "#f3f4f6", marginVertical: 16 }} />
              )}
              <View
                style={{
                  backgroundColor: "#fff", borderRadius: 12,
                  borderWidth: 1, borderColor: "#f3f4f6", padding: 16,
                }}
              >
                {/* Item name */}
                <Text style={{ fontSize: 15, fontWeight: "700", color: "#1f2937", marginBottom: 12 }}>
                  {pItem.name}
                </Text>

                {/* Category dropdown */}
                <View style={{ marginBottom: 12 }}>
                  <Text style={{ fontSize: 12, fontWeight: "600", color: "#6b7280", marginBottom: 6 }}>
                    Category
                  </Text>
                  <TouchableOpacity
                    style={{
                      backgroundColor: "#f9fafb", borderRadius: 10,
                      borderWidth: 1,
                      borderColor: !pItem.category ? "#ef4444" : "#e5e7eb",
                      paddingHorizontal: 12, height: 42,
                      flexDirection: "row", alignItems: "center", justifyContent: "space-between",
                    }}
                    onPress={() =>
                      updatePantryItem(pItem.id, {
                        showCategoryPicker: !pItem.showCategoryPicker,
                        showUnitPicker: false,
                        showDatePicker: false,
                      })
                    }
                  >
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                      {pItem.category ? (
                        <>
                          <CategoryIcon label={pItem.category} size={16} color={FOLDER_ICON_COLOR} />
                          <Text style={{ fontSize: 14, color: "#1f2937" }}>{pItem.category}</Text>
                        </>
                      ) : (
                        <Text style={{ fontSize: 14, color: "#9ca3af" }}>Select pantry category</Text>
                      )}
                    </View>
                    <Ionicons
                      name={pItem.showCategoryPicker ? "chevron-up" : "chevron-down"}
                      size={14} color="#6b7280"
                    />
                  </TouchableOpacity>
                  {!pItem.category && !pItem.showCategoryPicker && (
                    <Text style={{ fontSize: 11, color: "#ef4444", marginTop: 3 }}>
                      Required — please choose a pantry category
                    </Text>
                  )}
                  {pItem.showCategoryPicker && (
                    <View
                      style={{
                        backgroundColor: "#fff", borderRadius: 10,
                        borderWidth: 1, borderColor: "#e5e7eb",
                        marginTop: 6, overflow: "hidden",
                      }}
                    >
                      {PANTRY_CATEGORIES.map((cat) => {
                        const isSelected = cat.label === pItem.category;
                        return (
                          <TouchableOpacity
                            key={cat.label}
                            style={{
                              flexDirection: "row", alignItems: "center",
                              paddingHorizontal: 16, paddingVertical: 10,
                              borderBottomWidth: 1, borderBottomColor: "#f3f4f6",
                              backgroundColor: isSelected ? "#f0fdf4" : "#fff",
                              gap: 10,
                            }}
                            onPress={() =>
                              updatePantryItem(pItem.id, {
                                category: cat.label,
                                showCategoryPicker: false,
                              })
                            }
                          >
                            <CategoryIcon label={cat.label} size={16} color={FOLDER_ICON_COLOR} />
                            <Text
                              style={{
                                fontSize: 14,
                                color: isSelected ? "#194132" : "#374151",
                                fontWeight: isSelected ? "600" : "400",
                              }}
                            >
                              {cat.label}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  )}
                </View>

                {/* Quantity + Unit */}
                <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 12, gap: 8 }}>
                  <AmountInput
                    style={{
                      flex: 1, backgroundColor: "#f9fafb", borderRadius: 10,
                      borderWidth: 1, borderColor: "#e5e7eb",
                      paddingHorizontal: 12, height: 42, fontSize: 14, color: "#1f2937",
                    }}
                    placeholder="Quantity"
                    placeholderTextColor="#9ca3af"
                    value={pItem.quantity}
                    onChangeText={(v) => updatePantryItem(pItem.id, { quantity: v })}
                    keyboardType={amountKeyboardFor(pItem.unit)}
                  />
                  <TouchableOpacity
                    style={{
                      backgroundColor: "#f9fafb", borderRadius: 10,
                      borderWidth: 1, borderColor: "#e5e7eb",
                      paddingHorizontal: 12, height: 42, width: 90,
                      flexDirection: "row", alignItems: "center", justifyContent: "space-between",
                    }}
                    onPress={() =>
                      updatePantryItem(pItem.id, {
                        showUnitPicker: !pItem.showUnitPicker,
                        showDatePicker: false,
                        showCategoryPicker: false,
                      })
                    }
                  >
                    <Text style={{ fontSize: 14, color: "#1f2937" }}>{pItem.unit}</Text>
                    <Ionicons
                      name={pItem.showUnitPicker ? "chevron-up" : "chevron-down"}
                      size={14} color="#6b7280"
                    />
                  </TouchableOpacity>
                </View>

                {/* Unit dropdown */}
                {pItem.showUnitPicker && (
                  <View
                    style={{
                      backgroundColor: "#fff", borderRadius: 10,
                      borderWidth: 1, borderColor: "#e5e7eb",
                      marginBottom: 12, overflow: "hidden",
                    }}
                  >
                    {UNIT_OPTIONS.map((unit) => (
                      <TouchableOpacity
                        key={unit}
                        style={{
                          paddingHorizontal: 16, paddingVertical: 10,
                          borderBottomWidth: 1, borderBottomColor: "#f3f4f6",
                          backgroundColor: pItem.unit === unit ? "#fff7ed" : "#fff",
                        }}
                        onPress={() => updatePantryItem(pItem.id, { unit, showUnitPicker: false })}
                      >
                        <Text
                          style={{
                            fontSize: 14,
                            color: pItem.unit === unit ? "#c2622a" : "#374151",
                            fontWeight: pItem.unit === unit ? "600" : "400",
                          }}
                        >
                          {unit}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                )}

                {/* Best Before */}
                <TouchableOpacity
                  style={{
                    backgroundColor: "#f9fafb", borderRadius: 10,
                    borderWidth: 1, borderColor: "#e5e7eb",
                    paddingHorizontal: 12, height: 42,
                    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
                  }}
                  onPress={() => {
                    if (Platform.OS === "ios") {
                      iosDatePickerItemId.current = pItem.id;
                    }
                    updatePantryItem(pItem.id, {
                      showDatePicker: !pItem.showDatePicker,
                      showUnitPicker: false,
                      showCategoryPicker: false,
                    });
                  }}
                >
                  <Text style={{ fontSize: 14, color: pItem.bestBefore ? "#1f2937" : "#9ca3af" }}>
                    {pItem.bestBefore || "Best Before"}
                  </Text>
                  <Ionicons name="calendar-outline" size={18} color="#6b7280" />
                </TouchableOpacity>

                {/* Android inline date picker */}
                {pItem.showDatePicker && Platform.OS === "android" && (
                  <DateTimePicker
                    value={pItem.bestBeforeDate}
                    mode="date"
                    minimumDate={new Date()}
                    onChange={(_e, date) => {
                      if (date) {
                        updatePantryItem(pItem.id, {
                          bestBeforeDate: date,
                          bestBefore: date.toLocaleDateString("en-US", { month: "short", day: "numeric" }),
                          showDatePicker: false,
                        });
                      } else {
                        updatePantryItem(pItem.id, { showDatePicker: false });
                      }
                    }}
                  />
                )}
              </View>
            </View>
          ))}
        </ScrollView>

        {/* iOS date picker modal */}
        {Platform.OS === "ios" && (
          <SheetModal
            visible={pantryItems.some((i) => i.showDatePicker)}
            transparent
            animationType="slide"
          >
            <View style={{ flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.65)" }}>
              <TouchableOpacity
                style={{ flex: 1 }}
                activeOpacity={1}
                onPress={() =>
                  setPantryItems((prev) => prev.map((i) => ({ ...i, showDatePicker: false })))
                }
              />
              <SheetSlide
                style={{
                  backgroundColor: "#fff",
                  borderTopLeftRadius: 16, borderTopRightRadius: 16,
                  paddingBottom: 30,
                }}
              >
                <View
                  style={{
                    flexDirection: "row", justifyContent: "space-between", alignItems: "center",
                    paddingHorizontal: 20, paddingVertical: 12,
                    borderBottomWidth: 1, borderBottomColor: "#e5e7eb",
                  }}
                >
                  <TouchableOpacity
                    onPress={() =>
                      setPantryItems((prev) => prev.map((i) => ({ ...i, showDatePicker: false })))
                    }
                  >
                    <Text style={{ fontSize: 16, color: "#6b7280" }}>Cancel</Text>
                  </TouchableOpacity>
                  <Text style={{ fontSize: 16, fontWeight: "600", color: "#1f2937" }}>
                    Best Before
                  </Text>
                  <TouchableOpacity
                    onPress={() => {
                      const activeId = iosDatePickerItemId.current;
                      if (!activeId) return;
                      const active = pantryItems.find((i) => i.id === activeId);
                      if (!active) return;
                      updatePantryItem(activeId, {
                        bestBefore: active.bestBeforeDate.toLocaleDateString("en-US", {
                          month: "short", day: "numeric",
                        }),
                        showDatePicker: false,
                      });
                    }}
                  >
                    <Text style={{ fontSize: 16, fontWeight: "600", color: "#194132" }}>Done</Text>
                  </TouchableOpacity>
                </View>
                {(() => {
                  const activeItem = pantryItems.find((i) => i.showDatePicker);
                  if (!activeItem) return null;
                  return (
                    <DateTimePicker
                      value={activeItem.bestBeforeDate}
                      mode="date"
                      display="spinner"
                      minimumDate={new Date()}
                      textColor="#000000"
                      themeVariant="light"
                      onChange={(_e, date) => {
                        if (date) updatePantryItem(activeItem.id, { bestBeforeDate: date });
                      }}
                      style={{ alignSelf: "center" }}
                    />
                  );
                })()}
              </SheetSlide>
            </View>
          </SheetModal>
        )}

        {/* Add All to Pantry button */}
        <View style={{ position: "absolute", bottom: 32, left: 20, right: 20 }}>
          <TouchableOpacity
            onPress={handleConfirmAddToPantry}
            disabled={isSubmitting || isPantryLoading}
            style={{
              backgroundColor: "#c2622a", borderRadius: 999,
              paddingVertical: 16, alignItems: "center",
              opacity: isSubmitting || isPantryLoading ? 0.7 : 1,
            }}
          >
            {isSubmitting || isPantryLoading ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <Text style={{ color: "#fff", fontSize: 16, fontWeight: "700" }}>
                Add All to Pantry
              </Text>
            )}
          </TouchableOpacity>
        </View>
      </SafeAreaView>
        </SheetPage>
      </SheetModal>
  );

  // ─── Reset Confirm Modal ──────────────────────────────────────────────────

  const renderResetConfirmModal = () => (
    <Modal
      visible={showResetConfirm}
      transparent
      animationType="fade"
      onRequestClose={() => setShowResetConfirm(false)}
    >
      <View
        style={{
          flex: 1, backgroundColor: "rgba(0,0,0,0.65)",
          justifyContent: "center", alignItems: "center",
        }}
      >
        <View
          style={{
            backgroundColor: "#fff", borderRadius: 20,
            padding: 24, marginHorizontal: 24, width: "100%",
          }}
        >
          <Text style={{ fontSize: 17, fontWeight: "700", color: "#1f2937", marginBottom: 8 }}>
            Reset List?
          </Text>
          <Text style={{ fontSize: 14, color: "#6b7280", lineHeight: 20, marginBottom: 20 }}>
            All items will be unchecked. Items already added to pantry will also be reset.
          </Text>
          <View style={{ flexDirection: "row", gap: 12 }}>
            <TouchableOpacity
              onPress={() => setShowResetConfirm(false)}
              style={{
                flex: 1, backgroundColor: "#f3f4f6",
                borderRadius: 12, paddingVertical: 13, alignItems: "center",
              }}
            >
              <Text style={{ fontSize: 15, fontWeight: "600", color: "#374151" }}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={handleReset}
              style={{
                flex: 1, backgroundColor: "#c2622a",
                borderRadius: 12, paddingVertical: 13, alignItems: "center",
              }}
            >
              <Text style={{ fontSize: 15, fontWeight: "600", color: "#fff" }}>Reset</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );

  // ─── Screen Layout ────────────────────────────────────────────────────────

  const visibleSections = [
    { label: "TO BUY",          sectionItems: uncheckedItems },
    { label: "READY TO ADD",    sectionItems: checkedItems   },
    { label: "ADDED TO PANTRY", sectionItems: addedItems     },
  ].filter((s) => s.sectionItems.length > 0);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: "#f9fafb" }} edges={["top", "bottom"]}>
      {/* ── Header ── */}
      <View style={{ backgroundColor: "#fff", paddingTop: 8, paddingBottom: 16, paddingHorizontal: 20 }}>
        {/* Top row: back on the left, actions on the right */}
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <TouchableOpacity
            onPress={() => navigation.goBack()}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            style={{ marginLeft: -6, padding: 4 }}
          >
            <Ionicons name="chevron-back" size={26} color="#111827" />
          </TouchableOpacity>

          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <TouchableOpacity
              onPress={() => setShowResetConfirm(true)}
              accessibilityLabel="Reset list"
              style={{
                width: 38, height: 38, borderRadius: 19,
                borderWidth: 1, borderColor: "#e5e7eb",
                alignItems: "center", justifyContent: "center",
              }}
              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
            >
              <Ionicons name="refresh" size={17} color="#374151" />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setShowAddItemModal(true)}
              accessibilityLabel="Add item"
              style={{
                width: 38, height: 38, borderRadius: 19,
                backgroundColor: "#194132",
                alignItems: "center", justifyContent: "center",
              }}
            >
              <Ionicons name="add" size={22} color="#fff" />
            </TouchableOpacity>
          </View>
        </View>

        {/* Title block */}
        <Text
          style={{
            marginTop: 14, fontSize: 11, fontWeight: "700",
            letterSpacing: 1.2, color: "#6b8f7e", textTransform: "uppercase",
          }}
        >
          {folderCategory || "Grocery List"}
        </Text>
        <Text
          style={{ marginTop: 4, fontSize: 24, lineHeight: 30, fontWeight: "800", color: "#111827" }}
          numberOfLines={2}
        >
          {folderName}
        </Text>

        {/* Progress — how much of the list is done */}
        {items.length > 0 && (() => {
          const done = checkedItems.length + addedItems.length;
          const pct = Math.round((done / items.length) * 100);
          return (
            <View style={{ marginTop: 12 }}>
              <Text style={{ fontSize: 13, color: "#6b7280" }}>
                <Text style={{ fontWeight: "700", color: "#111827" }}>{done}</Text> of {items.length} item{items.length !== 1 ? "s" : ""} ready
              </Text>
              <View style={{ marginTop: 8, height: 4, borderRadius: 2, backgroundColor: "#eef2ef", overflow: "hidden" }}>
                <View style={{ width: `${pct}%`, height: "100%", borderRadius: 2, backgroundColor: "#194132" }} />
              </View>
            </View>
          );
        })()}
      </View>
      <View style={{ height: 1, backgroundColor: "#eef0f2" }} />

      {/* ── Content ── */}
      <ScrollView
        contentContainerStyle={{
          paddingHorizontal: 16, paddingTop: 16,
          paddingBottom: 120, flexGrow: 1,
        }}
        showsVerticalScrollIndicator={false}
      >
        {isLoadingItems ? (
          <SkeletonList count={8} avatar={40} square padding={0} />
        ) : items.length === 0 ? (
          <View style={{ paddingTop: 80, alignItems: "center" }}>
            <MaterialCommunityIcons
              name="format-list-checks"
              size={72}
              color="#d1d5db"
              style={{ marginBottom: 16 }}
            />
            <Text style={{ fontSize: 15, color: "#9ca3af", textAlign: "center" }}>
              No items yet
            </Text>
            <Text style={{ fontSize: 13, color: "#c4c4c4", textAlign: "center", marginTop: 4 }}>
              Tap + to add items to this folder
            </Text>
          </View>
        ) : (
          <>
            {/* Recipe Ideas — locked (blurred) for Free and Basic plans */}
            {!canSeeRecipeIdeas && !isMealFolder && (
              <View style={{ marginBottom: 20 }}>
                <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 10 }}>
                  <Text
                    style={{
                      fontSize: 11, fontWeight: "700", color: "#9ca3af",
                      letterSpacing: 0.8, textTransform: "uppercase",
                    }}
                  >
                    Recipe Ideas
                  </Text>
                  <View
                    style={{
                      flexDirection: "row", alignItems: "center", gap: 3,
                      backgroundColor: "#194132", borderRadius: 999,
                      paddingHorizontal: 7, paddingVertical: 2, marginLeft: 8,
                    }}
                  >
                    <Ionicons name="lock-closed" size={9} color="#fff" />
                    <Text style={{ fontSize: 9, fontWeight: "800", color: "#fff", letterSpacing: 0.5 }}>
                      PRO
                    </Text>
                  </View>
                </View>
                <TouchableOpacity activeOpacity={0.85} onPress={showRecipeIdeasUpsell}>
                  <View style={{ flexDirection: "row" }} pointerEvents="none">
                    {[0, 1, 2].map((i) => (
                      <View
                        key={i}
                        style={{
                          width: 150, marginRight: 12, backgroundColor: "#fff",
                          borderRadius: 14, overflow: "hidden",
                          borderWidth: 1, borderColor: "#f3f4f6",
                        }}
                      >
                        {lockedPreviewImages[i] ? (
                          <Image
                            source={{ uri: lockedPreviewImages[i] }}
                            style={{ width: "100%", height: 90 }}
                            resizeMode="cover"
                            blurRadius={22}
                          />
                        ) : (
                          <View style={{ width: "100%", height: 90, backgroundColor: "#f3e6dc" }} />
                        )}
                        {/* Placeholder lines instead of the dish name */}
                        <View style={{ padding: 10, gap: 6 }}>
                          <View style={{ height: 10, width: "85%", borderRadius: 5, backgroundColor: "#eceef1" }} />
                          <View style={{ height: 8, width: "45%", borderRadius: 4, backgroundColor: "#f1f2f4" }} />
                        </View>
                      </View>
                    ))}
                  </View>
                  {/* Lock over the cards */}
                  <View
                    pointerEvents="none"
                    style={{
                      position: "absolute", top: 0, left: 0, right: 0, bottom: 0,
                      alignItems: "center", justifyContent: "center",
                    }}
                  >
                    <View
                      style={{
                        flexDirection: "row", alignItems: "center", gap: 8,
                        backgroundColor: "rgba(25, 65, 50, 0.92)",
                        borderRadius: 999, paddingHorizontal: 16, paddingVertical: 10,
                      }}
                    >
                      <Ionicons name="lock-closed" size={16} color="#fff" />
                      <Text style={{ fontSize: 13, fontWeight: "700", color: "#fff" }}>
                        Unlock with HAIN Pro
                      </Text>
                    </View>
                  </View>
                </TouchableOpacity>
              </View>
            )}
            {canSeeRecipeIdeas && (isLoadingRecipeIdeas || recipeIdeas.length > 0) && (
              <View style={{ marginBottom: 20 }}>
                <Text
                  style={{
                    fontSize: 11, fontWeight: "700", color: "#9ca3af",
                    letterSpacing: 0.8, marginBottom: 10, textTransform: "uppercase",
                  }}
                >
                  Recipe Ideas
                </Text>
                {isLoadingRecipeIdeas ? (
                  <ActivityIndicator size="small" color="#c2622a" />
                ) : (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                    {recipeIdeas.map((suggestion, index) => (
                      <TouchableOpacity
                        key={`${suggestion.name}-${index}`}
                        onPress={() => openRecipeIdea(suggestion)}
                        style={{
                          width: 150, marginRight: 12, backgroundColor: "#fff",
                          borderRadius: 14, overflow: "hidden",
                          borderWidth: 1, borderColor: "#f3f4f6",
                        }}
                        activeOpacity={0.8}
                      >
                        {suggestion.food_image ? (
                          <Image
                            source={{ uri: suggestion.food_image }}
                            style={{ width: "100%", height: 90 }}
                            resizeMode="cover"
                          />
                        ) : (
                          <View style={{ width: "100%", height: 90, backgroundColor: "#fef3ec", alignItems: "center", justifyContent: "center" }}>
                            <MaterialCommunityIcons name="silverware-fork-knife" size={28} color="#c2622a" />
                          </View>
                        )}
                        <View style={{ padding: 10 }}>
                          <Text style={{ fontSize: 13, fontWeight: "700", color: "#1f2937" }} numberOfLines={2}>
                            {suggestion.name}
                          </Text>
                          <Text style={{ fontSize: 11, color: "#9ca3af", marginTop: 2 }}>
                            {suggestion.cooking_time}
                          </Text>
                        </View>
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                )}
              </View>
            )}
            {visibleSections.map((section, index) =>
              renderSection(section.label, section.sectionItems, index === 0),
            )}
          </>
        )}
      </ScrollView>

      {/* ── Add to Pantry bottom button (always visible) ── */}
      <View style={{ position: "absolute", bottom: 32, left: 20, right: 20 }}>
        <TouchableOpacity
          onPress={handleAddToPantry}
          activeOpacity={hasChecked ? 0.8 : 1}
          style={{
            backgroundColor: "#c2622a",
            borderRadius: 999,
            paddingVertical: 16,
            alignItems: "center",
            opacity: hasChecked ? 1 : 0.38,
            shadowColor: "#c2622a",
            shadowOffset: { width: 0, height: 4 },
            shadowOpacity: hasChecked ? 0.35 : 0,
            shadowRadius: 8,
            elevation: hasChecked ? 6 : 0,
          }}
        >
          <Text style={{ color: "#fff", fontSize: 16, fontWeight: "700" }}>
            Add to Pantry
          </Text>
        </TouchableOpacity>
      </View>

      {renderAddItemModal()}
      {renderEditItemModal()}
      {renderAddToPantryModal()}
      {renderResetConfirmModal()}
    </SafeAreaView>
  );
}

import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  View,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Modal,
  Platform,
  Animated,
  PanResponder,
  LayoutAnimation,
  UIManager,
  StyleSheet,
  ActivityIndicator,
  RefreshControl,
  Keyboard,
} from "react-native";
import KeyboardAvoidingView from "../../components/KeyboardAvoidingView";
import Image from "../../components/CachedImage";
import Text from "../../components/Text";

import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import DateTimePicker from "@react-native-community/datetimepicker";
import { useNavigation, NavigationProp, useFocusEffect, useIsFocused } from "@react-navigation/native";
import { RootStackParamList } from "../../navigation/types";
import { useFabStore } from "../../store/fabStore";
import { usePantryStore } from "../../store/pantryStore";
import {
  useGroceryStore,
  GroceryFolder,
  isRecipeFolder,
} from "../../store/groceryStore";
import {
  GROCERY_CATEGORIES,
  PANTRY_CATEGORIES,
  GroceryCategoryDef,
  CategoryIcon,
  getPantryCategoryDef,
  findPantryCategoryDef,
  suggestPantryCategory,
} from "../../constants/groceryCategories";
import { pantryApi } from "../../api/pantryApi";
import type { CreatePantryItemData, PantryItem } from "../../api/pantryApi";
import {
  useFoodWords,
  validateIngredientName,
} from "../../utils/ingredientName";
import { confirmDietFit, dietConflictNote } from "../../utils/dietConflict";
import { useVoiceTranscription } from "../../hooks/useVoiceTranscription";
import { OfficialRecipe } from "../../api/feedApi";
import { recipesApi } from "../../api/recipesApi";
import authApi from "../../api/authApi";
import { useAuthStore } from "../../store/authStore";
import { useTheme } from "../../hooks/useTheme";
import { hainAlert, hainConfirm } from "../../components/hainAlert";
import { hidePantryChange, showPantryChange } from "../../components/PantryChangePopup";
import { useSuggestionPrefsStore } from "../../store/suggestionPrefsStore";
import WarningRibbon, { dishWarningText, hasDishWarning } from "../../components/WarningRibbon";
import AiDisclaimer from "../../components/AiDisclaimer";
import { ensureGroceryFolderRoom } from "../../utils/planUpsell";
import PendingSyncBadge from "../../components/PendingSyncBadge";

import SheetModal, { SheetSlide, SheetPage } from "../../components/SheetModal";
import {
  ChipGroup,
  FILTER_INK,
  FilterCountBadge,
  FilterLinkRow,
  FilterSection,
  FilterSheetFooter,
  FilterSheetHeader,
  FilterToggleRow,
  SortSwitch,
} from "../../components/filters/FilterControls";
import { useFormatAmount } from "../../utils/formatAmount";
import AmountInput from "../../components/AmountInput";
import { matchesFoodSearch } from "../../utils/foodSearch";
import { hasWordOverlap } from "../../utils/ingredientMatch";
import { QUANTITY_UNITS, QuantityUnit, isWholeNumberUnit, validateAmountForUnit } from "../../constants/units";
import { SkeletonCards, SkeletonGrid } from "../../components/Skeleton";
import { useAppLoading } from "../../components/AppLoadingHost";
if (
  Platform.OS === "android" &&
  UIManager.setLayoutAnimationEnabledExperimental
) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

// Units and the whole-number rule are shared with the grocery and recipe
// forms (constants/units).
const UNIT_OPTIONS = QUANTITY_UNITS;
type UnitType = QuantityUnit;
const validateQuantityForUnit = (quantity: string, unit: UnitType) => validateAmountForUnit(quantity, unit);

// Pantry category picker uses PANTRY_CATEGORIES from groceryCategories constants.

// ─── Grocery Types & Constants ───────────────────────────────────────────────

// GroceryFolder is imported from groceryStore.
// GROCERY_CATEGORIES and CategoryIcon are imported from constants/groceryCategories.

const FOLDER_ICON_BG = "rgba(194, 98, 42, 0.12)";
const FOLDER_ICON_COLOR = "#c2622a";
const ACTION_BUTTON_WIDTH = 72;
const ACTIONS_WIDTH = ACTION_BUTTON_WIDTH * 2; // edit + delete

// ─── SwipeableFolderCard ─────────────────────────────────────────────────────
// Swipe reveals the edit/delete buttons and STAYS open — it never
// auto-deletes on a full swipe. Deleting only happens via an explicit tap
// on the trash button. Tapping the card while open closes it instead of
// navigating (first tap = close, second tap = navigate).

const SwipeableFolderCard: React.FC<{
  item: GroceryFolder;
  onPress: () => void;
  onDelete: () => void;
  onEdit: () => void;
  theme: ReturnType<typeof useTheme>;
}> = ({ item, onPress, onDelete, onEdit, theme }) => {
  const translateX = React.useRef(new Animated.Value(0)).current;
  const isOpenRef = React.useRef(false);

  const snapTo = (open: boolean) => {
    isOpenRef.current = open;
    Animated.spring(translateX, {
      toValue: open ? -ACTIONS_WIDTH : 0,
      useNativeDriver: true,
      friction: 8,
      tension: 70,
      restDisplacementThreshold: 0.1,
      restSpeedThreshold: 0.1,
    }).start();
  };

  const panResponder = React.useRef(
    PanResponder.create({
      // Only claim the gesture when clearly horizontal
      onMoveShouldSetPanResponder: (_e, gs) =>
        Math.abs(gs.dx) > 10 && Math.abs(gs.dx) > Math.abs(gs.dy) * 2.5,
      onPanResponderMove: (_e, gs) => {
        const base = isOpenRef.current ? -ACTIONS_WIDTH : 0;
        const next = base + gs.dx;
        // Clamp between fully closed (0) and fully open (-ACTIONS_WIDTH)
        translateX.setValue(Math.min(0, Math.max(-ACTIONS_WIDTH, next)));
      },
      onPanResponderRelease: (_e, gs) => {
        const base = isOpenRef.current ? -ACTIONS_WIDTH : 0;
        const current = base + gs.dx;
        // Open if past the halfway point of the actions zone, closed otherwise.
        snapTo(current < -ACTIONS_WIDTH / 2);
      },
      // Once the swipe has started, don't let the list scroll take it over.
      onPanResponderTerminationRequest: () => false,
      onPanResponderTerminate: () => snapTo(isOpenRef.current),
    }),
  ).current;

  const handlePress = () => {
    if (isOpenRef.current) {
      snapTo(false);
      return;
    }
    onPress();
  };

  return (
    <View style={{ marginBottom: 12 }}>
      {/* Container clips the red zone so it is invisible at rest */}
      <View style={{ borderRadius: 16, overflow: "hidden" }}>
        {/* Edit + delete zone — behind the card, revealed on swipe */}
        <View
          style={{
            ...StyleSheet.absoluteFill,
            flexDirection: "row",
            alignItems: "stretch",
            justifyContent: "flex-end",
          }}
        >
          <TouchableOpacity
            onPress={() => {
              snapTo(false);
              onEdit();
            }}
            style={{
              backgroundColor: "#194132",
              width: ACTION_BUTTON_WIDTH,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Ionicons name="pencil-outline" size={22} color="#ffffff" />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => {
              snapTo(false);
              onDelete();
            }}
            style={{
              backgroundColor: "#ef4444",
              width: ACTION_BUTTON_WIDTH,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Ionicons name="trash-outline" size={22} color="#ffffff" />
          </TouchableOpacity>
        </View>

        {/* Card — fully opaque, covers red zone completely at rest */}
        <Animated.View
          style={{ transform: [{ translateX }], backgroundColor: theme.bgCard }}
          {...panResponder.panHandlers}
        >
          <TouchableOpacity
            onPress={handlePress}
            activeOpacity={0.97}
            style={{
              backgroundColor: theme.bgCard,
              paddingHorizontal: 16,
              paddingVertical: 14,
              borderWidth: 1,
              borderColor: theme.borderSubtle,
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center" }}>
              <View
                style={{
                  width: 56,
                  height: 56,
                  borderRadius: 28,
                  backgroundColor: item.imageUrl
                    ? "transparent"
                    : FOLDER_ICON_BG,
                  alignItems: "center",
                  justifyContent: "center",
                  marginRight: 14,
                  overflow: "hidden",
                }}
              >
                {item.imageUrl ? (
                  <Image
                    source={{ uri: item.imageUrl }}
                    style={{ width: 56, height: 56 }}
                    resizeMode="cover"
                  />
                ) : (
                  <CategoryIcon
                    label={item.category}
                    size={30}
                    color={FOLDER_ICON_COLOR}
                  />
                )}
              </View>

              <View style={{ flex: 1 }}>
                <Text
                  style={{ fontSize: 15, fontWeight: "700", color: theme.text }}
                >
                  {item.name}
                </Text>
                <Text
                  style={{ fontSize: 12, color: theme.textFaint, marginTop: 2 }}
                >
                  {item.category} · {item.itemCount} items
                </Text>
              </View>

              <Ionicons
                name="chevron-forward"
                size={18}
                color={theme.textFaint}
              />
            </View>
          </TouchableOpacity>
        </Animated.View>
      </View>
    </View>
  );
};

// ─────────────────────────────────────────────────────────────────────────────

type TabType = "pantry" | "meals" | "shoplist";

const TABS = [
  { key: "pantry" as TabType, label: "My Pantry" },
  { key: "meals" as TabType, label: "Meals" },
  { key: "shoplist" as TabType, label: "Grocery" },
];

const formatDate = (dateStr: string | null) => {
  if (!dateStr) return null;
  const d = new Date(dateStr);
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
};

// Meals tab filters on dishes, not ingredients.
const MEAL_TYPE_FILTERS = [
  "All",
  "Breakfast",
  "Lunch",
  "Dinner",
  "Snack",
] as const;
const CUISINE_FILTERS = [
  "All",
  "Filipino",
  "American",
  "Italian",
  "Japanese",
  "Korean",
  "Chinese",
] as const;
// Grocery tab filters on how the folder was made, not pantry categories.
const FOLDER_TYPE_FILTERS = [
  "All",
  "Meals & Recipe",
  "Manually Added",
] as const;

const matchesMealType = (mealTypes: string[] | undefined, filter: string) => {
  if (filter === "All") return true;
  const wanted = filter.toLowerCase();
  return (mealTypes ?? []).some((t) => {
    const lower = (t ?? "").toLowerCase();
    // Recipes tag snacks as "Snack", "Snacks" or "Merienda".
    return (
      lower.startsWith(wanted) ||
      (wanted === "snack" && lower.includes("merienda"))
    );
  });
};

const matchesCuisine = (cuisine: string | null | undefined, filter: string) => {
  if (filter === "All") return true;
  const lower = (cuisine ?? "").toLowerCase();
  // Recipes without a cuisine are the Filipino regional library.
  if (filter === "Filipino") return !lower || lower.includes("filipino");
  return lower.includes(filter.toLowerCase());
};

// The category a pantry item filters under: its assigned category, or — for
// seeded values outside the pantry list (e.g. "other", "spices") — the one
// suggested from its name.
const pantryItemCategoryLabel = (item: PantryItem) =>
  findPantryCategoryDef(item.category ?? "")?.label ??
  suggestPantryCategory(item.ingredient_name) ??
  getPantryCategoryDef(item.category ?? "").label;

const PantryTabScreen = () => {
  const fmtAmount = useFormatAmount();
  const navigation = useNavigation<NavigationProp<RootStackParamList>>();
  const insets = useSafeAreaInsets();
  const { user } = useAuthStore();
  const [activeTab, setActiveTab] = useState<TabType>("pantry");
  const theme = useTheme();
  // The bottom tabs are a swipeable pager; on Android it takes every sideways
  // swipe, so a grocery folder could never be swiped open to rename/delete.
  // Turn page-swiping off while the Grocery list (swipeable folders) shows.
  useEffect(() => {
    (navigation as any).setOptions?.({ swipeEnabled: activeTab !== "shoplist" });
  }, [activeTab, navigation]);
  // ─── Filter / Sort state ─────────────────────────────────────────────────
  const [showFilterPanel, setShowFilterPanel] = useState(false);
  const [sortBy, setSortBy] = useState<"name_asc" | "date_desc" | "expiry_asc">(
    "date_desc",
  );
  const [filterCategory, setFilterCategory] = useState<string>("All");
  const [filterExpiringSoon, setFilterExpiringSoon] = useState(false);
  // Settings → Meal Suggestions → "Hide dishes with my allergens / I dislike".
  const excludeAllergens = useSuggestionPrefsStore((st) => st.hideAllergenDishes);
  const excludeDisliked = useSuggestionPrefsStore((st) => st.hideDislikedDishes);
  const [filterMealType, setFilterMealType] = useState<string>("All");
  const [filterCuisine, setFilterCuisine] = useState<string>("All");
  const [filterFolderType, setFilterFolderType] = useState<string>("All");
  // How many filters/sorts differ from the defaults on the current tab —
  // shown on the filter button and in the sheet header.
  const activeFilterCount = (
    activeTab === "meals"
      ? [sortBy !== "date_desc", filterMealType !== "All", filterCuisine !== "All"]
      : activeTab === "shoplist"
        ? [sortBy !== "date_desc", filterFolderType !== "All"]
        : [sortBy !== "date_desc", filterCategory !== "All", filterExpiringSoon]
  ).filter(Boolean).length;
  const clearFilters = () => {
    setSortBy("date_desc");
    if (activeTab === "meals") {
      setFilterMealType("All");
      setFilterCuisine("All");
    } else if (activeTab === "shoplist") {
      setFilterFolderType("All");
    } else {
      setFilterCategory("All");
      setFilterExpiringSoon(false);
    }
  };
  const [searchQuery, setSearchQuery] = useState("");
  const [recipeSearchResults, setRecipeSearchResults] = useState<
    OfficialRecipe[]
  >([]);
  const [isSearchingRecipes, setIsSearchingRecipes] = useState(false);
  const [expandedIngredients, setExpandedIngredients] = useState<
    Record<string, boolean>
  >({});
  const searchDebounce = useRef<ReturnType<typeof setTimeout> | null>(null);

  const {
    items: pantryItems,
    mealSuggestions,
    mealSuggestionHistory,
    mealSuggestionHistoryIndex,
    isLoading,
    isLoadingSuggestions,
    loadItems,
    addItemsBatch,
    updateItem,
    removeItem,
    clearAll,
    fetchMealSuggestions,
    viewPreviousMealSuggestions,
    viewNextMealSuggestions,
  } = usePantryStore();

  // Centered "Finding meals…" loader over a dimmed, blurred screen while AI
  // suggestions load (drawn at the app root by AppLoadingHost).
  const isFocused = useIsFocused();
  useAppLoading("mealSuggestions", isLoadingSuggestions && isFocused);

  // Subscription limits state
  const [userTier, setUserTier] = useState<string>("free");
  const [limitsData, setLimitsData] = useState<{
    limits: Record<string, number | null>;
    usage: Record<string, number>;
  } | null>(null);

  // Derived: pantry limit indicator
  const pantryLimit =
    limitsData?.limits.pantry_items ?? (userTier === "free" ? 30 : null);
  const pantryUsed = pantryItems.length;
  const pantryPct = pantryLimit ? Math.min(pantryUsed / pantryLimit, 1) : 0;
  const pantryNearLimit = pantryPct >= 0.8;
  const pantryAtLimit = pantryLimit !== null && pantryUsed >= pantryLimit;

  // Derived: AI suggestion limit indicator
  const aiLimit =
    limitsData?.limits.ai_suggestions_per_week ??
    (userTier === "free" ? 10 : null);
  const aiUsed = limitsData?.usage.ai_suggestions_this_week ?? 0;
  const aiPct = aiLimit ? Math.min(aiUsed / aiLimit, 1) : 0;
  const aiRemaining = aiLimit !== null ? Math.max(aiLimit - aiUsed, 0) : null;
  const aiNearLimit = aiPct >= 0.8;
  const aiAtLimit = aiLimit !== null && aiUsed >= aiLimit;

  // Load pantry items and grocery folders on mount
  useEffect(() => {
    loadItems();
    loadFolders();
    // Fetch subscription limits
    authApi
      .getLimits()
      .then((data) => {
        setUserTier(data.tier);
        setLimitsData({ limits: data.limits, usage: data.usage });
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (activeTab === "shoplist") {
      loadFolders().then(() => syncFolderCounts());
    }
  }, [activeTab]);

  const tabIndex = TABS.findIndex((t) => t.key === activeTab);
  const slideAnim = useRef(new Animated.Value(0)).current;
  const [tabBarWidth, setTabBarWidth] = useState(0);
  const tabWidth = tabBarWidth / TABS.length;

  useEffect(() => {
    Animated.spring(slideAnim, {
      toValue: tabIndex * tabWidth,
      useNativeDriver: true,
      friction: 8,
      tension: 70,
    }).start();
  }, [tabIndex, tabWidth]);

  useEffect(() => {
    if (searchDebounce.current) clearTimeout(searchDebounce.current);
    if (activeTab !== "meals" || !searchQuery.trim()) {
      setRecipeSearchResults([]);
      setIsSearchingRecipes(false);
      return;
    }
    // Meals tab searches the whole HAIN recipe dataset (not just the
    // suggestions on screen), best matches first.
    setIsSearchingRecipes(true);
    searchDebounce.current = setTimeout(async () => {
      try {
        const recipes = await recipesApi.getRecipes({
          search: searchQuery.trim(),
          limit: 40,
        });
        setRecipeSearchResults(
          recipes.map((r: any) => ({
            ...r,
            id: r.id ?? r.recipe_id,
            image: r.food_image ?? r.image ?? null,
            cookingTime: r.cookingTime ?? r.cooking_time ?? "",
          })) as OfficialRecipe[],
        );
      } catch {
        setRecipeSearchResults([]);
      } finally {
        setIsSearchingRecipes(false);
      }
    }, 350);
    return () => {
      if (searchDebounce.current) clearTimeout(searchDebounce.current);
    };
  }, [searchQuery, activeTab]);

  const switchTab = (tab: TabType) => {
    LayoutAnimation.configureNext(
      LayoutAnimation.create(250, "easeInEaseOut", "opacity"),
    );
    setActiveTab(tab);
    // Each tab searches a different thing — don't carry the text over.
    if (tab !== activeTab) setSearchQuery("");
    // Expiry sorting only applies to pantry ingredients.
    if (tab !== "pantry" && sortBy === "expiry_asc") setSortBy("date_desc");
  };

  const [selectedItem, setSelectedItem] = useState<PantryItem | null>(null);
  const [showDetail, setShowDetail] = useState(false);
  const [showAddModal, setShowAddModal] = useState(false);
  const [newItemName, setNewItemName] = useState("");
  const [newItemServings, setNewItemServings] = useState("");
  const [newItemQuantity, setNewItemQuantity] = useState("");
  const [newItemUnit, setNewItemUnit] = useState<UnitType>("kg");
  const [showUnitPicker, setShowUnitPicker] = useState(false);
  // "Others" until the name suggests a category (it used to start at Meat,
  // so e.g. a peanut was saved as Meat).
  const [newItemPantryCategory, setNewItemPantryCategory] = useState("Others");
  const [showPantryCategoryPicker, setShowPantryCategoryPicker] =
    useState(false);
  const [newItemBestBefore, setNewItemBestBefore] = useState("");
  const [bestBeforeDate, setBestBeforeDate] = useState(new Date());
  const [showBestBeforePicker, setShowBestBeforePicker] = useState(false);
  // Set when the Add form is opened from a pantry item's Edit button.
  const [editingItem, setEditingItem] = useState<PantryItem | null>(null);
  // Once the user picks a category themselves, stop auto-suggesting over it.
  const [categoryTouched, setCategoryTouched] = useState(false);
  // Items already filled in with "Add another item", saved together at the end.
  const [queuedItems, setQueuedItems] = useState<
    (CreatePantryItemData & { key: string })[]
  >([]);
  // Name problem found when the user tried to add (e.g. not a food word).
  const [submitNameError, setSubmitNameError] = useState<string | null>(null);
  const foodWords = useFoodWords();

  const newItemQuantityError = validateQuantityForUnit(
    newItemQuantity,
    newItemUnit,
  );
  const suggestedCategory = suggestPantryCategory(newItemName);
  // Commas, foul words, symbols… show while typing; "is it food?" waits
  // until the user tries to add, so it doesn't nag mid-word.
  const liveNameError = newItemName.trim()
    ? validateIngredientName(newItemName, null)
    : null;
  const nameError = submitNameError ?? liveNameError;
  // "Pork" for a Vegetarian: say so as soon as it's typed (whole words, so
  // it doesn't flash mid-word). Adding still asks "Add anyway?".
  const dietNote =
    !nameError && newItemName.trim()
      ? dietConflictNote(newItemName.trim(), user?.dietary_restrictions)
      : null;
  const hasCurrentItem = !!newItemName.trim();
  const totalItemsToAdd = queuedItems.length + (hasCurrentItem ? 1 : 0);
  const canSubmitItem = editingItem
    ? hasCurrentItem && !newItemQuantityError && !liveNameError
    : hasCurrentItem
      ? !newItemQuantityError && !liveNameError
      : queuedItems.length > 0;
  const canAddAnother =
    hasCurrentItem && !newItemQuantityError && !liveNameError;

  // ─── Grocery state ───────────────────────────────────────────────────────
  const {
    folders: groceryFolders,
    loadFolders,
    createFolder,
    deleteFolder,
    renameFolder,
    syncFolderCounts,
  } = useGroceryStore();
  const [showCreateFolderModal, setShowCreateFolderModal] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [folderNameError, setFolderNameError] = useState("");
  const [renameFolderId, setRenameFolderId] = useState<string | null>(null);
  const [renameFolderName, setRenameFolderName] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<GroceryCategoryDef>(
    GROCERY_CATEGORIES[0],
  );
  const [showCategoryPicker, setShowCategoryPicker] = useState(false);

  // The tab bar's center button changes icon with the section (pantry / cart / hidden on Meals).
  useEffect(() => {
    useFabStore.getState().setPantrySection(activeTab);
  }, [activeTab]);

  const fabTrigger = useFabStore((s) => s.trigger);
  const fabActiveTab = useFabStore((s) => s.activeTab);
  useEffect(() => {
    if (fabTrigger > 0 && fabActiveTab === "RecipesTab") {
      if (activeTab === "shoplist") {
        setShowCreateFolderModal(true);
      } else {
        setShowAddModal(true);
      }
      useFabStore.getState().reset();
    }
  }, [fabTrigger, fabActiveTab]);

  const parseNotes = (item: PantryItem) => {
    try {
      if (item.notes) return JSON.parse(item.notes);
    } catch {}
    return {};
  };

  // iOS freezes (an invisible window keeps blocking taps) when a dialog is
  // stacked on the item-detail modal and that modal closes underneath it.
  // So the detail modal closes first, and the next thing (the "Remove?"
  // confirm) only opens once it's fully gone.
  const afterDetailCloseRef = useRef<(() => void) | null>(null);
  const runAfterDetailClose = () => {
    const next = afterDetailCloseRef.current;
    afterDetailCloseRef.current = null;
    next?.();
  };
  const closeDetailThen = (next: () => void) => {
    afterDetailCloseRef.current = next;
    setShowDetail(false);
    // onDismiss runs it on iOS; this is the fallback (and Android).
    setTimeout(runAfterDetailClose, Platform.OS === "ios" ? 650 : 250);
  };

  const handleRemoveItem = (pantryId: string, fromDetail = false) => {
    const item = pantryItems.find((i) => i.pantry_id === pantryId);
    hainAlert(
      "Remove Item",
      `Are you sure you want to remove "${item?.ingredient_name ?? "this item"}" from your pantry?`,
      [
        {
          text: "Cancel",
          style: "cancel",
          // Back to the item's details if that's where they came from.
          onPress: fromDetail ? () => setShowDetail(true) : undefined,
        },
        {
          text: "Remove",
          style: "destructive",
          onPress: () => doRemoveItem(pantryId),
        },
      ],
    );
  };

  const doRemoveItem = async (pantryId: string) => {
    const removedName = pantryItems.find((i) => i.pantry_id === pantryId)?.ingredient_name ?? "";
    // Popup first, then the item leaves the list underneath it. (Before, the
    // item vanished at once and the popup only came after the server
    // answered — seconds later on a slow connection.)
    await showPantryChange({ action: "removed", names: [removedName] });
    setShowDetail(false);
    setSelectedItem(null);
    try {
      await removeItem(pantryId);
    } catch {
      // The store puts the item back; swap the popup for the error.
      hidePantryChange();
      hainAlert("Error", "Failed to remove item");
    }
  };

  const handleClearPantry = () => {
    const count = pantryItems.length;
    if (count === 0) return;
    hainAlert(
      "Clear Pantry",
      `Remove all ${count} ${count === 1 ? "item" : "items"} from your pantry? This can't be undone.`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Clear All", style: "destructive", onPress: doClearPantry },
      ],
    );
  };

  const doClearPantry = async () => {
    const names = pantryItems.map((i) => i.ingredient_name);
    await showPantryChange({ action: "removed", names });
    try {
      await clearAll();
    } catch {
      hidePantryChange();
      hainAlert("Error", "Some items couldn't be removed. Please try again.");
    }
  };

  // Clears the fields for the next item (keeps items already queued).
  const resetItemFields = () => {
    setNewItemName("");
    setSubmitNameError(null);
    setNewItemServings("");
    setNewItemQuantity("");
    setNewItemUnit("kg");
    setNewItemPantryCategory("Others");
    setShowPantryCategoryPicker(false);
    setCategoryTouched(false);
    setNewItemBestBefore("");
    setBestBeforeDate(new Date());
    setShowBestBeforePicker(false);
  };

  const resetItemForm = () => {
    resetItemFields();
    setEditingItem(null);
    setQueuedItems([]);
  };

  const closeItemForm = async () => {
    if (queuedItems.length > 0) {
      const discard = await hainConfirm(
        "Discard Items?",
        `You have ${queuedItems.length} item${queuedItems.length > 1 ? "s" : ""} ready to add. Close without adding ${queuedItems.length > 1 ? "them" : "it"}?`,
        {
          confirmText: "Discard",
          cancelText: "Keep Editing",
          destructive: true,
        },
      );
      if (!discard) return;
    }
    setShowAddModal(false);
    resetItemForm();
  };

  const handleItemNameChange = (name: string) => {
    setNewItemName(name);
    setSubmitNameError(null);
    if (!categoryTouched) {
      setNewItemPantryCategory(suggestPantryCategory(name) ?? "Others");
    }
  };

  const openEditItem = (item: PantryItem) => {
    const meta = parseNotes(item);
    const unit = UNIT_OPTIONS.includes(item.unit as UnitType)
      ? (item.unit as UnitType)
      : "kg";
    const expiry = item.expiry_date ? new Date(item.expiry_date) : null;
    setEditingItem(item);
    setNewItemName(item.ingredient_name);
    setNewItemServings(meta.servings ?? "");
    setNewItemQuantity(
      item.quantity ? String(parseFloat(String(item.quantity))) : "",
    );
    setNewItemUnit(unit);
    setNewItemPantryCategory(pantryItemCategoryLabel(item));
    // The current category is the user's own choice — don't overwrite it.
    setCategoryTouched(true);
    setBestBeforeDate(expiry ?? new Date());
    setNewItemBestBefore(
      expiry
        ? expiry.toLocaleDateString("en-US", { month: "short", day: "numeric" })
        : "",
    );
    setShowDetail(false);
    setShowAddModal(true);
  };

  const buildItemPayload = (category: string) => {
    const notesObj: Record<string, string> = {};
    if (newItemServings) notesObj.servings = newItemServings;
    return {
      category,
      quantity: newItemQuantity || undefined,
      unit: newItemQuantity ? newItemUnit : undefined,
      expiryDate: newItemBestBefore
        ? bestBeforeDate.toISOString().split("T")[0]
        : undefined,
      notes:
        Object.keys(notesObj).length > 0 ? JSON.stringify(notesObj) : undefined,
    };
  };

  const doUpdateItem = async (category: string) => {
    if (!editingItem) return;
    const trimmedName = newItemName.trim();
    const renamed = trimmedName.toLowerCase() !== editingItem.ingredient_name.trim().toLowerCase();
    if (renamed) {
      // Same "is it food?" check as adding a new item.
      const error = validateIngredientName(trimmedName, foodWords);
      if (error) {
        setSubmitNameError(error);
        return;
      }
      // Renamed to something with an allergen / disliked food / against the diet.
      if (!(await confirmAllergensAndDislikes(trimmedName))) return;
    }
    try {
      await updateItem(editingItem.pantry_id, {
        ...buildItemPayload(category),
        ...(renamed ? { name: trimmedName } : {}),
      });
      closeItemForm();
      showPantryChange({ action: "updated", names: [trimmedName || editingItem.ingredient_name] });
    } catch (error: any) {
      if (error?.response?.data?.field === "name") {
        setSubmitNameError(error.response.data.error);
        return;
      }
      hainAlert(
        "Error",
        error?.response?.data?.error || "Failed to update item",
      );
    }
  };

  // Soft warning when the picked category differs from the usual one for
  // this ingredient (Chicken → Poultry). Resolves with the category to save.
  const confirmCategory = () =>
    new Promise<string>((resolve) => {
      // The category field is hidden in the Grocery tab's form.
      const categoryShown = !!editingItem || activeTab !== "shoplist";
      if (
        !categoryShown ||
        !suggestedCategory ||
        suggestedCategory === newItemPantryCategory
      ) {
        resolve(newItemPantryCategory);
        return;
      }
      hainAlert(
        "Check Category",
        `${newItemName.trim()} is usually under ${suggestedCategory}. Do you want to change the category?`,
        [
          {
            text: `Change to ${suggestedCategory}`,
            onPress: () => {
              setNewItemPantryCategory(suggestedCategory);
              resolve(suggestedCategory);
            },
          },
          {
            text: `Keep as ${newItemPantryCategory}`,
            onPress: () => resolve(newItemPantryCategory),
          },
        ],
        { cancelable: false },
      );
    });

  // Asks before adding something that matches the user's allergens or
  // disliked foods. Resolves true to go ahead.
  const confirmAllergensAndDislikes = async (name: string) => {
    const lowerName = name.toLowerCase();
    const allergens: string[] = user?.allergens || [];
    const dislikes: string[] = user?.disliked_foods || [];
    const matches = (value: string) =>
      lowerName.includes(value.toLowerCase()) ||
      value.toLowerCase().includes(lowerName);

    const matchedAllergen = allergens.find(matches);
    if (matchedAllergen) {
      return hainConfirm(
        "Allergen Warning",
        `"${name}" matches your allergen "${matchedAllergen}". Add it anyway?`,
        { confirmText: "Add Anyway", destructive: true },
      );
    }
    const matchedDislike = dislikes.find(matches);
    if (matchedDislike) {
      return hainConfirm(
        "Disliked Food",
        `"${name}" is in your disliked foods ("${matchedDislike}"). Add it anyway?`,
        { confirmText: "Add Anyway" },
      );
    }
    // e.g. pork for a Vegetarian: ask before adding it.
    return confirmDietFit([name], user?.dietary_restrictions);
  };

  // Checks the item in the form and asks any confirmations. Returns what to
  // save, or null if the user needs to fix something or cancelled.
  const prepareCurrentItem = async (): Promise<CreatePantryItemData | null> => {
    const name = newItemName.trim();
    const error = validateIngredientName(name, foodWords);
    if (error) {
      setSubmitNameError(error);
      return null;
    }
    if (queuedItems.some((q) => q.name.toLowerCase() === name.toLowerCase())) {
      setSubmitNameError(`"${name}" is already in this list.`);
      return null;
    }
    if (newItemQuantityError) {
      hainAlert("Invalid Quantity", newItemQuantityError);
      return null;
    }
    const category = await confirmCategory();
    if (!(await confirmAllergensAndDislikes(name))) return null;
    return { name, ...buildItemPayload(category) };
  };

  // "Add another item": keep this one in the list and clear the form.
  const handleAddAnother = async () => {
    const item = await prepareCurrentItem();
    if (!item) return;
    setQueuedItems((prev) => [
      ...prev,
      { ...item, key: `${Date.now()}-${prev.length}` },
    ]);
    resetItemFields();
  };

  const removeQueuedItem = (key: string) =>
    setQueuedItems((prev) => prev.filter((q) => q.key !== key));

  // ── Voice add: say the items, they're added to the list below ──
  const voice = useVoiceTranscription();
  const [voiceNote, setVoiceNote] = useState<string | null>(null);
  const [voiceParsing, setVoiceParsing] = useState(false);
  const handleVoiceAdd = async () => {
    if (voice.status === "transcribing" || voiceParsing) return;
    if (voice.status === "idle") {
      setVoiceNote(null);
      await voice.start();
      return;
    }
    const text = await voice.stop();
    if (!text) return;
    setVoiceParsing(true);
    try {
      const { items, skipped } = await pantryApi.voiceItems(text);
      const added: (CreatePantryItemData & { key: string })[] = [];
      for (const item of items) {
        const already = [...queuedItems, ...added].some(
          (q) => q.name.toLowerCase() === item.name.toLowerCase(),
        );
        if (already) continue;
        // Same allergen / dislike / diet questions as typing it.
        if (!(await confirmAllergensAndDislikes(item.name))) continue;
        added.push({
          key: `voice-${Date.now()}-${added.length}`,
          name: item.name,
          category: suggestPantryCategory(item.name) ?? "Others",
          quantity: item.quantity || undefined,
          unit: item.quantity ? item.unit : undefined,
        });
      }
      setQueuedItems((prev) => [...prev, ...added]);
      setVoiceNote(
        (added.length
          ? `Heard “${text}”. Added ${added.length} item${added.length > 1 ? "s" : ""} below — check them, then tap Add.`
          : `Heard “${text}”, but no new foods to add.`) +
          (skipped.length ? ` Not food: ${skipped.join(", ")}.` : ""),
      );
    } catch (error: any) {
      setVoiceNote(error?.response?.data?.error || "Couldn't read that list. Try again, or type it.");
    } finally {
      setVoiceParsing(false);
    }
  };

  const handleAddItem = async () => {
    if (editingItem) {
      if (newItemQuantityError) {
        hainAlert("Invalid Quantity", newItemQuantityError);
        return;
      }
      await doUpdateItem(await confirmCategory());
      return;
    }

    const items: CreatePantryItemData[] = queuedItems.map(
      ({ key: _key, ...item }) => item,
    );
    if (hasCurrentItem || items.length === 0) {
      const current = await prepareCurrentItem();
      if (!current) return;
      items.push(current);
    }

    try {
      await addItemsBatch(items);
      setShowAddModal(false);
      resetItemForm();
      showPantryChange({ action: "added", names: items.map((i) => i.name) });
    } catch (error: any) {
      // Items before the failing one were saved; keep the rest to fix.
      const added: number = error?.addedCount ?? 0;
      const failed = items[added];
      const remaining = items.slice(added + 1);
      if (failed) {
        // Put the failed item back in the form so it can be fixed.
        setNewItemName(failed.name);
        setNewItemQuantity(failed.quantity ?? "");
        if (failed.unit && UNIT_OPTIONS.includes(failed.unit as UnitType)) {
          setNewItemUnit(failed.unit as UnitType);
        }
        if (failed.category) {
          setNewItemPantryCategory(failed.category);
          setCategoryTouched(true);
        }
        if (failed.expiryDate) {
          const expiry = new Date(failed.expiryDate);
          setBestBeforeDate(expiry);
          setNewItemBestBefore(
            expiry.toLocaleDateString("en-US", {
              month: "short",
              day: "numeric",
            }),
          );
        }
        if (error?.response?.data?.field === "name") {
          setSubmitNameError(error.response.data.error);
        }
      }
      setQueuedItems(
        remaining.map((item, i) => ({ ...item, key: `${Date.now()}-${i}` })),
      );
      hainAlert(
        "Couldn't Add Item",
        `${added > 0 ? `${added} item${added > 1 ? "s were" : " was"} added. ` : ""}"${failed?.name ?? "An item"}" wasn't added: ${error?.response?.data?.error || "please try again."}`,
      );
    }
  };

  const openDetail = (item: PantryItem) => {
    setSelectedItem(item);
    setShowDetail(true);
  };

  const formatItemInfo = (item: PantryItem) => {
    const parts: string[] = [];
    const meta = parseNotes(item);
    if (meta.servings)
      parts.push(`${meta.servings} serving${meta.servings === "1" ? "" : "s"}`);
    if (item.quantity && item.unit)
      parts.push(`${fmtAmount(parseFloat(String(item.quantity)))} ${item.unit}`);
    else if (item.quantity)
      parts.push(fmtAmount(parseFloat(String(item.quantity))));
    return parts.join(" | ");
  };

  const filteredPantryItems = (() => {
    let items = searchQuery.trim()
      ? pantryItems.filter((item) => matchesFoodSearch(item.ingredient_name, searchQuery))
      : [...pantryItems];

    if (filterCategory !== "All") {
      // item.category is the raw backend value (e.g. "poultry", "grain");
      // filterCategory is the display label (e.g. "Poultry", "Bread & Grains").
      // Resolve both through the same lookup used for icons so they compare equal.
      items = items.filter(
        (item) => pantryItemCategoryLabel(item) === filterCategory,
      );
    }

    if (filterExpiringSoon) {
      const week = Date.now() + 7 * 24 * 60 * 60 * 1000;
      items = items.filter((item) => {
        if (!item.expiry_date) return false;
        return new Date(item.expiry_date).getTime() <= week;
      });
    }

    if (sortBy === "name_asc") {
      items.sort((a, b) => a.ingredient_name.localeCompare(b.ingredient_name));
    } else if (sortBy === "date_desc") {
      items.sort(
        (a, b) =>
          new Date(b.created_at || 0).getTime() -
          new Date(a.created_at || 0).getTime(),
      );
    } else if (sortBy === "expiry_asc") {
      items.sort((a, b) => {
        if (!a.expiry_date && !b.expiry_date) return 0;
        if (!a.expiry_date) return 1;
        if (!b.expiry_date) return -1;
        return (
          new Date(a.expiry_date).getTime() - new Date(b.expiry_date).getTime()
        );
      });
    }

    return items;
  })();

  const filteredMealSuggestions = (() => {
    let meals = searchQuery.trim()
      ? mealSuggestions.filter((m) => matchesFoodSearch(m.name, searchQuery))
      : [...mealSuggestions];

    meals = meals.filter(
      (m) =>
        matchesMealType(m.meal_type, filterMealType) &&
        matchesCuisine(m.cuisine, filterCuisine),
    );

    // "Not to my liking" foods are left out (unless Settings shows them), like
    // on the server — this also drops already-loaded dishes right after the
    // list changes.
    const dislikes = (user?.disliked_foods ?? []).map((f) => f.trim()).filter(Boolean);
    if (excludeDisliked && dislikes.length > 0) {
      meals = meals.filter((m) => {
        const names = [
          ...(m.ingredients ?? []).map((i) => i.name),
          ...(m.matched_ingredients ?? []),
          ...(m.missing_ingredients ?? []),
        ].filter(Boolean);
        return !dislikes.some((d) => names.some((n) => hasWordOverlap(n, d)));
      });
    }

    if (excludeAllergens) meals = meals.filter((m) => !m.allergen_warning?.length);
    if (excludeDisliked) meals = meals.filter((m) => !m.disliked_warning?.length);
    // Dishes shown despite an allergen / disliked food go to the bottom.
    meals.sort(
      (a, b) =>
        Number(hasDishWarning(a.allergen_warning, a.disliked_warning)) -
        Number(hasDishWarning(b.allergen_warning, b.disliked_warning)),
    );

    if (sortBy === "name_asc") {
      meals.sort((a, b) => a.name.localeCompare(b.name));
    }

    return meals;
  })();

  // ─── Grocery handlers ────────────────────────────────────────────────────

  const filteredFolders = (() => {
    let folders = searchQuery.trim()
      ? groceryFolders.filter((f) => matchesFoodSearch(f.name, searchQuery))
      : [...groceryFolders];

    if (filterFolderType !== "All") {
      const wantRecipe = filterFolderType === "Meals & Recipe";
      folders = folders.filter((f) => isRecipeFolder(f) === wantRecipe);
    }

    if (sortBy === "name_asc") {
      folders.sort((a, b) => a.name.localeCompare(b.name));
    }

    return folders;
  })();

  // Under "Apply" in the filter sheet: what the current filters give.
  const filterResultLabel = (() => {
    const [count, one, many] =
      activeTab === "meals"
        ? [filteredMealSuggestions.length, "meal", "meals"]
        : activeTab === "shoplist"
          ? [filteredFolders.length, "folder", "folders"]
          : [filteredPantryItems.length, "item", "items"];
    return count === 0 ? "No matches" : `${count} ${count === 1 ? one : many}`;
  })();

  const handleDeleteFolder = (id: string) => {
    const folder = groceryFolders.find((f) => f.id === id);
    hainAlert(
      "Delete Folder",
      `Are you sure you want to delete "${folder?.name ?? "this folder"}"? This can't be undone.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => deleteFolder(id),
        },
      ],
    );
  };

  const handleEditFolder = (id: string, currentName: string) => {
    setRenameFolderId(id);
    setRenameFolderName(currentName);
  };

  const handleConfirmRename = async () => {
    const trimmed = renameFolderName.trim();
    if (!trimmed || !renameFolderId) return;
    await renameFolder(renameFolderId, trimmed);
    setRenameFolderId(null);
    setRenameFolderName("");
  };

  const handleCloseCreateFolder = () => {
    Keyboard.dismiss();
    setShowCreateFolderModal(false);
    setNewFolderName("");
    setFolderNameError("");
    setSelectedCategory(GROCERY_CATEGORIES[0]);
    setShowCategoryPicker(false);
  };

  const handleConfirmCreateFolder = () => {
    const trimmed = newFolderName.trim();
    if (!trimmed) {
      setFolderNameError("Please enter a folder name");
      return;
    }
    if (!ensureGroceryFolderRoom()) return;
    createFolder({
      id: Date.now().toString(),
      name: trimmed,
      category: selectedCategory.label,
      icon: selectedCategory.label,
      source: "manual",
    });
    handleCloseCreateFolder();
  };

  const renderGroceryList = () => (
    <>
      <ScrollView
        className="flex-1"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingTop: 16,
          paddingBottom: 120,
          flexGrow: 1,
        }}
      >
        <Text className="text-base font-bold text-gray-800 dark:text-[#f2f2f7]">
          Grocery List
        </Text>
        <Text className="text-sm text-gray-500 dark:text-[#8e8e93]">
          Manage your grocery shopping lists
        </Text>
        {filteredFolders.length > 0 && (
          <View style={{ flexDirection: "row", alignItems: "center", marginTop: 4, marginBottom: 16 }}>
            <Ionicons name="swap-horizontal" size={13} color={theme.textFaint} />
            <Text style={{ fontSize: 12, color: theme.textFaint, marginLeft: 4 }}>
              Swipe left on a folder to rename or delete it
            </Text>
          </View>
        )}
        {filteredFolders.length === 0 && <View style={{ height: 16 }} />}

        {filteredFolders.length === 0 ? (
          <View className="items-center justify-center py-16">
            <Ionicons name="cart-outline" size={64} color="#d1d5db" />
            <Text className="text-base text-gray-400 dark:text-[#8e8e93] mt-4 text-center px-8">
              Your grocery list is empty
            </Text>
            <Text
              style={{
                fontSize: 14,
                color: theme.textFaint,
                textAlign: "center",
                marginTop: 4,
              }}
            >
              Tap + to create your first folder
            </Text>
          </View>
        ) : (
          filteredFolders.map((item) => (
            <SwipeableFolderCard
              key={item.id}
              item={item}
              theme={theme}
              onPress={() =>
                navigation.navigate("GroceryItem", {
                  folderId: item.id,
                  folderName: item.name,
                  folderCategory: item.category,
                })
              }
              onDelete={() => handleDeleteFolder(item.id)}
              onEdit={() => handleEditFolder(item.id, item.name)}
            />
          ))
        )}
      </ScrollView>

      {/* ─── Rename Folder Modal ─── */}
      <Modal
        visible={renameFolderId !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setRenameFolderId(null)}
        statusBarTranslucent
      >
        <TouchableOpacity
          style={{
            flex: 1,
            backgroundColor: "rgba(0,0,0,0.65)",
            justifyContent: "center",
            alignItems: "center",
          }}
          activeOpacity={1}
          onPress={() => setRenameFolderId(null)}
        >
          <TouchableOpacity
            activeOpacity={1}
            style={{
              backgroundColor: theme.bgCard,
              borderRadius: 20,
              padding: 24,
              width: "85%",
              shadowColor: "#000",
              shadowOffset: { width: 0, height: 8 },
              shadowOpacity: 0.15,
              shadowRadius: 16,
              elevation: 10,
            }}
          >
            <Text
              style={{
                fontSize: 18,
                fontWeight: "800",
                color: theme.text,
                marginBottom: 16,
              }}
            >
              Rename Folder
            </Text>
            <TextInput
              style={{
                backgroundColor: theme.bgSubtle,
                borderRadius: 12,
                paddingHorizontal: 16,
                height: 48,
                fontSize: 14,
                color: theme.text,
              }}
              value={renameFolderName}
              onChangeText={setRenameFolderName}
              autoFocus
              returnKeyType="done"
              onSubmitEditing={handleConfirmRename}
            />
            <View style={{ flexDirection: "row", gap: 12, marginTop: 20 }}>
              <TouchableOpacity
                onPress={() => setRenameFolderId(null)}
                style={{
                  flex: 1,
                  paddingVertical: 14,
                  borderRadius: 12,
                  backgroundColor: theme.bgSubtle,
                  alignItems: "center",
                }}
              >
                <Text
                  style={{
                    fontSize: 15,
                    fontWeight: "600",
                    color: theme.textSecondary,
                  }}
                >
                  Cancel
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleConfirmRename}
                style={{
                  flex: 1,
                  paddingVertical: 14,
                  borderRadius: 12,
                  backgroundColor: "#194132",
                  alignItems: "center",
                }}
              >
                <Text
                  style={{ fontSize: 15, fontWeight: "700", color: "#ffffff" }}
                >
                  Save
                </Text>
              </TouchableOpacity>
            </View>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
    </>
  );

  const renderIngredientGridCard = (item: PantryItem) => {
    const info = formatItemInfo(item);
    // The user's allergens / disliked foods this item is — whole words, so
    // an "egg" allergy doesn't mark "eggplant". Shown as the yellow ribbon.
    const matchedAllergens = (user?.allergens || []).filter((a) => hasWordOverlap(item.ingredient_name, a));
    const matchedDislikes = matchedAllergens.length
      ? []
      : (user?.disliked_foods || []).filter((d) => hasWordOverlap(item.ingredient_name, d));

    const isExpiringSoon = item.expiry_date
      ? new Date(item.expiry_date).getTime() - Date.now() <=
        7 * 24 * 60 * 60 * 1000
      : false;

    return (
      <TouchableOpacity
        style={{
          width: "48%",
          backgroundColor: theme.bgCard,
          borderRadius: 16,
          borderWidth: 1,
          borderColor: theme.border,
          padding: 12,
          marginBottom: 12,
          shadowColor: "#000",
          shadowOffset: { width: 0, height: 1 },
          shadowOpacity: 0.06,
          shadowRadius: 4,
          elevation: 2,
        }}
        onPress={() => openDetail(item)}
      >
        <View
          style={{
            width: "100%",
            height: 88,
            backgroundColor: theme.bgSubtle,
            borderRadius: 12,
            marginBottom: 8,
            justifyContent: "center",
            alignItems: "center",
            overflow: "hidden",
          }}
        >
          <CategoryIcon
            label={item.category ?? ""}
            size={40}
            context="pantry"
            color="#194132"
          />
          <WarningRibbon allergens={matchedAllergens} dislikes={matchedDislikes} />
        </View>
        <Text
          style={{ fontSize: 13, fontWeight: "700", color: theme.text }}
          numberOfLines={1}
        >
          {item.ingredient_name}
        </Text>
        {info ? (
          <Text
            style={{ fontSize: 11, color: theme.textFaint, marginTop: 1 }}
            numberOfLines={1}
          >
            {info}
          </Text>
        ) : null}
        <PendingSyncBadge id={item.pantry_id} />
        <View
          style={{ flexDirection: "row", alignItems: "center", marginTop: 4 }}
        >
          <Ionicons name="calendar-outline" size={10} color={theme.textFaint} />
          <Text style={{ fontSize: 10, color: theme.textFaint, marginLeft: 3 }}>
            {formatDate(item.created_at) || "N/A"}
          </Text>
        </View>
        {item.expiry_date && (
          <View
            style={{ flexDirection: "row", alignItems: "center", marginTop: 2 }}
          >
            <Ionicons
              name="warning-outline"
              size={10}
              color={isExpiringSoon ? "#ef4444" : "#f59e0b"}
            />
            <Text
              style={{
                fontSize: 10,
                color: isExpiringSoon ? "#ef4444" : "#d97706",
                marginLeft: 3,
              }}
            >
              {isExpiringSoon ? "Exp. soon: " : "Best before: "}
              {formatDate(item.expiry_date)}
            </Text>
          </View>
        )}
      </TouchableOpacity>
    );
  };

  const renderMyPantry = () => (
    <ScrollView
      className="flex-1"
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{ paddingBottom: 120 }}
    >
      {isLoading && pantryItems.length === 0 ? (
        <SkeletonGrid count={12} columns={3} style={{ paddingTop: 20 }} />
      ) : (
        <View className="px-5 mt-4">
          <View className="flex-row justify-between items-center mb-3">
            <Text className="text-base font-bold text-gray-800 dark:text-[#f2f2f7]">
              Ingredients
            </Text>
            <View className="flex-row items-center">
              <Text className="text-sm text-gray-500 dark:text-[#8e8e93]">
                {pantryItems.length} items
              </Text>
              {pantryItems.length > 0 && (
                <TouchableOpacity
                  onPress={handleClearPantry}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  accessibilityRole="button"
                  accessibilityLabel="Clear all pantry items"
                  style={{ marginLeft: 14 }}
                >
                  <Text style={{ fontSize: 14, fontWeight: "600", color: "#ef4444" }}>
                    Clear all
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          </View>

          {/* Pantry limit indicator */}
          {pantryLimit !== null && (
            <View style={{ marginBottom: 14 }}>
              <View
                style={{
                  flexDirection: "row",
                  justifyContent: "space-between",
                  marginBottom: 5,
                }}
              >
                <Text
                  style={{
                    fontSize: 12,
                    fontWeight: "500",
                    color: pantryAtLimit
                      ? "#ef4444"
                      : pantryNearLimit
                        ? "#d97706"
                        : theme.textMuted,
                  }}
                >
                  {pantryAtLimit
                    ? "Pantry full — upgrade to add more"
                    : `${pantryUsed} / ${pantryLimit} pantry slots used`}
                </Text>
                {userTier === "free" && (
                  <Text
                    style={{
                      fontSize: 10,
                      color: "#92400e",
                      fontWeight: "700",
                      letterSpacing: 0.5,
                    }}
                  >
                    FREE PLAN
                  </Text>
                )}
              </View>
              <View
                style={{
                  height: 5,
                  backgroundColor: theme.bgMuted,
                  borderRadius: 99,
                  overflow: "hidden",
                }}
              >
                <View
                  style={{
                    height: 5,
                    width: `${pantryPct * 100}%` as any,
                    backgroundColor: pantryAtLimit
                      ? "#ef4444"
                      : pantryNearLimit
                        ? "#f59e0b"
                        : "#194132",
                    borderRadius: 99,
                  }}
                />
              </View>
            </View>
          )}

          {filteredPantryItems.length > 0 ? (
            <View
              className="flex-row flex-wrap"
              style={{ justifyContent: "space-between" }}
            >
              {filteredPantryItems.map((item) => (
                <React.Fragment key={item.pantry_id}>
                  {renderIngredientGridCard(item)}
                </React.Fragment>
              ))}
            </View>
          ) : (
            <View className="bg-gray-50 dark:bg-[#1c1c1e] rounded-xl p-6 items-center">
              <Text className="text-sm text-gray-400 dark:text-[#8e8e93]">
                {searchQuery.trim()
                  ? `No ingredients matching "${searchQuery}"`
                  : "No ingredients added yet"}
              </Text>
            </View>
          )}
        </View>
      )}
    </ScrollView>
  );

  // Weekly AI suggestion limit reached → offer an upgrade instead of an error.
  const showAiLimitUpsell = () =>
    hainAlert(
      "Weekly Limit Reached",
      `You've used all ${aiLimit ?? ""} AI meal suggestions for this week. ${
        userTier === "basic"
          ? "Upgrade to HAIN Pro for unlimited suggestions."
          : "Upgrade to Basic for 50 a week, or HAIN Pro for unlimited."
      } Your suggestions reset every Monday.`,
      [
        { text: "Not now", style: "cancel" },
        {
          text: "See Plans",
          onPress: () =>
            navigation.navigate("Main", {
              screen: "ProfileTab",
              params: {
                screen: "Subscriptions",
                params: { initialPlan: userTier === "basic" ? "pro" : "basic" },
              },
            }),
        },
      ],
      { icon: "flash-outline", variant: "warning" },
    );

  const refreshLimits = () =>
    authApi
      .getLimits()
      .then((data) => {
        setUserTier(data.tier);
        setLimitsData({ limits: data.limits, usage: data.usage });
      })
      .catch(() => {});

  const onRefreshMeals = async () => {
    // Already at the limit — don't send a request the server will refuse.
    if (aiAtLimit) {
      showAiLimitUpsell();
      return;
    }
    try {
      await fetchMealSuggestions({ refresh: true });
    } catch (error: any) {
      if (error?.response?.data?.limit_reached) {
        showAiLimitUpsell();
      } else {
        hainAlert(
          "Couldn't Get Suggestions",
          error?.response?.data?.error || "Please check your connection and try again.",
        );
      }
    } finally {
      // Refresh usage counts after a suggestion call
      refreshLimits();
    }
  };

  // ── Food preference shortcuts (Meals → Filter & Sort) ──────────────────
  // Allergens, disliked foods and dietary choices shape the suggestions, so
  // the Meals filter links straight to them. Coming back with changes offers
  // a refresh (it isn't automatic: a refresh uses an AI suggestion).
  const prefsKey = (u: typeof user) =>
    JSON.stringify([
      [...(u?.allergens ?? [])].sort(),
      [...(u?.disliked_foods ?? [])].sort(),
      [...(u?.dietary_restrictions ?? [])].sort(),
    ]);
  const prefsBeforeShortcut = useRef<string | null>(null);

  const openPreferenceShortcut = (
    route: "MealPrefAllergens" | "MealPrefDislikedFoods" | "MealPrefDietaryChoices",
  ) => {
    prefsBeforeShortcut.current = prefsKey(useAuthStore.getState().user);
    setShowFilterPanel(false);
    // Let the sheet close before the next screen slides in.
    setTimeout(() => navigation.navigate(route), 250);
  };

  useFocusEffect(
    useCallback(() => {
      const before = prefsBeforeShortcut.current;
      if (before === null) return;
      prefsBeforeShortcut.current = null;
      if (before === prefsKey(useAuthStore.getState().user)) return;
      hainAlert(
        "Preferences Updated",
        "Get new meal suggestions that follow your updated food preferences?",
        [
          { text: "Later", style: "cancel" },
          { text: "Refresh Suggestions", onPress: () => onRefreshMeals() },
        ],
        { variant: "confirm" },
      );
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []),
  );

  const summarizePrefs = (items: string[] | null | undefined, empty: string) => {
    const list = (items ?? []).filter(Boolean);
    if (list.length === 0) return empty;
    return list.length <= 2 ? list.join(", ") : `${list.slice(0, 2).join(", ")} +${list.length - 2} more`;
  };

  // Opens a searched recipe in the same Cook Now screen the suggestions use.
  // It's in the root stack, so Back returns here (Pantry → Meals) — and it
  // loads any recipe, not only "official" ones.
  const openSearchedRecipe = (recipe: any) => {
    const ingredients: {
      name: string;
      amount: number | string;
      unit: string;
    }[] = (Array.isArray(recipe.ingredients) ? recipe.ingredients : []).map(
      (i: any) => ({
        name: String(i?.name ?? i ?? ""),
        amount: i?.amount ?? "",
        unit: i?.unit ?? "",
      }),
    );
    // Mark what the user already has, by loose name match against the pantry.
    const pantryNames = pantryItems.map((p) => p.ingredient_name.toLowerCase());
    const inPantry = (name: string) => {
      const n = name.toLowerCase();
      return pantryNames.some((p) => n.includes(p) || p.includes(n));
    };
    const names = ingredients.map((i) => i.name).filter(Boolean);
    navigation.navigate("SuggestionDetail", {
      recipeId: recipe.id,
      name: recipe.title,
      description: recipe.description ?? "",
      food_image: recipe.image ?? undefined,
      cooking_time: String(recipe.cookingTime ?? ""),
      servings: Number(recipe.servings) || 4,
      region: recipe.region ?? "",
      matched_ingredients: names.filter(inPantry),
      missing_ingredients: names.filter((n) => !inPantry(n)),
      ingredients,
      instructions: Array.isArray(recipe.instructions)
        ? recipe.instructions
        : [],
    });
  };

  // Meals tab while typing: results from the whole HAIN recipe dataset.
  const renderMealSearch = () => (
    <ScrollView
      className="flex-1"
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{
        paddingHorizontal: 20,
        paddingTop: 16,
        paddingBottom: 120,
      }}
    >
      <View className="flex-row items-center justify-between mb-3">
        <Text className="text-base font-bold text-gray-800 dark:text-[#f2f2f7]">
          All HAIN Recipes
        </Text>
        {isSearchingRecipes ? (
          <ActivityIndicator size="small" color="#194132" />
        ) : (
          <Text style={{ fontSize: 13, color: theme.textMuted }}>
            {recipeSearchResults.length} result
            {recipeSearchResults.length !== 1 ? "s" : ""}
          </Text>
        )}
      </View>

      {!isSearchingRecipes && recipeSearchResults.length === 0 ? (
        <View className="items-center py-14">
          <Ionicons name="search-outline" size={44} color="#d1d5db" />
          <Text className="text-base font-semibold text-gray-700 dark:text-[#ebebf5] mt-3">
            No recipes found
          </Text>
          <Text className="text-sm text-gray-400 dark:text-[#8e8e93] mt-1 text-center px-6">
            Nothing matches &quot;{searchQuery.trim()}&quot;. Try another dish
            name.
          </Text>
        </View>
      ) : (
        recipeSearchResults.map((recipe, index) => (
          <TouchableOpacity
            key={`${recipe.id}-${index}`}
            activeOpacity={0.8}
            onPress={() => openSearchedRecipe(recipe)}
            style={{
              flexDirection: "row",
              alignItems: "center",
              backgroundColor: theme.bgCard,
              borderRadius: 16,
              borderWidth: 1,
              borderColor: theme.borderSubtle,
              padding: 10,
              marginBottom: 10,
            }}
          >
            {recipe.image ? (
              <Image
                source={{ uri: recipe.image }}
                style={{ width: 64, height: 64, borderRadius: 12 }}
                resizeMode="cover"
              />
            ) : (
              <View
                style={{
                  width: 64,
                  height: 64,
                  borderRadius: 12,
                  backgroundColor: theme.bgSubtle,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Ionicons name="restaurant-outline" size={24} color="#194132" />
              </View>
            )}
            <View style={{ flex: 1, marginLeft: 12 }}>
              <Text
                className="text-[15px] font-bold text-gray-800 dark:text-[#f2f2f7]"
                numberOfLines={2}
              >
                {recipe.title}
              </Text>
              <Text
                style={{ fontSize: 12, color: theme.textMuted, marginTop: 3 }}
                numberOfLines={1}
              >
                {[recipe.region, recipe.cuisine].filter(Boolean).join(" · ") ||
                  "HAIN recipe"}
                {recipe.cookingTime ? `  ·  ${recipe.cookingTime}` : ""}
              </Text>
            </View>
            <Ionicons
              name="chevron-forward"
              size={18}
              color={theme.textFaint}
            />
          </TouchableOpacity>
        ))
      )}
    </ScrollView>
  );

  // The user's diets, to mark matching tags on suggestion cards.
  const userDietTags = new Set(
    (Array.isArray(user?.dietary_restrictions) ? user.dietary_restrictions : [])
      .map((d: string) => String(d).toLowerCase()),
  );

  const renderMeals = () => (
    <ScrollView
      className="flex-1"
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{ paddingBottom: 120 }}
      refreshControl={
        <RefreshControl
          refreshing={isLoadingSuggestions}
          onRefresh={onRefreshMeals}
          tintColor="transparent"
          colors={["transparent"]}
        />
      }
    >
      <View className="px-5 mt-4">
        <View className="flex-row items-center justify-between">
          <View>
            <Text className="text-base font-bold text-gray-800 dark:text-[#f2f2f7]">
              Suggested Meals
            </Text>
            <Text className="text-sm text-gray-500 dark:text-[#8e8e93]">
              {pantryItems.length > 0
                ? "Based on your pantry ingredients"
                : "Discover popular Filipino recipes"}
            </Text>
          </View>
          {mealSuggestionHistory.length > 1 && (
            <View className="flex-row items-center gap-2">
              <TouchableOpacity
                onPress={viewPreviousMealSuggestions}
                disabled={mealSuggestionHistoryIndex <= 0}
                style={{ opacity: mealSuggestionHistoryIndex <= 0 ? 0.3 : 1 }}
              >
                <Ionicons
                  name="chevron-back-circle-outline"
                  size={26}
                  color="#194132"
                />
              </TouchableOpacity>
              <Text style={{ fontSize: 12, color: theme.textFaint }}>
                {mealSuggestionHistoryIndex + 1}/{mealSuggestionHistory.length}
              </Text>
              <TouchableOpacity
                onPress={viewNextMealSuggestions}
                disabled={
                  mealSuggestionHistoryIndex >= mealSuggestionHistory.length - 1
                }
                style={{
                  opacity:
                    mealSuggestionHistoryIndex >=
                    mealSuggestionHistory.length - 1
                      ? 0.3
                      : 1,
                }}
              >
                <Ionicons
                  name="chevron-forward-circle-outline"
                  size={26}
                  color="#194132"
                />
              </TouchableOpacity>
            </View>
          )}
        </View>
        <View className="mb-3" />

        {/* AI suggestions left — a plain line and a thin bar, no box */}
        {aiLimit === null ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 2, paddingVertical: 4 }}>
            <Ionicons name="flash-outline" size={15} color="#194132" />
            <Text style={{ fontSize: 13, fontWeight: "600", color: theme.text }}>
              Unlimited AI suggestions
            </Text>
            <Text style={{ marginLeft: "auto" as any, fontSize: 12, fontWeight: "700", color: "#194132", letterSpacing: 0.5 }}>
              PRO
            </Text>
          </View>
        ) : (
          <View style={{ paddingHorizontal: 2, paddingVertical: 4 }}>
            <View
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: 8,
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <Ionicons
                  name="flash-outline"
                  size={15}
                  color={aiAtLimit ? "#dc2626" : aiNearLimit ? "#d97706" : "#194132"}
                />
                <Text
                  style={{
                    fontSize: 13,
                    fontWeight: "600",
                    color: aiAtLimit ? "#dc2626" : theme.text,
                  }}
                >
                  {aiAtLimit
                    ? "Weekly limit reached"
                    : `${aiRemaining} AI suggestion${aiRemaining !== 1 ? "s" : ""} left`}
                </Text>
              </View>
              <Text style={{ fontSize: 12, color: theme.textMuted }}>
                {Math.min(aiUsed, aiLimit ?? aiUsed)}/{aiLimit} this week
              </Text>
            </View>
            <View
              style={{
                height: 3,
                backgroundColor: theme.bgMuted,
                borderRadius: 99,
                overflow: "hidden",
              }}
            >
              <View
                style={{
                  height: 3,
                  width: `${aiPct * 100}%` as any,
                  backgroundColor: aiAtLimit ? "#dc2626" : aiNearLimit ? "#d97706" : "#194132",
                  borderRadius: 99,
                }}
              />
            </View>
            {aiAtLimit && (
              <Text style={{ fontSize: 12, color: theme.textMuted, marginTop: 6 }}>
                Upgrade to Pro for unlimited AI suggestions
              </Text>
            )}
          </View>
        )}
        <View
          style={{
            height: 1,
            backgroundColor: theme.border, // or "#e5e7eb"
            marginVertical: 12,
          }}
        />

        {/* Settings shows allergen / disliked dishes: say so above the list */}
        {(!excludeAllergens || !excludeDisliked) && (
          <TouchableOpacity
            onPress={() => (navigation as any).navigate("ProfileTab", { screen: "AccountProfile" })}
            activeOpacity={0.7}
            style={{ flexDirection: "row", alignItems: "flex-start", paddingHorizontal: 2, marginBottom: 12 }}
          >
            <Ionicons name="alert-circle-outline" size={16} color="#d97706" style={{ marginRight: 6, marginTop: 1 }} />
            <Text style={{ fontSize: 12.5, color: "#b45309", flex: 1, lineHeight: 17 }}>
              {!excludeAllergens && !excludeDisliked
                ? "Dishes with your allergens and foods you dislike are shown, marked with a yellow ribbon."
                : !excludeAllergens
                  ? "Dishes with your allergens are shown, marked ALLERGEN. Check the ingredients before cooking."
                  : "Dishes with foods you dislike are shown, marked DISLIKED."}{" "}
              <Text style={{ fontWeight: "700", color: "#b45309" }}>Settings</Text>
            </Text>
          </TouchableOpacity>
        )}

        {filteredMealSuggestions.length > 0 ? (
          filteredMealSuggestions.map((meal, index) => (
            <TouchableOpacity
              key={`${meal.recipe_id || meal.name}-${index}`}
              activeOpacity={0.9}
              className="mb-4"
              style={{
                shadowColor: "#000",
                shadowOffset: { width: 0, height: 10 },
                shadowOpacity: 0.18,
                shadowRadius: 1,
                elevation: 8,
                borderRadius: 24,
              }}
              onPress={() =>
                navigation.navigate("SuggestionDetail", {
                  recipeId: meal.recipe_id,
                  suggestionId: meal.suggestion_id,
                  name: meal.name,
                  description: meal.description,
                  food_image: meal.food_image,
                  cooking_time: meal.cooking_time,
                  servings: meal.servings || 4,
                  region: meal.region,
                  matched_ingredients: meal.matched_ingredients,
                  missing_ingredients: meal.missing_ingredients,
                  similarity_score: meal.similarity_score,
                  ingredients: meal.ingredients || [],
                  instructions: meal.instructions || [],
                })
              }
            >
              <View
                className="bg-white dark:bg-[#1c1c1e] rounded-2xl border border-gray-200 dark:border-[#2c2c2e] mb-4 overflow-hidden"
                style={{
                  shadowColor: "#000",
                  shadowOffset: { width: 0, height: 1 },
                  shadowOpacity: 0.25,
                  shadowRadius: 4.65,
                  elevation: 6,
                }}
              >
                <View>
                  {meal.food_image ? (
                    <Image
                      source={{ uri: meal.food_image }}
                      className="w-full h-40"
                      resizeMode="cover"
                    />
                  ) : (
                    <View className="w-full h-32 bg-gray-100 dark:bg-[#2c2c2e] justify-center items-center">
                      <Ionicons
                        name="restaurant-outline"
                        size={48}
                        color="#194132"
                      />
                    </View>
                  )}
                  {/* Shown despite an allergen / disliked food (Settings) */}
                  <WarningRibbon allergens={meal.allergen_warning} dislikes={meal.disliked_warning} />
                </View>
                <View className="p-4">
                  {/* Title + cooking time + region inline */}
                  <View style={{ flexDirection: "row", alignItems: "center" }}>
                    <Text
                      className="text-base font-bold text-gray-800 dark:text-[#f2f2f7]"
                      style={{ flex: 1 }}
                      numberOfLines={2}
                    >
                      {meal.name}
                    </Text>
                    {meal.cooking_time ? (
                      <View
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          marginLeft: 8,
                        }}
                      >
                        <Ionicons
                          name="time-outline"
                          size={12}
                          color="#6b7280"
                        />
                        <Text
                          className="text-xs text-gray-500 dark:text-[#8e8e93]"
                          style={{ marginLeft: 3 }}
                        >
                          {meal.cooking_time}
                        </Text>
                      </View>
                    ) : null}
                    {meal.region ? (
                      <View className="px-2 py-0.5 ml-2">
                        <Text className="text-xs text-blue-700 font-medium">
                          {meal.region}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                  <Text className="text-sm text-gray-600 dark:text-[#ebebf5] mt-1">
                    {meal.description}
                  </Text>
                  {hasDishWarning(meal.allergen_warning, meal.disliked_warning) && (
                    <View style={{ flexDirection: "row", alignItems: "center", marginTop: 8 }}>
                      <Ionicons name="alert-circle-outline" size={15} color="#d97706" style={{ marginRight: 5 }} />
                      <Text style={{ fontSize: 13, fontWeight: "600", color: "#b45309", flex: 1 }}>
                        {dishWarningText(meal.allergen_warning, meal.disliked_warning)}
                      </Text>
                    </View>
                  )}

                  {/* Dietary tags — the user's own diets get a check */}
                  {/* Plain icon + text — no border or box. "Halal-friendly" counts
                      as the user's Halal diet (checked from the ingredients). */}
                  {meal.dietary_tags && meal.dietary_tags.length > 0 && (
                    <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 14, rowGap: 4, marginTop: 10 }}>
                      {meal.dietary_tags.map((tag) => {
                        const key = tag.toLowerCase().replace(/-friendly$/, "");
                        const mine = userDietTags.has(key);
                        return (
                          <View key={tag} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                            <Ionicons
                              name={mine ? "checkmark-circle-outline" : "leaf-outline"}
                              size={13}
                              color="#194132"
                            />
                            <Text style={{ fontSize: 12, fontWeight: mine ? "700" : "600", color: "#194132" }}>{tag}</Text>
                          </View>
                        );
                      })}
                    </View>
                  )}

                  {/* Collapsible ingredients toggle */}
                  {((meal.matched_ingredients &&
                    meal.matched_ingredients.length > 0) ||
                    (meal.missing_ingredients &&
                      meal.missing_ingredients.length > 0)) && (
                    <TouchableOpacity
                      onPress={() =>
                        setExpandedIngredients((prev) => ({
                          ...prev,
                          [meal.name]: !prev[meal.name],
                        }))
                      }
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        marginTop: 10,
                      }}
                      activeOpacity={0.7}
                    >
                      <Text
                        style={{
                          fontSize: 12,
                          color: "#194132",
                          fontWeight: "600",
                          marginRight: 4,
                        }}
                      >
                        {expandedIngredients[meal.name]
                          ? "Hide ingredients"
                          : "Show ingredients"}
                      </Text>
                      <Ionicons
                        name={
                          expandedIngredients[meal.name]
                            ? "chevron-up"
                            : "chevron-down"
                        }
                        size={12}
                        color="#194132"
                      />
                    </TouchableOpacity>
                  )}

                  {/* Ingredients — collapsed by default */}
                  {expandedIngredients[meal.name] && (
                    <>
                      {meal.matched_ingredients &&
                        meal.matched_ingredients.length > 0 && (
                          <View className="mt-2">
                            <Text className="text-xs text-gray-500 dark:text-[#8e8e93] mb-1">
                              You have:
                            </Text>
                            <View className="flex-row flex-wrap">
                              {[
                                ...new Set(
                                  meal.matched_ingredients.map((ing) =>
                                    ing.toLowerCase(),
                                  ),
                                ),
                              ].map((ing, i) => (
                                <View
                                  key={`matched-${ing}-${i}`}
                                  className="px-3 py-1 mr-2 mb-1"
                                >
                                  <Text className="text-xs text-green-800 font-medium">
                                    {ing}
                                  </Text>
                                </View>
                              ))}
                            </View>
                          </View>
                        )}
                      {meal.missing_ingredients &&
                        meal.missing_ingredients.length > 0 && (
                          <View className="mt-2">
                            <Text className="text-xs text-gray-500 dark:text-[#8e8e93] mb-1">
                              You need:
                            </Text>
                            <View className="flex-row flex-wrap">
                              {meal.missing_ingredients.map((ing, i) => (
                                <View
                                  key={`missing-${ing}-${i}`}
                                  className="px-3 py-1 mr-2 mb-1"
                                >
                                  <Text className="text-xs text-amber-700 font-medium">
                                    {ing}
                                  </Text>
                                </View>
                              ))}
                            </View>
                          </View>
                        )}
                    </>
                  )}
                </View>
              </View>
            </TouchableOpacity>
          ))
        ) : isLoadingSuggestions ? (
          // The loading card itself is a centered overlay (see
          // useAppLoading above); the page shows card placeholders.
          <SkeletonCards count={3} padding={0} imageHeight={160} />
        ) : !searchQuery.trim() ? (
          <View className="items-center justify-center py-16">
            <Ionicons name="restaurant-outline" size={64} color="#d1d5db" />
            <Text className="text-base text-gray-400 dark:text-[#8e8e93] mt-4 text-center px-8">
              Pull down to get AI-powered meal suggestions based on your pantry
            </Text>
          </View>
        ) : null}
        {/* AI picked and described these dishes */}
        {filteredMealSuggestions.length > 0 && <AiDisclaimer style={{ marginTop: 4, marginBottom: 8 }} />}
      </View>
    </ScrollView>
  );

  return (
    <SafeAreaView className="flex-1 bg-white dark:bg-[#0f0f0f]" edges={["top"]}>
      {/* Header */}
      <View className="px-5 pt-2 pb-3">
        <View className="flex-row items-center justify-between mb-3">
          <Text style={{ fontSize: 26, fontWeight: "800", color: "#194132" }}>
            {TABS.find((t) => t.key === activeTab)?.label}
          </Text>
          <TouchableOpacity
            onPress={() => navigation.navigate("SavedRecipes")}
            accessibilityLabel="Saved recipes"
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons
              name="bookmark-outline"
              size={24}
              color={theme.textSecondary}
            />
          </TouchableOpacity>
        </View>
        <View className="flex-row items-center gap-3">
          <View className="flex-1 flex-row items-center bg-gray-100 dark:bg-[#2c2c2e] rounded-xl px-3 h-11">
            <Ionicons name="search-outline" size={18} color={theme.textFaint} />
            <TextInput
              className="flex-1 ml-2 text-sm text-gray-800 dark:text-[#f2f2f7]"
              placeholder={
                activeTab === "pantry"
                  ? "Search your pantry"
                  : activeTab === "meals"
                    ? "Search all HAIN recipes"
                    : "Search grocery folders"
              }
              placeholderTextColor={theme.textFaint}
              value={searchQuery}
              onChangeText={setSearchQuery}
              returnKeyType="search"
            />
            {!!searchQuery && (
              <TouchableOpacity
                onPress={() => setSearchQuery("")}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityLabel="Clear search"
              >
                <Ionicons
                  name="close-circle"
                  size={18}
                  color={theme.textFaint}
                />
              </TouchableOpacity>
            )}
          </View>
          <TouchableOpacity
            style={{
              width: 44,
              height: 44,
              borderRadius: 12,
              backgroundColor: FILTER_INK,
              justifyContent: "center",
              alignItems: "center",
            }}
            onPress={() => setShowFilterPanel(true)}
            accessibilityLabel={activeFilterCount ? `Filters, ${activeFilterCount} active` : "Filters"}
          >
            <Ionicons name="options-outline" size={20} color="#fff" />
            <FilterCountBadge count={activeFilterCount} ringColor={theme.bg} />
          </TouchableOpacity>
        </View>
      </View>

      {/* Tab Switcher — brand element, keep as-is */}
      <View
        className="mx-5 rounded-2xl overflow-hidden mb-4 mt-3"
        style={{ backgroundColor: "#9CB5A5" }}
        onLayout={(e) => setTabBarWidth(e.nativeEvent.layout.width)}
      >
        {tabBarWidth > 0 && (
          <Animated.View
            style={{
              position: "absolute",
              top: 0,
              bottom: 0,
              width: tabWidth,
              borderRadius: 15,
              backgroundColor: "#2D5A45",
              transform: [{ translateX: slideAnim }],
            }}
          />
        )}
        <View className="flex-row">
          {TABS.map((tab) => (
            <TouchableOpacity
              key={tab.key}
              className="flex-1 py-3 items-center"
              activeOpacity={0.7}
              onPress={() => switchTab(tab.key)}
            >
              <Text className="text-sm font-semibold text-white">
                {tab.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {/* Tab Content */}
      {activeTab === "pantry" && renderMyPantry()}
      {activeTab === "meals" &&
        (searchQuery.trim() ? renderMealSearch() : renderMeals())}
      {activeTab === "shoplist" && renderGroceryList()}

      {/* Create Folder Modal */}
      <SheetModal visible={showCreateFolderModal} animationType="slide"
        statusBarTranslucent
      >
        <SheetPage>
        <View
          style={{
            flex: 1,
            backgroundColor: theme.bg,
            paddingTop: 20,
          }}
        >
          <KeyboardAvoidingView
            behavior={Platform.OS === "ios" ? "padding" : "height"}
            className="flex-1"
          >
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                paddingHorizontal: 20,
                paddingBottom: 12,
                borderBottomWidth: 1,
                borderBottomColor: theme.borderSubtle,
              }}
            >
              <TouchableOpacity
                onPress={handleCloseCreateFolder}
                hitSlop={{ top: 15, bottom: 15, left: 15, right: 15 }}
              >
                <Ionicons name="close" size={26} color={theme.textSecondary} />
              </TouchableOpacity>
              <Text
                style={{ fontSize: 18, fontWeight: "700", color: theme.text }}
              >
                Create Folder
              </Text>
              <View style={{ width: 26 }} />
            </View>

            <ScrollView
              className="flex-1 px-5 pt-5"
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              {/* Folder Name */}
              <View className="mb-4">
                <Text
                  style={{
                    fontSize: 14,
                    fontWeight: "600",
                    color: theme.text,
                    marginBottom: 4,
                  }}
                >
                  Folder Name
                </Text>
                <TextInput
                  style={{
                    backgroundColor: theme.bgInput,
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: theme.border,
                    paddingHorizontal: 16,
                    height: 48,
                    fontSize: 16,
                    color: theme.text,
                  }}
                  placeholder="e.g. Adobo Ingredients, Weekly Groceries..."
                  placeholderTextColor={theme.textFaint}
                  value={newFolderName}
                  onChangeText={(v) => {
                    setNewFolderName(v);
                    if (folderNameError) setFolderNameError("");
                  }}
                  returnKeyType="done"
                  autoFocus
                />
                {folderNameError ? (
                  <Text
                    style={{ fontSize: 12, color: "#ef4444", marginTop: 4 }}
                  >
                    {folderNameError}
                  </Text>
                ) : null}
              </View>

              {/* Category */}
              <View className="mb-4">
                <Text
                  style={{
                    fontSize: 14,
                    fontWeight: "600",
                    color: theme.text,
                    marginBottom: 4,
                  }}
                >
                  Category
                </Text>
                <TouchableOpacity
                  style={{
                    backgroundColor: theme.bgInput,
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: theme.border,
                    paddingHorizontal: 16,
                    height: 48,
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                  }}
                  onPress={() => setShowCategoryPicker(!showCategoryPicker)}
                >
                  <View className="flex-row items-center" style={{ gap: 10 }}>
                    <CategoryIcon
                      label={selectedCategory.label}
                      size={20}
                      color={FOLDER_ICON_COLOR}
                    />
                    <Text style={{ fontSize: 16, color: theme.text }}>
                      {selectedCategory.label}
                    </Text>
                  </View>
                  <Ionicons
                    name={showCategoryPicker ? "chevron-up" : "chevron-down"}
                    size={16}
                    color={theme.textMuted}
                  />
                </TouchableOpacity>
                {showCategoryPicker && (
                  <View
                    style={{
                      backgroundColor: theme.bgCard,
                      borderRadius: 12,
                      borderWidth: 1,
                      borderColor: theme.border,
                      marginTop: 8,
                      overflow: "hidden",
                    }}
                  >
                    {GROCERY_CATEGORIES.map((cat) => {
                      const isSelected = cat.label === selectedCategory.label;
                      return (
                        <TouchableOpacity
                          key={cat.label}
                          style={{
                            paddingHorizontal: 16,
                            paddingVertical: 12,
                            borderBottomWidth: 1,
                            borderBottomColor: theme.borderSubtle,
                            flexDirection: "row",
                            alignItems: "center",
                            gap: 10,
                            backgroundColor: isSelected
                              ? theme.primaryLight
                              : theme.bgCard,
                          }}
                          onPress={() => {
                            setSelectedCategory(cat);
                            setShowCategoryPicker(false);
                          }}
                        >
                          <CategoryIcon
                            label={cat.label}
                            size={18}
                            color={FOLDER_ICON_COLOR}
                          />
                          <Text
                            style={{
                              fontSize: 14,
                              color: isSelected
                                ? "#194132"
                                : theme.textSecondary,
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

              <View style={{ height: 100 }} />
            </ScrollView>

            <View
              style={{
                paddingHorizontal: 20,
                paddingBottom: 24,
                paddingTop: 12,
                borderTopWidth: 1,
                borderTopColor: theme.borderSubtle,
              }}
            >
              <TouchableOpacity
                className="bg-amber-500 rounded-xl py-4 items-center"
                onPress={handleConfirmCreateFolder}
              >
                <Text className="text-white text-base font-semibold">
                  Create Folder
                </Text>
              </TouchableOpacity>
            </View>
          </KeyboardAvoidingView>
        </View>
        </SheetPage>
      </SheetModal>

      {/* Item Detail Modal */}
      <Modal visible={showDetail} transparent animationType="fade" onDismiss={runAfterDetailClose}>
        <TouchableOpacity
          className="flex-1 bg-black/65 justify-center items-center"
          activeOpacity={1}
          onPress={() => setShowDetail(false)}
        >
          <View
            style={{
              backgroundColor: theme.bgCard,
              borderRadius: 16,
              width: 320,
              padding: 20,
            }}
            onStartShouldSetResponder={() => true}
          >
            {selectedItem && (
              <>
                <TouchableOpacity
                  className="absolute top-3 right-3 z-10"
                  onPress={() => setShowDetail(false)}
                >
                  <Ionicons
                    name="close"
                    size={24}
                    color={theme.textSecondary}
                  />
                </TouchableOpacity>
                <View
                  style={{
                    width: "100%",
                    height: 128,
                    backgroundColor: theme.bgSubtle,
                    borderRadius: 12,
                    marginBottom: 16,
                    justifyContent: "center",
                    alignItems: "center",
                    overflow: "hidden",
                  }}
                >
                  <CategoryIcon
                    label={selectedItem.category ?? ""}
                    size={80}
                    context="pantry"
                    color="#194132"
                  />
                </View>
                <Text
                  style={{
                    fontSize: 20,
                    fontWeight: "700",
                    color: theme.text,
                    marginBottom: 4,
                  }}
                >
                  {selectedItem.ingredient_name}
                </Text>
                {parseNotes(selectedItem).servings && (
                  <View className="flex-row items-center mb-1">
                    <Ionicons
                      name="flame-outline"
                      size={14}
                      color={theme.textMuted}
                    />
                    <Text
                      style={{
                        fontSize: 14,
                        color: theme.textSecondary,
                        marginLeft: 4,
                      }}
                    >
                      {parseNotes(selectedItem).servings} serving
                      {parseNotes(selectedItem).servings === "1" ? "" : "s"}
                    </Text>
                  </View>
                )}
                {selectedItem.quantity && (
                  <View className="flex-row items-center mb-1">
                    <Ionicons
                      name="scale-outline"
                      size={14}
                      color={theme.textMuted}
                    />
                    <Text
                      style={{
                        fontSize: 14,
                        color: theme.textSecondary,
                        marginLeft: 4,
                      }}
                    >
                      {fmtAmount(parseFloat(String(selectedItem.quantity)))}{" "}
                      {selectedItem.unit || ""}
                    </Text>
                  </View>
                )}
                {selectedItem.expiry_date && (
                  <View className="flex-row items-center mb-1">
                    <Ionicons name="warning" size={14} color="#f59e0b" />
                    <Text
                      style={{
                        fontSize: 14,
                        color: theme.textSecondary,
                        marginLeft: 4,
                      }}
                    >
                      Best before: {formatDate(selectedItem.expiry_date)}
                    </Text>
                  </View>
                )}
                <View className="flex-row items-center mb-4">
                  <Ionicons
                    name="calendar-outline"
                    size={14}
                    color={theme.textMuted}
                  />
                  <Text
                    style={{
                      fontSize: 14,
                      color: theme.textSecondary,
                      marginLeft: 4,
                    }}
                  >
                    Added {formatDate(selectedItem.created_at) || "N/A"}
                  </Text>
                </View>
                <View style={{ flexDirection: "row", gap: 10 }}>
                  <TouchableOpacity
                    className="flex-1 rounded-xl py-3 items-center flex-row justify-center"
                    style={{ backgroundColor: "#194132", gap: 6 }}
                    onPress={() => openEditItem(selectedItem)}
                  >
                    <Ionicons name="create-outline" size={18} color="#fff" />
                    <Text className="text-white text-base font-semibold">
                      Edit
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    className="flex-1 bg-amber-500 rounded-xl py-3 items-center flex-row justify-center"
                    style={{ gap: 6 }}
                    onPress={() => {
                      const id = selectedItem.pantry_id;
                      closeDetailThen(() => handleRemoveItem(id, true));
                    }}
                  >
                    <Ionicons name="trash-outline" size={18} color="#fff" />
                    <Text className="text-white text-base font-semibold">
                      Remove
                    </Text>
                  </TouchableOpacity>
                </View>
              </>
            )}
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Filter Panel Modal — shared filter look (components/filters) */}
      <SheetModal visible={showFilterPanel} transparent animationType="slide">
        <TouchableOpacity
          style={{
            flex: 1,
            backgroundColor: "rgba(0,0,0,0.55)",
            justifyContent: "flex-end",
          }}
          activeOpacity={1}
          onPress={() => setShowFilterPanel(false)}
        >
          <SheetSlide as={TouchableOpacity}
            activeOpacity={1}
            style={{
              backgroundColor: theme.bgCard,
              borderTopLeftRadius: 28,
              borderTopRightRadius: 28,
              maxHeight: "88%",
            }}
          >
            <View style={{ alignItems: "center", paddingTop: 10, paddingBottom: 10 }}>
              <View style={{ width: 40, height: 4, borderRadius: 2, backgroundColor: theme.bgMuted }} />
            </View>

            <FilterSheetHeader
              title={activeTab === "meals" ? "Filter meals" : activeTab === "shoplist" ? "Filter folders" : "Filter pantry"}
              activeCount={activeFilterCount}
            />

            <ScrollView showsVerticalScrollIndicator={false} bounces={false}>
              {/* Meals: shortcuts to the preferences that shape suggestions */}
              {activeTab === "meals" && (
                <FilterSection title="Your food preferences" hint="Always applied">
                  <FilterLinkRow
                    first
                    icon="alert-circle-outline"
                    title="Allergens"
                    summary={summarizePrefs(user?.allergens, "None set")}
                    onPress={() => openPreferenceShortcut("MealPrefAllergens")}
                  />
                  <FilterLinkRow
                    icon="thumbs-down-outline"
                    title="Disliked foods"
                    summary={summarizePrefs(user?.disliked_foods, "None set")}
                    onPress={() => openPreferenceShortcut("MealPrefDislikedFoods")}
                  />
                  <FilterLinkRow
                    icon="leaf-outline"
                    title="Dietary choices"
                    summary={summarizePrefs(user?.dietary_restrictions, "No diet selected")}
                    onPress={() => openPreferenceShortcut("MealPrefDietaryChoices")}
                  />
                </FilterSection>
              )}

              <FilterSection title="Sort by">
                <SortSwitch
                  value={sortBy}
                  onChange={setSortBy}
                  options={[
                    { key: "date_desc" as const, label: "Recent", icon: "time-outline" as const },
                    { key: "name_asc" as const, label: "A–Z", icon: "text-outline" as const },
                    // Expiry only applies to pantry ingredients, not dishes or folders.
                    ...(activeTab === "pantry"
                      ? [{ key: "expiry_asc" as const, label: "Expiry", icon: "hourglass-outline" as const }]
                      : []),
                  ]}
                />
              </FilterSection>

              {activeTab === "pantry" && (
                <>
                  <FilterSection title="Category" hint="Pick one">
                    <ChipGroup
                      options={["All", ...PANTRY_CATEGORIES.map((c) => c.label)]}
                      value={filterCategory}
                      onChange={setFilterCategory}
                    />
                  </FilterSection>
                  <FilterSection title="Freshness" last>
                    <FilterToggleRow
                      icon="hourglass-outline"
                      title="Expiring soon"
                      subtitle="Only items that expire within 7 days"
                      value={filterExpiringSoon}
                      onChange={setFilterExpiringSoon}
                    />
                  </FilterSection>
                </>
              )}

              {activeTab === "meals" && (
                <>
                  <FilterSection title="Meal type" hint="Pick one">
                    <ChipGroup options={MEAL_TYPE_FILTERS} value={filterMealType as (typeof MEAL_TYPE_FILTERS)[number]} onChange={setFilterMealType} />
                  </FilterSection>
                  <FilterSection title="Cuisine" hint="Pick one" last>
                    <ChipGroup options={CUISINE_FILTERS} value={filterCuisine as (typeof CUISINE_FILTERS)[number]} onChange={setFilterCuisine} />
                  </FilterSection>
                </>
              )}

              {/* Grocery tab: filter folders by how they were created */}
              {activeTab === "shoplist" && (
                <FilterSection title="Folder type" hint="Pick one" last>
                  <ChipGroup options={FOLDER_TYPE_FILTERS} value={filterFolderType as (typeof FOLDER_TYPE_FILTERS)[number]} onChange={setFilterFolderType} />
                </FilterSection>
              )}
            </ScrollView>

            <FilterSheetFooter
              canClear={activeFilterCount > 0}
              onClear={clearFilters}
              onApply={() => setShowFilterPanel(false)}
              resultText={filterResultLabel}
              bottomInset={Math.max(insets.bottom, 8)}
            />
          </SheetSlide>
        </TouchableOpacity>
      </SheetModal>

      {/* Add Item Modal */}
      <SheetModal
        visible={showAddModal}
        animationType="slide"
        onRequestClose={closeItemForm}
        statusBarTranslucent
      >
        <SheetPage onBackdropPress={closeItemForm}>
        <View
          style={{
            flex: 1,
            backgroundColor: theme.bg,
            paddingTop: 20,
          }}
        >
          <KeyboardAvoidingView
            behavior={Platform.OS === "ios" ? "padding" : "height"}
            className="flex-1"
          >
            {/* Modal Header */}
            <View
              style={{
                paddingHorizontal: 24,
                paddingBottom: 20,
                borderBottomWidth: 1,
                borderBottomColor: theme.borderSubtle,
              }}
            >
              <TouchableOpacity
                onPress={closeItemForm}
                hitSlop={{ top: 15, bottom: 15, left: 15, right: 15 }}
                style={{ alignSelf: "flex-start", marginBottom: 16 }}
              >
                <View
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: 18,
                    backgroundColor: theme.bgSubtle,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Ionicons
                    name="close"
                    size={20}
                    color={theme.textSecondary}
                  />
                </View>
              </TouchableOpacity>
              <Text
                style={{ fontSize: 26, fontWeight: "700", color: theme.text }}
              >
                {editingItem
                  ? "Edit Pantry Item"
                  : activeTab === "shoplist"
                    ? "Add to Grocery"
                    : "Add to Pantry"}
              </Text>
              <Text
                style={{ fontSize: 15, color: theme.textMuted, marginTop: 4 }}
              >
                {editingItem
                  ? "Fix the name, or update the quantity, unit, best before date, or category."
                  : activeTab === "shoplist"
                    ? "Add an item to your grocery list."
                    : 'Add one ingredient at a time. Use "Add another item" for more.'}
              </Text>
            </View>

            <ScrollView
              className="flex-1 px-6 pt-6"
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              {/* Add by voice — same header + row look as the fields below */}
              {!editingItem && activeTab !== "shoplist" && (
                <View className="mb-6">
                  <View className="flex-row items-center mb-2">
                    <Ionicons
                      name="mic-outline"
                      size={18}
                      color="#194132"
                      style={{ marginRight: 7 }}
                    />
                    <Text style={{ fontSize: 16, fontWeight: "600", color: theme.text }}>
                      Add by Voice
                    </Text>
                  </View>
                  <TouchableOpacity
                    onPress={handleVoiceAdd}
                    disabled={voice.status === "transcribing" || voiceParsing}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityLabel={voice.status === "recording" ? "Stop and add what you said" : "Add items by voice"}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      backgroundColor: theme.bgInput,
                      borderRadius: 14,
                      paddingHorizontal: 16,
                      minHeight: 56,
                      paddingVertical: 10,
                    }}
                  >
                    <View style={{ flex: 1, marginRight: 12 }}>
                      <Text
                        style={{
                          fontSize: 16,
                          color: voice.status === "recording" ? "#dc2626" : theme.text,
                        }}
                      >
                        {voice.status === "recording"
                          ? "Listening… tap to finish"
                          : voice.status === "transcribing" || voiceParsing
                            ? "Adding what you said…"
                            : "Tap to say your items"}
                      </Text>
                      {voice.status === "idle" && (
                        <Text style={{ fontSize: 13, color: theme.textFaint, marginTop: 2 }}>
                          e.g. “Dalawang kilo ng manok at tatlong itlog”
                        </Text>
                      )}
                    </View>
                    {voice.status === "transcribing" || voiceParsing ? (
                      <ActivityIndicator size="small" color="#194132" />
                    ) : (
                      <Ionicons
                        name={voice.status === "recording" ? "stop-circle-outline" : "mic-outline"}
                        size={24}
                        color={voice.status === "recording" ? "#dc2626" : "#194132"}
                      />
                    )}
                  </TouchableOpacity>
                  {!!(voiceNote || voice.error) && (
                    <Text style={{ fontSize: 13, color: theme.textMuted, marginTop: 8, lineHeight: 18 }}>
                      {voiceNote || voice.error}
                    </Text>
                  )}
                </View>
              )}

              {/* Items already filled in with "Add another item" */}
              {queuedItems.length > 0 && (
                <View className="mb-6">
                  <Text
                    style={{
                      fontSize: 14,
                      fontWeight: "600",
                      color: theme.textMuted,
                      marginBottom: 8,
                    }}
                  >
                    Ready to add ({queuedItems.length})
                  </Text>
                  <View style={{ gap: 8 }}>
                    {queuedItems.map((item) => (
                      <View
                        key={item.key}
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          backgroundColor: "#CEE7E6",
                          borderRadius: 12,
                          paddingVertical: 10,
                          paddingLeft: 14,
                          paddingRight: 8,
                        }}
                      >
                        {/* Same category icon as the pantry cards */}
                        <View
                          style={{
                            width: 36,
                            height: 36,
                            alignItems: "center",
                            justifyContent: "center",
                            marginRight: 10,
                          }}
                        >
                          <CategoryIcon
                            label={item.category ?? ""}
                            size={22}
                            context="pantry"
                          />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text
                            style={{
                              fontSize: 15,
                              fontWeight: "600",
                              color: theme.text,
                            }}
                            numberOfLines={1}
                          >
                            {item.name}
                          </Text>
                          <Text
                            style={{ fontSize: 12, color: theme.textMuted }}
                            numberOfLines={1}
                          >
                            {[
                              item.quantity
                                ? `${fmtAmount(item.quantity)}${item.unit ? ` ${item.unit}` : ""}`
                                : null,
                              item.category,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </Text>
                        </View>
                        <TouchableOpacity
                          onPress={() => removeQueuedItem(item.key)}
                          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                          accessibilityLabel={`Remove ${item.name}`}
                        >
                          <Ionicons
                            name="close-circle"
                            size={22}
                            color={theme.textMuted}
                          />
                        </TouchableOpacity>
                      </View>
                    ))}
                  </View>
                </View>
              )}

              {/* Item Name */}
              <View className="mb-6">
                <View className="flex-row items-center mb-2">
                  <Ionicons
                    name="restaurant-outline"
                    size={18}
                    color="#194132"
                    style={{ marginRight: 7 }}
                  />
                  <Text
                    style={{
                      fontSize: 16,
                      fontWeight: "600",
                      color: theme.text,
                    }}
                  >
                    Ingredient Name
                  </Text>
                </View>
                <TextInput
                  style={{
                    backgroundColor: theme.bgInput,
                    borderRadius: 14,
                    borderWidth: 1.5,
                    borderColor: nameError ? "#ef4444" : theme.border,
                    paddingHorizontal: 16,
                    height: 56,
                    fontSize: 16,
                    color: theme.text,
                  }}
                  placeholder="e.g. Chicken, Carrots, Rice"
                  placeholderTextColor={theme.textFaint}
                  value={newItemName}
                  onChangeText={handleItemNameChange}
                  // Editable when editing too, so a misspelled name can be fixed.
                  autoFocus={!editingItem}
                  maxLength={60}
                />
                {nameError && (
                  <View className="flex-row items-center mt-2">
                    <Ionicons
                      name="alert-circle"
                      size={14}
                      color="#ef4444"
                      style={{ marginRight: 5 }}
                    />
                    <Text style={{ fontSize: 13, color: "#ef4444", flex: 1 }}>
                      {nameError}
                    </Text>
                  </View>
                )}
                {dietNote && (
                  <View className="flex-row items-center mt-2">
                    <Ionicons
                      name="warning-outline"
                      size={14}
                      color="#d97706"
                      style={{ marginRight: 5 }}
                    />
                    <Text style={{ fontSize: 13, color: "#d97706", flex: 1 }}>
                      {dietNote}
                    </Text>
                  </View>
                )}
              </View>

              {activeTab !== "shoplist" && (
                <>
                  {/* Quantity + Unit */}
                  <View className="mb-6">
                    <View className="flex-row items-center mb-2">
                      <Ionicons
                        name="scale-outline"
                        size={18}
                        color="#194132"
                        style={{ marginRight: 7 }}
                      />
                      <Text
                        style={{
                          fontSize: 16,
                          fontWeight: "600",
                          color: theme.text,
                        }}
                      >
                        Quantity
                      </Text>
                    </View>
                    <View className="flex-row gap-3">
                      <AmountInput
                        style={{
                          flex: 1,
                          backgroundColor: theme.bgInput,
                          borderRadius: 14,
                          borderWidth: 1.5,
                          borderColor: newItemQuantityError
                            ? "#ef4444"
                            : theme.border,
                          paddingHorizontal: 16,
                          height: 56,
                          fontSize: 16,
                          color: theme.text,
                        }}
                        placeholder="e.g. 500"
                        placeholderTextColor={theme.textFaint}
                        value={newItemQuantity}
                        onChangeText={setNewItemQuantity}
                        keyboardType={
                          isWholeNumberUnit(newItemUnit)
                            ? "number-pad"
                            : "decimal-pad"
                        }
                      />
                      <TouchableOpacity
                        style={{
                          width: 110,
                          backgroundColor: theme.bgInput,
                          borderRadius: 14,
                          borderWidth: 1.5,
                          borderColor: theme.border,
                          paddingHorizontal: 14,
                          height: 56,
                          flexDirection: "row",
                          alignItems: "center",
                          justifyContent: "space-between",
                        }}
                        onPress={() => setShowUnitPicker(!showUnitPicker)}
                      >
                        <Text style={{ fontSize: 16, color: theme.text }}>
                          {newItemUnit}
                        </Text>
                        <Ionicons
                          name={showUnitPicker ? "chevron-up" : "chevron-down"}
                          size={18}
                          color={theme.textMuted}
                        />
                      </TouchableOpacity>
                    </View>

                    {showUnitPicker && (
                      <View
                        style={{
                          backgroundColor: theme.bgCard,
                          borderRadius: 14,
                          borderWidth: 1.5,
                          borderColor: theme.border,
                          marginTop: 8,
                          overflow: "hidden",
                        }}
                      >
                        {UNIT_OPTIONS.map((unit) => (
                          <TouchableOpacity
                            key={unit}
                            style={{
                              paddingHorizontal: 16,
                              paddingVertical: 14,
                              borderBottomWidth: 1,
                              borderBottomColor: theme.borderSubtle,
                              backgroundColor:
                                newItemUnit === unit
                                  ? theme.primaryLight
                                  : theme.bgCard,
                            }}
                            onPress={() => {
                              setNewItemUnit(unit);
                              setShowUnitPicker(false);
                            }}
                          >
                            <Text
                              style={{
                                fontSize: 16,
                                color:
                                  newItemUnit === unit
                                    ? "#194132"
                                    : theme.textSecondary,
                                fontWeight:
                                  newItemUnit === unit ? "600" : "400",
                              }}
                            >
                              {unit}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    )}

                    {newItemQuantityError && (
                      <View className="flex-row items-center mt-2">
                        <Ionicons
                          name="alert-circle"
                          size={14}
                          color="#ef4444"
                          style={{ marginRight: 5 }}
                        />
                        <Text
                          style={{ fontSize: 13, color: "#ef4444", flex: 1 }}
                        >
                          {newItemQuantityError}
                        </Text>
                      </View>
                    )}
                  </View>

                  {/* Best Before */}
                  <View className="mb-6">
                    <View className="flex-row items-center mb-2">
                      <Ionicons
                        name="calendar-outline"
                        size={18}
                        color="#194132"
                        style={{ marginRight: 7 }}
                      />
                      <Text
                        style={{
                          fontSize: 16,
                          fontWeight: "600",
                          color: theme.text,
                        }}
                      >
                        Best Before
                      </Text>
                    </View>
                    <TouchableOpacity
                      style={{
                        backgroundColor: theme.bgInput,
                        borderRadius: 14,
                        borderWidth: 1.5,
                        borderColor: theme.border,
                        paddingHorizontal: 16,
                        height: 56,
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "space-between",
                      }}
                      onPress={() => setShowBestBeforePicker(true)}
                    >
                      <Text
                        style={{
                          fontSize: 16,
                          color: newItemBestBefore
                            ? theme.text
                            : theme.textFaint,
                        }}
                      >
                        {newItemBestBefore || "Select date"}
                      </Text>
                      <Ionicons
                        name="calendar-outline"
                        size={22}
                        color={theme.textMuted}
                      />
                    </TouchableOpacity>
                  </View>

                  {/* Best Before Date Picker Modal (iOS) / inline (Android) */}
                  {showBestBeforePicker && Platform.OS === "android" && (
                    <DateTimePicker
                      value={bestBeforeDate}
                      mode="date"
                      minimumDate={new Date()}
                      onChange={(_e, date) => {
                        setShowBestBeforePicker(false);
                        if (date) {
                          setBestBeforeDate(date);
                          setNewItemBestBefore(
                            date.toLocaleDateString("en-US", {
                              month: "short",
                              day: "numeric",
                            }),
                          );
                        }
                      }}
                    />
                  )}

                  {/* Category Dropdown */}
                  <View className="mb-6">
                    <View className="flex-row items-center mb-2">
                      <Ionicons
                        name="grid-outline"
                        size={18}
                        color="#194132"
                        style={{ marginRight: 7 }}
                      />
                      <Text
                        style={{
                          fontSize: 16,
                          fontWeight: "600",
                          color: theme.text,
                        }}
                      >
                        Category
                      </Text>
                    </View>
                    <TouchableOpacity
                      style={{
                        backgroundColor: theme.bgInput,
                        borderRadius: 14,
                        borderWidth: 1.5,
                        borderColor: theme.border,
                        paddingHorizontal: 16,
                        height: 56,
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "space-between",
                      }}
                      onPress={() =>
                        setShowPantryCategoryPicker(!showPantryCategoryPicker)
                      }
                    >
                      <Text style={{ fontSize: 16, color: theme.text }}>
                        {newItemPantryCategory}
                      </Text>
                      <Ionicons
                        name={
                          showPantryCategoryPicker
                            ? "chevron-up"
                            : "chevron-down"
                        }
                        size={18}
                        color={theme.textMuted}
                      />
                    </TouchableOpacity>

                    {showPantryCategoryPicker && (
                      <View
                        style={{
                          backgroundColor: theme.bgCard,
                          borderRadius: 14,
                          borderWidth: 1.5,
                          borderColor: theme.border,
                          marginTop: 8,
                          overflow: "hidden",
                        }}
                      >
                        {PANTRY_CATEGORIES.map((cat) => (
                          <TouchableOpacity
                            key={cat.label}
                            style={{
                              paddingHorizontal: 16,
                              paddingVertical: 14,
                              borderBottomWidth: 1,
                              borderBottomColor: theme.borderSubtle,
                              backgroundColor:
                                newItemPantryCategory === cat.label
                                  ? theme.primaryLight
                                  : theme.bgCard,
                            }}
                            onPress={() => {
                              setNewItemPantryCategory(cat.label);
                              setCategoryTouched(true);
                              setShowPantryCategoryPicker(false);
                            }}
                          >
                            <Text
                              style={{
                                fontSize: 16,
                                color:
                                  newItemPantryCategory === cat.label
                                    ? "#194132"
                                    : theme.textSecondary,
                                fontWeight:
                                  newItemPantryCategory === cat.label
                                    ? "600"
                                    : "400",
                              }}
                            >
                              {cat.label}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    )}

                    {suggestedCategory &&
                      suggestedCategory !== newItemPantryCategory && (
                        <TouchableOpacity
                          className="flex-row items-center mt-2"
                          onPress={() =>
                            setNewItemPantryCategory(suggestedCategory)
                          }
                        >
                          <Ionicons
                            name="bulb-outline"
                            size={14}
                            color="#d97706"
                            style={{ marginRight: 5 }}
                          />
                          <Text
                            style={{ fontSize: 13, color: "#92400e", flex: 1 }}
                          >
                            {newItemName.trim()} is usually under{" "}
                            {suggestedCategory}.{" "}
                            <Text
                              style={{
                                fontWeight: "700",
                                textDecorationLine: "underline",
                              }}
                            >
                              Use {suggestedCategory}
                            </Text>
                          </Text>
                        </TouchableOpacity>
                      )}
                  </View>
                </>
              )}

              {/* Add another item — keeps this one and clears the form */}
              {!editingItem && (
                <TouchableOpacity
                  onPress={handleAddAnother}
                  disabled={!canAddAnother}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 8,
                    borderWidth: 1.5,
                    borderColor: "#194132",
                    borderStyle: "solid",
                    borderRadius: 14,
                    paddingVertical: 14,
                    opacity: canAddAnother ? 1 : 0.4,
                  }}
                >
                  <Ionicons
                    name="add-circle-outline"
                    size={20}
                    color="#194132"
                  />
                  <Text
                    style={{
                      fontSize: 15,
                      fontWeight: "600",
                      color: "#194132",
                    }}
                  >
                    Add another item
                  </Text>
                </TouchableOpacity>
              )}

              <View style={{ height: 120 }} />
            </ScrollView>

            {/* Fixed Bottom Button */}
            <View
              style={{
                paddingHorizontal: 24,
                paddingBottom: Platform.OS === "ios" ? 36 : 24,
                paddingTop: 16,
                borderTopWidth: 1,
                borderTopColor: theme.borderSubtle,
              }}
            >
              <TouchableOpacity
                style={{
                  backgroundColor: "#194132",
                  borderRadius: 16,
                  paddingVertical: 18,
                  alignItems: "center",
                  flexDirection: "row",
                  justifyContent: "center",
                  gap: 8,
                  opacity: canSubmitItem ? 1 : 0.5,
                }}
                onPress={handleAddItem}
                disabled={isLoading || !canSubmitItem}
              >
                {isLoading ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Text
                    style={{ color: "#fff", fontSize: 17, fontWeight: "700" }}
                  >
                    {editingItem
                      ? "Save Changes"
                      : totalItemsToAdd > 1
                        ? `Add ${totalItemsToAdd} Items`
                        : "Add Item"}
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </KeyboardAvoidingView>

          {Platform.OS === "ios" && (
            <SheetModal
              visible={showBestBeforePicker}
              transparent
              animationType="slide"
            >
              <View
                style={{
                  flex: 1,
                  justifyContent: "flex-end",
                  backgroundColor: "rgba(0,0,0,0.65)",
                }}
              >
                <TouchableOpacity
                  style={{ flex: 1 }}
                  activeOpacity={1}
                  onPress={() => setShowBestBeforePicker(false)}
                />
                <SheetSlide
                  style={{
                    backgroundColor: theme.bgCard,
                    borderTopLeftRadius: 16,
                    borderTopRightRadius: 16,
                    paddingBottom: 30,
                  }}
                >
                  <View
                    style={{
                      flexDirection: "row",
                      justifyContent: "space-between",
                      alignItems: "center",
                      paddingHorizontal: 20,
                      paddingVertical: 12,
                      borderBottomWidth: 1,
                      borderBottomColor: theme.border,
                    }}
                  >
                    <TouchableOpacity
                      onPress={() => setShowBestBeforePicker(false)}
                    >
                      <Text style={{ fontSize: 16, color: theme.textMuted }}>
                        Cancel
                      </Text>
                    </TouchableOpacity>
                    <Text
                      style={{
                        fontSize: 16,
                        fontWeight: "600",
                        color: theme.text,
                      }}
                    >
                      Best Before
                    </Text>
                    <TouchableOpacity
                      onPress={() => {
                        setNewItemBestBefore(
                          bestBeforeDate.toLocaleDateString("en-US", {
                            month: "short",
                            day: "numeric",
                          }),
                        );
                        setShowBestBeforePicker(false);
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 16,
                          fontWeight: "600",
                          color: "#194132",
                        }}
                      >
                        Done
                      </Text>
                    </TouchableOpacity>
                  </View>
                  <DateTimePicker
                    value={bestBeforeDate}
                    mode="date"
                    display="spinner"
                    minimumDate={new Date()}
                    textColor={theme.isDark ? "#ffffff" : "#000000"}
                    themeVariant={theme.isDark ? "dark" : "light"}
                    onChange={(_e, date) => {
                      if (date) setBestBeforeDate(date);
                    }}
                    style={{ alignSelf: "center" }}
                  />
                </SheetSlide>
              </View>
            </SheetModal>
          )}
        </View>
        </SheetPage>
      </SheetModal>
    </SafeAreaView>
  );
};

export default PantryTabScreen;

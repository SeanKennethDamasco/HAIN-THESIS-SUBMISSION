import React, {
  useEffect,
  useState,
  useMemo,
  useRef,
  useCallback,
} from "react";
import {
  View,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  Modal,
  Switch,
  Platform,
  TextInput,
  FlatList,
  ActivityIndicator,
  LayoutAnimation,
  Animated,
  Dimensions,
  InteractionManager,
  Easing,
} from "react-native";
import KeyboardAvoidingView from "../../components/KeyboardAvoidingView";
import Image from "../../components/CachedImage";
import Text from "../../components/Text";
import { SafeAreaView } from "react-native-safe-area-context";
import { useIsFocused, useNavigation } from "@react-navigation/native";
import ReAnimated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  interpolate,
  runOnJS,
} from "react-native-reanimated";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { Ionicons, MaterialIcons } from "@expo/vector-icons";
import {
  format,
  isSameDay,
  addDays,
  eachDayOfInterval,
  parseISO,
} from "date-fns";
import { sanitizeGeneralTextInput } from "../../utils/validation";
import { useMealPlanStore } from "../../store/mealPlanStore";
import { useMealPlanDraftStore } from "../../store/mealPlanDraftStore";
import { useMealPlanRouteBridgeStore } from "../../store/mealPlanRouteBridgeStore";
import { MealPlan, MealPlanDay } from "../../api/mealPlanApi";
import { useFabStore } from "../../store/fabStore";
import { useUIStore } from "../../store/uiStore";
import { useCookedMealsStore } from "../../store/cookedMealsStore";
import { Recipe } from "../../api/recipesApi";
import ApiClient from "../../api/client";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useTheme } from "../../hooks/useTheme";
import WeekCalendar from "@/components/WeekCalendar";
import DateTimePicker from "@react-native-community/datetimepicker";
import MealPlanDishDetailScreen from "./MealPlanDishDetailScreen";
import MealPlanSelectedDishesScreen from "./MealPlanSelectedDishesScreen";
import MealPlanPlansDrawerScreen from "./MealPlanPlansDrawerScreen";
import MealPlanPlannerScreen from "./MealPlanPlannerScreen";
import FoodLogScreen from "./FoodLogScreen";
import MealPlanPlansScreen from "./MealPlanPlansScreen";
import BrowseRecipeScreen from "./BrowseRecipeScreen";
import { LinearGradient } from "expo-linear-gradient";
import MealPlanAssignMealsScreen from "./MealPlanAssignMealsScreen";
import MealPlanBrowseMealsScreen from "./MealPlanBrowseMealsScreen";
import { hainAlert } from "../../components/hainAlert";

import SheetModal, { SheetPage } from "../../components/SheetModal";
import { showDishAdded } from "../../components/DishAddedPopup";
type ViewMode = "today" | "weekly";
type PlannerStep = "config" | "assign";

const { width: SCREEN_WIDTH } = Dimensions.get("window");

const DEFAULT_MEAL_TYPES = ["Breakfast", "Lunch", "Dinner"];

const shuffleArray = <T,>(arr: T[]): T[] => {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

interface MealSlot {
  label: string;
  isDefault: boolean;
  recipe: string | null;
  recipeId: string | null;
  recipeImage: string | null;
  recipeTime: number | null;
}

const getMealIcon = (label: string): keyof typeof Ionicons.glyphMap => {
  const lower = label.toLowerCase();
  if (lower.includes("breakfast") || lower.includes("morning")) return "sunny";
  if (lower.includes("lunch") || lower.includes("noon")) return "fast-food";
  if (lower.includes("dinner") || lower.includes("evening"))
    return "restaurant";
  if (lower.includes("snack")) return "cafe";
  if (lower.includes("dessert") || lower.includes("sweet")) return "ice-cream";
  if (lower.includes("drink") || lower.includes("smoothie")) return "wine";
  return "nutrition";
};

const MEAL_SELECTION_CARD_THEMES = [
  { background: "#E1F5EE", accent: "#1D9E75", title: "#0F6E56" },
  { background: "#FAEEDA", accent: "#854F0B", title: "#633806" },
  { background: "#EEEDFE", accent: "#534AB7", title: "#4338CA" },
];

const getRecipeTotalTime = (recipe: Recipe) => {
  if (typeof recipe.cooking_time === "number") return recipe.cooking_time;
  if (typeof recipe.cooking_time === "string") {
    const match = recipe.cooking_time.match(/(\d+)/);
    if (match) return Number(match[1]);
  }
  return (recipe.prepTime || 0) + (recipe.cookTime || 0) || 30;
};

const getMealSelectionTags = (recipe: Recipe) =>
  [
    ...(recipe.meal_type ?? recipe.mealType ?? []),
    ...(recipe.course_type ?? []),
    ...(recipe.food_category ?? []),
    ...(recipe.cuisine ? [recipe.cuisine] : []),
  ].filter(Boolean);

const getRecipePreview = (recipe: Recipe) => {
  const text = recipe.description?.trim() || "No description available yet.";
  if (text.length <= 170) return text;
  return `${text.slice(0, 167).trimEnd()}...`;
};

const getRecipeServings = (recipe: Recipe) => {
  if (typeof recipe.servings === "number" && recipe.servings > 0) {
    return `${recipe.servings} servings`;
  }
  return "2 servings";
};

const getRecipeIdentifier = (recipe: Partial<Recipe> | null | undefined) =>
  recipe?.id || recipe?.recipe_id || null;

const toDateKey = (date = new Date()) => format(date, "yyyy-MM-dd");

const isPlanEnded = (plan: MealPlan) => plan.endDate < toDateKey();

const MealPlanScreen = () => {
  const [selectedDate, setSelectedDate] = useState(new Date());
  const [viewMode, setViewMode] = useState<ViewMode>("today");
  const navigation = useNavigation<any>();
  const theme = useTheme();
  const {
    currentMealPlan,
    fetchCurrentMealPlan,
    saveMealPlan,
    updateMealPlan,
    fetchMealPlans,
    mealPlans,
    setCurrentMealPlan,
    deleteMealPlan,
    reuseMealPlan,
    editMealPlanDraft,
    consumeEditMealPlanDraft,
  } = useMealPlanStore();
  const [refreshing, setRefreshing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isReusing, setIsReusing] = useState(false);
  const [deletingPlanId, setDeletingPlanId] = useState<string | null>(null);
  const [cookedMeals, setCookedMeals] = useState<Set<string>>(new Set());
  const [finishedDayKeys, setFinishedDayKeys] = useState<Set<string>>(new Set());
  const [showFinishDayModal, setShowFinishDayModal] = useState(false);
  const progressAnim = useRef(new Animated.Value(0)).current;
  const editingPlanId = useMealPlanDraftStore((s) => s.editingPlanId);
  const setEditingPlanId = useMealPlanDraftStore((s) => s.setEditingPlanId);
  const editingOriginalStartDate = useMealPlanDraftStore((s) => s.editingOriginalStartDate);
  const setEditingOriginalStartDate = useMealPlanDraftStore((s) => s.setEditingOriginalStartDate);

  // Meal plan list modal state
  const [showDrawer, setShowDrawer] = useState(false);
  const [selectedDrawerPlanId, setSelectedDrawerPlanId] = useState<string | null>(
    null,
  );
  const [reusePlanId, setReusePlanId] = useState<string | null>(null);
  const [reuseStartDate, setReuseStartDate] = useState(new Date());
  const [showReuseDatePicker, setShowReuseDatePicker] = useState(false);
  const [showAndroidReuseConfirm, setShowAndroidReuseConfirm] = useState(false);
  const drawerAnim = useRef(new Animated.Value(SCREEN_WIDTH)).current;

  // ── Top tabs (same layout as the Pantry tab): Schedule · Food Log · Plans
  type MainTab = "schedule" | "foodlog" | "plans";
  const MAIN_TABS: { key: MainTab; label: string; title: string }[] = [
    { key: "schedule", label: "Schedule", title: "Meal Plan" },
    { key: "foodlog", label: "Food Log", title: "Food Log" },
    { key: "plans", label: "Plans", title: "My Plans" },
  ];
  const [mainTab, setMainTab] = useState<MainTab>("schedule");
  const [newLabelRequest, setNewLabelRequest] = useState(0);
  // Tell the tab bar which tab is showing (its center button follows it).
  useEffect(() => {
    useFabStore.getState().setMealPlanSection(mainTab);
  }, [mainTab]);
  const [foodLogDate, setFoodLogDate] = useState<string | undefined>(undefined);
  const [mainTabBarWidth, setMainTabBarWidth] = useState(0);
  const mainTabIndex = MAIN_TABS.findIndex((t) => t.key === mainTab);
  const mainTabWidth = mainTabBarWidth / MAIN_TABS.length;
  const mainTabSlide = useRef(new Animated.Value(0)).current;
  const mainContentAnim = useRef(new Animated.Value(1)).current;
  const mainSlideDir = useRef(1);
  useEffect(() => {
    Animated.spring(mainTabSlide, {
      toValue: mainTabIndex * mainTabWidth,
      useNativeDriver: true,
      friction: 8,
      tension: 70,
    }).start();
  }, [mainTabIndex, mainTabWidth, mainTabSlide]);
  const switchMainTab = (next: MainTab) => {
    if (next === mainTab) return;
    mainSlideDir.current =
      MAIN_TABS.findIndex((t) => t.key === next) > mainTabIndex ? 1 : -1;
    setMainTab(next);
    // Content eases in from the side it came from.
    mainContentAnim.setValue(0);
    Animated.timing(mainContentAnim, {
      toValue: 1,
      duration: 300,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  };
  // ── Browse recipes inline: the search bar swaps the tabs for results on
  // this same screen (no jump to another screen).
  const [browseOpen, setBrowseOpen] = useState(false);
  const [browseQuery, setBrowseQuery] = useState("");
  const browseInputRef = useRef<TextInput>(null);
  const browseAnim = useRef(new Animated.Value(1)).current; // 1 = settled
  // Browsing is its own focused mode: hide the bottom tab bar (Cancel goes back).
  const isScreenFocused = useIsFocused();
  useEffect(() => {
    // Only while this screen is showing (swiping to another tab brings it back).
    useUIStore.getState().setTabBarHidden(browseOpen && isScreenFocused);
    return () => useUIStore.getState().setTabBarHidden(false);
  }, [browseOpen, isScreenFocused]);
  const setBrowse = (open: boolean) => {
    setBrowseOpen(open);
    if (!open) {
      setBrowseQuery("");
      browseInputRef.current?.blur();
    }
    browseAnim.setValue(0);
    Animated.timing(browseAnim, {
      toValue: 1,
      duration: 280,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  };

  // Cooked dish waiting to be logged in the Food Log tab.
  const [pendingFoodLogMeal, setPendingFoodLogMeal] = useState<
    { name: string; label: string; imageUrl?: string | null; recipeId?: string | null } | null
  >(null);

  const openFoodLogTab = (dateKey?: string) => {
    setFoodLogDate(dateKey);
    switchMainTab("foodlog");
  };

  // Collapsible calendar (calendar icon toggles calendar; drag handle toggles filter)
  const [calendarVisible, setCalendarVisible] = useState(true);
  const [filterVisible, setFilterVisible] = useState(true);
  const calendarAnim = useRef(new Animated.Value(0)).current; // modal calendar
  const calendarNaturalHeight = useRef(0);
  const headerCalendarAnim = useRef(new Animated.Value(1)).current; // header WeekCalendar
  // Reanimated shared values for filter section — 1 = expanded, 0 = collapsed
  const filterProgress = useSharedValue(1);
  // Mirrors filterVisible as a shared value so gesture worklets never read JS state
  const filterVisibleSV = useSharedValue(1);
  const [collapsedMealTypes, setCollapsedMealTypes] = useState<
    Record<string, boolean>
  >({});
  const [collapsedDays, setCollapsedDays] = useState<Record<string, boolean>>(
    {},
  );

  // Planner draft state
  const [showPlanner, setShowPlanner] = useState(false);
  const [plannerStep, setPlannerStep] = useState<PlannerStep>("config");
  const planTitle = useMealPlanDraftStore((s) => s.planTitle);
  const setPlanTitle = useMealPlanDraftStore((s) => s.setPlanTitle);
  const startDate = useMealPlanDraftStore((s) => s.startDate);
  const setStartDate = useMealPlanDraftStore((s) => s.setStartDate);
  const endDate = useMealPlanDraftStore((s) => s.endDate);
  const setEndDate = useMealPlanDraftStore((s) => s.setEndDate);
  const showStartPicker = useMealPlanDraftStore((s) => s.showStartPicker);
  const setShowStartPicker = useMealPlanDraftStore((s) => s.setShowStartPicker);
  const showEndPicker = useMealPlanDraftStore((s) => s.showEndPicker);
  const setShowEndPicker = useMealPlanDraftStore((s) => s.setShowEndPicker);
  const selectedMealTypes = useMealPlanDraftStore((s) => s.selectedMealTypes);
  const setSelectedMealTypes = useMealPlanDraftStore((s) => s.setSelectedMealTypes);
  const customMealTypes = useMealPlanDraftStore((s) => s.customMealTypes);
  const setCustomMealTypes = useMealPlanDraftStore((s) => s.setCustomMealTypes);
  const showAddMealType = useMealPlanDraftStore((s) => s.showAddMealType);
  const setShowAddMealType = useMealPlanDraftStore((s) => s.setShowAddMealType);
  const newMealTypeInput = useMealPlanDraftStore((s) => s.newMealTypeInput);
  const setNewMealTypeInput = useMealPlanDraftStore((s) => s.setNewMealTypeInput);
  const usePantry = useMealPlanDraftStore((s) => s.usePantry);
  const setUsePantry = useMealPlanDraftStore((s) => s.setUsePantry);
  const useAI = useMealPlanDraftStore((s) => s.useAI);
  const setUseAI = useMealPlanDraftStore((s) => s.setUseAI);
  const mealAssignments = useMealPlanDraftStore((s) => s.mealAssignments);
  const setMealAssignments = useMealPlanDraftStore((s) => s.setMealAssignments);
  const resetDraft = useMealPlanDraftStore((s) => s.resetDraft);

  // Add extra meal modal state
  const [showAddMealModal, setShowAddMealModal] = useState(false);
  const [addMealTargetDate, setAddMealTargetDate] = useState<string | null>(
    null,
  );
  const [addMealInput, setAddMealInput] = useState("");

  // Copy day modal state
  const [showCopyModal, setShowCopyModal] = useState(false);
  const [copySourceDate, setCopySourceDate] = useState<string | null>(null);
  const [copyTargetDates, setCopyTargetDates] = useState<Set<string>>(
    new Set(),
  );

  // Meals Selection modal state
  const [showMealSelection, setShowMealSelection] = useState(false);
  const [selectionTarget, setSelectionTarget] = useState<{
    dateKey: string;
    slotIndex: number;
  } | null>(null);
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [recipesLoading, setRecipesLoading] = useState(false);
  const [recipesRefreshing, setRecipesRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedRecipes, setSelectedRecipes] = useState<string[]>([]);
  const [activeCuisineFilter, setActiveCuisineFilter] = useState<string | null>(
    null,
  );
  const [selectedPanelCollapsed, setSelectedPanelCollapsed] = useState(false);
  const [detailRecipe, setDetailRecipe] = useState<Recipe | null>(null);
  const [showSelectedRecipes, setShowSelectedRecipes] = useState(false);
  const [selectionToastMessage, setSelectionToastMessage] = useState("");
  const selectionToastAnim = useRef(new Animated.Value(0)).current;
  const selectionToastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const setPlannerCallbacks = useMealPlanRouteBridgeStore((s) => s.setPlannerCallbacks);
  const setAssignCallbacks = useMealPlanRouteBridgeStore((s) => s.setAssignCallbacks);

  // Pan gesture for meal selection bottom panel drag handle
  const selectionPanGesture = Gesture.Pan().onEnd((e) => {
    if (e.translationY < -20) runOnJS(setSelectedPanelCollapsed)(false);
    else if (e.translationY > 20) runOnJS(setSelectedPanelCollapsed)(true);
  });

  // Listen for FAB press
  const fabTrigger = useFabStore((s) => s.trigger);
  const fabActiveTab = useFabStore((s) => s.activeTab);

  useEffect(() => {
    if (fabActiveTab === "MealPlanTab" && fabTrigger > 0) {
      // On the Food Log tab the center button adds a new label instead.
      if (useFabStore.getState().mealPlanSection === "foodlog") {
        setNewLabelRequest((n) => n + 1);
      } else {
        openPlanner();
      }
      useFabStore.getState().reset();
    }
  }, [fabTrigger, fabActiveTab]);

  useEffect(() => {
    loadMealPlan();
    fetchMealPlans();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!editMealPlanDraft) return;

    openPlanForEditing(editMealPlanDraft);
    consumeEditMealPlanDraft();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editMealPlanDraft]);

  useEffect(() => {
    if (!currentMealPlan?.startDate) return;
    setSelectedDate(parseISO(currentMealPlan.startDate));
  }, [currentMealPlan?.id, currentMealPlan?.startDate]);

  const loadMealPlan = async () => {
    await fetchCurrentMealPlan();
  };

  const onRefresh = async () => {
    setRefreshing(true);
    await loadMealPlan();
    setRefreshing(false);
  };

  const openPlanner = () => {
    resetDraft();
    setEndDate(addDays(new Date(), 3));
    setPlannerCallbacks({
      plannerClose: () => {
        resetDraft();
        navigation.goBack();
      },
      plannerNext: handleNext,
    });
    navigation.navigate("MealPlanPlanner");
  };

  const closePlanner = () => {
    setShowPlanner(false);
    resetDraft();
  };

  // ─── Cooked-meal tracking (AsyncStorage, per plan+date) ──────
  const cookedStorageKey = currentMealPlan
    ? `@hain_cooked_${currentMealPlan.id}_${format(selectedDate, "yyyy-MM-dd")}`
    : null;
  const finishedDaysStorageKey = currentMealPlan
    ? `@hain_finished_days_${currentMealPlan.id}`
    : null;

  useEffect(() => {
    if (!finishedDaysStorageKey) {
      setFinishedDayKeys(new Set());
      return;
    }
    AsyncStorage.getItem(finishedDaysStorageKey)
      .then((raw) => {
        if (raw) setFinishedDayKeys(new Set(JSON.parse(raw)));
        else setFinishedDayKeys(new Set());
      })
      .catch(() => setFinishedDayKeys(new Set()));
  }, [finishedDaysStorageKey]);

  // Reload when a dish is marked cooked from the Food Log tab too.
  const cookedVersion = useCookedMealsStore((s) => s.version);
  useEffect(() => {
    if (!cookedStorageKey) { setCookedMeals(new Set()); return; }
    AsyncStorage.getItem(cookedStorageKey)
      .then((raw) => {
        if (raw) setCookedMeals(new Set(JSON.parse(raw)));
        else setCookedMeals(new Set());
      })
      .catch(() => setCookedMeals(new Set()));
  }, [cookedStorageKey, cookedVersion]);

  const toggleCooked = async (recipeId: string) => {
    if (!cookedStorageKey) return;
    setCookedMeals((prev) => {
      const next = new Set(prev);
      if (next.has(recipeId)) next.delete(recipeId);
      else next.add(recipeId);
      AsyncStorage.setItem(cookedStorageKey, JSON.stringify([...next])).catch(() => {});
      return next;
    });
  };

  const openRecipeDetail = (recipe: Recipe) => {
    navigation.navigate("SuggestionDetail", {
      recipeId: getRecipeIdentifier(recipe) ?? undefined,
      name: recipe.title,
      description: recipe.description ?? "",
      food_image: recipe.food_image,
      cooking_time: String(
        recipe.cooking_time ??
          ((recipe.prepTime || 0) + (recipe.cookTime || 0) || 45),
      ),
      servings: recipe.servings ?? 2,
      region: recipe.region ?? "",
      matched_ingredients: [],
      missing_ingredients: [],
      ingredients: (Array.isArray(recipe.ingredients) ? recipe.ingredients : []).map((i: any) => {
        if (typeof i === "object" && i !== null) {
          return {
            name: i.name || String(i),
            amount: i.quantity ?? i.amount ?? 1,
            unit: i.unit || "pc",
          };
        }
        return { name: String(i), amount: 1, unit: "pc" };
      }),
      instructions: recipe.instructions ?? [],
    });
  };

  const removeMealFromPlan = useMealPlanStore((s) => s.removeMealFromPlan);
  const confirmRemoveMeal = (recipe: Recipe, mealTypeLabel: string, dateKey: string) => {
    const recipeId = getRecipeIdentifier(recipe);
    if (!currentMealPlan?.id || !recipeId) return;
    hainAlert(
      "Remove from plan?",
      `Remove ${recipe.title} from ${mealTypeLabel} on ${format(parseISO(dateKey), "EEE, MMM d")}?`,
      [
        { text: "Keep it", style: "cancel" },
        {
          text: "Remove",
          style: "destructive",
          onPress: async () => {
            try {
              await removeMealFromPlan(currentMealPlan.id, {
                scheduled_date: dateKey,
                meal_type: mealTypeLabel,
                recipe_id: String(recipeId),
              });
            } catch (err: any) {
              hainAlert(
                "Couldn't Remove",
                err?.response?.data?.error || "Please check your connection and try again.",
              );
            }
          },
        },
      ],
      { variant: "danger" },
    );
  };

  const openCookNow = (recipe: Recipe) => {
    navigation.navigate("CookingAssistant", {
      name: recipe.title,
      instructions: recipe.instructions ?? [],
      food_image: recipe.food_image ?? undefined,
      matched_ingredients: [],
      missing_ingredients: [],
      ingredients: recipe.ingredients ?? [],
      servings: recipe.servings,
    });
  };

  const normalizeRecipes = (
    recipes: Recipe[] | Recipe | null | undefined,
  ): Recipe[] => {
    if (!recipes) return [];
    return Array.isArray(recipes) ? recipes.filter(Boolean) : [recipes];
  };

  const getRecipeIdsForDay = (day: MealPlanDay | null | undefined) => {
    if (!day) return [];
    return [
      ...normalizeRecipes(day.breakfast as Recipe[] | Recipe | null),
      ...normalizeRecipes(day.lunch as Recipe[] | Recipe | null),
      ...normalizeRecipes(day.dinner as Recipe[] | Recipe | null),
      ...normalizeRecipes(day.snacks as Recipe[] | Recipe | null),
      ...((day.customMeals ?? [])
        .map((meal) => meal?.recipe)
        .filter(Boolean) as Recipe[]),
    ]
      .map((recipe) => getRecipeIdentifier(recipe))
      .filter(Boolean) as string[];
  };

  const buildAssignmentsFromPlan = (plan: MealPlan) => {
    const assignments: Record<string, MealSlot[]> = {};

    plan.days?.forEach((day) => {
      const slots: MealSlot[] = [];
      const addRecipes = (
        label: string,
        recipes: Recipe[] | Recipe | null | undefined,
      ) => {
        normalizeRecipes(recipes).forEach((recipe) => {
          slots.push({
            label,
            isDefault: DEFAULT_MEAL_TYPES.includes(label),
            recipe: recipe.title,
            recipeId: recipe.id,
            recipeImage: recipe.food_image || null,
            recipeTime:
              recipe.prepTime || recipe.cookTime
                ? (recipe.prepTime || 0) + (recipe.cookTime || 0)
                : null,
          });
        });
      };

      addRecipes("Breakfast", day.breakfast as Recipe[] | Recipe | null);
      addRecipes("Lunch", day.lunch as Recipe[] | Recipe | null);
      addRecipes("Dinner", day.dinner as Recipe[] | Recipe | null);

      day.customMeals?.forEach((customMeal) => {
        if (!customMeal.recipe) return;
        addRecipes(customMeal.label, customMeal.recipe as Recipe);
      });

      assignments[day.date] = slots.length > 0 ? slots : [];
    });

    return assignments;
  };

  const getMealTypesFromAssignments = (assignments: Record<string, MealSlot[]>) => {
    const labels = Object.values(assignments)
      .flat()
      .map((slot) => slot.label);
    return Array.from(new Set(labels));
  };

  const reconcileAssignmentsForConfig = () => {
    const days = eachDayOfInterval({ start: startDate, end: endDate });
    const next: Record<string, MealSlot[]> = {};

    days.forEach((day, index) => {
      const dateKey = format(day, "yyyy-MM-dd");
      const sourceDateKey = editingOriginalStartDate
        ? format(addDays(editingOriginalStartDate, index), "yyyy-MM-dd")
        : dateKey;
      const existingSlots =
        mealAssignments[sourceDateKey] || mealAssignments[dateKey] || [];
      const slots: MealSlot[] = [];

      selectedMealTypes.forEach((type) => {
        const matchingSlots = existingSlots.filter((slot) => slot.label === type);
        if (matchingSlots.length > 0) {
          slots.push(...matchingSlots);
        } else {
          slots.push({
            label: type,
            isDefault: DEFAULT_MEAL_TYPES.includes(type),
            recipe: null,
            recipeId: null,
            recipeImage: null,
            recipeTime: null,
          });
        }
      });

      next[dateKey] = slots;
    });

    setMealAssignments(next);
  };

  const openPlanForEditing = (plan: MealPlan) => {
    const assignments = buildAssignmentsFromPlan(plan);
    const mealTypes = getMealTypesFromAssignments(assignments);
    const resolvedMealTypes =
      mealTypes.length > 0 ? mealTypes : DEFAULT_MEAL_TYPES;
    const customTypes = resolvedMealTypes.filter(
      (type) => !DEFAULT_MEAL_TYPES.includes(type),
    );

    setEditingPlanId(plan.id);
    setEditingOriginalStartDate(parseISO(plan.startDate));
    setPlanTitle(plan.title || "");
    setStartDate(parseISO(plan.startDate));
    setEndDate(parseISO(plan.endDate));
    setSelectedMealTypes(resolvedMealTypes);
    setCustomMealTypes(customTypes);
    setUsePantry(false);
    setUseAI(false);
    setMealAssignments(assignments);
    setPlannerCallbacks({
      plannerClose: () => {
        resetDraft();
        navigation.goBack();
      },
      plannerNext: handleNext,
    });
    navigation.navigate("MealPlanPlanner");
  };

  const openReusePicker = (planId: string) => {
    setSelectedDrawerPlanId(planId);
    setReusePlanId(planId);
    setReuseStartDate(new Date());
    setShowAndroidReuseConfirm(false);
    setShowReuseDatePicker(true);
  };

  const closeReusePicker = () => {
    setShowReuseDatePicker(false);
    setShowAndroidReuseConfirm(false);
    setReusePlanId(null);
  };

  const confirmReusePlan = async (date = reuseStartDate) => {
    if (!reusePlanId) return;

    try {
      setIsReusing(true);
      await reuseMealPlan(reusePlanId, format(date, "yyyy-MM-dd"));
      closeReusePicker();
      closeDrawer();
    } catch (err: any) {
      const msg =
        err?.response?.data?.error ||
        err?.message ||
        "Failed to reuse meal plan. Please try again.";
      hainAlert("Error", msg);
    } finally {
      setIsReusing(false);
    }
  };

  // ─── Plan list modal functions ────────────────────────────────
  const confirmDeletePlan = (plan: MealPlan) => {
    const planLabel = (() => {
      try {
        const start = format(parseISO(plan.startDate), "MMM d");
        const end = format(parseISO(plan.endDate), "MMM d");
        return `${start} - ${end}`;
      } catch {
        return "this meal plan";
      }
    })();

    hainAlert(
      "Delete Meal Plan",
      `Delete "${plan.title || planLabel}"? This cannot be undone.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            try {
              setDeletingPlanId(plan.id);
              await deleteMealPlan(plan.id);
            } catch (err: any) {
              const msg =
                err?.response?.data?.error ||
                err?.message ||
                "Failed to delete meal plan. Please try again.";
              hainAlert("Error", msg);
            } finally {
              setDeletingPlanId(null);
            }
          },
        },
      ],
    );
  };

  const openDrawer = () => {
    drawerAnim.setValue(SCREEN_WIDTH);
    setSelectedDrawerPlanId(currentMealPlan?.id ?? null);
    setShowDrawer(true);
    Animated.spring(drawerAnim, {
      toValue: 0,
      useNativeDriver: true,
      tension: 65,
      friction: 11,
    }).start();
  };

  const closeDrawer = () => {
    Animated.timing(drawerAnim, {
      toValue: SCREEN_WIDTH,
      duration: 250,
      useNativeDriver: true,
    }).start(() => {
      setShowDrawer(false);
      setSelectedDrawerPlanId(currentMealPlan?.id ?? null);
    });
  };

  const selectedDrawerPlan = useMemo(
    () => mealPlans.find((plan) => plan.id === selectedDrawerPlanId) ?? null,
    [mealPlans, selectedDrawerPlanId],
  );

  const activateSelectedPlan = async () => {
    if (!selectedDrawerPlan) return;

    if (isPlanEnded(selectedDrawerPlan)) {
      openReusePicker(selectedDrawerPlan.id);
      return;
    }

    setCurrentMealPlan(selectedDrawerPlan);
    closeDrawer();
  };

  const toggleCalendar = () => {
    const expanding = !calendarVisible;
    setCalendarVisible(expanding);
    Animated.timing(headerCalendarAnim, {
      toValue: expanding ? 1 : 0,
      duration: 280,
      useNativeDriver: false,
    }).start();
    // Also animate the modal's calendar
    Animated.timing(calendarAnim, {
      toValue: expanding ? calendarNaturalHeight.current || 100 : 0,
      duration: 280,
      useNativeDriver: false,
    }).start();
  };

  const toggleFilter = useCallback(() => {
    const expanding = !filterVisible;
    setFilterVisible(expanding);
    filterVisibleSV.value = expanding ? 1 : 0;
    filterProgress.value = withSpring(expanding ? 1 : 0, {
      damping: 18,
      stiffness: 180,
      mass: 0.8,
    });
  }, [filterVisible]);

  // Pan gesture — reads shared value only (no JS state inside worklet)
  const filterPanGesture = useMemo(
    () =>
      Gesture.Pan()
        .onUpdate((e) => {
          filterProgress.value = Math.max(
            0,
            Math.min(1, filterVisibleSV.value - e.translationY / 60),
          );
        })
        .onEnd((e) => {
          const target =
            filterVisibleSV.value === 1
              ? e.translationY < -20
                ? 0
                : 1
              : e.translationY > 20
                ? 1
                : 0;
          filterVisibleSV.value = target;
          filterProgress.value = withSpring(target, {
            damping: 18,
            stiffness: 180,
            mass: 0.8,
          });
          runOnJS(setFilterVisible)(target === 1);
        }),
    [], // stable refs — shared values never change identity
  );

  const filterAnimStyle = useAnimatedStyle(() => ({
    maxHeight: interpolate(filterProgress.value, [0, 1], [0, 80]),
    opacity: interpolate(filterProgress.value, [0, 1], [0, 1]),
    overflow: "hidden",
  }));

  const toggleMealType = (type: string) => {
    setSelectedMealTypes((prev) =>
      prev.includes(type) ? prev.filter((t) => t !== type) : [...prev, type],
    );
  };

  const addCustomMealType = () => {
    const trimmed = newMealTypeInput.trim();
    if (!trimmed) return;
    const allTypes = [...DEFAULT_MEAL_TYPES, ...customMealTypes].map((t) =>
      t.toLowerCase(),
    );
    if (allTypes.includes(trimmed.toLowerCase())) {
      hainAlert("Duplicate", "This meal type already exists.");
      return;
    }
    setCustomMealTypes((prev) => [...prev, trimmed]);
    setSelectedMealTypes((prev) => [...prev, trimmed]);
    setNewMealTypeInput("");
    setShowAddMealType(false);
  };

  const removeCustomMealType = (type: string) => {
    setCustomMealTypes((prev) => prev.filter((t) => t !== type));
    setSelectedMealTypes((prev) => prev.filter((t) => t !== type));
  };

  const handleNext = () => {
    const draft = useMealPlanDraftStore.getState();

    if (!draft.planTitle.trim()) {
      hainAlert("Title Required", "Please enter a name for your meal plan.");
      return;
    }
    if (draft.selectedMealTypes.length === 0) {
      hainAlert("Error", "Please select at least one meal type.");
      return;
    }
    if (draft.useAI) {
      handleCreateMealPlan();
      return;
    }

    if (editingPlanId) {
      reconcileAssignmentsForConfig();
      setAssignCallbacks({
        assignBack: () => navigation.goBack(),
        assignOpenCopyModal: (dateKey: string) => {
          setCopySourceDate(dateKey);
          setCopyTargetDates(new Set());
          setShowCopyModal(true);
        },
        assignOpenMealSelection: openMealSelection,
        assignHandleSaveMealPlan: handleSaveMealPlan,
        assignIsSaving: isSaving,
      });
      navigation.navigate("MealPlanAssign");
      return;
    }

    const days = eachDayOfInterval({ start: draft.startDate, end: draft.endDate });
    const assignments: Record<string, MealSlot[]> = {};
    days.forEach((day) => {
      const key = format(day, "yyyy-MM-dd");
      assignments[key] = draft.selectedMealTypes.map((type) => ({
        label: type,
        isDefault: DEFAULT_MEAL_TYPES.includes(type),
        recipe: null,
        recipeId: null,
        recipeImage: null,
        recipeTime: null,
      }));
    });
    setMealAssignments(assignments);
    setAssignCallbacks({
      assignBack: () => navigation.goBack(),
      assignOpenCopyModal: (dateKey: string) => {
        setCopySourceDate(dateKey);
        setCopyTargetDates(new Set());
        setShowCopyModal(true);
      },
      assignOpenMealSelection: openMealSelection,
      assignHandleSaveMealPlan: handleSaveMealPlan,
      assignIsSaving: isSaving,
    });
    navigation.navigate("MealPlanAssign");
  };

  const addMealSlotToDay = (dateKey: string) => {
    setAddMealTargetDate(dateKey);
    setAddMealInput("");
    setShowAddMealModal(true);
  };

  const confirmAddMealSlot = () => {
    const trimmed = addMealInput.trim();
    if (!trimmed || !addMealTargetDate) return;
    setMealAssignments((prev) => ({
      ...prev,
      [addMealTargetDate]: [
        ...prev[addMealTargetDate],
        {
          label: trimmed,
          isDefault: false,
          recipe: null,
          recipeId: null,
          recipeImage: null,
          recipeTime: null,
        },
      ],
    }));
    setShowAddMealModal(false);
  };

  const removeMealSlotFromDay = (dateKey: string, slotIndex: number) => {
    setMealAssignments((prev) => ({
      ...prev,
      [dateKey]: prev[dateKey].filter((_, i) => i !== slotIndex),
    }));
  };

  const clearOrRemoveSlot = (dateKey: string, slotIdx: number) => {
    setMealAssignments((prev) => {
      const slots = prev[dateKey];
      const label = slots[slotIdx].label;
      const groupCount = slots.filter((s) => s.label === label).length;
      if (groupCount > 1) {
        return { ...prev, [dateKey]: slots.filter((_, i) => i !== slotIdx) };
      }
      const updated = [...slots];
      updated[slotIdx] = {
        ...updated[slotIdx],
        recipe: null,
        recipeId: null,
        recipeImage: null,
        recipeTime: null,
      };
      return { ...prev, [dateKey]: updated };
    });
  };

  const copySlot = (dateKey: string, slotIdx: number) => {
    setMealAssignments((prev) => {
      const slots = [...prev[dateKey]];
      const source = slots[slotIdx];
      if (!source?.recipe) return prev;

      slots.splice(slotIdx + 1, 0, {
        ...source,
        isDefault: false,
      });

      return { ...prev, [dateKey]: slots };
    });
  };

  const moveSlotInGroup = (
    dateKey: string,
    slotIdx: number,
    direction: "up" | "down",
  ) => {
    setMealAssignments((prev) => {
      const allSlots = [...prev[dateKey]];
      const label = allSlots[slotIdx].label;
      const groupIndices = allSlots
        .map((s, i) => (s.label === label ? i : -1))
        .filter((i) => i !== -1);
      const posInGroup = groupIndices.indexOf(slotIdx);
      if (direction === "up" && posInGroup > 0) {
        const swapIdx = groupIndices[posInGroup - 1];
        [allSlots[slotIdx], allSlots[swapIdx]] = [
          allSlots[swapIdx],
          allSlots[slotIdx],
        ];
      } else if (direction === "down" && posInGroup < groupIndices.length - 1) {
        const swapIdx = groupIndices[posInGroup + 1];
        [allSlots[slotIdx], allSlots[swapIdx]] = [
          allSlots[swapIdx],
          allSlots[slotIdx],
        ];
      }
      return { ...prev, [dateKey]: allSlots };
    });
  };

  const removeMealTypeGroup = (dateKey: string, label: string) => {
    setMealAssignments((prev) => ({
      ...prev,
      [dateKey]: prev[dateKey].filter((s) => s.label !== label),
    }));
  };

  const copyDayMeals = (sourceDate: string, targets: Set<string>) => {
    const sourceSlots = mealAssignments[sourceDate];
    setMealAssignments((prev) => {
      const next = { ...prev };
      targets.forEach((d) => {
        next[d] = sourceSlots.map((s) => ({ ...s }));
      });
      return next;
    });
    setShowCopyModal(false);
    setCopyTargetDates(new Set());
    setCopySourceDate(null);
  };

  const handleCreateMealPlan = () => {
    // TODO: integrate with mealPlanStore.generateMealPlan
    closePlanner();
  };

  const handleSaveMealPlan = async () => {
    if (!planTitle.trim()) {
      hainAlert("Title Required", "Please enter a name for your meal plan.");
      return;
    }

    // Validate: every day must have at least one filled slot
    const incompleteDays = Object.entries(mealAssignments).filter(
      ([, slots]) => !slots.some((s) => s.recipeId !== null),
    );
    if (incompleteDays.length > 0) {
      hainAlert(
        "Incomplete Plan",
        "Each day must have at least one meal assigned before saving.",
      );
      return;
    }

    // Build flat entries (only filled slots)
    const entries = Object.entries(mealAssignments).flatMap(
      ([dateKey, slots]) =>
        slots
          .filter((s) => s.recipeId !== null)
          .map((s) => ({
            scheduled_date: dateKey,
            meal_type: s.label,
            recipe_id: s.recipeId!,
            servings: 1,
          })),
    );

    try {
      setIsSaving(true);
      const meta = {
        title: planTitle.trim(),
        startDate: format(startDate, "yyyy-MM-dd"),
        endDate: format(endDate, "yyyy-MM-dd"),
        usePantry,
      };

      if (editingPlanId) {
        await updateMealPlan(editingPlanId, entries, meta);
      } else {
        await saveMealPlan(entries, meta);
      }

      closePlanner();
    } catch (err: any) {
      const msg =
        err?.response?.data?.error ||
        err?.message ||
        "Failed to save meal plan. Please try again.";
      hainAlert("Error", msg);
    } finally {
      setIsSaving(false);
    }
  };

  // ─── Meals Selection ───────────────────────────────────────

  const fetchBrowseRecipes = async (search?: string) => {
    setRecipesLoading(true);
    try {
      const params: Record<string, string> = {
        // Browsing/searching is interactive — 600 rows (each with full
        // ingredients/instructions) was making this screen slow to load.
        limit: "100",
      };
      if (search?.trim()) params.search = search.trim();
      const response = await ApiClient.get("/meals/browse", { params });
      setRecipes(shuffleArray(response.data || []));
    } catch {
      setRecipes([]);
    } finally {
      setRecipesLoading(false);
    }
  };

  // mealType: the slot being filled ("Breakfast", "Lunch", ...) — the server
  // only suggests dishes tagged for that meal. Custom slot names are ignored.
  const fetchAISuggestions = async (mealType?: string) => {
    setRecipesLoading(true);
    try {
      const response = await ApiClient.post("/meals/suggest", { mealType });
      const suggestions = response.data?.suggestions || [];
      // Map AI suggestions to Recipe-like shape
      const mapped: Recipe[] = suggestions.map((s: any, i: number) => {
        const timeMatch = s.cooking_time?.match(/(\d+)/);
        const totalMins = timeMatch ? parseInt(timeMatch[1]) : 30;
        return {
          id: `ai-${i}`,
          title: s.name,
          description: s.description || "",
          ingredients: (s.matched_ingredients || []).map((ing: string) => ({
            name: ing,
            amount: 1,
            unit: "pc",
          })),
          instructions: [],
          prepTime: Math.floor(totalMins * 0.3),
          cookTime: Math.floor(totalMins * 0.7),
          servings: 4,
          cuisine: s.cuisine || "Filipino",
          region: s.region || "",
          tags: [...(s.food_category || []), s.region].filter(Boolean),
          food_image: s.food_image || null,
          food_category: s.food_category || [],
          course_type: s.course_type || [],
          createdBy: "",
          createdAt: "",
          updatedAt: "",
        };
      });
      setRecipes(shuffleArray(mapped));
    } catch {
      // Fallback to browse if AI suggest fails (e.g. empty pantry)
      await fetchBrowseRecipes();
    } finally {
      setRecipesLoading(false);
    }
  };

  const openMealSelection = async (dateKey: string, slotIndex: number) => {
    setSelectionTarget({ dateKey, slotIndex });
    setSearchQuery("");
    setSelectedRecipes([]);
    setActiveCuisineFilter(null);
    setSelectedPanelCollapsed(false);
    setDetailRecipe(null);
    setShowSelectedRecipes(false);
    selectionToastAnim.setValue(0);
    if (selectionToastTimer.current) {
      clearTimeout(selectionToastTimer.current);
      selectionToastTimer.current = null;
    }
    setShowMealSelection(true);
    // Use AI suggestions if the toggle is on, otherwise browse DB
    if (usePantry) {
      await fetchAISuggestions(mealAssignments[dateKey]?.[slotIndex]?.label);
    } else {
      await fetchBrowseRecipes();
    }
  };

  const toggleRecipeSelection = (recipeId: string) => {
    const recipe = recipes.find((r) => r.id === recipeId);
    setSelectedRecipes((prev) => {
      const exists = prev.includes(recipeId);
      const next = exists ? prev.filter((id) => id !== recipeId) : [...prev, recipeId];

      if (!exists) {
        if (selectionToastTimer.current) {
          clearTimeout(selectionToastTimer.current);
        }
        // Big 5-second popup with the dish photo (replaces the small banner).
        showDishAdded({ title: recipe?.title ?? "Dish", image: recipe?.food_image ?? null });
        selectionToastAnim.setValue(0);
        Animated.sequence([
          Animated.timing(selectionToastAnim, {
            toValue: 1,
            duration: 180,
            useNativeDriver: true,
          }),
          Animated.delay(950),
          Animated.timing(selectionToastAnim, {
            toValue: 0,
            duration: 220,
            useNativeDriver: true,
          }),
        ]).start();
        selectionToastTimer.current = setTimeout(() => {
          setSelectionToastMessage("");
          selectionToastTimer.current = null;
        }, 1400);
      }

      return next;
    });
  };

  const openCookNowFromMealSelection = (payload: {
    name: string;
    instructions: string[];
    food_image?: string | null;
    matched_ingredients: string[];
    missing_ingredients: string[];
    ingredients: Recipe["ingredients"];
    servings?: number;
  }) => {
    // Open the same Cook Now screen used everywhere else (servings,
    // add-to-pantry/grocery, Add All to Grocery, Cook) instead of jumping
    // straight into the cooking assistant.
    const recipe = detailRecipe;
    setDetailRecipe(null);
    setShowSelectedRecipes(false);
    setShowMealSelection(false);
    InteractionManager.runAfterInteractions(() => {
      navigation.navigate("SuggestionDetail" as any, {
        recipeId: recipe?.id || recipe?.recipe_id || undefined,
        name: payload.name,
        description: recipe?.description ?? "",
        food_image: payload.food_image ?? undefined,
        cooking_time: String(
          recipe?.cooking_time ??
            ((recipe?.prepTime || 0) + (recipe?.cookTime || 0) || 45),
        ),
        servings: payload.servings ?? recipe?.servings ?? 2,
        region: recipe?.region ?? "",
        matched_ingredients: payload.matched_ingredients,
        missing_ingredients: payload.missing_ingredients,
        ingredients: (payload.ingredients ?? []).map((i) => ({
          name: i.name,
          amount: i.amount,
          unit: i.unit,
        })),
        instructions: payload.instructions,
      } as any);
    });
  };

  useEffect(() => {
    setAssignCallbacks({
      assignBack: () => navigation.goBack(),
      assignOpenCopyModal: (dateKey: string) => {
        setCopySourceDate(dateKey);
        setCopyTargetDates(new Set());
        setShowCopyModal(true);
      },
      assignOpenMealSelection: openMealSelection,
      assignHandleSaveMealPlan: handleSaveMealPlan,
      assignIsSaving: isSaving,
    });
  }, [
    handleSaveMealPlan,
    isSaving,
    navigation,
    openMealSelection,
    setAssignCallbacks,
  ]);

  useEffect(() => {
    return () => {
      if (selectionToastTimer.current) {
        clearTimeout(selectionToastTimer.current);
      }
    };
  }, []);

  const confirmMealSelection = () => {
    if (!selectionTarget || selectedRecipes.length === 0) return;
    const { dateKey, slotIndex } = selectionTarget;

    const selected = selectedRecipes
      .map((id) => recipes.find((r) => r.id === id))
      .filter(Boolean) as typeof recipes;

    if (selected.length === 0) return;

    setMealAssignments((prev) => {
      const updated = { ...prev };
      const daySlots = [...updated[dateKey]];

      // First recipe fills the target slot
      daySlots[slotIndex] = {
        ...daySlots[slotIndex],
        recipe: selected[0].title,
        recipeId: selected[0].id,
        recipeImage: selected[0].food_image || null,
        recipeTime: (selected[0].prepTime || 0) + (selected[0].cookTime || 0),
      };

      // Additional recipes become new slots on the same day
      for (let i = 1; i < selected.length; i++) {
        daySlots.push({
          label: daySlots[slotIndex].label,
          isDefault: false,
          recipe: selected[i].title,
          recipeId: selected[i].id,
          recipeImage: selected[i].food_image || null,
          recipeTime: (selected[i].prepTime || 0) + (selected[i].cookTime || 0),
        });
      }

      updated[dateKey] = daySlots;
      return updated;
    });

    setShowMealSelection(false);
    setSelectionTarget(null);
    setDetailRecipe(null);
    setShowSelectedRecipes(false);
  };

  // Debounced search - refetch from server when search changes
  useEffect(() => {
    if (!showMealSelection) return;
    const timer = setTimeout(() => {
      if (searchQuery.trim()) {
        fetchBrowseRecipes(searchQuery);
      } else if (!usePantry) {
        fetchBrowseRecipes();
      }
    }, 400);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchQuery]);

  const filteredRecipes = recipes;

  // All unique filter tags — cuisine shown first, then meal_type/food_category/course_type
  const allFilterTags = useMemo(() => {
    const cuisineSeen = new Set<string>();
    const otherSeen = new Set<string>();
    const cuisineTags: string[] = [];
    const otherTags: string[] = [];

    filteredRecipes.forEach((r) => {
      // Cuisine tags — shown first
      const cuisine = r.cuisine?.trim();
      if (cuisine) {
        const key = cuisine.toLowerCase();
        if (!cuisineSeen.has(key)) {
          cuisineSeen.add(key);
          cuisineTags.push(cuisine);
        }
      }
      // Other tags (fix: server returns mealType, not meal_type)
      [
        ...(r.meal_type ?? r.mealType ?? []),
        ...(r.food_category ?? []),
        ...(r.course_type ?? []),
      ]
        .filter(Boolean)
        .forEach((t) => {
          const key = t.toLowerCase();
          if (!cuisineSeen.has(key) && !otherSeen.has(key)) {
            otherSeen.add(key);
            otherTags.push(t);
          }
        });
    });

    return [
      ...cuisineTags.sort((a, b) => a.localeCompare(b)),
      ...otherTags.sort((a, b) => a.localeCompare(b)),
    ];
  }, [filteredRecipes]);

  // Recipes shown in the list — filtered by active tag across all 4 fields
  const displayedRecipes = useMemo(() => {
    if (!activeCuisineFilter) return filteredRecipes;
    const q = activeCuisineFilter.toLowerCase();
    return filteredRecipes.filter(
      (r) =>
        r.cuisine?.toLowerCase() === q ||
        (r.meal_type ?? r.mealType ?? []).some((t) => t.toLowerCase() === q) ||
        (r.food_category ?? []).some((t) => t.toLowerCase() === q) ||
        (r.course_type ?? []).some((t) => t.toLowerCase() === q),
    );
  }, [filteredRecipes, activeCuisineFilter]);

  // Dynamic marked dates from meal plan data
  const markedDates = useMemo((): string[] => {
    if (!currentMealPlan?.days) return [];
    return currentMealPlan.days
      .filter(
        (day) =>
          normalizeRecipes(day.breakfast as Recipe[] | Recipe | null).length >
            0 ||
          normalizeRecipes(day.lunch as Recipe[] | Recipe | null).length > 0 ||
          normalizeRecipes(day.dinner as Recipe[] | Recipe | null).length > 0 ||
          (day.customMeals?.length ?? 0) > 0,
      )
      .map((day) => format(parseISO(day.date), "yyyy-MM-dd"));
  }, [currentMealPlan]);

  const todayMeals = useMemo(() => {
    if (!currentMealPlan?.days) return null;
    return currentMealPlan.days.find((day) =>
      isSameDay(parseISO(day.date), selectedDate),
    );
  }, [currentMealPlan, selectedDate]);
  const selectedDateKey = format(selectedDate, "yyyy-MM-dd");
  const isSelectedDayFinished = finishedDayKeys.has(selectedDateKey);

  // ─── Render helpers ──────────────────────────────────────────

  const renderMealCard = (
    mealTypeLabel: string,
    recipe?: Recipe | null,
    isFirst?: boolean,
    dateKey?: string,
  ) => {
    if (!recipe?.title) return null;
    const cookingTime =
      recipe.cooking_time ??
      ((recipe.prepTime || 0) + (recipe.cookTime || 0) || 45);
    const metadata = [
      {
        icon: "time-outline" as const,
        label: `${cookingTime}${typeof cookingTime === "number" ? " mins" : ""}`,
      },
      {
        icon: "people-outline" as const,
        label: getRecipeServings(recipe),
      },
      {
        icon: "globe-outline" as const,
        label: recipe.cuisine || recipe.region || "Home-style",
      },
    ];

    const recipeIdentifier = getRecipeIdentifier(recipe);
    const isCooked = recipeIdentifier ? cookedMeals.has(recipeIdentifier) : false;

    // Photo-first card: title + details sit on the photo over a soft fade,
    // a round "done" toggle on the photo, then one primary + one secondary action.
    return (
      <View
        className="bg-white dark:bg-[#1c1c1e] mb-4"
        style={{
          borderRadius: 14,
          shadowColor: "#0b1f17",
          shadowOffset: { width: 0, height: 6 },
          shadowOpacity: 0.1,
          shadowRadius: 16,
          elevation: 4,
        }}
      >
        <TouchableOpacity
          activeOpacity={0.92}
          onPress={() => openRecipeDetail(recipe)}
          accessibilityLabel={`Open ${recipe.title}`}
          style={{ borderTopLeftRadius: 14, borderTopRightRadius: 14, overflow: "hidden" }}
        >
          <View className="bg-gray-100 dark:bg-[#2c2c2e]" style={{ height: 220 }}>
            {recipe.food_image ? (
              <Image
                source={{ uri: recipe.food_image }}
                className="w-full h-full"
                resizeMode="cover"
              />
            ) : (
              <View className="w-full h-full items-center justify-center">
                <Ionicons name="restaurant-outline" size={42} color="#d1d5db" />
              </View>
            )}

            {/* Fade so the white text always reads */}
            <LinearGradient
              colors={["transparent", "rgba(0,0,0,0.65)", "rgba(0,0,0,0.92)"]}
              locations={[0.4, 0.62, 1]}
              style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
            />

            {/* Cooked: soft green wash over the photo */}
            {isCooked && (
              <LinearGradient
                colors={["rgba(0,0,0,0.65)", "rgba(0,0,0,0.65)", "rgba(0,0,0,0.65)"]}
                locations={[0, 0.5, 1]}
                style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
              />
            )}

            {/* Meal type */}

            {/* Done toggle */}
            <TouchableOpacity
              onPress={() => {
                if (!recipeIdentifier) return;
                if (isCooked) {
                  toggleCooked(recipeIdentifier);
                  return;
                }
                // Confirm it's really done, then offer to log it.
                hainAlert(
                  "Finished cooking?",
                  `Did you finish cooking ${recipe.title}?`,
                  [
                    { text: "Not yet", style: "cancel" },
                    {
                      text: "Yes, it's done",
                      onPress: () => {
                        toggleCooked(recipeIdentifier);
                        hainAlert(
                          "Add to Food Log?",
                          `Log ${recipe.title} in your food log for ${format(selectedDate, "MMM d")}?`,
                          [
                            { text: "Not now", style: "cancel" },
                            {
                              text: "Add to Food Log",
                              onPress: () => {
                                setPendingFoodLogMeal({
                                  name: recipe.title,
                                  label: String(mealTypeLabel || "Meal"),
                                  imageUrl: recipe.food_image ?? null,
                                  recipeId: recipeIdentifier ? String(recipeIdentifier) : null,
                                });
                                openFoodLogTab(format(selectedDate, "yyyy-MM-dd"));
                              },
                            },
                          ],
                          { variant: "confirm" } as any,
                        );
                      },
                    },
                  ],
                  { variant: "confirm" } as any,
                );
              }}
              activeOpacity={0.85}
              accessibilityLabel={isCooked ? "Mark as not cooked" : "Mark as cooked"}
              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
              style={{
                position: "absolute",
                right: 12,
                top: 12,
                width: 38,
                height: 38,
                borderRadius: 19,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: isCooked ? "#111111" : "rgba(255,255,255,0.92)",
                borderWidth: isCooked ? 0 : 1.5,
                borderColor: "rgba(25,65,50,0.25)",
              }}
            >
              <Ionicons name="checkmark" size={20} color={isCooked ? "#fff" : "#9ca3af"} />
            </TouchableOpacity>

            {/* Title + details on the photo */}
            <View style={{ position: "absolute", left: 16, right: 16, bottom: 14 }}>
              {isCooked && (
                <View className="flex-row items-center mb-1.5" style={{ gap: 4 }}>
                  <Ionicons name="checkmark-circle" size={15} color="#fff" />
                  <Text style={{ fontSize: 12, fontWeight: "700", color: "#fff" }}>Cooked</Text>
                </View>
              )}
              <Text
                numberOfLines={2}
                style={{
                  fontSize: 21,
                  lineHeight: 26,
                  fontWeight: "800",
                  color: "#fff",
                  textDecorationLine: isCooked ? "line-through" : "none",
                }}
              >
                {recipe.title}
              </Text>
              <View className="flex-row items-center mt-2" style={{ gap: 12 }}>
                {metadata.map((item) => (
                  <View key={`${recipe.id}-${item.label}`} className="flex-row items-center">
                    <Ionicons name={item.icon} size={13} color="rgba(255,255,255,0.85)" />
                    <Text style={{ marginLeft: 4, fontSize: 12, fontWeight: "600", color: "rgba(255,255,255,0.9)" }} numberOfLines={1}>
                      {item.label}
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          </View>
        </TouchableOpacity>

        {/* Actions */}
        <View className="flex-row items-center px-4 py-3.5" style={{ gap: 10 }}>
          <TouchableOpacity
            onPress={() => openCookNow(recipe)}
            activeOpacity={0.85}
            className="flex-row items-center justify-center"
            style={{ flex: 1.35, height: 46, borderRadius: 23, gap: 6, backgroundColor: "#252525" }}
          >
            <Ionicons name={isCooked ? "refresh" : "play"} size={15} color="#fff" />
            <Text className="text-sm font-bold text-white">{isCooked ? "Cook again" : "Cook now"}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => openRecipeDetail(recipe)}
            activeOpacity={0.85}
            className="flex-row items-center justify-center bg-white dark:bg-[#1c1c1e] border border-gray-200 dark:border-[#3a3a3c]"
            style={{ flex: 1, height: 46, borderRadius: 23, gap: 6 }}
          >
            <Ionicons name="list-outline" size={16} color="#374151" />
            <Text className="text-sm font-bold text-gray-700 dark:text-[#ebebf5]">Ingredients</Text>
          </TouchableOpacity>
          {/* Remove this dish from the plan */}
          <TouchableOpacity
            onPress={() => confirmRemoveMeal(recipe, mealTypeLabel, dateKey ?? format(selectedDate, "yyyy-MM-dd"))}
            activeOpacity={0.8}
            accessibilityLabel={`Remove ${recipe.title} from plan`}
            className="items-center justify-center border border-gray-200 dark:border-[#3a3a3c]"
            style={{ width: 46, height: 46, borderRadius: 23 }}
          >
            <Ionicons name="trash-outline" size={18} color="#6b7280" />
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  const buildMealGroups = (
    day: MealPlanDay,
  ): { type: string; recipes: Recipe[] }[] => {
    const groups: { type: string; recipes: Recipe[] }[] = [];
    const add = (
      type: string,
      recipes: Recipe[] | Recipe | null | undefined,
    ) => {
      const valid = normalizeRecipes(recipes);
      if (valid.length > 0) groups.push({ type, recipes: valid });
    };
    add("Breakfast", day.breakfast as Recipe[] | Recipe | null);
    add("Lunch", day.lunch as Recipe[] | Recipe | null);
    add("Dinner", day.dinner as Recipe[] | Recipe | null);
    day.customMeals?.forEach((cm) => {
      if (!cm.recipe) return;
      const existing = groups.find((g) => g.type === cm.label);
      if (existing) existing.recipes.push(cm.recipe as Recipe);
      else groups.push({ type: cm.label, recipes: [cm.recipe as Recipe] });
    });
    return groups;
  };

  const selectedDayGroups = todayMeals ? buildMealGroups(todayMeals) : [];
  const selectedDayTotal = selectedDayGroups.reduce(
    (sum, group) => sum + group.recipes.length,
    0,
  );
  const selectedDayCooked = selectedDayGroups.reduce(
    (sum, group) =>
      sum +
      group.recipes.filter((recipe) => {
        const recipeIdentifier = getRecipeIdentifier(recipe);
        return recipeIdentifier ? cookedMeals.has(recipeIdentifier) : false;
      }).length,
    0,
  );
  const selectedDayPct = selectedDayTotal > 0 ? selectedDayCooked / selectedDayTotal : 0;

  useEffect(() => {
    Animated.spring(progressAnim, {
      toValue: selectedDayPct,
      useNativeDriver: false,
      damping: 18,
      stiffness: 140,
      mass: 0.8,
    }).start();
  }, [progressAnim, selectedDayPct]);

  const renderDayCard = (day: MealPlanDay, index: number) => {
    const date = parseISO(day.date);
    const dayName = format(date, "EEEE");
    const dateNum = format(date, "d");
    const monthAbbr = format(date, "MMM");
    const isToday = isSameDay(date, new Date());
    const groups = buildMealGroups(day);
    const dayKey = day.date;
    const isDayCollapsed = collapsedDays[dayKey] ?? false;

    if (groups.length === 0) return null;

    const toggleDay = () => {
      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
      setCollapsedDays((prev) => ({ ...prev, [dayKey]: !prev[dayKey] }));
    };

    return (
      <View
        key={index}
        className="mb-5 rounded-2xl overflow-hidden bg-gray-50 dark:bg-[#1c1c1e]"
        style={{
          shadowColor: isToday ? "#194132" : "#000",
          shadowOffset: { width: 0, height: isToday ? 3 : 1 },
          shadowOpacity: isToday ? 0.18 : 0.06,
          shadowRadius: isToday ? 8 : 6,
          elevation: isToday ? 5 : 2,
          borderWidth: isToday ? 1.5 : 0,
          borderColor: isToday ? "#194132" : "transparent",
        }}
      >
        {/* Day header */}
        <TouchableOpacity
          className={`flex-row items-center px-4 py-3 ${
            isToday ? "bg-[#194132]" : "bg-white dark:bg-[#1c1c1e]"
          }`}
          style={{
            borderBottomWidth: 1,
            borderBottomColor: isToday ? "#2d6b55" : "#f3f4f6",
          }}
          onPress={toggleDay}
          activeOpacity={0.75}
        >
          {/* Date badge */}
          <View
            className={`items-center justify-center rounded-xl mr-3 ${
              isToday ? "bg-white/20" : "bg-gray-100 dark:bg-[#2c2c2e]"
            }`}
            style={{ width: 44, height: 44 }}
          >
            <Text
              className={`text-base font-bold leading-tight ${
                isToday ? "text-white" : "text-[#194132] dark:text-[#f2f2f7]"
              }`}
            >
              {dateNum}
            </Text>
            <Text
              className={`text-[9px] font-semibold uppercase ${
                isToday ? "text-green-200" : "text-gray-400 dark:text-[#8e8e93]"
              }`}
            >
              {monthAbbr}
            </Text>
          </View>

          {/* Day name + today chip */}
          <View className="flex-1">
            <View className="flex-row items-center gap-2">
              <Text
                className={`text-base font-bold ${isToday ? "text-white" : "text-[#194132] dark:text-[#f2f2f7]"}`}
              >
                {dayName}
              </Text>
              {isToday && (
                <View className="bg-white/20 rounded-full px-2 py-0.5">
                  <Text className="text-[10px] font-bold text-white">
                    TODAY
                  </Text>
                </View>
              )}
            </View>
            <Text
              className={`text-xs mt-0.5 ${isToday ? "text-green-200" : "text-gray-400 dark:text-[#8e8e93]"}`}
            >
              {groups.length} meal type{groups.length !== 1 ? "s" : ""}
            </Text>
          </View>

          <Ionicons
            name={isDayCollapsed ? "chevron-down" : "chevron-up"}
            size={18}
            color={isToday ? "rgba(255,255,255,0.7)" : "#9ca3af"}
          />
        </TouchableOpacity>

        {/* Meal groups inside the folder */}
        {!isDayCollapsed && (
          <View className="px-3 pt-3 pb-2">
            {groups.map((group) => {
              const isCollapsed =
                collapsedMealTypes[`${dayKey}-${group.type}`] ?? false;
              const toggle = () => {
                LayoutAnimation.configureNext(
                  LayoutAnimation.Presets.easeInEaseOut,
                );
                setCollapsedMealTypes((prev) => ({
                  ...prev,
                  [`${dayKey}-${group.type}`]: !prev[`${dayKey}-${group.type}`],
                }));
              };
              return (
                <View key={group.type} className="mb-2">
                  {renderMealTypeHeader(
                    group.type,
                    group.recipes.length,
                    isCollapsed,
                    toggle,
                  )}
                  {!isCollapsed &&
                    group.recipes.map((recipe, i) => (
                      <React.Fragment key={recipe.id ?? `${group.type}-${i}`}>
                        {renderMealCard(group.type, recipe, i === 0, dayKey)}
                      </React.Fragment>
                    ))}
                </View>
              );
            })}
          </View>
        )}
      </View>
    );
  };

  const renderEmptyState = () => (
    <View className="items-center justify-center flex-1 py-20">
      <View className="items-center justify-center mb-4">
        <Ionicons name="calendar-outline" size={48} color={theme.textFaint} />
      </View>
      <Text className="text-xl font-bold text-primary-800 dark:text-[#f2f2f7] mb-2">
        No Meals Planned
      </Text>
      <Text className="text-sm text-gray-400 dark:text-[#8e8e93] text-center px-10">
        Click the + button to add meals
      </Text>
    </View>
  );

  const openFinishDayModal = () => {
    if (!todayMeals) return;
    setShowFinishDayModal(true);
  };

  const confirmFinishDay = async () => {
    if (!finishedDaysStorageKey || !cookedStorageKey) return;
    const recipeIds = getRecipeIdsForDay(todayMeals);
    const nextCooked = new Set(cookedMeals);
    recipeIds.forEach((id) => nextCooked.add(id));
    setCookedMeals(nextCooked);
    await AsyncStorage.setItem(
      cookedStorageKey,
      JSON.stringify([...nextCooked]),
    ).catch(() => {});

    const next = new Set(finishedDayKeys);
    next.add(selectedDateKey);
    setFinishedDayKeys(next);
    await AsyncStorage.setItem(
      finishedDaysStorageKey,
      JSON.stringify([...next]),
    ).catch(() => {});
    setShowFinishDayModal(false);
  };

  const renderMealTypeHeader = (
    type: string,
    count: number,
    isCollapsed: boolean,
    onToggle: () => void,
  ) => (
    <TouchableOpacity
      className="flex-row items-center mb-3"
      style={{ minHeight: 44 }}
      onPress={onToggle}
      activeOpacity={0.7}
      hitSlop={{ top: 4, bottom: 4, left: 0, right: 0 }}
    >
      <View className="w-7 items-center justify-center mr-2.5">
        <Ionicons name={getMealIcon(type)} size={21} color="#194132" />
      </View>
      <Text className="text-lg font-bold text-gray-900 dark:text-[#f2f2f7]">{type}</Text>
      <Text className="ml-2 text-sm text-gray-400 flex-1">
        {count} dish{count !== 1 ? "es" : ""}
      </Text>
      <Ionicons
        name={isCollapsed ? "chevron-down" : "chevron-up"}
        size={18}
        color="#94a3b8"
      />
    </TouchableOpacity>
  );

  // One clean card: today's cooking progress + Food Log shortcut + Finish day.
  const renderProgressCard = () => {
    if (!todayMeals) return null;
    const total = selectedDayTotal;
    if (total === 0) return null;
    const cooked = selectedDayCooked;
    const allCooked = cooked === total;
    const uncookedCount = Math.max(total - cooked, 0);
    const animatedWidth = progressAnim.interpolate({
      inputRange: [0, 1],
      outputRange: ["0%", "100%"],
    });
    const done = isSelectedDayFinished || allCooked;

    return (
      <View className="rounded-3xl p-4 mb-5 bg-[#F4F7F6] dark:bg-[#1c1c1e] border border-gray-100 dark:border-[#2c2c2e]">
        <View className="flex-row items-center">
          <View className="w-8 items-center justify-center mr-3">
            <Ionicons name={done ? "checkmark-circle-outline" : "time-outline"} size={26} color={done ? "#1D9E75" : "#194132"} />
          </View>
          <View className="flex-1">
            <Text className="text-base font-bold text-gray-900 dark:text-[#f2f2f7]">
              {isSelectedDayFinished
                ? "Day finished"
                : isSameDay(selectedDate, new Date())
                  ? "Today's Cooking"
                  : `${format(selectedDate, "EEEE")}'s Cooking`}
            </Text>
            <Text className="text-sm text-gray-500 dark:text-[#8e8e93] mt-0.5">
              {cooked} of {total} meal{total !== 1 ? "s" : ""} prepared
            </Text>
          </View>
          <TouchableOpacity
            onPress={() => openFoodLogTab(format(selectedDate, "yyyy-MM-dd"))}
            activeOpacity={0.8}
            className="flex-row items-center rounded-full bg-white dark:bg-[#2c2c2e] border border-gray-200 dark:border-[#3a3a3c] px-3.5 py-2"
          >
            <Text className="text-sm font-semibold text-gray-800 dark:text-[#f2f2f7]">Food Log</Text>
            <Ionicons name="chevron-forward" size={14} color={theme.textSecondary} style={{ marginLeft: 2 }} />
          </TouchableOpacity>
        </View>

        <View className="h-2 rounded-full overflow-hidden mt-4 bg-[#E5E7EB] dark:bg-[#2c2c2e]">
          <Animated.View
            className="h-full rounded-full"
            style={{ width: animatedWidth, backgroundColor: "#252525" }}
          />
        </View>

        {!isSelectedDayFinished && (
          <TouchableOpacity
            onPress={openFinishDayModal}
            className="mt-3 self-end"
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Text className="text-xs font-semibold text-[#194132] dark:text-[#8fd3b6]">
              {uncookedCount > 0 ? "Finish day anyway" : "Finish day"}
            </Text>
          </TouchableOpacity>
        )}
      </View>
    );
  };

  const renderFoodLogShortcut = () => (
    <TouchableOpacity
      onPress={() => openFoodLogTab(format(selectedDate, "yyyy-MM-dd"))}
      className="mb-4 rounded-2xl border border-[#d4ece5] bg-[#EEF8F5] px-4 py-4"
      activeOpacity={0.8}
    >
      <View className="flex-row items-center">
        <View className="w-8 items-center justify-center mr-3">
          <Ionicons name="receipt-outline" size={24} color="#194132" />
        </View>
        <View className="flex-1">
          <Text className="text-base font-bold text-[#194132]">Food Log</Text>
          <Text className="text-sm text-[#5f7f73]">
            Log what you ate for {format(selectedDate, "MMMM d")}
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color="#194132" />
      </View>
    </TouchableOpacity>
  );

  const renderTodayView = () => {
    if (!todayMeals) return renderEmptyState();
    const groups = buildMealGroups(todayMeals);
    if (groups.length === 0) return renderEmptyState();

    const toggleMealType = (type: string) => {
      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
      setCollapsedMealTypes((prev) => ({ ...prev, [type]: !prev[type] }));
    };

    return (
      <View>
        {renderProgressCard()}
        {groups.map((group) => {
          const isCollapsed = collapsedMealTypes[group.type] ?? false;
          return (
            <View key={group.type} className="mb-2">
              {renderMealTypeHeader(
                group.type,
                group.recipes.length,
                isCollapsed,
                () => toggleMealType(group.type),
              )}
              {!isCollapsed &&
                group.recipes.map((recipe, i) => (
                  <React.Fragment key={recipe.id ?? `${group.type}-${i}`}>
                    {renderMealCard(group.type, recipe, i === 0, format(selectedDate, "yyyy-MM-dd"))}
                  </React.Fragment>
                ))}
            </View>
          );
        })}
      </View>
    );
  };

  const renderWeeklyView = () => {
    if (!currentMealPlan?.days || currentMealPlan.days.length === 0) {
      return renderEmptyState();
    }
    return (
      <View>
        {renderFoodLogShortcut()}
        {currentMealPlan.days.map((day, index) => renderDayCard(day, index))}
      </View>
    );
  };

  // ─── Plan Drawer ──────────────────────────────────────────────

  const renderPlanDrawer = () => {
    return (
      <MealPlanPlansDrawerScreen
        visible={showDrawer}
        onClose={closeDrawer}
        drawerAnim={drawerAnim}
        mealPlans={mealPlans}
        selectedDrawerPlanId={selectedDrawerPlanId}
        currentMealPlan={currentMealPlan}
        selectedDrawerPlan={selectedDrawerPlan}
        isReusing={isReusing}
        reusePlanId={reusePlanId}
        deletingPlanId={deletingPlanId}
        isPlanEnded={isPlanEnded}
        openReusePicker={openReusePicker}
        openPlanForEditing={openPlanForEditing}
        confirmDeletePlan={confirmDeletePlan}
        setSelectedDrawerPlanId={setSelectedDrawerPlanId}
        activateSelectedPlan={activateSelectedPlan}
        openPlanner={openPlanner}
      />
    );
    const formatPlanLabel = (plan: { startDate: string; endDate: string }) => {
      try {
        const start = format(parseISO(plan.startDate), "MMM d");
        const end = format(parseISO(plan.endDate), "MMM d");
        return `${start} - ${end}`;
      } catch {
        return "Meal Plan";
      }
    };

    return (
      <Modal
        visible={showDrawer}
        animationType="none"
        transparent
        onRequestClose={closeDrawer}
      >
        <View style={{ flex: 1, flexDirection: "row" }}>
          {/* Backdrop */}
          <TouchableOpacity
            style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.65)" }}
            activeOpacity={1}
            onPress={closeDrawer}
          />
          {/* Sliding panel */}
          <Animated.View
            style={{
              width: "85%",
              backgroundColor: "white",
              transform: [{ translateX: drawerAnim }],
            }}
          >
            <SafeAreaView className="flex-1 bg-white" edges={["top"]}>
              {/* Header */}
              <View className="flex-row items-center justify-between px-5 pt-4 pb-3 border-b border-gray-100">
                <Text className="text-xl font-bold text-gray-800">
                  My Meal Plans
                </Text>
                <TouchableOpacity onPress={closeDrawer} className="p-1">
                  <Ionicons name="close" size={24} color="#374151" />
                </TouchableOpacity>
              </View>

              {/* Plan list */}
              <ScrollView
                className="flex-1 px-4 pt-3"
                showsVerticalScrollIndicator={false}
                contentContainerStyle={{ paddingBottom: 20 }}
              >
                {mealPlans.length === 0 ? (
                  <View className="items-center py-20">
                    <Ionicons
                      name="calendar-outline"
                      size={48}
                      color="#d1d5db"
                    />
                    <Text className="text-sm text-gray-400 mt-4 text-center">
                      No meal plans yet.{"\n"}Create one to get started.
                    </Text>
                  </View>
                ) : (
                  mealPlans.map((plan) => {
                    const isSelected = selectedDrawerPlanId === plan.id;
                    const isActive = currentMealPlan?.id === plan.id;
                    const hasEnded = isPlanEnded(plan);
                    return (
                      <View
                        key={plan.id}
                        className={`rounded-2xl mb-3 border-2 ${
                          isSelected
                            ? "bg-[#eef8f5] border-[#194132]"
                            : "bg-gray-50 border-gray-100"
                        }`}
                      >
                        <TouchableOpacity
                          onPress={() => setSelectedDrawerPlanId(plan.id)}
                          className="flex-row items-center p-4"
                          activeOpacity={0.75}
                        >
                          <View
                            className="w-8 items-center justify-center mr-3"
                          >
                            <Ionicons
                              name="calendar-outline"
                              size={22}
                              color={isSelected ? "#194132" : "#9ca3af"}
                            />
                          </View>
                          <View className="flex-1">
                            <Text
                              className={`text-base font-semibold ${
                                isSelected ? "text-[#194132]" : "text-gray-700"
                              }`}
                            >
                              {plan.title || formatPlanLabel(plan)}
                            </Text>
                            <Text className="text-xs text-gray-400 mt-0.5">
                              {formatPlanLabel(plan)} · {plan.days?.length ?? 0}{" "}
                              day
                              {(plan.days?.length ?? 0) !== 1 ? "s" : ""}
                            </Text>
                            <View className="flex-row items-center mt-2">
                              {isActive ? (
                                <View className="px-2 py-1 rounded-full bg-[#194132]">
                                  <Text className="text-[11px] font-semibold text-white">
                                    Active
                                  </Text>
                                </View>
                              ) : null}
                              {hasEnded ? (
                                <View className="px-2 py-1 rounded-full bg-amber-100 ml-2">
                                  <Text className="text-[11px] font-semibold text-amber-700">
                                    Needs new date
                                  </Text>
                                </View>
                              ) : null}
                            </View>
                          </View>
                        </TouchableOpacity>
                        <View className="flex-row items-center px-4 pb-4">
                          <TouchableOpacity
                            className="w-9 h-9 rounded-full bg-white border border-gray-200 items-center justify-center mr-2"
                            disabled={isReusing}
                            onPress={() => openReusePicker(plan.id)}
                          >
                            {isReusing && reusePlanId === plan.id ? (
                              <ActivityIndicator size="small" color="#194132" />
                            ) : (
                              <Ionicons
                                name="repeat-outline"
                                size={18}
                                color="#194132"
                              />
                            )}
                          </TouchableOpacity>
                          <TouchableOpacity
                            className="w-9 h-9 rounded-full bg-white border border-gray-200 items-center justify-center mr-2"
                            onPress={() => {
                              closeDrawer();
                              openPlanForEditing(plan);
                            }}
                          >
                            <Ionicons
                              name="create-outline"
                              size={18}
                              color="#194132"
                            />
                          </TouchableOpacity>
                          <TouchableOpacity
                            className="w-9 h-9 rounded-full bg-white border border-red-100 items-center justify-center"
                            disabled={deletingPlanId === plan.id}
                            onPress={() => confirmDeletePlan(plan)}
                          >
                            {deletingPlanId === plan.id ? (
                              <ActivityIndicator size="small" color="#ef4444" />
                            ) : (
                              <Ionicons
                                name="trash-outline"
                                size={18}
                                color="#ef4444"
                              />
                            )}
                          </TouchableOpacity>
                        </View>
                        {isSelected ? (
                          <View className="px-4 pb-4">
                            <View className="h-px bg-[#dbe9e3] mb-3" />
                            <Text className="text-xs text-[#4b635a]">
                              {hasEnded
                                ? "This plan has ended. Choose it below to reuse it with a new date."
                                : isActive
                                  ? "This plan is already active."
                                  : "This plan is still within its saved date range and can be activated right away."}
                            </Text>
                          </View>
                        ) : null}
                      </View>
                    );
                  })
                )}
              </ScrollView>

              {/* Bottom buttons */}
              <View
                className="px-4 pt-3 gap-3"
                style={{ paddingBottom: Platform.OS === "ios" ? 36 : 20 }}
              >
                {selectedDrawerPlan ? (
                  <TouchableOpacity
                    className={`flex-row items-center justify-center rounded-2xl py-3 ${
                      currentMealPlan?.id === selectedDrawerPlan!.id
                        ? "bg-[#d9e9e2]"
                        : "bg-[#194132]"
                    }`}
                    onPress={activateSelectedPlan}
                    disabled={currentMealPlan?.id === selectedDrawerPlan!.id}
                  >
                    <Ionicons
                      name={
                        currentMealPlan?.id === selectedDrawerPlan!.id
                          ? "checkmark-circle-outline"
                          : isPlanEnded(selectedDrawerPlan!)
                            ? "repeat-outline"
                            : "play-circle-outline"
                      }
                      size={18}
                      color={
                        currentMealPlan?.id === selectedDrawerPlan!.id
                          ? "#194132"
                          : "#fff"
                      }
                    />
                    <Text
                      className={`font-semibold ml-2 ${
                        currentMealPlan?.id === selectedDrawerPlan!.id
                          ? "text-[#194132]"
                          : "text-white"
                      }`}
                    >
                      {currentMealPlan?.id === selectedDrawerPlan!.id
                        ? "This Plan Is Active"
                        : isPlanEnded(selectedDrawerPlan!)
                          ? "Use This Plan"
                          : "Activate This Plan"}
                    </Text>
                  </TouchableOpacity>
                ) : null}
                <TouchableOpacity
                  className="flex-row items-center justify-center border-2 border-[#194132] rounded-2xl py-3"
                  onPress={() => {
                    closeDrawer();
                    openPlanner();
                  }}
                >
                  <Ionicons name="add" size={18} color="#194132" />
                  <Text className="text-[#194132] font-semibold ml-1">
                    Add Meal Plan
                  </Text>
                </TouchableOpacity>
              </View>
            </SafeAreaView>
          </Animated.View>
        </View>
      </Modal>
    );
  };

  // ─── Recipe card for Meals Selection ─────────────────────────

  const renderRecipeCard = (recipe: Recipe, isVertical?: boolean) => {
    const isSelected = selectedRecipes.includes(recipe.id);
    const totalTime = getRecipeTotalTime(recipe);
    const mealTypes = recipe.meal_type ?? recipe.mealType ?? [];
    const courseTypes = recipe.course_type ?? [];
    const foodCategories = recipe.food_category ?? [];

    if (isVertical) {
      const tags = getMealSelectionTags(recipe).slice(0, 4);
      const theme =
        MEAL_SELECTION_CARD_THEMES[
          Math.abs(
            recipe.title
              .split("")
              .reduce((sum, char) => sum + char.charCodeAt(0), 0),
          ) % MEAL_SELECTION_CARD_THEMES.length
        ];

      return (
        <View
          key={recipe.id}
          className="mx-4 mb-4 overflow-hidden rounded-3xl border bg-white dark:bg-[#1c1c1e]"
          style={{
            borderColor: "#dfe6e3",
            shadowColor: "#000",
            shadowOffset: { width: 0, height: 6 },
            shadowOpacity: 0.06,
            shadowRadius: 12,
            elevation: 3,
          }}
        >
          <TouchableOpacity
            activeOpacity={0.9}
            onPress={() => setDetailRecipe(recipe)}
          >
            <View
              className="relative h-40 items-center justify-center"
              style={{ backgroundColor: theme.background }}
            >
              {recipe.food_image ? (
                <Image
                  source={{ uri: recipe.food_image }}
                  className="w-full h-full"
                  resizeMode="cover"
                />
              ) : (
                <View className="items-center px-6">
                  <View
                    className="w-14 h-14 rounded-full items-center justify-center"
                    style={{ backgroundColor: "rgba(255,255,255,0.72)" }}
                  >
                    <Ionicons
                      name="restaurant-outline"
                      size={28}
                      color={theme.accent}
                    />
                  </View>
                  <Text
                    className="mt-3 text-xs font-medium text-center"
                    style={{ color: theme.title }}
                  >
                    {recipe.title}
                  </Text>
                </View>
              )}

              {isSelected && (
                <View
                  accessibilityLabel="In your picks"
                  style={{
                    position: "absolute",
                    top: 10,
                    right: 10,
                    width: 32,
                    height: 32,
                    borderRadius: 16,
                    backgroundColor: "rgba(17,17,17,0.85)",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <MaterialIcons name="event-available" size={18} color="#fff" />
                </View>
              )}
            </View>
          </TouchableOpacity>

          <View className="px-4 pt-4">
            <View className="flex-row items-start justify-between mb-2">
              <Text
                className="flex-1 text-[17px] font-semibold text-[#1f2937] dark:text-[#f2f2f7] pr-3"
                numberOfLines={2}
              >
                {recipe.title}
              </Text>
              <View className="flex-row items-center pt-0.5">
                <Ionicons name="time-outline" size={13} color={theme.textMuted} />
                <Text className="ml-1 text-xs text-gray-500 dark:text-[#8e8e93]">{totalTime} mins</Text>
              </View>
            </View>

            <View className="flex-row flex-wrap mb-3" style={{ gap: 6 }}>
              {tags.map((tag, index) => {
                const variants = [
                  { backgroundColor: "#FAEEDA", color: "#633806" },
                  { backgroundColor: "#E6F1FB", color: "#0C447C" },
                  { backgroundColor: "#EAF3DE", color: "#27500A" },
                  { backgroundColor: "#E1F5EE", color: "#085041" },
                ];
                const variant = variants[index % variants.length];
                return (
                  <View
                    key={`${recipe.id}-tag-${index}`}
                    className="rounded-xl px-2.5 py-1"
                    style={{ backgroundColor: variant.backgroundColor }}
                  >
                    <Text className="text-[10px] font-semibold" style={{ color: variant.color }}>
                      {tag}
                    </Text>
                  </View>
                );
              })}
            </View>

            <Text className="text-sm leading-6 text-gray-500 dark:text-[#8e8e93] mb-3">
              {getRecipePreview(recipe)}
            </Text>
          </View>

          <View className="flex-row border-t" style={{ borderTopColor: theme.border }}>
            <TouchableOpacity
              className="flex-1 flex-row items-center justify-center py-3.5"
              style={{ borderRightWidth: 1, borderRightColor: theme.border }}
              onPress={() => setDetailRecipe(recipe)}
              activeOpacity={0.85}
            >
              <Ionicons name="eye-outline" size={15} color="#1D9E75" />
              <Text className="ml-2 text-sm font-semibold text-[#0F6E56]">
                View full dish
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              className="flex-1 flex-row items-center justify-center py-3.5 bg-white dark:bg-[#1c1c1e]"
              onPress={() => toggleRecipeSelection(recipe.id)}
              activeOpacity={0.85}
              accessibilityLabel={isSelected ? `Remove ${recipe.title} from your picks` : `Add ${recipe.title} to plan`}
            >
              <Ionicons
                name={isSelected ? "close" : "add"}
                size={16}
                color={isSelected ? "#dc2626" : "#194132"}
              />
              <Text className="ml-2 text-sm font-semibold" style={{ color: isSelected ? "#dc2626" : "#194132" }}>
                {isSelected ? "Remove" : "Add to plan"}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      );
    }

    return (
      <TouchableOpacity
        key={recipe.id}
        className="mr-4"
        style={{ width: 185 }}
        onPress={() => toggleRecipeSelection(recipe.id)}
        activeOpacity={0.8}
      >
        <View
          className={`rounded-2xl overflow-hidden border-2 ${
            isSelected ? "border-amber-500" : "border-gray-100"
          }`}
        >
          <View className="h-40 bg-gray-200">
            {recipe.food_image ? (
              <Image
                source={{ uri: recipe.food_image }}
                className="w-full h-full"
                resizeMode="cover"
              />
            ) : (
              <View className="w-full h-full items-center justify-center bg-gray-100">
                <Ionicons name="restaurant-outline" size={36} color="#d1d5db" />
              </View>
            )}

            <View className="absolute top-2 right-2">
              {isSelected ? (
                <View className="w-7 h-7 rounded-full bg-amber-500 items-center justify-center">
                  <Ionicons name="checkmark" size={18} color="#fff" />
                </View>
              ) : (
                <View className="w-7 h-7 rounded-full bg-white/80 border border-gray-300 items-center justify-center">
                  <Ionicons name="add" size={16} color="#9ca3af" />
                </View>
              )}
            </View>
          </View>

          <View className="px-3 pt-2.5 pb-2">
            <Text
              className="text-sm font-semibold text-gray-800 dark:text-[#f2f2f7]"
              numberOfLines={1}
            >
              {recipe.title}
            </Text>
            <View className="flex-row items-center mt-1 mb-1.5">
              <Ionicons name="time-outline" size={13} color="#f59e0b" />
              <Text className="text-xs text-gray-400 dark:text-[#8e8e93] ml-1">
                {totalTime} mins
              </Text>
            </View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 4 }}
            >
              {mealTypes.slice(0, 1).map((t, i) => (
                <View
                  key={`mt-${i}`}
                  className="bg-amber-100 rounded-full px-2 py-0.5"
                >
                  <Text className="text-[9px] font-semibold text-amber-700">
                    {t}
                  </Text>
                </View>
              ))}
              {courseTypes.slice(0, 1).map((t, i) => (
                <View
                  key={`ct-${i}`}
                  className="bg-blue-50 rounded-full px-2 py-0.5"
                >
                  <Text className="text-[9px] font-semibold text-blue-600">
                    {t}
                  </Text>
                </View>
              ))}
              {foodCategories.slice(0, 1).map((t, i) => (
                <View
                  key={`fc-${i}`}
                  className="bg-emerald-50 rounded-full px-2 py-0.5"
                >
                  <Text className="text-[9px] font-semibold text-emerald-700">
                    {t}
                  </Text>
                </View>
              ))}
            </ScrollView>
          </View>
        </View>
      </TouchableOpacity>
    );
  };

  // ─── Planner Modal: Config Step ──────────────────────────────

  const allMealTypes = [...DEFAULT_MEAL_TYPES, ...customMealTypes];

  const renderConfigStep = () => (
    <MealPlanPlannerScreen
      editingPlanId={editingPlanId}
      closePlanner={closePlanner}
      planTitle={planTitle}
      setPlanTitle={setPlanTitle}
      startDate={startDate}
      endDate={endDate}
      showStartPicker={showStartPicker}
      showEndPicker={showEndPicker}
      setShowStartPicker={setShowStartPicker}
      setShowEndPicker={setShowEndPicker}
      setStartDate={setStartDate}
      setEndDate={setEndDate}
      allMealTypes={allMealTypes}
      selectedMealTypes={selectedMealTypes}
      defaultMealTypes={DEFAULT_MEAL_TYPES}
      getMealIcon={getMealIcon}
      toggleMealType={toggleMealType}
      removeCustomMealType={removeCustomMealType}
      showAddMealType={showAddMealType}
      setShowAddMealType={setShowAddMealType}
      newMealTypeInput={newMealTypeInput}
      setNewMealTypeInput={setNewMealTypeInput}
      addCustomMealType={addCustomMealType}
      usePantry={usePantry}
      setUsePantry={setUsePantry}
      useAI={useAI}
      setUseAI={setUseAI}
      handleNext={handleNext}
    />
  );
  const renderAssignStep = () => {
    const openBrowseMeal = (dateKey: string, mealTypeLabel: string, replaceSlotIdx?: number) => {
      if (replaceSlotIdx !== undefined) {
        openMealSelection(dateKey, replaceSlotIdx);
        return;
      }

      const matchingIndex = mealAssignments[dateKey]?.findIndex(
        (slot) => slot.label === mealTypeLabel && !slot.recipe,
      );

      if (typeof matchingIndex === "number" && matchingIndex >= 0) {
        openMealSelection(dateKey, matchingIndex);
        return;
      }

      setMealAssignments((prev) => {
        const nextSlots = [
          ...(prev[dateKey] || []),
          {
            label: mealTypeLabel,
            isDefault: false,
            recipe: null,
            recipeId: null,
            recipeImage: null,
            recipeTime: null,
          },
        ];
        return { ...prev, [dateKey]: nextSlots };
      });

      const nextIndex = mealAssignments[dateKey]?.length ?? 0;
      openMealSelection(dateKey, nextIndex);
    };

    return (
      <MealPlanAssignMealsScreen
        mealAssignments={mealAssignments}
        startDate={startDate}
        endDate={endDate}
        getMealIcon={getMealIcon}
        onBack={() => setPlannerStep("config")}
        onOpenCopyModal={(dateKey) => {
          setCopySourceDate(dateKey);
          setCopyTargetDates(new Set());
          setShowCopyModal(true);
        }}
        removeMealTypeGroup={removeMealTypeGroup}
        clearOrRemoveSlot={clearOrRemoveSlot}
        copySlot={copySlot}
        moveSlotInGroup={moveSlotInGroup}
        openBrowseMeal={openBrowseMeal}
        addMealSlotToDay={addMealSlotToDay}
        handleSaveMealPlan={handleSaveMealPlan}
        isSaving={isSaving}
      />
    );
    const sortedDates = Object.keys(mealAssignments).sort();

    return (
      <View className="flex-1">
        {/* Header */}
        <View className="px-6 pt-4 pb-2">
          <View className="flex-row items-center">
            <TouchableOpacity
              className="w-8"
              onPress={() => setPlannerStep("config")}
            >
              <Ionicons name="chevron-back" size={24} color="#374151" />
            </TouchableOpacity>
            <View className="flex-1 items-center">
              <Text className="text-3xl font-extrabold text-gray-900">
                Assign Meals
              </Text>
            </View>
            <View className="w-8" />
          </View>
          <Text className="text-center text-sm text-gray-400 mt-1 mb-3">
            {format(startDate, "MMM d")} – {format(endDate, "MMM d, yyyy")}
          </Text>
        </View>

        {/* Info banner */}
        <View className="mx-6 mb-4 bg-primary-50 border border-primary-100 rounded-2xl p-3 flex-row items-center">
          <Ionicons
            name="information-circle-outline"
            size={18}
            color="#194132"
          />
          <Text className="text-xs text-primary-800 ml-2 flex-1">
            Tap a slot to pick a dish. Use the trash icon to remove a meal type
            from a day.
          </Text>
        </View>

        {/* Days list */}
        <ScrollView
          className="flex-1 px-6"
          contentContainerStyle={{ paddingBottom: 24 }}
          showsVerticalScrollIndicator={false}
        >
          {sortedDates.map((dateKey) => {
            const date = new Date(dateKey + "T00:00:00");
            const slots = mealAssignments[dateKey];

            // Group by label
            const groups: {
              label: string;
              entries: { slot: MealSlot; idx: number }[];
            }[] = [];
            slots.forEach((slot, idx) => {
              const g = groups.find((g) => g.label === slot.label);
              if (g) g.entries.push({ slot, idx });
              else groups.push({ label: slot.label, entries: [{ slot, idx }] });
            });

            return (
              <View key={dateKey} className="mb-5">
                {/* Day header */}
                <View className="bg-primary-700 rounded-t-2xl px-4 py-3 flex-row items-center">
                  <View className="flex-1">
                    <Text className="text-white font-extrabold text-base">
                      {format(date, "EEEE")}
                    </Text>
                    <Text className="text-primary-200 text-xs mt-0.5">
                      {format(date, "MMM d, yyyy")}
                    </Text>
                  </View>
                  <TouchableOpacity
                    className="flex-row items-center rounded-xl px-3 py-1.5"
                    style={{ backgroundColor: "rgba(255,255,255,0.2)" }}
                    onPress={() => {
                      setCopySourceDate(dateKey);
                      setCopyTargetDates(new Set());
                      setShowCopyModal(true);
                    }}
                  >
                    <Ionicons name="copy-outline" size={14} color="#fff" />
                    <Text className="text-white text-xs font-semibold ml-1">
                      Copy day
                    </Text>
                  </TouchableOpacity>
                </View>

                {/* Meal type groups */}
                <View className="rounded-b-2xl border border-gray-100 overflow-hidden" style={{ backgroundColor: "#f7fbf9" }}>
                  {groups.map((group, gIdx) => {
                    const icon = getMealIcon(group.label);
                    return (
                      <View
                        key={group.label}
                        className={
                          gIdx < groups.length - 1
                            ? "border-b border-[#d4ece5]"
                            : ""
                        }
                      >
                        {/* Meal type label row */}
                        <View className="flex-row items-center px-4 pt-3 pb-1">
                          <View className="w-6 h-6 items-center justify-center mr-2">
                            <Ionicons name={icon} size={13} color="#194132" />
                          </View>
                          <Text className="text-sm font-bold text-gray-700 flex-1">
                            {group.label}
                          </Text>
                          <TouchableOpacity
                            onPress={() =>
                              removeMealTypeGroup(dateKey, group.label)
                            }
                            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                          >
                            <Ionicons
                              name="trash-outline"
                              size={15}
                              color="#ef4444"
                            />
                          </TouchableOpacity>
                        </View>

                        {/* Recipe slots — filled first, then one empty at bottom */}
                        {(() => {
                          const filledEntries = group.entries.filter(
                            (e) => e.slot.recipe,
                          );
                          const emptyEntry = group.entries.find(
                            (e) => !e.slot.recipe,
                          );
                          return (
                            <>
                              {filledEntries.map(
                                ({ slot, idx }, posInFilled) => (
                                  <View
                                    key={`${dateKey}-${group.label}-${idx}`}
                                    className="px-4 pb-3"
                                  >
                                    <View className="flex-row items-center bg-gray-50 rounded-2xl p-3">
                                      <View className="w-14 h-14 rounded-xl overflow-hidden bg-gray-200 mr-3">
                                        {slot.recipeImage ? (
                                          <Image
                                            source={{ uri: slot.recipeImage }}
                                            className="w-full h-full"
                                            resizeMode="cover"
                                          />
                                        ) : (
                                          <View className="w-full h-full items-center justify-center">
                                            <Ionicons
                                              name="restaurant-outline"
                                              size={22}
                                              color="#d1d5db"
                                            />
                                          </View>
                                        )}
                                      </View>
                                      <View className="flex-1">
                                        <Text
                                          className="text-sm font-semibold text-gray-800"
                                          numberOfLines={1}
                                        >
                                          {slot.recipe}
                                        </Text>
                                        <View className="flex-row items-center mt-1">
                                          <Ionicons
                                            name="time-outline"
                                            size={12}
                                            color="#9ca3af"
                                          />
                                          <Text className="text-xs text-gray-400 ml-1">
                                            {slot.recipeTime || 30} mins
                                          </Text>
                                        </View>
                                      </View>
                                      <TouchableOpacity
                                        onPress={() =>
                                          clearOrRemoveSlot(dateKey, idx)
                                        }
                                        hitSlop={{
                                          top: 8,
                                          bottom: 8,
                                          left: 8,
                                          right: 8,
                                        }}
                                      >
                                        <Ionicons
                                          name="close-circle"
                                          size={20}
                                          color="#d1d5db"
                                        />
                                      </TouchableOpacity>
                                      {filledEntries.length > 1 && (
                                        <View
                                          className="ml-2"
                                          style={{ gap: 2 }}
                                        >
                                          <TouchableOpacity
                                            onPress={() =>
                                              moveSlotInGroup(
                                                dateKey,
                                                idx,
                                                "up",
                                              )
                                            }
                                            disabled={posInFilled === 0}
                                            hitSlop={{
                                              top: 6,
                                              bottom: 6,
                                              left: 6,
                                              right: 6,
                                            }}
                                          >
                                            <Ionicons
                                              name="chevron-up"
                                              size={16}
                                              color={
                                                posInFilled === 0
                                                  ? "#e5e7eb"
                                                  : "#9ca3af"
                                              }
                                            />
                                          </TouchableOpacity>
                                          <TouchableOpacity
                                            onPress={() =>
                                              moveSlotInGroup(
                                                dateKey,
                                                idx,
                                                "down",
                                              )
                                            }
                                            disabled={
                                              posInFilled ===
                                              filledEntries.length - 1
                                            }
                                            hitSlop={{
                                              top: 6,
                                              bottom: 6,
                                              left: 6,
                                              right: 6,
                                            }}
                                          >
                                            <Ionicons
                                              name="chevron-down"
                                              size={16}
                                              color={
                                                posInFilled ===
                                                filledEntries.length - 1
                                                  ? "#e5e7eb"
                                                  : "#9ca3af"
                                              }
                                            />
                                          </TouchableOpacity>
                                        </View>
                                      )}
                                    </View>
                                  </View>
                                ),
                              )}

                              {/* Tap to add dish — always at bottom */}
                              <View className="px-4 pb-3">
                                <TouchableOpacity
                                  className="flex-row items-center bg-gray-50 rounded-2xl px-3 py-3"
                                  onPress={() => {
                                    if (emptyEntry) {
                                      openMealSelection(
                                        dateKey,
                                        emptyEntry.idx,
                                      );
                                    } else {
                                      const newIdx = slots.length;
                                      setMealAssignments((prev) => ({
                                        ...prev,
                                        [dateKey]: [
                                          ...prev[dateKey],
                                          {
                                            label: group.label,
                                            isDefault: false,
                                            recipe: null,
                                            recipeId: null,
                                            recipeImage: null,
                                            recipeTime: null,
                                          },
                                        ],
                                      }));
                                      openMealSelection(dateKey, newIdx);
                                    }
                                  }}
                                >
                                  <Ionicons
                                    name="add-circle-outline"
                                    size={18}
                                    color="#9ca3af"
                                  />
                                  <Text className="flex-1 ml-2 text-sm text-gray-400">
                                    Tap to add dish
                                  </Text>
                                </TouchableOpacity>
                              </View>
                            </>
                          );
                        })()}
                      </View>
                    );
                  })}

                  {/* Add meal type to this day */}
                  <TouchableOpacity
                    className="flex-row items-center justify-center px-4 py-3 border-t border-gray-100"
                    onPress={() => addMealSlotToDay(dateKey)}
                  >
                    <View className="w-6 h-6 rounded-full bg-primary-50 border border-primary-200 items-center justify-center mr-2">
                      <Ionicons name="add" size={14} color="#194132" />
                    </View>
                    <Text className="text-sm text-primary-700 font-medium">
                      Add meal type
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            );
          })}
        </ScrollView>

        {/* Save button */}
        <View className="px-6 pb-8 pt-3 bg-white border-t border-gray-100">
          <TouchableOpacity
            className={`rounded-2xl py-4 items-center ${isSaving ? "bg-amber-300" : "bg-amber-500"}`}
            onPress={handleSaveMealPlan}
            disabled={isSaving}
          >
            {isSaving ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text className="text-white text-base font-bold">
                {editingPlanId ? "Save Meals" : "Save Meal Plan"}
              </Text>
            )}
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  // ─── Meals Selection Modal ───────────────────────────────────

  const selectedRecipeObjects = recipes.filter((r) =>
    selectedRecipes.includes(r.id),
  );

  const renderMealsSelectionModal = () => (
    <SheetModal
      visible={showMealSelection}
      animationType="slide"
      onRequestClose={() => {
        if (detailRecipe) {
          setDetailRecipe(null);
          return;
        }
        if (showSelectedRecipes) {
          setShowSelectedRecipes(false);
          return;
        }
        setShowMealSelection(false);
      }}
        statusBarTranslucent
      >
        <SheetPage onBackdropPress={() => {
        if (detailRecipe) {
          setDetailRecipe(null);
          return;
        }
        if (showSelectedRecipes) {
          setShowSelectedRecipes(false);
          return;
        }
        setShowMealSelection(false);
      }}>
      <View
        className="flex-1 bg-white dark:bg-[#0f0f0f]"
        style={{ paddingTop: 8 }}
      >
        {detailRecipe ? (
          <MealPlanDishDetailScreen
            recipe={detailRecipe}
            isSelected={selectedRecipes.includes(detailRecipe.id)}
            onBack={() => setDetailRecipe(null)}
            onToggleSelect={() => toggleRecipeSelection(detailRecipe.id)}
            onCookNow={openCookNowFromMealSelection}
          />
        ) : showSelectedRecipes ? (
          <MealPlanSelectedDishesScreen
            recipes={selectedRecipeObjects}
            onBack={() => setShowSelectedRecipes(false)}
            onRemove={toggleRecipeSelection}
            onConfirm={confirmMealSelection}
          />
        ) : (
          <MealPlanBrowseMealsScreen
            selectionToastMessage={selectionToastMessage}
            selectionToastAnim={selectionToastAnim}
            onBack={() => setShowMealSelection(false)}
            onOpenSelected={() => setShowSelectedRecipes(true)}
            selectedCount={selectedRecipes.length}
            searchQuery={searchQuery}
            setSearchQuery={setSearchQuery}
            allFilterTags={allFilterTags}
            activeCuisineFilter={activeCuisineFilter}
            setActiveCuisineFilter={setActiveCuisineFilter}
            recipesLoading={recipesLoading}
            usePantry={usePantry}
            displayedRecipes={displayedRecipes}
            recipesRefreshing={recipesRefreshing}
            refreshRecipes={async () => {
              setRecipesRefreshing(true);
              if (usePantry) {
                await fetchAISuggestions(
                  selectionTarget
                    ? mealAssignments[selectionTarget.dateKey]?.[selectionTarget.slotIndex]?.label
                    : undefined,
                );
              } else {
                await fetchBrowseRecipes(searchQuery.trim() || undefined);
              }
              setRecipesRefreshing(false);
            }}
            renderRecipeCard={renderRecipeCard}
            onConfirmSelection={confirmMealSelection}
          />
        )}
      </View>
        </SheetPage>
      </SheetModal>
  );
  return (
    <SafeAreaView className="flex-1 bg-white dark:bg-[#0f0f0f]" edges={["top"]}>
      {/* Header — same layout as the Pantry tab */}
      <View className="px-5 pt-2 pb-3">
        <View className="flex-row items-center justify-between mb-3">
          <View style={{ flex: 1, paddingRight: 12 }}>
            <Text style={{ fontSize: 26, fontWeight: "800", color: "#194132" }} numberOfLines={1}>
              {MAIN_TABS[mainTabIndex].title}
            </Text>
            {mainTab === "schedule" && !!currentMealPlan?.title && (
              <Text style={{ fontSize: 12.5, color: "#5f7f73", fontWeight: "600", marginTop: 1 }} numberOfLines={1}>
                Current plan · {currentMealPlan.title}
              </Text>
            )}
          </View>
          <TouchableOpacity
            onPress={() => navigation.navigate("MealPlanCalendar")}
            accessibilityLabel="Calendar"
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons name="calendar-outline" size={24} color="#111111" />
          </TouchableOpacity>
        </View>
        {/* Browse recipes — results open right here, under the search bar */}
        <View className="flex-row items-center gap-3">
          <View className="flex-1 flex-row items-center bg-gray-100 dark:bg-[#2c2c2e] rounded-xl px-3 h-11">
            <Ionicons name="search-outline" size={18} color="#9ca3af" />
            <TextInput
              ref={browseInputRef}
              className="flex-1 ml-2 text-sm text-gray-800 dark:text-[#f2f2f7]"
              placeholder="Browse recipes"
              placeholderTextColor="#9ca3af"
              value={browseQuery}
              onChangeText={setBrowseQuery}
              onFocus={() => !browseOpen && setBrowse(true)}
              returnKeyType="search"
            />
            {!!browseQuery && (
              <TouchableOpacity
                onPress={() => setBrowseQuery("")}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityLabel="Clear search"
              >
                <Ionicons name="close-circle" size={18} color="#9ca3af" />
              </TouchableOpacity>
            )}
          </View>
          {browseOpen && (
            <TouchableOpacity onPress={() => setBrowse(false)} accessibilityLabel="Close browse">
              <Text style={{ fontSize: 14, fontWeight: "700", color: "#194132" }}>Cancel</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      {browseOpen ? (
        <Animated.View
          style={{
            flex: 1,
            opacity: browseAnim,
            transform: [{ translateY: browseAnim.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }],
          }}
        >
          <BrowseRecipeScreen
            embedded
            query={browseQuery}
            onClose={() => setBrowse(false)}
            onAdded={(dateKey) => {
              // Show the day the dishes were added to.
              setBrowse(false);
              if (mainTab !== "schedule") switchMainTab("schedule");
              setSelectedDate(parseISO(dateKey));
            }}
          />
        </Animated.View>
      ) : (
      <Animated.View
        style={{
          flex: 1,
          opacity: browseAnim.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }),
        }}
      >

      {/* Tab switcher — same brand element as the Pantry tab */}
      <View
        className="mx-5 rounded-2xl overflow-hidden mb-3 mt-1"
        style={{ backgroundColor: "#9CB5A5" }}
        onLayout={(e) => setMainTabBarWidth(e.nativeEvent.layout.width)}
      >
        {mainTabBarWidth > 0 && (
          <Animated.View
            style={{
              position: "absolute",
              top: 0,
              bottom: 0,
              width: mainTabWidth,
              borderRadius: 15,
              backgroundColor: "#2D5A45",
              transform: [{ translateX: mainTabSlide }],
            }}
          />
        )}
        <View className="flex-row">
          {MAIN_TABS.map((tab) => (
            <TouchableOpacity
              key={tab.key}
              className="flex-1 py-3 items-center"
              activeOpacity={0.7}
              onPress={() => switchMainTab(tab.key)}
              accessibilityRole="tab"
              accessibilityState={{ selected: mainTab === tab.key }}
            >
              <Text className="text-sm font-semibold text-white">{tab.label}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {/* Tab content — fades and slides in on tab change */}
      <Animated.View
        style={{
          flex: 1,
          opacity: mainContentAnim,
          transform: [
            {
              translateX: mainContentAnim.interpolate({
                inputRange: [0, 1],
                outputRange: [24 * mainSlideDir.current, 0],
              }),
            },
          ],
        }}
      >
        {mainTab === "schedule" && (
          <>
            {/* Week Calendar */}
            <View className="px-4 pt-1 pb-2">
              <WeekCalendar
                selectedDate={selectedDate}
                onSelectDate={setSelectedDate}
                markedDates={markedDates}
              />
            </View>

            {/* Content */}
            <ScrollView
              contentContainerStyle={{
                padding: 16,
                paddingBottom: 120,
                flexGrow: 1,
              }}
              refreshControl={
                <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
              }
            >
              {viewMode === "today" ? renderTodayView() : renderWeeklyView()}
            </ScrollView>
          </>
        )}
        {mainTab === "foodlog" && (
          <FoodLogScreen
            key={foodLogDate ?? "today"}
            embedded
            initialDate={foodLogDate}
            pendingMeal={pendingFoodLogMeal}
            newLabelRequest={newLabelRequest}
            onPendingHandled={() => setPendingFoodLogMeal(null)}
          />
        )}
        {mainTab === "plans" && (
          <MealPlanPlansScreen
            embedded
            // Stay on the Plans tab; the planner opens over it.
            onCreate={() => openPlanner()}
          />
        )}
      </Animated.View>
      </Animated.View>
      )}

      {/* ─── Config Step: Full Screen Modal ────────────────────── */}
      <SheetModal
        visible={showPlanner && plannerStep === "config"}
        animationType="slide"
        onRequestClose={closePlanner}
        statusBarTranslucent
      >
        <SheetPage onBackdropPress={closePlanner}>
        <SafeAreaView className="flex-1 bg-white" edges={[]}>
          <KeyboardAvoidingView
            behavior={Platform.OS === "ios" ? "padding" : "height"}
            className="flex-1"
          >
            {renderConfigStep()}
          </KeyboardAvoidingView>
        </SafeAreaView>
        </SheetPage>
      </SheetModal>

      {/* ─── Assign Step: Full Screen Modal ────────────────────── */}
      <SheetModal
        visible={showPlanner && plannerStep === "assign"}
        animationType="slide"
        onRequestClose={() => setPlannerStep("config")}
        statusBarTranslucent
      >
        <SheetPage onBackdropPress={() => setPlannerStep("config")}>
        <SafeAreaView className="flex-1 bg-white" edges={["bottom"]}>
          {renderAssignStep()}
        </SafeAreaView>
        </SheetPage>
      </SheetModal>

      {/* ─── Copy Day Modal ────────────────────────────────────── */}
      <Modal
        visible={showFinishDayModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowFinishDayModal(false)}
      >
        <TouchableOpacity
          activeOpacity={1}
          onPress={() => setShowFinishDayModal(false)}
          className="flex-1 justify-center items-center px-6"
          style={{ backgroundColor: "rgba(0,0,0,0.65)" }}
        >
          <TouchableOpacity
            activeOpacity={1}
            className="w-full bg-white dark:bg-[#1c1c1e] rounded-3xl p-6"
            style={{ maxWidth: 380 }}
          >
            <Text className="text-lg font-extrabold text-gray-900 dark:text-[#f2f2f7] mb-1">
              Finish day
            </Text>
            <Text className="text-sm text-gray-500 dark:text-[#8e8e93] mb-5">
              {(() => {
                const groups = todayMeals ? buildMealGroups(todayMeals) : [];
                const total = groups.reduce((sum, group) => sum + group.recipes.length, 0);
                const cooked = groups.reduce(
                  (sum, group) =>
                    sum +
                    group.recipes.filter((recipe) => {
                      const recipeIdentifier = getRecipeIdentifier(recipe);
                      return recipeIdentifier ? cookedMeals.has(recipeIdentifier) : false;
                    }).length,
                  0,
                );
                const uncooked = Math.max(total - cooked, 0);

                if (uncooked > 0) {
                  return `Are you sure? You still have ${uncooked} uncooked dish${
                    uncooked === 1 ? "" : "es"
                  } in this day plan.`;
                }

                return "Confirm that you want to complete this day.";
              })()}
            </Text>
            <View className="flex-row" style={{ gap: 10 }}>
              <TouchableOpacity
                className="flex-1 bg-gray-100 dark:bg-[#2c2c2e] rounded-2xl py-3 items-center"
                onPress={() => setShowFinishDayModal(false)}
              >
                <Text className="text-sm font-semibold text-gray-600 dark:text-[#ebebf5]">Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                className="flex-1 bg-[#194132] rounded-2xl py-3 items-center"
                onPress={confirmFinishDay}
              >
                <Text className="text-sm font-bold text-white">Confirm</Text>
              </TouchableOpacity>
            </View>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

      <Modal
        visible={showCopyModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowCopyModal(false)}
      >
        <TouchableOpacity
          activeOpacity={1}
          onPress={() => setShowCopyModal(false)}
          className="flex-1 justify-center items-center px-6"
          style={{ backgroundColor: "rgba(0,0,0,0.65)" }}
        >
          <TouchableOpacity
            activeOpacity={1}
            className="bg-white dark:bg-[#1c1c1e] rounded-3xl p-6 w-full"
            style={{ maxWidth: 380 }}
          >
            <Text className="text-lg font-extrabold text-gray-900 dark:text-[#f2f2f7] mb-1">
              Copy Day
            </Text>
            <Text className="text-sm text-gray-400 dark:text-[#8e8e93] mb-4">
              Copy all meals from{" "}
              <Text className="font-semibold text-gray-700 dark:text-[#ebebf5]">
                {copySourceDate
                  ? format(
                      new Date(copySourceDate + "T00:00:00"),
                      "EEEE, MMM d",
                    )
                  : ""}
              </Text>{" "}
              to:
            </Text>
            <ScrollView
              style={{ maxHeight: 260 }}
              showsVerticalScrollIndicator={false}
            >
              {Object.keys(mealAssignments)
                .sort()
                .filter((d) => d !== copySourceDate)
                .map((d) => {
                  const checked = copyTargetDates.has(d);
                  return (
                    <TouchableOpacity
                      key={d}
                      className={`flex-row items-center p-3 rounded-2xl mb-2 border ${
                        checked
                          ? "border-[#194132]"
                          : "bg-gray-50 dark:bg-[#2c2c2e] border-gray-100 dark:border-[#3a3a3c]"
                      }`}
                      style={checked ? { backgroundColor: "#EEF8F5" } : undefined}
                      onPress={() => {
                        setCopyTargetDates((prev) => {
                          const next = new Set(prev);
                          checked ? next.delete(d) : next.add(d);
                          return next;
                        });
                      }}
                    >
                      <View
                        className={`w-5 h-5 rounded-full border-2 mr-3 items-center justify-center ${
                          checked
                            ? "border-[#194132]"
                            : "border-gray-300"
                        }`}
                        style={checked ? { backgroundColor: "#194132" } : undefined}
                      >
                        {checked && (
                          <Ionicons name="checkmark" size={11} color="#fff" />
                        )}
                      </View>
                      <Text
                        className={`text-sm font-semibold ${
                          checked ? "text-gray-800 dark:text-[#f2f2f7]" : "text-gray-500 dark:text-[#8e8e93]"
                        }`}
                      >
                        {format(new Date(d + "T00:00:00"), "EEEE, MMM d")}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
            </ScrollView>
            <View className="flex-row mt-4" style={{ gap: 10 }}>
              <TouchableOpacity
                className="flex-1 bg-gray-100 dark:bg-[#2c2c2e] rounded-2xl py-3 items-center"
                onPress={() => setShowCopyModal(false)}
              >
                <Text className="text-sm font-semibold text-gray-600 dark:text-[#ebebf5]">
                  Cancel
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                className={`flex-1 rounded-2xl py-3 items-center ${
                  copyTargetDates.size === 0 ? "bg-[#5f9080]" : "bg-[#194132]"
                }`}
                onPress={() =>
                  copySourceDate &&
                  copyDayMeals(copySourceDate, copyTargetDates)
                }
                disabled={copyTargetDates.size === 0}
              >
                <Text className="text-sm font-bold text-white">
                  {copyTargetDates.size > 0
                    ? `Copy to ${copyTargetDates.size} day${copyTargetDates.size !== 1 ? "s" : ""}`
                    : "Select days"}
                </Text>
              </TouchableOpacity>
            </View>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

      {/* ─── Meals Selection Modal ─────────────────────────────── */}
      {renderMealsSelectionModal()}

      {/* ─── Add Extra Meal Modal ──────────────────────────────── */}
      <Modal
        visible={showAddMealModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowAddMealModal(false)}
      >
        <TouchableOpacity
          activeOpacity={1}
          onPress={() => setShowAddMealModal(false)}
          className="flex-1 justify-center items-center"
          style={{ backgroundColor: "rgba(0,0,0,0.65)" }}
        >
          <TouchableOpacity
            activeOpacity={1}
            className="bg-white dark:bg-[#1c1c1e] rounded-2xl p-6 mx-6 w-full"
            style={{ maxWidth: 360 }}
          >
            <Text className="text-lg font-bold text-gray-800 dark:text-[#f2f2f7] mb-1">
              Add Extra Meal
            </Text>
            <Text className="text-sm text-gray-500 dark:text-[#8e8e93] mb-4">
              Name this meal slot (e.g. Midnight Snack, Pre-workout)
            </Text>
            <TextInput
              className="border border-gray-200 dark:border-[#2c2c2e] rounded-xl px-4 py-3 text-base text-gray-800 dark:text-[#f2f2f7] bg-gray-50 dark:bg-[#2c2c2e]"
              placeholder="Meal name"
              placeholderTextColor={theme.textFaint}
              value={addMealInput}
              onChangeText={(v) => setAddMealInput(sanitizeGeneralTextInput(v))}
              autoFocus
              returnKeyType="done"
              onSubmitEditing={confirmAddMealSlot}
            />
            <View className="flex-row gap-3 mt-4">
              <TouchableOpacity
                className="flex-1 py-3 rounded-xl border border-gray-200 dark:border-[#2c2c2e] items-center"
                onPress={() => setShowAddMealModal(false)}
              >
                <Text className="text-sm font-medium text-gray-600 dark:text-[#ebebf5]">
                  Cancel
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                className="flex-1 py-3 rounded-xl bg-primary-700 items-center"
                onPress={confirmAddMealSlot}
              >
                <Text className="text-sm font-medium text-white">Add</Text>
              </TouchableOpacity>
            </View>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

      {/* ─── Plan Drawer Overlay ────────────────────────────────── */}
      {renderPlanDrawer()}

      {showReuseDatePicker && Platform.OS === "android" && (
        <DateTimePicker
          value={reuseStartDate}
          mode="date"
          minimumDate={new Date()}
          display="default"
          onChange={(event, date) => {
            setShowReuseDatePicker(false);
            if (event.type === "set" && date) {
              setReuseStartDate(date);
              setShowAndroidReuseConfirm(true);
            } else {
              setShowAndroidReuseConfirm(false);
              setReusePlanId(null);
            }
          }}
        />
      )}

      <Modal
        visible={showAndroidReuseConfirm && Platform.OS === "android"}
        transparent
        animationType="fade"
        onRequestClose={() => setShowAndroidReuseConfirm(false)}
      >
        <TouchableOpacity
          activeOpacity={1}
          onPress={() => setShowAndroidReuseConfirm(false)}
          className="flex-1 justify-center items-center px-6"
          style={{ backgroundColor: "rgba(0,0,0,0.65)" }}
        >
          <TouchableOpacity
            activeOpacity={1}
            className="bg-white dark:bg-[#1c1c1e] rounded-3xl p-5 w-full"
            style={{ maxWidth: 380 }}
          >
            <Text className="text-lg font-extrabold text-gray-900 dark:text-[#f2f2f7]">
              Reuse Meal Plan
            </Text>
            <Text className="text-sm text-gray-400 dark:text-[#8e8e93] mt-1 mb-4">
              Use {format(reuseStartDate, "MMMM d, yyyy")} as the new start date?
            </Text>
            <View className="flex-row" style={{ gap: 10 }}>
              <TouchableOpacity
                className="flex-1 bg-gray-100 dark:bg-[#2c2c2e] rounded-2xl py-3 items-center"
                onPress={() => {
                  setShowAndroidReuseConfirm(false);
                  setReusePlanId(null);
                }}
                disabled={isReusing}
              >
                <Text className="text-sm font-semibold text-gray-600 dark:text-[#ebebf5]">
                  Cancel
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                className="flex-1 bg-[#194132] rounded-2xl py-3 items-center"
                onPress={() => {
                  setShowAndroidReuseConfirm(false);
                  confirmReusePlan(reuseStartDate);
                }}
                disabled={isReusing}
              >
                {isReusing ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Text className="text-sm font-bold text-white">Confirm</Text>
                )}
              </TouchableOpacity>
            </View>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

      <Modal
        visible={showReuseDatePicker && Platform.OS === "ios"}
        transparent
        animationType="fade"
        onRequestClose={closeReusePicker}
      >
        <TouchableOpacity
          activeOpacity={1}
          onPress={closeReusePicker}
          className="flex-1 justify-center items-center px-6"
          style={{ backgroundColor: "rgba(0,0,0,0.65)" }}
        >
          <TouchableOpacity
            activeOpacity={1}
            className="bg-white dark:bg-[#1c1c1e] rounded-3xl p-5 w-full"
            style={{ maxWidth: 380 }}
          >
            <Text className="text-lg font-extrabold text-gray-900 dark:text-[#f2f2f7]">
              Reuse Meal Plan
            </Text>
            <Text className="text-sm text-gray-400 dark:text-[#8e8e93] mt-1 mb-3">
              Choose the new start date.
            </Text>
            <DateTimePicker
              value={reuseStartDate}
              mode="date"
              minimumDate={new Date()}
              display="spinner"
              onChange={(_, date) => {
                if (date) setReuseStartDate(date);
              }}
            />
            <View className="flex-row mt-3" style={{ gap: 10 }}>
              <TouchableOpacity
                className="flex-1 bg-gray-100 dark:bg-[#2c2c2e] rounded-2xl py-3 items-center"
                onPress={closeReusePicker}
                disabled={isReusing}
              >
                <Text className="text-sm font-semibold text-gray-600 dark:text-[#ebebf5]">
                  Cancel
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                className="flex-1 bg-[#194132] rounded-2xl py-3 items-center"
                onPress={() => confirmReusePlan()}
                disabled={isReusing}
              >
                {isReusing ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <Text className="text-sm font-bold text-white">Reuse</Text>
                )}
              </TouchableOpacity>
            </View>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

    </SafeAreaView>
  );
};

export default MealPlanScreen;

import React, {
  useEffect,
  useState,
  useMemo,
  useRef,
  useCallback,
} from "react";
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  Image,
  Modal,
  Switch,
  Platform,
  KeyboardAvoidingView,
  TextInput,
  Alert,
  FlatList,
  ActivityIndicator,
  LayoutAnimation,
  Animated,
  Dimensions,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation, NavigationProp } from "@react-navigation/native";
import { RootStackParamList } from "../../navigation/types";
import ReAnimated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  interpolate,
  runOnJS,
} from "react-native-reanimated";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { Ionicons } from "@expo/vector-icons";
import {
  format,
  isSameDay,
  addDays,
  eachDayOfInterval,
  parseISO,
} from "date-fns";
import { useMealPlanStore } from "../../store/mealPlanStore";
import { MealPlan, MealPlanDay } from "../../api/mealPlanApi";
import { useFabStore } from "../../store/fabStore";
import { Recipe } from "../../api/recipesApi";
import ApiClient from "../../api/client";
import WeekCalendar from "@/components/WeekCalendar";
import DateTimePicker from "@react-native-community/datetimepicker";
import MealPlanDishDetailScreen from "./MealPlanDishDetailScreen";
import MealPlanSelectedDishesScreen from "./MealPlanSelectedDishesScreen";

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

const toDateKey = (date = new Date()) => format(date, "yyyy-MM-dd");

const isPlanEnded = (plan: MealPlan) => plan.endDate < toDateKey();

const MealPlanScreen = () => {
  const [selectedDate, setSelectedDate] = useState(new Date());
  const [viewMode, setViewMode] = useState<ViewMode>("today");
  const navigation = useNavigation<NavigationProp<RootStackParamList>>();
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
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null);
  const [editingOriginalStartDate, setEditingOriginalStartDate] =
    useState<Date | null>(null);

  // Meal plan list modal state
  const [showDrawer, setShowDrawer] = useState(false);
  const [selectedDrawerPlanId, setSelectedDrawerPlanId] = useState<string | null>(
    null,
  );
  const [reusePlanId, setReusePlanId] = useState<string | null>(null);
  const [reuseStartDate, setReuseStartDate] = useState(new Date());
  const [showReuseDatePicker, setShowReuseDatePicker] = useState(false);
  const drawerAnim = useRef(new Animated.Value(SCREEN_WIDTH)).current;

  // Planner title input
  const [planTitle, setPlanTitle] = useState("");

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

  // Planner modal state
  const [showPlanner, setShowPlanner] = useState(false);
  const [plannerStep, setPlannerStep] = useState<PlannerStep>("config");
  const [startDate, setStartDate] = useState<Date>(new Date());
  const [endDate, setEndDate] = useState<Date>(addDays(new Date(), 3));
  const [showStartPicker, setShowStartPicker] = useState(false);
  const [showEndPicker, setShowEndPicker] = useState(false);
  const [selectedMealTypes, setSelectedMealTypes] = useState<string[]>([
    "Breakfast",
  ]);
  const [customMealTypes, setCustomMealTypes] = useState<string[]>([]);
  const [showAddMealType, setShowAddMealType] = useState(false);
  const [newMealTypeInput, setNewMealTypeInput] = useState("");
  const [usePantry, setUsePantry] = useState(false);
  const [useAI, setUseAI] = useState(false);
  const [mealAssignments, setMealAssignments] = useState<
    Record<string, MealSlot[]>
  >({});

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
      openPlanner();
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
    setEditingPlanId(null);
    setEditingOriginalStartDate(null);
    setPlanTitle("");
    setPlannerStep("config");
    setStartDate(new Date());
    setEndDate(addDays(new Date(), 3));
    setSelectedMealTypes(["Breakfast"]);
    setCustomMealTypes([]);
    setUsePantry(false);
    setUseAI(false);
    setMealAssignments({});
    setShowAddMealType(false);
    setNewMealTypeInput("");
    setShowPlanner(true);
  };

  const closePlanner = () => {
    setShowPlanner(false);
    setEditingPlanId(null);
    setEditingOriginalStartDate(null);
  };

  const normalizeRecipes = (
    recipes: Recipe[] | Recipe | null | undefined,
  ): Recipe[] => {
    if (!recipes) return [];
    return Array.isArray(recipes) ? recipes.filter(Boolean) : [recipes];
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
    setPlannerStep("config");
    setShowPlanner(true);
  };

  const openReusePicker = (planId: string) => {
    setSelectedDrawerPlanId(planId);
    setReusePlanId(planId);
    setReuseStartDate(new Date());
    setShowReuseDatePicker(true);
  };

  const closeReusePicker = () => {
    setShowReuseDatePicker(false);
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
      Alert.alert("Error", msg);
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

    Alert.alert(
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
              Alert.alert("Error", msg);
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
      Alert.alert("Duplicate", "This meal type already exists.");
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
    if (!planTitle.trim()) {
      Alert.alert("Title Required", "Please enter a name for your meal plan.");
      return;
    }
    if (selectedMealTypes.length === 0) {
      Alert.alert("Error", "Please select at least one meal type.");
      return;
    }
    if (useAI) {
      handleCreateMealPlan();
      return;
    }

    if (editingPlanId) {
      reconcileAssignmentsForConfig();
      setPlannerStep("assign");
      return;
    }

    const days = eachDayOfInterval({ start: startDate, end: endDate });
    const assignments: Record<string, MealSlot[]> = {};
    days.forEach((day) => {
      const key = format(day, "yyyy-MM-dd");
      assignments[key] = selectedMealTypes.map((type) => ({
        label: type,
        isDefault: DEFAULT_MEAL_TYPES.includes(type),
        recipe: null,
        recipeId: null,
        recipeImage: null,
        recipeTime: null,
      }));
    });
    setMealAssignments(assignments);
    setPlannerStep("assign");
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
      Alert.alert("Title Required", "Please enter a name for your meal plan.");
      return;
    }

    // Validate: every day must have at least one filled slot
    const incompleteDays = Object.entries(mealAssignments).filter(
      ([, slots]) => !slots.some((s) => s.recipeId !== null),
    );
    if (incompleteDays.length > 0) {
      Alert.alert(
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
      Alert.alert("Error", msg);
    } finally {
      setIsSaving(false);
    }
  };

  // ─── Meals Selection ───────────────────────────────────────

  const fetchBrowseRecipes = async (search?: string) => {
    setRecipesLoading(true);
    try {
      const params: Record<string, string> = {
        limit: "600",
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

  const fetchAISuggestions = async () => {
    setRecipesLoading(true);
    try {
      const response = await ApiClient.post("/meals/suggest", {});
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
          cuisine: "Filipino",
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
      await fetchAISuggestions();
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
        setSelectionToastMessage(
          recipe?.title
            ? `${recipe.title} added to selected dishes`
            : "Dish added to selected dishes",
        );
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

  // ─── Render helpers ──────────────────────────────────────────

  const renderMealCard = (
    mealTypeLabel: string,
    recipe?: Recipe | null,
    isFirst?: boolean,
  ) => {
    if (!recipe?.title) return null;
    const cookingTime =
      recipe.cooking_time ??
      ((recipe.prepTime || 0) + (recipe.cookTime || 0) || 45);
    const mealTypeChips: string[] =
      (recipe.meal_type ?? recipe.mealType ?? []).length > 0
        ? (recipe.meal_type ?? recipe.mealType!)
        : [mealTypeLabel];
    const dietaryChips: string[] = recipe.dietary_tags ?? recipe.tags ?? [];

    return (
      <TouchableOpacity
        activeOpacity={0.85}
        className="bg-white rounded-2xl mb-3 overflow-hidden border border-gray-100"
        style={{
          height: 90,
          shadowColor: "#000",
          shadowOffset: { width: 0, height: 1 },
          shadowOpacity: 0.08,
          shadowRadius: 4,
          elevation: 2,
        }}
        onPress={() =>
          navigation.navigate("SuggestionDetail", {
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
            ingredients: (recipe.ingredients ?? []).map((i) => ({
              name: i.name,
              amount: i.amount,
              unit: i.unit,
            })),
            instructions: recipe.instructions ?? [],
          })
        }
      >
        <View className="flex-row flex-1">
          {/* Side Thumbnail */}
          <View className="w-24" style={{ height: 90 }}>
            {recipe.food_image ? (
              <Image
                source={{ uri: recipe.food_image }}
                className="w-full h-full"
                resizeMode="cover"
              />
            ) : (
              <View className="w-full h-full bg-gray-100 items-center justify-center">
                <Ionicons name="restaurant-outline" size={32} color="#d1d5db" />
              </View>
            )}
          </View>

          {/* Content */}
          <View className="flex-1 px-3 pt-3" style={{ height: 90 }}>
            {/* Title */}
            <Text
              className="text-sm font-bold text-gray-800"
              numberOfLines={2}
              style={{ lineHeight: 18 }}
            >
              {recipe.title}
            </Text>

            {/* Cooking time */}
            <View className="flex-row items-center mt-1">
              <Ionicons name="time-outline" size={11} color="#f59e0b" />
              <Text className="text-[11px] text-gray-400 ml-1">
                {cookingTime} {typeof cookingTime === "number" ? "mins" : ""}
              </Text>
            </View>

            {/* Chips: meal_type + dietary_tags */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              className="mt-1.5"
              contentContainerStyle={{ alignItems: "center", paddingRight: 8 }}
            >
              {mealTypeChips.map((tag, i) => (
                <View
                  key={`mt-${i}`}
                  className="bg-amber-100 rounded-full px-2 mr-1"
                  style={{ paddingVertical: 2 }}
                >
                  <Text className="text-[9px] font-semibold text-amber-700">
                    {tag}
                  </Text>
                </View>
              ))}
              {dietaryChips.map((tag, i) => (
                <View
                  key={`dt-${i}`}
                  className="bg-emerald-50 rounded-full px-2 mr-1"
                  style={{ paddingVertical: 2 }}
                >
                  <Text className="text-[9px] font-semibold text-emerald-700">
                    {tag}
                  </Text>
                </View>
              ))}
            </ScrollView>
          </View>
        </View>
      </TouchableOpacity>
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
        className="mb-5 rounded-2xl overflow-hidden bg-gray-50"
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
            isToday ? "bg-[#194132]" : "bg-white"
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
              isToday ? "bg-white/20" : "bg-gray-100"
            }`}
            style={{ width: 44, height: 44 }}
          >
            <Text
              className={`text-base font-bold leading-tight ${
                isToday ? "text-white" : "text-[#194132]"
              }`}
            >
              {dateNum}
            </Text>
            <Text
              className={`text-[9px] font-semibold uppercase ${
                isToday ? "text-green-200" : "text-gray-400"
              }`}
            >
              {monthAbbr}
            </Text>
          </View>

          {/* Day name + today chip */}
          <View className="flex-1">
            <View className="flex-row items-center gap-2">
              <Text
                className={`text-base font-bold ${isToday ? "text-white" : "text-[#194132]"}`}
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
              className={`text-xs mt-0.5 ${isToday ? "text-green-200" : "text-gray-400"}`}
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
                        {renderMealCard(group.type, recipe, i === 0)}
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
      <View className="w-20 h-20 rounded-full bg-gray-100 items-center justify-center mb-5">
        <Ionicons name="calendar-outline" size={40} color="#9ca3af" />
      </View>
      <Text className="text-xl font-bold text-primary-800 mb-2">
        No Meals Planned
      </Text>
      <Text className="text-sm text-gray-400 text-center px-10">
        Click the + button to add meals
      </Text>
    </View>
  );

  const renderMealTypeHeader = (
    type: string,
    count: number,
    isCollapsed: boolean,
    onToggle: () => void,
  ) => (
    <TouchableOpacity
      className="flex-row items-center bg-[#eef8f5] rounded-xl px-3 mb-2"
      style={{ minHeight: 52 }}
      onPress={onToggle}
      activeOpacity={0.7}
      hitSlop={{ top: 4, bottom: 4, left: 0, right: 0 }}
    >
      <View className="w-9 h-9 rounded-full bg-[#194132] items-center justify-center mr-3">
        <Ionicons name={getMealIcon(type)} size={16} color="#fff" />
      </View>
      <Text className="flex-1 text-base font-bold text-[#194132]">{type}</Text>
      <View className="bg-[#194132] rounded-full w-5 h-5 items-center justify-center mr-2.5">
        <Text className="text-[10px] font-bold text-white">{count}</Text>
      </View>
      <View className="w-7 h-7 rounded-full bg-[#d4ece5] items-center justify-center">
        <Ionicons
          name={isCollapsed ? "chevron-down" : "chevron-up"}
          size={14}
          color="#194132"
        />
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
                    {renderMealCard(group.type, recipe, i === 0)}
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
        {currentMealPlan.days.map((day, index) => renderDayCard(day, index))}
      </View>
    );
  };

  // ─── Plan Drawer ──────────────────────────────────────────────

  const renderPlanDrawer = () => {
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
            style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.35)" }}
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
                            className={`w-10 h-10 rounded-full items-center justify-center mr-3 ${
                              isSelected ? "bg-[#194132]" : "bg-gray-200"
                            }`}
                          >
                            <Ionicons
                              name="calendar"
                              size={18}
                              color={isSelected ? "#fff" : "#9ca3af"}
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
                      currentMealPlan?.id === selectedDrawerPlan.id
                        ? "bg-[#d9e9e2]"
                        : "bg-[#194132]"
                    }`}
                    onPress={activateSelectedPlan}
                    disabled={currentMealPlan?.id === selectedDrawerPlan.id}
                  >
                    <Ionicons
                      name={
                        currentMealPlan?.id === selectedDrawerPlan.id
                          ? "checkmark-circle-outline"
                          : isPlanEnded(selectedDrawerPlan)
                            ? "repeat-outline"
                            : "play-circle-outline"
                      }
                      size={18}
                      color={
                        currentMealPlan?.id === selectedDrawerPlan.id
                          ? "#194132"
                          : "#fff"
                      }
                    />
                    <Text
                      className={`font-semibold ml-2 ${
                        currentMealPlan?.id === selectedDrawerPlan.id
                          ? "text-[#194132]"
                          : "text-white"
                      }`}
                    >
                      {currentMealPlan?.id === selectedDrawerPlan.id
                        ? "This Plan Is Active"
                        : isPlanEnded(selectedDrawerPlan)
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
          className="mx-4 mb-4 overflow-hidden rounded-3xl border bg-white"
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
                <View className="absolute top-3 right-3 rounded-xl px-2.5 py-1 bg-[#1D9E75]">
                  <View className="flex-row items-center">
                    <Ionicons name="checkmark" size={12} color="#fff" />
                    <Text className="ml-1 text-[10px] font-bold text-white">
                      Added
                    </Text>
                  </View>
                </View>
              )}
            </View>
          </TouchableOpacity>

          <View className="px-4 pt-4">
            <View className="flex-row items-start justify-between mb-2">
              <Text
                className="flex-1 text-[17px] font-semibold text-[#1f2937] pr-3"
                numberOfLines={2}
              >
                {recipe.title}
              </Text>
              <View className="flex-row items-center pt-0.5">
                <Ionicons name="time-outline" size={13} color="#6b7280" />
                <Text className="ml-1 text-xs text-gray-500">{totalTime} mins</Text>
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

            <Text className="text-sm leading-6 text-gray-500 mb-3">
              {getRecipePreview(recipe)}
            </Text>
          </View>

          <View className="flex-row border-t" style={{ borderTopColor: "#e5e7eb" }}>
            <TouchableOpacity
              className="flex-1 flex-row items-center justify-center py-3.5"
              style={{ borderRightWidth: 1, borderRightColor: "#e5e7eb" }}
              onPress={() => setDetailRecipe(recipe)}
              activeOpacity={0.85}
            >
              <Ionicons name="eye-outline" size={15} color="#1D9E75" />
              <Text className="ml-2 text-sm font-semibold text-[#0F6E56]">
                View full dish
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              className={`flex-1 flex-row items-center justify-center py-3.5 ${
                isSelected ? "bg-[#F0FAF5]" : "bg-white"
              }`}
              onPress={() => toggleRecipeSelection(recipe.id)}
              activeOpacity={0.85}
            >
              <Ionicons
                name={isSelected ? "checkmark" : "add"}
                size={15}
                color="#1D9E75"
              />
              <Text className="ml-2 text-sm font-semibold text-[#0F6E56]">
                {isSelected ? "Added" : "Add to plan"}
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
              className="text-sm font-semibold text-gray-800"
              numberOfLines={1}
            >
              {recipe.title}
            </Text>
            <View className="flex-row items-center mt-1 mb-1.5">
              <Ionicons name="time-outline" size={13} color="#f59e0b" />
              <Text className="text-xs text-gray-400 ml-1">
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
    <View className="flex-1">
      <ScrollView
        className="flex-1 px-6 pt-4"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 24 }}
      >
        {/* Header */}
        <View className="flex-row items-center justify-between mb-1">
          <View className="w-8" />
          <View className="flex-1 items-center">
            <Text className="text-3xl font-extrabold text-gray-900">
              {editingPlanId ? "Edit Meal Plan" : "My Planner"}
            </Text>
          </View>
          <TouchableOpacity className="w-8 items-end" onPress={closePlanner}>
            <Ionicons name="close" size={24} color="#374151" />
          </TouchableOpacity>
        </View>
        <Text className="text-center text-sm text-gray-400 mb-8">
          {editingPlanId
            ? "Rename, adjust dates, and update meal types"
            : "Set up your meal plan details"}
        </Text>

        {/* Plan Title */}
        <Text className="text-xs font-bold text-gray-400 uppercase tracking-widest mb-2">
          Plan Title <Text className="text-red-400">*</Text>
        </Text>
        <View className="bg-gray-50 border border-gray-200 rounded-2xl px-4 mb-6">
          <TextInput
            className="py-4 text-md font-semibold text-gray-800"
            placeholder="e.g. Gym Week, Dorm Diet, Normal Week..."
            placeholderTextColor="#9ca3af"
            value={planTitle}
            onChangeText={setPlanTitle}
            returnKeyType="done"
          />
        </View>

        {/* Date Range */}
        <Text className="text-xs font-bold text-gray-400 uppercase tracking-widest mb-3">
          Date Range
        </Text>
        <View className="flex-row items-center mb-2" style={{ gap: 10 }}>
          <TouchableOpacity
            className="flex-1 bg-gray-50 border border-gray-200 rounded-2xl p-4"
            onPress={() => setShowStartPicker(true)}
          >
            <Text className="text-xs font-bold text-gray-400 mb-1">FROM</Text>
            <Text className="text-base font-bold text-gray-800">
              {format(startDate, "MMM d, yyyy")}
            </Text>
          </TouchableOpacity>
          <Ionicons name="arrow-forward" size={18} color="#d1d5db" />
          <TouchableOpacity
            className="flex-1 bg-gray-50 border border-gray-200 rounded-2xl p-4"
            onPress={() => setShowEndPicker(true)}
          >
            <Text className="text-xs font-bold text-gray-400 mb-1">TO</Text>
            <Text className="text-base font-bold text-gray-800">
              {format(endDate, "MMM d, yyyy")}
            </Text>
          </TouchableOpacity>
        </View>
        {showStartPicker && (
          <DateTimePicker
            value={startDate}
            mode="date"
            minimumDate={editingPlanId ? undefined : new Date()}
            display={Platform.OS === "ios" ? "spinner" : "default"}
            onChange={(_, date) => {
              setShowStartPicker(Platform.OS === "ios");
              if (date) {
                setStartDate(date);
                if (date > endDate) setEndDate(addDays(date, 1));
              }
            }}
          />
        )}
        {showEndPicker && (
          <DateTimePicker
            value={endDate}
            mode="date"
            minimumDate={startDate}
            maximumDate={addDays(startDate, 30)}
            display={Platform.OS === "ios" ? "spinner" : "default"}
            onChange={(_, date) => {
              setShowEndPicker(Platform.OS === "ios");
              if (date) setEndDate(date);
            }}
          />
        )}
        <Text className="text-xs text-gray-400 mb-6">Max 30 days per plan</Text>

        {/* Meal Types */}
        <Text className="text-xs font-bold text-gray-400 uppercase tracking-widest mb-3">
          Meal Types
        </Text>
        <View className="flex-row flex-wrap mb-2" style={{ gap: 10 }}>
          {allMealTypes.map((type) => {
            const selected = selectedMealTypes.includes(type);
            const isCustom = !DEFAULT_MEAL_TYPES.includes(type);
            const icon = getMealIcon(type);
            return (
              <TouchableOpacity
                key={type}
                className={`flex-row items-center px-4 py-3 rounded-2xl border ${
                  selected
                    ? "bg-amber-500 border-amber-500"
                    : "bg-white border-gray-200"
                }`}
                onPress={() => toggleMealType(type)}
                onLongPress={
                  isCustom ? () => removeCustomMealType(type) : undefined
                }
              >
                <Ionicons
                  name={icon}
                  size={15}
                  color={selected ? "#fff" : "#9ca3af"}
                  style={{ marginRight: 6 }}
                />
                <Text
                  className={`text-sm font-semibold ${
                    selected ? "text-white" : "text-gray-600"
                  }`}
                >
                  {type}
                </Text>
                {isCustom && selected && (
                  <TouchableOpacity
                    className="ml-2"
                    onPress={() => removeCustomMealType(type)}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <Ionicons name="close-circle" size={16} color="#fff" />
                  </TouchableOpacity>
                )}
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Add meal type */}
        {showAddMealType ? (
          <View className="flex-row items-center mt-2 mb-6" style={{ gap: 8 }}>
            <View className="flex-1 flex-row items-center bg-gray-50 border border-gray-200 rounded-xl px-3">
              <TextInput
                className="flex-1 py-3 text-base text-gray-800"
                placeholder="e.g. Afternoon Snack, Pre-workout..."
                placeholderTextColor="#9ca3af"
                value={newMealTypeInput}
                onChangeText={setNewMealTypeInput}
                autoFocus
                onSubmitEditing={addCustomMealType}
              />
            </View>
            <TouchableOpacity
              className="bg-primary-700 rounded-xl px-4 py-3"
              onPress={addCustomMealType}
            >
              <Text className="text-white text-sm font-semibold">Add</Text>
            </TouchableOpacity>
            <TouchableOpacity
              className="px-2 py-3"
              onPress={() => {
                setShowAddMealType(false);
                setNewMealTypeInput("");
              }}
            >
              <Ionicons name="close" size={20} color="#9ca3af" />
            </TouchableOpacity>
          </View>
        ) : (
          <TouchableOpacity
            className="flex-row items-center mb-6 mt-2"
            onPress={() => setShowAddMealType(true)}
          >
            <View className="w-6 h-6 rounded-full bg-primary-50 border border-primary-200 items-center justify-center mr-2">
              <Ionicons name="add" size={14} color="#194132" />
            </View>
            <Text className="text-sm text-primary-700 font-medium">
              Add meal type
            </Text>
          </TouchableOpacity>
        )}

        {/* Toggles */}
        <View className="bg-gray-50 border border-gray-100 rounded-2xl overflow-hidden mb-4">
          <View className="flex-row items-center justify-between px-4 py-4 border-b border-gray-100">
            <View className="flex-row items-center flex-1 mr-3">
              <View className="w-8 h-8 rounded-full bg-emerald-100 items-center justify-center mr-3">
                <Ionicons name="basket-outline" size={16} color="#194132" />
              </View>
              <Text className="text-sm font-medium text-gray-800 flex-1">
                Plan meals based on pantry
              </Text>
            </View>
            <Switch
              value={usePantry}
              onValueChange={setUsePantry}
              trackColor={{ false: "#d1d5db", true: "#194132" }}
              thumbColor="#fff"
            />
          </View>
          <View className="flex-row items-center justify-between px-4 py-4">
            <View className="flex-row items-center flex-1 mr-3">
              <View className="w-8 h-8 rounded-full bg-amber-100 items-center justify-center mr-3">
                <Ionicons name="sparkles-outline" size={16} color="#d97706" />
              </View>
              <Text className="text-sm font-medium text-gray-800 flex-1">
                Generate meal plan
              </Text>
            </View>
            <Switch
              value={useAI}
              onValueChange={setUseAI}
              trackColor={{ false: "#d1d5db", true: "#d97706" }}
              thumbColor="#fff"
            />
          </View>
        </View>
      </ScrollView>

      {/* Fixed bottom button */}
      <View className="px-6 pt-3 pb-6 bg-white border-t border-gray-100">
        <TouchableOpacity
          className="bg-amber-500 rounded-2xl py-4 items-center"
          onPress={handleNext}
        >
          <Text className="text-white text-base font-bold">
            {useAI ? "Create Meal Plan" : editingPlanId ? "Edit Meals" : "Next"}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );

  // ─── Planner Modal: Assign Step ──────────────────────────────

  const renderAssignStep = () => {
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
                <View className="bg-white rounded-b-2xl border border-gray-100 overflow-hidden">
                  {groups.map((group, gIdx) => {
                    const icon = getMealIcon(group.label);
                    return (
                      <View
                        key={group.label}
                        className={
                          gIdx < groups.length - 1
                            ? "border-b border-gray-100"
                            : ""
                        }
                      >
                        {/* Meal type label row */}
                        <View className="flex-row items-center px-4 pt-3 pb-1">
                          <View className="w-6 h-6 rounded-full bg-amber-100 items-center justify-center mr-2">
                            <Ionicons name={icon} size={13} color="#d97706" />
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
    <Modal
      visible={showMealSelection}
      animationType="slide"
      transparent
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
    >
      <View
        className="flex-1 bg-white"
        style={{ paddingTop: Platform.OS === "ios" ? 34 : 10 }}
      >
        {detailRecipe ? (
          <MealPlanDishDetailScreen
            recipe={detailRecipe}
            isSelected={selectedRecipes.includes(detailRecipe.id)}
            onBack={() => setDetailRecipe(null)}
            onToggleSelect={() => toggleRecipeSelection(detailRecipe.id)}
          />
        ) : showSelectedRecipes ? (
          <MealPlanSelectedDishesScreen
            recipes={selectedRecipeObjects}
            onBack={() => setShowSelectedRecipes(false)}
            onRemove={toggleRecipeSelection}
            onConfirm={confirmMealSelection}
          />
        ) : (
          <>
        {selectionToastMessage ? (
          <Animated.View
            pointerEvents="none"
            style={{
              position: "absolute",
              top: Platform.OS === "ios" ? 12 : 8,
              left: 16,
              right: 16,
              zIndex: 20,
              opacity: selectionToastAnim,
              transform: [
                {
                  translateY: selectionToastAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [-10, 0],
                  }),
                },
                {
                  scale: selectionToastAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0.98, 1],
                  }),
                },
              ],
            }}
          >
            <View
              className="rounded-2xl px-4 py-3"
              style={{
                backgroundColor: "rgba(15, 110, 86, 0.96)",
                shadowColor: "#0F6E56",
                shadowOffset: { width: 0, height: 6 },
                shadowOpacity: 0.18,
                shadowRadius: 14,
                elevation: 6,
              }}
            >
              <Text className="text-sm font-semibold text-white text-center">
                {selectionToastMessage}
              </Text>
            </View>
          </Animated.View>
        ) : null}
        {/* Header */}
        <View className="px-5 pt-1 pb-2 bg-white">
          {/* Header row */}
          <View className="flex-row items-center mb-4">
            <TouchableOpacity
              onPress={() => setShowMealSelection(false)}
              className="w-10 h-10 rounded-full items-center justify-center mr-2"
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Ionicons name="arrow-back" size={26} color="#194132" />
            </TouchableOpacity>
            <View className="flex-1">
              <Text className="text-[22px] font-bold text-[#194132]">
                Browse meal
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => setShowSelectedRecipes(true)}
              className="rounded-full px-3 py-2 min-w-[92px] items-center border border-[#BFE7D7] bg-[#E1F5EE]"
              style={{
                shadowColor: "#0F6E56",
                shadowOffset: { width: 0, height: 2 },
                shadowOpacity: 0.08,
                shadowRadius: 6,
                elevation: 1,
              }}
              activeOpacity={0.85}
            >
              <Text className="text-[11px] font-semibold text-[#085041]">
                {selectedRecipes.length} selected
              </Text>
            </TouchableOpacity>
          </View>


          {/* Search bar — title, cuisine, region, ingredients, allergens, dietary tags,
              meal type, substitution, food category, course type, ner keywords */}
          <View
            className="flex-row items-center bg-gray-50 rounded-2xl px-4 border border-gray-200"
            style={{
              minHeight: 44,
              shadowColor: "#000",
              shadowOffset: { width: 0, height: 1 },
              shadowOpacity: 0.05,
              shadowRadius: 3,
              elevation: 1,
            }}
          >
            <Ionicons name="search-outline" size={20} color="#9ca3af" />
            <TextInput
              placeholder="Search dish, cuisine, region, ingredients, tags..."
              className="flex-1 ml-3 text-[13px] text-gray-800 py-2"
              placeholderTextColor="#9ca3af"
              value={searchQuery}
              onChangeText={setSearchQuery}
              returnKeyType="search"
            />
            {searchQuery.length > 0 && (
              <TouchableOpacity onPress={() => setSearchQuery("")}>
                <Ionicons name="close-circle" size={18} color="#9ca3af" />
              </TouchableOpacity>
            )}
          </View>
        </View>

        {/* Filter chips — cuisine + meal_type + food_category + course_type */}
        <View className="py-3 bg-white">
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            className="px-6"
            contentContainerStyle={{ gap: 8 }}
          >
            {/* All chip */}
            <TouchableOpacity
              className={`px-5 py-2.5 rounded-2xl border ${
                activeCuisineFilter === null
                  ? "bg-[#194132] border-[#194132]"
                  : "bg-gray-50 border-gray-200"
              }`}
              onPress={() => setActiveCuisineFilter(null)}
            >
              <Text
                className={`font-bold uppercase tracking-widest text-[10px] ${
                  activeCuisineFilter === null ? "text-white" : "text-gray-500"
                }`}
              >
                All
              </Text>
            </TouchableOpacity>

            {allFilterTags.map((tag) => {
              const isActive = activeCuisineFilter === tag;
              return (
                <TouchableOpacity
                  key={tag}
                  className={`px-5 py-2.5 rounded-2xl border ${
                    isActive
                      ? "bg-[#194132] border-[#194132]"
                      : "bg-gray-50 border-gray-200"
                  }`}
                  onPress={() => setActiveCuisineFilter(tag)}
                >
                  <Text
                    className={`font-bold uppercase tracking-widest text-[10px] ${
                      isActive ? "text-white" : "text-gray-500"
                    }`}
                  >
                    {tag}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>

        {/* Content — always vertical FlatList */}
        {recipesLoading ? (
          <View className="flex-1 items-center justify-center">
            <ActivityIndicator size="large" color="#194132" />
            <Text className="text-sm text-gray-400 mt-3">
              {usePantry
                ? "AI is finding meals for you..."
                : "Loading recipes..."}
            </Text>
          </View>
        ) : (
          <FlatList
            data={displayedRecipes}
            keyExtractor={(item) => item.id}
            contentContainerStyle={{ paddingTop: 8, paddingBottom: 120 }}
            renderItem={({ item }) => renderRecipeCard(item, true)}
            refreshing={recipesRefreshing}
            onRefresh={async () => {
              setRecipesRefreshing(true);
              if (usePantry) {
                await fetchAISuggestions();
              } else {
                await fetchBrowseRecipes(searchQuery.trim() || undefined);
              }
              setRecipesRefreshing(false);
            }}
            ListEmptyComponent={
              <View className="items-center justify-center py-20">
                <Ionicons name="search-outline" size={48} color="#d1d5db" />
                <Text className="text-base text-gray-400 mt-4">
                  No recipes found
                </Text>
              </View>
            }
          />
        )}
        {selectedRecipes.length > 0 && (
          <View
            pointerEvents="box-none"
            style={{
              position: "absolute",
              right: 18,
              bottom: Platform.OS === "ios" ? 28 : 20,
            }}
          >
            <TouchableOpacity
              onPress={confirmMealSelection}
              className="rounded-full px-5 py-3 bg-[#194132]"
              activeOpacity={0.9}
              style={{
                shadowColor: "#000",
                shadowOffset: { width: 0, height: 8 },
                shadowOpacity: 0.18,
                shadowRadius: 16,
                elevation: 8,
              }}
            >
              <Text className="text-sm font-bold text-white">
                Add to meal plan
              </Text>
            </TouchableOpacity>
          </View>
        )}
          </>
        )}
      </View>
    </Modal>
  );

  // ─── Main Screen ─────────────────────────────────────────────

  return (
    <SafeAreaView className="flex-1 bg-white" edges={["top"]}>
      {/* Header */}
      <View
        style={{
          shadowColor: "#000",
          shadowOffset: { width: 0, height: 2 },
          shadowOpacity: 0.15,
          shadowRadius: 4,
          elevation: 3,
        }}
        className="px-4 bg-white rounded-b-3xl"
      >
        {/* Title row */}
        <View className="flex-row items-center justify-between mt-5 mb-2 px-2">
          <View>
            <Text className="text-3xl font-bold text-[#194132]">Meal Plan</Text>
          </View>

          {/* Buttons container on the right */}
          <View className="flex-row items-center gap-2">
            <TouchableOpacity
              className="p-2.5 rounded-full bg-slate-100"
              onPress={() =>
                navigation.getParent()?.navigate("GroceryList" as never)
              }
            >
              <Ionicons
                name="cart-outline"
                size={18}
                color="#194132"
              />
            </TouchableOpacity>
            <TouchableOpacity
              className={`p-2.5 rounded-full ${calendarVisible ? "bg-[#194132]" : "bg-slate-100"}`}
              onPress={toggleCalendar}
            >
              <Ionicons
                name="calendar-outline"
                size={18}
                color={calendarVisible ? "#fff" : "#194132"}
              />
            </TouchableOpacity>

            <TouchableOpacity
              className="bg-slate-100 p-2.5 rounded-full"
              onPress={openDrawer}
            >
              <Ionicons name="menu-outline" size={22} color="#194132" />
            </TouchableOpacity>
          </View>
        </View>

        {/* Collapsible: WeekCalendar (toggled by calendar icon) */}
        <Animated.View
          style={{
            maxHeight: headerCalendarAnim.interpolate({
              inputRange: [0, 1],
              outputRange: [0, 200],
            }),
            opacity: headerCalendarAnim,
            overflow: "hidden",
          }}
        >
          <WeekCalendar
            selectedDate={selectedDate}
            onSelectDate={setSelectedDate}
            markedDates={markedDates}
          />
        </Animated.View>

        {/* Collapsible: Tab Switcher — Reanimated + pan gesture */}
        <GestureDetector gesture={filterPanGesture}>
          <ReAnimated.View style={filterAnimStyle}>
            <View className="flex-row bg-gray-200 rounded-xl p-1 mt-3 mb-3">
              <TouchableOpacity
                className={`flex-1 py-2.5 rounded-xl items-center ${
                  viewMode === "today" ? "bg-primary-800" : ""
                }`}
                onPress={() => setViewMode("today")}
              >
                <Text
                  className={`text-sm font-semibold ${
                    viewMode === "today" ? "text-white" : "text-gray-500"
                  }`}
                >
                  Today
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                className={`flex-1 py-2.5 rounded-xl items-center ${
                  viewMode === "weekly" ? "bg-primary-800" : ""
                }`}
                onPress={() => setViewMode("weekly")}
              >
                <Text
                  className={`text-sm font-semibold ${
                    viewMode === "weekly" ? "text-white" : "text-gray-500"
                  }`}
                >
                  Weekly
                </Text>
              </TouchableOpacity>
            </View>
          </ReAnimated.View>
        </GestureDetector>

        {/* Drag handle — pill only, no chevron */}
        <GestureDetector gesture={filterPanGesture}>
          <TouchableOpacity
            onPress={toggleFilter}
            activeOpacity={0.5}
            className="items-center py-3"
          >
            <View className="w-10 h-1.5 bg-gray-300 rounded-full" />
          </TouchableOpacity>
        </GestureDetector>
      </View>

      {currentMealPlan?.title ? (
        <View className="mx-4 mt-4 border-l-4 border-[#194132] pl-3">
          <Text className="text-3xl font-bold text-[#194132]" numberOfLines={2}>
            {currentMealPlan.title}
          </Text>
        </View>
      ) : null}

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

      {/* ─── Config Step: Full Screen Modal ────────────────────── */}
      <Modal
        visible={showPlanner && plannerStep === "config"}
        animationType="slide"
        onRequestClose={closePlanner}
      >
        <SafeAreaView className="flex-1 bg-white" edges={["top"]}>
          <KeyboardAvoidingView
            behavior={Platform.OS === "ios" ? "padding" : "height"}
            className="flex-1"
          >
            {renderConfigStep()}
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>

      {/* ─── Assign Step: Full Screen Modal ────────────────────── */}
      <Modal
        visible={showPlanner && plannerStep === "assign"}
        animationType="slide"
        onRequestClose={() => setPlannerStep("config")}
      >
        <SafeAreaView className="flex-1 bg-white">
          {renderAssignStep()}
        </SafeAreaView>
      </Modal>

      {/* ─── Copy Day Modal ────────────────────────────────────── */}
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
          style={{ backgroundColor: "rgba(0,0,0,0.5)" }}
        >
          <TouchableOpacity
            activeOpacity={1}
            className="bg-white rounded-3xl p-6 w-full"
            style={{ maxWidth: 380 }}
          >
            <Text className="text-lg font-extrabold text-gray-900 mb-1">
              Copy Day
            </Text>
            <Text className="text-sm text-gray-400 mb-4">
              Copy all meals from{" "}
              <Text className="font-semibold text-gray-700">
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
                          ? "bg-amber-50 border-amber-300"
                          : "bg-gray-50 border-gray-100"
                      }`}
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
                            ? "bg-amber-500 border-amber-500"
                            : "border-gray-300"
                        }`}
                      >
                        {checked && (
                          <Ionicons name="checkmark" size={11} color="#fff" />
                        )}
                      </View>
                      <Text
                        className={`text-sm font-semibold ${
                          checked ? "text-gray-800" : "text-gray-500"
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
                className="flex-1 bg-gray-100 rounded-2xl py-3 items-center"
                onPress={() => setShowCopyModal(false)}
              >
                <Text className="text-sm font-semibold text-gray-600">
                  Cancel
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                className={`flex-1 rounded-2xl py-3 items-center ${
                  copyTargetDates.size === 0 ? "bg-amber-200" : "bg-amber-500"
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
          style={{ backgroundColor: "rgba(0,0,0,0.5)" }}
        >
          <TouchableOpacity
            activeOpacity={1}
            className="bg-white rounded-2xl p-6 mx-6 w-full"
            style={{ maxWidth: 360 }}
          >
            <Text className="text-lg font-bold text-gray-800 mb-1">
              Add Extra Meal
            </Text>
            <Text className="text-sm text-gray-500 mb-4">
              Name this meal slot (e.g. Midnight Snack, Pre-workout)
            </Text>
            <TextInput
              className="border border-gray-200 rounded-xl px-4 py-3 text-base text-gray-800 bg-gray-50"
              placeholder="Meal name"
              placeholderTextColor="#9ca3af"
              value={addMealInput}
              onChangeText={setAddMealInput}
              autoFocus
              returnKeyType="done"
              onSubmitEditing={confirmAddMealSlot}
            />
            <View className="flex-row gap-3 mt-4">
              <TouchableOpacity
                className="flex-1 py-3 rounded-xl border border-gray-200 items-center"
                onPress={() => setShowAddMealModal(false)}
              >
                <Text className="text-sm font-medium text-gray-600">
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
              confirmReusePlan(date);
            } else {
              setReusePlanId(null);
            }
          }}
        />
      )}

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
          style={{ backgroundColor: "rgba(0,0,0,0.45)" }}
        >
          <TouchableOpacity
            activeOpacity={1}
            className="bg-white rounded-3xl p-5 w-full"
            style={{ maxWidth: 380 }}
          >
            <Text className="text-lg font-extrabold text-gray-900">
              Reuse Meal Plan
            </Text>
            <Text className="text-sm text-gray-400 mt-1 mb-3">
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
                className="flex-1 bg-gray-100 rounded-2xl py-3 items-center"
                onPress={closeReusePicker}
                disabled={isReusing}
              >
                <Text className="text-sm font-semibold text-gray-600">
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

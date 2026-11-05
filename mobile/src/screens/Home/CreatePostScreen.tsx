import React, { useState, useEffect, useMemo, useRef } from "react";
import {
  View,
  TouchableOpacity,
  ScrollView,
  TextInput,
  ActivityIndicator,
  Platform,
  Modal,
  FlatList,
} from "react-native";
import KeyboardAvoidingView from "../../components/KeyboardAvoidingView";
import Image from "../../components/CachedImage";
import Text from "../../components/Text";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { useNavigation, useRoute, RouteProp, usePreventRemove } from "@react-navigation/native";
import { feedApi, Ingredient, RecipeOptions, FeedPost, PostReview } from "../../api/feedApi";
import { FeedStackParamList } from "../../navigation/types";
import { uploadApi } from "../../api/uploadApi";
import { useFeedStore } from "../../store/feedStore";
import { hainAlert } from "../../components/hainAlert";
import { recipeDraftApi } from "../../api/recipeDraftApi";
import { containsBlockedWord, findBlockedWords } from "../../constants/blockedWords";
import { findHarmfulPhrases } from "../../constants/harmfulContent";
import { useVoiceTranscription } from "../../hooks/useVoiceTranscription";

import SheetModal, { SheetSlide } from "../../components/SheetModal";
import LoadingModal from "../../components/LoadingModal";
import { FeedPostLoader, PostPhase, RecipeAssistLoader } from "../../components/HainLoaders";
import AmountInput from "../../components/AmountInput";
import MeasurementToggle from "../../components/MeasurementToggle";
import { amountKeyboardFor, validateAmountForUnit } from "../../constants/units";
import AiDisclaimer from "../../components/AiDisclaimer";
import PostStatusNote from "../../components/PostStatusNote";
import { useDishWords, validateDishTitle } from "../../utils/dishTitle";
// ─── Static Option Lists (fallback defaults) ──────────────────────────────────

const VISIBILITY_OPTIONS = [
  { value: "public"    as const, label: "Public",    desc: "Anyone can see this post",       icon: require("../../../assets/images/globe-thin.png")      },
  { value: "followers" as const, label: "Followers", desc: "Only accepted followers",         icon: require("../../../assets/images/followers-thin.png")  },
  { value: "private"   as const, label: "Private",   desc: "Only you",                        icon: require("../../../assets/images/lock-thin.png")       },
];

const DEFAULT_OPTIONS: RecipeOptions = {
  cuisines:       ["Filipino", "American", "Chinese", "Italian", "Japanese", "Korean", "Indian", "Mexican", "Thai", "Spanish", "French", "Middle Eastern", "Other"],
  mealTypes:      ["All Day", "Breakfast", "Brunch", "Lunch", "Dinner", "Snack", "Midnight Snack"],
  courses:        ["Appetizer", "Starch", "Main Course", "Side Course", "Palate Cleanser", "Dessert", "Soup", "Salad"],
  foodCategories: ["Legumes", "Bread", "Rice", "Fruit", "Protein", "Grain", "Egg", "Vegetable", "Nuts", "Seafood", "Beverage", "Dairy", "Condiment", "Noodles", "Pasta", "Rice Cake"],
  allergens:      ["Contains Nuts", "Contains Gluten", "Contains Dairy", "Contains Eggs", "Contains Shellfish", "Contains Soy", "Contains Sesame", "Dairy-Free", "Gluten-Free", "Nut-Free"],
  dietaryTags:    ["High-Protein", "High-Carb", "Dairy-Free", "Pescatarian", "Vegetarian", "Vegan", "Egg-Free", "Soy-Free", "Shellfish-Free", "Gluten-Free", "Nut-Free", "Low-Carb", "Keto-Friendly"],
  units:          ["g", "kg", "mg", "oz", "lb", "ml", "L", "cups", "tbsp", "tsp", "pcs", "cloves", "heads", "bunches", "packs", "cans", "bottles", "sachets", "slices", "whole", "leaves", "stalks", "pinch"],
};

// ─── Helpers ──────────────────────────────────────────────────────────────────

// Red asterisk after a required field's label.
const Req = () => <Text style={{ color: "#dc2626" }}> *</Text>;

const SectionHeader = ({ icon, title, subtitle, onAdd, required }: { icon: string; title: string; subtitle?: string; onAdd?: () => void; required?: boolean }) => (
  <View style={{ paddingHorizontal: 20, paddingTop: 28, paddingBottom: 12 }}>
    <View style={{ flexDirection: "row", alignItems: "center", marginBottom: subtitle ? 4 : 0 }}>
      <Ionicons name={icon as any} size={18} color="#194132" style={{ marginRight: 10 }} />
      <Text style={{ fontSize: 15, fontWeight: "700", color: "#111827", flex: 1 }}>
        {title}
        {required && <Req />}
      </Text>
      {onAdd && (
        <TouchableOpacity onPress={onAdd} activeOpacity={0.7} hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}>
          <Ionicons name="add" size={20} color="#194132" />
        </TouchableOpacity>
      )}
    </View>
    {subtitle ? <Text style={{ fontSize: 12, color: "#9ca3af", marginTop: 2, marginLeft: 28 }}>{subtitle}</Text> : null}
  </View>
);

const Divider = () => <View style={{ height: 1, backgroundColor: "#f3f4f6", marginTop: 8 }} />;

// ─── Component ────────────────────────────────────────────────────────────────

// Helper: strip unit suffix from combined amount string (e.g. "200 g" + "g" → "200")
const parseQty = (amount: string, unit?: string): string => {
  if (!unit || !amount) return amount || "";
  const suffix = ` ${unit}`;
  return amount.endsWith(suffix) ? amount.slice(0, -suffix.length).trim() : amount;
};

const CreatePostScreen = () => {
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const route = useRoute<RouteProp<FeedStackParamList, "CreatePost">>();
  const { fetchFeed, createPost: submitPost } = useFeedStore();

  // ── Resubmit params ───────────────────────────────────────────────────────
  const resubmitPostId = route.params?.resubmitPostId;
  const resubmitPost   = route.params?.post as FeedPost | undefined;
  const isResubmitMode = !!resubmitPostId;

  // ── Mode ──────────────────────────────────────────────────────────────────
  const [postMode, setPostMode] = useState<"simple" | "recipe">("simple");

  // ── Shared ────────────────────────────────────────────────────────────────
  const [postCaption,          setPostCaption]          = useState("");
  const [postMedia,            setPostMedia]            = useState<{ uri: string; type: "image" | "video" } | null>(null);
  const [mediaIsCropped,       setMediaIsCropped]       = useState(false);
  const [postVisibility,       setPostVisibility]       = useState<"public" | "followers" | "private">("public");
  const [showVisibilityPicker, setShowVisibilityPicker] = useState(false);
  const [creatingPost,         setCreatingPost]         = useState(false);
  // Which stage of sharing is running, for the full-screen loader (null =
  // no loader, e.g. while an "Edit or post anyway?" alert is up).
  const [postPhase,            setPostPhase]            = useState<PostPhase | null>(null);

  // ── Resubmit: track existing uploaded media ───────────────────────────────
  const [existingImageUrl, setExistingImageUrl] = useState<string | null>(null);
  const [existingVideoUrl, setExistingVideoUrl] = useState<string | null>(null);

  // ── Recipe: General Info ──────────────────────────────────────────────────
  const [postTitle,   setPostTitle]   = useState("");
  const [cuisine,     setCuisine]     = useState("");
  const [customCuisine, setCustomCuisine] = useState("");

  // ── Recipe: Ingredients ───────────────────────────────────────────────────
  const [ingredients, setIngredients] = useState<(Ingredient & { unit: string; substitutions: string[] })[]>([
    { name: "", amount: "", unit: "", substitutions: [] },
  ]);
  const [showUnitPicker,  setShowUnitPicker]  = useState(false);
  const [unitPickerIndex, setUnitPickerIndex] = useState<number | null>(null);

  // ── Recipe: Method & Prep ─────────────────────────────────────────────────
  const [steps, setSteps] = useState<{ text: string; imageUri?: string }[]>([{ text: "" }]);
  const [cookingTime, setCookingTime] = useState("");
  const [servings,    setServings]    = useState("");

  // ── Recipe options (fetched from backend, fallback to defaults) ──────────
  const [options, setOptions] = useState<RecipeOptions>(DEFAULT_OPTIONS);

  useEffect(() => {
    feedApi.getRecipeOptions()
      .then(setOptions)
      .catch(() => { /* keep defaults */ });
  }, []);

  // ── Pre-fill form when editing a rejected post ────────────────────────────
  // prefillDone: the form now shows what the user started with (empty, or
  // the post being resubmitted) — the "unsaved changes" check compares to it.
  const [prefillDone, setPrefillDone] = useState(!isResubmitMode);
  useEffect(() => {
    if (!isResubmitMode || !resubmitPost) {
      setPrefillDone(true);
      return;
    }
    setPrefillDone(true); // batched with the fields set below

    const isRecipe = resubmitPost.postType === "recipe" ||
      !!(resubmitPost.ingredients?.length || resubmitPost.instructions?.length || resubmitPost.steps?.length);

    setPostMode(isRecipe ? "recipe" : "simple");
    setPostCaption(resubmitPost.description || "");
    setPostVisibility(resubmitPost.visibility || "public");

    if (resubmitPost.image) setExistingImageUrl(resubmitPost.image);
    if (resubmitPost.video) setExistingVideoUrl(resubmitPost.video);

    if (isRecipe) {
      setPostTitle(resubmitPost.title || "");
      setCuisine(resubmitPost.cuisine || "");
      setCookingTime(resubmitPost.cookingTime ? String(resubmitPost.cookingTime) : "");
      setServings(resubmitPost.servings ? String(resubmitPost.servings) : "");
      setMealTypes(resubmitPost.mealType || []);
      setCourses(resubmitPost.course || []);
      setFoodCategories(resubmitPost.foodCategory || []);
      setAllergens(resubmitPost.allergens || []);
      setDietaryTags(resubmitPost.dietaryTags || []);

      if (resubmitPost.ingredients?.length) {
        setIngredients(
          resubmitPost.ingredients.map((ing) => ({
            name: ing.name,
            amount: parseQty(ing.amount, ing.unit),
            unit: ing.unit || "",
            substitutions: ing.substitutions || [],
          }))
        );
      }
      if (resubmitPost.instructions?.length) {
        setSteps(resubmitPost.instructions.map((t, i) => ({
          text: t,
          imageUri: resubmitPost.stepImages?.[i] || undefined,
        })));
      } else if (resubmitPost.steps?.length) {
        setSteps(resubmitPost.steps.map((t) => ({ text: t })));
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Recipe: Classifications ───────────────────────────────────────────────
  const [mealTypes,             setMealTypes]             = useState<string[]>([]);
  const [courses,               setCourses]               = useState<string[]>([]);
  const [foodCategories,        setFoodCategories]        = useState<string[]>([]);
  const [showMealTypePicker,    setShowMealTypePicker]    = useState(false);
  const [showCoursePicker,      setShowCoursePicker]      = useState(false);
  const [showFoodCategoryPicker, setShowFoodCategoryPicker] = useState(false);

  // ── Recipe: Smart Tags ────────────────────────────────────────────────────
  const [allergens,    setAllergens]    = useState<string[]>([]);
  const [dietaryTags,  setDietaryTags]  = useState<string[]>([]);
  const [showCuisinePicker,  setShowCuisinePicker]  = useState(false);
  const [showAllergenPicker, setShowAllergenPicker] = useState(false);
  const [showDietaryPicker,  setShowDietaryPicker]  = useState(false);
  const [expandedSubs,       setExpandedSubs]       = useState<Set<number>>(new Set());

  // ─── Derived ───────────────────────────────────────────────────────────────
  const isRecipeMode    = postMode === "recipe";
  const validIngredients = ingredients.filter((i) => i.name.trim());
  const validSteps = steps.filter((s) => s.text.trim());

  // Step photos: one URL per step ("" = none), uploaded together on Share.
  // Photos already online (resubmitting) are kept as they are.
  // Anything still on the phone that has to upload before the post saves?
  const needsUpload = () =>
    !!postMedia ||
    (isRecipeMode && validSteps.some((s) => !!s.imageUri && !/^https?:\/\//i.test(s.imageUri)));

  const uploadStepImages = async (): Promise<string[] | null> => {
    if (!isRecipeMode) return null;
    return Promise.all(
      validSteps.map(async (s) => {
        if (!s.imageUri) return "";
        if (/^https?:\/\//i.test(s.imageUri)) return s.imageUri;
        return (await uploadApi.uploadImage(s.imageUri)).url;
      }),
    );
  };

  // Live check: inappropriate words anywhere in the post, shown under the
  // caption as the user types (the full AI check runs on Share).
  // Also violent "food" phrases ("nagluto ako ng baby", "cook bata").
  const flaggedWords = useMemo(() => {
    const text = [postTitle, postCaption, ...steps.map((st) => st.text)].join("\n");
    return [...findHarmfulPhrases(text), ...findBlockedWords(text)];
  }, [postTitle, postCaption, steps]);

  // Shows the result of the content check. Resolves with whether to post,
  // and whether the user chose to send an off-topic post for review anyway.
  const explainReview = (review: PostReview) =>
    new Promise<{ proceed: boolean; override: boolean }>((resolve) => {
      const list = review.flagged.length ? `\n\nPlease check: ${review.flagged.map((f) => `“${f}”`).join(", ")}` : "";
      if (review.verdict === "off_topic" && review.canOverride) {
        hainAlert(
          "Is This About Food?",
          `${review.reason}${list}\n\nHAIN is for food, cooking and recipes. You can edit it, or send it to our team to review.`,
          [
            { text: "Edit post", style: "cancel", onPress: () => resolve({ proceed: false, override: false }) },
            { text: "Send for review", onPress: () => resolve({ proceed: true, override: true }) },
          ],
          { variant: "warning", icon: "help-circle-outline" },
        );
      } else {
        hainAlert(
          "Let's Keep HAIN Friendly",
          `${review.reason}${list}`,
          [{ text: "Edit post", onPress: () => resolve({ proceed: false, override: false }) }],
          { variant: "warning", icon: "shield-outline" },
        );
      }
    });

  // Before uploading anything: blocked words (instant), then the AI check.
  const reviewBeforeShare = async (): Promise<{ proceed: boolean; override: boolean }> => {
    if (flaggedWords.length) {
      hainAlert(
        "Let's Keep HAIN Friendly",
        `Please remove: ${flaggedWords.map((w) => `“${w}”`).join(", ")}`,
        undefined,
        { variant: "warning", icon: "shield-outline" },
      );
      return { proceed: false, override: false };
    }
    setPostPhase("checking");
    try {
      const review = await feedApi.checkPost({
        title: isRecipeMode ? postTitle.trim() : null,
        description: postCaption.trim(),
        instructions: isRecipeMode ? validSteps.map((st) => st.text.trim()) : [],
        postType: isRecipeMode ? "recipe" : "simple",
      });
      if (review.ok) return { proceed: true, override: false };
      setPostPhase(null); // hide the loader so the review alert is clear
      return await explainReview(review);
    } catch {
      return { proceed: true, override: false }; // the server checks again when posting
    }
  };

  // ── Recipe journey (step by step) ─────────────────────────────────────────
  // 0 Dish → 1 Ingredients → 2 Steps → 3 Details. Each of the first three
  // steps has an AI helper: the user types or just talks, and the AI fills
  // that step. Details (time, servings, classifications) are filled by the AI
  // from everything before it, for the user to review.
  const RECIPE_STEPS = [
    { key: "general", title: "Your dish", icon: "restaurant-outline" },
    { key: "ingredients", title: "Ingredients", icon: "list-outline" },
    { key: "steps", title: "Steps", icon: "flame-outline" },
    { key: "details", title: "Details", icon: "pricetags-outline" },
  ] as const;
  const [recipeStep, setRecipeStep] = useState(0);
  const formScrollRef = React.useRef<ScrollView | null>(null);
  // One recipe = one use of the weekly AI allowance, however many steps use it.
  const aiSessionId = React.useRef(`${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`).current;
  const [aiText,    setAiText]    = useState("");

  // ── Leaving with unsaved work asks first ──────────────────────────────────
  // Cancel, the iOS swipe and Android back all ask "Discard?" once the post
  // has real content (spaces don't count), or — when resubmitting — once
  // something changed. Switching Post/Recipe alone isn't content.
  const draftSnapshot = JSON.stringify([
    postCaption.trim(),
    postMedia?.uri ?? "",
    existingImageUrl ?? "",
    existingVideoUrl ?? "",
    postTitle.trim(),
    cuisine,
    customCuisine.trim(),
    ingredients
      .map((i) => [i.name.trim(), String(i.amount ?? "").trim(), i.unit])
      .filter(([name, amount]) => name || amount),
    steps.map((st) => [st.text.trim(), st.imageUri ?? ""]).filter(([text, uri]) => text || uri),
    cookingTime.trim(),
    servings.trim(),
    mealTypes,
    courses,
    foodCategories,
    allergens,
    dietaryTags,
    aiText.trim(),
  ]);
  const baselineRef = useRef<string | null>(null);
  useEffect(() => {
    if (prefillDone && baselineRef.current === null) baselineRef.current = draftSnapshot;
  }, [prefillDone, draftSnapshot]);
  const hasUnsavedWork = baselineRef.current !== null && draftSnapshot !== baselineRef.current;
  // Set after a successful Share / Resubmit, so leaving isn't asked about.
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    if (leaving) navigation.goBack();
  }, [leaving, navigation]);

  usePreventRemove(hasUnsavedWork && !leaving, ({ data }) => {
    hainAlert(
      isResubmitMode ? "Discard your changes?" : "Discard this post?",
      isResubmitMode
        ? "Your edits won't be saved and your post stays as it was."
        : "What you've added so far will be lost.",
      [
        { text: "Keep editing", style: "cancel" },
        { text: "Discard", style: "destructive", onPress: () => navigation.dispatch(data.action) },
      ],
    );
  });
  const [aiLoading, setAiLoading] = useState(false);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const detailsFilledFor = React.useRef<string | null>(null);
  const voice = useVoiceTranscription();

  // Recipe title must be a real dish name (utils/dishTitle — the server checks too).
  const dishWords = useDishWords();
  const titleError = isRecipeMode && postTitle.trim() ? validateDishTitle(postTitle, dishWords) : null;
  const [titleTouched, setTitleTouched] = useState(false);
  const stepComplete = [
    !!postTitle.trim() && !titleError && (!!postMedia || !!existingImageUrl || !!existingVideoUrl),
    validIngredients.length > 0,
    validSteps.length >= 2,
    true,
  ];
  const stepHint = [
    titleError || "Add a dish photo or video and the dish name.",
    "Add at least one ingredient.",
    "Add at least 2 cooking steps.",
    "",
  ];

  const goToRecipeStep = (next: number) => {
    setRecipeStep(next);
    setAiText("");
    formScrollRef.current?.scrollTo({ y: 0, animated: false });
  };

  const handleAiLimit = (data: any) =>
    hainAlert(
      "Weekly Limit Reached",
      `You've used all ${data.limit} AI recipe drafts for this week. Upgrade for more, or fill this in yourself.`,
      [
        { text: "Not now", style: "cancel" },
        {
          text: "See Plans",
          onPress: () =>
            (navigation as any).navigate("ProfileTab", {
              screen: "Subscriptions",
              params: { initialPlan: "pro" },
            }),
        },
      ],
      { icon: "flash-outline", variant: "warning" },
    );

  /** The step number the next talk on the Steps stage will fill. */
  const firstEmptyStep = steps.findIndex((st) => !st.text.trim());
  const nextStepNumber = (firstEmptyStep === -1 ? steps.length : firstEmptyStep) + 1;

  /** Fills the current step from what the user typed or said. */
  const applyAiToStep = async (spoken?: string) => {
    const section = RECIPE_STEPS[recipeStep].key;
    if (section === "details") return;
    const text = (spoken ?? aiText).trim();
    if (!text) return;
    // Foul words are never sent or saved.
    if (containsBlockedWord(text)) {
      hainAlert("Please Keep It Clean", "Please remove inappropriate language and try again.");
      setAiText("");
      return;
    }
    setAiLoading(true);
    try {
      // On the Steps stage every talk is ONE step — the user decides how many.
      const draft = await recipeDraftApi.draftSection({
        section: section === "steps" ? "step" : section,
        text,
        sessionId: aiSessionId,
        // Always written in English — the user can still talk in Tagalog/Taglish.
        language: "en",
      });
      if (section === "general") {
        if (draft.title) setPostTitle(draft.title);
        if (draft.caption) setPostCaption(draft.caption);
        if (draft.cuisine) {
          setCuisine(draft.cuisine);
          setCustomCuisine("");
        }
      } else if (section === "ingredients") {
        // Add to what's already there (skip names already listed).
        setIngredients((prev) => {
          const kept = prev.filter((i) => i.name.trim());
          const have = new Set(kept.map((i) => i.name.trim().toLowerCase()));
          const added = draft.ingredients
            .filter((i) => !have.has(i.name.toLowerCase()))
            .map((i) => ({ name: i.name, amount: i.amount, unit: i.unit, substitutions: i.substitutions }));
          const next = [...kept, ...added];
          return next.length ? next : prev;
        });
      } else if (section === "steps") {
        // Fill the first empty step (keeps a photo already added to it),
        // otherwise add it as the next step.
        const stepText = draft.steps[0];
        setSteps((prev) => {
          const emptyIdx = prev.findIndex((st) => !st.text.trim());
          if (emptyIdx === -1) return [...prev, { text: stepText }];
          return prev.map((st, i) => (i === emptyIdx ? { ...st, text: stepText } : st));
        });
      }
      setAiText("");
    } catch (error: any) {
      const data = error?.response?.data;
      if (data?.limit_reached) handleAiLimit(data);
      else hainAlert("Couldn't Fill This In", data?.error || "Please check your connection and try again.");
    } finally {
      setAiLoading(false);
    }
  };

  // Tap to talk; when you stop, the AI fills the step right away.
  const handleVoicePress = async () => {
    if (voice.status === "recording") {
      const heard = await voice.stop();
      if (heard) {
        setAiText(heard);
        await applyAiToStep(heard);
      }
    } else if (voice.status === "idle") {
      await voice.start();
    }
  };

  /** Details step: the AI works out time, servings and classifications. */
  const fillDetailsWithAi = async (force = false) => {
    const recipe = {
      title: postTitle.trim(),
      caption: postCaption.trim(),
      cuisine: effectiveCuisine || "",
      ingredients: validIngredients.map((i) => ({ name: i.name, amount: i.amount, unit: i.unit })),
      steps: validSteps.map((st) => st.text.trim()),
    };
    const signature = JSON.stringify(recipe);
    if (!force && detailsFilledFor.current === signature) return;
    detailsFilledFor.current = signature;
    setDetailsLoading(true);
    try {
      const draft = await recipeDraftApi.draftSection({ section: "details", recipe, sessionId: aiSessionId });
      if (draft.cooking_time_minutes && (force || !cookingTime)) setCookingTime(String(draft.cooking_time_minutes));
      if (draft.servings && (force || !servings)) setServings(String(draft.servings));
      if (draft.meal_types.length) setMealTypes(draft.meal_types);
      if (draft.courses.length) setCourses(draft.courses);
      if (draft.food_categories.length) setFoodCategories(draft.food_categories);
      if (draft.allergens.length) setAllergens(draft.allergens);
      if (draft.dietary_tags.length) setDietaryTags(draft.dietary_tags);
    } catch (error: any) {
      detailsFilledFor.current = null;
      const data = error?.response?.data;
      if (data?.limit_reached) handleAiLimit(data);
    } finally {
      setDetailsLoading(false);
    }
  };

  // Full-screen "Ino is writing your recipe" loader while the AI helper works:
  // turning a recording into text, filling the current step, or working out
  // the Details. Not while recording (the stop button must stay usable).
  const assistPhase: "listening" | "writing" | "details" | null =
    voice.status === "transcribing"
      ? "listening"
      : aiLoading
        ? "writing"
        : detailsLoading
          ? "details"
          : null;

  // Reaching Details fills it in automatically (once per version of the recipe).
  useEffect(() => {
    if (isRecipeMode && recipeStep === 3) fillDetailsWithAi();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRecipeMode, recipeStep]);
  const effectiveCuisine = cuisine === "Other" ? customCuisine.trim() : cuisine;

  const hasMedia = !!postMedia || !!existingImageUrl || !!existingVideoUrl;
  const isPostEnabled = isRecipeMode
    ? !!(postTitle.trim() && hasMedia && validIngredients.length > 0 && validSteps.length >= 2)
    : postCaption.trim().length > 0;

  // ─── Media ─────────────────────────────────────────────────────────────────
  const pickMedia = async () => {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== "granted") {
      hainAlert("Permission needed", "Please allow access to your media library.");
      return;
    }

    const launchPicker = async (allowsEditing: boolean) => {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images", "videos"],
        allowsEditing,
        aspect: allowsEditing ? [1, 1] : undefined,
        quality: 0.8,
      });
      if (!result.canceled && result.assets[0]) {
        const asset = result.assets[0];
        const isVideo = asset.type === "video";
        if (isVideo && asset.duration && asset.duration > 300000) {
          hainAlert("Video too long", "Please select a video 5 minutes or shorter.");
          return;
        }
        setMediaIsCropped(allowsEditing);
        setPostMedia({ uri: asset.uri, type: isVideo ? "video" : "image" });
      }
    };

    hainAlert(
      "Select Media",
      "Do you want to crop your image after selecting?",
      [
        { text: "Crop", onPress: () => launchPicker(true) },
        { text: "Use Original", onPress: () => launchPicker(false) },
        { text: "Cancel", style: "cancel" },
      ]
    );
  };

  // ─── Ingredient helpers ─────────────────────────────────────────────────────
  const addIngredient = () =>
    setIngredients((prev) => [...prev, { name: "", amount: "", unit: "", substitutions: [] }]);

  const removeIngredient = (idx: number) => {
    if (ingredients.length === 1) return;
    setIngredients((prev) => prev.filter((_, i) => i !== idx));
    setExpandedSubs((prev) => {
      const next = new Set<number>();
      prev.forEach((i) => {
        if (i < idx) next.add(i);
        else if (i > idx) next.add(i - 1);
      });
      return next;
    });
  };

  const updateIngredient = (idx: number, field: "name" | "amount" | "unit", value: string) =>
    setIngredients((prev) => prev.map((item, i) => i === idx ? { ...item, [field]: value } : item));

  const addSubstitution = (idx: number) =>
    setIngredients((prev) => prev.map((item, i) =>
      i === idx ? { ...item, substitutions: [...item.substitutions, ""] } : item
    ));

  const updateSubstitution = (ingredientIdx: number, subIdx: number, value: string) =>
    setIngredients((prev) => prev.map((item, i) =>
      i === ingredientIdx
        ? { ...item, substitutions: item.substitutions.map((s, j) => j === subIdx ? value : s) }
        : item
    ));

  const removeSubstitution = (ingredientIdx: number, subIdx: number) => {
    setIngredients((prev) => {
      const updated = prev.map((item, i) =>
        i === ingredientIdx
          ? { ...item, substitutions: item.substitutions.filter((_, j) => j !== subIdx) }
          : item
      );
      // Auto-collapse when last substitution is removed
      if (updated[ingredientIdx].substitutions.length === 0) {
        setExpandedSubs((s) => { const n = new Set(s); n.delete(ingredientIdx); return n; });
      }
      return updated;
    });
  };

  // ─── Step helpers ───────────────────────────────────────────────────────────
  const addStep = () => setSteps((prev) => [...prev, { text: "" }]);
  const removeStep = (idx: number) => {
    if (steps.length === 1) return;
    setSteps((prev) => prev.filter((_, i) => i !== idx));
  };
  const updateStep = (idx: number, value: string) =>
    setSteps((prev) => prev.map((s, i) => i === idx ? { ...s, text: value } : s));
  const updateStepImage = (idx: number, uri: string | undefined) =>
    setSteps((prev) => prev.map((s, i) => i === idx ? { ...s, imageUri: uri } : s));

  const pickStepImage = async (idx: number) => {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== "granted") {
      hainAlert("Permission needed", "Please allow access to your media library.");
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsEditing: true,
      aspect: [4, 3],
      quality: 0.8,
    });
    if (!result.canceled && result.assets[0]) {
      updateStepImage(idx, result.assets[0].uri);
    }
  };

  // ─── Toggle chip (multi-select) ─────────────────────────────────────────────
  const toggleMulti = (list: string[], setList: (v: string[]) => void, value: string) =>
    setList(list.includes(value) ? list.filter((x) => x !== value) : [...list, value]);

  // ─── Toggle substitution row visibility ────────────────────────────────────
  const toggleSub = (idx: number) =>
    setExpandedSubs((prev) => {
      const next = new Set(prev);
      next.has(idx) ? next.delete(idx) : next.add(idx);
      return next;
    });

  // Count units (pcs, cloves, cans…) take whole numbers only.
  const checkIngredientAmounts = () => {
    for (const ing of validIngredients) {
      const error = validateAmountForUnit(parseQty(ing.amount, ing.unit), ing.unit);
      if (error) {
        hainAlert("Check the Amount", `${ing.name}: ${error}`);
        return false;
      }
    }
    return true;
  };

  // ─── Submit ─────────────────────────────────────────────────────────────────
  const handleCreatePost = async () => {
    if (creatingPost) return;

    if (!isPostEnabled) {
      if (isRecipeMode) {
        const missing: string[] = [];
        if (!postTitle.trim()) missing.push("dish title");
        if (!hasMedia) missing.push("a photo or video");
        if (validIngredients.length === 0) missing.push("at least one ingredient");
        if (validSteps.length < 2) missing.push("at least 2 cooking steps");
        hainAlert("Almost There!", `Please add: ${missing.join(", ")}.`);
      } else {
        hainAlert("Almost There!", "Please write a caption before posting.");
      }
      return;
    }
    if (isRecipeMode && titleError) {
      setTitleTouched(true);
      hainAlert("Check the dish title", titleError);
      return;
    }
    if (isRecipeMode && !checkIngredientAmounts()) return;

    setCreatingPost(true);
    const review = await reviewBeforeShare();
    if (!review.proceed) {
      setCreatingPost(false);
      setPostPhase(null);
      return;
    }
    try {
      setPostPhase(needsUpload() ? "uploading" : "posting");
      let imageUrl: string | null = null;
      let videoUrl: string | null = null;

      if (postMedia) {
        if (postMedia.type === "video") {
          const r = await uploadApi.uploadVideo(postMedia.uri);
          videoUrl = r.url;
        } else {
          const r = await uploadApi.uploadImage(postMedia.uri);
          imageUrl = r.url;
        }
      }

      const stepImages = await uploadStepImages();

      // Build auto-tags from recipe metadata
      const autoTags: string[] = [];
      if (isRecipeMode) {
        if (effectiveCuisine) autoTags.push(effectiveCuisine);
        autoTags.push(...mealTypes, ...courses, ...foodCategories, ...dietaryTags);
      }

      setPostPhase("posting");
      await submitPost({
        moderationOverride: review.override || undefined,
        title:       isRecipeMode ? postTitle.trim() || null : null,
        description: postCaption.trim() || null,
        image:       imageUrl,
        video:       videoUrl,
        tags:        autoTags.length > 0 ? autoTags : undefined,
        ingredients: isRecipeMode && validIngredients.length > 0
          ? validIngredients.map(({ name, amount, unit, substitutions }) => ({
              name: name.trim(),
              amount: [amount.trim(), unit.trim()].filter(Boolean).join(" "),
              unit: unit.trim() || undefined,
              substitutions: substitutions.filter(s => s.trim()).length > 0
                ? substitutions.filter(s => s.trim())
                : undefined,
            }))
          : null,
        instructions: isRecipeMode && validSteps.length >= 2 ? validSteps : null,
        stepImages,
        visibility:   postVisibility,
        postType:     isRecipeMode ? "recipe" : "simple",
        // Extended metadata
        cuisine:      isRecipeMode ? effectiveCuisine || null : null,
        cookingTime:  isRecipeMode && cookingTime ? parseInt(cookingTime, 10) : null,
        servings:     isRecipeMode && servings ? parseInt(servings, 10) : null,
        mealType:     isRecipeMode && mealTypes.length > 0 ? mealTypes : null,
        course:       isRecipeMode && courses.length > 0 ? courses : null,
        foodCategory: isRecipeMode && foodCategories.length > 0 ? foodCategories : null,
        allergens:    isRecipeMode && allergens.length > 0 ? allergens : null,
        dietaryTags:  isRecipeMode && dietaryTags.length > 0 ? dietaryTags : null,
      });

      // Refresh feed in the background — don't block navigation if it fails
      fetchFeed(true).catch(() => {});
      setLeaving(true); // saved — close without the "Discard?" question
    } catch (error: any) {
      console.error("Error creating post:", error);
      const moderation = error?.response?.data?.moderation as PostReview | undefined;
      if (moderation) explainReview(moderation);
      else hainAlert("Error", "Failed to create post. Please try again.");
    } finally {
      setCreatingPost(false);
      setPostPhase(null);
    }
  };

  // ─── Resubmit ───────────────────────────────────────────────────────────────
  const handleResubmit = async () => {
    if (creatingPost || !resubmitPostId) return;

    if (!isPostEnabled) {
      if (isRecipeMode) {
        const missing: string[] = [];
        if (!postTitle.trim()) missing.push("dish title");
        if (!hasMedia) missing.push("a photo or video");
        if (validIngredients.length === 0) missing.push("at least one ingredient");
        if (validSteps.length < 2) missing.push("at least 2 cooking steps");
        hainAlert("Almost There!", `Please add: ${missing.join(", ")}.`);
      } else {
        hainAlert("Almost There!", "Please write a caption before posting.");
      }
      return;
    }
    if (isRecipeMode && titleError) {
      setTitleTouched(true);
      hainAlert("Check the dish title", titleError);
      return;
    }
    if (isRecipeMode && !checkIngredientAmounts()) return;

    setCreatingPost(true);
    const review = await reviewBeforeShare();
    if (!review.proceed) {
      setCreatingPost(false);
      setPostPhase(null);
      return;
    }
    try {
      setPostPhase(needsUpload() ? "uploading" : "posting");
      let imageUrl: string | null = existingImageUrl;
      let videoUrl: string | null = existingVideoUrl;

      if (postMedia) {
        if (postMedia.type === "video") {
          const r = await uploadApi.uploadVideo(postMedia.uri);
          videoUrl = r.url;
          imageUrl = null;
        } else {
          const r = await uploadApi.uploadImage(postMedia.uri);
          imageUrl = r.url;
          videoUrl = null;
        }
      }

      const stepImages = await uploadStepImages();

      const autoTags: string[] = [];
      if (isRecipeMode) {
        if (effectiveCuisine) autoTags.push(effectiveCuisine);
        autoTags.push(...mealTypes, ...courses, ...foodCategories, ...dietaryTags);
      }

      setPostPhase("posting");
      await feedApi.resubmitPost(resubmitPostId, {
        moderationOverride: review.override || undefined,
        title:        isRecipeMode ? postTitle.trim() || null : null,
        description:  postCaption.trim() || null,
        image:        imageUrl,
        video:        videoUrl,
        tags:         autoTags.length > 0 ? autoTags : undefined,
        ingredients:  isRecipeMode && validIngredients.length > 0
          ? validIngredients.map(({ name, amount, unit, substitutions }) => ({
              name: name.trim(),
              amount: [amount.trim(), unit.trim()].filter(Boolean).join(" "),
              unit: unit.trim() || undefined,
              substitutions: substitutions.filter(s => s.trim()).length > 0
                ? substitutions.filter(s => s.trim())
                : undefined,
            }))
          : null,
        instructions: isRecipeMode && validSteps.length >= 2 ? validSteps : null,
        stepImages,
        visibility:   postVisibility,
        postType:     isRecipeMode ? "recipe" : "simple",
        cuisine:      isRecipeMode ? effectiveCuisine || null : null,
        cookingTime:  isRecipeMode && cookingTime ? parseInt(cookingTime, 10) : null,
        servings:     isRecipeMode && servings ? parseInt(servings, 10) : null,
        mealType:     isRecipeMode && mealTypes.length > 0 ? mealTypes : null,
        course:       isRecipeMode && courses.length > 0 ? courses : null,
        foodCategory: isRecipeMode && foodCategories.length > 0 ? foodCategories : null,
        allergens:    isRecipeMode && allergens.length > 0 ? allergens : null,
        dietaryTags:  isRecipeMode && dietaryTags.length > 0 ? dietaryTags : null,
      });

      setLeaving(true); // saved — close without the "Discard?" question
    } catch (error: any) {
      console.error("Error resubmitting post:", error);
      const moderation = error?.response?.data?.moderation as PostReview | undefined;
      if (moderation) explainReview(moderation);
      else hainAlert("Error", "Failed to resubmit post. Please try again.");
    } finally {
      setCreatingPost(false);
      setPostPhase(null);
    }
  };

  const currentVisibility = VISIBILITY_OPTIONS.find((o) => o.value === postVisibility)!;

  // ─── Render ────────────────────────────────────────────────────────────────
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: "white" }} edges={["top"]}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={{ flex: 1 }}>

        {/* ── Header ── */}
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20, paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: "#f3f4f6" }}>
          <TouchableOpacity onPress={() => navigation.goBack()} activeOpacity={0.6}>
            <Text style={{ fontSize: 15, color: "#9ca3af" }}>Cancel</Text>
          </TouchableOpacity>
          <View style={{ alignItems: "center" }}>
            <Text style={{ fontSize: 16, fontWeight: "700", color: "#111827" }}>
              {isResubmitMode ? "Edit Post" : "New Post"}
            </Text>
            {isResubmitMode && (
              <View style={{ flexDirection: "row", alignItems: "center", marginTop: 2 }}>
                <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: "#f59e0b", marginRight: 4 }} />
                <Text style={{ fontSize: 11, color: "#92400e", fontWeight: "600" }}>1 edit remaining</Text>
              </View>
            )}
          </View>
          <TouchableOpacity
            onPress={isResubmitMode ? handleResubmit : handleCreatePost}
            disabled={creatingPost}
            activeOpacity={0.6}
            style={{ opacity: isPostEnabled ? 1 : 0.3 }}
          >
            {creatingPost
              ? <ActivityIndicator size="small" color="#194132" />
              : <Text style={{ fontSize: 15, fontWeight: "700", color: "#194132" }}>
                  {isResubmitMode ? "Resubmit" : "Share"}
                </Text>
            }
          </TouchableOpacity>
        </View>

        {/* ── Rejection reason banner (resubmit mode only) ── */}
        {isResubmitMode && resubmitPost?.rejectionReason && (
          // Plain text, no box (components/PostStatusNote).
          <PostStatusNote
            status="needs_revision"
            message="Fix what the admin noted below, then resubmit."
            remarks={resubmitPost.rejectionReason}
            style={{ paddingHorizontal: 20, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: "#f3f4f6" }}
          />
        )}

        {/* ── Mode Tabs ── */}
        <View style={{ flexDirection: "row", paddingHorizontal: 20, paddingTop: 14, paddingBottom: 10, gap: 24 }}>
          {(["simple", "recipe"] as const).map((mode) => (
            <TouchableOpacity
              key={mode}
              onPress={() => !isResubmitMode && setPostMode(mode)}
              activeOpacity={isResubmitMode ? 1 : 0.7}
            >
              <Text style={{ fontSize: 15, fontWeight: "600", color: postMode === mode ? "#111827" : "#d1d5db" }}>
                {mode === "simple" ? "Post" : "Recipe"}
              </Text>
              {postMode === mode && (
                <View style={{ height: 2, backgroundColor: "#111827", borderRadius: 2, marginTop: 5 }} />
              )}
            </TouchableOpacity>
          ))}

          {/* Visibility pill — always visible */}
          <View style={{ flex: 1, alignItems: "flex-end" }}>
            <TouchableOpacity
              onPress={() => setShowVisibilityPicker((v) => !v)}
              activeOpacity={0.7}
              style={{ flexDirection: "row", alignItems: "center", backgroundColor: "#f3f4f6", paddingHorizontal: 12, paddingVertical: 6, borderRadius: 20 }}
            >
              <Image source={currentVisibility.icon} style={{ width: 12, height: 12, tintColor: "#6B7280" }} resizeMode="contain" />
              <Text style={{ fontSize: 13, color: "#6b7280", fontWeight: "500", marginLeft: 6 }}>{currentVisibility.label}</Text>
              <Ionicons name={showVisibilityPicker ? "chevron-up" : "chevron-down"} size={10} color="#9ca3af" style={{ marginLeft: 4 }} />
            </TouchableOpacity>

            {showVisibilityPicker && (
              <View style={{
                position: "absolute", top: 36, right: 0, width: 220,
                backgroundColor: "white", borderRadius: 16, zIndex: 30,
                shadowColor: "#000", shadowOpacity: 0.1, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 8,
              }}>
                {VISIBILITY_OPTIONS.map((opt, idx) => (
                  <TouchableOpacity
                    key={opt.value}
                    onPress={() => { setPostVisibility(opt.value); setShowVisibilityPicker(false); }}
                    style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: idx < 2 ? 1 : 0, borderBottomColor: "#f9fafb" }}
                    activeOpacity={0.7}
                  >
                    <Image source={opt.icon} style={{ width: 16, height: 16, tintColor: postVisibility === opt.value ? "#194132" : "#9ca3af" }} resizeMode="contain" />
                    <View style={{ flex: 1, marginLeft: 12 }}>
                      <Text style={{ fontSize: 13, fontWeight: "600", color: postVisibility === opt.value ? "#194132" : "#374151" }}>{opt.label}</Text>
                      <Text style={{ fontSize: 11, color: "#9ca3af", marginTop: 1 }}>{opt.desc}</Text>
                    </View>
                    {postVisibility === opt.value && <Ionicons name="checkmark" size={16} color="#194132" />}
                  </TouchableOpacity>
                ))}
              </View>
            )}
          </View>
        </View>

        <View style={{ height: 1, backgroundColor: "#f3f4f6" }} />

        {/* ── Recipe journey progress: 4 steps ── */}
        {isRecipeMode && (
          <View style={{ paddingHorizontal: 20, paddingTop: 14, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: "#f3f4f6" }}>
            <View style={{ flexDirection: "row", gap: 6 }}>
              {RECIPE_STEPS.map((st, i) => (
                <TouchableOpacity
                  key={st.key}
                  // Go back to any finished step; forward only when the ones before are done.
                  onPress={() => (i <= recipeStep || stepComplete.slice(0, i).every(Boolean)) && goToRecipeStep(i)}
                  activeOpacity={0.7}
                  style={{ flex: 1 }}
                  accessibilityLabel={`Step ${i + 1}: ${st.title}`}
                >
                  <View style={{ height: 4, borderRadius: 2, backgroundColor: i <= recipeStep ? "#194132" : "#e5e7eb" }} />
                  <Text
                    numberOfLines={1}
                    style={{ fontSize: 11, marginTop: 6, fontWeight: i === recipeStep ? "700" : "500", color: i === recipeStep ? "#194132" : "#9ca3af" }}
                  >
                    {i + 1}. {st.title}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        )}

        {/* ── Scrollable Form ── */}
        <ScrollView
          ref={formScrollRef}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: 160 }}
        >
          {/* Media: the dish photo/video is part of step 1 of the recipe journey */}
          {(!isRecipeMode || recipeStep === 0) && (
          <>
          {/* ════════════════════════════
              MEDIA
              ════════════════════════════ */}
          {/* New local media takes priority, then existing uploaded media, then empty state */}
          {isRecipeMode && (postMedia || existingImageUrl) && (
            <View style={{ position: "absolute", top: 12, left: 12, zIndex: 10, backgroundColor: "#194132", borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4 }}>
              <Text style={{ color: "white", fontSize: 11, fontWeight: "700", letterSpacing: 0.5 }}>THUMBNAIL</Text>
            </View>
          )}
          {postMedia ? (
            <View style={!mediaIsCropped && postMedia.type === "image" ? { backgroundColor: "#f3f4f6" } : undefined}>
              {postMedia.type === "image" ? (
                <Image source={{ uri: postMedia.uri }} style={{ width: "100%", height: 340 }} resizeMode="cover" />
              ) : (
                <View style={{ height: 340, backgroundColor: "#0d1117", alignItems: "center", justifyContent: "center" }}>
                  <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: "#194132", alignItems: "center", justifyContent: "center" }}>
                    <Ionicons name="videocam" size={28} color="white" />
                  </View>
                  <Text style={{ color: "#9ca3af", fontSize: 13, marginTop: 10 }}>Video selected</Text>
                </View>
              )}
              <TouchableOpacity
                onPress={() => setPostMedia(null)}
                style={{ position: "absolute", top: 12, right: 12, width: 34, height: 34, borderRadius: 17, backgroundColor: "rgba(0,0,0,0.55)", alignItems: "center", justifyContent: "center" }}
              >
                <Ionicons name="close" size={17} color="white" />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={pickMedia}
                style={{ position: "absolute", bottom: 12, right: 12, flexDirection: "row", alignItems: "center", backgroundColor: "rgba(0,0,0,0.55)", paddingHorizontal: 12, paddingVertical: 6, borderRadius: 20 }}
              >
                <Ionicons name="images-outline" size={14} color="white" />
                <Text style={{ color: "white", fontSize: 12, fontWeight: "500", marginLeft: 5 }}>Change</Text>
              </TouchableOpacity>
            </View>
          ) : existingImageUrl ? (
            <View>
              <Image source={{ uri: existingImageUrl }} style={{ width: "100%", height: 340 }} resizeMode="cover" />
              <TouchableOpacity
                onPress={() => setExistingImageUrl(null)}
                style={{ position: "absolute", top: 12, right: 12, width: 34, height: 34, borderRadius: 17, backgroundColor: "rgba(0,0,0,0.55)", alignItems: "center", justifyContent: "center" }}
              >
                <Ionicons name="close" size={17} color="white" />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={pickMedia}
                style={{ position: "absolute", bottom: 12, right: 12, flexDirection: "row", alignItems: "center", backgroundColor: "rgba(0,0,0,0.55)", paddingHorizontal: 12, paddingVertical: 6, borderRadius: 20 }}
              >
                <Ionicons name="images-outline" size={14} color="white" />
                <Text style={{ color: "white", fontSize: 12, fontWeight: "500", marginLeft: 5 }}>Change</Text>
              </TouchableOpacity>
            </View>
          ) : existingVideoUrl ? (
            <View>
              <View style={{ height: 340, backgroundColor: "#0d1117", alignItems: "center", justifyContent: "center" }}>
                <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: "#194132", alignItems: "center", justifyContent: "center" }}>
                  <Ionicons name="videocam" size={28} color="white" />
                </View>
                <Text style={{ color: "#9ca3af", fontSize: 13, marginTop: 10 }}>Existing video</Text>
              </View>
              <TouchableOpacity
                onPress={() => setExistingVideoUrl(null)}
                style={{ position: "absolute", top: 12, right: 12, width: 34, height: 34, borderRadius: 17, backgroundColor: "rgba(0,0,0,0.55)", alignItems: "center", justifyContent: "center" }}
              >
                <Ionicons name="close" size={17} color="white" />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={pickMedia}
                style={{ position: "absolute", bottom: 12, right: 12, flexDirection: "row", alignItems: "center", backgroundColor: "rgba(0,0,0,0.55)", paddingHorizontal: 12, paddingVertical: 6, borderRadius: 20 }}
              >
                <Ionicons name="images-outline" size={14} color="white" />
                <Text style={{ color: "white", fontSize: 12, fontWeight: "500", marginLeft: 5 }}>Change</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <TouchableOpacity
              onPress={pickMedia}
              activeOpacity={0.6}
              style={{ height: 240, backgroundColor: "#f9fafb", alignItems: "center", justifyContent: "center", borderBottomWidth: 1, borderBottomColor: "#f3f4f6" }}
            >
              <View style={{ width: 60, height: 60, borderRadius: 30, backgroundColor: "#e8f5f0", alignItems: "center", justifyContent: "center", marginBottom: 12 }}>
                <Ionicons name="camera-outline" size={28} color="#194132" />
              </View>
              <Text style={{ fontSize: 15, fontWeight: "600", color: "#374151" }}>
                {isRecipeMode ? "Add Dish Photo / Video" : "Add Photo or Video"}
                {isRecipeMode && <Req />}
              </Text>
              <Text style={{ fontSize: 12, color: "#9ca3af", marginTop: 4 }}>PNG, JPEG · MP4 up to 5 min</Text>
            </TouchableOpacity>
          )}
          </>
          )}

          {/* ════════════════════════════
              SIMPLE POST
              ════════════════════════════ */}
          {!isRecipeMode && (
            <View style={{ paddingHorizontal: 20, paddingTop: 20, paddingBottom: 8 }}>
              {flaggedWords.length > 0 && (
                <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 6, marginBottom: 10 }}>
                  <Ionicons name="alert-circle" size={16} color="#dc2626" style={{ marginTop: 1 }} />
                  <Text style={{ flex: 1, fontSize: 13, color: "#b91c1c", lineHeight: 18 }}>
                    Please remove{" "}
                    <Text style={{ fontWeight: "700" }}>{flaggedWords.map((w) => `“${w}”`).join(", ")}</Text>
                  </Text>
                </View>
              )}
              <TextInput
                placeholder="Share a food memory, tip, or moment..."
                placeholderTextColor="#d1d5db"
                value={postCaption}
                onChangeText={setPostCaption}
                multiline
                textAlignVertical="top"
                style={{ fontSize: 16, color: "#111827", lineHeight: 26, minHeight: 120 }}
              />
            </View>
          )}

          {/* ════════════════════════════
              RECIPE MODE
              ════════════════════════════ */}
          {isRecipeMode && (
            <>
              {/* ── AI helper for the current step (type or just talk) ──
                  A plain section like the rest of the form: no tinted box. */}
              {recipeStep < 3 && (
                <View style={{ paddingHorizontal: 20, paddingTop: 24 }}>
                  <View style={{ flexDirection: "row", alignItems: "center" }}>
                    <Ionicons name="sparkles-outline" size={18} color="#194132" style={{ marginRight: 10 }} />
                    <Text style={{ flex: 1, fontSize: 15, fontWeight: "700", color: "#111827" }} numberOfLines={1}>
                      {recipeStep === 2 ? `Talk through step ${nextStepNumber}` : "Let AI write it for you"}
                    </Text>
                  </View>
                  <Text style={{ fontSize: 12.5, color: "#9ca3af", lineHeight: 18, marginTop: 4, marginLeft: 28 }}>
                    {recipeStep === 0
                      ? "Say the dish name and a little story about it. Taglish is fine."
                      : recipeStep === 1
                        ? "Say all the ingredients you use, with amounts if you know them."
                        : "Say just this one step. Talk again for the next step — you decide how many steps there are."}
                  </Text>
                  <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 8, marginTop: 12 }}>
                    <TouchableOpacity
                      onPress={handleVoicePress}
                      disabled={aiLoading || voice.status === "transcribing"}
                      activeOpacity={0.8}
                      accessibilityLabel={voice.status === "recording" ? "Stop recording" : "Talk"}
                      style={{
                        width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center",
                        backgroundColor: voice.status === "recording" ? "#dc2626" : "#f3f4f6",
                      }}
                    >
                      {voice.status === "transcribing" || aiLoading ? (
                        <ActivityIndicator size="small" color={voice.status === "recording" ? "#fff" : "#194132"} />
                      ) : (
                        <Ionicons
                          name={voice.status === "recording" ? "stop" : "mic-outline"}
                          size={20}
                          color={voice.status === "recording" ? "#fff" : "#194132"}
                        />
                      )}
                    </TouchableOpacity>
                    <TextInput
                      placeholder={
                        voice.status === "recording"
                          ? "Listening… tap ■ when you're done"
                          : recipeStep === 0
                            ? 'e.g. "Adobong manok, recipe ng lola ko"'
                            : recipeStep === 1
                              ? 'e.g. "1 kilo manok, ½ cup toyo, bawang"'
                              : 'e.g. "Igisa ang bawang hanggang mag-golden"'
                      }
                      placeholderTextColor="#9ca3af"
                      value={aiText}
                      onChangeText={setAiText}
                      editable={!aiLoading && voice.status === "idle"}
                      multiline
                      maxLength={4000}
                      style={{ flex: 1, minHeight: 44, maxHeight: 110, backgroundColor: "#f3f4f6", borderRadius: 14, paddingHorizontal: 14, paddingTop: 12, paddingBottom: 10, fontSize: 14, color: "#111827" }}
                    />
                    {!!aiText.trim() && voice.status === "idle" && (
                      <TouchableOpacity
                        onPress={() => applyAiToStep()}
                        disabled={aiLoading}
                        accessibilityLabel="Fill in with AI"
                        style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: "#194132", alignItems: "center", justifyContent: "center", opacity: aiLoading ? 0.5 : 1 }}
                      >
                        <Ionicons name="arrow-up" size={20} color="#fff" />
                      </TouchableOpacity>
                    )}
                  </View>
                  {voice.error && <Text style={{ fontSize: 12, color: "#dc2626", marginTop: 6, marginLeft: 52 }}>{voice.error}</Text>}
                  {aiLoading && <Text style={{ fontSize: 12, color: "#6b7280", marginTop: 6, marginLeft: 52 }}>Filling this in…</Text>}
                  <AiDisclaimer style={{ marginTop: 10, paddingHorizontal: 0 }} />
                </View>
              )}

              {/* ═════ STEP 1 — Your dish ═════ */}
              {recipeStep === 0 && (
              <>
              {/* ── 1. General Info ── */}
              <SectionHeader icon="information-circle-outline" title="General Info" subtitle="Fields marked * are required" />

              <View style={{ paddingHorizontal: 20 }}>
                {/* Dish Title */}
                <View style={{ marginBottom: 16 }}>
                  <Text style={{ fontSize: 11, fontWeight: "600", color: "#9ca3af", textTransform: "uppercase", letterSpacing: 0.8, marginBottom: 8 }}>
                    Dish Title
                    <Req />
                  </Text>
                  <TextInput
                    placeholder="Dish title"
                    placeholderTextColor="#d1d5db"
                    value={postTitle}
                    onChangeText={setPostTitle}
                    onBlur={() => setTitleTouched(true)}
                    style={{ fontSize: 20, fontWeight: "600", color: "#111827", paddingVertical: 4, borderBottomWidth: 1.5, borderBottomColor: titleTouched && titleError ? "#ef4444" : postTitle ? "#194132" : "#e5e7eb" }}
                  />
                  {/* Shown once they leave the field, so it doesn't nag mid-word */}
                  {titleTouched && !!titleError && (
                    <View style={{ flexDirection: "row", alignItems: "flex-start", marginTop: 6 }}>
                      <Ionicons name="alert-circle-outline" size={14} color="#ef4444" style={{ marginRight: 5, marginTop: 2 }} />
                      <Text style={{ flex: 1, fontSize: 13, color: "#ef4444", lineHeight: 18 }}>{titleError}</Text>
                    </View>
                  )}
                </View>

                {/* Short Story / Intro */}
                <View style={{ marginBottom: 16 }}>
                  <Text style={{ fontSize: 11, fontWeight: "600", color: "#9ca3af", textTransform: "uppercase", letterSpacing: 0.8, marginBottom: 8 }}>
                    Short Story / Intro
                  </Text>
                  {flaggedWords.length > 0 && (
                    <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 6, marginBottom: 10 }}>
                      <Ionicons name="alert-circle" size={16} color="#dc2626" style={{ marginTop: 1 }} />
                      <Text style={{ flex: 1, fontSize: 13, color: "#b91c1c", lineHeight: 18 }}>
                        Please remove{" "}
                        <Text style={{ fontWeight: "700" }}>{flaggedWords.map((w) => `“${w}”`).join(", ")}</Text>
                      </Text>
                    </View>
                  )}
                  <TextInput
                    placeholder="Write a caption..."
                    placeholderTextColor="#d1d5db"
                    value={postCaption}
                    onChangeText={setPostCaption}
                    multiline
                    textAlignVertical="top"
                    style={{ fontSize: 15, color: "#111827", lineHeight: 24, minHeight: 80, backgroundColor: "#fafafa", borderRadius: 12, padding: 12 }}
                  />
                </View>

                {/* Cuisine */}
                <View style={{ marginBottom: 4 }}>
                  <Text style={{ fontSize: 11, fontWeight: "600", color: "#9ca3af", textTransform: "uppercase", letterSpacing: 0.8, marginBottom: 8 }}>
                    Cuisine
                  </Text>
                  <TouchableOpacity
                    onPress={() => setShowCuisinePicker(true)}
                    activeOpacity={0.7}
                    style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: "#fafafa", borderRadius: 12, borderWidth: 1, borderColor: "#e5e7eb", paddingHorizontal: 14, paddingVertical: 12 }}
                  >
                    <Text style={{ fontSize: 14, color: effectiveCuisine ? "#111827" : "#d1d5db" }}>
                      {effectiveCuisine || "Select cuisine..."}
                    </Text>
                    {cuisine
                      ? <TouchableOpacity onPress={() => { setCuisine(""); setCustomCuisine(""); }} hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}>
                          <Ionicons name="close-circle" size={16} color="#9ca3af" />
                        </TouchableOpacity>
                      : <Ionicons name="chevron-down" size={16} color="#9ca3af" />
                    }
                  </TouchableOpacity>
                  {cuisine === "Other" && (
                    <TextInput
                      placeholder="Enter cuisine name..."
                      placeholderTextColor="#d1d5db"
                      value={customCuisine}
                      onChangeText={setCustomCuisine}
                      autoFocus
                      style={{ fontSize: 14, color: "#111827", backgroundColor: "#fafafa", borderRadius: 12, borderWidth: 1, borderColor: "#194132", paddingHorizontal: 14, paddingVertical: 12, marginTop: 8 }}
                    />
                  )}
                </View>

              </View>

              </>
              )}

              {/* ═════ STEP 2 — Ingredients ═════ */}
              {recipeStep === 1 && (
              <>
              {/* ── 2. Ingredients ── */}
              <SectionHeader icon="list-outline" title="Ingredients" onAdd={addIngredient} required />

              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 8, paddingHorizontal: 20, marginTop: -4, marginBottom: 8 }}>
                <Text style={{ fontSize: 12, color: "#9ca3af" }}>Show amounts as</Text>
                <MeasurementToggle />
              </View>

              <View style={{ paddingHorizontal: 20 }}>
                {ingredients.map((ing, idx) => (
                  <View key={idx}>
                    {/* Main row: bullet · name · qty · unit · remove */}
                    <View style={{ flexDirection: "row", alignItems: "center", paddingVertical: 10, gap: 8 }}>
                      <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: "#194132", flexShrink: 0 }} />
                      <TextInput
                        placeholder="Ingredient"
                        placeholderTextColor="#d1d5db"
                        value={ing.name}
                        onChangeText={(v) => updateIngredient(idx, "name", v)}
                        style={{ flex: 1, fontSize: 15, color: "#111827", fontWeight: "500", paddingVertical: 8 }}
                      />
                      <AmountInput
                        placeholder="Qty"
                        placeholderTextColor="#d1d5db"
                        value={ing.amount}
                        onChangeText={(v) => updateIngredient(idx, "amount", v)}
                        keyboardType={amountKeyboardFor(ing.unit)}
                        style={{ width: 48, fontSize: 14, color: "#111827", textAlign: "center", backgroundColor: "#f3f4f6", borderRadius: 8, paddingVertical: 8 }}
                      />
                      <TouchableOpacity
                        onPress={() => { setUnitPickerIndex(idx); setShowUnitPicker(true); }}
                        activeOpacity={0.7}
                        style={{ flexDirection: "row", alignItems: "center", backgroundColor: "#f3f4f6", borderRadius: 8, paddingHorizontal: 8, paddingVertical: 8, gap: 2 }}
                      >
                        <Text style={{ fontSize: 13, color: ing.unit ? "#111827" : "#9ca3af", minWidth: 28 }}>
                          {ing.unit || "Unit"}
                        </Text>
                        <Ionicons name="chevron-down" size={11} color="#9ca3af" />
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => removeIngredient(idx)}
                        disabled={ingredients.length === 1}
                        hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                      >
                        <Ionicons name="close" size={16} color={ingredients.length === 1 ? "#e5e7eb" : "#d1d5db"} />
                      </TouchableOpacity>
                    </View>

                    {/* Substitutions (collapsible, multiple) */}
                    {expandedSubs.has(idx) ? (
                      <View style={{ paddingLeft: 14, paddingBottom: 8 }}>
                        {ing.substitutions.map((sub, subIdx) => (
                          <View key={subIdx} style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 4 }}>
                            <Ionicons name="swap-horizontal-outline" size={13} color="#9ca3af" />
                            <TextInput
                              placeholder="Substitute with..."
                              placeholderTextColor="#d1d5db"
                              value={sub}
                              onChangeText={(v) => updateSubstitution(idx, subIdx, v)}
                              style={{ flex: 1, fontSize: 13, color: "#6b7280", paddingVertical: 6 }}
                            />
                            <TouchableOpacity onPress={() => removeSubstitution(idx, subIdx)} hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}>
                              <Ionicons name="close" size={14} color="#d1d5db" />
                            </TouchableOpacity>
                          </View>
                        ))}
                        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingTop: 2 }}>
                          <TouchableOpacity
                            onPress={() => addSubstitution(idx)}
                            activeOpacity={0.6}
                            style={{ flexDirection: "row", alignItems: "center", gap: 4 }}
                          >
                            <Ionicons name="add" size={13} color="#9ca3af" />
                            <Text style={{ fontSize: 12, color: "#9ca3af" }}>add substitute</Text>
                          </TouchableOpacity>
                          <TouchableOpacity onPress={() => toggleSub(idx)} hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}>
                            <Text style={{ fontSize: 11, color: "#d1d5db" }}>done</Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    ) : (
                      <TouchableOpacity
                        onPress={() => {
                          toggleSub(idx);
                          if (ing.substitutions.length === 0) addSubstitution(idx);
                        }}
                        activeOpacity={0.6}
                        style={{ paddingLeft: 14, paddingBottom: 8 }}
                      >
                        <Text style={{ fontSize: 12, color: "#c4c4c4" }}>
                          {(() => {
                            const filled = ing.substitutions.filter((s) => s.trim()).length;
                            return filled > 0
                              ? `${filled} substitute${filled > 1 ? "s" : ""}`
                              : "+ substitute";
                          })()}
                        </Text>
                      </TouchableOpacity>
                    )}

                    {/* Separator */}
                    {idx < ingredients.length - 1 && (
                      <View style={{ height: 1, backgroundColor: "#f3f4f6" }} />
                    )}
                  </View>
                ))}

              </View>

              </>
              )}

              {/* ═════ STEP 3 — Steps (each can have a photo) ═════ */}
              {recipeStep === 2 && (
              <>
              {/* ── 3. Method ── */}
              <SectionHeader icon="flame-outline" title="Steps" subtitle="At least 2 steps · add a photo to any step" onAdd={addStep} required />

              <View style={{ paddingHorizontal: 20 }}>
                {/* Steps */}
                {steps.map((step, idx) => (
                  <View key={idx} style={{ marginBottom: 12 }}>
                    <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
                      <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: "#194132", alignItems: "center", justifyContent: "center", marginTop: 10, flexShrink: 0 }}>
                        <Text style={{ fontSize: 11, fontWeight: "700", color: "white" }}>{idx + 1}</Text>
                      </View>
                      <TextInput
                        placeholder={`Step ${idx + 1} — talk above or type here`}
                        placeholderTextColor="#9ca3af"
                        value={step.text}
                        onChangeText={(v) => updateStep(idx, v)}
                        multiline
                        scrollEnabled={false}
                        textAlignVertical="top"
                        style={{
                          flex: 1,
                          minHeight: 64,
                          fontSize: 15,
                          color: "#111827",
                          lineHeight: 22,
                          paddingHorizontal: 12,
                          paddingTop: 10,
                          paddingBottom: 10,
                          backgroundColor: "#F9FAFB",
                          borderWidth: 1,
                          borderColor: "#E5E7EB",
                          borderRadius: 12,
                        }}
                      />
                      <TouchableOpacity
                        onPress={() => removeStep(idx)}
                        disabled={steps.length === 1}
                        hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                        style={{ marginTop: 10 }}
                      >
                        <Ionicons name="close" size={16} color={steps.length === 1 ? "#e5e7eb" : "#d1d5db"} />
                      </TouchableOpacity>
                    </View>
                    {/* Step image */}
                    <View style={{ marginLeft: 34, marginTop: 6 }}>
                      {step.imageUri ? (
                        <View style={{ borderRadius: 12, overflow: "hidden", backgroundColor: "#f3f4f6" }}>
                          <Image source={{ uri: step.imageUri }} style={{ width: "100%", aspectRatio: 4 / 3 }} resizeMode="cover" />
                          <TouchableOpacity
                            onPress={() => updateStepImage(idx, undefined)}
                            style={{ position: "absolute", top: 8, right: 8, width: 28, height: 28, borderRadius: 14, backgroundColor: "rgba(0,0,0,0.55)", alignItems: "center", justifyContent: "center" }}
                          >
                            <Ionicons name="close" size={14} color="white" />
                          </TouchableOpacity>
                          <TouchableOpacity
                            onPress={() => pickStepImage(idx)}
                            style={{ position: "absolute", bottom: 8, right: 8, flexDirection: "row", alignItems: "center", backgroundColor: "rgba(0,0,0,0.55)", paddingHorizontal: 10, paddingVertical: 5, borderRadius: 16 }}
                          >
                            <Ionicons name="images-outline" size={12} color="white" />
                            <Text style={{ color: "white", fontSize: 11, fontWeight: "500", marginLeft: 4 }}>Change</Text>
                          </TouchableOpacity>
                        </View>
                      ) : (
                        <TouchableOpacity
                          onPress={() => pickStepImage(idx)}
                          style={{ flexDirection: "row", alignItems: "center", paddingVertical: 7, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: "#e5e7eb", borderStyle: "dashed", alignSelf: "flex-start", gap: 6 }}
                          activeOpacity={0.7}
                        >
                          <Ionicons name="camera-outline" size={15} color="#9ca3af" />
                          <Text style={{ fontSize: 12, color: "#9ca3af" }}>Add photo (optional)</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                    {idx < steps.length - 1 && (
                      <View style={{ height: 1, backgroundColor: "#f3f4f6", marginLeft: 34, marginTop: 12 }} />
                    )}
                  </View>
                ))}

              </View>
              </>
              )}

              {/* ═════ STEP 4 — Details (filled in by AI, review & adjust) ═════ */}
              {recipeStep === 3 && (
              <>
              {/* Plain note — no tinted box */}
              <View style={{ marginHorizontal: 20, marginTop: 24, flexDirection: "row", alignItems: "flex-start" }}>
                {detailsLoading ? (
                  <ActivityIndicator size="small" color="#194132" style={{ marginRight: 10, marginTop: 1 }} />
                ) : (
                  <Ionicons name="sparkles-outline" size={18} color="#194132" style={{ marginRight: 10, marginTop: 1 }} />
                )}
                <Text style={{ flex: 1, fontSize: 13, color: "#6b7280", lineHeight: 19 }}>
                  {detailsLoading
                    ? "AI is filling in the details from your recipe…"
                    : "AI filled these in from your dish, ingredients and steps. Change anything that's not right."}
                </Text>
                {!detailsLoading && (
                  <TouchableOpacity onPress={() => fillDetailsWithAi(true)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityLabel="Fill in again with AI">
                    <Ionicons name="refresh" size={18} color="#194132" />
                  </TouchableOpacity>
                )}
              </View>
              <AiDisclaimer style={{ marginTop: 8, textAlign: "left", paddingHorizontal: 0, marginLeft: 48, marginRight: 20 }} />

              <SectionHeader icon="time-outline" title="Time & Servings" />
              <View style={{ paddingHorizontal: 20 }}>
                {/* Cooking Time + Servings */}
                <View style={{ flexDirection: "row", gap: 12, marginBottom: 4 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 11, fontWeight: "600", color: "#9ca3af", textTransform: "uppercase", letterSpacing: 0.8, marginBottom: 8 }}>
                      Cooking Time
                    </Text>
                    <View style={{ flexDirection: "row", alignItems: "center", backgroundColor: "#fafafa", borderRadius: 10, borderWidth: 1, borderColor: "#e5e7eb", overflow: "hidden" }}>
                      <TouchableOpacity
                        onPress={() => {
                          const v = Math.max(0, (parseInt(cookingTime || "0", 10)) - 5);
                          setCookingTime(v === 0 ? "" : String(v));
                        }}
                        activeOpacity={0.6}
                        style={{ paddingHorizontal: 10, paddingVertical: 8, backgroundColor: "#f3f4f6" }}
                      >
                        <Ionicons name="remove" size={14} color="#6b7280" />
                      </TouchableOpacity>
                      <View style={{ flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center" }}>
                        <TextInput
                          placeholder="—"
                          placeholderTextColor="#d1d5db"
                          value={cookingTime}
                          onChangeText={(v) => setCookingTime(v.replace(/\D/g, ""))}
                          keyboardType="number-pad"
                          style={{ fontSize: 13, fontWeight: "600", color: "#111827", textAlign: "center", minWidth: 28 }}
                        />
                        {cookingTime ? <Text style={{ fontSize: 11, color: "#9ca3af", marginLeft: 3 }}>min</Text> : null}
                      </View>
                      <TouchableOpacity
                        onPress={() => {
                          const v = (parseInt(cookingTime || "0", 10)) + 5;
                          setCookingTime(String(v));
                        }}
                        activeOpacity={0.6}
                        style={{ paddingHorizontal: 10, paddingVertical: 8, backgroundColor: "#f3f4f6" }}
                      >
                        <Ionicons name="add" size={14} color="#194132" />
                      </TouchableOpacity>
                    </View>
                  </View>

                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 11, fontWeight: "600", color: "#9ca3af", textTransform: "uppercase", letterSpacing: 0.8, marginBottom: 8 }}>
                      Servings
                    </Text>
                    <View style={{ flexDirection: "row", alignItems: "center", backgroundColor: "#fafafa", borderRadius: 10, borderWidth: 1, borderColor: "#e5e7eb", overflow: "hidden" }}>
                      <TouchableOpacity
                        onPress={() => {
                          const v = Math.max(1, (parseInt(servings || "1", 10)) - 1);
                          setServings(String(v));
                        }}
                        activeOpacity={0.6}
                        style={{ paddingHorizontal: 10, paddingVertical: 8, backgroundColor: "#f3f4f6" }}
                      >
                        <Ionicons name="remove" size={14} color="#6b7280" />
                      </TouchableOpacity>
                      <View style={{ flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center" }}>
                        <TextInput
                          placeholder="—"
                          placeholderTextColor="#d1d5db"
                          value={servings}
                          onChangeText={(v) => setServings(v.replace(/\D/g, ""))}
                          keyboardType="number-pad"
                          style={{ fontSize: 13, fontWeight: "600", color: "#111827", textAlign: "center", minWidth: 28 }}
                        />
                        {servings ? <Text style={{ fontSize: 11, color: "#9ca3af", marginLeft: 3 }}>pax</Text> : null}
                      </View>
                      <TouchableOpacity
                        onPress={() => {
                          const v = (parseInt(servings || "0", 10)) + 1;
                          setServings(String(v));
                        }}
                        activeOpacity={0.6}
                        style={{ paddingHorizontal: 10, paddingVertical: 8, backgroundColor: "#f3f4f6" }}
                      >
                        <Ionicons name="add" size={14} color="#194132" />
                      </TouchableOpacity>
                    </View>
                  </View>
                </View>
              </View>

              <Divider />

              {/* ── 4. Classifications ── */}
              <SectionHeader icon="grid-outline" title="Classifications" subtitle="Helps others discover your recipe" />

              <View style={{ paddingHorizontal: 20 }}>
                {/* Meal Type */}
                <View style={{ marginBottom: 16 }}>
                  <Text style={{ fontSize: 11, fontWeight: "600", color: "#9ca3af", textTransform: "uppercase", letterSpacing: 0.8, marginBottom: 8 }}>
                    Meal Type
                  </Text>
                  <TouchableOpacity
                    onPress={() => setShowMealTypePicker(true)}
                    activeOpacity={0.7}
                    style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: "#fafafa", borderRadius: 12, borderWidth: 1, borderColor: "#e5e7eb", paddingHorizontal: 14, paddingVertical: 12 }}
                  >
                    <Text style={{ fontSize: 14, color: mealTypes.length > 0 ? "#111827" : "#d1d5db", flex: 1 }} numberOfLines={1}>
                      {mealTypes.length > 0 ? `${mealTypes.length} selected` : "Select meal type(s)..."}
                    </Text>
                    <Ionicons name="chevron-down" size={16} color="#9ca3af" />
                  </TouchableOpacity>
                  {mealTypes.length > 0 && (
                    <View style={{ flexDirection: "row", flexWrap: "wrap", marginTop: 8, gap: 6 }}>
                      {mealTypes.map((m) => (
                        <View key={m} style={{ flexDirection: "row", alignItems: "center", backgroundColor: "#EEF8F5", paddingHorizontal: 10, paddingVertical: 4, borderRadius: 20 }}>
                          <Text style={{ fontSize: 12, fontWeight: "600", color: "#194132" }}>{m}</Text>
                          <TouchableOpacity onPress={() => toggleMulti(mealTypes, setMealTypes, m)} hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}>
                            <Ionicons name="close" size={12} color="#194132" style={{ marginLeft: 5 }} />
                          </TouchableOpacity>
                        </View>
                      ))}
                    </View>
                  )}
                </View>

                {/* Course */}
                <View style={{ marginBottom: 16 }}>
                  <Text style={{ fontSize: 11, fontWeight: "600", color: "#9ca3af", textTransform: "uppercase", letterSpacing: 0.8, marginBottom: 8 }}>
                    Course
                  </Text>
                  <TouchableOpacity
                    onPress={() => setShowCoursePicker(true)}
                    activeOpacity={0.7}
                    style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: "#fafafa", borderRadius: 12, borderWidth: 1, borderColor: "#e5e7eb", paddingHorizontal: 14, paddingVertical: 12 }}
                  >
                    <Text style={{ fontSize: 14, color: courses.length > 0 ? "#111827" : "#d1d5db", flex: 1 }} numberOfLines={1}>
                      {courses.length > 0 ? `${courses.length} selected` : "Select course(s)..."}
                    </Text>
                    <Ionicons name="chevron-down" size={16} color="#9ca3af" />
                  </TouchableOpacity>
                  {courses.length > 0 && (
                    <View style={{ flexDirection: "row", flexWrap: "wrap", marginTop: 8, gap: 6 }}>
                      {courses.map((c) => (
                        <View key={c} style={{ flexDirection: "row", alignItems: "center", backgroundColor: "#EEF8F5", paddingHorizontal: 10, paddingVertical: 4, borderRadius: 20 }}>
                          <Text style={{ fontSize: 12, fontWeight: "600", color: "#194132" }}>{c}</Text>
                          <TouchableOpacity onPress={() => toggleMulti(courses, setCourses, c)} hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}>
                            <Ionicons name="close" size={12} color="#194132" style={{ marginLeft: 5 }} />
                          </TouchableOpacity>
                        </View>
                      ))}
                    </View>
                  )}
                </View>

                {/* Food Category */}
                <View style={{ marginBottom: 4 }}>
                  <Text style={{ fontSize: 11, fontWeight: "600", color: "#9ca3af", textTransform: "uppercase", letterSpacing: 0.8, marginBottom: 8 }}>
                    Food Category
                  </Text>
                  <TouchableOpacity
                    onPress={() => setShowFoodCategoryPicker(true)}
                    activeOpacity={0.7}
                    style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: "#fafafa", borderRadius: 12, borderWidth: 1, borderColor: "#e5e7eb", paddingHorizontal: 14, paddingVertical: 12 }}
                  >
                    <Text style={{ fontSize: 14, color: foodCategories.length > 0 ? "#111827" : "#d1d5db", flex: 1 }} numberOfLines={1}>
                      {foodCategories.length > 0 ? `${foodCategories.length} selected` : "Select food category(s)..."}
                    </Text>
                    <Ionicons name="chevron-down" size={16} color="#9ca3af" />
                  </TouchableOpacity>
                  {foodCategories.length > 0 && (
                    <View style={{ flexDirection: "row", flexWrap: "wrap", marginTop: 8, gap: 6 }}>
                      {foodCategories.map((c) => (
                        <View key={c} style={{ flexDirection: "row", alignItems: "center", backgroundColor: "#EEF8F5", paddingHorizontal: 10, paddingVertical: 4, borderRadius: 20 }}>
                          <Text style={{ fontSize: 12, fontWeight: "600", color: "#194132" }}>{c}</Text>
                          <TouchableOpacity onPress={() => toggleMulti(foodCategories, setFoodCategories, c)} hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}>
                            <Ionicons name="close" size={12} color="#194132" style={{ marginLeft: 5 }} />
                          </TouchableOpacity>
                        </View>
                      ))}
                    </View>
                  )}
                </View>
              </View>

              <Divider />

              {/* ── 5. Smart Tags ── */}
              <SectionHeader icon="pricetags-outline" title="Smart Tags" subtitle="AI-powered discoverability" />

              <View style={{ paddingHorizontal: 20 }}>
                {/* AI tags can be wrong: ask the user to check them. */}
                <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 6, marginBottom: 14 }}>
                  <Ionicons name="information-circle-outline" size={16} color="#6b7280" style={{ marginTop: 1 }} />
                  <Text style={{ flex: 1, fontSize: 12, color: "#6b7280", lineHeight: 17 }}>
                    These tags are suggested by AI and may not always be accurate. Please check them against your
                    ingredients before sharing.
                  </Text>
                </View>
                {/* Allergens */}
                <View style={{ marginBottom: 16 }}>
                  <Text style={{ fontSize: 11, fontWeight: "600", color: "#9ca3af", textTransform: "uppercase", letterSpacing: 0.8, marginBottom: 8 }}>
                    Allergens
                  </Text>
                  <TouchableOpacity
                    onPress={() => setShowAllergenPicker(true)}
                    activeOpacity={0.7}
                    style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: "#fafafa", borderRadius: 12, borderWidth: 1, borderColor: "#e5e7eb", paddingHorizontal: 14, paddingVertical: 12 }}
                  >
                    <Text style={{ fontSize: 14, color: allergens.length > 0 ? "#111827" : "#d1d5db", flex: 1 }} numberOfLines={1}>
                      {allergens.length > 0 ? `${allergens.length} selected` : "Select allergens..."}
                    </Text>
                    <Ionicons name="chevron-down" size={16} color="#9ca3af" />
                  </TouchableOpacity>
                  {allergens.length > 0 && (
                    <View style={{ flexDirection: "row", flexWrap: "wrap", marginTop: 8, gap: 6 }}>
                      {allergens.map((a) => (
                        <View key={a} style={{ flexDirection: "row", alignItems: "center", backgroundColor: "#EEF8F5", paddingHorizontal: 10, paddingVertical: 4, borderRadius: 20 }}>
                          <Text style={{ fontSize: 12, fontWeight: "600", color: "#194132" }}>{a}</Text>
                          <TouchableOpacity onPress={() => toggleMulti(allergens, setAllergens, a)} hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}>
                            <Ionicons name="close" size={12} color="#194132" style={{ marginLeft: 5 }} />
                          </TouchableOpacity>
                        </View>
                      ))}
                    </View>
                  )}
                </View>

                {/* Dietary Tags */}
                <View style={{ marginBottom: 4 }}>
                  <Text style={{ fontSize: 11, fontWeight: "600", color: "#9ca3af", textTransform: "uppercase", letterSpacing: 0.8, marginBottom: 8 }}>
                    Dietary Tags
                  </Text>
                  <TouchableOpacity
                    onPress={() => setShowDietaryPicker(true)}
                    activeOpacity={0.7}
                    style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: "#fafafa", borderRadius: 12, borderWidth: 1, borderColor: "#e5e7eb", paddingHorizontal: 14, paddingVertical: 12 }}
                  >
                    <Text style={{ fontSize: 14, color: dietaryTags.length > 0 ? "#111827" : "#d1d5db", flex: 1 }} numberOfLines={1}>
                      {dietaryTags.length > 0 ? `${dietaryTags.length} selected` : "Select dietary tags..."}
                    </Text>
                    <Ionicons name="chevron-down" size={16} color="#9ca3af" />
                  </TouchableOpacity>
                  {dietaryTags.length > 0 && (
                    <View style={{ flexDirection: "row", flexWrap: "wrap", marginTop: 8, gap: 6 }}>
                      {dietaryTags.map((d) => (
                        <View key={d} style={{ flexDirection: "row", alignItems: "center", backgroundColor: "#EEF8F5", paddingHorizontal: 10, paddingVertical: 4, borderRadius: 20 }}>
                          <Text style={{ fontSize: 12, fontWeight: "600", color: "#194132" }}>{d}</Text>
                          <TouchableOpacity onPress={() => toggleMulti(dietaryTags, setDietaryTags, d)} hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}>
                            <Ionicons name="close" size={12} color="#194132" style={{ marginLeft: 5 }} />
                          </TouchableOpacity>
                        </View>
                      ))}
                    </View>
                  )}
                </View>
              </View>
              </>
              )}
            </>
          )}
        </ScrollView>

        {/* ── Recipe journey: Back / Next ── */}
        {isRecipeMode && (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 20, paddingTop: 10, paddingBottom: Math.max(insets.bottom, 14), borderTopWidth: 1, borderTopColor: "#f3f4f6", backgroundColor: "#fff" }}>
            {recipeStep > 0 && (
              <TouchableOpacity
                onPress={() => goToRecipeStep(recipeStep - 1)}
                activeOpacity={0.7}
                style={{ height: 48, paddingHorizontal: 20, borderRadius: 24, borderWidth: 1, borderColor: "#e5e7eb", alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 4 }}
              >
                <Ionicons name="chevron-back" size={18} color="#374151" />
                <Text style={{ fontSize: 15, fontWeight: "600", color: "#374151" }}>Back</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              onPress={() => {
                if (recipeStep === RECIPE_STEPS.length - 1) {
                  (isResubmitMode ? handleResubmit : handleCreatePost)();
                  return;
                }
                if (!stepComplete[recipeStep]) {
                  hainAlert("Almost There!", stepHint[recipeStep]);
                  return;
                }
                goToRecipeStep(recipeStep + 1);
              }}
              disabled={creatingPost || detailsLoading}
              activeOpacity={0.85}
              style={{
                flex: 1, height: 48, borderRadius: 24, backgroundColor: "#194132",
                alignItems: "center", justifyContent: "center", flexDirection: "row", gap: 6,
                opacity: stepComplete[recipeStep] && !detailsLoading ? 1 : 0.5,
              }}
            >
              {creatingPost ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <>
                  <Text style={{ fontSize: 15, fontWeight: "700", color: "#fff" }}>
                    {recipeStep === RECIPE_STEPS.length - 1
                      ? isResubmitMode ? "Resubmit" : "Share recipe"
                      : `Next: ${RECIPE_STEPS[recipeStep + 1].title}`}
                  </Text>
                  {recipeStep < RECIPE_STEPS.length - 1 && <Ionicons name="chevron-forward" size={18} color="#fff" />}
                </>
              )}
            </TouchableOpacity>
          </View>
        )}
      </KeyboardAvoidingView>

      {/* ── Cuisine Picker Modal ── */}
      <SheetModal visible={showCuisinePicker} transparent animationType="slide" onRequestClose={() => setShowCuisinePicker(false)}>
        <TouchableOpacity style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.65)" }} activeOpacity={1} onPress={() => setShowCuisinePicker(false)}>
          <SheetSlide style={{ position: "absolute", bottom: 0, left: 0, right: 0, backgroundColor: "white", borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingBottom: 36 }}>
            <View style={{ width: 36, height: 4, borderRadius: 2, backgroundColor: "#e5e7eb", alignSelf: "center", marginTop: 10, marginBottom: 8 }} />
            <Text style={{ fontSize: 15, fontWeight: "700", color: "#111827", paddingHorizontal: 20, paddingBottom: 12 }}>Select Cuisine</Text>
            <ScrollView style={{ maxHeight: 360 }} showsVerticalScrollIndicator={false}>
              {options.cuisines.map((item, idx) => {
                const selected = cuisine === item;
                return (
                  <TouchableOpacity
                    key={item}
                    onPress={() => { setCuisine(selected ? "" : item); if (item !== "Other") setCustomCuisine(""); setShowCuisinePicker(false); }}
                    activeOpacity={0.7}
                    style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20, paddingVertical: 14, borderTopWidth: idx === 0 ? 1 : 0, borderBottomWidth: 1, borderColor: "#f3f4f6" }}
                  >
                    <Text style={{ fontSize: 15, color: selected ? "#194132" : "#374151", fontWeight: selected ? "600" : "400" }}>{item}</Text>
                    {selected && <Ionicons name="checkmark" size={18} color="#194132" />}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </SheetSlide>
        </TouchableOpacity>
      </SheetModal>

      {/* ── Meal Type Picker Modal ── */}
      <SheetModal visible={showMealTypePicker} transparent animationType="slide" onRequestClose={() => setShowMealTypePicker(false)}>
        <TouchableOpacity style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.65)" }} activeOpacity={1} onPress={() => setShowMealTypePicker(false)}>
          <SheetSlide style={{ position: "absolute", bottom: 0, left: 0, right: 0, backgroundColor: "white", borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingBottom: 36 }}>
            <View style={{ width: 36, height: 4, borderRadius: 2, backgroundColor: "#e5e7eb", alignSelf: "center", marginTop: 10, marginBottom: 8 }} />
            <Text style={{ fontSize: 15, fontWeight: "700", color: "#111827", paddingHorizontal: 20, paddingBottom: 4 }}>Meal Type</Text>
            <Text style={{ fontSize: 12, color: "#9ca3af", paddingHorizontal: 20, paddingBottom: 12 }}>Select all that apply</Text>
            <ScrollView style={{ maxHeight: 340 }} showsVerticalScrollIndicator={false}>
              {options.mealTypes.map((item, idx) => {
                const selected = mealTypes.includes(item);
                return (
                  <TouchableOpacity
                    key={item}
                    onPress={() => toggleMulti(mealTypes, setMealTypes, item)}
                    activeOpacity={0.7}
                    style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingVertical: 14, borderTopWidth: idx === 0 ? 1 : 0, borderBottomWidth: 1, borderColor: "#f3f4f6" }}
                  >
                    <View style={{ width: 20, height: 20, borderRadius: 5, borderWidth: 2, borderColor: selected ? "#000000" : "#d1d5db", backgroundColor: selected ? "#000000" : "white", alignItems: "center", justifyContent: "center", marginRight: 14 }}>
                      {selected && <Ionicons name="checkmark" size={13} color="white" />}
                    </View>
                    <Text style={{ fontSize: 15, color: selected ? "#194132" : "#374151", fontWeight: selected ? "600" : "400" }}>{item}</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
            <TouchableOpacity onPress={() => setShowMealTypePicker(false)} style={{ marginHorizontal: 20, marginTop: 16, paddingVertical: 14, borderRadius: 14, backgroundColor: "#194132", alignItems: "center" }} activeOpacity={0.8}>
              <Text style={{ fontSize: 15, fontWeight: "700", color: "white" }}>Done</Text>
            </TouchableOpacity>
          </SheetSlide>
        </TouchableOpacity>
      </SheetModal>

      {/* ── Course Picker Modal ── */}
      <SheetModal visible={showCoursePicker} transparent animationType="slide" onRequestClose={() => setShowCoursePicker(false)}>
        <TouchableOpacity style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.65)" }} activeOpacity={1} onPress={() => setShowCoursePicker(false)}>
          <SheetSlide style={{ position: "absolute", bottom: 0, left: 0, right: 0, backgroundColor: "white", borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingBottom: 36 }}>
            <View style={{ width: 36, height: 4, borderRadius: 2, backgroundColor: "#e5e7eb", alignSelf: "center", marginTop: 10, marginBottom: 8 }} />
            <Text style={{ fontSize: 15, fontWeight: "700", color: "#111827", paddingHorizontal: 20, paddingBottom: 4 }}>Course</Text>
            <Text style={{ fontSize: 12, color: "#9ca3af", paddingHorizontal: 20, paddingBottom: 12 }}>Select all that apply</Text>
            <ScrollView style={{ maxHeight: 340 }} showsVerticalScrollIndicator={false}>
              {options.courses.map((item, idx) => {
                const selected = courses.includes(item);
                return (
                  <TouchableOpacity
                    key={item}
                    onPress={() => toggleMulti(courses, setCourses, item)}
                    activeOpacity={0.7}
                    style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingVertical: 14, borderTopWidth: idx === 0 ? 1 : 0, borderBottomWidth: 1, borderColor: "#f3f4f6" }}
                  >
                    <View style={{ width: 20, height: 20, borderRadius: 5, borderWidth: 2, borderColor: selected ? "#000000" : "#d1d5db", backgroundColor: selected ? "#000000" : "white", alignItems: "center", justifyContent: "center", marginRight: 14 }}>
                      {selected && <Ionicons name="checkmark" size={13} color="white" />}
                    </View>
                    <Text style={{ fontSize: 15, color: selected ? "#194132" : "#374151", fontWeight: selected ? "600" : "400" }}>{item}</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
            <TouchableOpacity onPress={() => setShowCoursePicker(false)} style={{ marginHorizontal: 20, marginTop: 16, paddingVertical: 14, borderRadius: 14, backgroundColor: "#194132", alignItems: "center" }} activeOpacity={0.8}>
              <Text style={{ fontSize: 15, fontWeight: "700", color: "white" }}>Done</Text>
            </TouchableOpacity>
          </SheetSlide>
        </TouchableOpacity>
      </SheetModal>

      {/* ── Food Category Picker Modal ── */}
      <SheetModal visible={showFoodCategoryPicker} transparent animationType="slide" onRequestClose={() => setShowFoodCategoryPicker(false)}>
        <TouchableOpacity style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.65)" }} activeOpacity={1} onPress={() => setShowFoodCategoryPicker(false)}>
          <SheetSlide style={{ position: "absolute", bottom: 0, left: 0, right: 0, backgroundColor: "white", borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingBottom: 36 }}>
            <View style={{ width: 36, height: 4, borderRadius: 2, backgroundColor: "#e5e7eb", alignSelf: "center", marginTop: 10, marginBottom: 8 }} />
            <Text style={{ fontSize: 15, fontWeight: "700", color: "#111827", paddingHorizontal: 20, paddingBottom: 4 }}>Food Category</Text>
            <Text style={{ fontSize: 12, color: "#9ca3af", paddingHorizontal: 20, paddingBottom: 12 }}>Select all that apply</Text>
            <ScrollView style={{ maxHeight: 340 }} showsVerticalScrollIndicator={false}>
              {options.foodCategories.map((item, idx) => {
                const selected = foodCategories.includes(item);
                return (
                  <TouchableOpacity
                    key={item}
                    onPress={() => toggleMulti(foodCategories, setFoodCategories, item)}
                    activeOpacity={0.7}
                    style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingVertical: 14, borderTopWidth: idx === 0 ? 1 : 0, borderBottomWidth: 1, borderColor: "#f3f4f6" }}
                  >
                    <View style={{ width: 20, height: 20, borderRadius: 5, borderWidth: 2, borderColor: selected ? "#000000" : "#d1d5db", backgroundColor: selected ? "#000000" : "white", alignItems: "center", justifyContent: "center", marginRight: 14 }}>
                      {selected && <Ionicons name="checkmark" size={13} color="white" />}
                    </View>
                    <Text style={{ fontSize: 15, color: selected ? "#194132" : "#374151", fontWeight: selected ? "600" : "400" }}>{item}</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
            <TouchableOpacity onPress={() => setShowFoodCategoryPicker(false)} style={{ marginHorizontal: 20, marginTop: 16, paddingVertical: 14, borderRadius: 14, backgroundColor: "#194132", alignItems: "center" }} activeOpacity={0.8}>
              <Text style={{ fontSize: 15, fontWeight: "700", color: "white" }}>Done</Text>
            </TouchableOpacity>
          </SheetSlide>
        </TouchableOpacity>
      </SheetModal>

      {/* ── Allergen Picker Modal ── */}
      <SheetModal visible={showAllergenPicker} transparent animationType="slide" onRequestClose={() => setShowAllergenPicker(false)}>
        <TouchableOpacity style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.65)" }} activeOpacity={1} onPress={() => setShowAllergenPicker(false)}>
          <SheetSlide style={{ position: "absolute", bottom: 0, left: 0, right: 0, backgroundColor: "white", borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingBottom: 36 }}>
            <View style={{ width: 36, height: 4, borderRadius: 2, backgroundColor: "#e5e7eb", alignSelf: "center", marginTop: 10, marginBottom: 8 }} />
            <Text style={{ fontSize: 15, fontWeight: "700", color: "#111827", paddingHorizontal: 20, paddingBottom: 4 }}>Allergens</Text>
            <Text style={{ fontSize: 12, color: "#9ca3af", paddingHorizontal: 20, paddingBottom: 12 }}>Select all that apply</Text>
            <ScrollView style={{ maxHeight: 360 }} showsVerticalScrollIndicator={false}>
              {options.allergens.map((item, idx) => {
                const selected = allergens.includes(item);
                return (
                  <TouchableOpacity
                    key={item}
                    onPress={() => toggleMulti(allergens, setAllergens, item)}
                    activeOpacity={0.7}
                    style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingVertical: 14, borderTopWidth: idx === 0 ? 1 : 0, borderBottomWidth: 1, borderColor: "#f3f4f6" }}
                  >
                    <View style={{ width: 20, height: 20, borderRadius: 5, borderWidth: 2, borderColor: selected ? "#000000" : "#d1d5db", backgroundColor: selected ? "#000000" : "white", alignItems: "center", justifyContent: "center", marginRight: 14 }}>
                      {selected && <Ionicons name="checkmark" size={13} color="white" />}
                    </View>
                    <Text style={{ fontSize: 15, color: selected ? "#194132" : "#374151", fontWeight: selected ? "600" : "400" }}>{item}</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
            <TouchableOpacity onPress={() => setShowAllergenPicker(false)} style={{ marginHorizontal: 20, marginTop: 16, paddingVertical: 14, borderRadius: 14, backgroundColor: "#194132", alignItems: "center" }} activeOpacity={0.8}>
              <Text style={{ fontSize: 15, fontWeight: "700", color: "white" }}>Done</Text>
            </TouchableOpacity>
          </SheetSlide>
        </TouchableOpacity>
      </SheetModal>

      {/* ── Dietary Tags Picker Modal ── */}
      <SheetModal visible={showDietaryPicker} transparent animationType="slide" onRequestClose={() => setShowDietaryPicker(false)}>
        <TouchableOpacity style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.65)" }} activeOpacity={1} onPress={() => setShowDietaryPicker(false)}>
          <SheetSlide style={{ position: "absolute", bottom: 0, left: 0, right: 0, backgroundColor: "white", borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingBottom: 36 }}>
            <View style={{ width: 36, height: 4, borderRadius: 2, backgroundColor: "#e5e7eb", alignSelf: "center", marginTop: 10, marginBottom: 8 }} />
            <Text style={{ fontSize: 15, fontWeight: "700", color: "#111827", paddingHorizontal: 20, paddingBottom: 4 }}>Dietary Tags</Text>
            <Text style={{ fontSize: 12, color: "#9ca3af", paddingHorizontal: 20, paddingBottom: 12 }}>Select all that apply</Text>
            <ScrollView style={{ maxHeight: 360 }} showsVerticalScrollIndicator={false}>
              {options.dietaryTags.map((item, idx) => {
                const selected = dietaryTags.includes(item);
                return (
                  <TouchableOpacity
                    key={item}
                    onPress={() => toggleMulti(dietaryTags, setDietaryTags, item)}
                    activeOpacity={0.7}
                    style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingVertical: 14, borderTopWidth: idx === 0 ? 1 : 0, borderBottomWidth: 1, borderColor: "#f3f4f6" }}
                  >
                    <View style={{ width: 20, height: 20, borderRadius: 5, borderWidth: 2, borderColor: selected ? "#000000" : "#d1d5db", backgroundColor: selected ? "#000000" : "white", alignItems: "center", justifyContent: "center", marginRight: 14 }}>
                      {selected && <Ionicons name="checkmark" size={13} color="white" />}
                    </View>
                    <Text style={{ fontSize: 15, color: selected ? "#194132" : "#374151", fontWeight: selected ? "600" : "400" }}>{item}</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
            <TouchableOpacity onPress={() => setShowDietaryPicker(false)} style={{ marginHorizontal: 20, marginTop: 16, paddingVertical: 14, borderRadius: 14, backgroundColor: "#194132", alignItems: "center" }} activeOpacity={0.8}>
              <Text style={{ fontSize: 15, fontWeight: "700", color: "white" }}>Done</Text>
            </TouchableOpacity>
          </SheetSlide>
        </TouchableOpacity>
      </SheetModal>

      {/* ── Unit Picker Modal ── */}
      <SheetModal
        visible={showUnitPicker}
        transparent
        animationType="slide"
        onRequestClose={() => setShowUnitPicker(false)}
      >
        <TouchableOpacity
          style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.65)" }}
          activeOpacity={1}
          onPress={() => setShowUnitPicker(false)}
        >
          <SheetSlide style={{ position: "absolute", bottom: 0, left: 0, right: 0, backgroundColor: "white", borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingBottom: 36 }}>
            <View style={{ width: 36, height: 4, borderRadius: 2, backgroundColor: "#e5e7eb", alignSelf: "center", marginTop: 10, marginBottom: 8 }} />
            <Text style={{ fontSize: 15, fontWeight: "700", color: "#111827", paddingHorizontal: 20, paddingBottom: 12 }}>Select Unit</Text>
            <FlatList
              data={options.units}
              keyExtractor={(item) => item}
              numColumns={4}
              contentContainerStyle={{ paddingHorizontal: 16 }}
              renderItem={({ item }) => {
                const isSelected = unitPickerIndex !== null && ingredients[unitPickerIndex]?.unit === item;
                return (
                  <TouchableOpacity
                    onPress={() => {
                      if (unitPickerIndex !== null) updateIngredient(unitPickerIndex, "unit", item);
                      setShowUnitPicker(false);
                    }}
                    style={{
                      flex: 1, margin: 5, paddingVertical: 10,
                      backgroundColor: isSelected ? "#194132" : "#f3f4f6",
                      borderRadius: 10, alignItems: "center",
                    }}
                    activeOpacity={0.7}
                  >
                    <Text style={{ fontSize: 14, fontWeight: "600", color: isSelected ? "white" : "#374151" }}>{item}</Text>
                  </TouchableOpacity>
                );
              }}
            />
            {/* Clear button */}
            <TouchableOpacity
              onPress={() => {
                if (unitPickerIndex !== null) updateIngredient(unitPickerIndex, "unit", "");
                setShowUnitPicker(false);
              }}
              style={{ marginHorizontal: 20, marginTop: 12, paddingVertical: 12, borderRadius: 14, backgroundColor: "#f9fafb", alignItems: "center" }}
              activeOpacity={0.7}
            >
              <Text style={{ fontSize: 14, fontWeight: "600", color: "#9ca3af" }}>Clear Unit</Text>
            </TouchableOpacity>
          </SheetSlide>
        </TouchableOpacity>
      </SheetModal>

      {/* Full-screen "Ino is writing your recipe" loader for the AI helper */}
      <LoadingModal visible={assistPhase !== null} label="Ino is working on your recipe">
        <RecipeAssistLoader
          phase={assistPhase ?? "writing"}
          section={RECIPE_STEPS[recipeStep]?.key}
          stepNumber={nextStepNumber}
        />
      </LoadingModal>

      {/* Full-screen "serving your post" loader while sharing */}
      <LoadingModal visible={postPhase !== null} label={isRecipeMode ? "Serving your recipe" : "Sharing your post"}>
        <FeedPostLoader
          phase={postPhase ?? "posting"}
          isRecipe={isRecipeMode}
          media={postMedia?.type === "video" ? "video" : postMedia ? "photo" : null}
        />
      </LoadingModal>
    </SafeAreaView>
  );
};

export default CreatePostScreen;

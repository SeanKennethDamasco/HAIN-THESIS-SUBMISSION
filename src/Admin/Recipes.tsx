import { useCallback, useEffect, useMemo, useState } from "react";
import Footer from "../components/Footer";
import Pagination from "../components/Pagination";
import {
  DashboardMotionStyles,
  MotionPanel,
  SkeletonBlock,
  fadeUpStyle,
} from "../components/DashboardOverview/DashboardMotion";
import { useAuth } from "../context/AuthContext";
import { RecipeDatasetAnalytics, RecipeMetadataReview } from "./RecipeDatasetPanels";
import { MetadataSuggestionReview } from "./MetadataSuggestionReview";

const API_URL = import.meta.env.VITE_API_URL;

interface RecipeSummary {
  recipe_id: string;
  title: string | null;
  cuisine: string | null;
  region: string | null;
  source: string | null;
  food_image: string | null;
  cooking_time: number | string | null;
  servings: number | string | null;
  created_at: string | null;
  updated_at: string | null;
  archived_at: string | null;
  status: string;
}

interface RecipeDetail extends RecipeSummary {
  ingredients: unknown;
  instructions: unknown;
  allergens: unknown;
  dietary_tags: unknown;
  meal_type: unknown;
  course_type: unknown;
  food_category: unknown;
  reviewed_at: string | null;
  rejection_reason: string | null;
  recipe_no: string | null;
  ner: unknown;
  user_post_id: string | null;
  substitution: unknown;
  substitutions: unknown;
}

interface RecipesResponse {
  recipes: RecipeSummary[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
  summary: {
    total: number;
    active: number;
    archived: number;
  };
}

interface RecipeDetailResponse {
  recipe: RecipeDetail;
}

interface RecipeAutomationStatus {
  automation: { enabled: boolean; override: boolean | null; canManage: boolean };
  targetConfiguration?: RecipeImportConfiguration;
  totals: { recipes: number; imported: number };
  lastRun: {
    fetched_count: number; imported_count: number; skipped_count: number;
    duplicate_count: number; failed_count: number;
    status: string; import_target?: string | null; completed_at: string | null; started_at: string | null;
  } | null;
  recentEvents: Array<{ import_event_id: number; outcome: string; reason: string | null; created_at: string; external_recipe_id: string | null; title: string | null }>;
  vectorSync: {
    synced: number; pending: number; failed: number;
    failedJobs: Array<{ recipe_id: string; title: string | null; attempts: number; last_error: string; last_error_at: string | null; next_attempt_at: string | null }>;
  };
}

type RecipeImportTarget = "breakfast" | "vegetarian" | "vegan" | "filipino";

interface ManualImportFeedback {
  kind: "completed" | "exhausted";
  message: string;
  counts: { fetched: number; imported: number; skipped: number; duplicates: number; failed: number };
}

interface RecipeImportTargetConfiguration {
  target: RecipeImportTarget;
  enabled: boolean;
  priority: number;
  batchSize: number | null;
}

interface RecipeImportConfiguration {
  defaultBatchSize: number;
  defaultBatchSizeOverride: number | null;
  targets: RecipeImportTargetConfiguration[];
}

const importTargetLabels: Record<RecipeImportTarget, string> = {
  breakfast: "Breakfast",
  vegetarian: "Vegetarian",
  vegan: "Vegan",
  filipino: "Filipino",
};

interface RecipeFormState {
  title: string;
  cuisine: string;
  region: string;
  source: string;
  status: string;
  foodImage: string;
  cookingTime: string;
  servings: string;
  recipeNo: string;
  userPostId: string;
  rejectionReason: string;
  ingredientsJson: string;
  instructions: string;
  allergensJson: string;
  dietaryTagsJson: string;
  mealTypeJson: string;
  courseTypeJson: string;
  foodCategoryJson: string;
  substitutionJson: string;
  substitutionsJson: string;
  nerJson: string;
}

const emptyForm: RecipeFormState = {
  title: "",
  cuisine: "",
  region: "",
  source: "official",
  status: "approved",
  foodImage: "",
  cookingTime: "",
  servings: "",
  recipeNo: "",
  userPostId: "",
  rejectionReason: "",
  ingredientsJson: "[]",
  instructions: "",
  allergensJson: "[]",
  dietaryTagsJson: "[]",
  mealTypeJson: "[]",
  courseTypeJson: "[]",
  foodCategoryJson: "[]",
  substitutionJson: "null",
  substitutionsJson: "[]",
  nerJson: "null",
};

const authHeaders = (token: string | null, json = false): HeadersInit => {
  const headers: HeadersInit = token ? { Authorization: `Bearer ${token}` } : {};
  if (json) {
    return {
      ...headers,
      "Content-Type": "application/json",
    };
  }
  return headers;
};

const normalizeString = (value: unknown) =>
  typeof value === "string" ? value.trim() : "";

const parseData = (value: unknown) => {
  if (!value) return null;
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    return trimmed;
  }
};

const formatList = (value: unknown): string[] => {
  const parsed = parseData(value);
  if (!parsed) return [];

  if (Array.isArray(parsed)) {
    return parsed
      .flatMap((item) => formatList(item))
      .map((item) => item.trim())
      .filter(Boolean);
  }

  if (typeof parsed === "object") {
    return Object.values(parsed as Record<string, unknown>)
      .flatMap((item) => formatList(item))
      .map((item) => item.trim())
      .filter(Boolean);
  }

  return String(parsed)
    .split(/\r?\n|,/)
    .map((item) => item.trim())
    .filter(Boolean);
};

/** Recipe instructions are one step per line; commas are sentence punctuation. */
const formatInstructions = (value: unknown): string[] => {
  const parsed = parseData(value);
  if (!parsed) return [];

  if (Array.isArray(parsed)) {
    return parsed.flatMap((item) => formatInstructions(item));
  }

  if (typeof parsed === "object") {
    return Object.values(parsed as Record<string, unknown>)
      .flatMap((item) => formatInstructions(item));
  }

  return String(parsed)
    .split(/\r?\n/)
    .map((item) => item.trim())
    .filter(Boolean);
};

const formatMultilineInstructions = (value: unknown) => formatInstructions(value).join("\n");

const stringifyJsonField = (value: unknown, fallback: string) => {
  if (value === null || value === undefined || value === "") {
    return fallback;
  }

  try {
    return JSON.stringify(parseData(value), null, 2);
  } catch {
    return fallback;
  }
};

const formatDateTime = (value?: string | null) => {
  if (!value) return "N/A";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
};

const recipeTitle = (recipe?: { title?: string | null; recipe_id?: string | null }) =>
  recipe?.title?.trim() || `Recipe #${recipe?.recipe_id ?? "unknown"}`;

const toPrettyJson = (value: unknown) => {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value ?? "");
  }
};

const targetsByPriority = (targets: RecipeImportTargetConfiguration[]) =>
  [...targets].sort((left, right) => left.priority - right.priority || left.target.localeCompare(right.target));

const formFromRecipe = (recipe: RecipeDetail): RecipeFormState => ({
  title: recipe.title || "",
  cuisine: recipe.cuisine || "",
  region: recipe.region || "",
  source: recipe.source || "official",
  status: recipe.status || "approved",
  foodImage: recipe.food_image || "",
  cookingTime: recipe.cooking_time ? String(recipe.cooking_time) : "",
  servings: recipe.servings ? String(recipe.servings) : "",
  recipeNo:
    recipe.recipe_no === null || recipe.recipe_no === undefined
      ? ""
      : String(recipe.recipe_no),
  userPostId: recipe.user_post_id || "",
  rejectionReason: recipe.rejection_reason || "",
  ingredientsJson: stringifyJsonField(recipe.ingredients, "[]"),
  instructions: formatMultilineInstructions(recipe.instructions),
  allergensJson: stringifyJsonField(recipe.allergens, "[]"),
  dietaryTagsJson: stringifyJsonField(recipe.dietary_tags, "[]"),
  mealTypeJson: stringifyJsonField(recipe.meal_type, "[]"),
  courseTypeJson: stringifyJsonField(recipe.course_type, "[]"),
  foodCategoryJson: stringifyJsonField(recipe.food_category, "[]"),
  substitutionJson: stringifyJsonField(recipe.substitution, "null"),
  substitutionsJson: stringifyJsonField(recipe.substitutions, "[]"),
  nerJson: stringifyJsonField(recipe.ner, "null"),
});

const buildPayload = (form: RecipeFormState, adminManagedOnly = false) => {
  const parseJsonText = (value: string, fallback: unknown) => {
    const trimmed = value.trim();
    if (!trimmed) return fallback;
    return JSON.parse(trimmed);
  };

  if (adminManagedOnly) {
    return {
      source: normalizeString(form.source) || null,
      status: normalizeString(form.status) || "approved",
      recipe_no: normalizeString(form.recipeNo) || null,
      user_post_id: normalizeString(form.userPostId) || null,
      rejection_reason: normalizeString(form.rejectionReason) || null,
    };
  }

  return {
    title: normalizeString(form.title),
    cuisine: normalizeString(form.cuisine),
    region: normalizeString(form.region),
    source: normalizeString(form.source) || "official",
    status: normalizeString(form.status) || "approved",
    food_image: normalizeString(form.foodImage),
    cooking_time: normalizeString(form.cookingTime) || null,
    servings: normalizeString(form.servings) || null,
    recipe_no: normalizeString(form.recipeNo) || null,
    user_post_id: normalizeString(form.userPostId) || null,
    rejection_reason: normalizeString(form.rejectionReason) || null,
    ingredients: parseJsonText(form.ingredientsJson, []),
    instructions: form.instructions
      .split(/\r?\n/)
      .map((item) => item.trim())
      .filter(Boolean),
    allergens: parseJsonText(form.allergensJson, []),
    dietary_tags: parseJsonText(form.dietaryTagsJson, []),
    meal_type: parseJsonText(form.mealTypeJson, []),
    course_type: parseJsonText(form.courseTypeJson, []),
    food_category: parseJsonText(form.foodCategoryJson, []),
    substitution: parseJsonText(form.substitutionJson, null),
    substitutions: parseJsonText(form.substitutionsJson, []),
    ner: parseJsonText(form.nerJson, null),
  };
};

const Recipes = () => {
  const { token } = useAuth();
  const [recipes, setRecipes] = useState<RecipeSummary[]>([]);
  const [summary, setSummary] = useState({ total: 0, active: 0, archived: 0 });
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 10,
    total: 0,
    totalPages: 1,
  });
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("active");
  const [source, setSource] = useState("");
  const [cuisine, setCuisine] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedRecipeId, setSelectedRecipeId] = useState<string | null>(null);
  const [selectedRecipe, setSelectedRecipe] = useState<RecipeDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailModalOpen, setDetailModalOpen] = useState(false);
  const [detailReadOnly, setDetailReadOnly] = useState(false);
  const [activeRecipePanel, setActiveRecipePanel] = useState<"recipes" | "analytics" | "review">("recipes");
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingRecipeId, setEditingRecipeId] = useState<string | null>(null);
  const [form, setForm] = useState<RecipeFormState>(emptyForm);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const [archivingId, setArchivingId] = useState<string | null>(null);
  const [automation, setAutomation] = useState<RecipeAutomationStatus | null>(null);
  const [automationLoading, setAutomationLoading] = useState(true);
  const [automationError, setAutomationError] = useState("");
  const [manualImportFeedback, setManualImportFeedback] = useState<ManualImportFeedback | null>(null);
  const [automationBusy, setAutomationBusy] = useState(false);
  const [configurationOpen, setConfigurationOpen] = useState(false);
  const [importConfiguration, setImportConfiguration] = useState<RecipeImportConfiguration | null>(null);
  const [configurationLoading, setConfigurationLoading] = useState(false);
  const [configurationSaving, setConfigurationSaving] = useState(false);
  const [configurationError, setConfigurationError] = useState("");
  const [configurationSuccess, setConfigurationSuccess] = useState("");
  const [manualImportTarget, setManualImportTarget] = useState<RecipeImportTarget | "">("");

  useEffect(() => {
    setPage(1);
  }, [search, status, source, cuisine]);

  const fetchRecipes = useCallback(async () => {
    if (!token) {
      setLoading(false);
      return;
    }

    setLoading(true);
    setError("");

    try {
      const params = new URLSearchParams({
        page: page.toString(),
        limit: pagination.limit.toString(),
        ...(search.trim() && { search: search.trim() }),
        ...(status && { status }),
        ...(source.trim() && { source: source.trim() }),
        ...(cuisine.trim() && { cuisine: cuisine.trim() }),
      });

      const response = await fetch(`${API_URL}/api/recipes?${params}`, {
        headers: authHeaders(token),
      });

      if (!response.ok) {
        throw new Error("Failed to fetch recipes");
      }

      const data: RecipesResponse = await response.json();
      setRecipes(data.recipes || []);
      setPagination(data.pagination);
      setSummary(data.summary || { total: 0, active: 0, archived: 0 });

      if (selectedRecipeId) {
        const stillExists = (data.recipes || []).some(
          (recipe) => recipe.recipe_id === selectedRecipeId,
        );

        if (!stillExists) {
          setSelectedRecipeId(null);
          setSelectedRecipe(null);
        }
      }
    } catch (fetchError) {
      console.error(fetchError);
      setError("Unable to load recipes.");
    } finally {
      setLoading(false);
    }
  }, [token, page, pagination.limit, search, status, source, cuisine, selectedRecipeId]);

  const fetchAutomation = useCallback(async () => {
    if (!token) return;
    setAutomationLoading(true);
    setAutomationError("");
    try {
      const response = await fetch(`${API_URL}/api/recipe-automation`, { headers: authHeaders(token) });
      if (!response.ok) throw new Error("Unable to load recipe automation.");
      setAutomation(await response.json());
    } catch (automationFetchError) {
      console.error(automationFetchError);
      setAutomationError("Automation data is currently unavailable.");
    } finally {
      setAutomationLoading(false);
    }
  }, [token]);

  const fetchImportConfiguration = useCallback(async () => {
    if (!token) return;
    setConfigurationLoading(true);
    setConfigurationError("");
    try {
      const response = await fetch(`${API_URL}/api/recipe-automation/configuration`, {
        headers: authHeaders(token),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.configuration) {
        throw new Error(data?.message || "Recipe import configuration is not available yet.");
      }
      setImportConfiguration(data.configuration as RecipeImportConfiguration);
    } catch (configurationFetchError) {
      console.error(configurationFetchError);
      setConfigurationError(
        configurationFetchError instanceof Error
          ? `${configurationFetchError.message} Deploy the Phase 2A Admin Server update and migration 018 first.`
          : "Recipe import configuration is unavailable. Deploy the Phase 2A Admin Server update and migration 018 first.",
      );
    } finally {
      setConfigurationLoading(false);
    }
  }, [token]);

  const fetchRecipeDetail = useCallback(
    async (recipeId: string) => {
      if (!token) return;

      setDetailLoading(true);
      try {
        const response = await fetch(`${API_URL}/api/recipes/${recipeId}`, {
          headers: authHeaders(token),
        });

        if (!response.ok) {
          throw new Error("Failed to fetch recipe details");
        }

        const data: RecipeDetailResponse = await response.json();
        setSelectedRecipe(data.recipe);
      } catch (detailError) {
        console.error(detailError);
        setError("Unable to load this recipe.");
      } finally {
        setDetailLoading(false);
      }
    },
    [token],
  );

  useEffect(() => {
    fetchRecipes();
  }, [fetchRecipes]);

  useEffect(() => {
    fetchAutomation();
  }, [fetchAutomation]);

  useEffect(() => {
    if (selectedRecipeId) {
      fetchRecipeDetail(selectedRecipeId);
    }
  }, [selectedRecipeId, fetchRecipeDetail]);

  const openDetailModal = (recipeId: string, readOnly = false) => {
    setSelectedRecipeId(recipeId);
    setDetailReadOnly(readOnly);
    setDetailModalOpen(true);
  };

  const handleEditorChange = <K extends keyof RecipeFormState>(
    key: K,
    value: RecipeFormState[K],
  ) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  const openCreateEditor = () => {
    setEditingRecipeId(null);
    setForm(emptyForm);
    setFormError("");
    setEditorOpen(true);
  };

  const openEditEditor = (recipe: RecipeDetail) => {
    setEditingRecipeId(recipe.recipe_id);
    setForm(formFromRecipe(recipe));
    setFormError("");
    setDetailModalOpen(false);
    setEditorOpen(true);
  };

  const handleSaveRecipe = async () => {
    if (!token) return;

    if (!editingRecipeId && !normalizeString(form.title)) {
      setFormError("Recipe title is required.");
      return;
    }

    setSaving(true);
    setFormError("");

    try {
      const method = editingRecipeId ? "PATCH" : "POST";
      const url = editingRecipeId
        ? `${API_URL}/api/recipes/${editingRecipeId}`
        : `${API_URL}/api/recipes`;

      const response = await fetch(url, {
        method,
        headers: authHeaders(token, true),
        body: JSON.stringify(buildPayload(form, Boolean(editingRecipeId))),
      });

      if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(data?.message || "Failed to save recipe");
      }

      const saved = await response.json();
      const savedId =
        saved?.recipe?.recipe_id || editingRecipeId || selectedRecipeId || null;

      setEditorOpen(false);
      setEditingRecipeId(null);
      await fetchRecipes();

      if (savedId) {
        setSelectedRecipeId(savedId);
        await fetchRecipeDetail(savedId);
      }
    } catch (saveError) {
      console.error(saveError);
      setFormError(
        saveError instanceof Error ? saveError.message : "Unable to save recipe.",
      );
    } finally {
      setSaving(false);
    }
  };

  const handleArchiveRecipe = async (recipe: RecipeSummary | RecipeDetail) => {
    if (!token) return;

    const confirmed = window.confirm(
      `Archive ${recipeTitle(recipe)}? Archived recipes are hidden from the active list.`,
    );

    if (!confirmed) return;

    setArchivingId(recipe.recipe_id);

    try {
      const response = await fetch(
        `${API_URL}/api/recipes/${recipe.recipe_id}/archive`,
        {
          method: "PATCH",
          headers: authHeaders(token),
        },
      );

      if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(data?.message || "Failed to archive recipe");
      }

      if (selectedRecipeId === recipe.recipe_id) {
        setSelectedRecipe(null);
        setSelectedRecipeId(null);
      }

      await fetchRecipes();
    } catch (archiveError) {
      console.error(archiveError);
      setError(
        archiveError instanceof Error
          ? archiveError.message
          : "Unable to archive recipe.",
      );
    } finally {
      setArchivingId(null);
    }
  };

  const updateAutomation = async (enabled: boolean) => {
    if (!token || !automation?.automation.canManage) return;
    setAutomationBusy(true);
    setAutomationError("");
    try {
      const response = await fetch(`${API_URL}/api/recipe-automation/settings`, {
        method: "PATCH", headers: authHeaders(token, true), body: JSON.stringify({ enabled }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.message || "Unable to update automation.");
      await fetchAutomation();
    } catch (automationUpdateError) {
      setAutomationError(automationUpdateError instanceof Error ? automationUpdateError.message : "Unable to update automation.");
    } finally {
      setAutomationBusy(false);
    }
  };

  const runManualImport = async () => {
    if (!token || !automation?.automation.canManage) return;
    setAutomationBusy(true);
    setAutomationError("");
    setManualImportFeedback(null);
    try {
      const response = await fetch(`${API_URL}/api/recipe-automation/import`, {
        method: "POST",
        headers: authHeaders(token, true),
        body: JSON.stringify(manualImportTarget ? { target: manualImportTarget } : {}),
      });
      const data = await response.json().catch(() => null);
      const result = data?.result;
      const exhausted = response.status === 409 && (data?.reason === "no_new_candidates" || result?.status === "exhausted");
      if (!response.ok && !exhausted) throw new Error(data?.message || "Unable to run recipe import.");
      const counts = {
        fetched: Number(result?.fetched ?? 0),
        imported: Number(result?.imported ?? 0),
        skipped: Number(result?.skipped ?? 0),
        duplicates: Number(result?.duplicates ?? 0),
        failed: Number(result?.failed ?? 0),
      };
      await fetchAutomation();
      if (!exhausted) await fetchRecipes();
      setManualImportFeedback({
        kind: exhausted ? "exhausted" : "completed",
        message: data?.message || result?.message || (exhausted ? "This category has no new candidates remaining." : "Import run completed."),
        counts,
      });
    } catch (manualImportError) {
      setAutomationError(manualImportError instanceof Error ? manualImportError.message : "Unable to run recipe import.");
    } finally {
      setAutomationBusy(false);
    }
  };
  const openConfiguration = async () => {
    setConfigurationOpen(true);
    setConfigurationSuccess("");
    await fetchImportConfiguration();
  };

  const updateConfiguredTarget = (
    targetName: RecipeImportTarget,
    update: Partial<RecipeImportTargetConfiguration>,
  ) => {
    setImportConfiguration((current) => current ? {
      ...current,
      targets: current.targets.map((target) => target.target === targetName ? { ...target, ...update } : target),
    } : current);
  };

  const moveConfiguredTarget = (targetName: RecipeImportTarget, direction: -1 | 1) => {
    setImportConfiguration((current) => {
      if (!current) return current;
      const ordered = targetsByPriority(current.targets);
      const index = ordered.findIndex((target) => target.target === targetName);
      const swapIndex = index + direction;
      if (index < 0 || swapIndex < 0 || swapIndex >= ordered.length) return current;
      const moved = [...ordered];
      [moved[index], moved[swapIndex]] = [moved[swapIndex], moved[index]];
      const targets = current.targets.map((target) => {
        const position = moved.findIndex((item) => item.target === target.target);
        return { ...target, priority: (position + 1) * 10 };
      });
      return { ...current, targets };
    });
  };

  const saveImportConfiguration = async () => {
    if (!token || !automation?.automation.canManage || !importConfiguration) return;
    const targets = importConfiguration.targets;
    const validBatchSize = (value: number | null) => value === null || (Number.isInteger(value) && value >= 1 && value <= 25);
    if (!Number.isInteger(importConfiguration.defaultBatchSize) || importConfiguration.defaultBatchSize < 1 || importConfiguration.defaultBatchSize > 25) {
      setConfigurationError("Global default batch size must be an integer from 1 to 25.");
      return;
    }
    if (targets.length !== 4 || new Set(targets.map((target) => target.target)).size !== 4 || new Set(targets.map((target) => target.priority)).size !== 4 || targets.some((target) => !validBatchSize(target.batchSize))) {
      setConfigurationError("Each category needs a unique order and an optional batch size from 1 to 25.");
      return;
    }

    setConfigurationSaving(true);
    setConfigurationError("");
    setConfigurationSuccess("");
    try {
      const response = await fetch(`${API_URL}/api/recipe-automation/configuration`, {
        method: "PATCH",
        headers: authHeaders(token, true),
        body: JSON.stringify({
          defaultBatchSize: importConfiguration.defaultBatchSize,
          targets: importConfiguration.targets,
        }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.configuration) {
        throw new Error(data?.message || "Unable to save recipe import configuration.");
      }
      setImportConfiguration(data.configuration as RecipeImportConfiguration);
      setConfigurationSuccess("Import configuration saved.");
      await fetchAutomation();
    } catch (configurationSaveError) {
      setConfigurationError(configurationSaveError instanceof Error ? configurationSaveError.message : "Unable to save recipe import configuration.");
    } finally {
      setConfigurationSaving(false);
    }
  };

  const safePage = Math.min(page, pagination.totalPages || 1);

  const detailLists = useMemo(
    () => ({
      ingredients: formatList(selectedRecipe?.ingredients),
      instructions: formatInstructions(selectedRecipe?.instructions),
      allergens: formatList(selectedRecipe?.allergens),
      dietaryTags: formatList(selectedRecipe?.dietary_tags),
      mealType: formatList(selectedRecipe?.meal_type),
      courseType: formatList(selectedRecipe?.course_type),
      foodCategory: formatList(selectedRecipe?.food_category),
      substitutions: formatList(
        selectedRecipe?.substitutions ?? selectedRecipe?.substitution,
      ),
    }),
    [selectedRecipe],
  );

  return (
    <section className="flex flex-col bg-[#EEF8F5]">
      <DashboardMotionStyles />

      <main className="flex flex-1 flex-col">
        <div className="flex-1 p-6 md:p-8">
          <div
            className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between"
            style={fadeUpStyle(0)}
          >
            <div>
              <h1 className="text-3xl font-bold text-primary">Recipes</h1>
              <p className="mt-1 max-w-3xl text-sm leading-6 text-secondary">
                Manage recipe records, review system metadata, and archive records
                without changing user-authored recipe content.
              </p>
            </div>

            <button
              onClick={openCreateEditor}
              className="inline-flex items-center justify-center rounded-lg bg-[#E07B2A] px-4 py-2 text-sm font-bold text-white transition-colors hover:opacity-95"
            >
              Add Recipe
            </button>
          </div>

          <MotionPanel delayMs={60}>
            <div className="mb-5 grid gap-4 md:grid-cols-3">
              {[
                { label: "Total DB Records", value: summary.total },
                { label: "Active Records", value: summary.active },
                { label: "Archived Records", value: summary.archived },
              ].map((card) => (
                <div
                  key={card.label}
                  className="rounded-xl border border-slate-200 bg-white px-5 py-4 shadow-sm"
                >
                  <p className="text-xs font-black uppercase tracking-widest text-primary">
                    {card.label}
                  </p>
                  <p className="mt-2 text-2xl font-bold text-primary">
                    {card.value}
                  </p>
                </div>
              ))}
            </div>
          </MotionPanel>

          <MotionPanel
            delayMs={85}
            className="mb-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
          >
            <div className="flex flex-col gap-4 border-b border-slate-100 pb-4 lg:flex-row lg:items-start lg:justify-between">
              <div>
                <p className="text-xs font-black uppercase tracking-widest text-primary">Recipe Automation</p>
                <p className="mt-1 text-sm text-slate-500">TheMealDB imports and Pinecone synchronization.</p>
              </div>
              {automation?.automation.canManage ? (
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => updateAutomation(!automation.automation.enabled)}
                    disabled={automationBusy || automationLoading}
                    className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {automation.automation.enabled ? "Disable schedule" : "Enable schedule"}
                  </button>
                  <button
                    onClick={openConfiguration}
                    disabled={automationBusy || automationLoading}
                    className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Configure imports
                  </button>
                  <select
                    value={manualImportTarget}
                    onChange={(event) => setManualImportTarget(event.target.value as RecipeImportTarget | "")}
                    disabled={automationBusy || automationLoading}
                    aria-label="Manual import category"
                    className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 focus:border-primary focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <option value="">Next scheduled category</option>
                    {(importConfiguration?.targets || automation.targetConfiguration?.targets || []).filter((target) => target.enabled).map((target) => (
                      <option key={target.target} value={target.target}>{importTargetLabels[target.target]}</option>
                    ))}
                  </select>
                  <button
                    onClick={runManualImport}
                    disabled={automationBusy || automationLoading}
                    className="rounded-lg bg-primary px-3 py-2 text-xs font-bold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {automationBusy ? "Working..." : "Run small import"}
                  </button>
                </div>
              ) : (
                <span className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-500">Read-only for administrators</span>
              )}
            </div>

            {automationLoading ? (
              <div className="mt-4 grid gap-3 md:grid-cols-4"><SkeletonBlock className="h-20 rounded-xl" /><SkeletonBlock className="h-20 rounded-xl" /><SkeletonBlock className="h-20 rounded-xl" /><SkeletonBlock className="h-20 rounded-xl" /></div>
            ) : automation ? (
              <>
                <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
                  {[
                    { label: "Total recipes", value: automation.totals.recipes },
                    { label: "Imported", value: automation.totals.imported },
                    { label: "Last import", value: formatDateTime(automation.lastRun?.completed_at || automation.lastRun?.started_at) },
                    { label: "Last run", value: automation.lastRun ? `${automation.lastRun.import_target || "standard"}: ${automation.lastRun.fetched_count} fetched / ${automation.lastRun.imported_count} imported / ${automation.lastRun.skipped_count} skipped / ${automation.lastRun.duplicate_count} duplicates / ${automation.lastRun.failed_count} failed` : "No runs yet" },
                    { label: "Pinecone sync", value: `${automation.vectorSync.synced} synced · ${automation.vectorSync.pending} pending · ${automation.vectorSync.failed} failed` },
                  ].map((card) => (
                    <div key={card.label} className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                      <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">{card.label}</p>
                      <p className="mt-1 break-words text-sm font-bold text-slate-700">{card.value}</p>
                    </div>
                  ))}
                </div>

                {configurationOpen ? (
                  <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-4">
                    <div className="flex flex-col gap-3 border-b border-slate-200 pb-3 sm:flex-row sm:items-start sm:justify-between">
                      <div>
                        <p className="text-xs font-bold uppercase tracking-widest text-slate-500">Import configuration</p>
                        <p className="mt-1 text-sm text-slate-500">Changes apply to future imports only. Reorder categories to set rotation priority.</p>
                      </div>
                      <button
                        onClick={() => setConfigurationOpen(false)}
                        disabled={configurationSaving}
                        className="self-start rounded-lg px-2 py-1 text-xs font-bold text-slate-500 transition-colors hover:bg-slate-200 hover:text-slate-700 disabled:opacity-50"
                      >
                        Close
                      </button>
                    </div>

                    {configurationLoading ? (
                      <div className="mt-4 grid gap-3 md:grid-cols-2"><SkeletonBlock className="h-20 rounded-lg" /><SkeletonBlock className="h-20 rounded-lg" /></div>
                    ) : importConfiguration ? (
                      <div className="mt-4 space-y-4">
                        <div className="max-w-xs">
                          <label className="mb-1.5 block text-[10px] font-bold uppercase tracking-widest text-slate-400">Global default batch size</label>
                          <input
                            type="number"
                            min="1"
                            max="25"
                            value={importConfiguration.defaultBatchSize}
                            onChange={(event) => setImportConfiguration((current) => current ? { ...current, defaultBatchSize: Number(event.target.value) } : current)}
                            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-primary focus:outline-none"
                          />
                          <p className="mt-1 text-xs text-slate-400">Used when a category has no custom batch size.</p>
                        </div>

                        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                          <table className="min-w-full divide-y divide-slate-100 text-left text-sm">
                            <thead className="bg-slate-50 text-[10px] font-bold uppercase tracking-widest text-slate-400">
                              <tr><th className="px-3 py-3">Category</th><th className="px-3 py-3">Enabled</th><th className="px-3 py-3">Rotation order</th><th className="px-3 py-3">Custom batch</th></tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {targetsByPriority(importConfiguration.targets).map((target, index, ordered) => (
                                <tr key={target.target} className="text-slate-700">
                                  <td className="px-3 py-3 font-semibold">{importTargetLabels[target.target]}</td>
                                  <td className="px-3 py-3">
                                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600">
                                      <input type="checkbox" checked={target.enabled} onChange={(event) => updateConfiguredTarget(target.target, { enabled: event.target.checked })} className="h-4 w-4 rounded border-slate-300 text-primary focus:ring-primary" />
                                      {target.enabled ? "Enabled" : "Disabled"}
                                    </label>
                                  </td>
                                  <td className="px-3 py-3">
                                    <div className="flex items-center gap-2"><span className="w-5 text-xs font-bold text-slate-500">{index + 1}</span><button type="button" onClick={() => moveConfiguredTarget(target.target, -1)} disabled={index === 0} aria-label={`Move ${importTargetLabels[target.target]} earlier`} className="rounded border border-slate-200 px-2 py-1 text-xs font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-40">↑</button><button type="button" onClick={() => moveConfiguredTarget(target.target, 1)} disabled={index === ordered.length - 1} aria-label={`Move ${importTargetLabels[target.target]} later`} className="rounded border border-slate-200 px-2 py-1 text-xs font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-40">↓</button></div>
                                  </td>
                                  <td className="px-3 py-3">
                                    <input
                                      type="number"
                                      min="1"
                                      max="25"
                                      value={target.batchSize ?? ""}
                                      placeholder={`Default (${importConfiguration.defaultBatchSize})`}
                                      onChange={(event) => updateConfiguredTarget(target.target, { batchSize: event.target.value === "" ? null : Number(event.target.value) })}
                                      className="w-36 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-primary focus:outline-none"
                                    />
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>

                        {importConfiguration.targets.every((target) => !target.enabled) ? <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">All categories are disabled. Scheduled imports will safely skip until one is enabled.</p> : null}
                        {configurationError ? <p className="text-sm text-red-600" role="alert">{configurationError}</p> : null}
                        {configurationSuccess ? <p className="text-sm text-emerald-700" role="status">{configurationSuccess}</p> : null}
                        <div className="flex justify-end gap-2">
                          <button onClick={fetchImportConfiguration} disabled={configurationSaving} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 transition-colors hover:bg-white disabled:opacity-50">Reset</button>
                          <button onClick={saveImportConfiguration} disabled={configurationSaving} className="rounded-lg bg-primary px-3 py-2 text-xs font-bold text-white transition-opacity hover:opacity-90 disabled:opacity-50">{configurationSaving ? "Saving..." : "Save import configuration"}</button>
                        </div>
                      </div>
                    ) : configurationError ? (
                      <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-3 text-sm text-amber-800" role="alert">
                        {configurationError}
                        <button onClick={fetchImportConfiguration} className="ml-3 font-bold underline">Retry</button>
                      </div>
                    ) : null}
                  </div>
                ) : null}

                <div className="mt-4 grid gap-4 xl:grid-cols-2">
                  <div className="rounded-lg border border-slate-200">
                    <div className="border-b border-slate-100 px-4 py-3 text-xs font-bold uppercase tracking-widest text-slate-500">Recent import logs</div>
                    <div className="max-h-56 overflow-y-auto divide-y divide-slate-100">
                      {automation.recentEvents.length ? automation.recentEvents.map((event) => (
                        <div key={event.import_event_id} className="px-4 py-3 text-sm">
                          <div className="flex justify-between gap-3"><span className="font-semibold text-slate-700">{event.title || event.external_recipe_id || "Recipe"}</span><span className="text-xs text-slate-400">{formatDateTime(event.created_at)}</span></div>
                          <p className="mt-1 text-xs text-slate-500"><span className="font-bold uppercase">{event.outcome}</span>{event.reason ? ` · ${event.reason}` : ""}</p>
                        </div>
                      )) : <p className="px-4 py-8 text-sm text-slate-400">No import activity yet.</p>}
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-200">
                    <div className="border-b border-slate-100 px-4 py-3 text-xs font-bold uppercase tracking-widest text-slate-500">Failed Pinecone sync jobs</div>
                    <div className="max-h-56 overflow-y-auto divide-y divide-slate-100">
                      {automation.vectorSync.failedJobs.length ? automation.vectorSync.failedJobs.map((job) => (
                        <div key={job.recipe_id} className="px-4 py-3 text-sm">
                          <div className="flex justify-between gap-3"><span className="font-semibold text-slate-700">{job.title || job.recipe_id}</span><span className="text-xs text-slate-400">Attempt {job.attempts}</span></div>
                          <p className="mt-1 line-clamp-2 text-xs text-red-600">{job.last_error}</p>
                        </div>
                      )) : <p className="px-4 py-8 text-sm text-slate-400">No failed sync jobs.</p>}
                    </div>
                  </div>
                </div>
              </>
            ) : null}
            {manualImportFeedback ? (
              <div className={`mt-3 rounded-lg border px-4 py-3 ${manualImportFeedback.kind === "exhausted" ? "border-amber-200 bg-amber-50 text-amber-900" : "border-emerald-200 bg-emerald-50 text-emerald-900"}`} role="status">
                <p className="text-sm font-semibold">{manualImportFeedback.message}</p>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs font-medium">
                  <span>Fetched: {manualImportFeedback.counts.fetched}</span>
                  <span>Imported: {manualImportFeedback.counts.imported}</span>
                  <span>Skipped: {manualImportFeedback.counts.skipped}</span>
                  <span>Duplicates: {manualImportFeedback.counts.duplicates}</span>
                  <span>Failed: {manualImportFeedback.counts.failed}</span>
                </div>
              </div>
            ) : null}
            {automationError ? <p className="mt-3 text-sm text-red-600" role="alert">{automationError}</p> : null}
          </MotionPanel>

          <nav aria-label="Recipe module sections" className="mb-4 flex flex-wrap gap-2 rounded-xl border border-slate-200 bg-white p-2 shadow-sm">
            {([
              ["recipes", "Recipe Records"],
              ["analytics", "Dataset Analytics"],
              ["review", "Metadata Review"],
            ] as const).map(([panel, label]) => (
              <button
                key={panel}
                type="button"
                onClick={() => setActiveRecipePanel(panel)}
                aria-current={activeRecipePanel === panel ? "page" : undefined}
                className={`rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${activeRecipePanel === panel ? "bg-primary text-white" : "text-slate-600 hover:bg-slate-50"}`}
              >
                {label}
              </button>
            ))}
          </nav>

          {activeRecipePanel === "recipes" ? (
          <>
          <MotionPanel
            delayMs={110}
            className="mb-6 rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
          >
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
              <div className="xl:col-span-2">
                <label className="mb-1.5 ml-0.5 block text-[10px] font-bold uppercase tracking-widest text-slate-400">
                  Search
                </label>
                <input
                  type="text"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search recipes..."
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-4 py-2 text-sm text-slate-700 focus:border-primary focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1.5 ml-0.5 block text-[10px] font-bold uppercase tracking-widest text-slate-400">
                  Status
                </label>
                <select
                  value={status}
                  onChange={(event) => setStatus(event.target.value)}
                  className="h-[42px] w-full rounded-lg border border-slate-200 bg-slate-50 px-4 py-2 text-sm text-slate-700 focus:border-primary focus:bg-white focus:outline-none"
                >
                  <option value="active">Active</option>
                  <option value="archived">Archived</option>
                  <option value="all">All</option>
                </select>
              </div>

              <div>
                <label className="mb-1.5 ml-0.5 block text-[10px] font-bold uppercase tracking-widest text-slate-400">
                  Source
                </label>
                <input
                  type="text"
                  value={source}
                  onChange={(event) => setSource(event.target.value)}
                  placeholder="admin_dashboard"
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-4 py-2 text-sm text-slate-700 focus:border-primary focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1.5 ml-0.5 block text-[10px] font-bold uppercase tracking-widest text-slate-400">
                  Cuisine
                </label>
                <input
                  type="text"
                  value={cuisine}
                  onChange={(event) => setCuisine(event.target.value)}
                  placeholder="Filipino"
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-4 py-2 text-sm text-slate-700 focus:border-primary focus:bg-white focus:outline-none"
                />
              </div>
            </div>
          </MotionPanel>

          <div className="grid gap-6">
            <MotionPanel
              delayMs={150}
              className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"
            >
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-slate-50 text-left text-xs font-bold uppercase tracking-wider text-slate-500">
                      <th className="px-4 py-3">Record</th>
                      <th className="px-4 py-3">Cuisine</th>
                      <th className="px-4 py-3">Source</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Updated</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {loading ? (
                      Array.from({ length: pagination.limit }, (_, index) => (
                        <tr key={`recipe-skeleton-${index}`}>
                          {Array.from({ length: 6 }, (_, cell) => (
                            <td key={cell} className="px-4 py-3">
                              <SkeletonBlock className="h-3 w-full max-w-[140px]" />
                            </td>
                          ))}
                        </tr>
                      ))
                    ) : recipes.length === 0 ? (
                      <tr>
                        <td
                          colSpan={6}
                          className="px-6 py-20 text-center text-sm text-slate-400"
                        >
                          No recipes found.
                        </td>
                      </tr>
                    ) : (
                      recipes.map((recipe) => {
                        const archived = Boolean(recipe.archived_at);

                        return (
                          <tr
                            key={recipe.recipe_id}
                            onClick={() => openDetailModal(recipe.recipe_id)}
                            className="cursor-pointer transition-colors hover:bg-slate-50/70"
                          >
                            <td className="px-6 py-4">
                              <p className="font-bold text-primary">
                                {recipeTitle(recipe)}
                              </p>
                              <p className="mt-1 text-xs text-slate-400">
                                recipe_id: {recipe.recipe_id}
                              </p>
                            </td>
                            <td className="px-4 py-3 text-slate-600">
                              {recipe.cuisine || "N/A"}
                            </td>
                            <td className="px-4 py-3 text-slate-600">
                              {recipe.source || "N/A"}
                            </td>
                            <td className="px-4 py-3">
                              <span
                                className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-widest ${
                                  archived
                                    ? "bg-slate-100 text-slate-500 border border-slate-200"
                                    : "bg-emerald-100 text-emerald-700 border border-emerald-200"
                                }`}
                              >
                                {archived ? "archived" : recipe.status || "active"}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-slate-500">
                              {formatDateTime(recipe.updated_at || recipe.created_at)}
                            </td>
                            <td className="px-4 py-3">
                              <div className="flex justify-end gap-2">
                                <button
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    openDetailModal(recipe.recipe_id);
                                  }}
                                  className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-600 transition-colors hover:bg-slate-50"
                                >
                                  View
                                </button>
                                <button
                                  onClick={async (event) => {
                                    event.stopPropagation();
                                    setSelectedRecipeId(recipe.recipe_id);
                                    const response = await fetch(
                                      `${API_URL}/api/recipes/${recipe.recipe_id}`,
                                      { headers: authHeaders(token) },
                                    );
                                    if (!response.ok) return;
                                    const data: RecipeDetailResponse = await response.json();
                                    setSelectedRecipe(data.recipe);
                                    openEditEditor(data.recipe);
                                  }}
                                  className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-600 transition-colors hover:bg-slate-50"
                                >
                                  Edit
                                </button>
                                <button
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    handleArchiveRecipe(recipe);
                                  }}
                                  disabled={archived || archivingId === recipe.recipe_id}
                                  className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-bold text-red-600 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                  {archivingId === recipe.recipe_id ? "..." : "Archive"}
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              <Pagination
                currentPage={safePage}
                totalPages={pagination.totalPages || 1}
                totalItems={pagination.total}
                pageSize={pagination.limit}
                itemLabel="recipe records"
                onPageChange={setPage}
              />
            </MotionPanel>

          </div>

          {error ? <p className="mt-4 text-sm text-red-600">{error}</p> : null}
          </>
          ) : activeRecipePanel === "analytics" ? (
            <RecipeDatasetAnalytics token={token} />
          ) : (
            <RecipeMetadataReview token={token} onInspect={(recipeId) => openDetailModal(recipeId, true)} />
          )}
        </div>
      </main>

      {detailModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 px-4 py-6 backdrop-blur-sm">
          <div className="max-h-[90vh] w-full max-w-5xl overflow-y-auto rounded-2xl bg-white shadow-2xl">
            <div className="sticky top-0 z-10 flex items-center justify-between gap-4 border-b border-slate-200 bg-white px-6 py-4">
              <div>
                <h2 className="text-lg font-bold text-primary">{detailReadOnly ? "Recipe Record Inspection" : "Recipe Record Detail"}</h2>
                <p className="mt-1 text-sm text-slate-500">
                  {detailReadOnly ? "Read-only inspection from Metadata Review." : "Inspect the selected database record before editing metadata or archiving it."}
                </p>
              </div>
              <button
                onClick={() => { setDetailModalOpen(false); setDetailReadOnly(false); }}
                className="rounded-full p-2 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
                aria-label="Close recipe detail"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            <div className="p-6">
              {detailLoading ? (
                <div className="space-y-4">
                  <SkeletonBlock className="h-44 w-full rounded-xl" />
                  <SkeletonBlock className="h-5 w-2/3" />
                  <SkeletonBlock className="h-4 w-full" />
                  <SkeletonBlock className="h-4 w-full" />
                </div>
              ) : selectedRecipe ? (
                <div className="space-y-5">
                  <div className="grid gap-5 lg:grid-cols-[320px_minmax(0,1fr)]">
                    {selectedRecipe.food_image ? (
                      <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
                        <img
                          src={selectedRecipe.food_image}
                          alt={recipeTitle(selectedRecipe)}
                          className="h-64 w-full object-cover"
                        />
                      </div>
                    ) : (
                      <div className="flex h-64 items-center justify-center rounded-xl border border-slate-200 bg-slate-100 text-slate-400">
                        <span className="material-symbols-outlined text-5xl">
                          restaurant_menu
                        </span>
                      </div>
                    )}

                    <div className="min-w-0">
                      <h3 className="text-2xl font-bold text-primary">
                        {recipeTitle(selectedRecipe)}
                      </h3>
                      <p className="mt-1 text-sm text-slate-500">
                        {selectedRecipe.cuisine || "N/A"} |{" "}
                        {selectedRecipe.region || "No region"} |{" "}
                        {selectedRecipe.source || "No source"}
                      </p>

                      <div className="mt-5 grid gap-3 sm:grid-cols-2">
                        {([
                          ["Recipe ID", selectedRecipe.recipe_id],
                          ["Recipe No", selectedRecipe.recipe_no || "N/A"],
                          ["User Post ID", selectedRecipe.user_post_id || "N/A"],
                          ["Status", selectedRecipe.status || "N/A"],
                          ["Source", selectedRecipe.source || "N/A"],
                          ["Cooking Time", selectedRecipe.cooking_time || "N/A"],
                          ["Servings", selectedRecipe.servings || "N/A"],
                          ["Created", formatDateTime(selectedRecipe.created_at)],
                          ["Updated", formatDateTime(selectedRecipe.updated_at)],
                          ["Reviewed", formatDateTime(selectedRecipe.reviewed_at)],
                          ["Rejected", selectedRecipe.rejection_reason || "N/A"],
                          ["Archived", formatDateTime(selectedRecipe.archived_at)],
                        ] as Array<[string, string]>).map(([label, value]) => (
                          <div
                            key={label}
                            className="rounded-lg border border-slate-200 bg-slate-50 p-3"
                          >
                            <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">
                              {label}
                            </p>
                            <p className="mt-1 break-words text-sm font-semibold text-slate-700">
                              {value as string}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="grid gap-4 lg:grid-cols-2">
                    {([
                      ["Ingredients", detailLists.ingredients],
                      ["Instructions", detailLists.instructions],
                      ["Allergens", detailLists.allergens],
                      ["Dietary Tags", detailLists.dietaryTags],
                      ["Meal Type", detailLists.mealType],
                      ["Course Type", detailLists.courseType],
                      ["Food Category", detailLists.foodCategory],
                      ["Substitutions", detailLists.substitutions],
                    ] as Array<[string, string[]]>).map(([label, items]) => (
                      <div key={label} className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                        <p className="text-xs font-bold uppercase tracking-widest text-slate-400">
                          {label}
                        </p>
                        {items.length > 0 ? (
                          <ul className="mt-3 space-y-2 text-sm text-slate-600">
                            {items.map((item, index) => (
                              <li key={`${label}-${index}`} className="flex gap-2">
                                <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-primary" />
                                <span>{item}</span>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="mt-3 text-sm text-slate-400">No data listed.</p>
                        )}
                      </div>
                    ))}
                  </div>

                  <MetadataSuggestionReview
                    token={token}
                    recipeId={selectedRecipe.recipe_id}
                    currentValues={selectedRecipe as unknown as Record<string, unknown>}
                    onReviewed={() => { void fetchRecipeDetail(selectedRecipe.recipe_id); }}
                  />

                  <div className="rounded-lg border border-slate-200 bg-slate-950 p-4">
                    <p className="text-xs font-bold uppercase tracking-widest text-slate-400">
                      Record Snapshot
                    </p>
                    <pre className="mt-3 overflow-x-auto whitespace-pre-wrap break-words text-xs leading-5 text-slate-200">
                      {toPrettyJson(selectedRecipe)}
                    </pre>
                  </div>

                  {!detailReadOnly ? (
                    <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 pt-5">
                      <button
                        onClick={() => openEditEditor(selectedRecipe)}
                        className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-bold text-slate-600 transition-colors hover:bg-slate-50"
                      >
                        Edit Metadata
                      </button>
                      <button
                        onClick={() => handleArchiveRecipe(selectedRecipe)}
                        disabled={Boolean(selectedRecipe.archived_at)}
                        className="rounded-lg border border-red-200 px-4 py-2 text-sm font-bold text-red-600 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        Archive Recipe
                      </button>
                    </div>
                  ) : null}
                </div>
              ) : (
                <div className="py-16 text-center text-sm text-slate-400">
                  Loading recipe details...
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {editorOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 px-4 py-6 backdrop-blur-sm">
          <div
            className={`max-h-[90vh] w-full overflow-y-auto rounded-2xl bg-white shadow-2xl ${
              editingRecipeId ? "max-w-2xl" : "max-w-5xl"
            }`}
          >
            <div className="sticky top-0 z-10 border-b border-slate-200 bg-white px-6 py-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h3 className="text-lg font-bold text-primary">
                    {editingRecipeId ? "Manage Recipe Record" : "Add Recipe"}
                  </h3>
                  <p className="mt-1 text-sm text-slate-500">
                    {editingRecipeId
                      ? "Only admin-managed metadata can be changed here. User-authored title, ingredients, and instructions stay read-only."
                      : "Create an admin-managed recipe record."}
                  </p>
                </div>
                <button
                  onClick={() => {
                    if (saving) return;
                    setEditorOpen(false);
                  }}
                  className="rounded-full p-2 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
                >
                  <span className="material-symbols-outlined">close</span>
                </button>
              </div>
            </div>

            <div className="grid gap-4 p-6 md:grid-cols-2">
              {(editingRecipeId
                ? [
                    ["status", "Status"],
                    ["source", "Source"],
                    ["recipeNo", "Recipe No"],
                    ["userPostId", "User Post ID"],
                    ["rejectionReason", "Rejection Reason"],
                  ]
                : [
                    ["title", "Title"],
                    ["cuisine", "Cuisine"],
                    ["region", "Region"],
                    ["source", "Source"],
                    ["status", "Status"],
                    ["foodImage", "Food Image URL"],
                    ["cookingTime", "Cooking Time"],
                    ["servings", "Servings"],
                    ["recipeNo", "Recipe No"],
                    ["userPostId", "User Post ID"],
                    ["rejectionReason", "Rejection Reason"],
                  ]
              ).map(([key, label]) => (
                <div key={key} className={key === "foodImage" ? "md:col-span-2" : ""}>
                  <label className="mb-1.5 ml-0.5 block text-[10px] font-bold uppercase tracking-widest text-slate-400">
                    {label}
                  </label>
                  <input
                    type="text"
                    value={form[key as keyof RecipeFormState]}
                    onChange={(event) =>
                      handleEditorChange(
                        key as keyof RecipeFormState,
                        event.target.value as never,
                      )
                    }
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-4 py-2 text-sm text-slate-700 focus:border-primary focus:bg-white focus:outline-none"
                  />
                </div>
              ))}

              {!editingRecipeId ? ([
                ["ingredientsJson", "Ingredients JSONB"],
                ["instructions", "Instructions"],
                ["allergensJson", "Allergens JSONB"],
                ["dietaryTagsJson", "Dietary Tags JSONB"],
                ["mealTypeJson", "Meal Type JSONB"],
                ["courseTypeJson", "Course Type JSONB"],
                ["foodCategoryJson", "Food Category JSONB"],
                ["substitutionJson", "Substitution JSONB"],
                ["substitutionsJson", "Substitutions JSONB"],
                ["nerJson", "NER JSONB"],
              ].map(([key, label]) => (
                <div key={key}>
                  <label className="mb-1.5 ml-0.5 block text-[10px] font-bold uppercase tracking-widest text-slate-400">
                    {label}
                  </label>
                  <textarea
                    value={form[key as keyof RecipeFormState]}
                    onChange={(event) =>
                      handleEditorChange(
                        key as keyof RecipeFormState,
                        event.target.value as never,
                      )
                    }
                    rows={6}
                    placeholder={
                      key === "instructions"
                        ? "One instruction per line"
                        : "Paste valid JSON"
                    }
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700 focus:border-primary focus:bg-white focus:outline-none"
                  />
                </div>
              ))) : (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 md:col-span-2">
                  <p className="text-sm font-semibold text-amber-900">
                    Recipe content is read-only in admin.
                  </p>
                  <p className="mt-1 text-sm leading-6 text-amber-800">
                    The original user owns the recipe title, ingredients,
                    instructions, and other content fields. Use this form only for
                    system metadata such as status, source, recipe number, linked
                    user post, and rejection notes.
                  </p>
                </div>
              )}
            </div>

            {formError ? (
              <p className="px-6 pb-4 text-sm text-red-600">{formError}</p>
            ) : null}

            <div className="flex justify-end gap-2 border-t border-slate-200 px-6 py-4">
              <button
                onClick={() => setEditorOpen(false)}
                disabled={saving}
                className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-bold text-slate-600 transition-colors hover:bg-slate-50 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                onClick={handleSaveRecipe}
                disabled={saving}
                className="rounded-lg bg-primary px-4 py-2 text-sm font-bold text-white transition-colors hover:opacity-95 disabled:opacity-60"
              >
                {saving ? "Saving..." : editingRecipeId ? "Save Metadata" : "Create Recipe"}
              </button>
            </div>
          </div>
        </div>
      )}

      <Footer />
    </section>
  );
};

export default Recipes;

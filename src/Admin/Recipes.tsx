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
import { RecipeMetadataReview } from "./RecipeDatasetPanels";
import { MetadataSuggestionReview } from "./MetadataSuggestionReview";
import { RecipeAiNormalization } from "./RecipeAiNormalization";
import RecipeImportPanel from "./RecipeImportPanel";
import { RecipeImportCandidateReview } from "./RecipeImportCandidateReview";
import RecipeDesiredPolicyPanel from "./RecipeDesiredPolicyPanel";
import RecipeTaxonomyPanel from "./RecipeTaxonomyPanel";
import { safeExternalUrl } from "./recipeCandidateReviewUiModel";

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
  archived_by?: string | number | null;
}

interface RecipeImportSource {
  provider: string;
  external_recipe_id: string;
  source_url: string | null;
  imported_at: string | null;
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
  importSource?: RecipeImportSource | null;
}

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

/** One line per ingredient object, e.g. "100 g Rice Flour Pancakes, sliced". */
const formatIngredients = (value: unknown): string[] => {
  const parsed = parseData(value);
  if (!parsed) return [];
  if (Array.isArray(parsed)) return parsed.flatMap((item) => formatIngredients(item));
  if (typeof parsed === "object") {
    const record = parsed as Record<string, unknown>;
    if (Array.isArray(record.items)) {
      const heading = normalizeString(record.group ?? record.layer);
      return formatIngredients(record.items).map((item) => (heading ? `${heading}: ${item}` : item));
    }
    if (typeof record.name !== "string") return formatList(record);
    const text = (field: unknown) => (typeof field === "number" ? String(field) : normalizeString(field));
    const line = [text(record.quantity ?? record.amount), text(record.size), text(record.unit), record.name.trim()]
      .filter(Boolean)
      .join(" ");
    const preparation = text(record.preparation);
    return [preparation ? `${line}, ${preparation}` : line];
  }
  return String(parsed).split(/\r?\n/).map((item) => item.trim()).filter(Boolean);
};

/** One line per substitution entry, e.g. "fish sauce → soy sauce". */
const formatSubstitutions = (value: unknown): string[] => {
  const parsed = parseData(value);
  if (!Array.isArray(parsed)) return formatList(parsed);
  return parsed.flatMap((item) => {
    if (!item || typeof item !== "object" || typeof (item as Record<string, unknown>).name !== "string") return formatList(item);
    const entry = item as { name: string; substitutions?: unknown; substitution?: unknown };
    const options = formatList(entry.substitutions ?? entry.substitution);
    return [options.length ? `${entry.name} → ${options.join(", ")}` : entry.name];
  });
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
  const [metadataRefreshKey, setMetadataRefreshKey] = useState(0);
  const [importSource, setImportSource] = useState<RecipeImportSource | null>(null);
  const importSourceHref = safeExternalUrl(importSource?.source_url);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const [detailModalOpen, setDetailModalOpen] = useState(false);
  const [detailReadOnly, setDetailReadOnly] = useState(false);
  const [activeRecipePanel, setActiveRecipePanel] = useState<"recipes" | "import" | "taxonomy" | "review" | "candidate-review">("recipes");
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingRecipeId, setEditingRecipeId] = useState<string | null>(null);
  const [form, setForm] = useState<RecipeFormState>(emptyForm);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const [archivingId, setArchivingId] = useState<string | null>(null);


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

  const fetchRecipeDetail = useCallback(
    async (recipeId: string) => {
      if (!token) return;

      setDetailLoading(true);
      setDetailError("");
      try {
        const response = await fetch(`${API_URL}/api/recipes/${recipeId}`, {
          headers: authHeaders(token),
        });

        if (!response.ok) {
          throw new Error("Failed to fetch recipe details");
        }

        const data: RecipeDetailResponse = await response.json();
        setSelectedRecipe(data.recipe);
        setImportSource(data.importSource ?? null);
      } catch (detailError) {
        console.error(detailError);
        setDetailError("Unable to load this recipe. Close the dialog and retry.");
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
    if (selectedRecipeId) {
      fetchRecipeDetail(selectedRecipeId);
    }
  }, [selectedRecipeId, fetchRecipeDetail]);

  const openDetailModal = (recipeId: string, readOnly = false) => {
    setSelectedRecipe(null);
    setImportSource(null);
    setDetailError("");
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

  const safePage = Math.min(page, pagination.totalPages || 1);

  const detailLists = useMemo(
    () => ({
      ingredients: formatIngredients(selectedRecipe?.ingredients),
      instructions: formatInstructions(selectedRecipe?.instructions),
      allergens: formatList(selectedRecipe?.allergens),
      dietaryTags: formatList(selectedRecipe?.dietary_tags),
      mealType: formatList(selectedRecipe?.meal_type),
      courseType: formatList(selectedRecipe?.course_type),
      foodCategory: formatList(selectedRecipe?.food_category),
      substitutions: formatSubstitutions(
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

            {activeRecipePanel === "recipes" ? <button
              onClick={openCreateEditor}
              className="inline-flex items-center justify-center rounded-lg bg-[#E07B2A] px-4 py-2 text-sm font-bold text-white transition-colors hover:opacity-95"
            >
              Add Recipe
            </button> : null}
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

          <nav aria-label="Recipe module sections" className="mb-4 flex flex-wrap gap-2 rounded-xl border border-slate-200 bg-white p-2 shadow-sm">
            {([
              ["recipes", "Recipes"],
              ["import", "Import"],
              ["taxonomy", "Taxonomy"],
              ["candidate-review", "Candidate Review"],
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
          ) : activeRecipePanel === "import" ? (
            <div><RecipeDesiredPolicyPanel token={token} /><section aria-label="Advanced Provider Execution"><h2 className="mb-3 text-lg font-bold text-primary">Advanced / Provider Execution</h2><RecipeImportPanel token={token} /></section></div>
          ) : activeRecipePanel === "taxonomy" ? (
            <RecipeTaxonomyPanel token={token} />
          ) : activeRecipePanel === "candidate-review" ? (
            <RecipeImportCandidateReview token={token} />
          ) : (
            <RecipeMetadataReview token={token} onInspect={(recipeId) => openDetailModal(recipeId, true)} />
          )}
        </div>
      </main>

      {detailModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 px-4 py-6 backdrop-blur-sm">
          <div role="dialog" aria-modal="true" aria-labelledby="recipe-detail-heading" className="max-h-[90vh] w-full max-w-5xl overflow-y-auto rounded-2xl bg-white shadow-2xl">
            <div className="sticky top-0 z-10 flex items-center justify-between gap-4 border-b border-slate-200 bg-white px-6 py-4">
              <div>
                <h2 id="recipe-detail-heading" className="text-lg font-bold text-primary">{detailReadOnly ? "Recipe Record Inspection" : "Recipe Record Detail"}</h2>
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
              {detailLoading && !selectedRecipe ? (
                <div className="space-y-4">
                  <SkeletonBlock className="h-44 w-full rounded-xl" />
                  <SkeletonBlock className="h-5 w-2/3" />
                  <SkeletonBlock className="h-4 w-full" />
                  <SkeletonBlock className="h-4 w-full" />
                </div>
              ) : detailError ? (
                <div role="alert" className="py-16 text-center text-sm text-red-700">{detailError}</div>
              ) : selectedRecipe ? (
                <div className="space-y-5">
                  <div className="grid gap-5 lg:grid-cols-[minmax(220px,300px)_minmax(0,1fr)]">
                    {selectedRecipe.food_image ? (
                      <div className="h-48 overflow-hidden rounded-xl border border-slate-200 bg-slate-100 sm:h-56 lg:h-60">
                        <img
                          src={selectedRecipe.food_image}
                          alt={recipeTitle(selectedRecipe)}
                          className="h-full w-full object-cover"
                        />
                      </div>
                    ) : (
                      <div className="flex h-48 items-center justify-center rounded-xl border border-slate-200 bg-slate-100 text-slate-400 sm:h-56 lg:h-60">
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
                      <span className="mt-3 inline-flex rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold capitalize text-slate-700">
                        {selectedRecipe.status || "Unknown status"}
                      </span>
                      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-slate-600">
                        <span>Cooking time: {selectedRecipe.cooking_time || "Not listed"}</span>
                        <span>Servings: {selectedRecipe.servings || "Not listed"}</span>
                      </div>
                      {importSource ? (
                        <p className="mt-2 break-all text-xs text-slate-600" data-testid="recipe-import-source">
                          Imported from {importSource.provider} #{importSource.external_recipe_id}
                          {importSourceHref ? (
                            <>
                              {" · "}
                              <a href={importSourceHref} target="_blank" rel="noopener noreferrer" className="font-medium text-primary underline underline-offset-2">Original source</a>
                            </>
                          ) : " · No source link recorded"}
                        </p>
                      ) : null}

                    </div>
                  </div>

                  <div className="grid gap-4 lg:grid-cols-2">
                    {([[
                      "Ingredients", detailLists.ingredients,
                    ], [
                      "Instructions", detailLists.instructions,
                    ]] as Array<[string, string[]]>).map(([label, items]) => (
                      <section key={label} aria-label={label} className="rounded-lg border border-slate-200 bg-white p-4">
                        <h4 className="text-sm font-bold text-slate-800">{label}</h4>
                        {items.length ? (
                          <ol className="mt-3 space-y-2 text-sm leading-6 text-slate-700">
                            {items.map((item, index) => (
                              <li key={`${label}-${index}`} className="flex gap-2 whitespace-pre-wrap break-words">
                                <span className="shrink-0 font-semibold text-primary">{label === "Instructions" ? `${index + 1}.` : "•"}</span>
                                <span>{item}</span>
                              </li>
                            ))}
                          </ol>
                        ) : <p className="mt-3 text-sm text-slate-400">No {label.toLowerCase()} listed.</p>}
                      </section>
                    ))}
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    {([[
                      "Allergens", detailLists.allergens,
                    ], [
                      "Dietary Tags", detailLists.dietaryTags,
                    ], [
                      "Meal Type", detailLists.mealType,
                    ], [
                      "Course Type", detailLists.courseType,
                    ], [
                      "Food Category", detailLists.foodCategory,
                    ], [
                      "Substitutions", detailLists.substitutions,
                    ]] as Array<[string, string[]]>).map(([label, items]) => (
                      <div key={label} className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                        <p className="text-xs font-bold uppercase tracking-widest text-slate-500">{label}</p>
                        {items.length ? (
                          <ul className="mt-3 space-y-2 text-sm text-slate-600">
                            {items.map((item, index) => <li key={`${label}-${index}`} className="whitespace-pre-wrap break-words">{item}</li>)}
                          </ul>
                        ) : <p className="mt-3 text-sm text-slate-400">No data listed.</p>}
                      </div>
                    ))}
                  </div>

                  <details className="rounded-lg border border-slate-200 bg-slate-50">
                    <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary">
                      Technical details and record history
                    </summary>
                    <div className="grid gap-3 border-t border-slate-200 p-4 sm:grid-cols-2">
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
                          ["Archived By", selectedRecipe.archived_by != null ? String(selectedRecipe.archived_by) : "N/A"],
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
                      <details className="rounded-lg border border-slate-200 bg-slate-950 p-4 sm:col-span-2">
                        <summary className="cursor-pointer text-xs font-bold uppercase tracking-widest text-slate-300">Full record snapshot</summary>
                        <pre className="mt-3 max-h-80 overflow-auto whitespace-pre-wrap break-words text-xs leading-5 text-slate-200">
                          {toPrettyJson(selectedRecipe)}
                        </pre>
                      </details>
                    </div>
                  </details>

                  <RecipeAiNormalization
                    token={token}
                    recipeId={selectedRecipe.recipe_id}
                    canNormalize={selectedRecipe.source === "official" && !selectedRecipe.user_post_id}
                    onGenerated={() => setMetadataRefreshKey((key) => key + 1)}
                    onApplied={() => {
                      void fetchRecipeDetail(selectedRecipe.recipe_id);
                      setMetadataRefreshKey((key) => key + 1);
                    }}
                  />

                  <MetadataSuggestionReview
                    token={token}
                    recipeId={selectedRecipe.recipe_id}
                    currentValues={selectedRecipe as unknown as Record<string, unknown>}
                    onReviewed={() => { void fetchRecipeDetail(selectedRecipe.recipe_id); }}
                    refreshKey={metadataRefreshKey}
                  />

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

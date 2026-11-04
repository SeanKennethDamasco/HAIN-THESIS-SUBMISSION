import { useState, type CSSProperties, type ReactNode } from "react";
import {
  ActionHistory,
  type ReportAction,
  ReportActionsMenu,
  ReportBadge,
  ReportDetailSkeleton,
  ReportStatusBadge,
  reportDetailLabelClass,
  reportDetailSectionTitleClass,
  reportDetailTitleClass,
  startReviewButtonClass,
} from "./ReportTableUI";
import { canUndoReportResolution } from "./reportDecision";

export interface ReportUser {
  display_name: string | null;
  email: string | null;
  profile_image_url: string | null;
}

export interface RecipeReport {
  report_id: string;
  target_subtype: "recipe_master" | "ai_suggestion" | null;
  reason_category: string;
  reason_text: string | null;
  resolution?: string | null;
  status?: string;
  created_at: string;
  reporter: ReportUser | null;
  target_owner: ReportUser | null;
  target: RecipeTargetSummary | null;
}

export interface RecipeTargetSummary {
  id?: string;
  title?: string | null;
  description?: string | null;
  image_url?: string | null;
  target_kind?: "recipe_master" | "ai_suggestion";
  status?: string | null;
  created_at?: string | null;
}

export type RecipeTargetDetail = Record<string, unknown> & {
  target_kind?: "recipe_master" | "ai_suggestion";
  recipe_id?: string;
  suggestion_id?: string;
  title?: string | null;
  recipe_title?: string | null;
  recipe_description?: string | null;
  food_image?: string | null;
  status?: string | null;
  source?: string | null;
  created_at?: string | null;
  reviewed_at?: string | null;
};

export interface RecipeReportDetailResponse {
  report: RecipeReport;
  target: RecipeTargetDetail | null;
  actions?: ReportAction[];
}

export type RecipeResolution = "keep_recipe" | "remove_recipe" | "dismissed";

export const recipeResolutionLabels: Record<RecipeResolution, string> = {
  keep_recipe: "Keep Recipe",
  remove_recipe: "Remove Recipe",
  dismissed: "Dismiss",
};

const reasonStyles: Record<string, CSSProperties> = {
  spam: { backgroundColor: "#ffedd5", color: "#c2410c" },
  inappropriate: { backgroundColor: "#ffe4e6", color: "#f43f5e" },
  duplicate: { backgroundColor: "#dbeafe", color: "#3b82f6" },
  copyright: { backgroundColor: "#f1f5f9", color: "#475569" },
  default: { backgroundColor: "#e2e8f0", color: "#475569" },
};

export const getRecipeReasonStyle = (reason: string) =>
  reasonStyles[reason.trim().toLowerCase()] || reasonStyles.default;

export const formatRecipeDateTime = (value?: string | null) => {
  if (!value) return "N/A";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "N/A";

  return date.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
};

export const getRecipeDisplayName = (user: ReportUser | null | undefined) =>
  user?.display_name || user?.email || "Unknown user";

export const getRecipeInitials = (name: string) =>
  name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("") || "U";

const parseData = (data: unknown): unknown => {
  if (!data) return null;
  if (typeof data !== "string") return data;

  const trimmed = data.trim();
  if (!trimmed) return null;

  try {
    return JSON.parse(trimmed);
  } catch {
    return trimmed;
  }
};

const formatScalar = (value: unknown): string => {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return String(
      record.name ||
        record.item ||
        record.text ||
        record.step ||
        record.instruction ||
        JSON.stringify(record),
    );
  }
  return "";
};

const formatList = (data: unknown): string[] => {
  const parsed = parseData(data);
  if (!parsed) return [];

  if (Array.isArray(parsed)) {
    return parsed.flatMap((item) => formatList(item)).filter(Boolean);
  }

  if (typeof parsed === "object") {
    return Object.values(parsed as Record<string, unknown>)
      .flatMap((item) => formatList(item))
      .filter(Boolean);
  }

  return String(parsed)
    .split(/\r?\n|,/)
    .map((item) => item.trim())
    .filter(Boolean);
};

const getObjectText = (record: Record<string, unknown>, keys: string[]) => {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number") return String(value);
  }

  return "";
};

const formatSubstitutionValue = (value: unknown): string => {
  const items = formatList(value);
  return items.join(", ");
};

const formatSubstitutionEntry = (original: string, replacements: unknown) => {
  const replacement = formatSubstitutionValue(replacements);
  return replacement ? `${original} - ${replacement}` : original;
};

const formatSubstitutions = (data: unknown): string[] => {
  const parsed = parseData(data);
  if (!parsed) return [];

  if (typeof parsed === "string") {
    const value = parsed.trim();
    if (!value) return [];

    const colonPair = value.match(/^([^:]+):\s*(.+)$/);
    if (colonPair) return [`${colonPair[1].trim()} - ${colonPair[2].trim()}`];

    if (value.includes(" - ")) {
      return value
        .split(/\r?\n|;/)
        .map((item) => item.trim())
        .filter(Boolean);
    }

    return formatList(value);
  }

  if (Array.isArray(parsed)) {
    return parsed
      .flatMap((item) => {
        const normalized = parseData(item);

        if (!normalized || typeof normalized !== "object" || Array.isArray(normalized)) {
          return formatList(normalized);
        }

        const record = normalized as Record<string, unknown>;
        const original = getObjectText(record, [
          "ingredient",
          "original",
          "original_ingredient",
          "from",
          "name",
          "item",
        ]);
        const replacement = formatSubstitutionValue(
          record.substitutes ??
            record.substitute ??
            record.substitutions ??
            record.alternatives ??
            record.replacements ??
            record.to,
        );

        if (original && replacement) return [`${original} - ${replacement}`];
        if (original) return [original];
        if (replacement) return [replacement];

        return Object.entries(record)
          .map(([entryOriginal, entryReplacements]) =>
            formatSubstitutionEntry(entryOriginal, entryReplacements),
          )
          .filter(Boolean);
      })
      .filter(Boolean);
  }

  if (typeof parsed === "object") {
    return Object.entries(parsed as Record<string, unknown>)
      .map(([original, replacements]) => formatSubstitutionEntry(original, replacements))
      .filter(Boolean);
  }

  return formatList(parsed);
};

interface IngredientRow {
  name: string;
  quantity: string;
  unit: string;
  preparation: string;
}

interface SubstitutionRow {
  ingredient: string;
  alternatives: string;
}

const formatIngredients = (data: unknown): IngredientRow[] => {
  const parsed = parseData(data);
  if (!parsed) return [];

  if (Array.isArray(parsed)) {
    return parsed
      .flatMap((item) => {
        const normalized = parseData(item);
        if (!normalized || typeof normalized !== "object" || Array.isArray(normalized)) {
          return formatList(normalized).map((name) => ({
            name,
            quantity: "",
            unit: "",
            preparation: "",
          }));
        }

        const record = normalized as Record<string, unknown>;
        return [
          {
            name: getObjectText(record, ["name", "ingredient", "item", "text"]),
            quantity: getObjectText(record, ["quantity", "qty", "amount"]),
            unit: getObjectText(record, ["unit", "measure", "measurement"]),
            preparation: getObjectText(record, ["preparation", "prep", "note", "notes"]),
          },
        ];
      })
      .filter((row) => row.name || row.quantity || row.unit || row.preparation);
  }

  return formatList(parsed).map((name) => ({
    name,
    quantity: "",
    unit: "",
    preparation: "",
  }));
};

const formatSubstitutionRows = (data: unknown): SubstitutionRow[] =>
  formatSubstitutions(data)
    .map((item) => {
      const [ingredient, ...rest] = item.split(" - ");
      return {
        ingredient: ingredient?.trim() || "N/A",
        alternatives: rest.join(" - ").trim(),
      };
    })
    .filter((row) => row.ingredient || row.alternatives);

const DetailField = ({ label, value }: { label: string; value: unknown }) => (
  <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
    <p className={reportDetailLabelClass}>
      {label}
    </p>
    <p className="mt-1 break-words text-sm font-semibold text-slate-700">
      {value === null || value === undefined || value === "" ? "N/A" : formatScalar(value)}
    </p>
  </div>
);

const ListSection = ({ title, items }: { title: string; items: string[] }) => (
  <section className="rounded-md border border-slate-200 bg-slate-50 p-4">
    <h4 className="text-sm font-extrabold text-primary">{title}</h4>
    {items.length > 0 ? (
      <ul className="mt-2 space-y-2 text-sm text-slate-600">
        {items.map((item, index) => (
          <li key={`${title}-${index}`} className="flex gap-2">
            <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
            <span className="break-words">{item}</span>
          </li>
        ))}
      </ul>
    ) : (
      <p className="mt-2 text-sm text-slate-400">No data listed.</p>
    )}
  </section>
);

const TableSection = ({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) => (
  <section className="overflow-hidden rounded-md bg-slate-50 ring-1 ring-slate-100">
    <h4 className="px-4 py-3 text-sm font-extrabold text-primary">
      {title}
    </h4>
    <div className="overflow-x-auto px-3 pb-3">{children}</div>
  </section>
);

const IngredientTable = ({ rows }: { rows: IngredientRow[] }) => (
  <TableSection title="Ingredients">
    {rows.length > 0 ? (
      <table className="w-full min-w-[560px] overflow-hidden rounded-md bg-white text-left text-sm">
        <thead className="bg-slate-100 text-[11px] font-bold uppercase tracking-wider text-slate-400">
          <tr>
            <th className="px-4 py-3">Name</th>
            <th className="px-4 py-3">Quantity</th>
            <th className="px-4 py-3">Unit</th>
            <th className="px-4 py-3">Preparation</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 text-slate-700">
          {rows.map((row, index) => (
            <tr key={`${row.name}-${index}`}>
              <td className="px-4 py-3 font-semibold">{row.name || "N/A"}</td>
              <td className="px-4 py-3">{row.quantity || "N/A"}</td>
              <td className="px-4 py-3">{row.unit || "N/A"}</td>
              <td className="px-4 py-3">{row.preparation || "N/A"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    ) : (
      <p className="px-4 py-4 text-sm text-slate-400">No data listed.</p>
    )}
  </TableSection>
);

const SubstitutionTable = ({ rows }: { rows: SubstitutionRow[] }) => (
  <TableSection title="Substitutions">
    {rows.length > 0 ? (
      <table className="w-full min-w-[460px] overflow-hidden rounded-md bg-white text-left text-sm">
        <thead className="bg-slate-100 text-[11px] font-bold uppercase tracking-wider text-slate-400">
          <tr>
            <th className="px-4 py-3">Ingredient</th>
            <th className="px-4 py-3">Alternatives</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 text-slate-700">
          {rows.map((row, index) => (
            <tr key={`${row.ingredient}-${index}`}>
              <td className="px-4 py-3 font-semibold">{row.ingredient || "N/A"}</td>
              <td className="px-4 py-3">{row.alternatives || "N/A"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    ) : (
      <p className="px-4 py-4 text-sm text-slate-400">No data listed.</p>
    )}
  </TableSection>
);

const DetailImage = ({ src, alt }: { src?: string | null; alt: string }) => {
  const [hasError, setHasError] = useState(false);

  if (!src || hasError) {
    return (
      <div
        className="flex w-full flex-col items-center justify-center gap-3 rounded-lg border border-slate-200 bg-slate-100 text-slate-400"
        style={{ aspectRatio: "1 / 1" }}
      >
        <span className="material-symbols-outlined text-4xl">restaurant_menu</span>
        <span className="text-xs font-bold uppercase">No image available</span>
      </div>
    );
  }

  return (
    <div
      className="w-full overflow-hidden rounded-lg border border-slate-200 bg-slate-100 shadow-sm"
      style={{ aspectRatio: "1 / 1" }}
    >
      <img
        src={src}
        alt={alt}
        onError={() => setHasError(true)}
        className="h-full w-full object-cover"
      />
    </div>
  );
};

const UserSummary = ({
  label,
  user,
}: {
  label: string;
  user: ReportUser | null | undefined;
}) => {
  const name = getRecipeDisplayName(user);
  const [imageFailed, setImageFailed] = useState(false);

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4">
      <p className={reportDetailLabelClass}>
        {label}
      </p>
      <div className="mt-3 flex items-center gap-3">
        {user?.profile_image_url && !imageFailed ? (
          <img
            src={user.profile_image_url}
            alt={name}
            onError={() => setImageFailed(true)}
            className="h-10 w-10 rounded-full object-cover"
          />
        ) : (
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-sm font-bold text-slate-500">
            {getRecipeInitials(name)}
          </div>
        )}
        <div className="min-w-0">
          <p className="truncate text-sm font-bold text-slate-800">{name}</p>
          <p className="truncate text-xs text-slate-500">{user?.email}</p>
        </div>
      </div>
    </div>
  );
};

interface RecipeReportDetailViewProps {
  detail: RecipeReportDetailResponse | null;
  error: string;
  isLoading: boolean;
  isSubmitting: boolean;
  actionError: string;
  onBack: () => void;
  onResolve: (resolution: RecipeResolution) => void;
  onUndoResolution: () => void;
  onStartReview?: () => void;
  isStartingReview?: boolean;
}

const RecipeReportDetailView = ({
  detail,
  error,
  isLoading,
  isSubmitting,
  actionError,
  onBack,
  onResolve,
  onUndoResolution,
  onStartReview,
  isStartingReview,
}: RecipeReportDetailViewProps) => {
  const report = detail?.report;
  const target = detail?.target;
  const isAiSuggestion =
    report?.target_subtype === "ai_suggestion" || target?.target_kind === "ai_suggestion";
  const title = isAiSuggestion
    ? target?.recipe_title || "Untitled AI suggestion"
    : target?.title || "Untitled recipe";
  const imageUrl = isAiSuggestion ? null : target?.food_image || null;
  const ingredients = formatIngredients(
    isAiSuggestion ? target?.ingredients_list : target?.ingredients,
  );
  const instructions = formatList(
    isAiSuggestion ? target?.cooking_instructions : target?.instructions,
  );
  const allergens = formatList(target?.allergens);
  const dietaryTags = formatList(target?.dietary_tags);
  const substitutions = formatSubstitutionRows(target?.substitutions ?? target?.substitution);
  const missingIngredients = formatList(target?.missing_ingredients);
  const availableIngredients = formatList(target?.available_ingredients);

  return (
    <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-col gap-3 border-b border-slate-200 px-6 py-4 md:flex-row md:items-center md:justify-between">
        <div>
          <button
            type="button"
            onClick={onBack}
            disabled={isSubmitting}
            className="mb-3 inline-flex items-center gap-2 rounded-md px-0 text-sm font-semibold text-slate-500 hover:text-primary disabled:cursor-not-allowed disabled:opacity-60"
          >
            <span className="material-symbols-outlined text-lg">arrow_back</span>
            Back to recipe reports
          </button>
          <h3 className={reportDetailTitleClass}>Recipe Report Details</h3>
          <p className="text-sm text-slate-500">
            Review the reported recipe before choosing an admin action.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          <ReportStatusBadge status={report?.status} />
          {report?.status === "pending" && onStartReview && (
            <button
              type="button"
              onClick={onStartReview}
              disabled={isStartingReview || isSubmitting}
              className={startReviewButtonClass}
            >
              {isStartingReview ? "Starting..." : "Start Review"}
            </button>
          )}
        </div>
      </div>

      {actionError && (
        <div className="mx-6 mt-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
          {actionError}
        </div>
      )}

      <div className="p-6">
        {isLoading ? (
          <ReportDetailSkeleton />
        ) : error ? (
          <div className="py-20 text-center text-sm font-semibold text-red-600">
            {error}
          </div>
        ) : report && target ? (
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: "1.5rem",
            }}
          >
            <div
              className="w-full rounded-lg border border-slate-200 bg-white p-5"
              style={{
                alignItems: "flex-start",
                display: "flex",
                flexDirection: "row",
                flexWrap: "wrap",
                gap: "2rem",
              }}
            >
              <div
                className="w-full shrink-0"
                style={{
                  flex: "0 0 min(380px, 100%)",
                  maxWidth: "380px",
                }}
              >
                <DetailImage src={imageUrl} alt={title} />
              </div>

              <section className="min-w-0 flex-1">
                <div className="mb-5 flex flex-wrap items-center gap-2">
                  <span className="rounded-md bg-primary px-2.5 py-1 text-xs font-bold uppercase text-white">
                    Recipe Details
                  </span>
                  <span className="rounded-md bg-slate-100 px-2.5 py-1 text-xs font-bold uppercase text-slate-600">
                    {isAiSuggestion ? "AI Suggestion" : "Recipe Master"}
                  </span>
                </div>

                <div
                  className="grid"
                  style={{
                    gap: "1rem",
                    gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))",
                  }}
                >
                  <DetailField label="Title" value={title} />
                  <DetailField
                    label="Description"
                    value={isAiSuggestion ? target.recipe_description : null}
                  />
                  <DetailField
                    label="Cuisine"
                    value={isAiSuggestion ? target.cuisine_type : target.cuisine}
                  />
                  <DetailField
                    label="Servings"
                    value={target.servings}
                  />
                  <DetailField
                    label="Cooking Time"
                    value={
                      isAiSuggestion
                        ? `${target.prep_time_minutes ?? 0} prep / ${target.cook_time_minutes ?? 0} cook`
                        : target.cooking_time
                    }
                  />
                  <DetailField
                    label="Status"
                    value={isAiSuggestion ? target.user_accepted : target.status}
                  />
                  <DetailField
                    label="Source"
                    value={isAiSuggestion ? "ai_suggestion" : target.source}
                  />
                  <DetailField
                    label="Created"
                    value={formatRecipeDateTime(target.created_at as string | null)}
                  />
                </div>
              </section>
            </div>

            <section className="rounded-lg border border-slate-200 bg-white p-5">
              <h4 className={reportDetailSectionTitleClass}>Recipe Content</h4>
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: "1rem",
                  marginTop: "1rem",
                }}
              >
                <div
                  className="grid"
                  style={{
                    gap: "1rem",
                    gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
                  }}
                >
                  <IngredientTable rows={ingredients} />
                  {!isAiSuggestion && <SubstitutionTable rows={substitutions} />}
                </div>

                <div
                  className="grid"
                  style={{
                    gap: "1rem",
                    gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
                  }}
                >
                  <ListSection title="Instructions" items={instructions} />
                  {!isAiSuggestion && <ListSection title="Allergens" items={allergens} />}
                  {isAiSuggestion && (
                    <ListSection title="Available Ingredients" items={availableIngredients} />
                  )}
                  {isAiSuggestion && (
                    <ListSection title="Missing Ingredients" items={missingIngredients} />
                  )}
                </div>

                {!isAiSuggestion && (
                  <div
                    className="grid"
                    style={{
                      gap: "1rem",
                      gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))",
                    }}
                  >
                    <DetailField label="Region" value={target.region} />
                    <DetailField label="Meal Type" value={formatList(target.meal_type).join(", ")} />
                    <DetailField label="Course Type" value={formatList(target.course_type).join(", ")} />
                    <DetailField label="Food Category" value={formatList(target.food_category).join(", ")} />
                    <DetailField label="Dietary Tags" value={dietaryTags.join(", ")} />
                    <DetailField label="Reviewed At" value={formatRecipeDateTime(target.reviewed_at as string | null)} />
                    <DetailField label="Rejection Reason" value={target.rejection_reason} />
                  </div>
                )}

                {isAiSuggestion && (
                  <div
                    className="grid"
                    style={{
                      gap: "1rem",
                      gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))",
                    }}
                  >
                    <DetailField label="Difficulty" value={target.difficulty_level} />
                    <DetailField label="Cost" value={target.estimated_cost_php} />
                    <DetailField label="Confidence" value={target.confidence_score} />
                    <DetailField label="User Cooked" value={target.user_cooked} />
                    <DetailField label="User Rating" value={target.user_rating} />
                    <DetailField label="Nutrition" value={target.nutritional_estimate} />
                  </div>
                )}
              </div>
            </section>

            <section className="rounded-lg border border-slate-200 bg-white p-5">
              <div>
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <h4 className={reportDetailSectionTitleClass}>Report Details</h4>
                  <ReportBadge style={getRecipeReasonStyle(report.reason_category)}>
                    {report.reason_category}
                  </ReportBadge>
                </div>
                <p className="text-sm text-slate-500">
                  Reporter, owner, and timeline for this reported recipe.
                </p>
              </div>

              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: "1rem",
                  marginTop: "1rem",
                }}
              >
                {report.reason_text && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 p-4">
                    <p className="text-xs font-bold uppercase text-amber-700">
                      Report Note
                    </p>
                    <p className="mt-1 break-words text-sm text-amber-800">
                      {report.reason_text}
                    </p>
                  </div>
                )}

                <div
                  className="grid"
                  style={{
                    gap: "1rem",
                    gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
                  }}
                >
                  <UserSummary label="Recipe Owner" user={report.target_owner} />
                  <UserSummary label="Reported By" user={report.reporter} />
                </div>

                <div
                  className="grid"
                  style={{
                    gap: "1rem",
                    gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))",
                  }}
                >
                  <DetailField label="Report Date" value={formatRecipeDateTime(report.created_at)} />
                  <DetailField label="Target Type" value={report.target_subtype} />
                </div>
              </div>
            </section>
          </div>
        ) : (
          <div className="py-20 text-center text-sm text-slate-500">
            No recipe details found.
          </div>
        )}
      </div>

      {detail?.actions && detail.actions.length > 0 && (
        <div className="px-6 pb-4">
          <ActionHistory actions={detail.actions} />
        </div>
      )}

      <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 px-6 py-4">
        {report?.status === "resolved" || report?.status === "dismissed" ? (
          <>
            <p className="mr-auto text-sm text-slate-400 italic">
              {report.status === "dismissed" ? "This report was dismissed." : "This report has already been resolved."}
              {report.status === "resolved" && !canUndoReportResolution(report.resolution) ? " Account restrictions can only be lifted from User Management." : ""}
            </p>
            {report.status === "resolved" && canUndoReportResolution(report.resolution) && <ReportActionsMenu
              disabled={!detail || isSubmitting}
              items={[{ label: "Undo Action", onClick: onUndoResolution, variant: "neutral" }]}
            />}
          </>
        ) : (
          <ReportActionsMenu
            disabled={!detail || isSubmitting}
            items={[
              { label: "Keep Recipe", onClick: () => onResolve("keep_recipe"), variant: "neutral" },
              { label: "Remove Recipe", onClick: () => onResolve("remove_recipe"), variant: "danger" },
              { label: "Dismiss", onClick: () => onResolve("dismissed"), variant: "neutral" },
            ]}
          />
        )}
      </div>
    </section>
  );
};

export default RecipeReportDetailView;

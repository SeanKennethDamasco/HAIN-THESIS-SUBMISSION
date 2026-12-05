import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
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

export interface ReportTarget {
  id: string;
  title: string | null;
  description: string | null;
  image_url: string | null;
  video_url?: string | null;
  tags?: unknown;
  likes_count?: number | null;
  comments_count?: number | null;
  is_active?: boolean | null;
  visibility?: string | null;
  status: string | null;
  post_type: string | null;
  admin_remarks?: string | null;
  rejection_reason?: string | null;
  edit_attempts?: number | null;
  created_at: string | null;
  updated_at?: string | null;
  reviewed_at?: string | null;
  ingredients?: unknown;
  instructions?: unknown;
  cuisine?: string | null;
  cooking_time?: string | number | null;
  servings?: string | number | null;
  meal_type?: unknown;
  course_type?: unknown;
  food_category?: unknown;
  allergens?: unknown;
  dietary_tags?: unknown;
  substitutions?: unknown;
  recipe?: Record<string, unknown> | null;
}

export interface PostReport {
  report_id: string;
  reason_category: string;
  reason_text: string | null;
  resolution?: string | null;
  status?: string;
  created_at: string;
  reporter: ReportUser | null;
  target_owner: ReportUser | null;
  target: ReportTarget | null;
}

export interface PostReportDetailResponse {
  report: PostReport;
  target: ReportTarget | null;
  actions?: ReportAction[];
}

export type PostResolution =
  | "warning_issued"
  | "content_removed"
  | "temporary_suspend_posting"
  | "permanent_ban_posting"
  | "dismissed";

const reasonStyles: Record<string, CSSProperties> = {
  harassment: { backgroundColor: "#fee2e2", color: "#b91c1c" },
  spam: { backgroundColor: "#ffedd5", color: "#c2410c" },
  copyright: { backgroundColor: "#f1f5f9", color: "#475569" },
  misinformation: { backgroundColor: "#fef9c3", color: "#854d0e" },
  offensive: { backgroundColor: "#f3e8ff", color: "#7e22ce" },
  default: { backgroundColor: "#e2e8f0", color: "#475569" },
};

export const resolutionLabels: Record<PostResolution, string> = {
  warning_issued: "Warn",
  content_removed: "Remove Content",
  temporary_suspend_posting: "Suspend Account",
  permanent_ban_posting: "Ban Account",
  dismissed: "Dismiss",
};

export const getDisplayName = (user: ReportUser | null | undefined) =>
  user?.display_name || user?.email || "Unknown user";

export const getInitials = (name: string) =>
  name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("") || "U";

export const formatDateTime = (value?: string | null) => {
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

export const getReasonStyle = (reason: string) =>
  reasonStyles[reason.trim().toLowerCase()] || reasonStyles.default;

const getPlayableVideoUrl = (url: string) =>
  url.replace(/\/video\/upload\/(?!v\d+\/)[^/]+\/v(\d+)\//, "/video/upload/v$1/");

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

const parsePostgresArray = (value: string) => {
  const trimmed = value.trim();
  if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) return null;
  const content = trimmed.slice(1, -1);
  if (!content) return [];

  return Array.from(content.matchAll(/"((?:[^"\\]|\\.)*)"|([^,]+)/g))
    .map((match) => match[1] ?? match[2] ?? "")
    .map((item) => item.replace(/\\"/g, '"').trim())
    .filter(Boolean);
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

  const value = String(parsed).trim();
  const postgresArray = parsePostgresArray(value);
  if (postgresArray) return postgresArray;

  return value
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
          return formatSubstitutions(normalized);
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

const getRecipeValue = (target: ReportTarget, key: string) =>
  target.recipe?.[key] ?? target[key as keyof ReportTarget] ?? null;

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

const DetailTable = ({
  rows,
}: {
  rows: Array<[string, unknown]>;
}) => (
  <div className="overflow-hidden rounded-lg border border-slate-200">
    <table className="w-full text-left text-sm">
      <tbody className="divide-y divide-slate-100">
        {rows.map(([label, value]) => (
          <tr key={label} className="align-top">
            <th className="w-48 bg-slate-50 px-4 py-3 text-xs font-black uppercase tracking-wide text-slate-500">
              {label}
            </th>
            <td className="break-words px-4 py-3 font-semibold text-slate-700">
              {value === null || value === undefined || value === ""
                ? "N/A"
                : formatScalar(value)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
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
        <span className="material-symbols-outlined text-4xl">hide_image</span>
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

const DetailMedia = ({
  imageUrl,
  videoUrl,
  alt,
}: {
  imageUrl?: string | null;
  videoUrl?: string | null;
  alt: string;
}) => {
  const [shouldLoadVideo, setShouldLoadVideo] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const playableVideoUrl = videoUrl ? getPlayableVideoUrl(videoUrl) : "";

  useEffect(() => {
    setShouldLoadVideo(false);
    setVideoFailed(false);
  }, [playableVideoUrl]);

  useEffect(() => {
    if (!shouldLoadVideo || !videoRef.current) return;

    videoRef.current.load();
    videoRef.current.play().catch(() => {
      // Keep native controls visible so the admin can press play manually.
    });
  }, [shouldLoadVideo, playableVideoUrl]);

  if (!videoUrl) {
    return <DetailImage src={imageUrl} alt={alt} />;
  }

  return (
    <div
      className="w-full overflow-hidden rounded-lg border border-slate-200 bg-slate-950 shadow-sm"
      style={{ aspectRatio: "1 / 1" }}
    >
      {!shouldLoadVideo && !videoFailed ? (
        <button
          type="button"
          onClick={() => setShouldLoadVideo(true)}
          className="relative flex h-full w-full items-center justify-center bg-slate-950 text-white"
          aria-label="Play reported video"
        >
          {imageUrl && (
            <img
              src={imageUrl}
              alt={alt}
              className="absolute inset-0 h-full w-full object-contain opacity-80"
            />
          )}
          <span className="material-symbols-outlined relative z-10 flex h-16 w-16 items-center justify-center rounded-full bg-black/65 text-4xl shadow-lg">
            play_arrow
          </span>
        </button>
      ) : !videoFailed ? (
        <video
          key={playableVideoUrl}
          ref={videoRef}
          src={playableVideoUrl}
          controls
          autoPlay
          controlsList="nodownload"
          disablePictureInPicture
          playsInline
          preload="none"
          poster={imageUrl ?? undefined}
          onError={() => setVideoFailed(true)}
          className="h-full w-full bg-slate-950 object-contain"
        />
      ) : (
        <div className="flex h-full w-full flex-col items-center justify-center gap-3 px-5 text-center text-white">
          <span className="material-symbols-outlined text-4xl">videocam_off</span>
          <p className="text-sm font-semibold">This video cannot play inline in this browser.</p>
          <a
            href={playableVideoUrl}
            target="_blank"
            rel="noreferrer"
            className="rounded-md bg-white px-4 py-2 text-xs font-bold text-slate-900 transition-colors hover:bg-slate-100"
          >
            Open Video
          </a>
        </div>
      )}
    </div>
  );
};

const UserAvatar = ({
  user,
  sizeClassName = "h-12 w-12",
}: {
  user: ReportUser | null | undefined;
  sizeClassName?: string;
}) => {
  const name = getDisplayName(user);
  const [imageFailed, setImageFailed] = useState(false);

  if (user?.profile_image_url && !imageFailed) {
    return (
      <img
        src={user.profile_image_url}
        alt={name}
        onError={() => setImageFailed(true)}
        className={`${sizeClassName} shrink-0 rounded-full object-cover`}
      />
    );
  }

  return (
    <div
      className={`${sizeClassName} flex shrink-0 items-center justify-center rounded-full bg-slate-100 text-sm font-bold text-slate-500`}
    >
      {getInitials(name)}
    </div>
  );
};

const formatRelativeDate = (value?: string | null) => {
  if (!value) return "N/A";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "N/A";

  const diffMs = Date.now() - date.getTime();
  const diffDays = Math.max(0, Math.floor(diffMs / 86_400_000));
  if (diffDays <= 0) return "Today";
  if (diffDays === 1) return "1d ago";
  if (diffDays < 7) return `${diffDays}d ago`;
  if (diffDays < 35) return `${Math.floor(diffDays / 7)}w ago`;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
};

const formatCookingTime = (value: unknown) => {
  const text = formatScalar(value).trim();
  if (!text) return "";
  return /^\d+$/.test(text) ? `${text} min` : text;
};

const formatServings = (value: unknown) => {
  const text = formatScalar(value).trim();
  if (!text) return "";
  return /^\d+$/.test(text) ? `${text} pax` : text;
};

const getPreviewChips = ({
  cuisine,
  mealTypes,
  courseTypes,
  foodCategories,
  tags,
}: {
  cuisine: unknown;
  mealTypes: string[];
  courseTypes: string[];
  foodCategories: string[];
  tags: string[];
}) =>
  [
    formatScalar(cuisine),
    ...mealTypes,
    ...courseTypes,
    ...foodCategories,
    ...tags,
  ]
    .map((item) => item.trim())
    .filter(Boolean)
    .filter((item, index, items) => items.indexOf(item) === index)
    .slice(0, 8);

const PostMobilePreview = ({
  target,
  author,
  title,
  isRecipe,
  ingredients,
  instructions,
  chips,
}: {
  target: ReportTarget;
  author: ReportUser | null | undefined;
  title: string;
  isRecipe: boolean;
  ingredients: IngredientRow[];
  instructions: string[];
  chips: string[];
}) => {
  const cookingTime = formatCookingTime(getRecipeValue(target, "cooking_time"));
  const servings = formatServings(getRecipeValue(target, "servings"));
  const description = target.description?.trim();

  return (
    <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
      <div className="border-b border-slate-100 px-5 py-4">
        <h4 className={reportDetailSectionTitleClass}>Reported Post</h4>
        <p className="mt-1 text-sm text-slate-400">
          Web preview based on the mobile post content.
        </p>
      </div>

      <div className="grid gap-8 px-5 py-6 xl:grid-cols-[minmax(360px,0.95fr)_minmax(0,1.15fr)]">
        <div className="min-w-0">
          <DetailMedia imageUrl={target.image_url} videoUrl={target.video_url} alt={title} />
        </div>

        <div className="min-w-0">
          <div className="mb-7 flex items-start justify-between gap-4">
            <div className="flex min-w-0 items-center gap-4">
              <UserAvatar user={author} sizeClassName="h-12 w-12" />
              <div className="min-w-0">
                <p className="truncate text-base font-extrabold text-slate-900">
                  {getDisplayName(author)}
                </p>
                <p className="mt-1 text-sm font-semibold text-slate-400">
                  {formatRelativeDate(target.created_at)}
                  {target.visibility ? ` · ${target.visibility}` : ""}
                </p>
              </div>
            </div>
            <span className="material-symbols-outlined text-slate-400">more_horiz</span>
          </div>

          <h2 className="break-words text-3xl font-black leading-tight text-slate-950 md:text-4xl">
            {target.title || title}
          </h2>

          {description && target.title && (
            <p className="mt-4 break-words text-base leading-7 text-slate-600">
              {description}
            </p>
          )}

          {(cookingTime || servings) && (
            <div className="mt-6 flex flex-wrap items-center gap-5 text-base font-semibold text-slate-500">
              {cookingTime && (
                <span className="inline-flex items-center gap-2">
                  <span className="material-symbols-outlined text-xl">schedule</span>
                  {cookingTime}
                </span>
              )}
              {servings && (
                <span className="inline-flex items-center gap-2">
                  <span className="material-symbols-outlined text-xl">group</span>
                  {servings}
                </span>
              )}
            </div>
          )}

          {chips.length > 0 && (
            <div className="mt-6 flex flex-wrap gap-3">
              {chips.map((chip) => (
                <span
                  key={chip}
                  className="rounded-2xl bg-emerald-50 px-4 py-2 text-sm font-semibold text-slate-700"
                >
                  {chip}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

        {isRecipe && (
        <div className="grid gap-6 border-t border-slate-100 px-5 py-6 xl:grid-cols-2">
            <section>
              <div className="mb-5 flex items-baseline justify-between gap-4">
                <div className="flex flex-wrap items-baseline gap-3">
                <h3 className="text-2xl font-black text-slate-950">Ingredients</h3>
                <span className="text-base font-semibold text-slate-300">
                    {ingredients.length} {ingredients.length === 1 ? "ingredient" : "ingredients"}
                  </span>
                </div>
                <span className="material-symbols-outlined text-slate-900">expand_less</span>
              </div>
              {ingredients.length > 0 ? (
              <ul className="space-y-5">
                  {ingredients.map((ingredient, index) => (
                  <li key={`${ingredient.name}-${index}`} className="flex gap-4 text-base text-slate-700">
                      <span className="mt-2 h-3.5 w-3.5 shrink-0 rounded-full bg-primary" />
                      <span className="break-words">
                        {[ingredient.quantity, ingredient.unit, ingredient.name, ingredient.preparation]
                          .filter(Boolean)
                          .join(" ")}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-slate-400">No ingredients listed.</p>
              )}
            </section>

            <section>
              <div className="mb-6 flex items-baseline justify-between gap-4">
                <div className="flex flex-wrap items-baseline gap-3">
                <h3 className="text-2xl font-black text-slate-950">Steps</h3>
                <span className="text-base font-semibold text-slate-300">
                    {instructions.length} {instructions.length === 1 ? "step" : "steps"}
                  </span>
                </div>
                <span className="material-symbols-outlined text-slate-900">expand_less</span>
              </div>
              {instructions.length > 0 ? (
              <ol className="space-y-6">
                  {instructions.map((instruction, index) => (
                  <li key={`${instruction}-${index}`} className="flex gap-5 text-base text-slate-700">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary text-base font-black text-white">
                        {index + 1}
                      </span>
                    <span className="break-words pt-2">{instruction}</span>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-sm text-slate-400">No steps listed.</p>
              )}
            </section>
          </div>
        )}
    </section>
  );
};

const UserSummary = ({
  label,
  user,
}: {
  label: string;
  user: ReportUser | null | undefined;
}) => {
  const name = getDisplayName(user);

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4">
      <p className={reportDetailLabelClass}>
        {label}
      </p>
      <div className="mt-3 flex items-center gap-3">
        <UserAvatar user={user} sizeClassName="h-10 w-10" />
        <div className="min-w-0">
          <p className="truncate text-sm font-bold text-slate-800">{name}</p>
          <p className="truncate text-xs text-slate-500">{user?.email}</p>
        </div>
      </div>
    </div>
  );
};

interface PostReportDetailViewProps {
  detail: PostReportDetailResponse | null;
  error: string;
  isLoading: boolean;
  isSubmitting: boolean;
  actionError: string;
  onBack: () => void;
  onResolve: (resolution: PostResolution) => void;
  onUndoResolution: () => void;
  onStartReview?: () => void;
  isStartingReview?: boolean;
}

const PostReportDetailView = ({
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
}: PostReportDetailViewProps) => {
  const report = detail?.report;
  const target = detail?.target;
  const title = target?.title || target?.description || "Untitled post";
  const isRecipe = target?.post_type === "recipe" || Boolean(target?.recipe);
  const ingredients = target ? formatIngredients(getRecipeValue(target, "ingredients")) : [];
  const instructions = target ? formatList(getRecipeValue(target, "instructions")) : [];
  const tags = target ? formatList(target.tags) : [];
  const mealTypes = target ? formatList(getRecipeValue(target, "meal_type")) : [];
  const courseTypes = target ? formatList(getRecipeValue(target, "course_type")) : [];
  const foodCategories = target ? formatList(getRecipeValue(target, "food_category")) : [];
  const allergens = target ? formatList(getRecipeValue(target, "allergens")) : [];
  const dietaryTags = target ? formatList(getRecipeValue(target, "dietary_tags")) : [];
  const previewChips = target
    ? getPreviewChips({
        cuisine: getRecipeValue(target, "cuisine"),
        mealTypes,
        courseTypes,
        foodCategories,
        tags,
      })
    : [];
  const substitutions = target
    ? formatSubstitutionRows(
        getRecipeValue(target, "substitutions") ?? getRecipeValue(target, "substitution"),
      )
    : [];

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
            Back to post reports
          </button>
          <h3 className={reportDetailTitleClass}>Post Report Details</h3>
          <p className="text-sm text-slate-500">
            Review the reported post before choosing an admin action.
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
            <PostMobilePreview
              target={target}
              author={report.target_owner}
              title={title}
              isRecipe={isRecipe}
              ingredients={ingredients}
              instructions={instructions}
              chips={previewChips}
            />

            <section className="rounded-lg border border-slate-200 bg-white p-5">
              <div className="mb-5 flex flex-wrap items-center gap-2">
                <h4 className={reportDetailSectionTitleClass}>Post Metadata</h4>
                <span className="rounded-md bg-slate-100 px-2.5 py-1 text-xs font-bold uppercase text-slate-600">
                  {target.post_type || "post"}
                </span>
              </div>
              <div
                className="grid"
                style={{
                  gap: "1rem",
                  gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))",
                }}
              >
                <DetailField label="Title" value={target.title} />
                <DetailField label="Description" value={target.description} />
                <DetailField label="Tags" value={tags.length ? tags.join(", ") : null} />
                <DetailField label="Likes" value={target.likes_count ?? 0} />
                <DetailField label="Comments" value={target.comments_count ?? 0} />
                <DetailField label="Visibility" value={target.visibility} />
                <DetailField label="Edit Attempts" value={target.edit_attempts ?? 0} />
                <DetailField label="Post Status" value={target.status} />
              </div>
            </section>

            {isRecipe && (
              <div className="rounded-lg border border-slate-200 bg-white p-5">
                <h4 className={reportDetailSectionTitleClass}>Recipe Details</h4>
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
                      gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))",
                    }}
                  >
                    <DetailField label="Cuisine" value={getRecipeValue(target, "cuisine")} />
                    <DetailField label="Cooking Time" value={getRecipeValue(target, "cooking_time")} />
                    <DetailField label="Servings" value={getRecipeValue(target, "servings")} />
                    <DetailField label="Source" value={getRecipeValue(target, "source")} />
                  </div>
                  <div
                    className="grid"
                    style={{
                      gap: "1rem",
                      gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
                    }}
                  >
                    <IngredientTable rows={ingredients} />
                    <SubstitutionTable rows={substitutions} />
                  </div>
                  <div
                    className="grid"
                    style={{
                      gap: "1rem",
                      gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
                    }}
                  >
                    <ListSection title="Instructions" items={instructions} />
                    <ListSection title="Allergens" items={allergens} />
                  </div>
                  <div
                    className="grid"
                    style={{
                      gap: "1rem",
                      gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))",
                    }}
                  >
                    <DetailField label="Meal Type" value={mealTypes.join(", ")} />
                    <DetailField label="Course Type" value={courseTypes.join(", ")} />
                    <DetailField label="Food Category" value={foodCategories.join(", ")} />
                    <DetailField label="Dietary Tags" value={dietaryTags.join(", ")} />
                  </div>
                </div>
              </div>
            )}

            <section className="rounded-lg border border-slate-200 bg-white p-5">
              <div>
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <h4 className={reportDetailSectionTitleClass}>Report Details</h4>
                  <ReportBadge style={getReasonStyle(report.reason_category)}>
                    {report.reason_category}
                  </ReportBadge>
                </div>
                <p className="text-sm text-slate-500">
                  Reporter, owner, and timeline for this reported post.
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
                  <UserSummary label="Post Author" user={report.target_owner} />
                  <UserSummary label="Reported By" user={report.reporter} />
                </div>

                <DetailTable
                  rows={[
                    ["Report ID", report.report_id],
                    ["Status", report.status],
                    ["Reason", report.reason_category],
                    ["Reported At", formatDateTime(report.created_at)],
                    ["Post ID", target.id],
                    ["Post Type", target.post_type],
                    ["Post Status", target.status],
                    ["Visibility", target.visibility],
                    ["Likes", target.likes_count ?? 0],
                    ["Comments", target.comments_count ?? 0],
                    ["Edit Attempts", target.edit_attempts ?? 0],
                    ["Post Created", formatDateTime(target.created_at)],
                    ["Last Updated", formatDateTime(target.updated_at)],
                    ["Reviewed At", formatDateTime(target.reviewed_at)],
                    ["Author", getDisplayName(report.target_owner)],
                    ["Author Email", report.target_owner?.email],
                    ["Reporter", getDisplayName(report.reporter)],
                    ["Reporter Email", report.reporter?.email],
                  ]}
                />
              </div>
            </section>
          </div>
        ) : (
          <div className="py-20 text-center text-sm text-slate-500">
            No post details found.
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
              { label: "Warn", onClick: () => onResolve("warning_issued"), variant: "warn" },
              { label: "Remove Content", onClick: () => onResolve("content_removed"), variant: "remove" },
              { label: "Suspend Account", onClick: () => onResolve("temporary_suspend_posting"), variant: "danger" },
              { label: "Ban Account", onClick: () => onResolve("permanent_ban_posting"), variant: "danger" },
              { label: "Dismiss", onClick: () => onResolve("dismissed"), variant: "neutral" },
            ]}
          />
        )}
      </div>
    </section>
  );
};

export default PostReportDetailView;

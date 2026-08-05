import { useState } from "react";
import { type PostType } from "./PostsNavbar";

export type ModerationAction = "approve" | "reject" | "revision";

export interface Post {
  id: string;
  title: string;
  description: string | null;
  image_url: string | null;
  post_type: PostType;
  status: "PENDING" | "APPROVED" | "REJECTED" | "REVISION";
  source: string;
  visibility?: "public" | "private" | "followers" | string | null;
  created_at?: string | null;
  author?: {
    id: string | null;
    displayName: string | null;
    email: string | null;
    profileImageUrl: string | null;
  };
  cooking_time?: string | number | null;
  servings?: string | number | null;
  cuisine?: string | null;
  meal_type?: unknown;
  course_type?: unknown;
  food_category?: unknown;
  allergens?: unknown;
  dietary_tags?: unknown;
  ingredients: unknown;
  instructions: unknown;
  substitutions?: unknown;
}

const parseData = (data: unknown) => {
  if (!data) return null;
  if (typeof data !== "string") return data;

  let parsed: unknown = data.trim();
  if (!parsed) return null;

  for (let attempt = 0; attempt < 3 && typeof parsed === "string"; attempt += 1) {
    const trimmed = parsed.trim();
    if (!trimmed) return null;

    try {
      const next = JSON.parse(trimmed);
      if (next === parsed) return next;
      parsed = next;
    } catch {
      return trimmed;
    }
  }

  return parsed;
};

const parsePostgresArray = (value: string): string[] | null => {
  const trimmed = value.trim();
  if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) return null;

  const content = trimmed.slice(1, -1);
  if (!content) return [];

  return Array.from(content.matchAll(/"((?:[^"\\]|\\.)*)"|([^,]+)/g))
    .map((match) => match[1] ?? match[2] ?? "")
    .map((item) => item.replace(/\\"/g, '"').trim())
    .filter(Boolean);
};

const formatList = (data: unknown): unknown[] => {
  const parsed = parseData(data);
  if (!parsed) return [];

  if (Array.isArray(parsed)) {
    return parsed.flatMap((item) => {
      if (typeof item !== "string") return [item];

      const nested = parseData(item);
      if (nested && nested !== item && (Array.isArray(nested) || typeof nested === "object")) {
        return formatList(nested);
      }

      return [item];
    });
  }

  if (typeof parsed === "object") {
    const record = parsed as Record<string, unknown>;
    if (Array.isArray(record.items)) return record.items;
    return Object.values(record);
  }

  const value = String(parsed).trim();
  const postgresArray = parsePostgresArray(value);
  if (postgresArray) return postgresArray;

  const reparsed = parseData(value.replace(/\\"/g, '"'));
  if (reparsed && reparsed !== value && (Array.isArray(reparsed) || typeof reparsed === "object")) {
    return formatList(reparsed);
  }

  return value
    .split(/\r?\n/)
    .map((item) => item.trim())
    .filter(Boolean);
};

const itemText = (item: unknown) => {
  if (typeof item === "string") {
    const parsed = parseData(item);
    if (parsed && parsed !== item) return itemText(parsed);
    return item;
  }

  if (typeof item === "number") return String(item);
  if (typeof item === "object" && item !== null) {
    const record = item as Record<string, unknown>;
    return String(
      record.name ||
        record.item ||
        record.step ||
        record.instruction ||
        record.text ||
        JSON.stringify(record),
    );
  }
  return String(item);
};

const splitSubstitutionText = (value: string) => {
  const [ingredient, ...substituteParts] = value.split(/\s*(?:->|:|=)\s*/);
  return {
    ingredient: ingredient || "Ingredient",
    substitute: substituteParts.join(" ") || value,
  };
};

const formatSubstitutions = (
  data: unknown,
): { ingredient: string; substitute: string }[] => {
  const parsed = parseData(data);
  if (!parsed) return [];

  if (Array.isArray(parsed)) {
    return parsed
      .map((item) => {
        if (typeof item === "string") {
          const nested = parseData(item);
          if (nested && nested !== item) return formatSubstitutions(nested);

          return splitSubstitutionText(item);
        }

        if (typeof item === "object" && item !== null) {
          const record = item as Record<string, unknown>;
          const substitute =
            record.substitute ||
            record.substitution ||
            record.substitutions ||
            record.replacement ||
            record.swap ||
            record.alternative ||
            record.value ||
            "";

          return {
            ingredient: String(
              record.ingredient ||
                record.original ||
                record.name ||
                "Ingredient",
            ),
            substitute: itemText(substitute),
          };
        }
        return null;
      })
      .flat()
      .filter(
        (item): item is { ingredient: string; substitute: string } =>
          Boolean(item?.ingredient && item?.substitute),
      );
  }

  if (typeof parsed === "object") {
    return Object.entries(parsed as Record<string, unknown>).map(
      ([ingredient, substitute]) => ({
        ingredient,
        substitute: itemText(substitute),
      }),
    );
  }

  return String(parsed)
    .split(/\r?\n|,/)
    .map((item) => item.trim())
    .filter(Boolean)
    .map(splitSubstitutionText);
};

const getAuthorName = (post: Post) =>
  post.author?.displayName || post.author?.email || "Unknown user";

const getInitials = (name: string) =>
  name
    .split(" ")
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();

const getRelativeTime = (value?: string | null) => {
  if (!value) return "Just now";

  const timestamp = new Date(value).getTime();
  if (Number.isNaN(timestamp)) return "Just now";

  const seconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  const units = [
    { label: "y", seconds: 31536000 },
    { label: "mo", seconds: 2592000 },
    { label: "d", seconds: 86400 },
    { label: "h", seconds: 3600 },
    { label: "mins", seconds: 60 },
  ];
  const unit = units.find((entry) => seconds >= entry.seconds);

  if (!unit) return "Just now";
  return `${Math.floor(seconds / unit.seconds)} ${unit.label} ago`;
};

const getVisibility = (visibility?: string | null) => {
  const value = (visibility || "public").toLowerCase();

  if (value === "private") return { label: "Private", icon: "lock" };
  if (value === "followers") return { label: "Followers", icon: "group" };

  return { label: "Public", icon: "public" };
};

const truncateText = (value: string, maxLength: number) =>
  value.length > maxLength ? `${value.slice(0, maxLength).trim()}...` : value;

const PostTypeBadge = ({ type }: { type: PostType }) => {
  const isRecipe = type === "recipe";

  return (
    <span
      className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-bold uppercase ${
        isRecipe
          ? "bg-[#E5F2EC] text-primary"
          : "bg-slate-100 text-slate-600"
      }`}
    >
      {isRecipe ? "Recipe" : "Standard"}
    </span>
  );
};

const ActionButtons = ({
  post,
  onAction,
}: {
  post: Post;
  onAction: (action: ModerationAction, id: string, postType: PostType) => void;
}) => (
  <div className="mt-4 flex flex-wrap justify-end gap-3">
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        onAction("approve", post.id, post.post_type);
      }}
      className="inline-flex h-8 min-w-32 items-center justify-center gap-1.5 rounded-md bg-primary px-5 text-xs font-bold text-white shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#153729]"
    >
      Approve
    </button>
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        onAction("reject", post.id, post.post_type);
      }}
      className="inline-flex h-8 min-w-32 items-center justify-center gap-1.5 rounded-md bg-red-600 px-5 text-xs font-bold text-white shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:opacity-90"
    >
      Reject
    </button>
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        onAction("revision", post.id, post.post_type);
      }}
      className="inline-flex h-8 min-w-40 items-center justify-center gap-1.5 rounded-md bg-[#B7791F] px-5 text-xs font-bold text-white shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:bg-[#975F18]"
    >
      Needs Revision
    </button>
  </div>
);

const RecipeSummary = ({
  post,
  ingredientsCount,
  instructionsCount,
}: {
  post: Post;
  ingredientsCount: number;
  instructionsCount: number;
}) => (
  <div className="mt-4 flex flex-wrap gap-2 text-xs text-slate-600">
    {post.cuisine && (
      <span className="inline-flex items-center gap-1 rounded-full bg-[#F2F6F4] px-2.5 py-1 font-medium">
        <span className="material-icons text-[13px] text-secondary">restaurant_menu</span>
        {post.cuisine}
      </span>
    )}
    {post.cooking_time && (
      <span className="inline-flex items-center gap-1 rounded-full bg-[#F2F6F4] px-2.5 py-1 font-medium">
        <span className="material-icons text-[13px] text-secondary">schedule</span>
        {post.cooking_time} mins
      </span>
    )}
    {post.servings && (
      <span className="inline-flex items-center gap-1 rounded-full bg-[#F2F6F4] px-2.5 py-1 font-medium">
        <span className="material-icons text-[13px] text-secondary">group</span>
        {post.servings} servings
      </span>
    )}
    <span className="inline-flex items-center gap-1 rounded-full bg-[#F2F6F4] px-2.5 py-1 font-medium">
      <span className="material-icons text-[13px] text-secondary">restaurant</span>
      {ingredientsCount} ingredients
    </span>
    <span className="inline-flex items-center gap-1 rounded-full bg-[#F2F6F4] px-2.5 py-1 font-medium">
      <span className="material-icons text-[13px] text-secondary">list_alt</span>
      {instructionsCount} steps
    </span>
  </div>
);

const RecipeDetails = ({
  post,
  ingredients,
  instructions,
  substitutions,
}: {
  post: Post;
  ingredients: unknown[];
  instructions: unknown[];
  substitutions: { ingredient: string; substitute: string }[];
}) => (
  <div className="mt-4 flex flex-col gap-4">
    <div className="grid h-auto gap-5 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
      <section>
        <h4 className="mb-2 flex items-center gap-1.5 text-sm font-bold text-slate-900">
          <span className="material-icons text-[15px] text-secondary">restaurant</span>
          Ingredients
        </h4>
        {ingredients.length > 0 ? (
          <ul className="space-y-1.5 text-sm leading-6 text-slate-600">
            {ingredients.map((ingredient, index) => (
              <li key={`${post.id}-ingredient-${index}`} className="flex gap-2">
                <span className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-secondary"></span>
                <span>{itemText(ingredient)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm leading-6 text-slate-500">No ingredients listed.</p>
        )}

        <div className="mt-5">
          <h4 className="mb-2 flex items-center gap-1.5 text-sm font-bold text-slate-900">
            <span className="material-icons text-[15px] text-secondary">swap_horiz</span>
            Substitutions
          </h4>
          {substitutions.length > 0 ? (
            <div className="overflow-hidden rounded-md border border-slate-200">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs font-bold uppercase text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Ingredient</th>
                    <th className="px-3 py-2">Substitute</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-600">
                  {substitutions.map((substitution, index) => (
                    <tr key={`${post.id}-substitution-${index}`}>
                      <td className="px-3 py-2 font-medium text-slate-700">
                        {substitution.ingredient}
                      </td>
                      <td className="px-3 py-2">{substitution.substitute}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-sm leading-6 text-slate-500">No substitutions listed.</p>
          )}
        </div>
      </section>

      <section>
        <h4 className="mb-2 flex items-center gap-1.5 text-sm font-bold text-slate-900">
          <span className="material-icons text-[15px] text-secondary">list_alt</span>
          Instructions
        </h4>
        {instructions.length > 0 ? (
          <ol className="space-y-2 text-sm leading-6 text-slate-600">
            {instructions.map((instruction, index) => (
              <li
                key={`${post.id}-instruction-${index}`}
                className="flex gap-2"
              >
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#E5F2EC] text-xs font-bold text-primary">
                  {index + 1}
                </span>
                <span>{itemText(instruction)}</span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-sm leading-6 text-slate-500">No instructions listed.</p>
        )}
      </section>
    </div>
  </div>
);

const ModerationCard = ({
  post,
  onAction,
}: {
  post: Post;
  onAction: (action: ModerationAction, id: string, postType: PostType) => void;
}) => {
  const ingredients = formatList(post.ingredients);
  const instructions = formatList(post.instructions);
  const substitutions = formatSubstitutions(post.substitutions);
  const authorName = getAuthorName(post);
  const visibility = getVisibility(post.visibility);
  const initials = getInitials(authorName);
  const isRecipe = post.post_type === "recipe";
  const [isExpanded, setIsExpanded] = useState(false);
  const toggleRecipeDetails = () => {
    if (isRecipe) setIsExpanded((current) => !current);
  };
  const description =
    post.description || "No description provided.";
  const visibleDescription =
    isRecipe && !isExpanded ? truncateText(description, 160) : description;

  return (
    <article
      onClick={toggleRecipeDetails}
      className={`flex w-full flex-row gap-6 rounded-lg border border-slate-200 bg-white p-5 shadow-sm transition-all duration-200 ${
        isRecipe ? "cursor-pointer hover:-translate-y-0.5 hover:border-primary/20 hover:shadow-md" : "hover:shadow-md"
      }`}
    >
      <div className="h-40 w-40 shrink-0 grow-0 basis-40 overflow-hidden rounded-lg bg-slate-100">
        {post.image_url ? (
          <img
            src={post.image_url}
            alt={post.title}
            className="block h-40 w-40 object-cover"
            style={{ animation: "dashboardFadeUp 240ms ease-out both" }}
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-slate-50 to-[#F2F6F4] text-slate-400">
            <span className="material-icons text-3xl text-secondary/55">hide_image</span>
            <span className="text-xs font-bold uppercase text-slate-500">No Photo</span>
          </div>
        )}
      </div>

      <div className="flex min-h-40 min-w-0 flex-1 flex-col">
        <div className="flex items-start justify-between gap-5">
          <div className="flex min-w-0 items-start gap-3">
            {post.author?.profileImageUrl ? (
              <img
                src={post.author.profileImageUrl}
                alt={authorName}
                className="h-12 w-12 shrink-0 rounded-full object-cover"
                style={{ animation: "dashboardFadeUp 220ms ease-out both" }}
              />
            ) : (
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[#E5F2EC] text-sm font-bold text-primary">
                {initials || "U"}
              </div>
            )}

            <div className="flex h-12 min-w-0 flex-col justify-between py-0.5">
              <p className="truncate text-sm font-bold text-slate-950">{authorName}</p>
              <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500">
                <span>{getRelativeTime(post.created_at)}</span>
                <span className="text-slate-300">|</span>
                <span className="inline-flex items-center gap-1">
                  <span className="material-icons text-[13px] leading-none text-secondary">{visibility.icon}</span>
                  {visibility.label}
                </span>
              </div>
            </div>
          </div>

          <PostTypeBadge type={post.post_type} />
        </div>

        <div className="mt-3">
          <h3 className="text-xl font-bold leading-tight text-slate-950">{post.title}</h3>
          <p className="mt-2 max-w-4xl text-sm leading-6 text-slate-600">
            {visibleDescription}
          </p>
        </div>

        {isRecipe && (
          <>
            <div className="flex items-end justify-between gap-4">
              <RecipeSummary
                post={post}
                ingredientsCount={ingredients.length}
                instructionsCount={instructions.length}
              />
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  setIsExpanded((current) => !current);
                }}
                className="mt-4 inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md border border-slate-200 px-3 text-xs font-bold text-primary transition-colors hover:border-primary/25 hover:bg-[#F2F6F4]"
                aria-expanded={isExpanded}
              >
                {isExpanded ? "Show less" : "See more"}
                <span className="material-icons text-[15px] leading-none">
                  {isExpanded ? "expand_less" : "expand_more"}
                </span>
              </button>
            </div>

            <div
              className={`recipe-details-panel ${
                isExpanded ? "is-open" : ""
              }`}
            >
              <div>
                <RecipeDetails
                  post={post}
                  ingredients={ingredients}
                  instructions={instructions}
                  substitutions={substitutions}
                />
              </div>
            </div>
          </>
        )}

        <div className="mt-auto">
          <ActionButtons post={post} onAction={onAction} />
        </div>
      </div>
    </article>
  );
};

export default function PostCard({
  post,
  onAction,
}: {
  post: Post;
  onAction: (action: ModerationAction, id: string, postType: PostType) => void;
}) {
  return <ModerationCard post={post} onAction={onAction} />;
}

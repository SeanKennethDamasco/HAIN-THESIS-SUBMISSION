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
  substitution?: unknown;
}

const parseData = (data: unknown) => {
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

const formatList = (data: unknown): unknown[] => {
  const parsed = parseData(data);
  if (!parsed) return [];

  if (Array.isArray(parsed)) return parsed;
  if (typeof parsed === "object") {
    const record = parsed as Record<string, unknown>;
    if (Array.isArray(record.items)) return record.items;
    return Object.values(record);
  }

  return String(parsed)
    .split(/\r?\n/)
    .map((item) => item.trim())
    .filter(Boolean);
};

const itemText = (item: unknown) => {
  if (typeof item === "string" || typeof item === "number") return String(item);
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
        if (typeof item === "string") return splitSubstitutionText(item);
        if (typeof item === "object" && item !== null) {
          const record = item as Record<string, unknown>;
          return {
            ingredient: String(
              record.ingredient ||
                record.original ||
                record.name ||
                "Ingredient",
            ),
            substitute: String(
              record.substitute || record.replacement || record.swap || "",
            ),
          };
        }
        return null;
      })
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
        isRecipe ? "bg-green-100 text-green-700" : "bg-sky-100 text-sky-700"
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
      className="inline-flex h-8 min-w-32 items-center justify-center gap-1.5 rounded-md bg-green-600 px-5 text-xs font-bold text-white shadow-sm transition-opacity hover:opacity-90"
    >
      <span className="material-icons text-base leading-none">check_circle</span>
      Approve
    </button>
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        onAction("reject", post.id, post.post_type);
      }}
      className="inline-flex h-8 min-w-32 items-center justify-center gap-1.5 rounded-md bg-red-600 px-5 text-xs font-bold text-white shadow-sm transition-opacity hover:opacity-90"
    >
      <span className="material-icons text-base leading-none">cancel</span>
      Reject
    </button>
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        onAction("revision", post.id, post.post_type);
      }}
      className="inline-flex h-8 min-w-40 items-center justify-center gap-1.5 rounded-md bg-amber-500 px-5 text-xs font-bold text-white shadow-sm transition-opacity hover:opacity-90"
    >
      <span className="material-icons text-base leading-none">edit_note</span>
      Needs Revision
    </button>
  </div>
);

const TagChips = ({ label, items }: { label: string; items: unknown[] }) => {
  if (items.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="text-xs font-semibold text-slate-500 shrink-0">{label}:</span>
      {items.map((item, index) => (
        <span
          key={index}
          className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700"
        >
          {itemText(item)}
        </span>
      ))}
    </div>
  );
};

const RecipeMetadata = ({ post }: { post: Post }) => {
  const mealTypes = formatList(post.meal_type);
  const courseTypes = formatList(post.course_type);
  const foodCategories = formatList(post.food_category);
  const allergens = formatList(post.allergens);
  const dietaryTags = formatList(post.dietary_tags);

  const hasMetaInfo =
    post.cuisine || post.cooking_time || post.servings ||
    mealTypes.length > 0 || courseTypes.length > 0 || foodCategories.length > 0 ||
    allergens.length > 0 || dietaryTags.length > 0;

  if (!hasMetaInfo) return null;

  return (
    <div className="mt-4 rounded-md border border-slate-100 bg-slate-50 px-4 py-3 flex flex-col gap-2">
      {(post.cuisine || post.cooking_time || post.servings) && (
        <div className="flex flex-wrap gap-4 text-xs text-slate-600">
          {post.cuisine && (
            <span className="flex items-center gap-1">
              <span className="material-icons text-sm text-green-600">restaurant_menu</span>
              {post.cuisine}
            </span>
          )}
          {post.cooking_time && (
            <span className="flex items-center gap-1">
              <span className="material-icons text-sm text-green-600">schedule</span>
              {post.cooking_time} mins
            </span>
          )}
          {post.servings && (
            <span className="flex items-center gap-1">
              <span className="material-icons text-sm text-green-600">group</span>
              {post.servings} servings
            </span>
          )}
        </div>
      )}
      <TagChips label="Meal" items={mealTypes} />
      <TagChips label="Course" items={courseTypes} />
      <TagChips label="Category" items={foodCategories} />
      <TagChips label="Allergens" items={allergens} />
      <TagChips label="Dietary" items={dietaryTags} />
    </div>
  );
};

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
      <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 font-medium">
        <span className="material-icons text-sm text-green-700">restaurant_menu</span>
        {post.cuisine}
      </span>
    )}
    {post.cooking_time && (
      <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 font-medium">
        <span className="material-icons text-sm text-green-700">schedule</span>
        {post.cooking_time} mins
      </span>
    )}
    {post.servings && (
      <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 font-medium">
        <span className="material-icons text-sm text-green-700">group</span>
        {post.servings} servings
      </span>
    )}
    <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 font-medium">
      <span className="material-icons text-sm text-green-700">restaurant</span>
      {ingredientsCount} ingredients
    </span>
    <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 font-medium">
      <span className="material-icons text-sm text-green-700">list_alt</span>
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
    <RecipeMetadata post={post} />

    <div className="grid h-auto gap-5 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
      <section>
        <h4 className="mb-2 flex items-center gap-1.5 text-sm font-bold text-slate-900">
          <span className="material-icons text-base text-green-700">restaurant</span>
          Ingredients
        </h4>
        {ingredients.length > 0 ? (
          <ul className="space-y-1.5 text-sm leading-6 text-slate-600">
            {ingredients.map((ingredient, index) => (
              <li key={`${post.id}-ingredient-${index}`} className="flex gap-2">
                <span className="mt-2.5 h-1.5 w-1.5 shrink-0 rounded-full bg-green-500"></span>
                <span>{itemText(ingredient)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm leading-6 text-slate-500">No ingredients listed.</p>
        )}

        {substitutions.length > 0 && (
          <div className="mt-4 overflow-hidden rounded-md border border-slate-200">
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
        )}
      </section>

      <section>
        <h4 className="mb-2 flex items-center gap-1.5 text-sm font-bold text-slate-900">
          <span className="material-icons text-base text-green-700">list_alt</span>
          Instructions
        </h4>
        {instructions.length > 0 ? (
          <ol className="list-decimal list-outside ml-4 space-y-2 text-sm leading-6 text-slate-600">
            {instructions.map((instruction, index) => (
              <li key={`${post.id}-instruction-${index}`}>
                {itemText(instruction)}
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
  const substitutions = formatSubstitutions(post.substitution);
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
      className={`flex w-full flex-row gap-6 rounded-lg border border-slate-200 bg-white p-5 shadow-sm transition-all ${
        isRecipe ? "cursor-pointer hover:border-green-200 hover:shadow-md" : ""
      }`}
    >
      <div className="h-40 w-40 shrink-0 grow-0 basis-40 overflow-hidden rounded-lg bg-slate-100">
        {post.image_url ? (
          <img
            src={post.image_url}
            alt={post.title}
            className="block h-40 w-40 object-cover"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-slate-50 to-green-50 text-slate-400">
            <span className="material-icons text-4xl text-green-700/50">hide_image</span>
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
              />
            ) : (
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-green-100 text-sm font-bold text-green-800">
                {initials || "U"}
              </div>
            )}

            <div className="flex h-12 min-w-0 flex-col justify-between py-0.5">
              <p className="truncate text-sm font-bold text-slate-950">{authorName}</p>
              <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500">
                <span>{getRelativeTime(post.created_at)}</span>
                <span className="text-slate-300">|</span>
                <span className="inline-flex items-center gap-1">
                  <span className="material-icons text-sm leading-none">{visibility.icon}</span>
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
                className="mt-4 inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md border border-slate-200 px-3 text-xs font-bold text-green-700 transition-colors hover:bg-green-50"
                aria-expanded={isExpanded}
              >
                {isExpanded ? "Show less" : "See more"}
                <span className="material-icons text-base leading-none">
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

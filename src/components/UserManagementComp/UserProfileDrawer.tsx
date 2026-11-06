import { useCallback, useEffect, useState } from "react";
import ReactDOM from "react-dom";
import axios from "axios";
import { useAuth } from "../../context/AuthContext";
import { formatSubscriptionTier, normalizeSubscriptionTier, type SubscriptionTier } from "./userListData";
import { formatUserJoinedAt } from "./userListData";

interface UserProfile {
  user_id: string;
  display_name: string;
  email: string;
  profile_image_url: string | null;
  status: string;
  subscription_tier: SubscriptionTier;
  first_name: string;
  last_name: string | null;
  created_at: string | null;
  last_login_at: string | null;
}

interface UserPost {
  id: string;
  title: unknown;
  description: unknown;
  image_url: string | null;
  post_type: unknown;
  status: unknown;
  likes_count: number;
  comments_count: number;
  visibility: unknown;
  ingredients: unknown;
  instructions: unknown;
  substitutions: unknown;
  created_at: string;
}

interface UserProfileDrawerProps {
  userId: string | null;
  onClose: () => void;
}

const STATUS_STYLES: Record<string, string> = {
  active: "text-[#1FA76A] font-bold",
  suspended: "text-slate-800 font-bold",
  banned: "text-red-600",
  inactive: "text-slate-400",
  pending_deletion: "text-slate-800 font-bold",
  archived: "text-slate-500",
};

function tierBadgeClass(tier: string) {
  const normalizedTier = tier?.toLowerCase();

  if (normalizedTier === "pro") {
    return "border-green-300 bg-green-50 text-green-800";
  }

  if (normalizedTier === "basic") {
    return "border-emerald-300 bg-emerald-50 text-emerald-800";
  }

  if (normalizedTier === "free") {
    return "border-slate-300 bg-slate-50 text-slate-600";
  }

  return "border-slate-300 bg-white text-slate-500";
}

const POST_STATUS_STYLES: Record<string, string> = {
  APPROVED: "bg-green-50 text-green-700 border border-green-200",
  PENDING: "bg-amber-50 text-amber-700 border border-amber-200",
  REJECTED: "bg-red-50 text-red-700 border border-red-200",
  REVISION: "bg-purple-50 text-purple-700 border border-purple-200",
};

function renderTextValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return "";

    try {
      return renderTextValue(JSON.parse(trimmed));
    } catch {
      return trimmed;
    }
  }
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) {
    return value.map(renderTextValue).filter(Boolean).join("\n");
  }
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    const name = renderTextValue(record.name);
    const amount = renderTextValue(record.amount);
    const unit = renderTextValue(record.unit);

    if (name || amount || unit) {
      return [amount, unit, name].filter(Boolean).join(" ");
    }

    return Object.values(record).map(renderTextValue).filter(Boolean).join("\n");
  }
  return "";
}

export default function UserProfileDrawer({ userId, onClose }: UserProfileDrawerProps) {
  const { token } = useAuth();
  const [isVisible, setIsVisible] = useState(false);
  const [animatingOut, setAnimatingOut] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [posts, setPosts] = useState<UserPost[]>([]);
  const [selectedPost, setSelectedPost] = useState<UserPost | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);

  const fetchProfile = useCallback(async (id: string) => {
    setLoading(true);
    try {
      const res = await axios.get(
        `${import.meta.env.VITE_API_URL}/api/users/${id}/profile`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      const payload = res.data;
      if (!payload || typeof payload !== "object" || !payload.user || typeof payload.user !== "object" || !Array.isArray(payload.posts)) {
        throw new Error("The server returned an invalid user profile.");
      }
      const user = payload.user as Record<string, unknown>;
      if (typeof user.user_id !== "string" || !user.user_id) {
        throw new Error("The server returned incomplete user profile data.");
      }
      setProfile({
        user_id: user.user_id,
        display_name: typeof user.display_name === "string" && user.display_name.trim() ? user.display_name : "Unknown user",
        email: typeof user.email === "string" ? user.email : "—",
        profile_image_url: typeof user.profile_image_url === "string" ? user.profile_image_url : null,
        status: typeof user.status === "string" && user.status.trim() ? user.status.toLowerCase() : "unknown",
        subscription_tier: normalizeSubscriptionTier(user.subscription_tier),
        first_name: typeof user.first_name === "string" ? user.first_name : "",
        last_name: typeof user.last_name === "string" ? user.last_name : null,
        created_at: typeof user.created_at === "string" ? user.created_at : null,
        last_login_at: typeof user.last_login_at === "string" ? user.last_login_at : null,
      });
      setPosts(payload.posts);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (userId) {
      setIsVisible(true);
      setAnimatingOut(false);
      setProfile(null);
      setPosts([]);
      setSelectedPost(null);
      setError(false);
      void fetchProfile(userId);
    }
  }, [userId, fetchProfile]);

  const handleClose = () => {
    setAnimatingOut(true);
    setTimeout(() => {
      setIsVisible(false);
      setAnimatingOut(false);
      onClose();
    }, 300);
  };

  if (!isVisible) return null;

  return ReactDOM.createPortal(
    <div className="fixed inset-0 z-50 flex justify-end">
      <style>{`
        @keyframes drawerBackdropIn {
          from { opacity: 0; }
          to   { opacity: 1; }
        }
        @keyframes drawerBackdropOut {
          from { opacity: 1; }
          to   { opacity: 0; }
        }
        @keyframes drawerSlideIn {
          from { transform: translateX(100%); }
          to   { transform: translateX(0); }
        }
        @keyframes drawerSlideOut {
          from { transform: translateX(0); }
          to   { transform: translateX(100%); }
        }
      `}</style>

      <div
        className="absolute inset-0 bg-black/40 backdrop-blur-sm"
        onClick={handleClose}
        style={{
          animation: animatingOut
            ? "drawerBackdropOut 300ms ease-in both"
            : "drawerBackdropIn 200ms ease-out both",
        }}
      />

      <div
        className="relative flex h-full w-full max-w-[560px] flex-col overflow-hidden bg-white shadow-2xl sm:w-[82vw] lg:w-[44vw]"
        style={{
          animation: animatingOut
            ? "drawerSlideOut 300ms cubic-bezier(0.4, 0, 1, 1) both"
            : "drawerSlideIn 340ms cubic-bezier(0.16, 1, 0.3, 1) both",
        }}
      >
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-slate-100 px-6 py-4">
          <h2 className="text-sm font-bold text-slate-800">User Profile</h2>
          <button
            onClick={handleClose}
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
          >
            <span className="material-icons text-xl">close</span>
          </button>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto hide-scrollbar">
          {loading ? (
            <DrawerSkeleton />
          ) : error ? (
            <div className="flex flex-col items-center justify-center py-24 text-center">
              <span className="material-icons text-3xl text-slate-300">error_outline</span>
              <p className="mt-3 text-sm text-slate-400">Could not load profile.</p>
            </div>
          ) : profile ? (
            <>
              {/* Profile section */}
              <div className="border-b border-slate-100 px-6 py-6">
                <div className="flex items-center gap-4">
                  {profile.profile_image_url ? (
                    <img
                      src={profile.profile_image_url}
                      alt=""
                      className="h-16 w-16 shrink-0 rounded-full object-cover"
                    />
                  ) : (
                    <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-primary/10 text-2xl font-bold text-primary">
                      {profile.display_name[0]?.toUpperCase() ?? "?"}
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="truncate text-base font-bold text-slate-900">
                      @{profile.display_name}
                    </p>
                    <p className="mt-0.5 truncate text-sm text-slate-500">{profile.email}</p>
                    <div className="mt-2.5 flex items-center gap-2">
                      <span
                        className={`text-xs uppercase tracking-tight ${STATUS_STYLES[profile.status] ?? "text-slate-500"}`}
                      >
                        {profile.status.replace(/_/g, " ")}
                      </span>
                      <span className="text-slate-200">·</span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-black uppercase tracking-widest ${tierBadgeClass(profile.subscription_tier)}`}
                      >
                        {formatSubscriptionTier(profile.subscription_tier)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="mt-4 flex items-center gap-1.5 text-xs text-slate-400">
                  <span className="material-icons text-sm">calendar_today</span>
                  Joined{" "}
                  {formatUserJoinedAt(profile.created_at)}
                </div>
                <div className="mt-2 text-sm text-slate-600">
                  <span className="font-semibold text-slate-800">Last login: </span>
                  {profile.last_login_at && !Number.isNaN(new Date(profile.last_login_at).getTime())
                    ? new Date(profile.last_login_at).toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Manila" })
                    : "No login recorded"}
                </div>
              </div>

              {/* Posts section */}
              <div className="px-6 py-5">
                <p className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-500">
                  Posts{" "}
                  <span className="font-medium normal-case text-slate-400">
                    ({posts.length})
                  </span>
                </p>

                {posts.length === 0 ? (
                  <div className="flex flex-col items-center py-12 text-center">
                    <span className="material-icons text-3xl text-slate-200">article</span>
                    <p className="mt-2 text-sm text-slate-400">No posts yet.</p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {posts.map((post) => {
                      const title = renderTextValue(post.title) || "Untitled";
                      const description = renderTextValue(post.description);
                      const status = renderTextValue(post.status).toUpperCase();
                      const postType = renderTextValue(post.post_type) || "post";

                      return (
                      <button
                        type="button"
                        key={post.id}
                        onClick={() => setSelectedPost(post)}
                        className="flex w-full items-center gap-3 rounded-xl border border-slate-100 p-3 text-left transition-colors hover:border-primary/30 hover:bg-[#EEF8F5]"
                      >
                        {post.image_url ? (
                          <img
                            src={post.image_url}
                            alt=""
                            className="h-12 w-12 shrink-0 rounded-lg object-cover"
                          />
                        ) : (
                          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-slate-100">
                            <span className="material-icons text-lg text-slate-300">image</span>
                          </div>
                        )}

                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-slate-800">
                            {title}
                          </p>
                          {description ? (
                            <p className="mt-0.5 line-clamp-1 text-xs text-slate-500">
                              {description}
                            </p>
                          ) : null}
                          <div className="mt-1 flex items-center gap-2 text-xs text-slate-400">
                            <span>
                              {new Date(post.created_at).toLocaleDateString("en-US", {
                                month: "short",
                                day: "numeric",
                                year: "numeric",
                              })}
                            </span>
                            <span className="text-slate-200">·</span>
                            <span className="flex items-center gap-0.5">
                              <span className="material-icons" style={{ fontSize: '10px' }}>favorite</span>
                              {post.likes_count}
                            </span>
                            <span className="text-slate-200">·</span>
                            <span className="flex items-center gap-0.5">
                              <span className="material-icons" style={{ fontSize: '10px' }}>chat_bubble</span>
                              {post.comments_count}
                            </span>
                          </div>
                        </div>

                        <div className="flex shrink-0 flex-col items-end gap-1.5">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${POST_STATUS_STYLES[status] ?? "bg-slate-100 text-slate-500"}`}
                          >
                            {status || "UNKNOWN"}
                          </span>
                          <span className="text-[10px] capitalize text-slate-400">
                            {postType}
                          </span>
                        </div>
                      </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          ) : null}
        </div>
      </div>
      {selectedPost ? (
        <PostDetailModal
          post={selectedPost}
          onClose={() => setSelectedPost(null)}
        />
      ) : null}
    </div>,
    document.body,
  );
}

function PostDetailModal({
  post,
  onClose,
}: {
  post: UserPost;
  onClose: () => void;
}) {
  const title = renderTextValue(post.title) || "Untitled post";
  const postType = renderTextValue(post.post_type) || "post";
  const status = renderTextValue(post.status).toUpperCase();
  const visibility = renderTextValue(post.visibility);
  const description = renderTextValue(post.description);
  const ingredients = renderTextValue(post.ingredients);
  const instructions = renderTextValue(post.instructions);
  const substitutions = renderTextValue(post.substitutions);

  return (
    <div className="absolute inset-0 z-10 flex items-center justify-center bg-slate-950/35 px-4">
      <div className="flex max-h-[86vh] w-full max-w-lg flex-col overflow-hidden rounded-xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div className="min-w-0">
            <p className="truncate text-sm font-bold text-slate-900">
              {title}
            </p>
            <p className="mt-0.5 text-xs capitalize text-slate-400">
              {postType} post
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close post detail"
          >
            <span className="material-icons text-xl">close</span>
          </button>
        </div>

        <div className="hide-scrollbar overflow-y-auto px-5 py-5">
          {post.image_url ? (
            <img
              src={post.image_url}
              alt=""
              className="mb-4 h-56 w-full rounded-lg object-cover"
            />
          ) : null}

          <div className="mb-4 flex flex-wrap gap-2">
            <span
              className={`rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide ${POST_STATUS_STYLES[status] ?? "bg-slate-100 text-slate-500"}`}
            >
              {status || "UNKNOWN"}
            </span>
            {visibility ? (
              <span className="rounded-full border border-slate-200 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-slate-500">
                {visibility}
              </span>
            ) : null}
          </div>

          {description ? (
            <section className="mb-4">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Description
              </h3>
              <p className="mt-2 whitespace-pre-line text-sm leading-6 text-slate-700">
                {description}
              </p>
            </section>
          ) : null}

          {ingredients ? (
            <section className="mb-4">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Ingredients
              </h3>
              <p className="mt-2 whitespace-pre-line text-sm leading-6 text-slate-700">
                {ingredients}
              </p>
            </section>
          ) : null}

          {instructions ? (
            <section className="mb-4">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Instructions
              </h3>
              <p className="mt-2 whitespace-pre-line text-sm leading-6 text-slate-700">
                {instructions}
              </p>
            </section>
          ) : null}

          {substitutions ? (
            <section>
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Substitutions
              </h3>
              <p className="mt-2 whitespace-pre-line text-sm leading-6 text-slate-700">
                {substitutions}
              </p>
            </section>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function DrawerSkeleton() {
  return (
    <div className="animate-pulse px-6 py-6">
      <div className="flex items-center gap-4">
        <div className="h-16 w-16 shrink-0 rounded-full bg-slate-100" />
        <div className="flex-1 space-y-2.5">
          <div className="h-4 w-36 rounded bg-slate-100" />
          <div className="h-3 w-48 rounded bg-slate-100" />
          <div className="h-3 w-24 rounded bg-slate-100" />
        </div>
      </div>
      <div className="mt-4 h-3 w-40 rounded bg-slate-100" />
      <div className="mt-6 space-y-2.5">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="flex gap-3 rounded-xl border border-slate-100 p-3">
            <div className="h-12 w-12 shrink-0 rounded-lg bg-slate-100" />
            <div className="flex-1 space-y-2 py-1">
              <div className="h-3.5 w-3/4 rounded bg-slate-100" />
              <div className="h-3 w-1/2 rounded bg-slate-100" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

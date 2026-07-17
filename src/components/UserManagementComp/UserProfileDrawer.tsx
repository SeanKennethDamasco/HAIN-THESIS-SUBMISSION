import { useEffect, useState } from "react";
import ReactDOM from "react-dom";
import axios from "axios";
import { useAuth } from "../../context/AuthContext";

interface UserProfile {
  user_id: string;
  display_name: string;
  email: string;
  profile_image_url: string | null;
  status: string;
  subscription_tier: string;
  first_name: string;
  last_name: string | null;
  created_at: string;
}

interface UserPost {
  id: string;
  title: string;
  image_url: string | null;
  post_type: string;
  status: string;
  likes_count: number;
  comments_count: number;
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

  if (normalizedTier === "premium") {
    return "border-[#D97706] bg-white text-[#B45309]";
  }

  if (normalizedTier === "basic") {
    return "border-[#2F9E7E] bg-white text-[#19735B]";
  }

  if (normalizedTier === "free") {
    return "border-[#94A3B8] bg-white text-[#475569]";
  }

  return "border-slate-300 bg-white text-slate-500";
}

const POST_STATUS_STYLES: Record<string, string> = {
  APPROVED: "bg-green-50 text-green-700 border border-green-200",
  PENDING: "bg-amber-50 text-amber-700 border border-amber-200",
  REJECTED: "bg-red-50 text-red-700 border border-red-200",
  REVISION: "bg-purple-50 text-purple-700 border border-purple-200",
};

export default function UserProfileDrawer({ userId, onClose }: UserProfileDrawerProps) {
  const { token } = useAuth();
  const [isVisible, setIsVisible] = useState(false);
  const [animatingOut, setAnimatingOut] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [posts, setPosts] = useState<UserPost[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (userId) {
      setIsVisible(true);
      setAnimatingOut(false);
      setProfile(null);
      setPosts([]);
      setError(false);
      fetchProfile(userId);
    }
  }, [userId]);

  const fetchProfile = async (id: string) => {
    setLoading(true);
    try {
      const res = await axios.get(
        `${import.meta.env.VITE_API_URL}/api/users/${id}/profile`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      setProfile(res.data.user);
      setPosts(res.data.posts);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  };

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
                      {profile.display_name?.[0]?.toUpperCase()}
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
                        {profile.subscription_tier}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="mt-4 flex items-center gap-1.5 text-xs text-slate-400">
                  <span className="material-icons text-sm">calendar_today</span>
                  Joined{" "}
                  {new Date(profile.created_at).toLocaleDateString("en-US", {
                    month: "long",
                    day: "numeric",
                    year: "numeric",
                  })}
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
                    {posts.map((post) => (
                      <div
                        key={post.id}
                        className="flex items-center gap-3 rounded-xl border border-slate-100 p-3 transition-colors hover:border-slate-200 hover:bg-slate-50/50"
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
                            {post.title || "Untitled"}
                          </p>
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
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${POST_STATUS_STYLES[post.status] ?? "bg-slate-100 text-slate-500"}`}
                          >
                            {post.status}
                          </span>
                          <span className="text-[10px] capitalize text-slate-400">
                            {post.post_type}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>,
    document.body,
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

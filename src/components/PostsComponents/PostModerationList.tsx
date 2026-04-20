import React, { useCallback, useEffect, useRef, useState } from "react";
import { Check, ChevronLeft, ChevronRight } from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import ContentModerationActionModal from "./ContentModerationActionModal";
import PostCard, { type ModerationAction, type Post } from "./PostCards";
import { type PostType } from "./PostsNavbar";

interface PostModerationListProps {
  activeType: PostType;
  search: string;
  onCountsChange: React.Dispatch<React.SetStateAction<Record<PostType, number>>>;
}

const ITEMS_PER_PAGE = 10;
const MODERATION_REFRESH_INTERVAL_MS = 5000;

interface PendingPostsResponse {
  posts?: Post[];
  counts?: Partial<Record<PostType, number>>;
}

interface PendingPostsVersionResponse {
  signature: string;
  standard?: number;
  recipe?: number;
}

export default function PostModerationList({
  activeType,
  search,
  onCountsChange,
}: PostModerationListProps) {
  const { token } = useAuth();
  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const [actionError, setActionError] = useState("");
  const [isSubmittingAction, setIsSubmittingAction] = useState(false);
  const [actionModal, setActionModal] = useState<{
    isOpen: boolean;
    action: ModerationAction;
    post: Post | null;
  }>({
    isOpen: false,
    action: "approve",
    post: null,
  });
  const queueSignatureRef = useRef<string | null>(null);

  const fetchPosts = useCallback(
    async (options: { silent?: boolean } = {}) => {
      if (!token) return;

      try {
        if (!options.silent) {
          setLoading(true);
        }
        setError("");
        const params = new URLSearchParams({
          type: activeType,
          ...(search.trim() && { search: search.trim() }),
        });
        const response = await fetch(
          `${import.meta.env.VITE_API_URL}/api/posts/pending?${params}`,
          {
            headers: { Authorization: `Bearer ${token}` },
          },
        );

        if (!response.ok) throw new Error("Failed to fetch");

        const data: PendingPostsResponse | Post[] = await response.json();
        const fetchedPosts = Array.isArray(data) ? data : data.posts || [];
        setPosts(fetchedPosts);
        if (!Array.isArray(data)) {
          onCountsChange({
            standard: data.counts?.standard || 0,
            recipe: data.counts?.recipe || 0,
          });
        }
      } catch (error) {
        console.error("Fetch error:", error);
        if (!options.silent) {
          setError("Unable to load moderation queue.");
        }
      } finally {
        if (!options.silent) {
          setLoading(false);
        }
      }
    },
    [activeType, search, token, onCountsChange],
  );

  useEffect(() => {
    if (!token) {
      setLoading(false);
      return;
    }

    queueSignatureRef.current = null;
    fetchPosts();
  }, [fetchPosts, token]);

  useEffect(() => {
    if (!token) return;

    let isMounted = true;

    const checkPendingQueueVersion = async () => {
      try {
        const response = await fetch(
          `${import.meta.env.VITE_API_URL}/api/posts/pending/version`,
          {
            headers: { Authorization: `Bearer ${token}` },
          },
        );

        if (!response.ok) throw new Error("Failed to check queue version");

        const data: PendingPostsVersionResponse = await response.json();
        if (!isMounted) return;

        onCountsChange((prev) => ({
          standard: data.standard ?? prev.standard,
          recipe: data.recipe ?? prev.recipe,
        }));

        if (queueSignatureRef.current === null) {
          queueSignatureRef.current = data.signature;
          return;
        }

        if (data.signature !== queueSignatureRef.current) {
          queueSignatureRef.current = data.signature;
          await fetchPosts({ silent: true });
        }
      } catch (error) {
        console.error("Queue version check failed:", error);
      }
    };

    checkPendingQueueVersion();
    const intervalId = window.setInterval(
      checkPendingQueueVersion,
      MODERATION_REFRESH_INTERVAL_MS,
    );

    return () => {
      isMounted = false;
      window.clearInterval(intervalId);
    };
  }, [fetchPosts, token, onCountsChange]);

  useEffect(() => {
    setCurrentPage(1);
  }, [activeType, search]);

  const openActionModal = (
    action: ModerationAction,
    id: string,
    postType: PostType,
  ) => {
    const selectedPost = posts.find(
      (post) => post.id === id && post.post_type === postType,
    );

    if (!selectedPost) return;

    setActionError("");
    setActionModal({
      isOpen: true,
      action,
      post: selectedPost,
    });
  };

  const closeActionModal = () => {
    if (isSubmittingAction) return;

    setActionError("");
    setActionModal((prev) => ({ ...prev, isOpen: false }));
  };

  const handleActionConfirm = async (notes: string) => {
    if (!actionModal.post) return;

    const { action, post } = actionModal;
    let body: Record<string, string> = { type: post.post_type };

    if (action === "approve") {
      body.status = "APPROVED";
    } else if (action === "reject") {
      body.status = "REJECTED";
      if (notes) body.rejection_reason = notes;
    } else if (action === "revision") {
      body.status = "REVISION";
      if (notes) body.revision_notes = notes;
    }

    try {
      setIsSubmittingAction(true);
      setActionError("");
      const response = await fetch(
        `${import.meta.env.VITE_API_URL}/api/posts/${post.id}/status`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(body),
        },
      );

      if (!response.ok) throw new Error("Failed to update post");

      setPosts((prev) => prev.filter((item) => item.id !== post.id));
      onCountsChange((prev) => ({
        ...prev,
        [post.post_type]: Math.max(0, prev[post.post_type] - 1),
      }));
      setActionModal((prev) => ({ ...prev, isOpen: false, post: null }));
    } catch (err) {
      console.error("Action failed:", err);
      setActionError("Unable to update this post. Please try again.");
    } finally {
      setIsSubmittingAction(false);
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-20">
        <div className="w-10 h-10 border-4 border-[#1a3a32] border-t-transparent rounded-full animate-spin mb-4"></div>
        <p className="text-sm text-gray-500 font-medium tracking-tight">
          Scanning moderation queue...
        </p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center py-32 opacity-70">
        <h3 className="text-base font-bold text-gray-800">{error}</h3>
        <p className="text-xs text-gray-500 mt-1">
          Please check the API connection and try again.
        </p>
      </div>
    );
  }

  const filtered = posts.filter((post) => post.post_type === activeType);
  const totalPages = Math.max(1, Math.ceil(filtered.length / ITEMS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const startIndex = (safePage - 1) * ITEMS_PER_PAGE;
  const paginatedPosts = filtered.slice(startIndex, startIndex + ITEMS_PER_PAGE);

  return (
    <section className="mt-4 flex h-[750px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="hide-scrollbar flex-1 overflow-y-auto bg-slate-50/60 p-6">
        {filtered.length > 0 ? (
          <div className="flex flex-col gap-6">
            {paginatedPosts.map((post) => (
              <PostCard key={post.id} post={post} onAction={openActionModal} />
            ))}
          </div>
        ) : (
          <div className="flex h-full flex-col items-center justify-center px-6 py-32 text-center">
            <div className="w-12 h-12 bg-slate-100 rounded-full flex items-center justify-center mb-4 text-primary">
              <Check size={24} />
            </div>
            <h3 className="text-base font-bold text-slate-800">
              Queue Cleared
            </h3>
            <p className="text-xs text-slate-500 mt-1">
              There are no pending items to review at the moment.
            </p>
          </div>
        )}
      </div>

      <div className="mt-auto flex shrink-0 items-center justify-between border-t border-slate-200 bg-white px-6 py-4">
        <p className="text-sm text-slate-500 font-medium">
          Showing {filtered.length > 0 ? startIndex + 1 : 0}-
          {Math.min(startIndex + ITEMS_PER_PAGE, filtered.length)} of{" "}
          {filtered.length} submissions
        </p>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setCurrentPage((page) => Math.max(1, page - 1))}
            disabled={safePage === 1}
            className="p-2 border border-slate-200 rounded-lg text-slate-400 hover:bg-slate-50 disabled:opacity-50 transition-colors"
            aria-label="Previous page"
          >
            <ChevronLeft size={16} />
          </button>

          {Array.from({ length: totalPages }, (_, index) => index + 1).map(
            (page) => (
              <button
                key={page}
                onClick={() => setCurrentPage(page)}
                className={`w-8 h-8 rounded-lg text-sm font-medium transition-all ${
                  safePage === page
                    ? "bg-primary text-white"
                    : "text-slate-600 hover:bg-slate-50 border border-transparent hover:border-slate-200"
                }`}
              >
                {page}
              </button>
            ),
          )}

          <button
            onClick={() =>
              setCurrentPage((page) => Math.min(totalPages, page + 1))
            }
            disabled={safePage === totalPages || totalPages === 0}
            className="p-2 border border-slate-200 rounded-lg text-slate-400 hover:bg-slate-50 disabled:opacity-50 transition-colors"
            aria-label="Next page"
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </div>

      <ContentModerationActionModal
        isOpen={actionModal.isOpen}
        action={actionModal.action}
        post={actionModal.post}
        isSubmitting={isSubmittingAction}
        error={actionError}
        onClose={closeActionModal}
        onConfirm={handleActionConfirm}
      />
    </section>
  );
}

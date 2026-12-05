import React, { useCallback, useEffect, useRef, useState } from "react";
import { Check, ShieldX, WandSparkles } from "lucide-react";
import {
  fadeUpStyle,
  MotionPanel,
  SkeletonBlock,
} from "../DashboardOverview/DashboardMotion";
import { useAuth } from "../../context/AuthContext";
import ContentModerationActionModal from "./ContentModerationActionModal";
import PostCard, { type ModerationAction, type Post } from "./PostCards";
import { type PostType } from "./PostsNavbar";
import Pagination from "../Pagination";
import {
  AUTO_APPROVE_CLEAN_POSTS_KEY,
  AUTO_REJECT_VIOLATION_POSTS_KEY,
  readModerationAutomationSetting,
} from "../ContentModerationComp/moderationAutomationSettings";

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

const ModerationQueueSkeleton = () => (
  <section
    className="mt-4 flex h-[750px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
    style={fadeUpStyle(120)}
  >
    <div className="hide-scrollbar flex-1 overflow-y-auto bg-slate-50/60 p-6">
      <div className="flex flex-col gap-6">
        {Array.from({ length: 4 }, (_, index) => (
          <div
            key={`moderation-skeleton-${index}`}
            className="flex w-full gap-6 rounded-lg border border-slate-100 bg-white p-5 shadow-sm"
            style={fadeUpStyle(120 + index * 45)}
          >
            <SkeletonBlock className="h-40 w-40 shrink-0" />
            <div className="flex min-h-40 flex-1 flex-col">
              <div className="flex items-start justify-between gap-5">
                <div className="flex flex-1 items-start gap-3">
                  <SkeletonBlock className="h-12 w-12 shrink-0 rounded-full" />
                  <div className="w-full max-w-md space-y-2 pt-1">
                    <SkeletonBlock className="h-4 w-40" />
                    <SkeletonBlock className="h-3 w-56" />
                  </div>
                </div>
                <SkeletonBlock className="h-7 w-24 rounded-full" />
              </div>

              <div className="mt-5 space-y-3">
                <SkeletonBlock className="h-5 w-64" />
                <SkeletonBlock className="h-4 w-full" />
                <SkeletonBlock className="h-4 w-4/5" />
              </div>

              <div className="mt-auto flex justify-end gap-3">
                <SkeletonBlock className="h-8 w-28" />
                <SkeletonBlock className="h-8 w-28" />
                <SkeletonBlock className="h-8 w-36" />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>

    <div className="mt-auto flex shrink-0 items-center justify-between border-t border-slate-200 bg-white px-6 py-4">
      <SkeletonBlock className="h-4 w-48" />
      <div className="flex items-center gap-2">
        <SkeletonBlock className="h-8 w-8" />
        <SkeletonBlock className="h-8 w-8" />
        <SkeletonBlock className="h-8 w-8" />
      </div>
    </div>
  </section>
);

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
  const [isAutoApproving, setIsAutoApproving] = useState(false);
  const [isAutoRejecting, setIsAutoRejecting] = useState(false);
  const [autoApproveMessage, setAutoApproveMessage] = useState("");
  const [automationEnabled, setAutomationEnabled] = useState({
    autoApproveClean: readModerationAutomationSetting(AUTO_APPROVE_CLEAN_POSTS_KEY),
    autoRejectViolations: readModerationAutomationSetting(
      AUTO_REJECT_VIOLATION_POSTS_KEY,
    ),
  });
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
  const autoApproveInFlightRef = useRef(false);

  const runAutoApprove = useCallback(
    async (options: { showStatus?: boolean } = {}) => {
      if (!token || autoApproveInFlightRef.current) return null;

      autoApproveInFlightRef.current = true;
      if (options.showStatus) {
        setIsAutoApproving(true);
        setAutoApproveMessage("");
      }

      try {
        const response = await fetch(
          `${import.meta.env.VITE_API_URL}/api/posts/pending/auto-approve`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ type: activeType }),
          },
        );

        if (!response.ok) throw new Error("Failed to auto-approve posts");

        const result: {
          approved?: number;
          skipped?: { bannedWords?: number; insufficientContent?: number };
        } = await response.json();

        if (options.showStatus || (result.approved ?? 0) > 0) {
          const skipped = result.skipped ?? {};
          const approved = result.approved ?? 0;
          setAutoApproveMessage(
            approved > 0
              ? `Auto-approved ${approved}; skipped ${skipped.bannedWords ?? 0} flagged and ${skipped.insufficientContent ?? 0} incomplete.`
              : `No posts approved. Skipped ${skipped.bannedWords ?? 0} flagged and ${skipped.insufficientContent ?? 0} incomplete.`,
          );
        }

        return result;
      } finally {
        autoApproveInFlightRef.current = false;
        if (options.showStatus) {
          setIsAutoApproving(false);
        }
      }
    },
    [activeType, token],
  );

  useEffect(() => {
    const refreshAutomationSettings = () => {
      setAutomationEnabled({
        autoApproveClean: readModerationAutomationSetting(
          AUTO_APPROVE_CLEAN_POSTS_KEY,
        ),
        autoRejectViolations: readModerationAutomationSetting(
          AUTO_REJECT_VIOLATION_POSTS_KEY,
        ),
      });
    };

    window.addEventListener(
      "hain-moderation-automation-settings-change",
      refreshAutomationSettings,
    );
    window.addEventListener("storage", refreshAutomationSettings);

    return () => {
      window.removeEventListener(
        "hain-moderation-automation-settings-change",
        refreshAutomationSettings,
      );
      window.removeEventListener("storage", refreshAutomationSettings);
    };
  }, []);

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
    const body: Record<string, string> = { type: post.post_type };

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

  const handleAutoApprove = async () => {
    if (!token || isAutoApproving || !automationEnabled.autoApproveClean) return;

    try {
      await runAutoApprove({ showStatus: true });
      await fetchPosts({ silent: true });
    } catch (err) {
      console.error("Auto-approve failed:", err);
      setAutoApproveMessage("Auto-approve failed. Please review manually.");
    }
  };

  const handleAutoReject = async () => {
    if (!token || isAutoRejecting || !automationEnabled.autoRejectViolations) return;

    try {
      setIsAutoRejecting(true);
      setAutoApproveMessage("");
      const response = await fetch(
        `${import.meta.env.VITE_API_URL}/api/posts/pending/auto-reject`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ type: activeType }),
        },
      );

      if (!response.ok) throw new Error("Failed to auto-reject posts");

      const result: { rejected?: number; skipped?: { clean?: number } } =
        await response.json();
      setAutoApproveMessage(
        `Auto-rejected ${result.rejected ?? 0}; skipped ${result.skipped?.clean ?? 0} clean.`,
      );
      await fetchPosts({ silent: true });
    } catch (err) {
      console.error("Auto-reject failed:", err);
      setAutoApproveMessage("Auto-reject failed. Please review manually.");
    } finally {
      setIsAutoRejecting(false);
    }
  };

  if (loading) {
    return <ModerationQueueSkeleton />;
  }

  if (error) {
    return (
      <div
        className="flex flex-col items-center justify-center py-32 opacity-70"
        style={fadeUpStyle(120)}
      >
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
    <section
      className="mt-4 flex h-[750px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
      style={fadeUpStyle(120)}
    >
      <div className="hide-scrollbar flex-1 overflow-y-auto bg-slate-50/60 p-6">
        {filtered.length > 0 ? (
          <div className="flex flex-col gap-6">
            {paginatedPosts.map((post, index) => (
              <MotionPanel key={post.id} delayMs={index * 45}>
                <PostCard post={post} onAction={openActionModal} />
              </MotionPanel>
            ))}
          </div>
        ) : (
          <div
            className="flex h-full flex-col items-center justify-center px-6 py-32 text-center"
            style={fadeUpStyle(160)}
          >
            <div className="w-12 h-12 bg-slate-100 rounded-full flex items-center justify-center mb-4 text-primary">
              <Check size={24} />
            </div>
            <h3 className="text-base font-bold text-slate-800">Queue cleared</h3>
            <p className="text-xs text-slate-500 mt-1">
              There are no pending {activeType === "recipe" ? "recipe posts" : "standard posts"} to review right now.
            </p>
          </div>
        )}
      </div>

      <Pagination
        currentPage={safePage}
        totalPages={totalPages}
        totalItems={filtered.length}
        pageSize={ITEMS_PER_PAGE}
        itemLabel="submissions"
        onPageChange={setCurrentPage}
        extraContent={
          autoApproveMessage ? (
            <p className="truncate text-xs font-medium text-slate-500">
              {autoApproveMessage}
            </p>
          ) : null
        }
        actions={
          <div className="flex items-center gap-2">
            {automationEnabled.autoRejectViolations && (
              <button
                onClick={handleAutoReject}
                disabled={isAutoRejecting || filtered.length === 0}
                className="inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-md border border-red-200 bg-red-50 px-3 text-sm font-semibold text-red-700 transition-colors hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <ShieldX size={16} />
                {isAutoRejecting ? "Checking..." : "Auto-reject violations"}
              </button>
            )}
            {automationEnabled.autoApproveClean && (
              <button
                onClick={handleAutoApprove}
                disabled={isAutoApproving || filtered.length === 0}
                className="inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-md border border-emerald-200 bg-emerald-50 px-3 text-sm font-semibold text-emerald-700 transition-colors hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <WandSparkles size={16} />
                {isAutoApproving ? "Checking..." : "Auto-approve clean"}
              </button>
            )}
          </div>
        }
      />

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

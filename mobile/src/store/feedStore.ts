import { create } from "zustand";
import {
  feedApi,
  FeedPost,
  FeedUser,
  CreatePostData,
} from "../api/feedApi";

const PAGE_SIZE = 15;

const getOldestCreatedAt = (posts: FeedPost[]) =>
  posts.reduce<string | null>((oldest, post) => {
    if (!post.createdAt) return oldest;
    if (!oldest) return post.createdAt;
    return new Date(post.createdAt).getTime() < new Date(oldest).getTime() ? post.createdAt : oldest;
  }, null);

// IDs of the newest posts that already existed at the last feed load, so the
// background poll only adds posts that are genuinely new since then. Without
// this, after a shuffled refresh (randomize) the poll saw every latest post
// that wasn't in the shuffled page as "new" and pushed them all back on top —
// the feed snapped back to newest-first a few seconds after each refresh.
// null = not known yet (after a shuffled load); the next poll fills it in.
let pollKnownIds: Set<string> | null = null;

interface FeedState {
  posts: FeedPost[];
  suggestedUsers: FeedUser[];
  followingUsers: FeedUser[];
  isLoading: boolean;
  isRefreshing: boolean;
  isLoadingMore: boolean;
  hasMore: boolean;
  feedCursor: string | null;
  error: string | null;
  postJustSubmitted: boolean;

  // Actions
  fetchFeed: (refresh?: boolean, options?: { randomize?: boolean }) => Promise<void>;
  pollFeed: () => Promise<void>;
  /**
   * Pull-to-refresh / return-to-app refresh: puts new posts on top and
   * updates the ones already loaded, without dropping older posts further
   * down. `silent` skips the pull-to-refresh spinner.
   */
  refreshFeed: (options?: { silent?: boolean }) => Promise<void>;
  /** Clears everything — called on logout so the next account starts fresh. */
  resetFeed: () => void;
  loadMorePosts: () => Promise<void>;
  fetchSuggestedUsers: () => Promise<void>;
  fetchFollowingUsers: () => Promise<void>;
  createPost: (data: CreatePostData) => Promise<void>;
  deletePost: (postId: string) => Promise<void>;
  toggleLike: (postId: string) => Promise<void>;
  toggleBookmark: (postId: string) => Promise<void>;
  toggleFollow: (userId: string) => Promise<void>;
  reportedCommentIds: Set<string>;
  markCommentReported: (commentId: string) => void;
  clearError: () => void;
  clearPostSubmittedBanner: () => void;
}

// Prevents double-tap from firing simultaneous like API calls for the same post
const likingInProgress = new Set<string>();

export const useFeedStore = create<FeedState>((set, get) => ({
  posts: [],
  suggestedUsers: [],
  followingUsers: [],
  isLoading: false,
  isRefreshing: false,
  isLoadingMore: false,
  hasMore: true,
  feedCursor: null,
  error: null,
  postJustSubmitted: false,
  reportedCommentIds: new Set<string>(),

  fetchFeed: async (refresh = false, options) => {
    set({ isLoading: !refresh, isRefreshing: refresh, feedCursor: null, error: null });
    try {
      const posts = await feedApi.getFeed(PAGE_SIZE, null, options);
      // A shuffled page mixes new and old posts, so scrolling down restarts
      // from the newest post and skips the ones already shown.
      const nextCursor = options?.randomize ? new Date().toISOString() : getOldestCreatedAt(posts);
      // Merge with current store state: prefer the store's isLiked/isBookmarked
      // over the server snapshot, which may have been captured before the user's
      // most recent like/bookmark action completed on the DB.
      const current = get().posts;
      const merged = posts.map((p) => {
        const live = current.find((c) => c.id === p.id);
        return live
          ? {
              ...p,
              isLiked: live.isLiked,
              isBookmarked: live.isBookmarked,
              user: {
                ...p.user,
                isFollowing:
                  live.user.followStatus === "pending"
                    ? false
                    : live.user.isFollowing,
                followStatus:
                  live.user.followStatus === "pending" || live.user.followStatus === "accepted"
                    ? live.user.followStatus
                    : p.user.followStatus,
              },
            }
          : p;
      });
      // A normal load is the newest page, so it's the baseline itself; a
      // shuffled one isn't, so the next poll records the baseline instead.
      pollKnownIds = options?.randomize ? null : new Set(posts.map((p) => p.id));
      set({
        posts: merged,
        feedCursor: nextCursor,
        hasMore: options?.randomize ? posts.length > 0 : posts.length === PAGE_SIZE,
        isLoading: false,
        isRefreshing: false,
      });
    } catch (error: any) {
      set({
        error: error.response?.data?.message || "Failed to fetch feed",
        isLoading: false,
        isRefreshing: false,
      });
    }
  },

  // Background poll — fetches the newest page and prepends only posts the
  // store doesn't already have. Deliberately doesn't touch isLoading/
  // isRefreshing (no spinner), and never replaces `posts` wholesale like
  // fetchFeed does, since that would truncate anything loadMorePosts had
  // already appended further down. Failures are silent; there's always a
  // next tick.
  pollFeed: async () => {
    const { isLoading, isRefreshing } = get();
    if (isLoading || isRefreshing) return; // don't race a real load/refresh
    try {
      const posts = await feedApi.getFeed(PAGE_SIZE, null);
      // First poll after a shuffled load: just remember what already exists.
      if (!pollKnownIds) {
        pollKnownIds = new Set(posts.map((p) => p.id));
        return;
      }
      const known = pollKnownIds;
      const current = get().posts;
      const currentIds = new Set(current.map((p) => p.id));
      const newPosts = posts.filter((p) => !known.has(p.id) && !currentIds.has(p.id));
      posts.forEach((p) => known.add(p.id));
      if (newPosts.length === 0) return;
      set({ posts: [...newPosts, ...current] });
    } catch {
      // Silent — background poll, just try again next tick.
    }
  },

  refreshFeed: async (options) => {
    const silent = options?.silent ?? false;
    const { isLoading, isRefreshing } = get();
    if (isLoading || isRefreshing) return;
    if (!silent) set({ isRefreshing: true, error: null });
    try {
      const fresh = await feedApi.getFeed(PAGE_SIZE, null);
      pollKnownIds = new Set(fresh.map((p) => p.id));
      set((state) => {
        const liveById = new Map(state.posts.map((p) => [p.id, p]));
        // Fresh copies (latest like/comment counts) keep the user's own
        // in-flight like/bookmark state, same as fetchFeed.
        const top = fresh.map((p) => {
          const live = liveById.get(p.id);
          return live ? { ...p, isLiked: live.isLiked, isBookmarked: live.isBookmarked } : p;
        });
        const topIds = new Set(top.map((p) => p.id));
        const rest = state.posts.filter((p) => !topIds.has(p.id));
        const posts = [...top, ...rest];
        return {
          posts,
          // Keep paging from where the user already scrolled to.
          feedCursor: rest.length > 0 ? state.feedCursor : getOldestCreatedAt(posts),
          hasMore: rest.length > 0 ? state.hasMore : fresh.length === PAGE_SIZE,
          isRefreshing: false,
        };
      });
    } catch (error: any) {
      set({
        isRefreshing: false,
        ...(silent ? {} : { error: error.response?.data?.message || "Failed to refresh feed" }),
      });
    }
  },

  resetFeed: () => {
    pollKnownIds = null;
    set({
      posts: [],
      suggestedUsers: [],
      followingUsers: [],
      isLoading: false,
      isRefreshing: false,
      isLoadingMore: false,
      hasMore: true,
      feedCursor: null,
      error: null,
      postJustSubmitted: false,
    });
  },

  loadMorePosts: async () => {
    const { isLoading, isRefreshing, isLoadingMore, hasMore, feedCursor } = get();
    if (isLoading || isRefreshing || isLoadingMore || !hasMore || !feedCursor) return;

    set({ isLoadingMore: true });
    try {
      // After a shuffle, the next chronological pages can be entirely posts
      // already on screen; skip ahead (a few pages max) to reach new ones.
      let cursor: string | null = feedCursor;
      let newPosts: FeedPost[] = [];
      for (let attempt = 0; attempt < 4 && cursor; attempt++) {
        newPosts = await feedApi.getFeed(PAGE_SIZE, cursor);
        const shownIds = new Set(get().posts.map((p) => p.id));
        if (newPosts.length < PAGE_SIZE || newPosts.some((p) => !shownIds.has(p.id))) break;
        cursor = getOldestCreatedAt(newPosts);
      }
      set((state) => {
        const existingIds = new Set(state.posts.map((p) => p.id));
        const uniqueNew = newPosts
          .filter((p) => !existingIds.has(p.id))
          .map((p) => {
            const live = state.posts.find((c) => c.user.id === p.user.id);
            return live
              ? {
                  ...p,
                  user: {
                    ...p.user,
                    isFollowing: live.user.followStatus === "pending" ? false : live.user.isFollowing,
                    followStatus:
                      live.user.followStatus === "pending" || live.user.followStatus === "accepted"
                        ? live.user.followStatus
                        : p.user.followStatus,
                  },
                }
              : p;
          });
        const nextCursor = getOldestCreatedAt(newPosts) || cursor || state.feedCursor;
        return {
          posts: [...state.posts, ...uniqueNew],
          feedCursor: nextCursor,
          hasMore: newPosts.length === PAGE_SIZE,
          isLoadingMore: false,
        };
      });
    } catch {
      set({ isLoadingMore: false });
    }
  },

  fetchSuggestedUsers: async () => {
    try {
      const suggestedUsers = await feedApi.getSuggestedUsers();
      set({ suggestedUsers });
    } catch (error: any) {
      console.error("Failed to fetch suggested users:", error);
    }
  },

  fetchFollowingUsers: async () => {
    try {
      const followingUsers = await feedApi.getFollowingUsers();
      set({ followingUsers });
    } catch (error: any) {
      console.error("Failed to fetch following users:", error);
    }
  },

  createPost: async (data) => {
    set({ isLoading: true, error: null });

    // Retry up to 2 times on pure network failures (server cold-start / transient drop).
    // Never retry on 4xx/5xx — those are intentional server responses.
    const MAX_RETRIES = 2;
    let lastError: any;

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      try {
        await feedApi.createPost(data);
        set({ isLoading: false, postJustSubmitted: true });
        return;
      } catch (error: any) {
        lastError = error;
        const isNetworkError = !error.response; // no response = connection never reached server
        if (!isNetworkError || attempt === MAX_RETRIES) break;
        // Brief pause before retry (1 s, then 2 s)
        await new Promise((r) => setTimeout(r, (attempt + 1) * 1000));
      }
    }

    set({
      error: lastError.response?.data?.message || "Failed to create post",
      isLoading: false,
    });
    throw lastError;
  },

  deletePost: async (postId) => {
    try {
      await feedApi.deletePost(postId);
      set((state) => ({
        posts: state.posts.filter((post) => post.id !== postId),
      }));
    } catch (error: any) {
      set({
        error: error.response?.data?.message || "Failed to delete post",
      });
      throw error;
    }
  },

  toggleLike: async (postId) => {
    if (likingInProgress.has(postId)) return;
    const post = get().posts.find((p) => p.id === postId);
    if (!post) return;

    likingInProgress.add(postId);
    // Optimistic update
    set((state) => ({
      posts: state.posts.map((p) =>
        p.id === postId
          ? {
              ...p,
              isLiked: !p.isLiked,
              likesCount: p.isLiked ? p.likesCount - 1 : p.likesCount + 1,
            }
          : p
      ),
    }));

    try {
      const result = post.isLiked
        ? await feedApi.unlikePost(postId)
        : await feedApi.likePost(postId);

      // Overwrite with server-confirmed values
      set((state) => ({
        posts: state.posts.map((p) =>
          p.id === postId
            ? { ...p, isLiked: result.isLiked, likesCount: result.likesCount }
            : p
        ),
      }));
    } catch {
      // Revert optimistic update on failure
      set((state) => ({
        posts: state.posts.map((p) =>
          p.id === postId
            ? { ...p, isLiked: post.isLiked, likesCount: post.likesCount }
            : p
        ),
      }));
    } finally {
      likingInProgress.delete(postId);
    }
  },

  toggleBookmark: async (postId) => {
    const post = get().posts.find((p) => p.id === postId);
    if (!post) return;

    set((state) => ({
      posts: state.posts.map((p) =>
        p.id === postId ? { ...p, isBookmarked: !p.isBookmarked } : p
      ),
    }));

    try {
      if (post.isBookmarked) {
        await feedApi.removeBookmark(postId);
      } else {
        await feedApi.bookmarkPost(postId);
      }
    } catch {
      set((state) => ({
        posts: state.posts.map((p) =>
          p.id === postId ? { ...p, isBookmarked: post.isBookmarked } : p
        ),
      }));
    }
  },

  toggleFollow: async (userId) => {
    const user = get().suggestedUsers.find((u) => u.id === userId);
    const postUser = get().posts.find((p) => p.user.id === userId)?.user;
    const targetUser = user || postUser;
    if (!targetUser) return;

    const wasFollowing = targetUser.isFollowing;
    const wasPending = targetUser.followStatus === "pending";

    const newStatus = wasFollowing || wasPending ? "none" : "pending";
    set((state) => ({
      suggestedUsers: state.suggestedUsers.map((u) =>
        u.id === userId
          ? {
              ...u,
              isFollowing: false,
              followStatus: newStatus as "none" | "pending" | "accepted",
            }
          : u
      ),
      posts: state.posts.map((p) =>
        p.user.id === userId
          ? {
              ...p,
              user: {
                ...p.user,
                isFollowing: false,
                followStatus: newStatus as "none" | "pending" | "accepted",
              },
            }
          : p
      ),
    }));

    try {
      if (wasFollowing || wasPending) {
        const result = await feedApi.unfollowUser(userId);
        if (!result.deleted) {
          throw new Error("Unfollow row not deleted");
        }
      } else {
        const result = await feedApi.followUser(userId);
        if (result.status === "accepted") {
          set((state) => ({
            suggestedUsers: state.suggestedUsers.map((u) =>
              u.id === userId ? { ...u, isFollowing: true, followStatus: "accepted" } : u
            ),
            posts: state.posts.map((p) =>
              p.user.id === userId
                ? { ...p, user: { ...p.user, isFollowing: true, followStatus: "accepted" } }
                : p
            ),
          }));
        }
      }
    } catch {
      set((state) => ({
        suggestedUsers: state.suggestedUsers.map((u) =>
          u.id === userId
            ? { ...u, isFollowing: wasFollowing, followStatus: targetUser.followStatus }
            : u
        ),
        posts: state.posts.map((p) =>
          p.user.id === userId
            ? { ...p, user: { ...p.user, isFollowing: wasFollowing, followStatus: targetUser.followStatus } }
            : p
        ),
      }));
    }
  },

  markCommentReported: (commentId) =>
    set((s) => ({ reportedCommentIds: new Set([...s.reportedCommentIds, commentId]) })),
  clearError: () => set({ error: null }),
  clearPostSubmittedBanner: () => set({ postJustSubmitted: false }),
}));

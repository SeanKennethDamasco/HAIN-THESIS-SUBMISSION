import { create } from "zustand";
import {
  feedApi,
  FeedPost,
  FeedUser,
  PostComment,
  CreatePostData,
} from "../api/feedApi";

interface FeedState {
  posts: FeedPost[];
  suggestedUsers: FeedUser[];
  followingUsers: FeedUser[];
  isLoading: boolean;
  isRefreshing: boolean;
  error: string | null;

  // Actions
  fetchFeed: (refresh?: boolean) => Promise<void>;
  fetchSuggestedUsers: () => Promise<void>;
  fetchFollowingUsers: () => Promise<void>;
  createPost: (data: CreatePostData) => Promise<void>;
  deletePost: (postId: string) => Promise<void>;
  toggleLike: (postId: string) => Promise<void>;
  toggleBookmark: (postId: string) => Promise<void>;
  toggleFollow: (userId: string) => Promise<void>;
  clearError: () => void;
}

export const useFeedStore = create<FeedState>((set, get) => ({
  posts: [],
  suggestedUsers: [],
  followingUsers: [],
  isLoading: false,
  isRefreshing: false,
  error: null,

  fetchFeed: async (refresh = false) => {
    set({ isLoading: !refresh, isRefreshing: refresh, error: null });
    try {
      const posts = await feedApi.getFeed();
      set({ posts, isLoading: false, isRefreshing: false });
    } catch (error: any) {
      set({
        error: error.response?.data?.message || "Failed to fetch feed",
        isLoading: false,
        isRefreshing: false,
      });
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
    try {
      const newPost = await feedApi.createPost(data);
      set((state) => ({
        posts: [newPost, ...state.posts],
        isLoading: false,
      }));
    } catch (error: any) {
      set({
        error: error.response?.data?.message || "Failed to create post",
        isLoading: false,
      });
      throw error;
    }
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
    const post = get().posts.find((p) => p.id === postId);
    if (!post) return;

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
      if (post.isLiked) {
        await feedApi.unlikePost(postId);
      } else {
        await feedApi.likePost(postId);
      }
    } catch (error: any) {
      // Revert on error
      set((state) => ({
        posts: state.posts.map((p) =>
          p.id === postId
            ? {
                ...p,
                isLiked: post.isLiked,
                likesCount: post.likesCount,
              }
            : p
        ),
      }));
    }
  },

  toggleBookmark: async (postId) => {
    const post = get().posts.find((p) => p.id === postId);
    if (!post) return;

    // Optimistic update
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
    } catch (error: any) {
      // Revert on error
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

    // Optimistic update for suggested users
    set((state) => ({
      suggestedUsers: state.suggestedUsers.map((u) =>
        u.id === userId ? { ...u, isFollowing: !u.isFollowing } : u
      ),
      posts: state.posts.map((p) =>
        p.user.id === userId
          ? { ...p, user: { ...p.user, isFollowing: !p.user.isFollowing } }
          : p
      ),
    }));

    try {
      if (targetUser.isFollowing) {
        await feedApi.unfollowUser(userId);
      } else {
        await feedApi.followUser(userId);
      }
    } catch (error: any) {
      // Revert on error
      set((state) => ({
        suggestedUsers: state.suggestedUsers.map((u) =>
          u.id === userId ? { ...u, isFollowing: targetUser.isFollowing } : u
        ),
        posts: state.posts.map((p) =>
          p.user.id === userId
            ? { ...p, user: { ...p.user, isFollowing: targetUser.isFollowing } }
            : p
        ),
      }));
    }
  },

  clearError: () => set({ error: null }),
}));

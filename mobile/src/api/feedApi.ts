import ApiClient from "./client";

export interface FeedUser {
  id: string;
  name: string;
  avatar?: string;
  isVerified: boolean;
  isFollowing: boolean;
}

export interface Ingredient {
  name: string;
  amount: string;
}

export interface FeedPost {
  id: string;
  user: FeedUser;
  title: string;
  description: string;
  image?: string;
  video?: string;
  tags: string[];
  ingredients?: Ingredient[];
  instructions?: string[];
  likesCount: number;
  commentsCount: number;
  isLiked: boolean;
  isBookmarked: boolean;
  createdAt: string;
}

export interface PostComment {
  id: string;
  postId: string;
  user: FeedUser;
  content: string;
  likesCount: number;
  isLiked: boolean;
  createdAt: string;
}

export interface CreatePostData {
  title: string;
  description?: string;
  image?: string;
  video?: string;
  tags?: string[];
  ingredients?: Ingredient[];
  instructions?: string[];
}

export type ReportReason =
  | "spam"
  | "inappropriate"
  | "harassment"
  | "false_info"
  | "other";

export const feedApi = {
  getFeed: async (limit = 20, offset = 0): Promise<FeedPost[]> => {
    const response = await ApiClient.get<FeedPost[]>("/feed", {
      params: { limit, offset },
    });
    return response.data;
  },

  getPostById: async (id: string): Promise<FeedPost> => {
    const response = await ApiClient.get<FeedPost>(`/feed/posts/${id}`);
    return response.data;
  },

  createPost: async (data: CreatePostData): Promise<FeedPost> => {
    const response = await ApiClient.post<FeedPost>("/feed/posts", data);
    return response.data;
  },

  deletePost: async (id: string): Promise<void> => {
    await ApiClient.delete(`/feed/posts/${id}`);
  },

  likePost: async (postId: string): Promise<void> => {
    await ApiClient.post(`/feed/posts/${postId}/like`);
  },

  unlikePost: async (postId: string): Promise<void> => {
    await ApiClient.delete(`/feed/posts/${postId}/like`);
  },

  bookmarkPost: async (postId: string): Promise<void> => {
    await ApiClient.post(`/feed/posts/${postId}/bookmark`);
  },

  removeBookmark: async (postId: string): Promise<void> => {
    await ApiClient.delete(`/feed/posts/${postId}/bookmark`);
  },

  getComments: async (postId: string): Promise<PostComment[]> => {
    const response = await ApiClient.get<PostComment[]>(
      `/feed/posts/${postId}/comments`
    );
    return response.data;
  },

  addComment: async (postId: string, content: string): Promise<PostComment> => {
    const response = await ApiClient.post<PostComment>(
      `/feed/posts/${postId}/comments`,
      { content }
    );
    return response.data;
  },

  deleteComment: async (postId: string, commentId: string): Promise<void> => {
    await ApiClient.delete(`/feed/posts/${postId}/comments/${commentId}`);
  },

  likeComment: async (postId: string, commentId: string): Promise<void> => {
    await ApiClient.post(`/feed/posts/${postId}/comments/${commentId}/like`);
  },

  unlikeComment: async (postId: string, commentId: string): Promise<void> => {
    await ApiClient.delete(`/feed/posts/${postId}/comments/${commentId}/like`);
  },

  followUser: async (userId: string): Promise<void> => {
    await ApiClient.post(`/feed/users/${userId}/follow`);
  },

  unfollowUser: async (userId: string): Promise<void> => {
    await ApiClient.delete(`/feed/users/${userId}/follow`);
  },

  getSuggestedUsers: async (): Promise<FeedUser[]> => {
    const response = await ApiClient.get<FeedUser[]>("/feed/users/suggested");
    return response.data;
  },

  getFollowingUsers: async (): Promise<FeedUser[]> => {
    const response = await ApiClient.get<FeedUser[]>("/feed/users/following");
    return response.data;
  },

  searchUsers: async (query: string): Promise<FeedUser[]> => {
    const response = await ApiClient.get<FeedUser[]>("/feed/users/search", {
      params: { q: query },
    });
    return response.data;
  },

  getBookmarkedPosts: async (): Promise<FeedPost[]> => {
    const response = await ApiClient.get<FeedPost[]>("/feed/bookmarks");
    return response.data;
  },

  getProfileStats: async (): Promise<{
    followersCount: number;
    followingCount: number;
    postsCount: number;
  }> => {
    const response = await ApiClient.get("/feed/profile/stats");
    return response.data;
  },

  getProfilePosts: async (): Promise<FeedPost[]> => {
    const response = await ApiClient.get<FeedPost[]>("/feed/profile/posts");
    return response.data;
  },

  reportPost: async (postId: string, reason: ReportReason): Promise<void> => {
    await ApiClient.post(`/feed/posts/${postId}/report`, { reason });
  },

  reportUser: async (userId: string, reason: ReportReason): Promise<void> => {
    await ApiClient.post(`/feed/users/${userId}/report`, { reason });
  },
};

export default feedApi;

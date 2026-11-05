import ApiClient from "./client";
import { getRecipeDetailCached } from "./recipesApi";
import { cached } from "../utils/apiCache";

export interface FeedUser {
  id: string;
  name: string;
  avatar?: string;
  subscription_tier?: string | null;
  isFollowing: boolean;
  followStatus: "none" | "pending" | "accepted";
  isOnline?: boolean;
}

export interface Ingredient {
  name: string;
  amount: string;
  unit?: string;
  substitutions?: string[];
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
  steps?: string[];
  stepImages?: string[];
  likesCount: number;
  commentsCount: number;
  visibility: "public" | "followers" | "private";
  isLiked: boolean;
  isBookmarked: boolean;
  createdAt: string;
  postType?: "recipe" | "standard";
  // Extended recipe metadata
  cuisine?: string;
  cookingTime?: number;
  servings?: number;
  mealType?: string[];
  course?: string[];
  foodCategory?: string[];
  allergens?: string[];
  dietaryTags?: string[];
  // Approval workflow (only present on own posts)
  status?: "pending" | "approved" | "rejected" | "resubmitted" | "permanently_rejected" | "revision";
  rejectionReason?: string | null;
  adminRemarks?: string | null;
  editAttempts?: number;
  canResubmit?: boolean;
}

export interface PostComment {
  id: string;
  postId: string;
  parentCommentId?: string | null;
  user: FeedUser;
  content: string;
  mediaUrl?: string | null;
  mediaType?: string | null;
  likesCount: number;
  isLiked: boolean;
  repliesCount: number;
  isEdited?: boolean;
  editedAt?: string | null;
  isReportedByMe?: boolean;
  createdAt: string;
}

export interface RecipeOptions {
  cuisines: string[];
  mealTypes: string[];
  courses: string[];
  foodCategories: string[];
  allergens: string[];
  dietaryTags: string[];
  units: string[];
}

/** Result of the content check before posting (POST /feed/posts/check). */
export interface PostReview {
  ok: boolean;
  verdict: "ok" | "inappropriate" | "off_topic";
  reason: string;
  flagged: string[];
  /** Off-topic only: the user may still send it to admin review. */
  canOverride: boolean;
  aiChecked: boolean;
}

export interface CreatePostData {
  /** Send an off-topic post to admin review anyway (see PostReview). */
  moderationOverride?: boolean;
  title: string | null;
  description?: string | null;
  image?: string | null;
  video?: string | null;
  tags?: string[];
  ingredients?: Ingredient[] | null;
  instructions?: string[] | null;
  stepImages?: string[] | null;
  visibility?: "public" | "followers" | "private";
  postType?: "recipe" | "simple" | null;
  // Extended recipe metadata
  cuisine?: string | null;
  cookingTime?: number | null;
  servings?: number | null;
  mealType?: string[] | null;
  course?: string[] | null;
  foodCategory?: string[] | null;
  allergens?: string[] | null;
  dietaryTags?: string[] | null;
}

export interface AppNotification {
  id: string;
  type: string;
  category: "social" | "system" | "account" | "meal" | null;
  title: string;
  message: string;
  data: Record<string, any>;
  isRead: boolean;
  readAt?: string;
  senderId?: string | null;
  senderAvatar?: string | null;
  createdAt: string;
}

export interface CommentStatus {
  exists: boolean;
  isActive: boolean;
  parentCommentId: string | null;
  ancestorIds: string[];
}

export type ReportReason =
  | "inappropriate_content"
  | "dangerous_cooking_advice"
  | "misleading_metadata"
  | "intellectual_property"
  | "irrelevant_content"
  | "hate_speech"
  | "impersonation"
  | "scammer_fraud"
  | "inappropriate_username"
  | "spam_account"
  | "dangerous_behavior"
  | "underage_user"
  | "fake_account"
  | "harassment_bullying"
  | "inappropriate_language"
  | "offensive_content"
  | "health_safety_violations"
  | "false_information"
  | "misleading_descriptions"
  | "spam_scams"
  | "trolling"
  | "off_topic_irrelevant"
  | "promotional_content"
  | "other";

export interface SearchUser extends FeedUser {
  score: number;
  latestPost?: {
    id: string;
    title?: string;
    image?: string;
  } | null;
}

export interface SearchPost extends FeedPost {
  isRecipePost: boolean;
  source: "user";
  score: number;
}

/** An ad created in the admin panel (table feed_ads). */
export interface FeedAd {
  ad_id: string;
  advertiser_name: string;
  advertiser_logo_url: string | null;
  badge: string | null;
  title: string;
  body: string | null;
  image_url: string;
  cta_label: string;
  price_text: string | null;
  action_type: "plans" | "url" | "recipe";
  action_value: string | null;
}

export interface OfficialRecipe {
  id: string;
  title: string;
  cuisine: string;
  region: string;
  image?: string;
  cookingTime: string;
  servings: number;
  tags: string[];
  ingredients: Ingredient[];
  instructions: string[];
  source: "official";
  score: number;
}

export interface SearchResults {
  users: SearchUser[];
  posts: SearchPost[];
  officialRecipes: OfficialRecipe[];
  userScore: number;
  postScore: number;
  officialScore: number;
  /** Freemium: only the top recipe results were sent (TIER_LIMITS.recipe_search_results). */
  resultsLimited?: boolean;
  /** The search was an ingredient ("chicken"): user posts only, no HAIN library. */
  ingredientOnly?: boolean;
}

export interface RelatedPostsResult {
  focalPost: FeedPost;
  relatedPosts: FeedPost[];
}

let notificationsCache: AppNotification[] | null = null;
let notificationsCacheAt = 0;
const NOTIFICATIONS_CACHE_TTL_MS = 15_000;

export const feedApi = {
  getRecipeOptions: async (): Promise<RecipeOptions> => {
    const response = await ApiClient.get<RecipeOptions>("/feed/posts/recipe-options");
    return response.data;
  },

  /**
   * Dish + food words a recipe title is checked against as it's typed (the
   * same list the server checks). Same for everyone — cached on the phone.
   */
  getDishWords: (): Promise<string[]> =>
    cached(
      "feed:dish-words:v1",
      async () => (await ApiClient.get<{ words: string[] }>("/feed/dish-words")).data.words,
      { ttlMs: 7 * 24 * 60 * 60 * 1000, persist: true },
    ),

  getFeed: async (
    limit = 15,
    before?: string | null,
    options?: { randomize?: boolean }
  ): Promise<FeedPost[]> => {
    const response = await ApiClient.get<FeedPost[]>("/feed", {
      params: {
        limit,
        ...(before ? { before } : {}),
        ...(options?.randomize ? { order: "random" } : {}),
      },
    });
    return response.data;
  },

  /** Posts the user scrolled past; the next shuffle shows unseen ones first. */
  markSeen: async (postIds: string[]): Promise<void> => {
    if (postIds.length === 0) return;
    await ApiClient.post("/feed/seen", { postIds });
  },

  getPostById: async (id: string): Promise<FeedPost> => {
    const response = await ApiClient.get<FeedPost>(`/feed/posts/${id}`);
    return response.data;
  },

  /** Is the text appropriate and about food? Checked again when posting. */
  checkPost: async (data: {
    title?: string | null;
    description?: string | null;
    instructions?: string[] | null;
    postType: "recipe" | "simple";
  }): Promise<PostReview> => {
    const response = await ApiClient.post<PostReview>("/feed/posts/check", {
      title: data.title ?? "",
      description: data.description ?? "",
      instructions: data.instructions ?? [],
      post_type: data.postType === "recipe" ? "recipe" : "standard",
    });
    return response.data;
  },

  createPost: async (data: CreatePostData): Promise<{ id: string; status: string; message: string }> => {
    const payload = {
      title:        data.title,
      description:  data.description,
      image:        data.image,
      video:        data.video,
      tags:         data.tags,
      ingredients:  data.ingredients,
      instructions: data.instructions,
      stepImages:   data.stepImages,
      visibility:   data.visibility,
      post_type:    data.postType,
      cuisine:      data.cuisine,
      cooking_time: data.cookingTime,
      servings:     data.servings,
      meal_type:    data.mealType,
      course_type:  data.course,
      food_category: data.foodCategory,
      allergens:    data.allergens,
      dietary_tags: data.dietaryTags,
      moderationOverride: data.moderationOverride,
    };
    const response = await ApiClient.post<{ id: string; status: string; message: string }>("/feed/posts", payload);
    return response.data;
  },

  deletePost: async (id: string): Promise<void> => {
    await ApiClient.delete(`/feed/posts/${id}`);
  },

  likePost: async (postId: string): Promise<{ isLiked: boolean; likesCount: number }> => {
    const res = await ApiClient.post<{ isLiked: boolean; likesCount: number }>(`/feed/posts/${postId}/like`);
    return res.data;
  },

  unlikePost: async (postId: string): Promise<{ isLiked: boolean; likesCount: number }> => {
    const res = await ApiClient.delete<{ isLiked: boolean; likesCount: number }>(`/feed/posts/${postId}/like`);
    return res.data;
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

  addComment: async (postId: string, content: string, mediaUrl?: string | null, mediaType?: string | null): Promise<{ comment: PostComment; commentsCount: number }> => {
    const response = await ApiClient.post<{ comment: PostComment; commentsCount: number }>(
      `/feed/posts/${postId}/comments`,
      { content, mediaUrl: mediaUrl || null, mediaType: mediaType || null }
    );
    return response.data;
  },

  deleteComment: async (postId: string, commentId: string): Promise<{ commentsCount: number; repliesCount: number; parentCommentId: string | null }> => {
    const response = await ApiClient.delete<{ commentsCount: number; repliesCount: number; parentCommentId: string | null }>(
      `/feed/posts/${postId}/comments/${commentId}`
    );
    return response.data;
  },

  editComment: async (postId: string, commentId: string, content: string): Promise<{ id: string; content: string; isEdited: boolean; editedAt: string | null; parentCommentId: string | null }> => {
    const res = await ApiClient.patch(`/feed/posts/${postId}/comments/${commentId}`, { content });
    return res.data;
  },

  getReplies: async (postId: string, commentId: string): Promise<PostComment[]> => {
    const res = await ApiClient.get<PostComment[]>(`/feed/posts/${postId}/comments/${commentId}/replies`);
    return res.data;
  },

  getCommentStatus: async (postId: string, commentId: string): Promise<CommentStatus> => {
    const res = await ApiClient.get<CommentStatus>(`/feed/posts/${postId}/comments/${commentId}/status`);
    return res.data;
  },

  addReply: async (postId: string, commentId: string, content: string, mediaUrl?: string | null, mediaType?: string | null): Promise<{ reply: PostComment; repliesCount: number; parentRepliesCount?: number }> => {
    const res = await ApiClient.post<{ reply: PostComment; repliesCount: number; parentRepliesCount?: number }>(`/feed/posts/${postId}/comments/${commentId}/replies`, {
      content,
      mediaUrl: mediaUrl || null,
      mediaType: mediaType || null,
    });
    return res.data;
  },

  reportComment: async (postId: string, commentId: string, reason: ReportReason, reasonText?: string): Promise<void> => {
    await ApiClient.post(`/feed/posts/${postId}/comments/${commentId}/report`, { reason, reason_text: reasonText || null });
  },

  likeComment: async (postId: string, commentId: string): Promise<void> => {
    await ApiClient.post(`/feed/posts/${postId}/comments/${commentId}/like`);
  },

  unlikeComment: async (postId: string, commentId: string): Promise<void> => {
    await ApiClient.delete(`/feed/posts/${postId}/comments/${commentId}/like`);
  },

  followUser: async (userId: string): Promise<{ status: string }> => {
    const response = await ApiClient.post<{ status: string }>(`/feed/users/${userId}/follow`);
    return response.data;
  },

  unfollowUser: async (userId: string): Promise<{ message: string; deleted?: boolean }> => {
    const response = await ApiClient.delete<{ message: string; deleted?: boolean }>(`/feed/users/${userId}/follow`);
    return response.data;
  },

  acceptFollowRequest: async (followerId: string): Promise<{ message: string; followBackAvailable: boolean }> => {
    const response = await ApiClient.post<{ message: string; followBackAvailable: boolean }>(`/feed/users/${followerId}/follow/accept`);
    return response.data;
  },

  declineFollowRequest: async (followerId: string): Promise<{ message: string; deleted: boolean }> => {
    const response = await ApiClient.delete<{ message: string; deleted: boolean }>(`/feed/users/${followerId}/follow/decline`);
    return response.data;
  },

  prefetchNotifications: async (): Promise<AppNotification[]> => {
    const response = await ApiClient.get<AppNotification[]>("/feed/notifications");
    notificationsCache = response.data;
    notificationsCacheAt = Date.now();
    return response.data;
  },

  getNotifications: async (options?: {
    preferCache?: boolean;
    refresh?: boolean;
    limit?: number;
    before?: string | null;
    period?: "earlier";
    category?: "social" | "system" | "meal" | "account";
  }): Promise<AppNotification[]> => {
    const preferCache = options?.preferCache ?? true;
    const refresh = options?.refresh ?? false;
    const limit = options?.limit;
    const before = options?.before;
    const period = options?.period;
    const category = options?.category;
    const hasFreshCache = notificationsCache && Date.now() - notificationsCacheAt < NOTIFICATIONS_CACHE_TTL_MS;

    if (preferCache && hasFreshCache && !refresh && !before && !limit) {
      return notificationsCache as AppNotification[];
    }

    const response = await ApiClient.get<AppNotification[]>("/feed/notifications", {
      params: {
        ...(limit ? { limit } : {}),
        ...(before ? { before } : {}),
        ...(period ? { period } : {}),
        ...(category ? { category } : {}),
      },
    });
    if (!before) {
      notificationsCache = response.data;
      notificationsCacheAt = Date.now();
    }
    return response.data;
  },

  getUnreadNotificationCount: async (): Promise<number> => {
    const response = await ApiClient.get<{ count: number }>("/feed/notifications/unread-count");
    return response.data.count;
  },

  markNotificationRead: async (notifId: string): Promise<void> => {
    await ApiClient.patch(`/feed/notifications/${notifId}/read`);
  },

  markNotificationUnread: async (notifId: string): Promise<void> => {
    await ApiClient.patch(`/feed/notifications/${notifId}/unread`);
  },

  deleteNotification: async (notifId: string): Promise<void> => {
    await ApiClient.delete(`/feed/notifications/${notifId}`);
  },

  markAllNotificationsRead: async (): Promise<void> => {
    await ApiClient.patch(`/feed/notifications/read-all`);
  },

  registerPushToken: async (token: string, platform?: string): Promise<void> => {
    await ApiClient.post("/feed/notifications/push-token", { token, platform });
  },

  getSuggestedUsers: async (): Promise<FeedUser[]> => {
    const response = await ApiClient.get<FeedUser[]>("/feed/users/suggested");
    return response.data;
  },

  getFollowers: async (): Promise<Array<{
    id: string; name: string; username: string; avatar?: string;
    isVerified: boolean; subscription_tier: string; isFollowingBack: boolean; isOnline: boolean;
  }>> => {
    const response = await ApiClient.get("/feed/users/followers");
    return response.data;
  },

  getFollowingUsers: async (): Promise<FeedUser[]> => {
    const response = await ApiClient.get<FeedUser[]>("/feed/users/following");
    return response.data;
  },

  getFollowingList: async (): Promise<Array<{
    id: string; name: string; username: string; avatar?: string;
    isVerified: boolean; subscription_tier: string; isMuted: boolean;
  }>> => {
    const response = await ApiClient.get("/feed/users/following/list");
    return response.data;
  },

  getUserFollowers: async (userId: string): Promise<Array<{
    id: string; name: string; username: string; avatar?: string;
    isVerified: boolean; subscription_tier: string;
  }>> => {
    const response = await ApiClient.get(`/feed/users/${userId}/followers`);
    return response.data;
  },

  getUserFollowingList: async (userId: string): Promise<Array<{
    id: string; name: string; username: string; avatar?: string;
    isVerified: boolean; subscription_tier: string;
  }>> => {
    const response = await ApiClient.get(`/feed/users/${userId}/following`);
    return response.data;
  },

  removeFollower: async (userId: string): Promise<void> => {
    await ApiClient.delete(`/feed/users/${userId}/follower`);
  },

  muteUser: async (userId: string): Promise<void> => {
    await ApiClient.post(`/feed/users/${userId}/mute`);
  },

  unmuteUser: async (userId: string): Promise<void> => {
    await ApiClient.delete(`/feed/users/${userId}/mute`);
  },

  search: async (query: string): Promise<SearchResults> => {
    const response = await ApiClient.get<SearchResults>("/feed/search", {
      params: { q: query },
    });
    return response.data;
  },

  searchSuggestions: async (query: string): Promise<string[]> => {
    const response = await ApiClient.get<string[]>("/feed/search/suggestions", {
      params: { q: query },
    });
    return response.data;
  },

  searchUsers: async (query: string): Promise<FeedUser[]> => {
    const response = await ApiClient.get<FeedUser[]>("/feed/users/search", {
      params: { q: query },
    });
    return response.data;
  },

  getRelatedPosts: async (postId: string): Promise<RelatedPostsResult> => {
    const response = await ApiClient.get<RelatedPostsResult>(`/feed/posts/${postId}/related`);
    return response.data;
  },

  getOfficialRecipe: async (recipeId: string): Promise<OfficialRecipe> => {
    // Same endpoint + cache as recipesApi.getRecipeById.
    return getRecipeDetailCached(recipeId) as Promise<OfficialRecipe>;
  },

  discoverUsers: async (limit = 15): Promise<(SearchUser & { mutualCount: number; username: string; suggested: true })[]> => {
    const response = await ApiClient.get(`/feed/users/discover?limit=${limit}`);
    return response.data.map((u: any) => ({ ...u, score: 0, suggested: true as const }));
  },

  discoverPosts: async (limit = 10): Promise<SearchPost[]> => {
    const response = await ApiClient.get(`/feed/posts/discover?limit=${limit}`);
    return response.data;
  },

  /** Live newsfeed ads from the admin panel ([] on ad-free plans). */
  getFeedAds: async (): Promise<FeedAd[]> => {
    const response = await ApiClient.get<{ ads: FeedAd[] }>("/feed/ads");
    return response.data.ads ?? [];
  },

  /** Ad reporting: shown / tapped. Best-effort. */
  trackFeedAd: (adId: string, event: "impression" | "click") =>
    ApiClient.post(`/feed/ads/${adId}/${event}`).catch(() => {}),

  discoverHainRecipes: async (limit = 8): Promise<OfficialRecipe[]> => {
    const response = await ApiClient.get(`/feed/hain/discover?limit=${limit}`);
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

  getMyPosts: async (): Promise<FeedPost[]> => {
    const response = await ApiClient.get<FeedPost[]>("/feed/posts/my");
    return response.data;
  },

  getUserProfile: async (
    userId: string
  ): Promise<{ id: string; name: string; username?: string | null; bio?: string; avatar?: string; cover?: string | null; subscription_tier?: string | null }> => {
    const response = await ApiClient.get(`/feed/users/${userId}/profile`);
    return response.data;
  },

  getUserStats: async (
    userId: string
  ): Promise<{
    followersCount: number;
    followingCount: number;
    postsCount: number;
    isFollowing: boolean;
    followStatus: "none" | "pending" | "accepted";
    followsYou: boolean;
    isMuted: boolean;
  }> => {
    const response = await ApiClient.get(`/feed/users/${userId}/stats`);
    return response.data;
  },

  getUserPosts: async (userId: string): Promise<FeedPost[]> => {
    const response = await ApiClient.get<FeedPost[]>(`/feed/users/${userId}/posts`);
    return response.data;
  },

  updatePost: async (
    postId: string,
    data: {
      title?: string | null;
      description?: string | null;
      ingredients?: Ingredient[] | null;
      instructions?: string[] | null;
      image?: string | null;
      video?: string | null;
    }
  ): Promise<FeedPost> => {
    const response = await ApiClient.patch<FeedPost>(`/feed/posts/${postId}`, data);
    return response.data;
  },

  updatePostVisibility: async (
    postId: string,
    visibility: "public" | "followers" | "private"
  ): Promise<void> => {
    await ApiClient.patch(`/feed/posts/${postId}/visibility`, { visibility });
  },

  resubmitPost: async (
    postId: string,
    data: CreatePostData
  ): Promise<{ message: string; status: string }> => {
    const payload = {
      title:         data.title,
      description:   data.description,
      image:         data.image,
      video:         data.video,
      tags:          data.tags,
      ingredients:   data.ingredients,
      instructions:  data.instructions,
      stepImages:    data.stepImages,
      visibility:    data.visibility,
      post_type:     data.postType,
      cuisine:       data.cuisine,
      cooking_time:  data.cookingTime,
      servings:      data.servings,
      meal_type:     data.mealType,
      course_type:   data.course,
      food_category: data.foodCategory,
      allergens:     data.allergens,
      dietary_tags:  data.dietaryTags,
      moderationOverride: data.moderationOverride,
    };
    const response = await ApiClient.patch<{ message: string; status: string }>(
      `/feed/posts/${postId}/resubmit`,
      payload
    );
    return response.data;
  },

  blockUser: async (userId: string): Promise<void> => {
    await ApiClient.post(`/feed/users/${userId}/block`);
  },

  reportPost: async (postId: string, reason: ReportReason, reasonText?: string): Promise<void> => {
    await ApiClient.post(`/feed/posts/${postId}/report`, { reason, reason_text: reasonText || null });
  },

  reportUser: async (userId: string, reason: ReportReason, reasonText?: string): Promise<void> => {
    await ApiClient.post(`/feed/users/${userId}/report`, { reason, reason_text: reasonText || null });
  },
};

export interface HelpTicket {
  ticket_id: string;
  subject: string;
  description: string;
  category: string;
  status: "open" | "answered" | "closed";
  admin_reply: string | null;
  replied_at: string | null;
  created_at: string;
  updated_at: string | null;
}

export const helpApi = {
  createTicket: async (data: { subject: string; description: string; category?: string }): Promise<HelpTicket> => {
    const response = await ApiClient.post<HelpTicket>("/help", data);
    return response.data;
  },

  getMyTickets: async (): Promise<HelpTicket[]> => {
    const response = await ApiClient.get<HelpTicket[]>("/help");
    return response.data;
  },

  closeTicket: async (ticketId: string): Promise<void> => {
    await ApiClient.patch(`/help/${ticketId}/close`);
  },
};

export default feedApi;

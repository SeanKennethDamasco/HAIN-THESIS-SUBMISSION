import express from "express";
import { authMiddleware } from "../middleware/auth.js";
import { getDishWords } from "../utils/foodNames.js";
import { runFeedMigrations } from "../controllers/feedMigrations.js";
import {
  getFeed,
  markPostsSeen,
  createPost,
  checkPost,
  getMyPosts,
  getRecipeOptions,
  getPostById,
  resubmitPost,
  deletePost,
  editPost,
  updatePostVisibility,
  likePost,
  unlikePost,
  bookmarkPost,
  unbookmarkPost,
  reportPost,
  bookmarkRecipe,
  unbookmarkRecipe,
  getBookmarkedRecipes,
  reportRecipe,
  getBookmarks,
  discoverPosts,
  discoverHain,
  getRelatedPosts,
  getProfileStats,
  getProfilePosts,
  search,
  searchSuggestions,
  searchUsers,
} from "../controllers/postController.js";
import {
  getComments,
  getCommentStatus,
  addComment,
  likeComment,
  unlikeComment,
  deleteComment,
  editComment,
  getReplies,
  addReply,
  reportComment,
} from "../controllers/commentController.js";
import {
  blockUser,
  reportUser,
  getFollowers,
  discoverUsers,
  getFollowing,
  getSuggestedUsers,
  followUser,
  acceptFollow,
  declineFollow,
  unfollowUser,
  getUserFollowers,
  getUserFollowing,
  getFollowingList,
  removeFollower,
  muteUser,
  unmuteUser,
  getNotifications,
  getUnreadCount,
  markAllRead,
  markRead,
  markUnread,
  registerPushToken,
  deleteNotification,
  getUserProfile,
  getUserStats,
  getUserPosts,
} from "../controllers/followController.js";

// Run migrations fire-and-forget on module load
runFeedMigrations().catch((err) => console.error("Feed migrations error:", err));

const router = express.Router();

router.get("/", authMiddleware, getFeed);
router.post("/seen", authMiddleware, markPostsSeen);
router.post("/posts", authMiddleware, createPost);
router.post("/posts/check", authMiddleware, checkPost);
router.get("/posts/my", authMiddleware, getMyPosts);
router.get("/posts/recipe-options", authMiddleware, getRecipeOptions);
// Dish + food words the app checks a recipe title against as it's typed
// (the same list createPost checks). Same for everyone; the app caches it.
router.get("/dish-words", authMiddleware, async (req, res) => {
  const words = await getDishWords();
  if (!words) return res.status(503).json({ error: "Dish list is unavailable right now." });
  res.json({ words: [...words].sort() });
});
router.get("/posts/:id", authMiddleware, getPostById);
router.patch("/posts/:id/resubmit", authMiddleware, resubmitPost);
router.delete("/posts/:id", authMiddleware, deletePost);
router.patch("/posts/:id", authMiddleware, editPost);
router.patch("/posts/:id/visibility", authMiddleware, updatePostVisibility);
router.post("/users/:id/block", authMiddleware, blockUser);
router.post("/users/:id/report", authMiddleware, reportUser);
router.post("/posts/:id/like", authMiddleware, likePost);
router.delete("/posts/:id/like", authMiddleware, unlikePost);
router.post("/posts/:id/bookmark", authMiddleware, bookmarkPost);
router.post("/posts/:id/report", authMiddleware, reportPost);
router.delete("/posts/:id/bookmark", authMiddleware, unbookmarkPost);
router.get("/recipes/bookmarked", authMiddleware, getBookmarkedRecipes);
router.post("/recipes/:id/bookmark", authMiddleware, bookmarkRecipe);
router.delete("/recipes/:id/bookmark", authMiddleware, unbookmarkRecipe);
router.post("/recipes/:id/report", authMiddleware, reportRecipe);
router.get("/posts/:id/comments", authMiddleware, getComments);
router.get("/posts/:postId/comments/:commentId/status", authMiddleware, getCommentStatus);
router.post("/posts/:id/comments", authMiddleware, addComment);
router.post("/posts/:postId/comments/:commentId/like", authMiddleware, likeComment);
router.delete("/posts/:postId/comments/:commentId/like", authMiddleware, unlikeComment);
router.delete("/posts/:postId/comments/:commentId", authMiddleware, deleteComment);
router.patch("/posts/:postId/comments/:commentId", authMiddleware, editComment);
router.get("/posts/:postId/comments/:commentId/replies", authMiddleware, getReplies);
router.post("/posts/:postId/comments/:commentId/replies", authMiddleware, addReply);
router.post("/posts/:postId/comments/:commentId/report", authMiddleware, reportComment);
router.get("/bookmarks", authMiddleware, getBookmarks);
router.get("/users/followers", authMiddleware, getFollowers);
router.get("/posts/discover", authMiddleware, discoverPosts);
router.get("/hain/discover", authMiddleware, discoverHain);
router.get("/users/discover", authMiddleware, discoverUsers);
router.get("/users/following", authMiddleware, getFollowing);
router.get("/users/suggested", authMiddleware, getSuggestedUsers);
router.get("/search/suggestions", authMiddleware, searchSuggestions);
router.get("/search", authMiddleware, search);
router.get("/users/search", authMiddleware, searchUsers);
router.get("/posts/:id/related", authMiddleware, getRelatedPosts);
router.get("/profile/stats", authMiddleware, getProfileStats);
router.get("/profile/posts", authMiddleware, getProfilePosts);
router.post("/users/:id/follow", authMiddleware, followUser);
router.post("/users/:id/follow/accept", authMiddleware, acceptFollow);
router.delete("/users/:id/follow/decline", authMiddleware, declineFollow);
router.delete("/users/:id/follow", authMiddleware, unfollowUser);
router.get("/users/:id/followers", authMiddleware, getUserFollowers);
router.get("/users/:id/following", authMiddleware, getUserFollowing);
router.get("/users/following/list", authMiddleware, getFollowingList);
router.delete("/users/:id/follower", authMiddleware, removeFollower);
router.post("/users/:id/mute", authMiddleware, muteUser);
router.delete("/users/:id/mute", authMiddleware, unmuteUser);
router.get("/notifications", authMiddleware, getNotifications);
router.get("/notifications/unread-count", authMiddleware, getUnreadCount);
router.patch("/notifications/read-all", authMiddleware, markAllRead);
router.patch("/notifications/:id/read", authMiddleware, markRead);
router.patch("/notifications/:id/unread", authMiddleware, markUnread);
router.post("/notifications/push-token", authMiddleware, registerPushToken);
router.delete("/notifications/:id", authMiddleware, deleteNotification);
router.get("/users/:id/profile", authMiddleware, getUserProfile);
router.get("/users/:id/stats", authMiddleware, getUserStats);
router.get("/users/:id/posts", authMiddleware, getUserPosts);

export default router;

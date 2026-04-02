import express from "express";
import { query } from "../../db.js";
import { authMiddleware } from "../middleware/auth.js";

const router = express.Router();

/**
 * GET /feed
 * Get feed posts - only from users the current user follows
 * Optimized for low latency
 */
router.get("/", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.user_id;
    const { limit = 20, offset = 0 } = req.query;

    const result = await query(
      `
      SELECT
        p.id,
        p.title,
        p.description,
        p.image_url,
        p.video_url,
        p.tags,
        p.ingredients,
        p.instructions,
        p.likes_count,
        p.comments_count,
        p.created_at,
        u.user_id,
        u.username,
        u.first_name,
        u.last_name,
        u.profile_image_url,
        COALESCE(u.is_verified, FALSE) as is_verified,
        EXISTS(SELECT 1 FROM post_likes pl WHERE pl.post_id = p.id AND pl.user_id = $1) as is_liked,
        EXISTS(SELECT 1 FROM post_bookmarks pb WHERE pb.post_id = p.id AND pb.user_id = $1) as is_bookmarked,
        TRUE as is_following
      FROM posts p
      JOIN users u ON p.user_id = u.user_id
      WHERE p.is_active = TRUE
        AND (
          p.user_id = $1
          OR EXISTS(SELECT 1 FROM user_followers uf WHERE uf.follower_id = $1 AND uf.following_id = p.user_id)
        )
      ORDER BY RANDOM()
      LIMIT $2 OFFSET $3
      `,
      [userId, parseInt(limit), parseInt(offset)]
    );

    const posts = result.rows.map((row) => ({
      id: row.id,
      title: row.title,
      description: row.description,
      image: row.image_url,
      video: row.video_url,
      tags: row.tags || [],
      ingredients: row.ingredients || [],
      instructions: row.instructions || [],
      likesCount: row.likes_count,
      commentsCount: row.comments_count,
      isLiked: row.is_liked,
      isBookmarked: row.is_bookmarked,
      createdAt: row.created_at,
      user: {
        id: row.user_id,
        name: [row.first_name, row.last_name].filter(Boolean).join(" ") || row.username,
        avatar: row.profile_image_url,
        isVerified: row.is_verified,
        isFollowing: row.is_following,
      },
    }));

    return res.json(posts);
  } catch (err) {
    console.error("Get feed error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * POST /feed/posts
 * Create a new post
 */
router.post("/posts", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.user_id;
    const { title, description, image, video, tags, ingredients, instructions } = req.body;

    if (!title) {
      return res.status(400).json({ error: "Title is required." });
    }

    const result = await query(
      `
      INSERT INTO posts (user_id, title, description, image_url, video_url, tags, ingredients, instructions)
      VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)
      RETURNING id, title, description, image_url, video_url, tags, ingredients, instructions, likes_count, comments_count, created_at
      `,
      [
        userId,
        title,
        description || null,
        image || null,
        video || null,
        tags || [],
        JSON.stringify(ingredients || []),
        instructions || [],
      ]
    );

    const post = result.rows[0];

    const userResult = await query(
      `SELECT user_id, username, first_name, last_name, profile_image_url, is_verified
       FROM users WHERE user_id = $1`,
      [userId]
    );
    const user = userResult.rows[0];

    return res.status(201).json({
      id: post.id,
      title: post.title,
      description: post.description,
      image: post.image_url,
      video: post.video_url,
      tags: post.tags || [],
      ingredients: post.ingredients || [],
      instructions: post.instructions || [],
      likesCount: post.likes_count,
      commentsCount: post.comments_count,
      isLiked: false,
      isBookmarked: false,
      createdAt: post.created_at,
      user: {
        id: user.user_id,
        name: [user.first_name, user.last_name].filter(Boolean).join(" ") || user.username,
        avatar: user.profile_image_url,
        isVerified: user.is_verified || false,
        isFollowing: false,
      },
    });
  } catch (err) {
    console.error("Create post error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * DELETE /feed/posts/:id
 */
router.delete("/posts/:id", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.user_id;
    const postId = req.params.id;

    const result = await query(
      `DELETE FROM posts WHERE id = $1 AND user_id = $2 RETURNING id`,
      [postId, userId]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: "Post not found or not authorized." });
    }

    return res.json({ message: "Post deleted." });
  } catch (err) {
    console.error("Delete post error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * POST /feed/posts/:id/like
 */
router.post("/posts/:id/like", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.user_id;
    const postId = req.params.id;

    await query(
      `INSERT INTO post_likes (post_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [postId, userId]
    );

    return res.json({ message: "Post liked." });
  } catch (err) {
    console.error("Like post error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * DELETE /feed/posts/:id/like
 */
router.delete("/posts/:id/like", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.user_id;
    const postId = req.params.id;

    await query(
      `DELETE FROM post_likes WHERE post_id = $1 AND user_id = $2`,
      [postId, userId]
    );

    return res.json({ message: "Post unliked." });
  } catch (err) {
    console.error("Unlike post error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * POST /feed/posts/:id/bookmark
 */
router.post("/posts/:id/bookmark", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.user_id;
    const postId = req.params.id;

    await query(
      `INSERT INTO post_bookmarks (post_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [postId, userId]
    );

    return res.json({ message: "Post bookmarked." });
  } catch (err) {
    console.error("Bookmark post error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * DELETE /feed/posts/:id/bookmark
 */
router.delete("/posts/:id/bookmark", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.user_id;
    const postId = req.params.id;

    await query(
      `DELETE FROM post_bookmarks WHERE post_id = $1 AND user_id = $2`,
      [postId, userId]
    );

    return res.json({ message: "Bookmark removed." });
  } catch (err) {
    console.error("Remove bookmark error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * GET /feed/posts/:id/comments
 */
router.get("/posts/:id/comments", authMiddleware, async (req, res) => {
  // Disable caching for comments
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');

  try {
    const userId = req.user.user_id;
    const postId = req.params.id;

    // Check if comment_likes table exists
    let hasCommentLikes = true;
    try {
      await query(`SELECT 1 FROM comment_likes LIMIT 1`);
    } catch {
      hasCommentLikes = false;
    }

    const likesCountQuery = hasCommentLikes
      ? `COALESCE((SELECT COUNT(*) FROM comment_likes cl WHERE cl.comment_id = c.id), 0)`
      : `0`;
    const isLikedQuery = hasCommentLikes
      ? `EXISTS(SELECT 1 FROM comment_likes cl WHERE cl.comment_id = c.id AND cl.user_id = $1)`
      : `FALSE`;

    const result = await query(
      `
      SELECT
        c.id,
        c.content,
        c.created_at,
        u.user_id,
        u.username,
        u.first_name,
        u.last_name,
        u.profile_image_url,
        COALESCE(u.is_verified, FALSE) as is_verified,
        ${likesCountQuery} as likes_count,
        ${isLikedQuery} as is_liked
      FROM post_comments c
      JOIN users u ON c.user_id = u.user_id
      WHERE c.post_id = $2 AND COALESCE(c.is_active, TRUE) = TRUE
      ORDER BY c.created_at ASC
      `,
      [userId, postId]
    );

    const comments = result.rows.map((row) => ({
      id: row.id,
      postId: postId,
      content: row.content,
      likesCount: parseInt(row.likes_count) || 0,
      isLiked: row.is_liked,
      createdAt: row.created_at,
      user: {
        id: row.user_id,
        name: row.first_name + (row.last_name ? ` ${row.last_name}` : ""),
        avatar: row.profile_image_url,
        isVerified: row.is_verified,
        isFollowing: false,
      },
    }));

    return res.json(comments);
  } catch (err) {
    console.error("Get comments error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * POST /feed/posts/:id/comments
 */
router.post("/posts/:id/comments", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.user_id;
    const postId = req.params.id;
    const { content } = req.body;

    if (!content || !content.trim()) {
      return res.status(400).json({ error: "Comment content is required." });
    }

    const result = await query(
      `
      INSERT INTO post_comments (post_id, user_id, content)
      VALUES ($1, $2, $3)
      RETURNING id, content, created_at
      `,
      [postId, userId, content.trim()]
    );

    const comment = result.rows[0];

    const userResult = await query(
      `SELECT user_id, first_name, last_name, profile_image_url, is_verified
       FROM users WHERE user_id = $1`,
      [userId]
    );
    const user = userResult.rows[0];

    return res.status(201).json({
      id: comment.id,
      postId: postId,
      content: comment.content,
      likesCount: 0,
      isLiked: false,
      createdAt: comment.created_at,
      user: {
        id: user.user_id,
        name: user.first_name + (user.last_name ? ` ${user.last_name}` : ""),
        avatar: user.profile_image_url,
        isVerified: user.is_verified || false,
        isFollowing: false,
      },
    });
  } catch (err) {
    console.error("Add comment error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * POST /feed/posts/:postId/comments/:commentId/like
 */
router.post("/posts/:postId/comments/:commentId/like", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.user_id;
    const { commentId } = req.params;

    try {
      await query(
        `INSERT INTO comment_likes (comment_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
        [commentId, userId]
      );
    } catch {
      // Table might not exist yet - silently ignore
    }

    return res.json({ message: "Comment liked." });
  } catch (err) {
    console.error("Like comment error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * DELETE /feed/posts/:postId/comments/:commentId/like
 */
router.delete("/posts/:postId/comments/:commentId/like", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.user_id;
    const { commentId } = req.params;

    try {
      await query(
        `DELETE FROM comment_likes WHERE comment_id = $1 AND user_id = $2`,
        [commentId, userId]
      );
    } catch {
      // Table might not exist yet - silently ignore
    }

    return res.json({ message: "Comment unliked." });
  } catch (err) {
    console.error("Unlike comment error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * GET /feed/bookmarks
 */
router.get("/bookmarks", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.user_id;

    const result = await query(
      `
      SELECT
        p.id,
        p.title,
        p.description,
        p.image_url,
        p.tags,
        p.likes_count,
        p.comments_count,
        p.created_at,
        u.user_id,
        u.first_name,
        u.last_name,
        u.profile_image_url,
        COALESCE(u.is_verified, FALSE) as is_verified,
        EXISTS(SELECT 1 FROM post_likes pl WHERE pl.post_id = p.id AND pl.user_id = $1) as is_liked,
        TRUE as is_bookmarked,
        EXISTS(SELECT 1 FROM user_followers uf WHERE uf.follower_id = $1 AND uf.following_id = u.user_id) as is_following
      FROM posts p
      JOIN users u ON p.user_id = u.user_id
      JOIN post_bookmarks pb ON pb.post_id = p.id AND pb.user_id = $1
      WHERE p.is_active = TRUE
      ORDER BY pb.created_at DESC
      `,
      [userId]
    );

    const posts = result.rows.map((row) => ({
      id: row.id,
      title: row.title,
      description: row.description,
      image: row.image_url,
      tags: row.tags || [],
      likesCount: row.likes_count,
      commentsCount: row.comments_count,
      isLiked: row.is_liked,
      isBookmarked: true,
      createdAt: row.created_at,
      user: {
        id: row.user_id,
        name: row.first_name + (row.last_name ? ` ${row.last_name}` : ""),
        avatar: row.profile_image_url,
        isVerified: row.is_verified,
        isFollowing: row.is_following,
      },
    }));

    return res.json(posts);
  } catch (err) {
    console.error("Get bookmarks error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * GET /feed/users/following
 * Get users the current user is following (for stories/status display)
 */
router.get("/users/following", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.user_id;

    const result = await query(
      `
      SELECT
        u.user_id,
        u.username,
        u.first_name,
        u.last_name,
        u.profile_image_url,
        COALESCE(u.is_verified, FALSE) as is_verified,
        TRUE as is_following
      FROM users u
      JOIN user_followers uf ON uf.following_id = u.user_id
      WHERE uf.follower_id = $1
        AND u.is_active = TRUE
        AND u.deleted_at IS NULL
      ORDER BY RANDOM()
      LIMIT 20
      `,
      [userId]
    );

    const users = result.rows.map((row) => ({
      id: row.user_id,
      name: row.first_name || row.username,
      fullName: row.first_name + (row.last_name ? ` ${row.last_name}` : ""),
      avatar: row.profile_image_url,
      isVerified: row.is_verified,
      isFollowing: true,
    }));

    return res.json(users);
  } catch (err) {
    console.error("Get following users error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * GET /feed/users/suggested
 * Get users who the current user doesn't follow yet
 */
router.get("/users/suggested", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.user_id;

    const result = await query(
      `
      SELECT
        u.user_id,
        u.username,
        u.first_name,
        u.last_name,
        u.profile_image_url,
        COALESCE(u.is_verified, FALSE) as is_verified,
        FALSE as is_following
      FROM users u
      WHERE u.user_id != $1
        AND u.is_active = TRUE
        AND u.deleted_at IS NULL
        AND NOT EXISTS(SELECT 1 FROM user_followers uf WHERE uf.follower_id = $1 AND uf.following_id = u.user_id)
      ORDER BY u.created_at DESC
      LIMIT 10
      `,
      [userId]
    );

    const users = result.rows.map((row) => ({
      id: row.user_id,
      name: row.first_name + (row.last_name ? ` ${row.last_name}` : ""),
      avatar: row.profile_image_url,
      isVerified: row.is_verified,
      isFollowing: false,
    }));

    return res.json(users);
  } catch (err) {
    console.error("Get suggested users error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * GET /feed/users/search
 * Search users by name or username
 */
router.get("/users/search", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.user_id;
    const { q } = req.query;

    if (!q || q.trim().length < 2) {
      return res.json([]);
    }

    const searchTerm = `%${q.trim().toLowerCase()}%`;

    const result = await query(
      `
      SELECT
        u.user_id,
        u.username,
        u.first_name,
        u.last_name,
        u.profile_image_url,
        COALESCE(u.is_verified, FALSE) as is_verified,
        EXISTS(SELECT 1 FROM user_followers uf WHERE uf.follower_id = $1 AND uf.following_id = u.user_id) as is_following
      FROM users u
      WHERE u.user_id != $1
        AND u.is_active = TRUE
        AND u.deleted_at IS NULL
        AND (
          LOWER(u.first_name) LIKE $2
          OR LOWER(u.last_name) LIKE $2
          OR LOWER(u.username) LIKE $2
          OR LOWER(CONCAT(u.first_name, ' ', u.last_name)) LIKE $2
        )
      ORDER BY
        CASE WHEN LOWER(u.first_name) LIKE $2 THEN 0 ELSE 1 END,
        u.first_name
      LIMIT 20
      `,
      [userId, searchTerm]
    );

    const users = result.rows.map((row) => ({
      id: row.user_id,
      name: row.first_name + (row.last_name ? ` ${row.last_name}` : ""),
      avatar: row.profile_image_url,
      isVerified: row.is_verified,
      isFollowing: row.is_following,
    }));

    return res.json(users);
  } catch (err) {
    console.error("Search users error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * GET /feed/profile/stats
 * Get current user's profile stats (followers, following, posts count)
 */
router.get("/profile/stats", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.user_id;

    const result = await query(
      `
      SELECT
        (SELECT COUNT(*) FROM user_followers WHERE following_id = $1) as followers_count,
        (SELECT COUNT(*) FROM user_followers WHERE follower_id = $1) as following_count,
        (SELECT COUNT(*) FROM posts WHERE user_id = $1 AND is_active = TRUE) as posts_count
      `,
      [userId]
    );

    const stats = result.rows[0];

    return res.json({
      followersCount: parseInt(stats.followers_count),
      followingCount: parseInt(stats.following_count),
      postsCount: parseInt(stats.posts_count),
    });
  } catch (err) {
    console.error("Get profile stats error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * GET /feed/profile/posts
 * Get current user's posts
 */
router.get("/profile/posts", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.user_id;

    const result = await query(
      `
      SELECT
        p.id,
        p.title,
        p.description,
        p.image_url,
        p.tags,
        p.likes_count,
        p.comments_count,
        p.created_at,
        u.user_id,
        u.username,
        u.first_name,
        u.last_name,
        u.profile_image_url,
        COALESCE(u.is_verified, FALSE) as is_verified,
        EXISTS(SELECT 1 FROM post_likes pl WHERE pl.post_id = p.id AND pl.user_id = $1) as is_liked,
        EXISTS(SELECT 1 FROM post_bookmarks pb WHERE pb.post_id = p.id AND pb.user_id = $1) as is_bookmarked
      FROM posts p
      JOIN users u ON p.user_id = u.user_id
      WHERE p.user_id = $1 AND p.is_active = TRUE
      ORDER BY p.created_at DESC
      `,
      [userId]
    );

    const posts = result.rows.map((row) => ({
      id: row.id,
      title: row.title,
      description: row.description,
      image: row.image_url,
      tags: row.tags || [],
      likesCount: row.likes_count,
      commentsCount: row.comments_count,
      isLiked: row.is_liked,
      isBookmarked: row.is_bookmarked,
      createdAt: row.created_at,
      user: {
        id: row.user_id,
        name: row.first_name + (row.last_name ? ` ${row.last_name}` : ""),
        avatar: row.profile_image_url,
        isVerified: row.is_verified,
        isFollowing: false,
      },
    }));

    return res.json(posts);
  } catch (err) {
    console.error("Get profile posts error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * POST /feed/users/:id/follow
 */
router.post("/users/:id/follow", authMiddleware, async (req, res) => {
  try {
    const followerId = req.user.user_id;
    const followingId = req.params.id;

    if (followerId === followingId) {
      return res.status(400).json({ error: "Cannot follow yourself." });
    }

    await query(
      `INSERT INTO user_followers (follower_id, following_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [followerId, followingId]
    );

    return res.json({ message: "User followed." });
  } catch (err) {
    console.error("Follow user error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * DELETE /feed/users/:id/follow
 */
router.delete("/users/:id/follow", authMiddleware, async (req, res) => {
  try {
    const followerId = req.user.user_id;
    const followingId = req.params.id;

    await query(
      `DELETE FROM user_followers WHERE follower_id = $1 AND following_id = $2`,
      [followerId, followingId]
    );

    return res.json({ message: "User unfollowed." });
  } catch (err) {
    console.error("Unfollow user error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

export default router;

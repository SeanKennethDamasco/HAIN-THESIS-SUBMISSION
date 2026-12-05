import pool, { query } from "../../db.js";
import { NotificationType, createNotification } from "../services/notificationService.js";
import {
  toPhISO,
  syncTopLevelCommentsCount,
  normalizeDisplayName,
  previewText,
  stripLeadingMention,
  scheduleCommentLikeNotification,
  cancelCommentLikeNotification,
} from "./feedHelpers.js";

/**
 * GET /feed/posts/:id/comments
 */
export const getComments = async (req, res) => {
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
        c.media_url,
        c.media_type,
        TO_CHAR(c.created_at AT TIME ZONE 'Asia/Manila', 'YYYY-MM-DD"T"HH24:MI:SS+08:00') AS created_at,
        TO_CHAR(c.edited_at AT TIME ZONE 'Asia/Manila', 'YYYY-MM-DD"T"HH24:MI:SS+08:00') AS edited_at,
        c.parent_comment_id,
        COALESCE(c.replies_count, 0) as replies_count,
        u.user_id,
        u.username,
        u.display_name,
        u.first_name,
        u.last_name,
        u.profile_image_url,
        COALESCE(u.is_verified, FALSE) as is_verified,
        COALESCE(u.subscription_tier, 'free') as subscription_tier,
        ${likesCountQuery} as likes_count,
        ${isLikedQuery} as is_liked,
        EXISTS(
          SELECT 1 FROM reports r
          WHERE r.report_type = 'comment'
            AND r.target_id::text = c.id::text
            AND r.reporter_user_id = $1
        ) as is_reported_by_me
      FROM post_comments c
      JOIN users u ON c.user_id = u.user_id
      WHERE c.post_id = $2 AND COALESCE(c.is_active, TRUE) = TRUE AND c.parent_comment_id IS NULL
      ORDER BY c.created_at ASC
      `,
      [userId, postId]
    );

    const comments = result.rows.map((row) => ({
      id: row.id,
      postId: postId,
      parentCommentId: row.parent_comment_id ?? null,
      content: row.content,
      mediaUrl: row.media_url || null,
      mediaType: row.media_type || null,
      likesCount: parseInt(row.likes_count) || 0,
      isLiked: row.is_liked,
      repliesCount: parseInt(row.replies_count) || 0,
      isEdited: !!row.edited_at,
      editedAt: row.edited_at ?? null,
      isReportedByMe: row.is_reported_by_me === true,
      createdAt: row.created_at,
      user: {
        id: row.user_id,
        name: row.display_name || "Someone",
        avatar: row.profile_image_url,
        isVerified: row.is_verified,
        isPremium: row.subscription_tier === 'premium',
        subscription_tier: row.subscription_tier || 'free',
        isFollowing: false,
        followStatus: 'none',
      },
    }));

    return res.json(comments);
  } catch (err) {
    console.error("Get comments error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
};

/**
 * GET /feed/posts/:postId/comments/:commentId/status
 * Resolve a notification target against the latest comment state.
 */
export const getCommentStatus = async (req, res) => {
  try {
    const { postId, commentId } = req.params;
    const result = await query(
      `WITH RECURSIVE ancestors AS (
         SELECT id, parent_comment_id, is_active, 0 AS depth
         FROM post_comments
         WHERE id = $1 AND post_id = $2
         UNION ALL
         SELECT parent.id, parent.parent_comment_id, parent.is_active, child.depth + 1
         FROM post_comments parent
         JOIN ancestors child ON child.parent_comment_id = parent.id
         WHERE parent.post_id = $2
       )
       SELECT
         target.id,
         COALESCE(
           (SELECT id FROM ancestors WHERE parent_comment_id IS NULL ORDER BY depth DESC LIMIT 1),
           target.parent_comment_id,
           target.id
         ) AS root_comment_id,
         COALESCE(target.is_active, TRUE) AS is_active,
         COALESCE(BOOL_AND(COALESCE(ancestors.is_active, TRUE)), TRUE) AS ancestors_active,
         ARRAY_REMOVE(ARRAY_AGG(ancestors.id ORDER BY ancestors.depth DESC), NULL) AS ancestor_ids
       FROM post_comments target
       LEFT JOIN ancestors ON TRUE
       WHERE target.id = $1 AND target.post_id = $2
       GROUP BY target.id, target.parent_comment_id, target.is_active`,
      [commentId, postId]
    );

    if (result.rowCount === 0) {
      return res.json({ exists: false, isActive: false, parentCommentId: null, ancestorIds: [] });
    }

    const row = result.rows[0];
    return res.json({
      exists: true,
      isActive: !!row.is_active && !!row.ancestors_active,
      parentCommentId: row.root_comment_id ?? null,
      ancestorIds: row.ancestor_ids || [],
    });
  } catch (err) {
    console.error("Get comment status error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
};

/**
 * POST /feed/posts/:id/comments
 */
export const addComment = async (req, res) => {
  const userId = req.user.user_id;
  const postId = req.params.id;
  const { content, mediaUrl, mediaType } = req.body;

  if ((!content || !content.trim()) && !mediaUrl) {
    return res.status(400).json({ error: "Comment content or media is required." });
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const normalizedParentId = typeof req.body.parentCommentId === "string" && req.body.parentCommentId.trim()
      ? req.body.parentCommentId.trim()
      : null;

    if (normalizedParentId) {
      const parentResult = await client.query(
        `SELECT pc.user_id AS parent_user_id, p.post_type
         FROM post_comments pc
         JOIN posts p ON p.id = pc.post_id
         WHERE pc.id = $1 AND pc.post_id = $2`,
        [normalizedParentId, postId]
      );

      const rootResult = await client.query(
        `WITH RECURSIVE ancestors AS (
           SELECT id, parent_comment_id, 0 AS depth
           FROM post_comments
           WHERE id = $1 AND post_id = $2
           UNION ALL
           SELECT parent.id, parent.parent_comment_id, child.depth + 1
           FROM post_comments parent
           JOIN ancestors child ON child.parent_comment_id = parent.id
           WHERE parent.post_id = $2
        )
        SELECT id
        FROM ancestors
        WHERE parent_comment_id IS NULL
        ORDER BY depth DESC
        LIMIT 1`,
        [normalizedParentId, postId]
      );
      const rootCommentId = rootResult.rows[0]?.id || normalizedParentId;

      const insertResult = await client.query(
        `INSERT INTO post_comments (post_id, user_id, content, parent_comment_id, media_url, media_type)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, content, media_url, media_type, created_at`,
        [postId, userId, (content || "").trim(), rootCommentId, mediaUrl || null, mediaType || null]
      );
      const reply = insertResult.rows[0];
      console.info("[comments.reply] inserted", {
        route: "POST /posts/:id/comments",
        postId,
        commentId: normalizedParentId,
        rootCommentId,
        replyId: reply.id,
      });

      const userResult = await client.query(
        `SELECT user_id, username, display_name, first_name, last_name, profile_image_url, is_verified, COALESCE(subscription_tier, 'free') AS subscription_tier FROM users WHERE user_id = $1`,
        [userId]
      );

      let parentRepliesCount = 0;
      if (normalizedParentId !== rootCommentId) {
        try {
          const parentCountResult = await client.query(
            `UPDATE post_comments SET replies_count = COALESCE(replies_count, 0) + 1
             WHERE id = $1 RETURNING replies_count`,
            [normalizedParentId]
          );
          parentRepliesCount = parseInt(parentCountResult.rows[0]?.replies_count) || 0;
        } catch (parentCountErr) {
          console.error("Parent reply count update error:", parentCountErr);
        }
      }

      let repliesCount = 0;
      try {
        const countResult = await client.query(
          `UPDATE post_comments SET replies_count = COALESCE(replies_count, 0) + 1
           WHERE id = $1 RETURNING replies_count`,
          [rootCommentId]
        );
        repliesCount = parseInt(countResult.rows[0]?.replies_count) || 0;
      } catch (countErr) {
        console.error("Reply count update error:", countErr);
      }

      await client.query("COMMIT");

      const user = userResult.rows[0];
      const parentComment = parentResult.rows[0] || null;
      const senderName = normalizeDisplayName(user);
      const replyPreview = previewText(stripLeadingMention(reply.content));

      if (parentComment?.parent_user_id && parentComment.parent_user_id !== userId) {
        createNotification({
          userId: parentComment.parent_user_id,
          type: NotificationType.COMMENT_REPLY,
          title: "New Reply",
          message: `${senderName} replied to your comment: "${replyPreview}"`,
          senderId: userId,
          data: {
          post_id: postId,
          post_type: parentComment.post_type || "standard",
          comment_id: reply.id,
          parent_comment_id: rootCommentId,
          sender_id: userId,
          sender_name: senderName,
          sender_avatar: user?.profile_image_url || null,
          comment_preview: replyPreview,
          comment_kind: "reply",
          },
        }).catch((notifErr) => console.error("Reply notification error:", notifErr));
      }

      return res.status(201).json({
        reply: {
          id: reply.id,
          postId,
          parentCommentId: rootCommentId,
          content: reply.content,
          likesCount: 0,
          isLiked: false,
          repliesCount: 0,
          isEdited: false,
          editedAt: null,
          createdAt: toPhISO(reply.created_at),
          user: user ? {
            id: user.user_id,
            name: user.display_name || "Someone",
            avatar: user.profile_image_url,
            isVerified: user.is_verified || false,
            isPremium: user.subscription_tier === 'premium',
            subscription_tier: user.subscription_tier || 'free',
            isFollowing: false,
            followStatus: "none",
          } : {
            id: userId,
            name: "User",
            avatar: null,
            isVerified: false,
            isPremium: false,
            subscription_tier: 'free',
            isFollowing: false,
            followStatus: "none",
          },
        },
        repliesCount,
        parentRepliesCount,
      });
    }

    const insertResult = await client.query(
      `INSERT INTO post_comments (post_id, user_id, content, media_url, media_type)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, content, media_url, media_type, created_at`,
      [postId, userId, (content || "").trim(), mediaUrl || null, mediaType || null]
    );
    const comment = insertResult.rows[0];

    const [userResult, postResult] = await Promise.all([
      client.query(
        `SELECT user_id, username, display_name, first_name, last_name, profile_image_url, is_verified, COALESCE(subscription_tier, 'free') AS subscription_tier FROM users WHERE user_id = $1`,
        [userId]
      ),
      client.query(`SELECT user_id, title, post_type FROM posts WHERE id = $1`, [postId]),
    ]);

    await client.query("COMMIT");

    const user = userResult.rows[0];
    const postOwner = postResult.rows[0];
    let commentsCount = 0;
    try {
      commentsCount = await syncTopLevelCommentsCount(pool, postId);
    } catch (countErr) {
      console.error("Comment count sync error:", countErr);
      commentsCount = 0;
    }

    // Notify post owner — fire-and-forget
    if (user && postOwner && postOwner.user_id !== userId) {
      const senderName = normalizeDisplayName(user);
      const commentPreview = previewText(comment.content);
      createNotification({
        userId: postOwner.user_id,
        type: NotificationType.COMMENT_POST,
        title: "New Comment",
        message: `${senderName} commented on your post: "${commentPreview}"`,
        senderId: userId,
        data: {
          post_id: postId,
          post_type: postOwner.post_type || "standard",
          comment_id: comment.id,
          sender_id: userId,
          sender_name: senderName,
          sender_avatar: user.profile_image_url || null,
          comment_preview: commentPreview,
          comment_kind: "comment",
        },
      }).catch((notifErr) => console.error("Comment notification error:", notifErr));
    }

    return res.status(201).json({
      comment: {
        id: comment.id,
        postId,
        parentCommentId: null,
        content: comment.content,
        mediaUrl: comment.media_url || null,
        mediaType: comment.media_type || null,
        likesCount: 0,
        isLiked: false,
        repliesCount: 0,
        isEdited: false,
        editedAt: null,
        createdAt: toPhISO(comment.created_at),
        user: user ? {
          id: user.user_id,
          name: user.display_name || "Someone",
          avatar: user.profile_image_url,
          isVerified: user.is_verified || false,
          isPremium: user.subscription_tier === 'premium',
          subscription_tier: user.subscription_tier || 'free',
          isFollowing: false,
          followStatus: "none",
        } : {
          id: userId,
          name: "User",
          avatar: null,
          isVerified: false,
          isPremium: false,
          subscription_tier: 'free',
          isFollowing: false,
          followStatus: "none",
        },
      },
      commentsCount,
    });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("Add comment error:", err);
    return res.status(500).json({ error: "Internal server error." });
  } finally {
    client.release();
  }
};

/**
 * POST /feed/posts/:postId/comments/:commentId/like
 */
export const likeComment = async (req, res) => {
  try {
    const userId = req.user.user_id;
    const { postId, commentId } = req.params;

    const insertResult = await query(
      `INSERT INTO comment_likes (comment_id, user_id)
       SELECT $1, $2
       WHERE EXISTS (
         SELECT 1 FROM post_comments
         WHERE id = $1 AND post_id = $3 AND COALESCE(is_active, TRUE) = TRUE
       )
       ON CONFLICT DO NOTHING`,
      [commentId, userId, postId]
    );
    if (insertResult.rowCount > 0) {
      scheduleCommentLikeNotification({ postId, commentId, likerId: userId });
    }

    return res.json({ message: "Comment liked." });
  } catch (err) {
    console.error("Like comment error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
};

/**
 * DELETE /feed/posts/:postId/comments/:commentId/like
 */
export const unlikeComment = async (req, res) => {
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
    cancelCommentLikeNotification({ commentId, likerId: userId });

    return res.json({ message: "Comment unliked." });
  } catch (err) {
    console.error("Unlike comment error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
};

/**
 * DELETE /feed/posts/:postId/comments/:commentId
 * Soft-delete a comment or reply. Owner only.
 * Descendant replies are also treated as inactive.
 */
export const deleteComment = async (req, res) => {
  const userId = req.user.user_id;
  const { postId, commentId } = req.params;

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const readResult = await client.query(
      `SELECT id, parent_comment_id FROM post_comments
       WHERE id = $1 AND post_id = $2 AND user_id = $3 AND COALESCE(is_active, TRUE) = TRUE`,
      [commentId, postId, userId]
    );

    if (readResult.rowCount === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "Comment not found or not authorized." });
    }

    const parentCommentId = readResult.rows[0].parent_comment_id ?? null;

    const deletedIdsResult = await client.query(
      `WITH RECURSIVE comment_tree AS (
         SELECT id
         FROM post_comments
         WHERE id = $1 AND post_id = $2
         UNION ALL
         SELECT child.id
         FROM post_comments child
         JOIN comment_tree parent ON child.parent_comment_id = parent.id
         WHERE child.post_id = $2
       ),
       updated AS (
         UPDATE post_comments
         SET is_active = FALSE,
             updated_at = NOW()
         WHERE id IN (SELECT id FROM comment_tree)
         RETURNING id
       )
       SELECT id FROM updated`,
      [commentId, postId]
    );
    const deletedIds = deletedIdsResult.rows.map((row) => row.id);

    if (deletedIds.length > 0) {
      await client.query(`DELETE FROM comment_likes WHERE comment_id = ANY($1::uuid[])`, [deletedIds]);
      await client.query(`DELETE FROM comment_reports WHERE comment_id = ANY($1::uuid[])`, [deletedIds]);
    }

    const commentsCount = await syncTopLevelCommentsCount(client, postId);
    let repliesCount = 0;

    if (false && !parentCommentId) {
      // Top-level comment — collect reply IDs first, then delete everything
      const replyIds = await client.query(
        `SELECT id FROM post_comments WHERE parent_comment_id = $1`,
        [commentId]
      );
      const allIds = [commentId, ...replyIds.rows.map((r) => r.id)];

      // Delete likes and reports for comment + all replies
      await client.query(
        `DELETE FROM comment_likes WHERE comment_id = ANY($1::uuid[])`,
        [allIds]
      );
      await client.query(
        `DELETE FROM comment_reports WHERE comment_id = ANY($1::uuid[])`,
        [allIds]
      );

      // Delete replies then the comment itself
      await client.query(
        `DELETE FROM post_comments WHERE parent_comment_id = $1`,
        [commentId]
      );
      await client.query(`SELECT 1`);

      commentsCount = await syncTopLevelCommentsCount(client, postId);
    } else if (parentCommentId) {
      // Reply — delete its likes and reports, then the reply itself
      await client.query(
        `DELETE FROM comment_likes WHERE comment_id = $1`,
        [commentId]
      );
      await client.query(
        `DELETE FROM comment_reports WHERE comment_id = $1`,
        [commentId]
      );
      await client.query(`SELECT 1`);

      // Decrement parent's replies_count
      const parentResult = await client.query(
        `UPDATE post_comments
         SET replies_count = (
           SELECT COUNT(*)::int
           FROM post_comments child
           WHERE child.parent_comment_id = $1
             AND COALESCE(child.is_active, TRUE) = TRUE
         )
         WHERE id = $1 RETURNING replies_count`,
        [parentCommentId]
      );
      repliesCount = parentResult.rows[0]?.replies_count ?? 0;

    }

    await client.query("COMMIT");
    return res.json({ commentsCount, repliesCount, parentCommentId });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("Delete comment error:", err);
    return res.status(500).json({ error: "Internal server error." });
  } finally {
    client.release();
  }
};

/**
 * PATCH /feed/posts/:postId/comments/:commentId
 * Edit a comment or reply. Owner only.
 */
export const editComment = async (req, res) => {
  try {
    const userId = req.user.user_id;
    const { postId, commentId } = req.params;
    const { content } = req.body;
    if (!content || !content.trim()) return res.status(400).json({ error: "Content required." });

    const result = await query(
      `UPDATE post_comments SET content = $1, edited_at = NOW()
       WHERE id = $2 AND post_id = $3 AND user_id = $4 AND COALESCE(is_active, TRUE) = TRUE
       RETURNING id, content, edited_at, parent_comment_id`,
      [content.trim(), commentId, postId, userId]
    );
    if (result.rowCount === 0) return res.status(404).json({ error: "Comment not found or not authorized." });
    const row = result.rows[0];
    return res.json({ id: row.id, content: row.content, isEdited: true, editedAt: row.edited_at, parentCommentId: row.parent_comment_id ?? null });
  } catch (err) {
    console.error("Edit comment error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
};

/**
 * GET /feed/posts/:postId/comments/:commentId/replies
 * Get replies for a comment.
 */
export const getReplies = async (req, res) => {
  try {
    const userId = req.user.user_id;
    const { postId, commentId } = req.params;

    const result = await query(`
      WITH RECURSIVE ancestors AS (
        SELECT id, parent_comment_id, 0 AS depth
        FROM post_comments
        WHERE id = $3 AND post_id = $2
        UNION ALL
        SELECT parent.id, parent.parent_comment_id, child.depth + 1
        FROM post_comments parent
        JOIN ancestors child ON child.parent_comment_id = parent.id
        WHERE parent.post_id = $2
      ),
      root_comment AS (
        SELECT id AS root_id
        FROM ancestors
        WHERE parent_comment_id IS NULL
        ORDER BY depth DESC
        LIMIT 1
      )
      SELECT c.id, c.content, c.media_url, c.media_type,
        TO_CHAR(c.created_at AT TIME ZONE 'Asia/Manila', 'YYYY-MM-DD"T"HH24:MI:SS+08:00') AS created_at,
        TO_CHAR(c.edited_at AT TIME ZONE 'Asia/Manila', 'YYYY-MM-DD"T"HH24:MI:SS+08:00') AS edited_at,
        c.parent_comment_id,
        COALESCE(c.replies_count, 0) as replies_count,
        u.user_id, u.username, u.display_name, u.first_name, u.last_name, u.profile_image_url,
        COALESCE(u.is_verified, FALSE) as is_verified,
        COALESCE(u.subscription_tier, 'free') as subscription_tier,
        COALESCE((SELECT COUNT(*) FROM comment_likes cl WHERE cl.comment_id = c.id), 0) as likes_count,
        EXISTS(SELECT 1 FROM comment_likes cl WHERE cl.comment_id = c.id AND cl.user_id = $1) as is_liked,
        EXISTS(
          SELECT 1 FROM reports r
          WHERE r.report_type = 'comment'
            AND r.target_id::text = c.id::text
            AND r.reporter_user_id = $1
        ) as is_reported_by_me
      FROM post_comments c
      JOIN users u ON c.user_id = u.user_id
      WHERE c.post_id = $2
        AND c.parent_comment_id = COALESCE((SELECT root_id FROM root_comment), $3)
        AND COALESCE(c.is_active, TRUE) = TRUE
      ORDER BY c.created_at ASC
    `, [userId, postId, commentId]);

    const replies = result.rows.map((row) => ({
      id: row.id,
      postId,
      parentCommentId: row.parent_comment_id,
      content: row.content,
      mediaUrl: row.media_url || null,
      mediaType: row.media_type || null,
      likesCount: parseInt(row.likes_count) || 0,
      isLiked: row.is_liked,
      repliesCount: parseInt(row.replies_count) || 0,
      isEdited: !!row.edited_at,
      editedAt: row.edited_at ?? null,
      isReportedByMe: row.is_reported_by_me === true,
      createdAt: row.created_at,
      user: {
        id: row.user_id,
        name: row.display_name || "Someone",
        avatar: row.profile_image_url,
        isVerified: row.is_verified,
        isPremium: row.subscription_tier === 'premium',
        subscription_tier: row.subscription_tier || 'free',
        isFollowing: false,
        followStatus: "none",
      },
    }));
    return res.json(replies);
  } catch (err) {
    console.error("Get replies error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
};

/**
 * POST /feed/posts/:postId/comments/:commentId/replies
 * Add a reply to a comment.
 */
export const addReply = async (req, res) => {
  const userId = req.user.user_id;
  const { postId, commentId } = req.params;
  const { content, mediaUrl, mediaType } = req.body;
  if ((!content || !content.trim()) && !mediaUrl) return res.status(400).json({ error: "Content or media required." });

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const targetResult = await client.query(
      `SELECT pc.user_id AS parent_user_id, p.post_type
       FROM post_comments pc
       JOIN posts p ON p.id = pc.post_id
       WHERE pc.id = $1 AND pc.post_id = $2`,
      [commentId, postId]
    );

    const rootResult = await client.query(
      `WITH RECURSIVE ancestors AS (
         SELECT id, parent_comment_id, 0 AS depth
         FROM post_comments
         WHERE id = $1 AND post_id = $2
         UNION ALL
         SELECT parent.id, parent.parent_comment_id, child.depth + 1
         FROM post_comments parent
         JOIN ancestors child ON child.parent_comment_id = parent.id
         WHERE parent.post_id = $2
       )
       SELECT id
       FROM ancestors
       WHERE parent_comment_id IS NULL
       ORDER BY depth DESC
       LIMIT 1`,
      [commentId, postId]
    );
    const rootCommentId = rootResult.rows[0]?.id || commentId;

    const insertResult = await client.query(
      `INSERT INTO post_comments (post_id, user_id, content, parent_comment_id, media_url, media_type)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, content, media_url, media_type, created_at`,
      [postId, userId, (content || "").trim(), rootCommentId, mediaUrl || null, mediaType || null]
    );
    const reply = insertResult.rows[0];

    let parentRepliesCount = 0;
    if (commentId !== rootCommentId) {
      try {
        const parentCountResult = await client.query(
          `UPDATE post_comments SET replies_count = COALESCE(replies_count, 0) + 1
           WHERE id = $1 RETURNING replies_count`,
          [commentId]
        );
        parentRepliesCount = parseInt(parentCountResult.rows[0]?.replies_count) || 0;
      } catch (parentCountErr) {
        console.error("Parent reply count update error:", parentCountErr);
      }
    }

    const userResult = await client.query(
      `SELECT user_id, display_name, first_name, last_name, profile_image_url, is_verified, COALESCE(subscription_tier, 'free') AS subscription_tier FROM users WHERE user_id = $1`,
      [userId]
    );

    let repliesCount = 0;
    try {
      const countResult = await client.query(
        `UPDATE post_comments SET replies_count = COALESCE(replies_count, 0) + 1
         WHERE id = $1 RETURNING replies_count`,
        [rootCommentId]
      );
      repliesCount = parseInt(countResult.rows[0]?.replies_count) || 0;
    } catch (countErr) {
      console.error("Reply count update error:", countErr);
    }

    await client.query("COMMIT");

    const user = userResult.rows[0];
    const parentComment = targetResult.rows[0] || null;
    const senderName = normalizeDisplayName(user);
    const replyPreview = previewText(stripLeadingMention(reply.content));

    if (parentComment?.parent_user_id && parentComment.parent_user_id !== userId) {
      createNotification({
        userId: parentComment.parent_user_id,
        type: NotificationType.COMMENT_REPLY,
        title: "New Reply",
        message: `${senderName} replied to your comment: "${replyPreview}"`,
        senderId: userId,
        data: {
          post_id: postId,
          post_type: parentComment.post_type || "standard",
          comment_id: reply.id,
          parent_comment_id: rootCommentId,
          sender_id: userId,
          sender_name: senderName,
          sender_avatar: user?.profile_image_url || null,
          comment_preview: replyPreview,
          comment_kind: "reply",
        },
      }).catch((notifErr) => console.error("Reply notification error:", notifErr));
    }

    return res.status(201).json({
      reply: {
        id: reply.id,
        postId,
        parentCommentId: rootCommentId,
        content: reply.content,
        mediaUrl: reply.media_url || null,
        mediaType: reply.media_type || null,
        likesCount: 0,
        isLiked: false,
        repliesCount: 0,
        isEdited: false,
        editedAt: null,
        createdAt: toPhISO(reply.created_at),
        user: user ? {
          id: user.user_id,
          name: user.display_name || "Someone",
          avatar: user.profile_image_url,
          isVerified: user.is_verified || false,
          isPremium: user.subscription_tier === 'premium',
          subscription_tier: user.subscription_tier || 'free',
          isFollowing: false,
          followStatus: "none",
        } : {
          id: userId,
          name: "User",
          avatar: null,
          isVerified: false,
          isPremium: false,
          subscription_tier: 'free',
          isFollowing: false,
          followStatus: "none",
        },
      },
      repliesCount,
      parentRepliesCount,
    });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("Add reply error:", err);
    return res.status(500).json({ error: "Internal server error." });
  } finally {
    client.release();
  }
};

/**
 * POST /feed/posts/:postId/comments/:commentId/report
 * Report a comment.
 */
export const reportComment = async (req, res) => {
  try {
    const userId = req.user.user_id;
    const { commentId } = req.params;
    const { reason, reason_text } = req.body;
    if (!reason) return res.status(400).json({ error: "Reason required." });

    // Fetch comment to get owner
    const commentResult = await query(
      `SELECT user_id FROM post_comments WHERE id = $1`,
      [commentId]
    );

    if (commentResult.rows.length === 0) {
      return res.status(404).json({ error: "Comment not found." });
    }

    const comment = commentResult.rows[0];

    const reportResult = await query(
      `INSERT INTO reports (
        report_type,
        target_id,
        target_owner_user_id,
        reporter_user_id,
        reason_category,
        reason_text,
        status
      ) VALUES ('comment', $1, $2, $3, $4, $5, 'pending')
       RETURNING report_id`,
      [
        commentId,
        comment.user_id,
        userId,
        reason,
        reason_text || null,
      ]
    );

    createNotification({
      userId,
      type: NotificationType.REPORT_SENT,
      title: "Reviewing your report",
      message: "Reviewing your report. Our team will check it shortly.",
      data: { report_id: reportResult.rows[0]?.report_id, comment_id: commentId },
    }).catch((notifErr) => console.error("Comment report notification error:", notifErr));

    return res.json({ message: "Comment reported." });
  } catch (err) {
    if (err.code === "23505") {
      return res.status(409).json({ error: "You have already reported this comment and it is still under review." });
    }
    console.error("Report comment error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
};

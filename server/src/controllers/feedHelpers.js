import pool, { query } from "../../db.js";
import { NotificationType, createNotification } from "../services/notificationService.js";

// Converts any date value to a PH-time ISO string (UTC+8)
export function toPhISO(date) {
  if (!date) return null;
  const d = new Date(date);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Manila',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const g = (t) => parts.find(p => p.type === t)?.value ?? '00';
  return `${g('year')}-${g('month')}-${g('day')}T${g('hour')}:${g('minute')}:${g('second')}+08:00`;
}

export const likeNotificationTimers = new Map();
export const commentLikeNotificationTimers = new Map();
export const followNotificationTimers = new Map();
export const LIKE_NOTIFICATION_DEBOUNCE_MS = 800;
export const FOLLOW_NOTIFICATION_DEBOUNCE_MS = 800;

// Counts ALL active comments on a post, including threaded replies —
// not just top-level ones — so the feed comment icon reflects the full thread.
export const topLevelCommentsCountSql = (postAlias = "p") => `
  (
    SELECT COUNT(*)::int
    FROM post_comments pc
    WHERE pc.post_id = ${postAlias}.id
      AND COALESCE(pc.is_active, TRUE) = TRUE
  )
`;

export const syncTopLevelCommentsCount = async (client, postId) => {
  const result = await client.query(
    `UPDATE posts p
     SET comments_count = ${topLevelCommentsCountSql("p")}
     WHERE p.id = $1
     RETURNING comments_count`,
    [postId]
  );

  return result.rows[0]?.comments_count ?? 0;
};

export const scheduleLikeNotification = ({ postId, likerId }) => {
  const key = `${postId}:${likerId}`;
  const existingTimer = likeNotificationTimers.get(key);
  if (existingTimer) clearTimeout(existingTimer);

  const timer = setTimeout(async () => {
    likeNotificationTimers.delete(key);
    try {
      const stillLiked = await query(
        `SELECT 1 FROM post_likes WHERE post_id = $1 AND user_id = $2 LIMIT 1`,
        [postId, likerId],
      );
      if (stillLiked.rowCount === 0) return;

      const result = await query(
        `SELECT
           p.user_id AS owner_id,
           p.title,
           p.post_type,
           u.display_name,
           u.profile_image_url
         FROM posts p
         JOIN users u ON u.user_id = $2
         WHERE p.id = $1
         LIMIT 1`,
        [postId, likerId],
      );

      const row = result.rows[0];
      if (!row || row.owner_id === likerId) return;

      const displayName = row.display_name?.trim() || "Someone";
      const postLabel = row.title ? `"${row.title}"` : "your post";

      await createNotification({
        userId: row.owner_id,
        type: NotificationType.LIKE_POST,
        title: "New Like",
        message: `${displayName} liked ${postLabel}.`,
        senderId: likerId,
        data: {
          post_id: postId,
          post_type: row.post_type || "standard",
          sender_id: likerId,
          sender_name: displayName,
          sender_avatar: row.profile_image_url || null,
        },
      });
    } catch (err) {
      console.error("Debounced like notification error:", err);
    }
  }, LIKE_NOTIFICATION_DEBOUNCE_MS);

  likeNotificationTimers.set(key, timer);
};

export const cancelLikeNotification = ({ postId, likerId }) => {
  const key = `${postId}:${likerId}`;
  const existingTimer = likeNotificationTimers.get(key);
  if (existingTimer) {
    clearTimeout(existingTimer);
    likeNotificationTimers.delete(key);
  }
};

export const normalizeDisplayName = (user) => user?.display_name?.trim() || "Someone";

export const followTimerKey = (fromUserId, toUserId, type) => `${fromUserId}:${toUserId}:${type}`;

export const cancelFollowNotificationTimer = (fromUserId, toUserId, type) => {
  const key = followTimerKey(fromUserId, toUserId, type);
  const existingTimer = followNotificationTimers.get(key);
  if (existingTimer) {
    clearTimeout(existingTimer);
    followNotificationTimers.delete(key);
  }
};

export const scheduleFollowNotification = ({ fromUserId, toUserId, type, title, message, data, senderId, requiredStatus }) => {
  const key = followTimerKey(fromUserId, toUserId, type);
  const existingTimer = followNotificationTimers.get(key);
  if (existingTimer) clearTimeout(existingTimer);

  const timer = setTimeout(async () => {
    followNotificationTimers.delete(key);
    try {
      const rowResult = await query(
        `SELECT status
         FROM user_followers
         WHERE follower_id = $1 AND following_id = $2
         LIMIT 1`,
        [fromUserId, toUserId],
      );

      if (rowResult.rowCount === 0) return;
      if (requiredStatus && rowResult.rows[0]?.status !== requiredStatus) return;

      await createNotification({
        userId: toUserId,
        type,
        title,
        message,
        senderId,
        data,
      });
    } catch (err) {
      console.error("Follow notification timer error:", err);
    }
  }, FOLLOW_NOTIFICATION_DEBOUNCE_MS);

  followNotificationTimers.set(key, timer);
};

export const clearFollowNotifications = async ({ followerId, followingId }) => {
  cancelFollowNotificationTimer(followerId, followingId, NotificationType.FOLLOW_REQUEST);
  cancelFollowNotificationTimer(followerId, followingId, NotificationType.FOLLOW_NEW);
  cancelFollowNotificationTimer(followingId, followerId, NotificationType.FOLLOW_SUCCESS);

  await query(
    `DELETE FROM notifications
     WHERE (
       (user_id = $1 AND type IN ('follow_request', 'FOLLOW_REQUEST', 'FOLLOW_NEW')
        AND (data->>'sender_id' = $2 OR data->>'follower_id' = $2))
       OR
       (user_id = $2 AND type IN ('follow_accept', 'FOLLOW_SUCCESS')
        AND (data->>'sender_id' = $1 OR data->>'follower_id' = $1))
     )`,
    [followingId, followerId],
  );
};

export const previewText = (value, limit = 120) => {
  const normalized = String(value || "").replace(/\s+/g, " ").trim();
  return normalized.length > limit ? `${normalized.slice(0, limit)}...` : normalized;
};

export const stripLeadingMention = (value) =>
  String(value || "").replace(/^@\S+\s+/, "").trim();

export const scheduleCommentLikeNotification = ({ postId, commentId, likerId }) => {
  const key = `${commentId}:${likerId}`;
  const existingTimer = commentLikeNotificationTimers.get(key);
  if (existingTimer) clearTimeout(existingTimer);

  const timer = setTimeout(async () => {
    commentLikeNotificationTimers.delete(key);
    try {
      const stillLiked = await query(
        `SELECT 1 FROM comment_likes WHERE comment_id = $1 AND user_id = $2 LIMIT 1`,
        [commentId, likerId],
      );
      if (stillLiked.rowCount === 0) return;

      const result = await query(
        `SELECT
           pc.user_id AS comment_owner_id,
           pc.post_id,
           p.post_type,
           u.display_name,
           u.profile_image_url
         FROM post_comments pc
         JOIN posts p ON p.id = pc.post_id
         JOIN users u ON u.user_id = $3
         WHERE pc.id = $1
           AND pc.post_id = $2
           AND COALESCE(pc.is_active, TRUE) = TRUE
         LIMIT 1`,
        [commentId, postId, likerId],
      );

      const row = result.rows[0];
      if (!row || row.comment_owner_id === likerId) return;

      const displayName = normalizeDisplayName(row);
      await createNotification({
        userId: row.comment_owner_id,
        type: NotificationType.COMMENT_LIKE,
        title: "Comment Liked",
        message: `${displayName} liked your comment.`,
        senderId: likerId,
        data: {
          post_id: row.post_id,
          post_type: row.post_type || "standard",
          comment_id: commentId,
          sender_id: likerId,
          sender_name: displayName,
          sender_avatar: row.profile_image_url || null,
        },
      });
    } catch (err) {
      console.error("Debounced comment like notification error:", err);
    }
  }, LIKE_NOTIFICATION_DEBOUNCE_MS);

  commentLikeNotificationTimers.set(key, timer);
};

export const cancelCommentLikeNotification = ({ commentId, likerId }) => {
  const key = `${commentId}:${likerId}`;
  const existingTimer = commentLikeNotificationTimers.get(key);
  if (existingTimer) {
    clearTimeout(existingTimer);
    commentLikeNotificationTimers.delete(key);
  }
};

export const formatFollowTimestamp = (dateValue = new Date()) => {
  const date = dateValue instanceof Date ? dateValue : new Date(dateValue);
  try {
    return new Intl.DateTimeFormat("en-US", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Asia/Manila",
    }).format(date);
  } catch {
    return date.toLocaleString();
  }
};

export const backfillPendingFollowRequests = async () => {
  const result = await query(
    `
    SELECT
      uf.follower_id,
      uf.following_id,
      uf.created_at,
      follower.display_name AS follower_display_name,
      follower.profile_image_url AS follower_profile_image_url,
      following.display_name AS following_display_name
    FROM user_followers uf
    JOIN users follower ON follower.user_id = uf.follower_id
    JOIN users following ON following.user_id = uf.following_id
    WHERE uf.status = 'pending'
      AND follower.is_active = TRUE
      AND follower.deleted_at IS NULL
      AND following.is_active = TRUE
      AND following.deleted_at IS NULL
    ORDER BY uf.created_at ASC
    `
  );

  let inserted = 0;

  for (const row of result.rows) {
    const followerName = row.follower_display_name?.trim() || "Someone";
    const followingName = row.following_display_name?.trim() || "You";

    const notification = await createNotification({
      userId: row.following_id,
      type: NotificationType.FOLLOW_REQUEST,
      title: "New Follow Request",
      message: `${followerName} wants to follow you.`,
      senderId: row.follower_id,
      data: {
        sender_id: row.follower_id,
        sender_name: followerName,
        sender_avatar: row.follower_profile_image_url || null,
        follower_id: row.follower_id,
        following_id: row.following_id,
        current_follow_status: "pending",
        request_created_at: row.created_at,
        target_name: followingName,
      },
    });

    if (notification) inserted += 1;
  }

  return inserted;
};

export const instructionsAsTextArraySql = (columnRef) => `
  COALESCE(
    (
      SELECT array_agg(value)
      FROM jsonb_array_elements_text(
        CASE
          WHEN ${columnRef} IS NULL THEN '[]'::jsonb
          WHEN jsonb_typeof(to_jsonb(${columnRef})) = 'array' THEN to_jsonb(${columnRef})
          ELSE jsonb_build_array(to_jsonb(${columnRef}))
        END
      ) AS value
    ),
    ARRAY[]::TEXT[]
  )
`;

export const instructionsCountSql = (columnRef) => `
  COALESCE(
    CASE
      WHEN ${columnRef} IS NULL THEN 0
      WHEN jsonb_typeof(to_jsonb(${columnRef})) = 'array' THEN jsonb_array_length(to_jsonb(${columnRef}))
      ELSE 1
    END,
    0
  )
`;

export const normalizeInstructionTextSql = (expr) => `
  REGEXP_REPLACE(
    REGEXP_REPLACE(TRIM(COALESCE(${expr}::text, '')), '^\\s*(?:step\\s*)?\\d+[\\.)]\\s*', '', 'i'),
    '^\\s*[-*•]\\s*',
    '',
    'i'
  )
`;

export const normalizeInstructionsArraySql = (expr) => `
  COALESCE(
    (
      WITH raw_items AS (
        SELECT
          value,
          ord
        FROM jsonb_array_elements_text(
          CASE
            WHEN ${expr} IS NULL THEN '[]'::jsonb
            WHEN jsonb_typeof(to_jsonb(${expr})) = 'array' THEN to_jsonb(${expr})
            ELSE jsonb_build_array(to_jsonb(${expr}))
          END
        ) WITH ORDINALITY AS t(value, ord)
      ),
      split_items AS (
        SELECT
          trim(step) AS step,
          ord * 1000 + step_ord AS pos
        FROM raw_items
        CROSS JOIN LATERAL unnest(string_to_array(value, E'\n')) WITH ORDINALITY AS s(step, step_ord)
      )
      SELECT array_agg(step ORDER BY first_pos)
      FROM (
        SELECT NULLIF(BTRIM(${normalizeInstructionTextSql("step")}), '') AS step,
               MIN(pos) AS first_pos
        FROM split_items
        GROUP BY 1
      ) dedup
      WHERE step IS NOT NULL
    ),
    ARRAY[]::TEXT[]
  )
`;

export const normalizeInstructionPayload = (instructions) => {
  const values = Array.isArray(instructions)
    ? instructions
    : (instructions ? [instructions] : []);

  return values.flatMap((item) => {
    const raw = String(
      typeof item === "string"
        ? item
        : item?.text ?? item?.step ?? item?.instruction ?? item ?? ""
    ).trim();

    if (!raw) return [];

    return raw
      .split(/\r?\n+/)
      .map((line) =>
        line
          .replace(/^\s*(?:step\s*)?\d+[\.\)]\s*/i, "")
          .replace(/^\s*[-*•]\s*/, "")
          .trim()
      )
      .filter(Boolean);
  });
};

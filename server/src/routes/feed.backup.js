import express from "express";
import pool, { query } from "../../db.js";
import { authMiddleware } from "../middleware/auth.js";
import { createPost, resubmitPost } from "../services/postService.js";
import { getUserTier, getLimits } from "../utils/subscriptionLimits.js";
import {
  NotificationType,
  createNotification,
  createPostModerationNotification,
  ensureMealReminderNotifications,
} from "../services/notificationService.js";

// Converts any date value to a PH-time ISO string (UTC+8)
function toPhISO(date) {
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

const router = express.Router();
const likeNotificationTimers = new Map();
const commentLikeNotificationTimers = new Map();
const followNotificationTimers = new Map();
const LIKE_NOTIFICATION_DEBOUNCE_MS = 800;
const FOLLOW_NOTIFICATION_DEBOUNCE_MS = 800;

const topLevelCommentsCountSql = (postAlias = "p") => `
  (
    SELECT COUNT(*)::int
    FROM post_comments pc
    WHERE pc.post_id = ${postAlias}.id
      AND COALESCE(pc.is_active, TRUE) = TRUE
      AND pc.parent_comment_id IS NULL
  )
`;

const syncTopLevelCommentsCount = async (client, postId) => {
  const result = await client.query(
    `UPDATE posts p
     SET comments_count = ${topLevelCommentsCountSql("p")}
     WHERE p.id = $1
     RETURNING comments_count`,
    [postId]
  );

  return result.rows[0]?.comments_count ?? 0;
};

const scheduleLikeNotification = ({ postId, likerId }) => {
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

const cancelLikeNotification = ({ postId, likerId }) => {
  const key = `${postId}:${likerId}`;
  const existingTimer = likeNotificationTimers.get(key);
  if (existingTimer) {
    clearTimeout(existingTimer);
    likeNotificationTimers.delete(key);
  }
};

const normalizeDisplayName = (user) => user?.display_name?.trim() || "Someone";

const followTimerKey = (fromUserId, toUserId, type) => `${fromUserId}:${toUserId}:${type}`;

const cancelFollowNotificationTimer = (fromUserId, toUserId, type) => {
  const key = followTimerKey(fromUserId, toUserId, type);
  const existingTimer = followNotificationTimers.get(key);
  if (existingTimer) {
    clearTimeout(existingTimer);
    followNotificationTimers.delete(key);
  }
};

const scheduleFollowNotification = ({ fromUserId, toUserId, type, title, message, data, senderId, requiredStatus }) => {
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

const clearFollowNotifications = async ({ followerId, followingId }) => {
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

const previewText = (value, limit = 120) => {
  const normalized = String(value || "").replace(/\s+/g, " ").trim();
  return normalized.length > limit ? `${normalized.slice(0, limit)}...` : normalized;
};

const stripLeadingMention = (value) =>
  String(value || "").replace(/^@\S+\s+/, "").trim();

const scheduleCommentLikeNotification = ({ postId, commentId, likerId }) => {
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

const cancelCommentLikeNotification = ({ commentId, likerId }) => {
  const key = `${commentId}:${likerId}`;
  const existingTimer = commentLikeNotificationTimers.get(key);
  if (existingTimer) {
    clearTimeout(existingTimer);
    commentLikeNotificationTimers.delete(key);
  }
};

const formatFollowTimestamp = (dateValue = new Date()) => {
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

const backfillPendingFollowRequests = async () => {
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

const instructionsAsTextArraySql = (columnRef) => `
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

const instructionsCountSql = (columnRef) => `
  COALESCE(
    CASE
      WHEN ${columnRef} IS NULL THEN 0
      WHEN jsonb_typeof(to_jsonb(${columnRef})) = 'array' THEN jsonb_array_length(to_jsonb(${columnRef}))
      ELSE 1
    END,
    0
  )
`;

const normalizeInstructionTextSql = (expr) => `
  REGEXP_REPLACE(
    REGEXP_REPLACE(TRIM(COALESCE(${expr}::text, '')), '^\\s*(?:step\\s*)?\\d+[\\.)]\\s*', '', 'i'),
    '^\\s*[-*•]\\s*',
    '',
    'i'
  )
`;

const normalizeInstructionsArraySql = (expr) => `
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

const normalizeInstructionPayload = (instructions) => {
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

// Ensure all required tables and columns exist
(async () => {
  // Run each migration independently so one failure doesn't block the rest
  const run = async (sql) => {
    try { await query(sql); } catch (e) { console.error("Migration error:", e.message); }
  };

  // --- user_followers ---
  await run(`
    CREATE TABLE IF NOT EXISTS user_followers (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      follower_id UUID NOT NULL,
      following_id UUID NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(follower_id, following_id)
    )
  `);

  // --- post_likes ---
  await run(`
    CREATE TABLE IF NOT EXISTS post_likes (
      post_id UUID NOT NULL,
      user_id UUID NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      PRIMARY KEY (post_id, user_id)
    )
  `);
  // Remove duplicate like rows (keep earliest per post+user) before creating unique index
  await run(`
    DELETE FROM post_likes
    WHERE ctid NOT IN (
      SELECT MIN(ctid)
      FROM post_likes
      GROUP BY post_id, user_id
    )
  `);
  // Ensure unique constraint exists even if table was created before PK was defined
  await run(`CREATE UNIQUE INDEX IF NOT EXISTS post_likes_unique ON post_likes (post_id, user_id)`);
  // Resync likes_count from actual post_likes rows (fixes inflated counts from old duplicates)
  await run(`
    UPDATE posts p
    SET likes_count = (
      SELECT COUNT(*) FROM post_likes pl WHERE pl.post_id = p.id
    )
  `);
  // Resync comments_count from active top-level post_comments rows only
  await run(`
    UPDATE posts p
    SET comments_count = (
      SELECT COUNT(*) FROM post_comments pc
      WHERE pc.post_id = p.id
      AND COALESCE(pc.is_active, TRUE) = TRUE
      AND pc.parent_comment_id IS NULL
    )
  `);

  // --- post_bookmarks ---
  await run(`
    CREATE TABLE IF NOT EXISTS post_bookmarks (
      post_id UUID NOT NULL,
      user_id UUID NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      PRIMARY KEY (post_id, user_id)
    )
  `);
  // Remove duplicate bookmark rows before creating unique index
  await run(`
    DELETE FROM post_bookmarks
    WHERE ctid NOT IN (
      SELECT MIN(ctid)
      FROM post_bookmarks
      GROUP BY post_id, user_id
    )
  `);
  await run(`CREATE UNIQUE INDEX IF NOT EXISTS post_bookmarks_unique ON post_bookmarks (post_id, user_id)`);

  // --- post_comments ---
  await run(`
    CREATE TABLE IF NOT EXISTS post_comments (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      post_id UUID NOT NULL,
      user_id UUID NOT NULL,
      content TEXT NOT NULL,
      is_active BOOLEAN DEFAULT TRUE,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  await run(`ALTER TABLE post_comments ADD COLUMN IF NOT EXISTS media_url TEXT`);
  await run(`ALTER TABLE post_comments ADD COLUMN IF NOT EXISTS media_type VARCHAR(10)`);

  // --- recipe_bookmarks ---
  await run(`
    CREATE TABLE IF NOT EXISTS recipe_bookmarks (
      recipe_id UUID NOT NULL,
      user_id UUID NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      PRIMARY KEY (recipe_id, user_id)
    )
  `);

  // --- posts columns ---
  await run(`ALTER TABLE posts ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT TRUE`);
  await run(`ALTER TABLE posts ADD COLUMN IF NOT EXISTS video_url TEXT`);
  await run(`ALTER TABLE posts ADD COLUMN IF NOT EXISTS tags TEXT[] DEFAULT '{}'`);
  await run(`ALTER TABLE posts ADD COLUMN IF NOT EXISTS likes_count INTEGER DEFAULT 0`);
  await run(`ALTER TABLE posts ADD COLUMN IF NOT EXISTS comments_count INTEGER DEFAULT 0`);

  // --- pg_trgm extension for fuzzy / similarity search ---
  await run(`CREATE EXTENSION IF NOT EXISTS pg_trgm`);

  // --- instructions: convert JSONB -> TEXT[] if an older migration created it as JSONB ---
  await run(`
    DO $$
    DECLARE
      rec record;
    BEGIN
      FOR rec IN
        SELECT table_name
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name IN ('posts', 'recipes')
          AND column_name = 'instructions'
          AND data_type = 'jsonb'
      LOOP
        EXECUTE format('ALTER TABLE %I DROP COLUMN IF EXISTS instructions_text_tmp', rec.table_name);
        EXECUTE format('ALTER TABLE %I ADD COLUMN instructions_text_tmp TEXT[] DEFAULT ARRAY[]::TEXT[]', rec.table_name);
        EXECUTE format(
          'UPDATE %I
           SET instructions_text_tmp = COALESCE(
             (
               SELECT array_agg(value)
               FROM jsonb_array_elements_text(
                 CASE
                   WHEN instructions IS NULL THEN ''[]''::jsonb
                   WHEN jsonb_typeof(instructions) = ''array'' THEN instructions
                   ELSE jsonb_build_array(instructions)
                 END
               ) AS value
             ),
             ARRAY[]::TEXT[]
           )',
          rec.table_name
        );
        EXECUTE format('ALTER TABLE %I DROP COLUMN instructions', rec.table_name);
        EXECUTE format('ALTER TABLE %I RENAME COLUMN instructions_text_tmp TO instructions', rec.table_name);
      END LOOP;
    END $$
  `);

  // --- ingredients: convert TEXT[] → JSONB if needed ---
  await run(`
    DO $$
    DECLARE
      col_type text;
    BEGIN
      SELECT data_type INTO col_type
      FROM information_schema.columns
      WHERE table_name = 'posts' AND column_name = 'ingredients';

      IF col_type IS NULL THEN
        EXECUTE 'ALTER TABLE posts ADD COLUMN ingredients JSONB DEFAULT ''[]''::jsonb';
      ELSIF col_type = 'ARRAY' THEN
        EXECUTE 'ALTER TABLE posts DROP COLUMN ingredients';
        EXECUTE 'ALTER TABLE posts ADD COLUMN ingredients JSONB DEFAULT ''[]''::jsonb';
      END IF;
    END $$
  `);

  // instructions stays as TEXT[] — no conversion needed

  // --- users columns ---
  await run(`ALTER TABLE users ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT TRUE`);
  await run(`ALTER TABLE users ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ`);
  await run(`ALTER TABLE users ADD COLUMN IF NOT EXISTS is_verified BOOLEAN DEFAULT FALSE`);
  await run(`ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_image_url TEXT`);
  await run(`ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ`);
  await run(`ALTER TABLE users ADD COLUMN IF NOT EXISTS display_name TEXT`);
  await run(`ALTER TABLE users ADD COLUMN IF NOT EXISTS bio TEXT`);
  await run(`ALTER TABLE users ADD COLUMN IF NOT EXISTS follow_requests_required BOOLEAN DEFAULT FALSE`);
  await run(`
    UPDATE users u
    SET follow_requests_required = TRUE
    WHERE COALESCE(u.follow_requests_required, FALSE) = FALSE
      AND EXISTS (
        SELECT 1
        FROM user_followers uf
        WHERE uf.following_id = u.user_id
          AND uf.status = 'pending'
      )
  `);

  // Ensure all optional columns allow NULL regardless of original table definition
  await run(`ALTER TABLE posts ALTER COLUMN title DROP NOT NULL`);
  await run(`ALTER TABLE posts ALTER COLUMN description DROP NOT NULL`);
  await run(`ALTER TABLE posts ALTER COLUMN image_url DROP NOT NULL`);
  await run(`ALTER TABLE posts ALTER COLUMN video_url DROP NOT NULL`);
  await run(`ALTER TABLE posts ALTER COLUMN ingredients DROP NOT NULL`);
  await run(`ALTER TABLE posts ALTER COLUMN instructions DROP NOT NULL`);

  // --- follow status: default 'accepted' so existing rows stay intact ---
  await run(`ALTER TABLE user_followers ADD COLUMN IF NOT EXISTS status VARCHAR(20) DEFAULT 'accepted'`);

  // --- post visibility ---
  await run(`ALTER TABLE posts ADD COLUMN IF NOT EXISTS visibility VARCHAR(20) DEFAULT 'public'`);

  // --- notifications table (no-op if already exists) ---
  await run(`
    CREATE TABLE IF NOT EXISTS notifications (
      notification_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL,
      type VARCHAR(50) NOT NULL,
      title TEXT,
      message TEXT,
      data JSONB DEFAULT '{}'::jsonb,
      is_read BOOLEAN DEFAULT FALSE,
      read_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  await run(`ALTER TABLE notifications ADD COLUMN IF NOT EXISTS category VARCHAR(50)`);
  await run(`ALTER TABLE notifications ADD COLUMN IF NOT EXISTS sender_id UUID`);
  await run(`
    CREATE TABLE IF NOT EXISTS user_push_tokens (
      token_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
      expo_push_token TEXT NOT NULL,
      device_platform VARCHAR(30),
      is_active BOOLEAN DEFAULT TRUE,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE (user_id, expo_push_token)
    )
  `);
  try {
    const backfilledCount = await backfillPendingFollowRequests();
    console.log(`[FOLLOW] Backfilled ${backfilledCount} pending follow request notifications`);
  } catch (e) {
    console.error("Follow request backfill error:", e.message);
  }
  await run(`ALTER TABLE notifications DROP CONSTRAINT IF EXISTS chk_notifications_type`);
  await run(`
    ALTER TABLE notifications
    ADD CONSTRAINT chk_notifications_type CHECK (
      type IN (
        'like', 'comment', 'follow', 'mention', 'recipe_featured', 'expiry_alert', 'ai_suggestion', 'system', 'achievement',
        'post_like', 'post_comment', 'comment_like', 'follow_request', 'follow_accept', 'follow_new',
        'report_reviewing', 'post_hidden', 'system_announcement', 'account_deletion_update', 'subscription_due',
        'help_center_update', 'meal_plan_today', 'meal_prep_reminder', 'meal_schedule',
        'REPORT_SENT', 'REPORT_ACTION', 'SYSTEM_INFO', 'LIKE_POST', 'COMMENT_POST', 'COMMENT_REPLY', 'COMMENT_LIKE',
        'FOLLOW_REQUEST', 'FOLLOW_NEW', 'FOLLOW_SUCCESS', 'MEAL_REMINDER', 'SUBSCRIPTION_DUE', 'HELP_REPLY', 'DELETION_UPDATE',
        'POST_UNDER_REVIEW', 'POST_ACCEPTED', 'POST_REJECTED', 'POST_NEEDS_REVISION'
      )
    )
  `);
  await run(`
    CREATE OR REPLACE FUNCTION notify_post_moderation()
    RETURNS TRIGGER AS $$
    DECLARE
      normalized_status TEXT;
      notif_type TEXT;
      notif_title TEXT;
      notif_message TEXT;
      notif_data JSONB;
      timestamp_text TEXT;
    BEGIN
      normalized_status := LOWER(COALESCE(NEW.status, 'pending'));

      IF TG_OP = 'UPDATE' THEN
        IF LOWER(COALESCE(OLD.status, '')) = normalized_status
           AND COALESCE(OLD.admin_remarks, '') = COALESCE(NEW.admin_remarks, '')
           AND COALESCE(OLD.reviewed_at, 'epoch'::timestamptz) = COALESCE(NEW.reviewed_at, 'epoch'::timestamptz) THEN
          RETURN NEW;
        END IF;
      END IF;

      CASE normalized_status
        WHEN 'pending' THEN
          notif_type := 'POST_UNDER_REVIEW';
          notif_title := 'Post Under Review';
          timestamp_text := TO_CHAR(COALESCE(NEW.created_at, NOW()) AT TIME ZONE 'Asia/Manila', 'Mon DD, YYYY HH12:MI AM');
          notif_message := 'Under Review: Wait for the admin to review your post. ' || timestamp_text;
        WHEN 'approved' THEN
          notif_type := 'POST_ACCEPTED';
          notif_title := 'Post Accepted';
          notif_message := 'Accepted: Your post was accepted! It is now visible to the community.';
        WHEN 'rejected' THEN
          notif_type := 'POST_REJECTED';
          notif_title := 'Post Rejected';
          notif_message := 'Rejected: Your post was rejected due to community guidelines.';
        WHEN 'revision' THEN
          notif_type := 'POST_NEEDS_REVISION';
          notif_title := 'Post Needs Revision';
          notif_message := 'Needs Revision: Your post needs revision. Admin remarks: ' || COALESCE(NULLIF(TRIM(NEW.admin_remarks), ''), 'No remarks provided.');
        ELSE
          RETURN NEW;
      END CASE;

      notif_data := jsonb_build_object(
        'post_id', NEW.id,
        'current_status', normalized_status,
        'post_type', COALESCE(NEW.post_type, 'standard')
      );

      IF COALESCE(NEW.admin_remarks, '') <> '' THEN
        notif_data := notif_data || jsonb_build_object('admin_remarks', NEW.admin_remarks);
      END IF;

      INSERT INTO notifications (user_id, type, category, title, message, data, created_at)
      SELECT
        NEW.user_id,
        notif_type,
        'system',
        notif_title,
        notif_message,
        notif_data,
        COALESCE(NEW.reviewed_at, NEW.created_at, NOW())
      WHERE NEW.user_id IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM notifications n
          WHERE n.user_id = NEW.user_id
            AND n.type = notif_type
            AND n.data->>'post_id' = NEW.id::text
        );

      RETURN NEW;
    END;
    $$ LANGUAGE plpgsql;
  `);
  await run(`DROP TRIGGER IF EXISTS trg_notify_post_moderation ON posts`);
  await run(`
    CREATE TRIGGER trg_notify_post_moderation
    AFTER INSERT OR UPDATE OF status, admin_remarks, reviewed_at ON posts
    FOR EACH ROW
    EXECUTE FUNCTION notify_post_moderation()
  `);
  await run(`ALTER TABLE post_comments ADD COLUMN IF NOT EXISTS parent_comment_id UUID`);
  await run(`
    CREATE OR REPLACE FUNCTION notify_post_like()
    RETURNS TRIGGER AS $$
    DECLARE
      post_owner_id UUID;
      post_title TEXT;
      sender_name TEXT;
      post_type TEXT;
    BEGIN
      SELECT p.user_id, p.title, p.post_type INTO post_owner_id, post_title, post_type
      FROM posts p
      WHERE p.id = NEW.post_id;

      IF post_owner_id IS NULL OR post_owner_id = NEW.user_id THEN
        RETURN NEW;
      END IF;

      SELECT COALESCE(NULLIF(u.display_name, ''), NULLIF(CONCAT_WS(' ', u.first_name, u.last_name), ''), u.username, 'Someone')
      INTO sender_name
      FROM users u
      WHERE u.user_id = NEW.user_id;

      INSERT INTO notifications (user_id, type, category, title, message, sender_id, data)
      SELECT
        post_owner_id,
        'LIKE_POST',
        'social',
        'New Like',
        COALESCE(sender_name, 'Someone') || ' liked ' || COALESCE('"' || NULLIF(post_title, '') || '"', 'your post') || '.',
        NEW.user_id,
        jsonb_build_object(
          'post_id', NEW.post_id,
          'post_type', COALESCE(post_type, 'standard'),
          'sender_id', NEW.user_id,
          'sender_name', COALESCE(sender_name, 'Someone')
        )
      WHERE NOT EXISTS (
        SELECT 1 FROM notifications n
        WHERE n.user_id = post_owner_id
          AND n.type = 'LIKE_POST'
          AND n.sender_id = NEW.user_id
          AND n.data->>'post_id' = NEW.post_id::text
      );

      RETURN NEW;
    END;
    $$ LANGUAGE plpgsql;
  `);
  await run(`DROP TRIGGER IF EXISTS trg_notify_post_like ON post_likes`);
  await run(`DROP FUNCTION IF EXISTS notify_post_like()`);
  await run(`
    CREATE OR REPLACE FUNCTION notify_post_comment()
    RETURNS TRIGGER AS $$
    DECLARE
      post_owner_id UUID;
      post_title TEXT;
      sender_name TEXT;
      normalized_comment TEXT;
      comment_preview TEXT;
      post_type TEXT;
    BEGIN
      IF NEW.parent_comment_id IS NOT NULL THEN
        RETURN NEW;
      END IF;

      SELECT p.user_id, p.title, p.post_type INTO post_owner_id, post_title, post_type
      FROM posts p
      WHERE p.id = NEW.post_id;

      IF post_owner_id IS NULL OR post_owner_id = NEW.user_id THEN
        RETURN NEW;
      END IF;

      SELECT COALESCE(NULLIF(u.display_name, ''), NULLIF(CONCAT_WS(' ', u.first_name, u.last_name), ''), u.username, 'Someone')
      INTO sender_name
      FROM users u
      WHERE u.user_id = NEW.user_id;

      normalized_comment := REGEXP_REPLACE(TRIM(NEW.content), '\\s+', ' ', 'g');
      comment_preview := LEFT(normalized_comment, 120);
      IF LENGTH(normalized_comment) > 120 THEN
        comment_preview := comment_preview || '...';
      END IF;

      INSERT INTO notifications (user_id, type, category, title, message, sender_id, data)
      SELECT
        post_owner_id,
        'COMMENT_POST',
        'social',
        'New Comment',
        COALESCE(sender_name, 'Someone') || ' commented: "' || comment_preview || '"',
        NEW.user_id,
        jsonb_build_object(
          'post_id', NEW.post_id,
          'post_type', COALESCE(post_type, 'standard'),
          'comment_id', NEW.id,
          'sender_id', NEW.user_id,
          'sender_name', COALESCE(sender_name, 'Someone'),
          'comment_preview', comment_preview
        )
      WHERE NOT EXISTS (
        SELECT 1 FROM notifications n
        WHERE n.user_id = post_owner_id
          AND n.type = 'COMMENT_POST'
          AND n.data->>'comment_id' = NEW.id::text
      );

      RETURN NEW;
    END;
    $$ LANGUAGE plpgsql;
  `);
  await run(`DROP TRIGGER IF EXISTS trg_notify_post_comment ON post_comments`);
  await run(`DROP FUNCTION IF EXISTS notify_post_comment()`);
  await run(`
    INSERT INTO notifications (user_id, type, category, title, message, sender_id, data, created_at)
    SELECT
      p.user_id,
      'LIKE_POST',
      'social',
      'New Like',
      COALESCE(NULLIF(u.display_name, ''), NULLIF(CONCAT_WS(' ', u.first_name, u.last_name), ''), u.username, 'Someone')
        || ' liked ' || COALESCE('"' || NULLIF(p.title, '') || '"', 'your post') || '.',
      pl.user_id,
      jsonb_build_object(
        'post_id', pl.post_id,
        'post_type', COALESCE(p.post_type, 'standard'),
        'sender_id', pl.user_id,
        'sender_name', COALESCE(NULLIF(u.display_name, ''), NULLIF(CONCAT_WS(' ', u.first_name, u.last_name), ''), u.username, 'Someone')
      ),
      pl.created_at
    FROM post_likes pl
    JOIN posts p ON p.id = pl.post_id
    LEFT JOIN users u ON u.user_id = pl.user_id
    WHERE p.user_id <> pl.user_id
      AND NOT EXISTS (
        SELECT 1 FROM notifications n
        WHERE n.user_id = p.user_id
          AND n.type = 'LIKE_POST'
          AND n.sender_id = pl.user_id
          AND n.data->>'post_id' = pl.post_id::text
      )
  `);
  await run(`
    INSERT INTO notifications (user_id, type, category, title, message, sender_id, data, created_at)
    SELECT
      p.user_id,
      'COMMENT_POST',
      'social',
      'New Comment',
      COALESCE(NULLIF(u.display_name, ''), NULLIF(CONCAT_WS(' ', u.first_name, u.last_name), ''), u.username, 'Someone')
        || ' commented: "'
        || CASE
          WHEN LENGTH(REGEXP_REPLACE(TRIM(pc.content), '\\s+', ' ', 'g')) > 120
            THEN LEFT(REGEXP_REPLACE(TRIM(pc.content), '\\s+', ' ', 'g'), 120) || '...'
          ELSE REGEXP_REPLACE(TRIM(pc.content), '\\s+', ' ', 'g')
        END
        || '"',
      pc.user_id,
      jsonb_build_object(
        'post_id', pc.post_id,
        'post_type', COALESCE(p.post_type, 'standard'),
        'comment_id', pc.id,
        'sender_id', pc.user_id,
        'sender_name', COALESCE(NULLIF(u.display_name, ''), NULLIF(CONCAT_WS(' ', u.first_name, u.last_name), ''), u.username, 'Someone'),
        'comment_preview', CASE
          WHEN LENGTH(REGEXP_REPLACE(TRIM(pc.content), '\\s+', ' ', 'g')) > 120
            THEN LEFT(REGEXP_REPLACE(TRIM(pc.content), '\\s+', ' ', 'g'), 120) || '...'
          ELSE REGEXP_REPLACE(TRIM(pc.content), '\\s+', ' ', 'g')
        END
      ),
      pc.created_at
    FROM post_comments pc
    JOIN posts p ON p.id = pc.post_id
    LEFT JOIN users u ON u.user_id = pc.user_id
    WHERE p.user_id <> pc.user_id
      AND pc.parent_comment_id IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM notifications n
        WHERE n.user_id = p.user_id
          AND n.type = 'COMMENT_POST'
          AND n.data->>'comment_id' = pc.id::text
      )
  `);
  await run(`
    INSERT INTO notifications (user_id, type, category, title, message, sender_id, data, created_at)
    SELECT
      parent.user_id,
      'COMMENT_POST',
      'social',
      'New Reply',
      COALESCE(NULLIF(u.display_name, ''), NULLIF(CONCAT_WS(' ', u.first_name, u.last_name), ''), u.username, 'Someone')
        || ' replied: "'
        || CASE
          WHEN LENGTH(REGEXP_REPLACE(TRIM(pc.content), '\\s+', ' ', 'g')) > 120
            THEN LEFT(REGEXP_REPLACE(TRIM(pc.content), '\\s+', ' ', 'g'), 120) || '...'
          ELSE REGEXP_REPLACE(TRIM(pc.content), '\\s+', ' ', 'g')
        END
        || '"',
      pc.user_id,
      jsonb_build_object(
        'post_id', pc.post_id,
        'post_type', COALESCE(p.post_type, 'standard'),
        'comment_id', pc.id,
        'parent_comment_id', pc.parent_comment_id,
        'sender_id', pc.user_id,
        'sender_name', COALESCE(NULLIF(u.display_name, ''), NULLIF(CONCAT_WS(' ', u.first_name, u.last_name), ''), u.username, 'Someone'),
        'comment_preview', CASE
          WHEN LENGTH(REGEXP_REPLACE(TRIM(pc.content), '\\s+', ' ', 'g')) > 120
            THEN LEFT(REGEXP_REPLACE(TRIM(pc.content), '\\s+', ' ', 'g'), 120) || '...'
          ELSE REGEXP_REPLACE(TRIM(pc.content), '\\s+', ' ', 'g')
        END,
        'comment_kind', 'reply'
      ),
      pc.created_at
    FROM post_comments pc
    JOIN post_comments parent ON parent.id = pc.parent_comment_id
    JOIN posts p ON p.id = pc.post_id
    LEFT JOIN users u ON u.user_id = pc.user_id
    WHERE pc.parent_comment_id IS NOT NULL
      AND parent.user_id <> pc.user_id
      AND NOT EXISTS (
        SELECT 1 FROM notifications n
        WHERE n.user_id = parent.user_id
          AND n.type = 'COMMENT_POST'
          AND n.data->>'comment_id' = pc.id::text
      )
  `);
  await run(`
    UPDATE notifications n
    SET
      message = COALESCE(NULLIF(u.display_name, ''), NULLIF(CONCAT_WS(' ', u.first_name, u.last_name), ''), u.username, 'Someone')
        || CASE
          WHEN pc.parent_comment_id IS NULL THEN ' commented: "'
          ELSE ' replied: "'
        END
        || CASE
          WHEN LENGTH(REGEXP_REPLACE(TRIM(pc.content), '\\s+', ' ', 'g')) > 120
            THEN LEFT(REGEXP_REPLACE(TRIM(pc.content), '\\s+', ' ', 'g'), 120) || '...'
          ELSE REGEXP_REPLACE(TRIM(pc.content), '\\s+', ' ', 'g')
        END
        || '"',
      data = n.data || jsonb_build_object(
        'comment_preview', CASE
          WHEN LENGTH(REGEXP_REPLACE(TRIM(pc.content), '\\s+', ' ', 'g')) > 120
            THEN LEFT(REGEXP_REPLACE(TRIM(pc.content), '\\s+', ' ', 'g'), 120) || '...'
          ELSE REGEXP_REPLACE(TRIM(pc.content), '\\s+', ' ', 'g')
        END
      )
    FROM post_comments pc
    LEFT JOIN users u ON u.user_id = pc.user_id
    WHERE n.type = 'COMMENT_POST'
      AND n.data->>'comment_id' = pc.id::text
      AND COALESCE(pc.is_active, TRUE) = TRUE
  `);
  await run(`
    UPDATE notifications n
    SET data = n.data || jsonb_build_object('post_type', COALESCE(p.post_type, 'standard'))
    FROM posts p
    WHERE n.data->>'post_id' = p.id::text
      AND n.type IN ('LIKE_POST', 'COMMENT_POST')
  `);

  // --- recipes: mark source (official vs user-generated) ---
  await run(`ALTER TABLE recipes ADD COLUMN IF NOT EXISTS source VARCHAR(20) DEFAULT 'official'`);
  await run(`ALTER TABLE recipes ADD COLUMN IF NOT EXISTS user_post_id UUID`);
  await run(`CREATE UNIQUE INDEX IF NOT EXISTS recipes_user_post_id_unique ON recipes (user_post_id) WHERE user_post_id IS NOT NULL`);

  // --- posts: updated_at for edit tracking ---
  await run(`ALTER TABLE posts ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ`);

  // --- approval workflow columns ---
  // Default 'approved' so existing posts remain visible in the feed
  await run(`ALTER TABLE posts ADD COLUMN IF NOT EXISTS status VARCHAR(30) DEFAULT 'approved'`);
  await run(`ALTER TABLE posts ADD COLUMN IF NOT EXISTS rejection_reason TEXT`);
  await run(`ALTER TABLE posts ADD COLUMN IF NOT EXISTS edit_attempts INTEGER DEFAULT 0`);
  await run(`ALTER TABLE posts ADD COLUMN IF NOT EXISTS post_type VARCHAR(20) DEFAULT 'standard'`);
  // Extended recipe metadata on posts
  await run(`ALTER TABLE posts ADD COLUMN IF NOT EXISTS cuisine TEXT`);
  await run(`ALTER TABLE posts ADD COLUMN IF NOT EXISTS cooking_time INTEGER`);
  await run(`ALTER TABLE posts ADD COLUMN IF NOT EXISTS servings INTEGER`);
  await run(`ALTER TABLE posts ADD COLUMN IF NOT EXISTS meal_type JSONB DEFAULT '[]'::jsonb`);
  await run(`ALTER TABLE posts ADD COLUMN IF NOT EXISTS course_type JSONB DEFAULT '[]'::jsonb`);
  await run(`ALTER TABLE posts ADD COLUMN IF NOT EXISTS food_category JSONB DEFAULT '[]'::jsonb`);
  await run(`ALTER TABLE posts ADD COLUMN IF NOT EXISTS allergens JSONB DEFAULT '[]'::jsonb`);
  await run(`ALTER TABLE posts ADD COLUMN IF NOT EXISTS dietary_tags JSONB DEFAULT '[]'::jsonb`);
  await run(`ALTER TABLE posts ADD COLUMN IF NOT EXISTS substitutions JSONB DEFAULT '[]'::jsonb`);
  await run(`
    DO $$
    DECLARE
      rec record;
    BEGIN
      FOR rec IN
        SELECT table_name, column_name, data_type
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name IN ('posts', 'recipes')
          AND column_name IN ('meal_type', 'course_type', 'food_category', 'allergens', 'dietary_tags', 'substitutions')
          AND data_type <> 'jsonb'
      LOOP
        IF rec.data_type = 'ARRAY' THEN
          EXECUTE format(
            'ALTER TABLE %I ALTER COLUMN %I DROP DEFAULT',
            rec.table_name,
            rec.column_name
          );
          EXECUTE format(
            'ALTER TABLE %I ALTER COLUMN %I TYPE JSONB USING COALESCE(to_jsonb(%I), ''[]''::jsonb)',
            rec.table_name,
            rec.column_name,
            rec.column_name
          );
          EXECUTE format(
            'ALTER TABLE %I ALTER COLUMN %I SET DEFAULT ''[]''::jsonb',
            rec.table_name,
            rec.column_name
          );
        ELSIF rec.data_type IN ('text', 'character varying') THEN
          EXECUTE format(
            'ALTER TABLE %I ALTER COLUMN %I DROP DEFAULT',
            rec.table_name,
            rec.column_name
          );
          EXECUTE format(
            'ALTER TABLE %I ALTER COLUMN %I TYPE JSONB USING CASE WHEN %I IS NULL OR %I = '''' THEN ''[]''::jsonb ELSE to_jsonb(ARRAY[%I]) END',
            rec.table_name,
            rec.column_name,
            rec.column_name,
            rec.column_name,
            rec.column_name
          );
          EXECUTE format(
            'ALTER TABLE %I ALTER COLUMN %I SET DEFAULT ''[]''::jsonb',
            rec.table_name,
            rec.column_name
          );
        END IF;
      END LOOP;
    END $$
  `);
  // Backfill posts.substitutions from per-ingredient substitution field in posts.ingredients
  // Produces [{ name, substitutions: [string] }] format and strips key from ingredients JSONB
  await run(`
    UPDATE posts
    SET
      substitutions = (
        SELECT COALESCE(
          jsonb_agg(
            jsonb_build_object(
              'name', elem->>'name',
              'substitutions', jsonb_build_array(elem->>'substitution')
            )
          ) FILTER (
            WHERE elem->>'substitution' IS NOT NULL AND elem->>'substitution' != ''
          ),
          '[]'::jsonb
        )
        FROM jsonb_array_elements(COALESCE(ingredients, '[]'::jsonb)) AS elem
      ),
      ingredients = (
        SELECT COALESCE(
          jsonb_agg(elem - 'substitution'),
          '[]'::jsonb
        )
        FROM jsonb_array_elements(COALESCE(ingredients, '[]'::jsonb)) AS elem
      )
    WHERE post_type = 'recipe'
      AND (substitutions IS NULL OR substitutions = '[]'::jsonb)
  `);
  // Sync status column to recipes table
  await run(`ALTER TABLE recipes ADD COLUMN IF NOT EXISTS status VARCHAR(30) DEFAULT 'approved'`);
  await run(`ALTER TABLE recipes ADD COLUMN IF NOT EXISTS cuisine TEXT`);
  await run(`ALTER TABLE recipes ADD COLUMN IF NOT EXISTS cooking_time INTEGER`);
  await run(`ALTER TABLE recipes ADD COLUMN IF NOT EXISTS servings INTEGER`);
  await run(`ALTER TABLE recipes ADD COLUMN IF NOT EXISTS meal_type JSONB DEFAULT '[]'::jsonb`);
  await run(`ALTER TABLE recipes ADD COLUMN IF NOT EXISTS course_type JSONB DEFAULT '[]'::jsonb`);
  await run(`ALTER TABLE recipes ADD COLUMN IF NOT EXISTS food_category JSONB DEFAULT '[]'::jsonb`);
  await run(`ALTER TABLE recipes ADD COLUMN IF NOT EXISTS allergens JSONB DEFAULT '[]'::jsonb`);
  await run(`ALTER TABLE recipes ADD COLUMN IF NOT EXISTS dietary_tags JSONB DEFAULT '[]'::jsonb`);
  await run(`ALTER TABLE recipes ADD COLUMN IF NOT EXISTS substitutions JSONB DEFAULT '[]'::jsonb`);
  await run(`
    DO $$
    DECLARE
      rec record;
    BEGIN
      FOR rec IN
        SELECT table_name, column_name, data_type
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'recipes'
          AND column_name IN ('meal_type', 'course_type', 'food_category', 'allergens', 'dietary_tags', 'substitutions')
          AND data_type <> 'jsonb'
      LOOP
        IF rec.data_type = 'ARRAY' THEN
          EXECUTE format(
            'ALTER TABLE %I ALTER COLUMN %I DROP DEFAULT',
            rec.table_name,
            rec.column_name
          );
          EXECUTE format(
            'ALTER TABLE %I ALTER COLUMN %I TYPE JSONB USING COALESCE(to_jsonb(%I), ''[]''::jsonb)',
            rec.table_name,
            rec.column_name,
            rec.column_name
          );
          EXECUTE format(
            'ALTER TABLE %I ALTER COLUMN %I SET DEFAULT ''[]''::jsonb',
            rec.table_name,
            rec.column_name
          );
        ELSIF rec.data_type IN ('text', 'character varying') THEN
          EXECUTE format(
            'ALTER TABLE %I ALTER COLUMN %I DROP DEFAULT',
            rec.table_name,
            rec.column_name
          );
          EXECUTE format(
            'ALTER TABLE %I ALTER COLUMN %I TYPE JSONB USING CASE WHEN %I IS NULL OR %I = '''' THEN ''[]''::jsonb ELSE to_jsonb(ARRAY[%I]) END',
            rec.table_name,
            rec.column_name,
            rec.column_name,
            rec.column_name,
            rec.column_name
          );
          EXECUTE format(
            'ALTER TABLE %I ALTER COLUMN %I SET DEFAULT ''[]''::jsonb',
            rec.table_name,
            rec.column_name
          );
        END IF;
      END LOOP;
    END $$
  `);
  // Backfill substitutions for existing recipe records from posts.substitutions
  await run(`
    UPDATE recipes r
    SET substitutions = COALESCE(p.substitutions, '[]'::jsonb)
    FROM posts p
    WHERE p.id = r.user_post_id
      AND (r.substitutions IS NULL OR r.substitutions = '[]'::jsonb)
      AND (p.substitutions IS NOT NULL AND p.substitutions != '[]'::jsonb)
  `);

  // ── Backfill all existing approved posts ──────────────────────────────────

  // 1. Set reviewed_at = created_at for approved posts missing it
  //    (so feed priority via reviewed_at works for old posts)
  await run(`
    UPDATE posts
    SET reviewed_at = created_at
    WHERE LOWER(COALESCE(status, 'approved')) = 'approved'
      AND reviewed_at IS NULL
  `);

  // 2. Ensure every approved recipe post has a row in the recipes table
  //    (covers posts approved before the new approvePost logic was added)
  await run(`
    INSERT INTO recipes (
      recipe_id, user_post_id, title,
      food_image, cuisine, cooking_time, servings,
      ingredients, instructions,
      meal_type, course_type, food_category,
      allergens, dietary_tags, substitutions,
      source, status, reviewed_at, created_at
    )
    SELECT
      gen_random_uuid(),
      p.id,
      COALESCE(p.title, p.description, 'Untitled Recipe'),
      p.image_url,
      p.cuisine,
      p.cooking_time::TEXT,
      p.servings,
      COALESCE(p.ingredients, '[]'::jsonb),
      ${instructionsAsTextArraySql("p.instructions")},
      COALESCE(p.meal_type,     '[]'::jsonb),
      COALESCE(p.course_type,   '[]'::jsonb),
      COALESCE(p.food_category, '[]'::jsonb),
      COALESCE(p.allergens,     '[]'::jsonb),
      COALESCE(p.dietary_tags,  '[]'::jsonb),
      COALESCE(p.substitutions, '[]'::jsonb),
      'user',
      'approved',
      COALESCE(p.reviewed_at, p.created_at),
      p.created_at
    FROM posts p
    WHERE p.post_type = 'recipe'
      AND LOWER(COALESCE(p.status, 'approved')) = 'approved'
      AND p.is_active = TRUE
      AND NOT EXISTS (
        SELECT 1 FROM recipes r WHERE r.user_post_id = p.id
      )
  `);

  // 3. Sync all existing recipes rows with latest post data
  //    (updates title, images, metadata, and substitutions from the linked post)
  await run(`
    UPDATE recipes r
    SET
      title         = COALESCE(p.title, p.description, 'Untitled Recipe'),
      food_image    = p.image_url,
      cuisine       = p.cuisine,
      cooking_time  = p.cooking_time::TEXT,
      servings      = p.servings,
      ingredients   = COALESCE(p.ingredients,   '[]'::jsonb),
      instructions  = ${instructionsAsTextArraySql("p.instructions")},
      meal_type     = COALESCE(p.meal_type,     '[]'::jsonb),
      course_type   = COALESCE(p.course_type,   '[]'::jsonb),
      food_category = COALESCE(p.food_category, '[]'::jsonb),
      allergens     = COALESCE(p.allergens,     '[]'::jsonb),
      dietary_tags  = COALESCE(p.dietary_tags,  '[]'::jsonb),
      substitutions = COALESCE(p.substitutions, '[]'::jsonb),
      status        = 'approved',
      reviewed_at   = COALESCE(p.reviewed_at, p.created_at)
    FROM posts p
    WHERE p.id = r.user_post_id
      AND LOWER(COALESCE(p.status, 'approved')) = 'approved'
  `);

  // 4. Backfill posts from recipes when legacy recipe rows still carry the instruction/ingredient data.
  //    This keeps old recipe posts expandable in the RecipeDetail screen even if the original post row is sparse.
  await run(`
    UPDATE posts p
    SET
      ingredients = CASE
        WHEN COALESCE(jsonb_array_length(COALESCE(p.ingredients, '[]'::jsonb)), 0) = 0
          THEN COALESCE(r.ingredients, '[]'::jsonb)
        ELSE p.ingredients
      END,
      instructions = CASE
        WHEN ${instructionsCountSql("p.instructions")} = 0
          THEN COALESCE(r.instructions, ARRAY[]::TEXT[])
        ELSE ${instructionsAsTextArraySql("p.instructions")}
      END
    FROM recipes r
    WHERE r.user_post_id = p.id
      AND LOWER(COALESCE(p.status, 'approved')) = 'approved'
      AND p.is_active = TRUE
      AND (
        COALESCE(jsonb_array_length(COALESCE(p.ingredients, '[]'::jsonb)), 0) = 0
        OR ${instructionsCountSql("p.instructions")} = 0
      )
      AND (
        COALESCE(jsonb_array_length(COALESCE(r.ingredients, '[]'::jsonb)), 0) > 0
        OR ${instructionsCountSql("r.instructions")} > 0
      )
  `);

  // Backfill moderation notifications for recent posts that may have missed route-level inserts
  await run(`
    INSERT INTO notifications (user_id, type, category, title, message, data, created_at)
    SELECT
      p.user_id,
      CASE LOWER(COALESCE(p.status, 'pending'))
        WHEN 'pending' THEN 'POST_UNDER_REVIEW'
        WHEN 'approved' THEN 'POST_ACCEPTED'
        WHEN 'rejected' THEN 'POST_REJECTED'
        WHEN 'revision' THEN 'POST_NEEDS_REVISION'
      END AS type,
      'system',
      CASE LOWER(COALESCE(p.status, 'pending'))
        WHEN 'pending' THEN 'Post Under Review'
        WHEN 'approved' THEN 'Post Accepted'
        WHEN 'rejected' THEN 'Post Rejected'
        WHEN 'revision' THEN 'Post Needs Revision'
      END AS title,
      CASE LOWER(COALESCE(p.status, 'pending'))
        WHEN 'pending' THEN 'Under Review: Wait for the admin to review your post. ' || TO_CHAR(COALESCE(p.created_at, NOW()) AT TIME ZONE 'Asia/Manila', 'Mon DD, YYYY HH12:MI AM')
        WHEN 'approved' THEN 'Accepted: Your post was accepted! It is now visible to the community.'
        WHEN 'rejected' THEN 'Rejected: Your post was rejected due to community guidelines.'
        WHEN 'revision' THEN 'Needs Revision: Your post needs revision. Admin remarks: ' || COALESCE(NULLIF(TRIM(p.admin_remarks), ''), 'No remarks provided.')
      END AS message,
      jsonb_build_object(
        'post_id', p.id,
        'current_status', LOWER(COALESCE(p.status, 'pending')),
        'post_type', COALESCE(p.post_type, 'standard'),
        'admin_remarks', p.admin_remarks
      ),
      COALESCE(p.reviewed_at, p.created_at, NOW())
    FROM posts p
    WHERE p.user_id IS NOT NULL
      AND LOWER(COALESCE(p.status, 'pending')) IN ('pending', 'approved', 'rejected', 'revision')
      AND COALESCE(p.created_at, NOW()) >= NOW() - INTERVAL '30 days'
      AND NOT EXISTS (
        SELECT 1 FROM notifications n
        WHERE n.user_id = p.user_id
          AND n.type = CASE LOWER(COALESCE(p.status, 'pending'))
            WHEN 'pending' THEN 'POST_UNDER_REVIEW'
            WHEN 'approved' THEN 'POST_ACCEPTED'
            WHEN 'rejected' THEN 'POST_REJECTED'
            WHEN 'revision' THEN 'POST_NEEDS_REVISION'
          END
          AND n.data->>'post_id' = p.id::text
      )
  `);

  // --- blocked_users column on users table ---
  await run(`ALTER TABLE users ADD COLUMN IF NOT EXISTS blocked_users UUID[] DEFAULT '{}'`);

  // --- user_reports (table already exists, no-op) ---
  await run(`
    CREATE TABLE IF NOT EXISTS user_reports (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      reporter_id UUID NOT NULL,
      reported_user UUID NOT NULL,
      reason TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);

  // --- post_comments: reply support ---
  await run(`ALTER TABLE post_comments ADD COLUMN IF NOT EXISTS parent_comment_id UUID`);
  await run(`ALTER TABLE post_comments ADD COLUMN IF NOT EXISTS replies_count INTEGER DEFAULT 0`);
  await run(`ALTER TABLE post_comments ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ`);
  await run(`CREATE INDEX IF NOT EXISTS idx_post_comments_parent_comment_id ON post_comments (parent_comment_id)`);
  await run(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'post_comments_parent_comment_id_fkey'
      ) THEN
        ALTER TABLE post_comments
          ADD CONSTRAINT post_comments_parent_comment_id_fkey
          FOREIGN KEY (parent_comment_id)
          REFERENCES post_comments(id)
          ON DELETE CASCADE;
      END IF;
    EXCEPTION
      WHEN duplicate_object THEN
        NULL;
    END $$;
  `);
  await run(`
    UPDATE posts p
    SET comments_count = ${topLevelCommentsCountSql("p")}
  `);

  // --- comment_reports ---
  await run(`
    CREATE TABLE IF NOT EXISTS comment_reports (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      comment_id UUID NOT NULL,
      reporter_id UUID NOT NULL,
      reason TEXT NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(comment_id, reporter_id)
    )
  `);

  // --- comment_likes (ensure with unique constraint) ---
  await run(`
    CREATE TABLE IF NOT EXISTS comment_likes (
      comment_id UUID NOT NULL,
      user_id UUID NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      PRIMARY KEY (comment_id, user_id)
    )
  `);
  await run(`CREATE UNIQUE INDEX IF NOT EXISTS comment_likes_unique ON comment_likes (comment_id, user_id)`);

  // --- muted_users column on users table ---
  await run(`ALTER TABLE users ADD COLUMN IF NOT EXISTS muted_users UUID[] DEFAULT '{}'`);

  // --- followers_count / following_count: trigger to keep cached columns in sync ---
  await run(`
    CREATE OR REPLACE FUNCTION sync_follower_counts()
    RETURNS TRIGGER AS $$
    BEGIN
      IF TG_OP = 'INSERT' THEN
        IF NEW.status = 'accepted' THEN
          UPDATE users SET followers_count = followers_count + 1 WHERE user_id = NEW.following_id;
          UPDATE users SET following_count = following_count + 1 WHERE user_id = NEW.follower_id;
        END IF;
      ELSIF TG_OP = 'UPDATE' THEN
        IF OLD.status != 'accepted' AND NEW.status = 'accepted' THEN
          UPDATE users SET followers_count = followers_count + 1 WHERE user_id = NEW.following_id;
          UPDATE users SET following_count = following_count + 1 WHERE user_id = NEW.follower_id;
        ELSIF OLD.status = 'accepted' AND NEW.status != 'accepted' THEN
          UPDATE users SET followers_count = GREATEST(0, followers_count - 1) WHERE user_id = OLD.following_id;
          UPDATE users SET following_count = GREATEST(0, following_count - 1) WHERE user_id = OLD.follower_id;
        END IF;
      ELSIF TG_OP = 'DELETE' THEN
        IF OLD.status = 'accepted' THEN
          UPDATE users SET followers_count = GREATEST(0, followers_count - 1) WHERE user_id = OLD.following_id;
          UPDATE users SET following_count = GREATEST(0, following_count - 1) WHERE user_id = OLD.follower_id;
        END IF;
      END IF;
      RETURN COALESCE(NEW, OLD);
    END;
    $$ LANGUAGE plpgsql;
  `);
  await run(`
    CREATE OR REPLACE TRIGGER trg_sync_follower_counts
    AFTER INSERT OR UPDATE OR DELETE ON user_followers
    FOR EACH ROW EXECUTE FUNCTION sync_follower_counts()
  `);

  // --- backfill: sync only rows where cached counts don't match live counts ---
  await run(`
    UPDATE users u SET
      followers_count = (SELECT COUNT(*) FROM user_followers WHERE following_id = u.user_id AND status = 'accepted'),
      following_count = (SELECT COUNT(*) FROM user_followers WHERE follower_id  = u.user_id AND status = 'accepted')
    WHERE u.followers_count IS DISTINCT FROM (SELECT COUNT(*) FROM user_followers WHERE following_id = u.user_id AND status = 'accepted')
       OR u.following_count IS DISTINCT FROM (SELECT COUNT(*) FROM user_followers WHERE follower_id  = u.user_id AND status = 'accepted')
  `);
})();

/**
 * GET /feed
 * Get feed posts - only from users the current user follows
 * Optimized for low latency
 */
router.get("/", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.user_id;
    const { limit = 15, before, order } = req.query;
    const parsedLimit = Math.min(Math.max(parseInt(limit, 10) || 15, 1), 50);
    const shouldRandomize = order === "random" && !before;

    const params = [userId, parsedLimit];
    const beforeClause = before ? `AND p.created_at < $3::timestamptz` : "";
    if (before) params.push(before);

    const result = await query(
      `
      WITH latest_posts AS (
      SELECT
        p.id,
        p.title,
        p.description,
        p.image_url,
        p.video_url,
        COALESCE(p.post_type, 'standard') AS post_type,
        COALESCE(p.tags, ARRAY[]::TEXT[]) AS tags,
        COALESCE(p.ingredients, '[]'::jsonb) AS ingredients,
        COALESCE(r.instructions, ${instructionsAsTextArraySql("p.instructions")}, ARRAY[]::TEXT[]) AS instructions,
        COALESCE(p.likes_count, 0) AS likes_count,
        ${topLevelCommentsCountSql("p")} AS comments_count,
        COALESCE(p.visibility, 'public') AS visibility,
        p.cuisine, p.cooking_time, p.servings,
        p.meal_type, p.course_type, p.food_category, p.allergens, p.dietary_tags,
        TO_CHAR(p.created_at AT TIME ZONE 'Asia/Manila', 'YYYY-MM-DD"T"HH24:MI:SS.US+08:00') AS created_at,
        u.user_id,
        u.username,
        u.display_name,
        u.first_name,
        u.last_name,
        u.profile_image_url,
        COALESCE(u.is_verified, FALSE) AS is_verified,
        COALESCE(u.subscription_tier, 'free') AS subscription_tier,
        EXISTS(SELECT 1 FROM post_likes pl WHERE pl.post_id = p.id AND pl.user_id = $1) AS is_liked,
        EXISTS(SELECT 1 FROM post_bookmarks pb WHERE pb.post_id = p.id AND pb.user_id = $1) AS is_bookmarked,
        (SELECT status FROM user_followers uf WHERE uf.follower_id = $1 AND uf.following_id = p.user_id) AS follow_status
      FROM posts p
      JOIN users u ON p.user_id = u.user_id
      LEFT JOIN recipes r ON r.user_post_id = p.id
      WHERE p.is_active = TRUE
        AND LOWER(COALESCE(p.status, 'approved')) = 'approved'
        ${beforeClause}
        AND NOT (p.user_id = ANY(
          SELECT unnest(muted_users) FROM users WHERE user_id = $1
        ))
        AND NOT (p.user_id = ANY(
          SELECT unnest(blocked_users) FROM users WHERE user_id = $1
        ))
        AND NOT (p.user_id IN (
          SELECT user_id FROM users WHERE $1::uuid = ANY(blocked_users)
        ))
        AND (
          p.user_id = $1
          OR COALESCE(p.visibility, 'public') = 'public'
          OR (
            COALESCE(p.visibility, 'public') = 'followers'
            AND EXISTS(
              SELECT 1 FROM user_followers uf
              WHERE uf.follower_id = $1 AND uf.following_id = p.user_id AND uf.status = 'accepted'
            )
          )
        )
      ORDER BY p.created_at DESC
      LIMIT $2
      )
      SELECT * FROM latest_posts
      ORDER BY ${shouldRandomize ? "RANDOM()" : "created_at DESC"}
      `,
      params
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
      steps: row.instructions || [],
      likesCount: row.likes_count,
      commentsCount: row.comments_count,
      visibility: row.visibility,
      postType: row.post_type,
      cuisine: row.cuisine,
      cookingTime: row.cooking_time,
      servings: row.servings,
      mealType: row.meal_type || [],
      course: row.course_type || [],
      foodCategory: row.food_category || [],
      allergens: row.allergens || [],
      dietaryTags: row.dietary_tags || [],
      isLiked: row.is_liked,
      isBookmarked: row.is_bookmarked,
      createdAt: row.created_at,
      user: {
        id: row.user_id,
        name: row.display_name || [row.first_name, row.last_name].filter(Boolean).join(" ") || row.username,
        avatar: row.profile_image_url,
        isVerified: row.is_verified,
        isPremium: row.subscription_tier === 'premium',
        subscription_tier: row.subscription_tier || 'free',
        isFollowing: row.follow_status === 'accepted',
        followStatus: row.follow_status || 'none',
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
    const {
      title, description, image, video, tags,
      ingredients, instructions, methods, visibility,
      post_type,
      cuisine, cooking_time, servings,
      meal_type, course_type, food_category,
      allergens, dietary_tags, substitutions,
    } = req.body;

    const rawInstructions = instructions ?? methods;

    if (!title && !description) {
      return res.status(400).json({ error: "A title or caption is required." });
    }

    const safeVisibility = ["public", "followers", "private"].includes(visibility) ? visibility : "public";
    const safePostType   = post_type === "recipe" ? "recipe" : "standard";
    const safeTitle      = safePostType === "recipe"
      ? String(title ?? description ?? "").trim() || "Untitled Recipe"
      : (title || null);

    const createdPost = await createPost({
      user_id:      userId,
      title:        safeTitle,
      description:  description  || null,
      image_url:    image        || null,
      video_url:    video        || null,
      post_type:    safePostType,
      visibility:   safeVisibility,
      tags:         Array.isArray(tags) ? tags : [],
      ingredients:  Array.isArray(ingredients) ? ingredients : [],
      instructions: normalizeInstructionPayload(rawInstructions),
      cuisine:      cuisine      || null,
      cooking_time: cooking_time != null ? Number(cooking_time) : null,
      servings:     servings     != null ? Number(servings)     : null,
      meal_type:    meal_type    ?? [],
      course_type:  course_type  ?? [],
      food_category: food_category ?? [],
      allergens:    allergens    ?? [],
      dietary_tags: dietary_tags ?? [],
    });

    // Respond immediately — notification fires in the background
    res.status(201).json({
      id: createdPost.post_id,
      status: "pending",
      message: "Post submitted for review. It will appear in the feed once approved.",
    });

    createPostModerationNotification({
      userId,
      postId: createdPost.post_id,
      currentStatus: "pending",
      postType: safePostType,
      submittedAt: createdPost.created_at,
    }).catch((err) => console.error("post moderation notification error:", err));
  } catch (err) {
    console.error("Create post error:", err);
    return res.status(500).json({ error: err.message || "Internal server error." });
  }
});

/**
 * GET /feed/posts/my
 * Returns the current user's own posts with full status info (pending, approved, rejected, etc.)
 */
router.get("/posts/my", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.user_id;
    const { limit = 50, offset = 0 } = req.query;

    const result = await query(
      `SELECT
        p.id,
        p.title,
        p.description,
        p.image_url,
        p.video_url,
        p.post_type,
        p.visibility,
        p.status,
        p.rejection_reason,
        p.admin_remarks,
        p.edit_attempts,
        p.tags,
        COALESCE(NULLIF(p.ingredients, '[]'::jsonb), r.ingredients, '[]'::jsonb) AS ingredients,
        COALESCE(r.instructions, ${instructionsAsTextArraySql("p.instructions")}, ARRAY[]::TEXT[]) AS instructions,
        p.cuisine,
        p.cooking_time,
        p.servings,
        p.meal_type,
        p.course_type,
        p.food_category,
        p.allergens,
        p.dietary_tags,
        TO_CHAR(p.created_at AT TIME ZONE 'Asia/Manila', 'YYYY-MM-DD"T"HH24:MI:SS+08:00') AS created_at,
        TO_CHAR(p.updated_at AT TIME ZONE 'Asia/Manila', 'YYYY-MM-DD"T"HH24:MI:SS+08:00') AS updated_at,
        COALESCE(p.likes_count, 0)    AS likes_count,
        ${topLevelCommentsCountSql("p")} AS comments_count,
        EXISTS(SELECT 1 FROM post_likes pl WHERE pl.post_id = p.id AND pl.user_id = $1) AS is_liked,
        EXISTS(SELECT 1 FROM post_bookmarks pb WHERE pb.post_id = p.id AND pb.user_id = $1) AS is_bookmarked,
        u.user_id,
        u.username,
        u.display_name,
        u.first_name,
        u.last_name,
        u.profile_image_url,
        COALESCE(u.is_verified, FALSE) AS is_verified,
        COALESCE(u.subscription_tier, 'free') AS subscription_tier
      FROM posts p
      JOIN users u ON p.user_id = u.user_id
      LEFT JOIN recipes r ON r.user_post_id = p.id
      WHERE p.user_id = $1
        AND p.is_active = TRUE
        AND LOWER(COALESCE(p.status, 'approved')) NOT IN ('rejected', 'permanently_rejected')
      ORDER BY p.created_at DESC
      LIMIT $2 OFFSET $3`,
      [userId, parseInt(limit), parseInt(offset)]
    );

    const posts = result.rows.map((row) => ({
      id:              row.id,
      title:           row.title,
      description:     row.description,
      image:           row.image_url,
      video:           row.video_url,
      postType:        row.post_type,
      visibility:      row.visibility,
      status:          row.status?.toLowerCase(),
      rejectionReason: row.rejection_reason ?? row.admin_remarks ?? null,
      adminRemarks:    row.admin_remarks ?? null,
      editAttempts:    row.edit_attempts ?? 0,
      canResubmit:     row.status?.toLowerCase() === "revision" && !!(row.rejection_reason ?? row.admin_remarks) && (row.edit_attempts ?? 0) < 1,
      tags:            row.tags         || [],
      ingredients:     row.ingredients  || [],
      instructions:    row.instructions || [],
      steps:           row.instructions || [],
      cuisine:         row.cuisine,
      cookingTime:     row.cooking_time,
      servings:        row.servings,
      mealType:        row.meal_type     || [],
      course:          row.course_type   || [],
      foodCategory:    row.food_category || [],
      allergens:       row.allergens     || [],
      dietaryTags:     row.dietary_tags  || [],
      likesCount:      row.likes_count,
      commentsCount:   row.comments_count,
      isLiked:         row.is_liked,
      isBookmarked:    row.is_bookmarked,
      createdAt:       row.created_at,
      updatedAt:       row.updated_at,
      user: {
        id:          row.user_id,
        name:        row.display_name || [row.first_name, row.last_name].filter(Boolean).join(" ") || row.username,
        avatar:      row.profile_image_url ?? null,
        isVerified:  row.is_verified,
        isPremium:   row.subscription_tier === 'premium',
        subscription_tier: row.subscription_tier || 'free',
        isFollowing: true,
        followStatus: 'accepted',
      },
    }));

    return res.json(posts);
  } catch (err) {
    console.error("Get my posts error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * GET /feed/posts/recipe-options
 * Returns the static option lists used by the create/edit recipe form.
 */
router.get("/posts/recipe-options", authMiddleware, (req, res) => {
  return res.json({
    cuisines:       ["Filipino", "American", "Chinese", "Italian", "Japanese", "Korean", "Indian", "Mexican", "Thai", "Spanish", "French", "Middle Eastern", "Other"],
    mealTypes:      ["All Day", "Breakfast", "Brunch", "Lunch", "Dinner", "Snack", "Midnight Snack"],
    courses:        ["Appetizer", "Starch", "Main Course", "Side Course", "Palate Cleanser", "Dessert", "Soup", "Salad"],
    foodCategories: ["Legumes", "Bread", "Rice", "Fruit", "Protein", "Grain", "Egg", "Vegetable", "Nuts", "Seafood", "Beverage", "Dairy", "Condiment", "Noodles", "Pasta", "Rice Cake"],
    allergens:      ["Contains Nuts", "Contains Gluten", "Contains Dairy", "Contains Eggs", "Contains Shellfish", "Contains Soy", "Contains Sesame", "Dairy-Free", "Gluten-Free", "Nut-Free"],
    dietaryTags:    ["High-Protein", "High-Carb", "Dairy-Free", "Pescatarian", "Vegetarian", "Vegan", "Egg-Free", "Soy-Free", "Shellfish-Free", "Gluten-Free", "Nut-Free", "Low-Carb", "Keto-Friendly"],
    units:          ["g", "kg", "mg", "oz", "lb", "ml", "L", "cups", "tbsp", "tsp", "pcs", "cloves", "slices", "leaves", "stalks", "pinch"],
  });
});

/**
 * GET /feed/posts/:id
 * Get a single post by ID.
 */
router.get("/posts/:id", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.user_id;
    const postId = req.params.id;

    const result = await query(
      `SELECT
        p.id, p.title, p.description, p.image_url, p.video_url,
        COALESCE(p.tags, ARRAY[]::TEXT[]) AS tags,
        COALESCE(p.ingredients, '[]'::jsonb) AS ingredients,
        COALESCE(r.instructions, ${instructionsAsTextArraySql("p.instructions")}, ARRAY[]::TEXT[]) AS instructions,
        COALESCE(p.likes_count, 0) AS likes_count,
        ${topLevelCommentsCountSql("p")} AS comments_count,
        COALESCE(p.visibility, 'public') AS visibility,
        COALESCE(p.post_type, 'standard') AS post_type,
        p.status, p.rejection_reason, p.admin_remarks, p.edit_attempts,
        p.cuisine, p.cooking_time, p.servings,
        p.meal_type, p.course_type, p.food_category, p.allergens, p.dietary_tags,
        TO_CHAR(p.created_at AT TIME ZONE 'Asia/Manila', 'YYYY-MM-DD"T"HH24:MI:SS+08:00') AS created_at,
        u.user_id, u.username, u.display_name, u.first_name, u.last_name,
        u.profile_image_url, COALESCE(u.is_verified, FALSE) AS is_verified,
        COALESCE(u.subscription_tier, 'free') AS subscription_tier,
        EXISTS(SELECT 1 FROM post_likes pl WHERE pl.post_id = p.id AND pl.user_id = $1) AS is_liked,
        EXISTS(SELECT 1 FROM post_bookmarks pb WHERE pb.post_id = p.id AND pb.user_id = $1) AS is_bookmarked,
        (SELECT status FROM user_followers uf WHERE uf.follower_id = $1 AND uf.following_id = p.user_id) AS follow_status
      FROM posts p
      JOIN users u ON p.user_id = u.user_id
      LEFT JOIN recipes r ON r.user_post_id = p.id
      WHERE p.id = $2 AND p.is_active = TRUE`,
      [userId, postId]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: "Post not found." });
    }

    const row = result.rows[0];
    const isOwner = row.user_id === userId;

    // Non-owners cannot view posts that are not approved
    const status = (row.status ?? 'approved').toLowerCase();
    if (!isOwner && status !== 'approved') {
      return res.status(404).json({ error: "Post not found." });
    }

    return res.json({
      id:           row.id,
      title:        row.title,
      description:  row.description,
      image:        row.image_url,
      video:        row.video_url,
      tags:         row.tags || [],
      ingredients:  row.ingredients || [],
      instructions: row.instructions || [],
      steps:        row.instructions || [],
      likesCount:   row.likes_count,
      commentsCount: row.comments_count,
      visibility:   row.visibility,
      postType:     row.post_type,
      isLiked:      row.is_liked,
      isBookmarked: row.is_bookmarked,
      createdAt:    row.created_at,
      cuisine:      row.cuisine,
      cookingTime:  row.cooking_time,
      servings:     row.servings,
      mealType:     row.meal_type || [],
      course:       row.course_type || [],
      foodCategory: row.food_category || [],
      allergens:    row.allergens || [],
      dietaryTags:  row.dietary_tags || [],
      ...(isOwner ? {
        status:          row.status?.toLowerCase(),
        rejectionReason: row.rejection_reason ?? row.admin_remarks ?? null,
        editAttempts:    row.edit_attempts ?? 0,
        canResubmit:     row.status?.toLowerCase() === 'revision' && !!(row.rejection_reason ?? row.admin_remarks) && (row.edit_attempts ?? 0) < 1,
      } : {}),
      user: {
        id:          row.user_id,
        name:        row.display_name || [row.first_name, row.last_name].filter(Boolean).join(" ") || row.username,
        avatar:      row.profile_image_url,
        isVerified:  row.is_verified,
        isPremium:   row.subscription_tier === 'premium',
        subscription_tier: row.subscription_tier || 'free',
        isFollowing: row.follow_status === 'accepted',
        followStatus: row.follow_status || 'none',
      },
    });
  } catch (err) {
    console.error("Get post by id error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * PATCH /feed/posts/:id/resubmit
 * User edits a rejected post and resubmits for review (one chance only).
 */
router.patch("/posts/:id/resubmit", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.user_id;
    const postId = req.params.id;

    const {
      title, description, image, video,
      cuisine, cooking_time, servings,
      meal_type, course_type, food_category,
      allergens, dietary_tags,
      ingredients, instructions, substitutions,
    } = req.body;

    const result = await resubmitPost({
      post_id:      postId,
      user_id:      userId,
      title:        title        || null,
      description:  description  || null,
      image_url:    image        || null,
      video_url:    video        || null,
      cuisine, cooking_time, servings,
      meal_type, course_type, food_category,
      allergens, dietary_tags,
      ingredients:  ingredients  || [],
      instructions: instructions || null,
      substitutions: substitutions || [],
    });

    // Respond immediately — notification fires in the background
    res.json({
      message: "Post resubmitted for review. This was your one edit chance.",
      status: "pending",
    });

    createPostModerationNotification({
      userId,
      postId: result.post_id,
      currentStatus: "pending",
      postType: result.post_type || "standard",
      submittedAt: new Date().toISOString(),
    }).catch((err) => console.error("post moderation resubmit notification error:", err));
  } catch (err) {
    console.error("Resubmit post error:", err);
    return res.status(400).json({ error: err.message });
  }
});

/**
 * DELETE /feed/posts/:id
 * Deletes from posts AND recipes (if a linked recipe row exists).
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

    // Cascade delete from recipes table if this was a recipe post
    await query(`DELETE FROM recipes WHERE user_post_id = $1`, [postId]);

    return res.json({ message: "Post deleted." });
  } catch (err) {
    console.error("Delete post error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * PATCH /feed/posts/:id
 * Edit a post. Owner only.
 * Recipe posts: title, description, ingredients, instructions, image, video.
 * Simple posts: description, image, video.
 */
router.patch("/posts/:id", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.user_id;
    const postId = req.params.id;
    const { title, description, ingredients, instructions, image, video } = req.body;

    // Verify ownership and get current state
    const check = await query(
      `SELECT id, title, ingredients, instructions FROM posts
       WHERE id = $1 AND user_id = $2 AND is_active = TRUE`,
      [postId, userId]
    );
    if (check.rowCount === 0) {
      return res.status(404).json({ error: "Post not found or not authorized." });
    }

    const existing = check.rows[0];
    const existingIngredients = existing.ingredients || [];
    const existingInstructions = existing.instructions || [];
    const isRecipePost =
      (Array.isArray(existingIngredients) && existingIngredients.length > 0) ||
      (Array.isArray(existingInstructions) && existingInstructions.length > 0);

    // Build dynamic media SET clauses (only update if key was present in request body)
    const buildMediaClauses = (startIdx) => {
      const mediaSet = [];
      const mediaParams = [];
      let idx = startIdx;
      if (image !== undefined) {
        mediaSet.push(`image_url = $${idx++}`);
        mediaParams.push(image ?? null);
      }
      if (video !== undefined) {
        mediaSet.push(`video_url = $${idx++}`);
        mediaParams.push(video ?? null);
      }
      return { mediaSet, mediaParams, nextIdx: idx };
    };

    let updated;
    if (isRecipePost) {
      const ingredientsJson = Array.isArray(ingredients) ? JSON.stringify(ingredients) : null;
      const normalizedInstructions = normalizeInstructionPayload(instructions);
      const { mediaSet, mediaParams, nextIdx } = buildMediaClauses(5);
      const mediaClause = mediaSet.length > 0 ? `, ${mediaSet.join(", ")}` : "";
      const result = await query(
        `UPDATE posts
         SET title = $1, description = $2, ingredients = $3::jsonb, instructions = $4::text[]
             ${mediaClause}, updated_at = NOW()
         WHERE id = $${nextIdx} AND user_id = $${nextIdx + 1}
         RETURNING id, title, description, image_url, video_url, tags,
                   ingredients, instructions, visibility, likes_count, comments_count, created_at`,
        [title ?? null, description ?? null, ingredientsJson, normalizedInstructions, ...mediaParams, postId, userId]
      );
      updated = result.rows[0];

      // Sync the linked recipe row if it exists
      await query(
        `UPDATE recipes SET title = $1, ingredients = $2::jsonb, instructions = $3::text[]
         WHERE user_post_id = $4`,
        [title ?? existing.title, ingredientsJson, normalizedInstructions, postId]
      );
    } else {
      const { mediaSet, mediaParams, nextIdx } = buildMediaClauses(2);
      const mediaClause = mediaSet.length > 0 ? `, ${mediaSet.join(", ")}` : "";
      const result = await query(
        `UPDATE posts SET description = $1${mediaClause}, updated_at = NOW()
         WHERE id = $${nextIdx} AND user_id = $${nextIdx + 1}
         RETURNING id, title, description, image_url, video_url, tags,
                   ingredients, instructions, visibility, likes_count, comments_count, created_at`,
        [description ?? null, ...mediaParams, postId, userId]
      );
      updated = result.rows[0];
    }

    return res.json({
      id:           updated.id,
      title:        updated.title ?? null,
      description:  updated.description ?? null,
      image:        updated.image_url ?? null,
      video:        updated.video_url ?? null,
      tags:         updated.tags || [],
      ingredients:  updated.ingredients || [],
      instructions: updated.instructions || [],
      steps:        updated.instructions || [],
      visibility:   updated.visibility,
      likesCount:   updated.likes_count ?? 0,
      commentsCount: updated.comments_count ?? 0,
      createdAt:    toPhISO(updated.created_at),
    });
  } catch (err) {
    console.error("Edit post error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * PATCH /feed/posts/:id/visibility
 * Change post visibility. Owner only.
 */
router.patch("/posts/:id/visibility", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.user_id;
    const postId = req.params.id;
    const { visibility } = req.body;

    const safe = ["public", "followers", "private"].includes(visibility) ? visibility : null;
    if (!safe) return res.status(400).json({ error: "Invalid visibility value." });

    const result = await query(
      `UPDATE posts SET visibility = $1, updated_at = NOW()
       WHERE id = $2 AND user_id = $3 RETURNING id`,
      [safe, postId, userId]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: "Post not found or not authorized." });
    }

    return res.json({ visibility: safe });
  } catch (err) {
    console.error("Update visibility error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * POST /feed/users/:id/block
 * Block a user. Also removes any follow relationship between them.
 */
router.post("/users/:id/block", authMiddleware, async (req, res) => {
  try {
    const blockerId = req.user.user_id;
    const blockedId = req.params.id;

    if (blockerId === blockedId) {
      return res.status(400).json({ error: "Cannot block yourself." });
    }

    await query(
      `UPDATE users SET blocked_users = array_append(blocked_users, $2::uuid) WHERE user_id = $1 AND NOT ($2::uuid = ANY(blocked_users))`,
      [blockerId, blockedId]
    );

    // Remove any follow relationship in both directions
    await query(
      `DELETE FROM user_followers
       WHERE (follower_id = $1 AND following_id = $2)
          OR (follower_id = $2 AND following_id = $1)`,
      [blockerId, blockedId]
    );

    return res.json({ message: "User blocked." });
  } catch (err) {
    console.error("Block user error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * POST /feed/users/:id/report
 * Report a user. Inserts into reports table.
 */
router.post("/users/:id/report", authMiddleware, async (req, res) => {
  try {
    const reporterId = req.user.user_id;
    const reportedId = req.params.id;
    const { reason, reason_text } = req.body;

    // Validate the reported user exists
    const userResult = await query(
      `SELECT user_id FROM users WHERE user_id = $1 AND is_active = true`,
      [reportedId]
    );

    if (userResult.rows.length === 0) {
      return res.status(404).json({ error: "User not found." });
    }

    const reportResult = await query(
      `INSERT INTO reports (
        report_type,
        target_id,
        target_owner_user_id,
        reporter_user_id,
        reason_category,
        reason_text,
        status
      ) VALUES ('user', $1, $2, $3, $4, $5, 'pending')
       RETURNING report_id`,
      [reportedId, reportedId, reporterId, reason || null, reason_text || null]
    );

    createNotification({
      userId: reporterId,
      type: NotificationType.REPORT_SENT,
      title: "Reviewing your report",
      message: "Reviewing your report. Our team will check it shortly.",
      data: { report_id: reportResult.rows[0]?.report_id, reported_user_id: reportedId },
    }).catch((notifErr) => console.error("User report notification error:", notifErr));

    return res.json({ message: "User reported." });
  } catch (err) {
    if (err.code === "23505") {
      return res.status(409).json({ error: "You have already reported this user and it is still under review." });
    }
    console.error("Report user error:", err);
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

    const insert = await query(
      `INSERT INTO post_likes (post_id, user_id) VALUES ($1, $2) ON CONFLICT (post_id, user_id) DO NOTHING RETURNING *`,
      [postId, userId]
    );

    console.log(`[LIKE] post=${postId} user=${userId} inserted=${insert.rowCount}`);
    if (insert.rowCount > 0) {
      scheduleLikeNotification({ postId, likerId: userId });
    }

    // Always resync likes_count from actual post_likes rows (self-heals any drift)
    const confirmed = await query(
      `UPDATE posts SET likes_count = (SELECT COUNT(*) FROM post_likes WHERE post_id = $1) WHERE id = $1 RETURNING likes_count`,
      [postId]
    );
    return res.json({
      isLiked: true,
      likesCount: parseInt(confirmed.rows[0]?.likes_count ?? 0),
    });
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
    cancelLikeNotification({ postId, likerId: userId });
    // Always resync likes_count from actual post_likes rows (self-heals any drift)
    const confirmed = await query(
      `UPDATE posts SET likes_count = (SELECT COUNT(*) FROM post_likes WHERE post_id = $1) WHERE id = $1 RETURNING likes_count`,
      [postId]
    );
    return res.json({
      isLiked: false,
      likesCount: parseInt(confirmed.rows[0]?.likes_count ?? 0),
    });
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

    // ── Subscription limit: saved recipes ────────────────────────────────
    const tier = await getUserTier(userId);
    const limits = getLimits(tier);
    if (limits.bookmarks !== Infinity) {
      const countResult = await query(
        `SELECT COUNT(*) AS count FROM post_bookmarks WHERE user_id = $1`,
        [userId],
      );
      const currentCount = parseInt(countResult.rows[0]?.count || "0");
      if (currentCount >= limits.bookmarks) {
        return res.status(403).json({
          error: `Saved recipes limit reached (${limits.bookmarks}). Upgrade to save more.`,
          limit_reached: true,
          limit: limits.bookmarks,
          feature: "bookmarks",
        });
      }
    }
    // ─────────────────────────────────────────────────────────────────────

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
 * POST /feed/posts/:id/report
 */
router.post("/posts/:id/report", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.user_id;
    const postId = req.params.id;
    const { reason, reason_text } = req.body;

    // Fetch post to get owner and post_type
    const postResult = await query(
      `SELECT user_id, post_type FROM posts WHERE id = $1`,
      [postId]
    );

    if (postResult.rows.length === 0) {
      return res.status(404).json({ error: "Post not found." });
    }

    const post = postResult.rows[0];

    const reportResult = await query(
      `INSERT INTO reports (
        report_type,
        target_subtype,
        target_id,
        target_owner_user_id,
        reporter_user_id,
        reason_category,
        reason_text,
        status
      ) VALUES ('post', $1, $2, $3, $4, $5, $6, 'pending')
       RETURNING report_id`,
      [
        post.post_type || null,
        postId,
        post.user_id,
        userId,
        reason || null,
        reason_text || null,
      ]
    );

    createNotification({
      userId,
      type: NotificationType.REPORT_SENT,
      title: "Reviewing your report",
      message: "Reviewing your report. Our team will check it shortly.",
      data: { report_id: reportResult.rows[0]?.report_id, post_id: postId },
    }).catch((notifErr) => console.error("Report sent notification error:", notifErr));

    return res.json({ message: "Post reported." });
  } catch (err) {
    if (err.code === "23505") {
      return res.status(409).json({ error: "You have already reported this post and it is still under review." });
    }
    console.error("Report post error:", err);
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
 * POST /feed/recipes/:id/bookmark
 */
router.post("/recipes/:id/bookmark", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.user_id;
    const recipeId = req.params.id;

    await query(
      `INSERT INTO recipe_bookmarks (recipe_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [recipeId, userId]
    );

    return res.json({ message: "Recipe bookmarked." });
  } catch (err) {
    console.error("Bookmark recipe error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * DELETE /feed/recipes/:id/bookmark
 */
router.delete("/recipes/:id/bookmark", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.user_id;
    const recipeId = req.params.id;

    await query(
      `DELETE FROM recipe_bookmarks WHERE recipe_id = $1 AND user_id = $2`,
      [recipeId, userId]
    );

    return res.json({ message: "Recipe bookmark removed." });
  } catch (err) {
    console.error("Remove recipe bookmark error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * POST /feed/recipes/:id/report
 */
router.post("/recipes/:id/report", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.user_id;
    const recipeId = req.params.id;
    const { reason, reason_text, report_context } = req.body;

    const reportResult = await query(
      `INSERT INTO reports (
        report_type,
        target_subtype,
        target_id,
        target_owner_user_id,
        reporter_user_id,
        reason_category,
        reason_text,
        status
      ) VALUES ('recipe', $1, $2, NULL, $3, $4, $5, 'pending')
       ON CONFLICT DO NOTHING
       RETURNING report_id`,
      [report_context || null, recipeId, userId, reason || null, reason_text || null]
    );

    if (reportResult.rowCount === 0) {
      return res.status(409).json({ error: "You have already reported this recipe and it is still under review." });
    }

    createNotification({
      userId,
      type: NotificationType.REPORT_SENT,
      title: "Reviewing your report",
      message: "Reviewing your report. Our team will check it shortly.",
      data: { report_id: reportResult.rows[0]?.report_id, recipe_id: recipeId },
    }).catch((notifErr) => console.error("Recipe report notification error:", notifErr));

    return res.json({ message: "Recipe reported." });
  } catch (err) {
    console.error("Report recipe error:", err);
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
});

/**
 * GET /feed/posts/:postId/comments/:commentId/status
 * Resolve a notification target against the latest comment state.
 */
router.get("/posts/:postId/comments/:commentId/status", authMiddleware, async (req, res) => {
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
});

/**
 * POST /feed/posts/:id/comments
 */
router.post("/posts/:id/comments", authMiddleware, async (req, res) => {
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
});

/**
 * POST /feed/posts/:postId/comments/:commentId/like
 */
router.post("/posts/:postId/comments/:commentId/like", authMiddleware, async (req, res) => {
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
    cancelCommentLikeNotification({ commentId, likerId: userId });

    return res.json({ message: "Comment unliked." });
  } catch (err) {
    console.error("Unlike comment error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * DELETE /feed/posts/:postId/comments/:commentId
 * Soft-delete a comment or reply. Owner only.
 * Descendant replies are also treated as inactive.
 */
router.delete("/posts/:postId/comments/:commentId", authMiddleware, async (req, res) => {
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
});

/**
 * PATCH /feed/posts/:postId/comments/:commentId
 * Edit a comment or reply. Owner only.
 */
router.patch("/posts/:postId/comments/:commentId", authMiddleware, async (req, res) => {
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
});

/**
 * GET /feed/posts/:postId/comments/:commentId/replies
 * Get replies for a comment.
 */
router.get("/posts/:postId/comments/:commentId/replies", authMiddleware, async (req, res) => {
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
});

/**
 * POST /feed/posts/:postId/comments/:commentId/replies
 * Add a reply to a comment.
 */
router.post("/posts/:postId/comments/:commentId/replies", authMiddleware, async (req, res) => {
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
});

/**
 * POST /feed/posts/:postId/comments/:commentId/report
 * Report a comment.
 */
router.post("/posts/:postId/comments/:commentId/report", authMiddleware, async (req, res) => {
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
        p.video_url,
        p.tags,
        p.likes_count,
        ${topLevelCommentsCountSql("p")} AS comments_count,
        TO_CHAR(p.created_at AT TIME ZONE 'Asia/Manila', 'YYYY-MM-DD"T"HH24:MI:SS+08:00') AS created_at,
        COALESCE(p.post_type, 'standard') AS post_type,
        COALESCE(p.visibility, 'public') AS visibility,
        p.cuisine,
        p.cooking_time,
        p.servings,
        p.meal_type,
        p.course_type,
        p.food_category,
        p.allergens,
        p.dietary_tags,
        u.user_id,
        u.username,
        u.display_name,
        u.first_name,
        u.last_name,
        u.profile_image_url,
        COALESCE(u.is_verified, FALSE) as is_verified,
        COALESCE(u.subscription_tier, 'free') as subscription_tier,
        EXISTS(SELECT 1 FROM post_likes pl WHERE pl.post_id = p.id AND pl.user_id = $1) as is_liked,
        TRUE as is_bookmarked,
        (SELECT status FROM user_followers uf WHERE uf.follower_id = $1 AND uf.following_id = u.user_id) AS follow_status
      FROM posts p
      JOIN users u ON p.user_id = u.user_id
      JOIN post_bookmarks pb ON pb.post_id = p.id AND pb.user_id = $1
      WHERE p.is_active = TRUE
        AND LOWER(COALESCE(p.status, 'approved')) = 'approved'
      ORDER BY pb.created_at DESC
      `,
      [userId]
    );

    const posts = result.rows.map((row) => ({
      id: row.id,
      title: row.title,
      description: row.description,
      image: row.image_url,
      video: row.video_url,
      tags: row.tags || [],
      likesCount: row.likes_count,
      commentsCount: row.comments_count,
      isLiked: row.is_liked,
      isBookmarked: true,
      createdAt: row.created_at,
      postType: row.post_type,
      visibility: row.visibility,
      cuisine: row.cuisine,
      cookingTime: row.cooking_time,
      servings: row.servings,
      mealType: row.meal_type || [],
      course: row.course_type || [],
      foodCategory: row.food_category || [],
      allergens: row.allergens || [],
      dietaryTags: row.dietary_tags || [],
      user: {
        id: row.user_id,
        name: row.display_name || [row.first_name, row.last_name].filter(Boolean).join(" ") || row.username,
        avatar: row.profile_image_url,
        isVerified: row.is_verified,
        isPremium: row.subscription_tier === 'premium',
        subscription_tier: row.subscription_tier || 'free',
        isFollowing: row.follow_status === 'accepted',
        followStatus: row.follow_status || 'none',
      },
    }));

    return res.json(posts);
  } catch (err) {
    console.error("Get bookmarks error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

router.get("/users/followers", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.user_id;
    const result = await query(
      `SELECT
        u.user_id,
        u.username,
        u.display_name,
        u.first_name,
        u.last_name,
        u.profile_image_url,
        COALESCE(u.is_verified, FALSE) as is_verified,
        COALESCE(u.subscription_tier, 'free') as subscription_tier,
        EXISTS(
          SELECT 1 FROM user_followers uf2
          WHERE uf2.follower_id = $1 AND uf2.following_id = u.user_id AND uf2.status = 'accepted'
        ) as is_following_back,
        (u.last_login_at > now() - interval '30 minutes') as is_online
      FROM users u
      JOIN user_followers uf ON uf.follower_id = u.user_id
      WHERE uf.following_id = $1
        AND uf.status = 'accepted'
        AND u.is_active = TRUE
        AND u.deleted_at IS NULL
      ORDER BY uf.created_at DESC`,
      [userId]
    );
    const users = result.rows.map((row) => ({
      id: row.user_id,
      name: row.display_name || [row.first_name, row.last_name].filter(Boolean).join(" ") || row.username,
      username: row.username,
      avatar: row.profile_image_url,
      isVerified: row.is_verified,
      subscription_tier: row.subscription_tier || 'free',
      isFollowingBack: row.is_following_back,
      isOnline: row.is_online === true,
    }));
    return res.json(users);
  } catch (err) {
    console.error("Get followers error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * GET /feed/posts/discover
 * Returns popular/random approved public posts for food-keyword discovery.
 */
router.get("/posts/discover", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.user_id;
    const limit  = Math.min(parseInt(req.query.limit) || 10, 20);

    const result = await query(
      `
      SELECT
        p.id,
        p.title,
        p.description,
        p.image_url,
        p.video_url,
        COALESCE(p.post_type, 'standard') AS post_type,
        COALESCE(p.tags, ARRAY[]::TEXT[]) AS tags,
        COALESCE(p.likes_count, 0) AS likes_count,
        ${topLevelCommentsCountSql("p")} AS comments_count,
        COALESCE(p.visibility, 'public') AS visibility,
        TO_CHAR(p.created_at AT TIME ZONE 'Asia/Manila', 'YYYY-MM-DD"T"HH24:MI:SS+08:00') AS created_at,
        u.user_id,
        u.display_name, u.first_name, u.last_name, u.username,
        u.profile_image_url,
        COALESCE(u.is_verified, FALSE) AS is_verified,
        COALESCE(u.subscription_tier, 'free') AS subscription_tier,
        EXISTS(SELECT 1 FROM post_likes pl WHERE pl.post_id = p.id AND pl.user_id = $1) AS is_liked,
        EXISTS(SELECT 1 FROM post_bookmarks pb WHERE pb.post_id = p.id AND pb.user_id = $1) AS is_bookmarked,
        (SELECT status FROM user_followers uf WHERE uf.follower_id = $1 AND uf.following_id = p.user_id) AS follow_status
      FROM posts p
      JOIN users u ON p.user_id = u.user_id
      WHERE p.is_active = TRUE
        AND LOWER(COALESCE(p.status, 'approved')) = 'approved'
        AND COALESCE(p.visibility, 'public') = 'public'
      ORDER BY p.likes_count DESC, RANDOM()
      LIMIT $2
      `,
      [userId, limit]
    );

    const posts = result.rows.map((row) => ({
      id: row.id,
      title: row.title,
      description: row.description,
      image: row.image_url,
      video: row.video_url,
      postType: row.post_type,
      tags: row.tags || [],
      likesCount: parseInt(row.likes_count),
      commentsCount: parseInt(row.comments_count),
      visibility: row.visibility,
      isLiked: row.is_liked,
      isBookmarked: row.is_bookmarked,
      isRecipePost: row.post_type === 'recipe',
      source: 'user',
      createdAt: row.created_at,
      score: 0,
      user: {
        id: row.user_id,
        name: row.display_name || [row.first_name, row.last_name].filter(Boolean).join(" ") || row.username,
        avatar: row.profile_image_url,
        isVerified: row.is_verified,
        isPremium: row.subscription_tier === 'premium',
        subscription_tier: row.subscription_tier || 'free',
        isFollowing: row.follow_status === 'accepted',
        followStatus: row.follow_status || 'none',
      },
    }));

    return res.json(posts);
  } catch (err) {
    console.error("Discover posts error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * GET /feed/hain/discover
 * Returns random HAIN Library recipes for food-keyword discovery.
 */
router.get("/hain/discover", authMiddleware, async (req, res) => {
  try {
    const limit = Math.min(parseInt(req.query.limit) || 8, 20);

    const result = await query(
      `
      SELECT
        recipe_id,
        title,
        COALESCE(cuisine, '') AS cuisine,
        COALESCE(region, '') AS region,
        food_image,
        COALESCE(cooking_time::text, '') AS cooking_time,
        servings,
        COALESCE(dietary_tags, '[]'::jsonb) AS dietary_tags
      FROM recipes
      WHERE source = 'official'
      ORDER BY RANDOM()
      LIMIT $1
      `,
      [limit]
    );

    const recipes = result.rows.map((row) => ({
      id: row.recipe_id,
      title: row.title,
      cuisine: row.cuisine,
      region: row.region,
      image: row.food_image,
      cookingTime: row.cooking_time,
      servings: row.servings,
      tags: row.dietary_tags || [],
      ingredients: [],
      instructions: [],
      source: 'official',
      score: 0,
    }));

    return res.json(recipes);
  } catch (err) {
    console.error("Discover HAIN error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * GET /feed/users/discover
 * Returns suggested users the current user doesn't follow yet.
 * Priority: mutual followers first, then active users ordered by follower count.
 */
router.get("/users/discover", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.user_id;
    const limit  = Math.min(parseInt(req.query.limit) || 15, 30);

    const result = await query(
      `
      SELECT
        u.user_id,
        u.display_name,
        u.first_name,
        u.last_name,
        u.username,
        u.profile_image_url,
        COALESCE(u.is_verified, FALSE) AS is_verified,
        COALESCE(u.subscription_tier, 'free') AS subscription_tier,
        (SELECT status FROM user_followers uf WHERE uf.follower_id = $1 AND uf.following_id = u.user_id) AS follow_status,
        -- Mutual score: how many of this user's followers also follow me
        (
          SELECT COUNT(*) FROM user_followers mf
          WHERE mf.following_id = u.user_id
            AND mf.status = 'accepted'
            AND EXISTS(
              SELECT 1 FROM user_followers mf2
              WHERE mf2.follower_id = mf.follower_id AND mf2.following_id = $1 AND mf2.status = 'accepted'
            )
        ) AS mutual_count,
        -- Follower count as tiebreaker
        (SELECT COUNT(*) FROM user_followers fc WHERE fc.following_id = u.user_id AND fc.status = 'accepted') AS follower_count
      FROM users u
      WHERE u.user_id != $1
        AND u.is_active = TRUE
        AND u.deleted_at IS NULL
        -- Exclude users already followed or with pending request
        AND NOT EXISTS(
          SELECT 1 FROM user_followers uf
          WHERE uf.follower_id = $1 AND uf.following_id = u.user_id
        )
      ORDER BY mutual_count DESC, follower_count DESC, RANDOM()
      LIMIT $2
      `,
      [userId, limit]
    );

    const users = result.rows.map((row) => ({
      id: row.user_id,
      name: row.display_name || [row.first_name, row.last_name].filter(Boolean).join(" ") || row.username,
      username: row.username,
      avatar: row.profile_image_url,
      isVerified: row.is_verified,
      isPremium: row.subscription_tier === 'premium',
      subscription_tier: row.subscription_tier || 'free',
      isFollowing: false,
      followStatus: row.follow_status || 'none',
      mutualCount: parseInt(row.mutual_count) || 0,
    }));

    return res.json(users);
  } catch (err) {
    console.error("Discover users error:", err);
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
        u.display_name,
        u.first_name,
        u.last_name,
        u.profile_image_url,
        COALESCE(u.is_verified, FALSE) as is_verified,
        COALESCE(u.subscription_tier, 'free') as subscription_tier,
        TRUE as is_following,
        (u.last_login_at > now() - interval '30 minutes') as is_online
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
      name: row.display_name || [row.first_name, row.last_name].filter(Boolean).join(" ") || row.username,
      fullName: row.display_name || [row.first_name, row.last_name].filter(Boolean).join(" ") || row.username,
      avatar: row.profile_image_url,
      isVerified: row.is_verified,
      isPremium: row.subscription_tier === 'premium',
      subscription_tier: row.subscription_tier || 'free',
      isFollowing: true,
      isOnline: row.is_online === true,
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
        u.display_name,
        u.first_name,
        u.last_name,
        u.profile_image_url,
        COALESCE(u.is_verified, FALSE) as is_verified,
        COALESCE(u.subscription_tier, 'free') as subscription_tier,
        FALSE as is_following,
        (u.last_login_at > now() - interval '30 minutes') as is_online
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
      name: row.display_name || [row.first_name, row.last_name].filter(Boolean).join(" ") || row.username,
      avatar: row.profile_image_url,
      isVerified: row.is_verified,
      isPremium: row.subscription_tier === 'premium',
      subscription_tier: row.subscription_tier || 'free',
      isFollowing: false,
      followStatus: 'none',
      isOnline: row.is_online === true,
    }));

    return res.json(users);
  } catch (err) {
    console.error("Get suggested users error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * GET /feed/search/suggestions
 * Lightweight keyword suggestions while user is typing.
 * Returns string array — does NOT save to recent searches.
 */
router.get("/search/suggestions", authMiddleware, async (req, res) => {
  try {
    const { q } = req.query;
    if (!q || q.trim().length < 2) return res.json([]);

    const term  = q.trim().toLowerCase();
    const like  = `%${term}%`;
    const starts = `${term}%`;

    // Tags + ingredient names from public recipe posts + official recipe titles
    const [tagResult, ingredientResult, recipeResult] = await Promise.all([
      query(
        `SELECT DISTINCT LOWER(t) AS suggestion
         FROM posts p, unnest(p.tags) t
         WHERE p.is_active = TRUE
           AND COALESCE(p.visibility, 'public') = 'public'
           AND LOWER(t) LIKE $1
         LIMIT 5`,
        [like]
      ),
      query(
        `SELECT DISTINCT LOWER(ing->>'name') AS suggestion
         FROM posts p, jsonb_array_elements(COALESCE(p.ingredients, '[]'::jsonb)) ing
         WHERE p.is_active = TRUE
           AND COALESCE(p.visibility, 'public') = 'public'
           AND jsonb_array_length(COALESCE(p.ingredients, '[]'::jsonb)) > 0
           AND LOWER(ing->>'name') LIKE $1
         LIMIT 5`,
        [like]
      ),
      query(
        `SELECT DISTINCT LOWER(title) AS suggestion
         FROM recipes
         WHERE source = 'official' AND LOWER(title) LIKE $1
         LIMIT 5`,
        [starts]
      ),
    ]);

    const seen = new Set();
    const suggestions = [];

    // Priority: official recipe titles first, then post tags, then ingredient names
    for (const row of [...recipeResult.rows, ...tagResult.rows, ...ingredientResult.rows]) {
      const s = row.suggestion;
      if (s && !seen.has(s)) {
        seen.add(s);
        suggestions.push(s);
        if (suggestions.length >= 8) break;
      }
    }

    return res.json(suggestions);
  } catch (err) {
    console.error("Suggestions error:", err);
    return res.json([]);
  }
});

/**
 * GET /feed/search
 * Hybrid weighted search — returns users + recipe posts + official recipes.
 * Privacy rules: public = everyone, followers = accepted followers only, private = never shown.
 * Simple posts (no ingredients/instructions) are excluded from full result cards.
 */
router.get("/search", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.user_id;
    const { q } = req.query;

    if (!q || q.trim().length < 2) {
      return res.json({ users: [], posts: [], officialRecipes: [], userScore: 0, postScore: 0, officialScore: 0 });
    }

    const term   = q.trim().toLowerCase();
    const like   = `%${term}%`;
    const starts = `${term}%`;

    // ── Users (with latest recipe post preview) ───────────────────────────
    const userResult = await query(
      `
      SELECT
        u.user_id,
        u.display_name,
        u.first_name,
        u.last_name,
        u.username,
        u.profile_image_url,
        COALESCE(u.is_verified, FALSE) AS is_verified,
        COALESCE(u.subscription_tier, 'free') AS subscription_tier,
        EXISTS(
          SELECT 1 FROM user_followers uf
          WHERE uf.follower_id = $1 AND uf.following_id = u.user_id
        ) AS is_following,
        (SELECT status FROM user_followers uf
         WHERE uf.follower_id = $1 AND uf.following_id = u.user_id) AS follow_status,
        -- Latest public recipe post for thumbnail preview
        (
          SELECT p.image_url FROM posts p
          WHERE p.user_id = u.user_id
            AND p.is_active = TRUE
            AND LOWER(COALESCE(p.status, 'approved')) = 'approved'
            AND COALESCE(p.visibility, 'public') = 'public'
            AND jsonb_array_length(COALESCE(p.ingredients, '[]'::jsonb)) > 0
          ORDER BY p.created_at DESC LIMIT 1
        ) AS latest_post_image,
        (
          SELECT p.title FROM posts p
          WHERE p.user_id = u.user_id
            AND p.is_active = TRUE
            AND LOWER(COALESCE(p.status, 'approved')) = 'approved'
            AND COALESCE(p.visibility, 'public') = 'public'
            AND jsonb_array_length(COALESCE(p.ingredients, '[]'::jsonb)) > 0
          ORDER BY p.created_at DESC LIMIT 1
        ) AS latest_post_title,
        (
          SELECT p.id FROM posts p
          WHERE p.user_id = u.user_id
            AND p.is_active = TRUE
            AND LOWER(COALESCE(p.status, 'approved')) = 'approved'
            AND COALESCE(p.visibility, 'public') = 'public'
            AND jsonb_array_length(COALESCE(p.ingredients, '[]'::jsonb)) > 0
          ORDER BY p.created_at DESC LIMIT 1
        ) AS latest_post_id,
        CASE
          WHEN LOWER(CONCAT(u.first_name, ' ', u.last_name)) = $2 THEN 10
          WHEN LOWER(u.first_name) = $2 OR LOWER(u.username) = $2 THEN 10
          WHEN LOWER(COALESCE(u.display_name, '')) = $2 THEN 10
          WHEN LOWER(u.email) = $2 THEN 10
          WHEN LOWER(u.first_name) LIKE $4 OR LOWER(CONCAT(u.first_name,' ',u.last_name)) LIKE $4 THEN 5
          WHEN LOWER(COALESCE(u.display_name, '')) LIKE $4 THEN 5
          ELSE 2
        END AS score
      FROM users u
      WHERE u.user_id != $1
        AND u.is_active = TRUE
        AND u.deleted_at IS NULL
        AND (
          LOWER(u.first_name) LIKE $3
          OR LOWER(u.last_name) LIKE $3
          OR LOWER(u.username) LIKE $3
          OR LOWER(CONCAT(u.first_name, ' ', u.last_name)) LIKE $3
          OR LOWER(COALESCE(u.display_name, '')) LIKE $3
          OR LOWER(u.email) LIKE $3
        )
      ORDER BY score DESC, u.first_name
      LIMIT 30
      `,
      [userId, term, like, starts]
    );

    // ── Recipe Posts only (privacy-filtered, simple posts excluded) ────────
    const postResult = await query(
      `
      SELECT
        p.id,
        p.title,
        p.description,
        p.image_url,
        p.video_url,
        COALESCE(p.post_type, 'standard') AS post_type,
        COALESCE(p.tags, ARRAY[]::TEXT[]) AS tags,
        COALESCE(p.ingredients, '[]'::jsonb) AS ingredients,
        ${instructionsAsTextArraySql("p.instructions")} AS instructions,
        COALESCE(p.likes_count, 0) AS likes_count,
        ${topLevelCommentsCountSql("p")} AS comments_count,
        COALESCE(p.visibility, 'public') AS visibility,
        COALESCE(p.post_type, 'standard') AS post_type,
        TO_CHAR(p.created_at AT TIME ZONE 'Asia/Manila', 'YYYY-MM-DD"T"HH24:MI:SS+08:00') AS created_at,
        u.user_id,
        u.display_name,
        u.first_name,
        u.last_name,
        u.username,
        u.profile_image_url,
        COALESCE(u.is_verified, FALSE) AS is_verified,
        COALESCE(u.subscription_tier, 'free') AS subscription_tier,
        EXISTS(SELECT 1 FROM post_likes pl WHERE pl.post_id = p.id AND pl.user_id = $1) AS is_liked,
        EXISTS(SELECT 1 FROM post_bookmarks pb WHERE pb.post_id = p.id AND pb.user_id = $1) AS is_bookmarked,
        (SELECT status FROM user_followers uf WHERE uf.follower_id = $1 AND uf.following_id = p.user_id) AS follow_status,
        (
          -- User recipe posts score 2× higher base than official recipes
          CASE
            WHEN LOWER(p.title) = $2 THEN 20
            WHEN LOWER(p.title) LIKE $4 THEN 12
            WHEN LOWER(p.title) LIKE $3 THEN 6
            ELSE 0
          END
          -- Tag matches: +4 pts each
          + (
            SELECT COALESCE(COUNT(*), 0) * 4
            FROM unnest(p.tags) t
            WHERE LOWER(t) LIKE $3
          )
          -- Ingredient name matches: +3 pts each
          + (
            SELECT COALESCE(COUNT(*), 0) * 3
            FROM jsonb_array_elements(COALESCE(p.ingredients, '[]'::jsonb)) ing
            WHERE LOWER(ing->>'name') LIKE $3
          )
        ) AS score
      FROM posts p
      JOIN users u ON p.user_id = u.user_id
      WHERE p.is_active = TRUE
        AND LOWER(COALESCE(p.status, 'approved')) = 'approved'
        -- Privacy rules: public = everyone, followers = accepted followers only, private = NEVER
        AND COALESCE(p.visibility, 'public') != 'private'
        AND (
          COALESCE(p.visibility, 'public') = 'public'
          OR p.user_id = $1
          OR (
            COALESCE(p.visibility, 'public') = 'followers'
            AND EXISTS(
              SELECT 1 FROM user_followers uf
              WHERE uf.follower_id = $1 AND uf.following_id = p.user_id AND uf.status = 'accepted'
            )
          )
        )
        -- Match on title, tags, ingredients, description, or fuzzy title similarity
        AND (
          LOWER(p.title) LIKE $3
          OR EXISTS(SELECT 1 FROM unnest(p.tags) t WHERE LOWER(t) LIKE $3)
          OR EXISTS(
            SELECT 1 FROM jsonb_array_elements(COALESCE(p.ingredients, '[]'::jsonb)) ing
            WHERE LOWER(ing->>'name') LIKE $3
          )
          OR LOWER(p.description) LIKE $3
        )
      -- 4. Popularity: sort by score DESC, then likes (trending) DESC, then recency
      ORDER BY score DESC, p.likes_count DESC, p.created_at DESC
      LIMIT 30
      `,
      [userId, term, like, starts]
    );

    // ── Official Recipes from recipes table ───────────────────────────────
    const officialResult = await query(
      `
      SELECT
        recipe_id,
        title,
        COALESCE(cuisine, '') AS cuisine,
        COALESCE(region, '') AS region,
        food_image,
        COALESCE(cooking_time, '') AS cooking_time,
        COALESCE(servings, '') AS servings,
        COALESCE(dietary_tags, '[]'::jsonb) AS dietary_tags,
        COALESCE(ingredients, '[]'::jsonb) AS ingredients,
        COALESCE(to_jsonb(instructions), '[]'::jsonb) AS instructions,
        CASE
          WHEN LOWER(title) = $1 THEN 10
          WHEN LOWER(title) LIKE $3 THEN 6
          WHEN LOWER(title) LIKE $2 THEN 3
          ELSE 1
        END AS score
      FROM recipes
      WHERE source = 'official'
        AND (
          LOWER(title) LIKE $2
          OR LOWER(title) LIKE $3
          OR EXISTS (
            SELECT 1
            FROM jsonb_array_elements_text(COALESCE(dietary_tags, '[]'::jsonb)) t
            WHERE LOWER(t) LIKE $2
          )
          OR LOWER(COALESCE(cuisine, '')) LIKE $2
          OR EXISTS (
            SELECT 1
            FROM jsonb_array_elements_text(COALESCE(meal_type, '[]'::jsonb)) t
            WHERE LOWER(t) LIKE $2
          )
        )
      ORDER BY score DESC, title
      LIMIT 8
      `,
      [term, like, starts]
    );

    const users = userResult.rows.map((row) => ({
      id: row.user_id,
      name: row.display_name || [row.first_name, row.last_name].filter(Boolean).join(" ") || row.username,
      avatar: row.profile_image_url,
      isVerified: row.is_verified,
      isPremium: row.subscription_tier === 'premium',
      subscription_tier: row.subscription_tier || 'free',
      isFollowing: row.is_following,
      followStatus: row.follow_status || "none",
      score: parseInt(row.score) || 0,
      latestPost: row.latest_post_id ? {
        id: row.latest_post_id,
        title: row.latest_post_title || null,
        image: row.latest_post_image || null,
      } : null,
    }));

    const posts = postResult.rows.map((row) => ({
      id: row.id,
      title: row.title,
      description: row.description,
      image: row.image_url,
      video: row.video_url,
      tags: row.tags || [],
      ingredients: row.ingredients || [],
      instructions: row.instructions || [],
      steps: row.instructions || [],
      likesCount: parseInt(row.likes_count),
      commentsCount: parseInt(row.comments_count),
      visibility: row.visibility,
      isLiked: row.is_liked,
      isBookmarked: row.is_bookmarked,
      postType: row.post_type,
      isRecipePost: row.post_type === 'recipe',
      source: 'user',
      createdAt: row.created_at,
      score: parseInt(row.score) || 0,
      user: {
        id: row.user_id,
        name: row.display_name || [row.first_name, row.last_name].filter(Boolean).join(" ") || row.username,
        avatar: row.profile_image_url,
        isVerified: row.is_verified,
        isPremium: row.subscription_tier === 'premium',
        subscription_tier: row.subscription_tier || 'free',
        isFollowing: row.follow_status === "accepted",
        followStatus: row.follow_status || "none",
      },
    }));

    const officialRecipes = officialResult.rows.map((row) => ({
      id: row.recipe_id,
      title: row.title,
      cuisine: row.cuisine,
      region: row.region,
      image: row.food_image,
      cookingTime: row.cooking_time,
      servings: row.servings,
      tags: row.dietary_tags || [],
      ingredients: row.ingredients || [],
      instructions: row.instructions || [],
      steps: row.instructions || [],
      source: 'official',
      score: parseInt(row.score) || 0,
    }));

    const userScore     = users.reduce((s, u) => s + u.score, 0);
    const postScore     = posts.reduce((s, p) => s + p.score, 0);
    const officialScore = officialRecipes.reduce((s, r) => s + r.score, 0);

    return res.json({ users, posts, officialRecipes, userScore, postScore, officialScore });
  } catch (err) {
    console.error("Unified search error:", err);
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
        u.display_name,
        u.first_name,
        u.last_name,
        u.profile_image_url,
        COALESCE(u.is_verified, FALSE) as is_verified,
        COALESCE(u.subscription_tier, 'free') as subscription_tier,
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
      name: row.display_name || [row.first_name, row.last_name].filter(Boolean).join(" ") || row.username,
      avatar: row.profile_image_url,
      isVerified: row.is_verified,
      isPremium: row.subscription_tier === 'premium',
      subscription_tier: row.subscription_tier || 'free',
      isFollowing: row.is_following,
    }));

    return res.json(users);
  } catch (err) {
    console.error("Search users error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * GET /feed/posts/:id/related
 * Returns the focal post first, then related posts by tag overlap.
 * Used for the post-feed screen after clicking a search result.
 */
router.get("/posts/:id/related", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.user_id;
    const postId = req.params.id;

    // Get the focal post with its tags
    const focalResult = await query(
      `
      SELECT
        p.id, p.title, p.description, p.image_url, p.video_url,
        COALESCE(p.tags, ARRAY[]::TEXT[]) AS tags,
        COALESCE(NULLIF(p.ingredients, '[]'::jsonb), r.ingredients, '[]'::jsonb) AS ingredients,
        COALESCE(r.instructions, ${instructionsAsTextArraySql("p.instructions")}, ARRAY[]::TEXT[]) AS instructions,
        COALESCE(p.likes_count, 0) AS likes_count,
        ${topLevelCommentsCountSql("p")} AS comments_count,
        COALESCE(p.visibility, 'public') AS visibility,
        COALESCE(p.post_type, 'standard') AS post_type,
        p.cuisine, p.cooking_time, p.servings,
        p.meal_type, p.course_type, p.food_category, p.allergens, p.dietary_tags,
        TO_CHAR(p.created_at AT TIME ZONE 'Asia/Manila', 'YYYY-MM-DD"T"HH24:MI:SS+08:00') AS created_at,
        u.user_id, u.username, u.display_name, u.first_name, u.last_name, u.profile_image_url,
        COALESCE(u.is_verified, FALSE) AS is_verified,
        COALESCE(u.subscription_tier, 'free') AS subscription_tier,
        EXISTS(SELECT 1 FROM post_likes pl WHERE pl.post_id = p.id AND pl.user_id = $1) AS is_liked,
        EXISTS(SELECT 1 FROM post_bookmarks pb WHERE pb.post_id = p.id AND pb.user_id = $1) AS is_bookmarked,
        (SELECT status FROM user_followers uf WHERE uf.follower_id = $1 AND uf.following_id = p.user_id) AS follow_status
      FROM posts p
      JOIN users u ON p.user_id = u.user_id
      LEFT JOIN recipes r ON r.user_post_id = p.id
      WHERE p.id = $2
        AND p.is_active = TRUE
        AND LOWER(COALESCE(p.status, 'approved')) = 'approved'
      `,
      [userId, postId]
    );

    if (focalResult.rowCount === 0) {
      return res.status(404).json({ error: "Post not found." });
    }

    const focalRow = focalResult.rows[0];
    const focalTags = focalRow.tags || [];

    const mapPost = (row) => ({
      id: row.id,
      title: row.title,
      description: row.description,
      image: row.image_url,
      video: row.video_url,
      tags: row.tags || [],
      ingredients: row.ingredients || [],
      instructions: row.instructions || [],
      steps: row.instructions || [],
      likesCount: parseInt(row.likes_count),
      commentsCount: parseInt(row.comments_count),
      visibility: row.visibility,
      postType: row.post_type,
      cuisine: row.cuisine,
      cookingTime: row.cooking_time,
      servings: row.servings,
      mealType: row.meal_type || [],
      course: row.course_type || [],
      foodCategory: row.food_category || [],
      allergens: row.allergens || [],
      dietaryTags: row.dietary_tags || [],
      isLiked: row.is_liked,
      isBookmarked: row.is_bookmarked,
      createdAt: row.created_at,
      user: {
        id: row.user_id,
        name: row.display_name || [row.first_name, row.last_name].filter(Boolean).join(" ") || row.username,
        avatar: row.profile_image_url,
        isVerified: row.is_verified,
        isPremium: row.subscription_tier === 'premium',
        subscription_tier: row.subscription_tier || 'free',
        isFollowing: row.follow_status === 'accepted',
        followStatus: row.follow_status || 'none',
      },
    });

    const focalPost = mapPost(focalRow);

    // Get related posts by tag overlap, privacy-filtered
    const relatedResult = await query(
      `
      SELECT
        p.id, p.title, p.description, p.image_url, p.video_url,
        COALESCE(p.tags, ARRAY[]::TEXT[]) AS tags,
        COALESCE(NULLIF(p.ingredients, '[]'::jsonb), r.ingredients, '[]'::jsonb) AS ingredients,
        COALESCE(r.instructions, ${instructionsAsTextArraySql("p.instructions")}, ARRAY[]::TEXT[]) AS instructions,
        COALESCE(p.likes_count, 0) AS likes_count,
        ${topLevelCommentsCountSql("p")} AS comments_count,
        COALESCE(p.visibility, 'public') AS visibility,
        COALESCE(p.post_type, 'standard') AS post_type,
        p.cuisine, p.cooking_time, p.servings,
        p.meal_type, p.course_type, p.food_category, p.allergens, p.dietary_tags,
        TO_CHAR(p.created_at AT TIME ZONE 'Asia/Manila', 'YYYY-MM-DD"T"HH24:MI:SS+08:00') AS created_at,
        u.user_id, u.username, u.display_name, u.first_name, u.last_name, u.profile_image_url,
        COALESCE(u.is_verified, FALSE) AS is_verified,
        COALESCE(u.subscription_tier, 'free') AS subscription_tier,
        EXISTS(SELECT 1 FROM post_likes pl WHERE pl.post_id = p.id AND pl.user_id = $1) AS is_liked,
        EXISTS(SELECT 1 FROM post_bookmarks pb WHERE pb.post_id = p.id AND pb.user_id = $1) AS is_bookmarked,
        (SELECT status FROM user_followers uf WHERE uf.follower_id = $1 AND uf.following_id = p.user_id) AS follow_status,
        (
          SELECT COUNT(*) FROM unnest(p.tags) pt
          WHERE pt = ANY($3::TEXT[])
        ) AS tag_overlap
      FROM posts p
      JOIN users u ON p.user_id = u.user_id
      LEFT JOIN recipes r ON r.user_post_id = p.id
      WHERE p.id != $2
        AND p.is_active = TRUE
        AND LOWER(COALESCE(p.status, 'approved')) = 'approved'
        AND COALESCE(p.visibility, 'public') != 'private'
        AND (
          COALESCE(p.visibility, 'public') = 'public'
          OR p.user_id = $1
          OR (
            COALESCE(p.visibility, 'public') = 'followers'
            AND EXISTS(
              SELECT 1 FROM user_followers uf
              WHERE uf.follower_id = $1 AND uf.following_id = p.user_id AND uf.status = 'accepted'
            )
          )
        )
        AND (
          p.tags && $3::TEXT[]
          OR LOWER(p.title) LIKE $4
        )
      ORDER BY tag_overlap DESC, p.created_at DESC
      LIMIT 20
      `,
      [userId, postId, focalTags, focalTags.length > 0 ? `%${focalTags[0].toLowerCase()}%` : '%']
    );

    const relatedPosts = relatedResult.rows.map(mapPost);

    return res.json({ focalPost, relatedPosts });
  } catch (err) {
    console.error("Related posts error:", err);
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
        (SELECT COUNT(*) FROM user_followers WHERE following_id = $1 AND status = 'accepted') as followers_count,
        (SELECT COUNT(*) FROM user_followers WHERE follower_id = $1 AND status = 'accepted') as following_count,
        (SELECT COUNT(*) FROM posts WHERE user_id = $1 AND is_active = TRUE AND LOWER(COALESCE(status, 'approved')) = 'approved') as posts_count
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
        p.video_url,
        COALESCE(p.tags, ARRAY[]::TEXT[]) AS tags,
        COALESCE(p.ingredients, '[]'::jsonb) AS ingredients,
        COALESCE(r.instructions, ${instructionsAsTextArraySql("p.instructions")}, ARRAY[]::TEXT[]) AS instructions,
        COALESCE(p.likes_count, 0) AS likes_count,
        ${topLevelCommentsCountSql("p")} AS comments_count,
        COALESCE(p.visibility, 'public') AS visibility,
        TO_CHAR(p.created_at AT TIME ZONE 'Asia/Manila', 'YYYY-MM-DD"T"HH24:MI:SS+08:00') AS created_at,
        u.user_id,
        u.username,
        u.first_name,
        u.last_name,
        u.profile_image_url,
        COALESCE(u.is_verified, FALSE) AS is_verified,
        COALESCE(u.subscription_tier, 'free') AS subscription_tier,
        EXISTS(SELECT 1 FROM post_likes pl WHERE pl.post_id = p.id AND pl.user_id = $1) AS is_liked,
        EXISTS(SELECT 1 FROM post_bookmarks pb WHERE pb.post_id = p.id AND pb.user_id = $1) AS is_bookmarked
      FROM posts p
      JOIN users u ON p.user_id = u.user_id
      LEFT JOIN recipes r ON r.user_post_id = p.id
      WHERE p.user_id = $1
        AND p.is_active = TRUE
        AND LOWER(COALESCE(p.status, 'approved')) = 'approved'
      ORDER BY p.created_at DESC
      `,
      [userId]
    );

    const posts = result.rows.map((row) => ({
      id: row.id,
      title: row.title ?? null,
      description: row.description ?? null,
      image: row.image_url ?? null,
      video: row.video_url ?? null,
      postType: row.post_type,
      tags: row.tags || [],
      ingredients: row.ingredients || [],
      instructions: row.instructions || [],
      steps: row.instructions || [],
      likesCount: row.likes_count,
      commentsCount: row.comments_count,
      visibility: row.visibility,
      isLiked: row.is_liked,
      isBookmarked: row.is_bookmarked,
      createdAt: row.created_at,
      user: {
        id: row.user_id,
        name: row.display_name || [row.first_name, row.last_name].filter(Boolean).join(" ") || row.username,
        avatar: row.profile_image_url ?? null,
        isVerified: row.is_verified,
        isPremium: row.subscription_tier === 'premium',
        subscription_tier: row.subscription_tier || 'free',
        isFollowing: false,
        followStatus: 'none',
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
 * Sends a follow request (pending until the target user accepts).
 */
router.post("/users/:id/follow", authMiddleware, async (req, res) => {
  try {
    const followerId = req.user.user_id;
    const followingId = req.params.id;

    console.log(`[FOLLOW] followerId=${followerId} → followingId=${followingId}`);

    if (followerId === followingId) {
      return res.status(400).json({ error: "Cannot follow yourself." });
    }

    const targetUserResult = await query(
      `SELECT user_id FROM users WHERE user_id = $1 AND is_active = TRUE AND deleted_at IS NULL`,
      [followingId]
    );
    if (targetUserResult.rowCount === 0) {
      return res.status(404).json({ error: "User not found." });
    }

    // Get sender's display name for the notification message
    const senderResult = await query(
      `SELECT display_name, profile_image_url FROM users WHERE user_id = $1`,
      [followerId]
    );
    const sender = senderResult.rows[0];
    const senderName = sender?.display_name?.trim() || "Someone";

    // Idempotent — return existing status if already requested/accepted
    const existing = await query(
      `SELECT status FROM user_followers WHERE follower_id = $1 AND following_id = $2`,
      [followerId, followingId]
    );
    if (existing.rowCount > 0) {
      const existingStatus = existing.rows[0].status;
      if (existingStatus === "pending") {
        cancelFollowNotificationTimer(followerId, followingId, NotificationType.FOLLOW_REQUEST);
        scheduleFollowNotification({
          fromUserId: followerId,
          toUserId: followingId,
          type: NotificationType.FOLLOW_REQUEST,
          title: "New Follow Request",
          message: `${senderName} wants to follow you.`,
          senderId: followerId,
          requiredStatus: "pending",
          data: {
            sender_id: followerId,
            sender_name: senderName,
            follower_id: followerId,
            following_id: followingId,
            current_follow_status: "pending",
            request_refreshed_at: new Date().toISOString(),
          },
        });
        return res.json({ status: "pending", refreshed: true });
      }
      console.log(`[FOLLOW] Existing row found with status=${existingStatus}, skipping insert`);
      return res.json({ status: existingStatus });
    }

    await query(
      `INSERT INTO user_followers (follower_id, following_id, status) VALUES ($1, $2, 'pending')`,
      [followerId, followingId]
    );
    console.log(`[FOLLOW] Inserted pending follow request`);

    scheduleFollowNotification({
      fromUserId: followerId,
      toUserId: followingId,
      type: NotificationType.FOLLOW_REQUEST,
      title: "New Follow Request",
      message: `${senderName} wants to follow you.`,
      senderId: followerId,
      requiredStatus: "pending",
      data: {
        sender_id: followerId,
        sender_name: senderName,
        sender_avatar: sender?.profile_image_url || null,
        follower_id: followerId,
        following_id: followingId,
        current_follow_status: "pending",
      },
    });

    return res.json({ status: "pending" });
  } catch (err) {
    console.error("Follow user error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * POST /feed/users/:id/follow/accept
 * Accept a pending follow request. Called by the recipient.
 */
router.post("/users/:id/follow/accept", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.user_id;   // recipient (the one accepting)
    const followerId = req.params.id;  // requester

    const followBackResult = await query(
      `SELECT NOT EXISTS(
         SELECT 1
         FROM user_followers
         WHERE follower_id = $1 AND following_id = $2 AND status = 'accepted'
       ) AS follow_back_available`,
      [userId, followerId]
    );
    const followBackAvailable = Boolean(followBackResult.rows[0]?.follow_back_available);

    const followResult = await query(
      `INSERT INTO user_followers (follower_id, following_id, status)
       VALUES ($1, $2, 'accepted')
       ON CONFLICT (follower_id, following_id)
       DO UPDATE SET status = 'accepted'
       RETURNING status`,
      [followerId, userId]
    );

    // Mark the incoming follow_request notification as read
    await query(
      `UPDATE notifications
       SET is_read = TRUE,
           read_at = NOW(),
           data = COALESCE(data, '{}'::jsonb)
                  || jsonb_build_object(
                       'current_follow_status', 'accepted',
                       'follow_back_available', to_jsonb($3::boolean)
                     )
       WHERE user_id = $1 AND type IN ('follow_request', 'FOLLOW_REQUEST')
         AND (data->>'sender_id' = $2 OR data->>'follower_id' = $2)`,
      [userId, followerId, followBackAvailable]
    );

    // Notify the requester that their request was accepted
    const acceptorResult = await query(
      `SELECT display_name, profile_image_url FROM users WHERE user_id = $1`,
      [userId]
    );
    const acceptor = acceptorResult.rows[0];
    if (acceptor) {
      const acceptorName = acceptor.display_name?.trim() || "Someone";
      const acceptedAt = formatFollowTimestamp(new Date());
      scheduleFollowNotification({
        fromUserId: userId,
        toUserId: followerId,
        type: NotificationType.FOLLOW_SUCCESS,
        title: "Follow Request Accepted",
        message: `${acceptorName} accepted your follow request. ${acceptedAt}`,
        senderId: userId,
        requiredStatus: "accepted",
        data: {
          sender_id: userId,
          sender_name: acceptorName,
          sender_avatar: acceptor?.profile_image_url || null,
          follower_id: followerId,
          following_id: userId,
          current_follow_status: "accepted",
        },
      });
    }

    return res.json({
      message: "Follow request accepted.",
      followBackAvailable,
    });
  } catch (err) {
    console.error("Accept follow error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * DELETE /feed/users/:id/follow/decline
 * Decline a pending follow request. Called by the recipient.
 */
router.delete("/users/:id/follow/decline", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.user_id;  // recipient
    const followerId = req.params.id; // requester

    const result = await query(
      `DELETE FROM user_followers WHERE follower_id = $1 AND following_id = $2`,
      [followerId, userId]
    );

    clearFollowNotifications({ followerId, followingId: userId }).catch((err) =>
      console.error("clearFollowNotifications error (non-fatal):", err)
    );

    return res.json({ message: "Follow request declined.", deleted: result.rowCount > 0 });
  } catch (err) {
    console.error("Decline follow error:", err);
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

    const result = await query(
      `DELETE FROM user_followers WHERE follower_id = $1 AND following_id = $2`,
      [followerId, followingId]
    );

    clearFollowNotifications({ followerId, followingId }).catch((err) =>
      console.error("clearFollowNotifications error (non-fatal):", err)
    );

    // If follower is cancelling a follow-back, reset follow_back_available in their
    // FOLLOW_REQUEST notification so the button shows "Follow Back" on next load.
    query(
      `UPDATE notifications
       SET data = (data - 'current_follow_status') || jsonb_build_object('follow_back_available', true)
       WHERE user_id = $1
         AND type IN ('follow_request', 'FOLLOW_REQUEST')
         AND (data->>'sender_id' = $2 OR data->>'follower_id' = $2)`,
      [followerId, followingId]
    ).catch((err) => console.error("Reset follow_back_available error (non-fatal):", err));

    return res.json({ message: "User unfollowed.", deleted: result.rowCount > 0 });
  } catch (err) {
    console.error("Unfollow user error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * GET /feed/users/:id/followers
 * Get followers of any user (public read)
 */
router.get("/users/:id/followers", authMiddleware, async (req, res) => {
  try {
    const targetUserId = req.params.id;
    const result = await query(
      `SELECT
        u.user_id, u.username, u.display_name, u.first_name, u.last_name,
        u.profile_image_url,
        COALESCE(u.is_verified, FALSE) as is_verified,
        COALESCE(u.subscription_tier, 'free') as subscription_tier
      FROM users u
      JOIN user_followers uf ON uf.follower_id = u.user_id
      WHERE uf.following_id = $1
        AND uf.status = 'accepted'
        AND u.is_active = TRUE
        AND u.deleted_at IS NULL
      ORDER BY uf.created_at DESC`,
      [targetUserId]
    );
    return res.json(result.rows.map((row) => ({
      id: row.user_id,
      name: row.display_name || [row.first_name, row.last_name].filter(Boolean).join(" ") || row.username,
      username: row.username,
      avatar: row.profile_image_url,
      isVerified: row.is_verified,
      subscription_tier: row.subscription_tier || 'free',
    })));
  } catch (err) {
    console.error("Get user followers error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * GET /feed/users/:id/following
 * Get users that any user is following (public read)
 */
router.get("/users/:id/following", authMiddleware, async (req, res) => {
  try {
    const targetUserId = req.params.id;
    const result = await query(
      `SELECT
        u.user_id, u.username, u.display_name, u.first_name, u.last_name,
        u.profile_image_url,
        COALESCE(u.is_verified, FALSE) as is_verified,
        COALESCE(u.subscription_tier, 'free') as subscription_tier
      FROM users u
      JOIN user_followers uf ON uf.following_id = u.user_id
      WHERE uf.follower_id = $1
        AND uf.status = 'accepted'
        AND u.is_active = TRUE
        AND u.deleted_at IS NULL
      ORDER BY uf.created_at DESC`,
      [targetUserId]
    );
    return res.json(result.rows.map((row) => ({
      id: row.user_id,
      name: row.display_name || [row.first_name, row.last_name].filter(Boolean).join(" ") || row.username,
      username: row.username,
      avatar: row.profile_image_url,
      isVerified: row.is_verified,
      subscription_tier: row.subscription_tier || 'free',
    })));
  } catch (err) {
    console.error("Get user following error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * GET /feed/users/following/list
 * Full list of users the current user is following (for Connections screen)
 */
router.get("/users/following/list", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.user_id;
    const result = await query(
      `SELECT
        u.user_id,
        u.username,
        u.display_name,
        u.first_name,
        u.last_name,
        u.profile_image_url,
        COALESCE(u.is_verified, FALSE) as is_verified,
        COALESCE(u.subscription_tier, 'free') as subscription_tier,
        (u.user_id = ANY(
          SELECT unnest(muted_users) FROM users WHERE user_id = $1
        )) as is_muted
      FROM users u
      JOIN user_followers uf ON uf.following_id = u.user_id
      WHERE uf.follower_id = $1
        AND uf.status = 'accepted'
        AND u.is_active = TRUE
        AND u.deleted_at IS NULL
      ORDER BY uf.created_at DESC`,
      [userId]
    );
    return res.json(result.rows.map((row) => ({
      id: row.user_id,
      name: row.display_name || [row.first_name, row.last_name].filter(Boolean).join(" ") || row.username,
      username: row.username,
      avatar: row.profile_image_url,
      isVerified: row.is_verified,
      subscription_tier: row.subscription_tier || 'free',
      isMuted: row.is_muted === true,
    })));
  } catch (err) {
    console.error("Get following list error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * DELETE /feed/users/:id/follower
 * Remove a user from your own followers list
 */
router.delete("/users/:id/follower", authMiddleware, async (req, res) => {
  try {
    const currentUserId = req.user.user_id;
    const followerToRemove = req.params.id;
    await query(
      `DELETE FROM user_followers WHERE follower_id = $1 AND following_id = $2`,
      [followerToRemove, currentUserId]
    );
    return res.json({ message: "Follower removed." });
  } catch (err) {
    console.error("Remove follower error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * POST /feed/users/:id/mute
 * Mute a user (their posts stop appearing in feed)
 */
router.post("/users/:id/mute", authMiddleware, async (req, res) => {
  try {
    const muterId = req.user.user_id;
    const mutedId = req.params.id;
    await query(
      `UPDATE users SET muted_users = array_append(muted_users, $2::uuid) WHERE user_id = $1 AND NOT ($2::uuid = ANY(muted_users))`,
      [muterId, mutedId]
    );
    return res.json({ message: "User muted." });
  } catch (err) {
    console.error("Mute user error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * DELETE /feed/users/:id/mute
 * Unmute a user
 */
router.delete("/users/:id/mute", authMiddleware, async (req, res) => {
  try {
    const muterId = req.user.user_id;
    const mutedId = req.params.id;
    await query(
      `UPDATE users SET muted_users = array_remove(muted_users, $2::uuid) WHERE user_id = $1`,
      [muterId, mutedId]
    );
    return res.json({ message: "User unmuted." });
  } catch (err) {
    console.error("Unmute user error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * GET /feed/notifications
 */
router.get("/notifications", authMiddleware, async (req, res) => {
  res.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
  res.set("Pragma", "no-cache");
  res.set("Expires", "0");

  try {
    const userId = req.user.user_id;
    await ensureMealReminderNotifications(userId);
    const { limit = 50, before, period, category } = req.query;
    const parsedLimit = Math.min(Math.max(parseInt(limit, 10) || 50, 1), 100);
    const params = [userId, parsedLimit];
    const notificationClauses = [];

    if (period === "earlier") {
      notificationClauses.push(
        "AND (n.created_at AT TIME ZONE 'Asia/Manila')::date < (NOW() AT TIME ZONE 'Asia/Manila')::date"
      );
    }

    if (["social", "system", "meal", "account"].includes(category)) {
      params.push(category);
      notificationClauses.push(`AND n.category = $${params.length}`);
    }

    if (before) {
      params.push(before);
      notificationClauses.push(`AND n.created_at < $${params.length}::timestamptz`);
    }

    const result = await query(
      `SELECT n.notification_id, n.type, n.category, n.title, n.message, n.data, n.is_read,
              n.read_at,
              n.created_at,
              n.sender_id,
              COALESCE(u.profile_image_url, NULLIF(n.data->>'sender_avatar', '')) AS sender_avatar
       FROM notifications n
       LEFT JOIN users u ON n.sender_id = u.user_id
       WHERE n.user_id = $1
       ${notificationClauses.join("\n       ")}
       ORDER BY n.created_at DESC
       LIMIT $2`,
      params
    );

    return res.json(result.rows.map((row) => ({
      id: row.notification_id,
      type: row.type,
      category: row.category || null,
      title: row.title,
      message: row.message,
      data: row.data || {},
      isRead: row.is_read,
      readAt: row.read_at,
      senderId: row.sender_id || null,
      senderAvatar: row.sender_avatar || null,
      createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
    })));
  } catch (err) {
    console.error("Get notifications error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * GET /feed/notifications/unread-count
 */
router.get("/notifications/unread-count", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.user_id;
    const result = await query(
      `SELECT COUNT(*) FROM notifications WHERE user_id = $1 AND is_read = FALSE`,
      [userId]
    );
    return res.json({ count: parseInt(result.rows[0].count) });
  } catch (err) {
    console.error("Unread count error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * PATCH /feed/notifications/read-all
 */
router.patch("/notifications/read-all", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.user_id;
    await query(
      `UPDATE notifications SET is_read = TRUE, read_at = NOW()
       WHERE user_id = $1 AND is_read = FALSE`,
      [userId]
    );
    return res.json({ message: "All notifications marked as read." });
  } catch (err) {
    console.error("Mark all read error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * PATCH /feed/notifications/:id/read
 */
router.patch("/notifications/:id/read", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.user_id;
    const notifId = req.params.id;
    await query(
      `UPDATE notifications SET is_read = TRUE, read_at = NOW()
       WHERE notification_id = $1 AND user_id = $2`,
      [notifId, userId]
    );
    return res.json({ message: "Notification marked as read." });
  } catch (err) {
    console.error("Mark read error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * POST /feed/notifications/push-token
 */
router.post("/notifications/push-token", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.user_id;
    const { token, platform } = req.body || {};

    if (!token || typeof token !== "string" || !token.startsWith("ExponentPushToken[")) {
      return res.status(400).json({ error: "Invalid push token." });
    }

    await query(
      `INSERT INTO user_push_tokens (user_id, expo_push_token, device_platform, is_active, created_at, updated_at)
       VALUES ($1, $2, $3, TRUE, NOW(), NOW())
       ON CONFLICT (user_id, expo_push_token)
       DO UPDATE SET
         device_platform = EXCLUDED.device_platform,
         is_active = TRUE,
         updated_at = NOW()`,
      [userId, token, platform || null],
    );

    return res.json({ message: "Push token registered." });
  } catch (err) {
    console.error("Register push token error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * DELETE /feed/notifications/:id
 */
router.delete("/notifications/:id", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.user_id;
    const notifId = req.params.id;

    const result = await query(
      `DELETE FROM notifications
       WHERE notification_id = $1 AND user_id = $2
       RETURNING notification_id`,
      [notifId, userId]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: "Notification not found." });
    }

    return res.json({ message: "Notification deleted." });
  } catch (err) {
    console.error("Delete notification error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * GET /feed/users/:id/profile
 * Get a user's public profile info (name, bio, avatar).
 */
router.get("/users/:id/profile", authMiddleware, async (req, res) => {
  try {
    const targetId = req.params.id;

    const result = await query(
      `SELECT user_id, first_name, last_name, display_name, username, bio, profile_image_url,
              COALESCE(subscription_tier, 'free') AS subscription_tier,
              COALESCE(follow_requests_required, FALSE) AS follow_requests_required
       FROM users
       WHERE user_id = $1 AND is_active = TRUE AND deleted_at IS NULL`,
      [targetId]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: "User not found." });
    }

    const u = result.rows[0];
    const name =
      u.display_name ||
      [u.first_name, u.last_name].filter(Boolean).join(" ") ||
      u.username;

    return res.json({
      id: u.user_id,
      name,
      bio: u.bio || null,
      avatar: u.profile_image_url || null,
      subscription_tier: u.subscription_tier || 'free',
      follow_requests_required: Boolean(u.follow_requests_required),
    });
  } catch (err) {
    console.error("Get user profile error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * GET /feed/users/:id/stats
 * Get a user's follower/following/posts counts + current user's follow status.
 */
router.get("/users/:id/stats", authMiddleware, async (req, res) => {
  try {
    const currentUserId = req.user.user_id;
    const targetId = req.params.id;

    const result = await query(
      `
      SELECT
        (SELECT COUNT(*) FROM user_followers WHERE following_id = $1 AND status = 'accepted') AS followers_count,
        (SELECT COUNT(*) FROM user_followers WHERE follower_id  = $1 AND status = 'accepted') AS following_count,
        (SELECT COUNT(*) FROM posts WHERE user_id = $1 AND is_active = TRUE AND LOWER(COALESCE(status, 'approved')) = 'approved') AS posts_count,
        (SELECT status FROM user_followers WHERE follower_id = $2 AND following_id = $1)      AS follow_status,
        (SELECT status FROM user_followers WHERE follower_id = $1 AND following_id = $2)      AS follows_you_status
      `,
      [targetId, currentUserId]
    );

    const row = result.rows[0];
    const followStatus = row.follow_status || "none";
    const followsYou = row.follows_you_status === "accepted";

    return res.json({
      followersCount: parseInt(row.followers_count),
      followingCount: parseInt(row.following_count),
      postsCount:     parseInt(row.posts_count),
      isFollowing:    followStatus === "accepted",
      followStatus,
      followsYou,
    });
  } catch (err) {
    console.error("Get user stats error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * GET /feed/users/:id/posts
 * Get a user's publicly visible posts (respects visibility rules).
 */
router.get("/users/:id/posts", authMiddleware, async (req, res) => {
  try {
    const currentUserId = req.user.user_id;
    const targetId = req.params.id;

    const result = await query(
      `
      SELECT
        p.id,
        p.title,
        p.description,
        p.image_url,
        p.video_url,
        COALESCE(p.tags, ARRAY[]::TEXT[])    AS tags,
        COALESCE(p.ingredients, '[]'::jsonb) AS ingredients,
        COALESCE(r.instructions, ${instructionsAsTextArraySql("p.instructions")}, ARRAY[]::TEXT[]) AS instructions,
        COALESCE(p.likes_count, 0)           AS likes_count,
        ${topLevelCommentsCountSql("p")} AS comments_count,
        COALESCE(p.visibility, 'public')     AS visibility,
        COALESCE(p.post_type, 'standard')    AS post_type,
        TO_CHAR(p.created_at AT TIME ZONE 'Asia/Manila', 'YYYY-MM-DD"T"HH24:MI:SS+08:00') AS created_at,
        u.user_id,
        u.first_name,
        u.last_name,
        u.display_name,
        u.username,
        u.profile_image_url,
        COALESCE(u.is_verified, FALSE)       AS is_verified,
        COALESCE(u.subscription_tier, 'free') AS subscription_tier,
        EXISTS(SELECT 1 FROM post_likes pl WHERE pl.post_id = p.id AND pl.user_id = $1)     AS is_liked,
        EXISTS(SELECT 1 FROM post_bookmarks pb WHERE pb.post_id = p.id AND pb.user_id = $1) AS is_bookmarked,
        (SELECT status FROM user_followers WHERE follower_id = $1 AND following_id = $2)    AS follow_status
      FROM posts p
      JOIN users u ON p.user_id = u.user_id
      LEFT JOIN recipes r ON r.user_post_id = p.id
      WHERE p.user_id = $2
        AND p.is_active = TRUE
        AND LOWER(COALESCE(p.status, 'approved')) = 'approved'
        AND (
          $1 = $2
          OR COALESCE(p.visibility, 'public') = 'public'
          OR (
            COALESCE(p.visibility, 'public') = 'followers'
            AND EXISTS(
              SELECT 1 FROM user_followers uf
              WHERE uf.follower_id = $1 AND uf.following_id = $2 AND uf.status = 'accepted'
            )
          )
        )
      ORDER BY p.created_at DESC
      `,
      [currentUserId, targetId]
    );

    const posts = result.rows.map((row) => ({
      id:           row.id,
      title:        row.title ?? null,
      description:  row.description ?? null,
      image:        row.image_url ?? null,
      video:        row.video_url ?? null,
      tags:         row.tags || [],
      ingredients:  row.ingredients || [],
      instructions: row.instructions || [],
      steps:        row.instructions || [],
      likesCount:   row.likes_count,
      commentsCount: row.comments_count,
      visibility:   row.visibility,
      isLiked:      row.is_liked,
      isBookmarked: row.is_bookmarked,
      postType:     row.post_type,
      createdAt:    row.created_at,
      user: {
        id:          row.user_id,
        name:        row.display_name || [row.first_name, row.last_name].filter(Boolean).join(" ") || row.username,
        avatar:      row.profile_image_url ?? null,
        isVerified:  row.is_verified,
        isPremium:   row.subscription_tier === 'premium',
        subscription_tier: row.subscription_tier || 'free',
        isFollowing: row.follow_status === "accepted",
        followStatus: row.follow_status || "none",
      },
    }));

    return res.json(posts);
  } catch (err) {
    console.error("Get user posts error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

export default router;

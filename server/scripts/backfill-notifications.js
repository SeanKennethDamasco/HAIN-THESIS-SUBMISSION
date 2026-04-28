/**
 * Backfill notifications for existing data.
 *
 * Covers:
 *   1. Approved posts   → post_approved  (system)
 *   2. Post likes       → post_like      (social)
 *   3. Post comments    → post_comment   (social)
 *   4. Comment likes    → comment_like   (social)
 *   5. Account deletions → account_deletion_update (account)
 *
 * Safe to re-run — each section uses NOT EXISTS to skip already-inserted rows.
 *
 * Usage:
 *   node scripts/backfill-notifications.js
 */

import pool from "../db.js";

async function run(label, sql, params = []) {
  try {
    const res = await pool.query(sql, params);
    console.log(`[${label}] inserted: ${res.rowCount}`);
    return res;
  } catch (err) {
    console.error(`[${label}] ERROR:`, err.message);
    throw err;
  }
}

async function backfill() {
  // ── 1. Approved posts ─────────────────────────────────────────────────────
  // Notify each post owner whose post is approved and doesn't already have a
  // post_approved notification for that post.
  await run(
    "approved posts",
    `
    INSERT INTO notifications (user_id, type, category, title, message, data, created_at)
    SELECT
      p.user_id,
      'post_approved',
      'system',
      'Post Approved',
      'Your post ' || CASE WHEN p.title IS NOT NULL AND p.title <> ''
                           THEN '"' || p.title || '"'
                           ELSE '' END || ' has been approved and is now live.',
      jsonb_build_object('post_id', p.id),
      COALESCE(p.reviewed_at, p.updated_at, p.created_at)
    FROM posts p
    WHERE LOWER(p.status) = 'approved'
      AND p.is_active = TRUE
      AND NOT EXISTS (
        SELECT 1 FROM notifications n
        WHERE n.user_id = p.user_id
          AND n.type = 'post_approved'
          AND n.data->>'post_id' = p.id::text
      )
    `
  );

  // ── 2. Post likes ─────────────────────────────────────────────────────────
  // Notify post owner for each like — skip self-likes and existing notifications.
  await run(
    "post likes",
    `
    INSERT INTO notifications (user_id, type, category, title, message, sender_id, data, created_at)
    SELECT
      p.user_id,
      'post_like',
      'social',
      'New Like',
      (u.first_name || ' ' || u.last_name) || ' liked ' ||
        CASE WHEN p.title IS NOT NULL AND p.title <> ''
             THEN '"' || p.title || '"'
             ELSE 'your post' END || '.',
      pl.user_id,
      jsonb_build_object(
        'post_id',    pl.post_id,
        'sender_id',  pl.user_id,
        'sender_name', TRIM(COALESCE(u.first_name, '') || ' ' || COALESCE(u.last_name, ''))
      ),
      pl.created_at
    FROM post_likes pl
    JOIN posts p  ON p.id       = pl.post_id
    JOIN users u  ON u.user_id  = pl.user_id
    WHERE pl.user_id <> p.user_id
      AND NOT EXISTS (
        SELECT 1 FROM notifications n
        WHERE n.type      = 'post_like'
          AND n.sender_id = pl.user_id
          AND n.data->>'post_id' = pl.post_id::text
      )
    `
  );

  // ── 3. Post comments ──────────────────────────────────────────────────────
  // Notify post owner for each comment — skip self-comments and existing notifications.
  await run(
    "post comments",
    `
    INSERT INTO notifications (user_id, type, category, title, message, sender_id, data, created_at)
    SELECT
      p.user_id,
      'post_comment',
      'social',
      'New Comment',
      (u.first_name || ' ' || u.last_name) || ' commented on ' ||
        CASE WHEN p.title IS NOT NULL AND p.title <> ''
             THEN '"' || p.title || '"'
             ELSE 'your post' END || '.',
      c.user_id,
      jsonb_build_object(
        'post_id',    c.post_id,
        'sender_id',  c.user_id,
        'sender_name', TRIM(COALESCE(u.first_name, '') || ' ' || COALESCE(u.last_name, ''))
      ),
      c.created_at
    FROM post_comments c
    JOIN posts p ON p.id      = c.post_id
    JOIN users u ON u.user_id = c.user_id
    WHERE c.user_id <> p.user_id
      AND COALESCE(c.is_active, TRUE) = TRUE
      AND NOT EXISTS (
        SELECT 1 FROM notifications n
        WHERE n.type      = 'post_comment'
          AND n.sender_id = c.user_id
          AND n.data->>'post_id' = c.post_id::text
      )
    `
  );

  // ── 4. Comment likes ──────────────────────────────────────────────────────
  // Notify comment owner for each comment like — skip self-likes and existing notifications.
  await run(
    "comment likes",
    `
    INSERT INTO notifications (user_id, type, category, title, message, sender_id, data, created_at)
    SELECT
      c.user_id,
      'comment_like',
      'social',
      'Comment Liked',
      (u.first_name || ' ' || u.last_name) || ' liked your comment.',
      cl.user_id,
      jsonb_build_object(
        'comment_id', cl.comment_id,
        'sender_id',  cl.user_id,
        'sender_name', TRIM(COALESCE(u.first_name, '') || ' ' || COALESCE(u.last_name, ''))
      ),
      cl.created_at
    FROM comment_likes cl
    JOIN post_comments c ON c.id      = cl.comment_id
    JOIN users u         ON u.user_id = cl.user_id
    WHERE cl.user_id <> c.user_id
      AND NOT EXISTS (
        SELECT 1 FROM notifications n
        WHERE n.type      = 'comment_like'
          AND n.sender_id = cl.user_id
          AND n.data->>'comment_id' = cl.comment_id::text
      )
    `
  );

  // ── 5. Account deletions ──────────────────────────────────────────────────
  // Notify users with a pending deletion who don't already have the notification.
  await run(
    "account deletions",
    `
    INSERT INTO notifications (user_id, type, category, title, message, data, created_at)
    SELECT
      ad.user_id,
      'account_deletion_update',
      'account',
      'Deletion Request Received',
      'Your account deletion request has been received. Your account will be permanently deleted in 30 days. You can cancel this request at any time.',
      jsonb_build_object('scheduled_for', ad.scheduled_for),
      ad.requested_at
    FROM account_deletions ad
    WHERE ad.status = 'pending'
      AND NOT EXISTS (
        SELECT 1 FROM notifications n
        WHERE n.user_id = ad.user_id
          AND n.type    = 'account_deletion_update'
      )
    `
  );

  console.log("\nBackfill complete.");
  await pool.end();
}

backfill().catch((err) => {
  console.error("Backfill failed:", err);
  process.exit(1);
});

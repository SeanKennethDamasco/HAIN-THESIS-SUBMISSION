/**
 * Backfill notifications and thread counters for existing data.
 *
 * Covers:
 *   1. Approved posts -> post_approved
 *   2. Post likes -> post_like
 *   3. Post comments -> post_comment
 *   4. Comment replies -> comment_reply
 *   5. Comment likes -> comment_like
 *   6. Account deletions -> account_deletion_update
 *   7. Thread normalization -> flatten existing reply trees to root comments
 *   8. Thread counters -> replies_count / comments_count repair
 *
 * Safe to re-run. Each section skips already-inserted rows.
 *
 * Usage:
 *   node scripts/backfill-notifications.js
 */

import pool from "../db.js";

async function run(label, sql, params = []) {
  try {
    const res = await pool.query(sql, params);
    console.log(`[${label}] inserted/updated: ${res.rowCount}`);
    return res;
  } catch (err) {
    console.error(`[${label}] ERROR:`, err.message);
    throw err;
  }
}

async function backfill() {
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
        'post_id', pl.post_id,
        'sender_id', pl.user_id,
        'sender_name', TRIM(COALESCE(u.first_name, '') || ' ' || COALESCE(u.last_name, ''))
      ),
      pl.created_at
    FROM post_likes pl
    JOIN posts p ON p.id = pl.post_id
    JOIN users u ON u.user_id = pl.user_id
    WHERE pl.user_id <> p.user_id
      AND NOT EXISTS (
        SELECT 1 FROM notifications n
        WHERE n.type = 'post_like'
          AND n.sender_id = pl.user_id
          AND n.data->>'post_id' = pl.post_id::text
      )
    `
  );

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
        'post_id', c.post_id,
        'sender_id', c.user_id,
        'sender_name', TRIM(COALESCE(u.first_name, '') || ' ' || COALESCE(u.last_name, ''))
      ),
      c.created_at
    FROM post_comments c
    JOIN posts p ON p.id = c.post_id
    JOIN users u ON u.user_id = c.user_id
    WHERE c.user_id <> p.user_id
      AND c.parent_comment_id IS NULL
      AND COALESCE(c.is_active, TRUE) = TRUE
      AND NOT EXISTS (
        SELECT 1 FROM notifications n
        WHERE n.type = 'post_comment'
          AND n.sender_id = c.user_id
          AND n.data->>'post_id' = c.post_id::text
      )
    `
  );

  await run(
    "comment replies",
    `
    INSERT INTO notifications (user_id, type, category, title, message, sender_id, data, created_at)
    SELECT
      parent.user_id,
      'comment_reply',
      'social',
      'New Reply',
      (u.first_name || ' ' || u.last_name) || ' replied to your comment.',
      c.user_id,
      jsonb_build_object(
        'post_id', c.post_id,
        'comment_id', c.id,
        'parent_comment_id', c.parent_comment_id,
        'sender_id', c.user_id,
        'sender_name', TRIM(COALESCE(u.first_name, '') || ' ' || COALESCE(u.last_name, ''))
      ),
      c.created_at
    FROM post_comments c
    JOIN post_comments parent ON parent.id = c.parent_comment_id
    JOIN users u ON u.user_id = c.user_id
    WHERE c.parent_comment_id IS NOT NULL
      AND c.user_id <> parent.user_id
      AND COALESCE(c.is_active, TRUE) = TRUE
      AND COALESCE(parent.is_active, TRUE) = TRUE
      AND NOT EXISTS (
        SELECT 1 FROM notifications n
        WHERE n.user_id = parent.user_id
          AND n.type = 'comment_reply'
          AND n.sender_id = c.user_id
          AND n.data->>'comment_id' = c.id::text
      )
    `
  );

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
        'sender_id', cl.user_id,
        'sender_name', TRIM(COALESCE(u.first_name, '') || ' ' || COALESCE(u.last_name, ''))
      ),
      cl.created_at
    FROM comment_likes cl
    JOIN post_comments c ON c.id = cl.comment_id
    JOIN users u ON u.user_id = cl.user_id
    WHERE cl.user_id <> c.user_id
      AND NOT EXISTS (
        SELECT 1 FROM notifications n
        WHERE n.type = 'comment_like'
          AND n.sender_id = cl.user_id
          AND n.data->>'comment_id' = cl.comment_id::text
      )
    `
  );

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
          AND n.type = 'account_deletion_update'
      )
    `
  );

  await run(
    "thread normalization",
    `
    WITH RECURSIVE thread_roots AS (
      SELECT id AS comment_id, post_id, parent_comment_id, id AS root_id
      FROM post_comments
      UNION ALL
      SELECT tr.comment_id, parent.post_id, parent.parent_comment_id, parent.id AS root_id
      FROM thread_roots tr
      JOIN post_comments parent
        ON parent.id = tr.parent_comment_id
       AND parent.post_id = tr.post_id
      WHERE tr.parent_comment_id IS NOT NULL
    ),
    normalized AS (
      SELECT comment_id, root_id
      FROM thread_roots
      WHERE parent_comment_id IS NULL
    )
    UPDATE post_comments pc
    SET parent_comment_id = normalized.root_id
    FROM normalized
    WHERE pc.id = normalized.comment_id
      AND pc.parent_comment_id IS NOT NULL
      AND pc.parent_comment_id <> normalized.root_id
    `
  );

  await run(
    "thread counters",
    `
    UPDATE post_comments
    SET replies_count = 0;

    UPDATE post_comments parent
    SET replies_count = COALESCE(child_counts.reply_count, 0)
    FROM (
      SELECT parent_comment_id, COUNT(*)::int AS reply_count
      FROM post_comments
      WHERE parent_comment_id IS NOT NULL
        AND COALESCE(is_active, TRUE) = TRUE
      GROUP BY parent_comment_id
    ) child_counts
    WHERE parent.id = child_counts.parent_comment_id
    `
  );

  await run(
    "post comment counters",
    `
    UPDATE posts p
    SET comments_count = (
      SELECT COUNT(*)::int
      FROM post_comments pc
      WHERE pc.post_id = p.id
        AND pc.parent_comment_id IS NULL
        AND COALESCE(pc.is_active, TRUE) = TRUE
    )
    `
  );

  console.log("\\nBackfill complete.");
  await pool.end();
}

backfill().catch((err) => {
  console.error("Backfill failed:", err);
  process.exit(1);
});

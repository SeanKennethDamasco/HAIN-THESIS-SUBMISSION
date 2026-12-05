/**
 * Backfill existing comment threads so all replies point to the root comment.
 *
 * This is a one-time repair for older rows. It keeps future writes unchanged.
 *
 * Usage:
 *   node scripts/backfill-comment-threads.js
 */

import pool from "../db.js";

async function run(label, sql) {
  try {
    const res = await pool.query(sql);
    console.log(`[${label}] rows affected: ${res.rowCount}`);
    return res;
  } catch (err) {
    console.error(`[${label}] ERROR:`, err.message);
    throw err;
  }
}

async function backfill() {
  await run(
    "flatten reply parent ids",
    `
    WITH RECURSIVE comment_roots AS (
      SELECT id AS comment_id, post_id, parent_comment_id, id AS root_id
      FROM post_comments
      UNION ALL
      SELECT cr.comment_id, parent.post_id, parent.parent_comment_id, parent.id AS root_id
      FROM comment_roots cr
      JOIN post_comments parent
        ON parent.id = cr.parent_comment_id
       AND parent.post_id = cr.post_id
      WHERE cr.parent_comment_id IS NOT NULL
    ),
    normalized AS (
      SELECT DISTINCT ON (comment_id)
        comment_id,
        root_id
      FROM comment_roots
      WHERE parent_comment_id IS NULL
      ORDER BY comment_id, root_id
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
    "reset reply counters",
    `
    UPDATE post_comments
    SET replies_count = 0
    `
  );

  await run(
    "rebuild reply counters",
    `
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
    "rebuild post comment counts",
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

  console.log("\\nComment thread backfill complete.");
  await pool.end();
}

backfill().catch((err) => {
  console.error("Comment thread backfill failed:", err);
  process.exit(1);
});

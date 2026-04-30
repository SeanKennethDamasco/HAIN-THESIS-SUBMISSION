-- ============================================================
-- HAIN — Backfill Notifications from Existing Activity
-- Run this once on Neon to generate notifications for all
-- past actions (likes, comments, follows) across all accounts.
-- Safe to re-run: uses NOT EXISTS to skip duplicates.
-- ============================================================

-- 1. Post likes → post_like notifications
INSERT INTO notifications (user_id, type, category, title, message, sender_id, data, created_at)
SELECT
  p.user_id                                                          AS user_id,
  'post_like'                                                        AS type,
  'social'                                                           AS category,
  'New Like'                                                         AS title,
  COALESCE(u.first_name || ' ' || u.last_name, u.username)
    || ' liked your post'
    || CASE WHEN p.title IS NOT NULL AND p.title != ''
            THEN ' "' || p.title || '".'
            ELSE '.' END                                             AS message,
  pl.user_id                                                         AS sender_id,
  jsonb_build_object(
    'post_id',     p.id,
    'sender_id',   pl.user_id,
    'sender_name', COALESCE(u.first_name || ' ' || u.last_name, u.username)
  )                                                                  AS data,
  COALESCE(pl.created_at, NOW())                                     AS created_at
FROM post_likes pl
JOIN posts  p ON pl.post_id  = p.id
JOIN users  u ON pl.user_id  = u.user_id
WHERE pl.user_id != p.user_id          -- skip self-likes
  AND p.is_active = TRUE
  AND NOT EXISTS (
    SELECT 1 FROM notifications n
    WHERE n.user_id    = p.user_id
      AND n.type       = 'post_like'
      AND n.sender_id  = pl.user_id
      AND n.data->>'post_id' = p.id::text
  );

-- 2. Post comments → post_comment notifications (top-level only)
INSERT INTO notifications (user_id, type, category, title, message, sender_id, data, created_at)
SELECT
  p.user_id                                                          AS user_id,
  'post_comment'                                                     AS type,
  'social'                                                           AS category,
  'New Comment'                                                      AS title,
  COALESCE(u.first_name || ' ' || u.last_name, u.username)
    || ' commented on your post'
    || CASE WHEN p.title IS NOT NULL AND p.title != ''
            THEN ' "' || p.title || '".'
            ELSE '.' END                                             AS message,
  c.user_id                                                          AS sender_id,
  jsonb_build_object(
    'post_id',     c.post_id,
    'sender_id',   c.user_id,
    'sender_name', COALESCE(u.first_name || ' ' || u.last_name, u.username)
  )                                                                  AS data,
  COALESCE(c.created_at, NOW())                                      AS created_at
FROM post_comments c
JOIN posts  p ON c.post_id  = p.id
JOIN users  u ON c.user_id  = u.user_id
WHERE c.user_id != p.user_id           -- skip commenting on own post
  AND c.parent_comment_id IS NULL      -- top-level comments only
  AND COALESCE(c.is_active, TRUE) = TRUE
  AND p.is_active = TRUE
  AND NOT EXISTS (
    SELECT 1 FROM notifications n
    WHERE n.user_id    = p.user_id
      AND n.type       = 'post_comment'
      AND n.sender_id  = c.user_id
      AND n.data->>'post_id' = c.post_id::text
  );

-- 3. Comment likes → comment_like notifications
INSERT INTO notifications (user_id, type, category, title, message, sender_id, data, created_at)
SELECT
  c.user_id                                                          AS user_id,
  'comment_like'                                                     AS type,
  'social'                                                           AS category,
  'Comment Liked'                                                    AS title,
  COALESCE(u.first_name || ' ' || u.last_name, u.username)
    || ' liked your comment.'                                        AS message,
  cl.user_id                                                         AS sender_id,
  jsonb_build_object(
    'comment_id',  cl.comment_id,
    'sender_id',   cl.user_id,
    'sender_name', COALESCE(u.first_name || ' ' || u.last_name, u.username)
  )                                                                  AS data,
  COALESCE(cl.created_at, NOW())                                     AS created_at
FROM comment_likes cl
JOIN post_comments c ON cl.comment_id = c.id
JOIN users         u ON cl.user_id    = u.user_id
WHERE cl.user_id != c.user_id          -- skip liking own comment
  AND COALESCE(c.is_active, TRUE) = TRUE
  AND NOT EXISTS (
    SELECT 1 FROM notifications n
    WHERE n.user_id    = c.user_id
      AND n.type       = 'comment_like'
      AND n.sender_id  = cl.user_id
      AND n.data->>'comment_id' = cl.comment_id::text
  );

-- 4. Accepted follows → follow_accept notifications (notify the follower)
INSERT INTO notifications (user_id, type, category, title, message, sender_id, data, created_at)
SELECT
  uf.follower_id                                                     AS user_id,
  'follow_accept'                                                    AS type,
  'social'                                                           AS category,
  'Follow Request Accepted'                                          AS title,
  COALESCE(u.first_name || ' ' || u.last_name, u.username)
    || ' accepted your follow request.'                              AS message,
  uf.following_id                                                    AS sender_id,
  jsonb_build_object(
    'sender_id',   uf.following_id,
    'sender_name', COALESCE(u.first_name || ' ' || u.last_name, u.username)
  )                                                                  AS data,
  COALESCE(uf.created_at, NOW())                                     AS created_at
FROM user_followers uf
JOIN users u ON uf.following_id = u.user_id
WHERE uf.status = 'accepted'
  AND NOT EXISTS (
    SELECT 1 FROM notifications n
    WHERE n.user_id    = uf.follower_id
      AND n.type       = 'follow_accept'
      AND n.sender_id  = uf.following_id
  );

-- 5. Pending follows → follow_request notifications (notify the person being followed)
INSERT INTO notifications (user_id, type, category, title, message, sender_id, data, created_at)
SELECT
  uf.following_id                                                    AS user_id,
  'follow_request'                                                   AS type,
  'social'                                                           AS category,
  'New Follow Request'                                               AS title,
  COALESCE(u.first_name || ' ' || u.last_name, u.username)
    || ' wants to follow you.'                                       AS message,
  uf.follower_id                                                     AS sender_id,
  jsonb_build_object(
    'sender_id',   uf.follower_id,
    'sender_name', COALESCE(u.first_name || ' ' || u.last_name, u.username)
  )                                                                  AS data,
  COALESCE(uf.created_at, NOW())                                     AS created_at
FROM user_followers uf
JOIN users u ON uf.follower_id = u.user_id
WHERE uf.status = 'pending'
  AND NOT EXISTS (
    SELECT 1 FROM notifications n
    WHERE n.user_id    = uf.following_id
      AND n.type       = 'follow_request'
      AND n.sender_id  = uf.follower_id
  );

-- Summary: how many were inserted per type
SELECT type, COUNT(*) AS inserted
FROM notifications
WHERE created_at > NOW() - INTERVAL '1 minute'
GROUP BY type
ORDER BY type;

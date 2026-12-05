-- HAIN backfill for existing activity and comment thread counters.
-- Safe to re-run: each section uses NOT EXISTS to skip duplicates.

-- 1. Post likes -> post_like notifications
INSERT INTO notifications (user_id, type, category, title, message, sender_id, data, created_at)
SELECT
  p.user_id,
  'post_like',
  'social',
  'New Like',
  COALESCE(u.first_name || ' ' || u.last_name, u.username)
    || ' liked your post'
    || CASE WHEN p.title IS NOT NULL AND p.title <> ''
            THEN ' "' || p.title || '".'
            ELSE '.' END,
  pl.user_id,
  jsonb_build_object(
    'post_id', pl.post_id,
    'sender_id', pl.user_id,
    'sender_name', COALESCE(u.first_name || ' ' || u.last_name, u.username)
  ),
  COALESCE(pl.created_at, NOW())
FROM post_likes pl
JOIN posts p ON pl.post_id = p.id
JOIN users u ON pl.user_id = u.user_id
WHERE pl.user_id <> p.user_id
  AND NOT EXISTS (
    SELECT 1 FROM notifications n
    WHERE n.user_id = p.user_id
      AND n.type = 'post_like'
      AND n.sender_id = pl.user_id
      AND n.data->>'post_id' = p.id::text
  );

-- 2. Top-level post comments -> post_comment notifications
INSERT INTO notifications (user_id, type, category, title, message, sender_id, data, created_at)
SELECT
  p.user_id,
  'post_comment',
  'social',
  'New Comment',
  COALESCE(u.first_name || ' ' || u.last_name, u.username)
    || ' commented on your post'
    || CASE WHEN p.title IS NOT NULL AND p.title <> ''
            THEN ' "' || p.title || '".'
            ELSE '.' END,
  c.user_id,
  jsonb_build_object(
    'post_id', c.post_id,
    'sender_id', c.user_id,
    'sender_name', COALESCE(u.first_name || ' ' || u.last_name, u.username)
  ),
  COALESCE(c.created_at, NOW())
FROM post_comments c
JOIN posts p ON c.post_id = p.id
JOIN users u ON c.user_id = u.user_id
WHERE c.user_id <> p.user_id
  AND c.parent_comment_id IS NULL
  AND COALESCE(c.is_active, TRUE) = TRUE
  AND p.is_active = TRUE
  AND NOT EXISTS (
    SELECT 1 FROM notifications n
    WHERE n.user_id = p.user_id
      AND n.type = 'post_comment'
      AND n.sender_id = c.user_id
      AND n.data->>'post_id' = c.post_id::text
  );

-- 3. Reply comments -> comment_reply notifications
INSERT INTO notifications (user_id, type, category, title, message, sender_id, data, created_at)
SELECT
  parent.user_id,
  'comment_reply',
  'social',
  'New Reply',
  COALESCE(u.first_name || ' ' || u.last_name, u.username)
    || ' replied to your comment.',
  c.user_id,
  jsonb_build_object(
    'post_id', c.post_id,
    'comment_id', c.id,
    'parent_comment_id', c.parent_comment_id,
    'sender_id', c.user_id,
    'sender_name', COALESCE(u.first_name || ' ' || u.last_name, u.username)
  ),
  COALESCE(c.created_at, NOW())
FROM post_comments c
JOIN post_comments parent ON parent.id = c.parent_comment_id
JOIN users u ON c.user_id = u.user_id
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
  );

-- 4. Comment likes -> comment_like notifications
INSERT INTO notifications (user_id, type, category, title, message, sender_id, data, created_at)
SELECT
  c.user_id,
  'comment_like',
  'social',
  'Comment Liked',
  COALESCE(u.first_name || ' ' || u.last_name, u.username) || ' liked your comment.',
  cl.user_id,
  jsonb_build_object(
    'comment_id', cl.comment_id,
    'sender_id', cl.user_id,
    'sender_name', COALESCE(u.first_name || ' ' || u.last_name, u.username)
  ),
  COALESCE(cl.created_at, NOW())
FROM comment_likes cl
JOIN post_comments c ON cl.comment_id = c.id
JOIN users u ON cl.user_id = u.user_id
WHERE cl.user_id <> c.user_id
  AND COALESCE(c.is_active, TRUE) = TRUE
  AND NOT EXISTS (
    SELECT 1 FROM notifications n
    WHERE n.user_id = c.user_id
      AND n.type = 'comment_like'
      AND n.sender_id = cl.user_id
      AND n.data->>'comment_id' = cl.comment_id::text
  );

-- 5. Account deletions -> account_deletion_update notifications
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
  );

-- 6. Repair thread counters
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
WHERE parent.id = child_counts.parent_comment_id;

UPDATE posts p
SET comments_count = (
  SELECT COUNT(*)::int
  FROM post_comments pc
  WHERE pc.post_id = p.id
    AND pc.parent_comment_id IS NULL
    AND COALESCE(pc.is_active, TRUE) = TRUE
);

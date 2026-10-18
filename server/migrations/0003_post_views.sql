-- Feed posts each user has scrolled past. A shuffled feed puts posts the user
-- hasn't seen in the last 7 days first; older rows count as unseen again and
-- are pruned by markPostsSeen.
CREATE TABLE IF NOT EXISTS post_views (
  user_id UUID NOT NULL,
  post_id UUID NOT NULL,
  seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, post_id)
);
CREATE INDEX IF NOT EXISTS idx_post_views_seen_at ON post_views (seen_at);

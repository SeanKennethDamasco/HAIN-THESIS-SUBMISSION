ALTER TABLE posts
ADD COLUMN IF NOT EXISTS auto_classified_at TIMESTAMPTZ;

ALTER TABLE posts
ADD COLUMN IF NOT EXISTS auto_classification_decision VARCHAR(20);

ALTER TABLE posts
ADD COLUMN IF NOT EXISTS auto_classification_layer VARCHAR(40);

ALTER TABLE posts
ADD COLUMN IF NOT EXISTS auto_classification_error TEXT;

CREATE INDEX IF NOT EXISTS idx_posts_auto_classification_queue
  ON posts(status, auto_classified_at, created_at)
  WHERE auto_classified_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_flagged_content_status_created
  ON flagged_content(status, created_at DESC);

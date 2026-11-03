-- Archive for newsfeed ads (proposal, NOT applied).
--
-- feed_ads is owned by the HAIN app server (server/migrations/0005_feed_ads.sql), so like
-- sql/022_feed_ads_video.sql this should ship there as its next migration. There is
-- intentionally no npm script for it here.
--
-- Backward compatible: a nullable column, with no change to existing rows. Archiving also
-- sets is_active = FALSE, so GET /feed/ads stops serving an archived ad without changes.
-- Until this is applied, the dashboard reports archiving as unavailable.

ALTER TABLE feed_ads
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;

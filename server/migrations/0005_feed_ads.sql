-- Newsfeed ads shown to Freemium users (Table 2: "Newsfeed: Ads").
-- Created and managed in the admin panel (/admin/ads); the app reads the
-- live ones from GET /feed/ads. When none are live, the app shows its
-- built-in HAIN plan ads instead.
CREATE TABLE IF NOT EXISTS feed_ads (
  ad_id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),

  -- What the card shows
  advertiser_name     TEXT        NOT NULL DEFAULT 'HAIN',  -- header name, next to "Sponsored"
  advertiser_logo_url TEXT,                                 -- header avatar (NULL = HAIN logo)
  badge               TEXT,                                 -- small tag on the image, e.g. "HAIN BASIC", "PROMO"
  title               TEXT        NOT NULL,                 -- headline
  body                TEXT,                                 -- one or two short sentences
  image_url           TEXT        NOT NULL,                 -- background photo (Cloudinary)
  image_public_id     TEXT,                                 -- Cloudinary id, to delete the photo with the ad
  cta_label           TEXT        NOT NULL DEFAULT 'Learn more', -- button text
  price_text          TEXT,                                 -- optional, next to the button, e.g. "₱99/mo"

  -- What tapping it does
  --   plans  → opens Subscriptions; action_value = 'basic' | 'pro'
  --   url    → opens a website;     action_value = 'https://…'
  --   recipe → opens a HAIN recipe; action_value = recipes.recipe_id
  action_type         TEXT        NOT NULL DEFAULT 'plans'
                      CHECK (action_type IN ('plans', 'url', 'recipe')),
  action_value        TEXT,

  -- When and how often it shows
  is_active           BOOLEAN     NOT NULL DEFAULT TRUE,
  starts_at           TIMESTAMPTZ,                          -- NULL = right away
  ends_at             TIMESTAMPTZ,                          -- NULL = no end
  priority            INTEGER     NOT NULL DEFAULT 0,       -- higher shows first

  -- Simple reporting
  impressions         INTEGER     NOT NULL DEFAULT 0,
  clicks              INTEGER     NOT NULL DEFAULT 0,

  created_by          UUID,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT feed_ads_dates CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at)
);

CREATE INDEX IF NOT EXISTS feed_ads_live ON feed_ads (is_active, priority DESC, created_at DESC);

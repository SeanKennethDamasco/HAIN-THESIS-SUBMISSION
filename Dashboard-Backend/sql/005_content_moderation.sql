-- ── banned_words ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS banned_words (
  id         SERIAL PRIMARY KEY,
  word       VARCHAR(255) NOT NULL,
  severity   VARCHAR(20)  NOT NULL DEFAULT 'moderate',
  source     VARCHAR(30)  NOT NULL DEFAULT 'manual',
  added_by   INTEGER REFERENCES admins(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS banned_words_word_unique ON banned_words (LOWER(word));

-- ── flagged_content ───────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS flagged_content (
  id            BIGSERIAL PRIMARY KEY,
  content_type  VARCHAR(20)  NOT NULL,                -- post | comment | username
  content_id    TEXT         NOT NULL,
  content_text  TEXT,
  matched_words TEXT[]       NOT NULL DEFAULT '{}',
  severity      VARCHAR(20)  NOT NULL DEFAULT 'moderate',
  status        VARCHAR(20)  NOT NULL DEFAULT 'pending', -- pending | resolved
  resolution    VARCHAR(30),                           -- cleared | action_taken
  resolved_by   INTEGER REFERENCES admins(id) ON DELETE SET NULL,
  resolved_at   TIMESTAMPTZ,
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  CONSTRAINT flagged_content_unique UNIQUE (content_type, content_id)
);

CREATE INDEX IF NOT EXISTS idx_flagged_content_status   ON flagged_content(status);
CREATE INDEX IF NOT EXISTS idx_flagged_content_type     ON flagged_content(content_type);
CREATE INDEX IF NOT EXISTS idx_flagged_content_created  ON flagged_content(created_at DESC);

-- ── word_suggestions ──────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS word_suggestions (
  id               BIGSERIAL PRIMARY KEY,
  word             VARCHAR(255) NOT NULL,
  source           VARCHAR(30)  NOT NULL,
  occurrence_count INTEGER      NOT NULL DEFAULT 1,
  status           VARCHAR(20)  NOT NULL DEFAULT 'pending',
  reviewed_by      INTEGER REFERENCES admins(id) ON DELETE SET NULL,
  reviewed_at      TIMESTAMPTZ,
  created_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS word_suggestions_word_unique ON word_suggestions (LOWER(word));

-- ── seed: common Filipino + English profanity ─────────────────────────────────
INSERT INTO banned_words (word, severity, source) VALUES
  ('putang ina',  'severe',   'seed'),
  ('putangina',   'severe',   'seed'),
  ('tangina',     'severe',   'seed'),
  ('puta',        'severe',   'seed'),
  ('pakyu',       'severe',   'seed'),
  ('gago',        'moderate', 'seed'),
  ('gaga',        'moderate', 'seed'),
  ('ulol',        'moderate', 'seed'),
  ('tarantado',   'moderate', 'seed'),
  ('tanga',       'mild',     'seed'),
  ('bobo',        'mild',     'seed'),
  ('leche',       'mild',     'seed'),
  ('bwisit',      'mild',     'seed'),
  ('inutil',      'mild',     'seed'),
  ('hayop ka',    'moderate', 'seed'),
  ('fuck',        'severe',   'seed'),
  ('fucking',     'severe',   'seed'),
  ('shit',        'moderate', 'seed'),
  ('bitch',       'moderate', 'seed'),
  ('asshole',     'moderate', 'seed'),
  ('bastard',     'moderate', 'seed'),
  ('idiot',       'mild',     'seed'),
  ('stupid',      'mild',     'seed'),
  ('retard',      'severe',   'seed'),
  ('whore',       'severe',   'seed'),
  ('slut',        'severe',   'seed')
ON CONFLICT DO NOTHING;

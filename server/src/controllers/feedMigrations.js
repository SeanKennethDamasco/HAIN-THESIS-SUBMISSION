import { query } from "../../db.js";
import {
  backfillPendingFollowRequests,
  instructionsAsTextArraySql,
  instructionsCountSql,
  topLevelCommentsCountSql,
  normalizeInstructionTextSql,
} from "./feedHelpers.js";

export async function runFeedMigrations() {
  // Run each migration independently so one failure doesn't block the rest
  const run = async (sql) => {
    try {
      await query(sql);
    } catch (e) {
      console.error("Migration error:", e.message);
    }
  };

  // --- user_followers ---
  await run(`
    CREATE TABLE IF NOT EXISTS user_followers (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      follower_id UUID NOT NULL,
      following_id UUID NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(follower_id, following_id)
    )
  `);

  // --- post_likes ---
  await run(`
    CREATE TABLE IF NOT EXISTS post_likes (
      post_id UUID NOT NULL,
      user_id UUID NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      PRIMARY KEY (post_id, user_id)
    )
  `);
  // Remove duplicate like rows (keep earliest per post+user) before creating unique index
  await run(`
    DELETE FROM post_likes
    WHERE ctid NOT IN (
      SELECT MIN(ctid)
      FROM post_likes
      GROUP BY post_id, user_id
    )
  `);
  // Ensure unique constraint exists even if table was created before PK was defined
  await run(
    `CREATE UNIQUE INDEX IF NOT EXISTS post_likes_unique ON post_likes (post_id, user_id)`,
  );
  // Resync likes_count from actual post_likes rows (fixes inflated counts from old duplicates)
  await run(`
    UPDATE posts p
    SET likes_count = (
      SELECT COUNT(*) FROM post_likes pl WHERE pl.post_id = p.id
    )
  `);
  // Resync comments_count from active top-level post_comments rows only
  await run(`
    UPDATE posts p
    SET comments_count = (
      SELECT COUNT(*) FROM post_comments pc
      WHERE pc.post_id = p.id
      AND COALESCE(pc.is_active, TRUE) = TRUE
      AND pc.parent_comment_id IS NULL
    )
  `);

  // --- post_bookmarks ---
  await run(`
    CREATE TABLE IF NOT EXISTS post_bookmarks (
      post_id UUID NOT NULL,
      user_id UUID NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      PRIMARY KEY (post_id, user_id)
    )
  `);
  // Remove duplicate bookmark rows before creating unique index
  await run(`
    DELETE FROM post_bookmarks
    WHERE ctid NOT IN (
      SELECT MIN(ctid)
      FROM post_bookmarks
      GROUP BY post_id, user_id
    )
  `);
  await run(
    `CREATE UNIQUE INDEX IF NOT EXISTS post_bookmarks_unique ON post_bookmarks (post_id, user_id)`,
  );

  // --- post_comments ---
  await run(`
    CREATE TABLE IF NOT EXISTS post_comments (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      post_id UUID NOT NULL,
      user_id UUID NOT NULL,
      content TEXT NOT NULL,
      is_active BOOLEAN DEFAULT TRUE,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  await run(
    `ALTER TABLE post_comments ADD COLUMN IF NOT EXISTS media_url TEXT`,
  );
  await run(
    `ALTER TABLE post_comments ADD COLUMN IF NOT EXISTS media_type VARCHAR(10)`,
  );

  // --- recipe_bookmarks ---
  await run(`
    CREATE TABLE IF NOT EXISTS recipe_bookmarks (
      recipe_id UUID NOT NULL,
      user_id UUID NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      PRIMARY KEY (recipe_id, user_id)
    )
  `);
  // Tracks which screen the save happened from ('official' = browsed
  // directly from the Hain library, 'ai' = saved off an AI/Ino suggestion)
  // so the Saved Recipes screen can split them into tabs — the recipe
  // itself doesn't carry this, since AI suggestions are just recommended
  // rows from the same `recipes` table, not a separate content type.
  await run(
    `ALTER TABLE recipe_bookmarks ADD COLUMN IF NOT EXISTS saved_via VARCHAR(20) NOT NULL DEFAULT 'official'`,
  );

  // --- posts columns ---
  await run(
    `ALTER TABLE posts ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT TRUE`,
  );
  await run(`ALTER TABLE posts ADD COLUMN IF NOT EXISTS video_url TEXT`);
  await run(
    `ALTER TABLE posts ADD COLUMN IF NOT EXISTS tags TEXT[] DEFAULT '{}'`,
  );
  await run(
    `ALTER TABLE posts ADD COLUMN IF NOT EXISTS likes_count INTEGER DEFAULT 0`,
  );
  await run(
    `ALTER TABLE posts ADD COLUMN IF NOT EXISTS comments_count INTEGER DEFAULT 0`,
  );
  await run(
    `ALTER TABLE posts ADD COLUMN IF NOT EXISTS step_images TEXT[] DEFAULT '{}'`,
  );

  // --- pg_trgm extension for fuzzy / similarity search ---
  await run(`CREATE EXTENSION IF NOT EXISTS pg_trgm`);

  // --- instructions: convert JSONB -> TEXT[] if an older migration created it as JSONB ---
  await run(`
    DO $$
    DECLARE
      rec record;
    BEGIN
      FOR rec IN
        SELECT table_name
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name IN ('posts', 'recipes')
          AND column_name = 'instructions'
          AND data_type = 'jsonb'
      LOOP
        EXECUTE format('ALTER TABLE %I DROP COLUMN IF EXISTS instructions_text_tmp', rec.table_name);
        EXECUTE format('ALTER TABLE %I ADD COLUMN instructions_text_tmp TEXT[] DEFAULT ARRAY[]::TEXT[]', rec.table_name);
        EXECUTE format(
          'UPDATE %I
           SET instructions_text_tmp = COALESCE(
             (
               SELECT array_agg(value)
               FROM jsonb_array_elements_text(
                 CASE
                   WHEN instructions IS NULL THEN ''[]''::jsonb
                   WHEN jsonb_typeof(instructions) = ''array'' THEN instructions
                   ELSE jsonb_build_array(instructions)
                 END
               ) AS value
             ),
             ARRAY[]::TEXT[]
           )',
          rec.table_name
        );
        EXECUTE format('ALTER TABLE %I DROP COLUMN instructions', rec.table_name);
        EXECUTE format('ALTER TABLE %I RENAME COLUMN instructions_text_tmp TO instructions', rec.table_name);
      END LOOP;
    END $$
  `);

  // --- ingredients: convert TEXT[] → JSONB if needed ---
  await run(`
    DO $$
    DECLARE
      col_type text;
    BEGIN
      SELECT data_type INTO col_type
      FROM information_schema.columns
      WHERE table_name = 'posts' AND column_name = 'ingredients';

      IF col_type IS NULL THEN
        EXECUTE 'ALTER TABLE posts ADD COLUMN ingredients JSONB DEFAULT ''[]''::jsonb';
      ELSIF col_type = 'ARRAY' THEN
        EXECUTE 'ALTER TABLE posts DROP COLUMN ingredients';
        EXECUTE 'ALTER TABLE posts ADD COLUMN ingredients JSONB DEFAULT ''[]''::jsonb';
      END IF;
    END $$
  `);

  // instructions stays as TEXT[] — no conversion needed

  // --- users columns ---
  await run(
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT TRUE`,
  );
  await run(
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ`,
  );
  await run(
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS is_verified BOOLEAN DEFAULT FALSE`,
  );
  await run(
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_image_url TEXT`,
  );
  await run(
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ`,
  );
  await run(`ALTER TABLE users ADD COLUMN IF NOT EXISTS display_name TEXT`);
  await run(`ALTER TABLE users ADD COLUMN IF NOT EXISTS bio TEXT`);
  await run(
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS follow_requests_required BOOLEAN DEFAULT FALSE`,
  );
  await run(`
    UPDATE users u
    SET follow_requests_required = TRUE
    WHERE COALESCE(u.follow_requests_required, FALSE) = FALSE
      AND EXISTS (
        SELECT 1
        FROM user_followers uf
        WHERE uf.following_id = u.user_id
          AND uf.status = 'pending'
      )
  `);

  // Ensure all optional columns allow NULL regardless of original table definition
  await run(`ALTER TABLE posts ALTER COLUMN title DROP NOT NULL`);
  await run(`ALTER TABLE posts ALTER COLUMN description DROP NOT NULL`);
  await run(`ALTER TABLE posts ALTER COLUMN image_url DROP NOT NULL`);
  await run(`ALTER TABLE posts ALTER COLUMN video_url DROP NOT NULL`);
  await run(`ALTER TABLE posts ALTER COLUMN ingredients DROP NOT NULL`);
  await run(`ALTER TABLE posts ALTER COLUMN instructions DROP NOT NULL`);

  // --- follow status: default 'accepted' so existing rows stay intact ---
  await run(
    `ALTER TABLE user_followers ADD COLUMN IF NOT EXISTS status VARCHAR(20) DEFAULT 'accepted'`,
  );

  // --- post visibility ---
  await run(
    `ALTER TABLE posts ADD COLUMN IF NOT EXISTS visibility VARCHAR(20) DEFAULT 'public'`,
  );

  // --- notifications table (no-op if already exists) ---
  await run(`
    CREATE TABLE IF NOT EXISTS notifications (
      notification_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL,
      type VARCHAR(50) NOT NULL,
      title TEXT,
      message TEXT,
      data JSONB DEFAULT '{}'::jsonb,
      is_read BOOLEAN DEFAULT FALSE,
      read_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  await run(
    `ALTER TABLE notifications ADD COLUMN IF NOT EXISTS category VARCHAR(50)`,
  );
  await run(
    `ALTER TABLE notifications ADD COLUMN IF NOT EXISTS sender_id UUID`,
  );
  await run(`
    CREATE TABLE IF NOT EXISTS user_push_tokens (
      token_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
      expo_push_token TEXT NOT NULL,
      device_platform VARCHAR(30),
      is_active BOOLEAN DEFAULT TRUE,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE (user_id, expo_push_token)
    )
  `);
  try {
    const backfilledCount = await backfillPendingFollowRequests();
    console.log(
      `[FOLLOW] Backfilled ${backfilledCount} pending follow request notifications`,
    );
  } catch (e) {
    console.error("Follow request backfill error:", e.message);
  }
  await run(
    `ALTER TABLE notifications DROP CONSTRAINT IF EXISTS chk_notifications_type`,
  );
  await run(`
    ALTER TABLE notifications
    ADD CONSTRAINT chk_notifications_type CHECK (
      type IN (
        'like', 'comment', 'follow', 'mention', 'recipe_featured', 'expiry_alert', 'ai_suggestion', 'system', 'achievement',
        'post_like', 'post_comment', 'comment_like', 'follow_request', 'follow_accept', 'follow_new',
        'report_reviewing', 'post_hidden', 'system_announcement', 'account_deletion_update', 'subscription_due',
        'help_center_update', 'meal_plan_today', 'meal_prep_reminder', 'meal_schedule',
        'REPORT_SENT', 'REPORT_ACTION', 'SYSTEM_INFO', 'LIKE_POST', 'COMMENT_POST', 'COMMENT_REPLY', 'COMMENT_LIKE',
        'FOLLOW_REQUEST', 'FOLLOW_NEW', 'FOLLOW_SUCCESS', 'MEAL_REMINDER', 'SUBSCRIPTION_DUE', 'HELP_REPLY', 'DELETION_UPDATE',
        'POST_UNDER_REVIEW', 'POST_ACCEPTED', 'POST_REJECTED', 'POST_NEEDS_REVISION'
      )
    )
  `);
  await run(`
    CREATE OR REPLACE FUNCTION notify_post_moderation()
    RETURNS TRIGGER AS $$
    DECLARE
      normalized_status TEXT;
      notif_type TEXT;
      notif_title TEXT;
      notif_message TEXT;
      notif_data JSONB;
      timestamp_text TEXT;
    BEGIN
      normalized_status := LOWER(COALESCE(NEW.status, 'pending'));

      IF TG_OP = 'UPDATE' THEN
        IF LOWER(COALESCE(OLD.status, '')) = normalized_status
           AND COALESCE(OLD.admin_remarks, '') = COALESCE(NEW.admin_remarks, '')
           AND COALESCE(OLD.reviewed_at, 'epoch'::timestamptz) = COALESCE(NEW.reviewed_at, 'epoch'::timestamptz) THEN
          RETURN NEW;
        END IF;
      END IF;

      CASE normalized_status
        WHEN 'pending' THEN
          notif_type := 'POST_UNDER_REVIEW';
          notif_title := 'Post Under Review';
          timestamp_text := TO_CHAR(COALESCE(NEW.created_at, NOW()) AT TIME ZONE 'Asia/Manila', 'Mon DD, YYYY HH12:MI AM');
          notif_message := 'Under Review: Wait for the admin to review your post. ' || timestamp_text;
        WHEN 'approved' THEN
          notif_type := 'POST_ACCEPTED';
          notif_title := 'Post Accepted';
          notif_message := 'Accepted: Your post was accepted! It is now visible to the community.';
        WHEN 'rejected' THEN
          notif_type := 'POST_REJECTED';
          notif_title := 'Post Rejected';
          notif_message := 'Rejected: Your post was rejected due to community guidelines.';
        WHEN 'revision' THEN
          notif_type := 'POST_NEEDS_REVISION';
          notif_title := 'Post Needs Revision';
          notif_message := 'Needs Revision: Your post needs revision. Admin remarks: ' || COALESCE(NULLIF(TRIM(NEW.admin_remarks), ''), 'No remarks provided.');
        ELSE
          RETURN NEW;
      END CASE;

      notif_data := jsonb_build_object(
        'post_id', NEW.id,
        'current_status', normalized_status,
        'post_type', COALESCE(NEW.post_type, 'standard')
      );

      IF COALESCE(NEW.admin_remarks, '') <> '' THEN
        notif_data := notif_data || jsonb_build_object('admin_remarks', NEW.admin_remarks);
      END IF;

      INSERT INTO notifications (user_id, type, category, title, message, data, created_at)
      SELECT
        NEW.user_id,
        notif_type,
        'system',
        notif_title,
        notif_message,
        notif_data,
        COALESCE(NEW.reviewed_at, NEW.created_at, NOW())
      WHERE NEW.user_id IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM notifications n
          WHERE n.user_id = NEW.user_id
            AND n.type = notif_type
            AND n.data->>'post_id' = NEW.id::text
        );

      RETURN NEW;
    END;
    $$ LANGUAGE plpgsql;
  `);
  await run(`DROP TRIGGER IF EXISTS trg_notify_post_moderation ON posts`);
  await run(`
    CREATE TRIGGER trg_notify_post_moderation
    AFTER INSERT OR UPDATE OF status, admin_remarks, reviewed_at ON posts
    FOR EACH ROW
    EXECUTE FUNCTION notify_post_moderation()
  `);
  await run(
    `ALTER TABLE post_comments ADD COLUMN IF NOT EXISTS parent_comment_id UUID`,
  );
  await run(`
    CREATE OR REPLACE FUNCTION notify_post_like()
    RETURNS TRIGGER AS $$
    DECLARE
      post_owner_id UUID;
      post_title TEXT;
      sender_name TEXT;
      post_type TEXT;
    BEGIN
      SELECT p.user_id, p.title, p.post_type INTO post_owner_id, post_title, post_type
      FROM posts p
      WHERE p.id = NEW.post_id;

      IF post_owner_id IS NULL OR post_owner_id = NEW.user_id THEN
        RETURN NEW;
      END IF;

      SELECT COALESCE(NULLIF(u.display_name, ''), NULLIF(CONCAT_WS(' ', u.first_name, u.last_name), ''), u.username, 'Someone')
      INTO sender_name
      FROM users u
      WHERE u.user_id = NEW.user_id;

      INSERT INTO notifications (user_id, type, category, title, message, sender_id, data)
      SELECT
        post_owner_id,
        'LIKE_POST',
        'social',
        'New Like',
        COALESCE(sender_name, 'Someone') || ' liked ' || COALESCE('"' || NULLIF(post_title, '') || '"', 'your post') || '.',
        NEW.user_id,
        jsonb_build_object(
          'post_id', NEW.post_id,
          'post_type', COALESCE(post_type, 'standard'),
          'sender_id', NEW.user_id,
          'sender_name', COALESCE(sender_name, 'Someone')
        )
      WHERE NOT EXISTS (
        SELECT 1 FROM notifications n
        WHERE n.user_id = post_owner_id
          AND n.type = 'LIKE_POST'
          AND n.sender_id = NEW.user_id
          AND n.data->>'post_id' = NEW.post_id::text
      );

      RETURN NEW;
    END;
    $$ LANGUAGE plpgsql;
  `);
  await run(`DROP TRIGGER IF EXISTS trg_notify_post_like ON post_likes`);
  await run(`DROP FUNCTION IF EXISTS notify_post_like()`);
  await run(`
    CREATE OR REPLACE FUNCTION notify_post_comment()
    RETURNS TRIGGER AS $$
    DECLARE
      post_owner_id UUID;
      post_title TEXT;
      sender_name TEXT;
      normalized_comment TEXT;
      comment_preview TEXT;
      post_type TEXT;
    BEGIN
      IF NEW.parent_comment_id IS NOT NULL THEN
        RETURN NEW;
      END IF;

      SELECT p.user_id, p.title, p.post_type INTO post_owner_id, post_title, post_type
      FROM posts p
      WHERE p.id = NEW.post_id;

      IF post_owner_id IS NULL OR post_owner_id = NEW.user_id THEN
        RETURN NEW;
      END IF;

      SELECT COALESCE(NULLIF(u.display_name, ''), NULLIF(CONCAT_WS(' ', u.first_name, u.last_name), ''), u.username, 'Someone')
      INTO sender_name
      FROM users u
      WHERE u.user_id = NEW.user_id;

      normalized_comment := REGEXP_REPLACE(TRIM(NEW.content), '\\s+', ' ', 'g');
      comment_preview := LEFT(normalized_comment, 120);
      IF LENGTH(normalized_comment) > 120 THEN
        comment_preview := comment_preview || '...';
      END IF;

      INSERT INTO notifications (user_id, type, category, title, message, sender_id, data)
      SELECT
        post_owner_id,
        'COMMENT_POST',
        'social',
        'New Comment',
        COALESCE(sender_name, 'Someone') || ' commented: "' || comment_preview || '"',
        NEW.user_id,
        jsonb_build_object(
          'post_id', NEW.post_id,
          'post_type', COALESCE(post_type, 'standard'),
          'comment_id', NEW.id,
          'sender_id', NEW.user_id,
          'sender_name', COALESCE(sender_name, 'Someone'),
          'comment_preview', comment_preview
        )
      WHERE NOT EXISTS (
        SELECT 1 FROM notifications n
        WHERE n.user_id = post_owner_id
          AND n.type = 'COMMENT_POST'
          AND n.data->>'comment_id' = NEW.id::text
      );

      RETURN NEW;
    END;
    $$ LANGUAGE plpgsql;
  `);
  await run(`DROP TRIGGER IF EXISTS trg_notify_post_comment ON post_comments`);
  await run(`DROP FUNCTION IF EXISTS notify_post_comment()`);
  await run(`
    INSERT INTO notifications (user_id, type, category, title, message, sender_id, data, created_at)
    SELECT
      p.user_id,
      'LIKE_POST',
      'social',
      'New Like',
      COALESCE(NULLIF(u.display_name, ''), NULLIF(CONCAT_WS(' ', u.first_name, u.last_name), ''), u.username, 'Someone')
        || ' liked ' || COALESCE('"' || NULLIF(p.title, '') || '"', 'your post') || '.',
      pl.user_id,
      jsonb_build_object(
        'post_id', pl.post_id,
        'post_type', COALESCE(p.post_type, 'standard'),
        'sender_id', pl.user_id,
        'sender_name', COALESCE(NULLIF(u.display_name, ''), NULLIF(CONCAT_WS(' ', u.first_name, u.last_name), ''), u.username, 'Someone')
      ),
      pl.created_at
    FROM post_likes pl
    JOIN posts p ON p.id = pl.post_id
    LEFT JOIN users u ON u.user_id = pl.user_id
    WHERE p.user_id <> pl.user_id
      AND NOT EXISTS (
        SELECT 1 FROM notifications n
        WHERE n.user_id = p.user_id
          AND n.type = 'LIKE_POST'
          AND n.sender_id = pl.user_id
          AND n.data->>'post_id' = pl.post_id::text
      )
  `);
  await run(`
    INSERT INTO notifications (user_id, type, category, title, message, sender_id, data, created_at)
    SELECT
      p.user_id,
      'COMMENT_POST',
      'social',
      'New Comment',
      COALESCE(NULLIF(u.display_name, ''), NULLIF(CONCAT_WS(' ', u.first_name, u.last_name), ''), u.username, 'Someone')
        || ' commented: "'
        || CASE
          WHEN LENGTH(REGEXP_REPLACE(TRIM(pc.content), '\\s+', ' ', 'g')) > 120
            THEN LEFT(REGEXP_REPLACE(TRIM(pc.content), '\\s+', ' ', 'g'), 120) || '...'
          ELSE REGEXP_REPLACE(TRIM(pc.content), '\\s+', ' ', 'g')
        END
        || '"',
      pc.user_id,
      jsonb_build_object(
        'post_id', pc.post_id,
        'post_type', COALESCE(p.post_type, 'standard'),
        'comment_id', pc.id,
        'sender_id', pc.user_id,
        'sender_name', COALESCE(NULLIF(u.display_name, ''), NULLIF(CONCAT_WS(' ', u.first_name, u.last_name), ''), u.username, 'Someone'),
        'comment_preview', CASE
          WHEN LENGTH(REGEXP_REPLACE(TRIM(pc.content), '\\s+', ' ', 'g')) > 120
            THEN LEFT(REGEXP_REPLACE(TRIM(pc.content), '\\s+', ' ', 'g'), 120) || '...'
          ELSE REGEXP_REPLACE(TRIM(pc.content), '\\s+', ' ', 'g')
        END
      ),
      pc.created_at
    FROM post_comments pc
    JOIN posts p ON p.id = pc.post_id
    LEFT JOIN users u ON u.user_id = pc.user_id
    WHERE p.user_id <> pc.user_id
      AND pc.parent_comment_id IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM notifications n
        WHERE n.user_id = p.user_id
          AND n.type = 'COMMENT_POST'
          AND n.data->>'comment_id' = pc.id::text
      )
  `);
  await run(`
    INSERT INTO notifications (user_id, type, category, title, message, sender_id, data, created_at)
    SELECT
      parent.user_id,
      'COMMENT_POST',
      'social',
      'New Reply',
      COALESCE(NULLIF(u.display_name, ''), NULLIF(CONCAT_WS(' ', u.first_name, u.last_name), ''), u.username, 'Someone')
        || ' replied: "'
        || CASE
          WHEN LENGTH(REGEXP_REPLACE(TRIM(pc.content), '\\s+', ' ', 'g')) > 120
            THEN LEFT(REGEXP_REPLACE(TRIM(pc.content), '\\s+', ' ', 'g'), 120) || '...'
          ELSE REGEXP_REPLACE(TRIM(pc.content), '\\s+', ' ', 'g')
        END
        || '"',
      pc.user_id,
      jsonb_build_object(
        'post_id', pc.post_id,
        'post_type', COALESCE(p.post_type, 'standard'),
        'comment_id', pc.id,
        'parent_comment_id', pc.parent_comment_id,
        'sender_id', pc.user_id,
        'sender_name', COALESCE(NULLIF(u.display_name, ''), NULLIF(CONCAT_WS(' ', u.first_name, u.last_name), ''), u.username, 'Someone'),
        'comment_preview', CASE
          WHEN LENGTH(REGEXP_REPLACE(TRIM(pc.content), '\\s+', ' ', 'g')) > 120
            THEN LEFT(REGEXP_REPLACE(TRIM(pc.content), '\\s+', ' ', 'g'), 120) || '...'
          ELSE REGEXP_REPLACE(TRIM(pc.content), '\\s+', ' ', 'g')
        END,
        'comment_kind', 'reply'
      ),
      pc.created_at
    FROM post_comments pc
    JOIN post_comments parent ON parent.id = pc.parent_comment_id
    JOIN posts p ON p.id = pc.post_id
    LEFT JOIN users u ON u.user_id = pc.user_id
    WHERE pc.parent_comment_id IS NOT NULL
      AND parent.user_id <> pc.user_id
      AND NOT EXISTS (
        SELECT 1 FROM notifications n
        WHERE n.user_id = parent.user_id
          AND n.type = 'COMMENT_POST'
          AND n.data->>'comment_id' = pc.id::text
      )
  `);
  await run(`
    UPDATE notifications n
    SET
      message = COALESCE(NULLIF(u.display_name, ''), NULLIF(CONCAT_WS(' ', u.first_name, u.last_name), ''), u.username, 'Someone')
        || CASE
          WHEN pc.parent_comment_id IS NULL THEN ' commented: "'
          ELSE ' replied: "'
        END
        || CASE
          WHEN LENGTH(REGEXP_REPLACE(TRIM(pc.content), '\\s+', ' ', 'g')) > 120
            THEN LEFT(REGEXP_REPLACE(TRIM(pc.content), '\\s+', ' ', 'g'), 120) || '...'
          ELSE REGEXP_REPLACE(TRIM(pc.content), '\\s+', ' ', 'g')
        END
        || '"',
      data = n.data || jsonb_build_object(
        'comment_preview', CASE
          WHEN LENGTH(REGEXP_REPLACE(TRIM(pc.content), '\\s+', ' ', 'g')) > 120
            THEN LEFT(REGEXP_REPLACE(TRIM(pc.content), '\\s+', ' ', 'g'), 120) || '...'
          ELSE REGEXP_REPLACE(TRIM(pc.content), '\\s+', ' ', 'g')
        END
      )
    FROM post_comments pc
    LEFT JOIN users u ON u.user_id = pc.user_id
    WHERE n.type = 'COMMENT_POST'
      AND n.data->>'comment_id' = pc.id::text
      AND COALESCE(pc.is_active, TRUE) = TRUE
  `);
  await run(`
    UPDATE notifications n
    SET data = n.data || jsonb_build_object('post_type', COALESCE(p.post_type, 'standard'))
    FROM posts p
    WHERE n.data->>'post_id' = p.id::text
      AND n.type IN ('LIKE_POST', 'COMMENT_POST')
  `);

  // --- recipes: mark source (official vs user-generated) ---
  await run(
    `ALTER TABLE recipes ADD COLUMN IF NOT EXISTS source VARCHAR(20) DEFAULT 'official'`,
  );
  await run(`ALTER TABLE recipes ADD COLUMN IF NOT EXISTS user_post_id UUID`);
  await run(
    `CREATE UNIQUE INDEX IF NOT EXISTS recipes_user_post_id_unique ON recipes (user_post_id) WHERE user_post_id IS NOT NULL`,
  );

  // --- posts: updated_at for edit tracking ---
  await run(
    `ALTER TABLE posts ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ`,
  );

  // --- approval workflow columns ---
  // Default 'approved' so existing posts remain visible in the feed
  await run(
    `ALTER TABLE posts ADD COLUMN IF NOT EXISTS status VARCHAR(30) DEFAULT 'approved'`,
  );
  await run(`ALTER TABLE posts ADD COLUMN IF NOT EXISTS rejection_reason TEXT`);
  await run(
    `ALTER TABLE posts ADD COLUMN IF NOT EXISTS edit_attempts INTEGER DEFAULT 0`,
  );
  await run(
    `ALTER TABLE posts ADD COLUMN IF NOT EXISTS post_type VARCHAR(20) DEFAULT 'standard'`,
  );
  // Extended recipe metadata on posts
  await run(`ALTER TABLE posts ADD COLUMN IF NOT EXISTS cuisine TEXT`);
  await run(`ALTER TABLE posts ADD COLUMN IF NOT EXISTS cooking_time INTEGER`);
  await run(`ALTER TABLE posts ADD COLUMN IF NOT EXISTS servings INTEGER`);
  await run(
    `ALTER TABLE posts ADD COLUMN IF NOT EXISTS meal_type JSONB DEFAULT '[]'::jsonb`,
  );
  await run(
    `ALTER TABLE posts ADD COLUMN IF NOT EXISTS course_type JSONB DEFAULT '[]'::jsonb`,
  );
  await run(
    `ALTER TABLE posts ADD COLUMN IF NOT EXISTS food_category JSONB DEFAULT '[]'::jsonb`,
  );
  await run(
    `ALTER TABLE posts ADD COLUMN IF NOT EXISTS allergens JSONB DEFAULT '[]'::jsonb`,
  );
  await run(
    `ALTER TABLE posts ADD COLUMN IF NOT EXISTS dietary_tags JSONB DEFAULT '[]'::jsonb`,
  );
  await run(
    `ALTER TABLE posts ADD COLUMN IF NOT EXISTS substitutions JSONB DEFAULT '[]'::jsonb`,
  );
  await run(`
    DO $$
    DECLARE
      rec record;
    BEGIN
      FOR rec IN
        SELECT table_name, column_name, data_type
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name IN ('posts', 'recipes')
          AND column_name IN ('meal_type', 'course_type', 'food_category', 'allergens', 'dietary_tags', 'substitutions')
          AND data_type <> 'jsonb'
      LOOP
        IF rec.data_type = 'ARRAY' THEN
          EXECUTE format(
            'ALTER TABLE %I ALTER COLUMN %I DROP DEFAULT',
            rec.table_name,
            rec.column_name
          );
          EXECUTE format(
            'ALTER TABLE %I ALTER COLUMN %I TYPE JSONB USING COALESCE(to_jsonb(%I), ''[]''::jsonb)',
            rec.table_name,
            rec.column_name,
            rec.column_name
          );
          EXECUTE format(
            'ALTER TABLE %I ALTER COLUMN %I SET DEFAULT ''[]''::jsonb',
            rec.table_name,
            rec.column_name
          );
        ELSIF rec.data_type IN ('text', 'character varying') THEN
          EXECUTE format(
            'ALTER TABLE %I ALTER COLUMN %I DROP DEFAULT',
            rec.table_name,
            rec.column_name
          );
          EXECUTE format(
            'ALTER TABLE %I ALTER COLUMN %I TYPE JSONB USING CASE WHEN %I IS NULL OR %I = '''' THEN ''[]''::jsonb ELSE to_jsonb(ARRAY[%I]) END',
            rec.table_name,
            rec.column_name,
            rec.column_name,
            rec.column_name,
            rec.column_name
          );
          EXECUTE format(
            'ALTER TABLE %I ALTER COLUMN %I SET DEFAULT ''[]''::jsonb',
            rec.table_name,
            rec.column_name
          );
        END IF;
      END LOOP;
    END $$
  `);
  // Backfill posts.substitutions from per-ingredient substitution field in posts.ingredients
  // Produces [{ name, substitutions: [string] }] format and strips key from ingredients JSONB
  await run(`
    UPDATE posts
    SET
      substitutions = (
        SELECT COALESCE(
          jsonb_agg(
            jsonb_build_object(
              'name', elem->>'name',
              'substitutions', jsonb_build_array(elem->>'substitution')
            )
          ) FILTER (
            WHERE elem->>'substitution' IS NOT NULL AND elem->>'substitution' != ''
          ),
          '[]'::jsonb
        )
        FROM jsonb_array_elements(COALESCE(ingredients, '[]'::jsonb)) AS elem
      ),
      ingredients = (
        SELECT COALESCE(
          jsonb_agg(elem - 'substitution'),
          '[]'::jsonb
        )
        FROM jsonb_array_elements(COALESCE(ingredients, '[]'::jsonb)) AS elem
      )
    WHERE post_type = 'recipe'
      AND (substitutions IS NULL OR substitutions = '[]'::jsonb)
  `);
  // Sync status column to recipes table
  await run(
    `ALTER TABLE recipes ADD COLUMN IF NOT EXISTS status VARCHAR(30) DEFAULT 'approved'`,
  );
  await run(`ALTER TABLE recipes ADD COLUMN IF NOT EXISTS cuisine TEXT`);
  await run(
    `ALTER TABLE recipes ADD COLUMN IF NOT EXISTS cooking_time INTEGER`,
  );
  await run(`ALTER TABLE recipes ADD COLUMN IF NOT EXISTS servings INTEGER`);
  await run(
    `ALTER TABLE recipes ADD COLUMN IF NOT EXISTS meal_type JSONB DEFAULT '[]'::jsonb`,
  );
  await run(
    `ALTER TABLE recipes ADD COLUMN IF NOT EXISTS course_type JSONB DEFAULT '[]'::jsonb`,
  );
  await run(
    `ALTER TABLE recipes ADD COLUMN IF NOT EXISTS food_category JSONB DEFAULT '[]'::jsonb`,
  );
  await run(
    `ALTER TABLE recipes ADD COLUMN IF NOT EXISTS allergens JSONB DEFAULT '[]'::jsonb`,
  );
  await run(
    `ALTER TABLE recipes ADD COLUMN IF NOT EXISTS dietary_tags JSONB DEFAULT '[]'::jsonb`,
  );
  await run(
    `ALTER TABLE recipes ADD COLUMN IF NOT EXISTS substitutions JSONB DEFAULT '[]'::jsonb`,
  );
  await run(`
    DO $$
    DECLARE
      rec record;
    BEGIN
      FOR rec IN
        SELECT table_name, column_name, data_type
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'recipes'
          AND column_name IN ('meal_type', 'course_type', 'food_category', 'allergens', 'dietary_tags', 'substitutions')
          AND data_type <> 'jsonb'
      LOOP
        IF rec.data_type = 'ARRAY' THEN
          EXECUTE format(
            'ALTER TABLE %I ALTER COLUMN %I DROP DEFAULT',
            rec.table_name,
            rec.column_name
          );
          EXECUTE format(
            'ALTER TABLE %I ALTER COLUMN %I TYPE JSONB USING COALESCE(to_jsonb(%I), ''[]''::jsonb)',
            rec.table_name,
            rec.column_name,
            rec.column_name
          );
          EXECUTE format(
            'ALTER TABLE %I ALTER COLUMN %I SET DEFAULT ''[]''::jsonb',
            rec.table_name,
            rec.column_name
          );
        ELSIF rec.data_type IN ('text', 'character varying') THEN
          EXECUTE format(
            'ALTER TABLE %I ALTER COLUMN %I DROP DEFAULT',
            rec.table_name,
            rec.column_name
          );
          EXECUTE format(
            'ALTER TABLE %I ALTER COLUMN %I TYPE JSONB USING CASE WHEN %I IS NULL OR %I = '''' THEN ''[]''::jsonb ELSE to_jsonb(ARRAY[%I]) END',
            rec.table_name,
            rec.column_name,
            rec.column_name,
            rec.column_name,
            rec.column_name
          );
          EXECUTE format(
            'ALTER TABLE %I ALTER COLUMN %I SET DEFAULT ''[]''::jsonb',
            rec.table_name,
            rec.column_name
          );
        END IF;
      END LOOP;
    END $$
  `);
  // Backfill substitutions for existing recipe records from posts.substitutions
  await run(`
    UPDATE recipes r
    SET substitutions = COALESCE(p.substitutions, '[]'::jsonb)
    FROM posts p
    WHERE p.id = r.user_post_id
      AND (r.substitutions IS NULL OR r.substitutions = '[]'::jsonb)
      AND (p.substitutions IS NOT NULL AND p.substitutions != '[]'::jsonb)
  `);

  // ── Backfill all existing approved posts ──────────────────────────────────

  // 1. Set reviewed_at = created_at for approved posts missing it
  //    (so feed priority via reviewed_at works for old posts)
  await run(`
    UPDATE posts
    SET reviewed_at = created_at
    WHERE LOWER(COALESCE(status, 'approved')) = 'approved'
      AND reviewed_at IS NULL
  `);

  // 2. Ensure every approved recipe post has a row in the recipes table
  //    (covers posts approved before the new approvePost logic was added)
  await run(`
    INSERT INTO recipes (
      recipe_id, user_post_id, title,
      food_image, cuisine, cooking_time, servings,
      ingredients, instructions,
      meal_type, course_type, food_category,
      allergens, dietary_tags, substitutions,
      source, status, reviewed_at, created_at
    )
    SELECT
      gen_random_uuid(),
      p.id,
      COALESCE(p.title, p.description, 'Untitled Recipe'),
      p.image_url,
      p.cuisine,
      p.cooking_time::TEXT,
      p.servings,
      COALESCE(p.ingredients, '[]'::jsonb),
      ${instructionsAsTextArraySql("p.instructions")},
      COALESCE(p.meal_type,     '[]'::jsonb),
      COALESCE(p.course_type,   '[]'::jsonb),
      COALESCE(p.food_category, '[]'::jsonb),
      COALESCE(p.allergens,     '[]'::jsonb),
      COALESCE(p.dietary_tags,  '[]'::jsonb),
      COALESCE(p.substitutions, '[]'::jsonb),
      'user',
      'approved',
      COALESCE(p.reviewed_at, p.created_at),
      p.created_at
    FROM posts p
    WHERE p.post_type = 'recipe'
      AND LOWER(COALESCE(p.status, 'approved')) = 'approved'
      AND p.is_active = TRUE
      AND NOT EXISTS (
        SELECT 1 FROM recipes r WHERE r.user_post_id = p.id
      )
  `);

  // 3. Sync all existing recipes rows with latest post data
  //    (updates title, images, metadata, and substitutions from the linked post)
  await run(`
    UPDATE recipes r
    SET
      title         = COALESCE(p.title, p.description, 'Untitled Recipe'),
      food_image    = p.image_url,
      cuisine       = p.cuisine,
      cooking_time  = p.cooking_time::TEXT,
      servings      = p.servings,
      ingredients   = COALESCE(p.ingredients,   '[]'::jsonb),
      instructions  = ${instructionsAsTextArraySql("p.instructions")},
      meal_type     = COALESCE(p.meal_type,     '[]'::jsonb),
      course_type   = COALESCE(p.course_type,   '[]'::jsonb),
      food_category = COALESCE(p.food_category, '[]'::jsonb),
      allergens     = COALESCE(p.allergens,     '[]'::jsonb),
      dietary_tags  = COALESCE(p.dietary_tags,  '[]'::jsonb),
      substitutions = COALESCE(p.substitutions, '[]'::jsonb),
      status        = 'approved',
      reviewed_at   = COALESCE(p.reviewed_at, p.created_at)
    FROM posts p
    WHERE p.id = r.user_post_id
      AND LOWER(COALESCE(p.status, 'approved')) = 'approved'
  `);

  // 4. Backfill posts from recipes when legacy recipe rows still carry the instruction/ingredient data.
  //    This keeps old recipe posts expandable in the RecipeDetail screen even if the original post row is sparse.
  await run(`
    UPDATE posts p
    SET
      ingredients = CASE
        WHEN COALESCE(jsonb_array_length(COALESCE(p.ingredients, '[]'::jsonb)), 0) = 0
          THEN COALESCE(r.ingredients, '[]'::jsonb)
        ELSE p.ingredients
      END,
      instructions = CASE
        WHEN ${instructionsCountSql("p.instructions")} = 0
          THEN COALESCE(r.instructions, ARRAY[]::TEXT[])
        ELSE ${instructionsAsTextArraySql("p.instructions")}
      END
    FROM recipes r
    WHERE r.user_post_id = p.id
      AND LOWER(COALESCE(p.status, 'approved')) = 'approved'
      AND p.is_active = TRUE
      AND (
        COALESCE(jsonb_array_length(COALESCE(p.ingredients, '[]'::jsonb)), 0) = 0
        OR ${instructionsCountSql("p.instructions")} = 0
      )
      AND (
        COALESCE(jsonb_array_length(COALESCE(r.ingredients, '[]'::jsonb)), 0) > 0
        OR ${instructionsCountSql("r.instructions")} > 0
      )
  `);

  // Backfill moderation notifications for recent posts that may have missed route-level inserts
  await run(`
    INSERT INTO notifications (user_id, type, category, title, message, data, created_at)
    SELECT
      p.user_id,
      CASE LOWER(COALESCE(p.status, 'pending'))
        WHEN 'pending' THEN 'POST_UNDER_REVIEW'
        WHEN 'approved' THEN 'POST_ACCEPTED'
        WHEN 'rejected' THEN 'POST_REJECTED'
        WHEN 'revision' THEN 'POST_NEEDS_REVISION'
      END AS type,
      'system',
      CASE LOWER(COALESCE(p.status, 'pending'))
        WHEN 'pending' THEN 'Post Under Review'
        WHEN 'approved' THEN 'Post Accepted'
        WHEN 'rejected' THEN 'Post Rejected'
        WHEN 'revision' THEN 'Post Needs Revision'
      END AS title,
      CASE LOWER(COALESCE(p.status, 'pending'))
        WHEN 'pending' THEN 'Under Review: Wait for the admin to review your post. ' || TO_CHAR(COALESCE(p.created_at, NOW()) AT TIME ZONE 'Asia/Manila', 'Mon DD, YYYY HH12:MI AM')
        WHEN 'approved' THEN 'Accepted: Your post was accepted! It is now visible to the community.'
        WHEN 'rejected' THEN 'Rejected: Your post was rejected due to community guidelines.'
        WHEN 'revision' THEN 'Needs Revision: Your post needs revision. Admin remarks: ' || COALESCE(NULLIF(TRIM(p.admin_remarks), ''), 'No remarks provided.')
      END AS message,
      jsonb_build_object(
        'post_id', p.id,
        'current_status', LOWER(COALESCE(p.status, 'pending')),
        'post_type', COALESCE(p.post_type, 'standard'),
        'admin_remarks', p.admin_remarks
      ),
      COALESCE(p.reviewed_at, p.created_at, NOW())
    FROM posts p
    WHERE p.user_id IS NOT NULL
      AND LOWER(COALESCE(p.status, 'pending')) IN ('pending', 'approved', 'rejected', 'revision')
      AND COALESCE(p.created_at, NOW()) >= NOW() - INTERVAL '30 days'
      AND NOT EXISTS (
        SELECT 1 FROM notifications n
        WHERE n.user_id = p.user_id
          AND n.type = CASE LOWER(COALESCE(p.status, 'pending'))
            WHEN 'pending' THEN 'POST_UNDER_REVIEW'
            WHEN 'approved' THEN 'POST_ACCEPTED'
            WHEN 'rejected' THEN 'POST_REJECTED'
            WHEN 'revision' THEN 'POST_NEEDS_REVISION'
          END
          AND n.data->>'post_id' = p.id::text
      )
  `);

  // --- blocked_users column on users table ---
  await run(
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS blocked_users UUID[] DEFAULT '{}'`,
  );

  // --- user_reports (table already exists, no-op) ---
  await run(`
    CREATE TABLE IF NOT EXISTS user_reports (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      reporter_id UUID NOT NULL,
      reported_user UUID NOT NULL,
      reason TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);

  // --- post_comments: reply support ---
  await run(
    `ALTER TABLE post_comments ADD COLUMN IF NOT EXISTS parent_comment_id UUID`,
  );
  await run(
    `ALTER TABLE post_comments ADD COLUMN IF NOT EXISTS replies_count INTEGER DEFAULT 0`,
  );
  await run(
    `ALTER TABLE post_comments ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ`,
  );
  await run(
    `CREATE INDEX IF NOT EXISTS idx_post_comments_parent_comment_id ON post_comments (parent_comment_id)`,
  );
  await run(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'post_comments_parent_comment_id_fkey'
      ) THEN
        ALTER TABLE post_comments
          ADD CONSTRAINT post_comments_parent_comment_id_fkey
          FOREIGN KEY (parent_comment_id)
          REFERENCES post_comments(id)
          ON DELETE CASCADE;
      END IF;
    EXCEPTION
      WHEN duplicate_object THEN
        NULL;
    END $$;
  `);
  await run(`
    UPDATE posts p
    SET comments_count = ${topLevelCommentsCountSql("p")}
  `);

  // --- comment_reports ---
  await run(`
    CREATE TABLE IF NOT EXISTS comment_reports (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      comment_id UUID NOT NULL,
      reporter_id UUID NOT NULL,
      reason TEXT NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(comment_id, reporter_id)
    )
  `);

  // --- comment_likes (ensure with unique constraint) ---
  await run(`
    CREATE TABLE IF NOT EXISTS comment_likes (
      comment_id UUID NOT NULL,
      user_id UUID NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      PRIMARY KEY (comment_id, user_id)
    )
  `);
  await run(
    `CREATE UNIQUE INDEX IF NOT EXISTS comment_likes_unique ON comment_likes (comment_id, user_id)`,
  );

  // --- muted_users column on users table ---
  await run(
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS muted_users UUID[] DEFAULT '{}'`,
  );

  // --- followers_count / following_count: trigger to keep cached columns in sync ---
  await run(`
    CREATE OR REPLACE FUNCTION sync_follower_counts()
    RETURNS TRIGGER AS $$
    BEGIN
      IF TG_OP = 'INSERT' THEN
        IF NEW.status = 'accepted' THEN
          UPDATE users SET followers_count = followers_count + 1 WHERE user_id = NEW.following_id;
          UPDATE users SET following_count = following_count + 1 WHERE user_id = NEW.follower_id;
        END IF;
      ELSIF TG_OP = 'UPDATE' THEN
        IF OLD.status != 'accepted' AND NEW.status = 'accepted' THEN
          UPDATE users SET followers_count = followers_count + 1 WHERE user_id = NEW.following_id;
          UPDATE users SET following_count = following_count + 1 WHERE user_id = NEW.follower_id;
        ELSIF OLD.status = 'accepted' AND NEW.status != 'accepted' THEN
          UPDATE users SET followers_count = GREATEST(0, followers_count - 1) WHERE user_id = OLD.following_id;
          UPDATE users SET following_count = GREATEST(0, following_count - 1) WHERE user_id = OLD.follower_id;
        END IF;
      ELSIF TG_OP = 'DELETE' THEN
        IF OLD.status = 'accepted' THEN
          UPDATE users SET followers_count = GREATEST(0, followers_count - 1) WHERE user_id = OLD.following_id;
          UPDATE users SET following_count = GREATEST(0, following_count - 1) WHERE user_id = OLD.follower_id;
        END IF;
      END IF;
      RETURN COALESCE(NEW, OLD);
    END;
    $$ LANGUAGE plpgsql;
  `);
  await run(`
    CREATE OR REPLACE TRIGGER trg_sync_follower_counts
    AFTER INSERT OR UPDATE OR DELETE ON user_followers
    FOR EACH ROW EXECUTE FUNCTION sync_follower_counts()
  `);

  // --- backfill: sync only rows where cached counts don't match live counts ---
  await run(`
    UPDATE users u SET
      followers_count = (SELECT COUNT(*) FROM user_followers WHERE following_id = u.user_id AND status = 'accepted'),
      following_count = (SELECT COUNT(*) FROM user_followers WHERE follower_id  = u.user_id AND status = 'accepted')
    WHERE u.followers_count IS DISTINCT FROM (SELECT COUNT(*) FROM user_followers WHERE following_id = u.user_id AND status = 'accepted')
       OR u.following_count IS DISTINCT FROM (SELECT COUNT(*) FROM user_followers WHERE follower_id  = u.user_id AND status = 'accepted')
  `);
}

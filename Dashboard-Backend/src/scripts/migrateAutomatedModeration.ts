import dotenv from "dotenv";
import pool from "../db/neon";

dotenv.config();

const run = async () => {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    await client.query("ALTER TABLE posts ADD COLUMN IF NOT EXISTS auto_classified_at TIMESTAMPTZ");
    await client.query("ALTER TABLE posts ADD COLUMN IF NOT EXISTS auto_classification_decision VARCHAR(20)");
    await client.query("ALTER TABLE posts ADD COLUMN IF NOT EXISTS auto_classification_layer VARCHAR(40)");
    await client.query("ALTER TABLE posts ADD COLUMN IF NOT EXISTS auto_classification_error TEXT");
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_posts_auto_classification_queue
        ON posts(status, auto_classified_at, created_at)
        WHERE auto_classified_at IS NULL
    `);
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_flagged_content_status_created
        ON flagged_content(status, created_at DESC)
    `);

    await client.query("COMMIT");
    console.log("Automated moderation migration complete.");
  } catch (error) {
    await client.query("ROLLBACK");
    console.error("Automated moderation migration failed:", error);
    process.exitCode = 1;
  } finally {
    client.release();
    await pool.end();
  }
};

run();

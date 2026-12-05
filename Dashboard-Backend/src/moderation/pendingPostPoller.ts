import type { PoolClient } from "pg";
import pool from "../db/neon";
import { logAdminAction } from "../audit/logAdminAction";
import {
  MODERATION_SAFE_THRESHOLD,
  MODERATION_UNSAFE_THRESHOLD,
  classifyContent,
  type ContentClassification,
} from "./classifyContent";
import { approvePendingPost, getPostReviewText } from "../routes/posts";

const POLL_INTERVAL_MS = 15_000;
const BATCH_LIMIT = 10;
const TOGGLE_KEY = "auto_approve_recipe_submissions";

let running = false;
let interval: NodeJS.Timeout | null = null;

const isToggleEnabled = async (client: PoolClient) => {
  const result = await client.query(
    "SELECT value FROM system_settings WHERE key = $1",
    [TOGGLE_KEY],
  );
  return Boolean(result.rows[0]?.value);
};

const classificationMetadata = (
  classification: ContentClassification,
  post: Record<string, any>,
  nextStatus: string,
) => ({
  actor: "system",
  postId: String(post.id),
  postType: post.post_type,
  previousStatus: post.status,
  nextStatus,
  decision: classification.decision,
  layer: classification.layer,
  matchedWords: classification.matchedWords,
  maxScore: classification.maxScore ?? null,
  maxCategory: classification.maxCategory ?? null,
  thresholds: {
    safe: MODERATION_SAFE_THRESHOLD,
    unsafe: MODERATION_UNSAFE_THRESHOLD,
  },
  toggleKey: TOGGLE_KEY,
  error: classification.error ?? null,
});

const markPostClassification = async (
  client: PoolClient,
  postId: string | number,
  classification: ContentClassification,
) => {
  await client.query(
    `UPDATE posts
     SET auto_classified_at = NOW(),
         auto_classification_decision = $2,
         auto_classification_layer = $3,
         auto_classification_error = $4
     WHERE id = $1`,
    [
      postId,
      classification.decision,
      classification.layer,
      classification.error ?? null,
    ],
  );
};

const processPost = async (
  client: PoolClient,
  post: Record<string, any>,
) => {
  const classification = await classifyContent(getPostReviewText(post), client);
  const isRecipe = post.post_type === "recipe";
  const module = isRecipe ? "recipes" : "moderation";
  const entityType = isRecipe ? "recipe_submission" : "post";

  if (classification.decision === "SAFE") {
    await approvePendingPost(client, post);
    await markPostClassification(client, post.id, classification);
    await logAdminAction(
      {
        adminId: null,
        module,
        action: "automated_moderation_decision",
        entityType,
        entityId: post.id,
        description: `${isRecipe ? "Recipe" : "Standard post"} auto-classified as SAFE and approved.`,
        metadata: classificationMetadata(classification, post, "APPROVED"),
      },
      client,
    );
    return;
  }

  if (classification.decision === "UNSAFE") {
    const rejectionReason =
      classification.layer === "banned_words"
        ? `Auto-rejected because content matched configured banned words: ${classification.matchedWords.join(", ")}`
        : `Auto-rejected because moderation score ${classification.maxScore ?? 0} exceeded ${MODERATION_UNSAFE_THRESHOLD}.`;

    await client.query(
      `UPDATE posts
       SET status = 'REJECTED',
           rejection_reason = $2,
           reviewed_at = NOW(),
           auto_classified_at = NOW(),
           auto_classification_decision = $3,
           auto_classification_layer = $4,
           auto_classification_error = NULL
       WHERE id = $1`,
      [post.id, rejectionReason, classification.decision, classification.layer],
    );

    await logAdminAction(
      {
        adminId: null,
        module,
        action: "automated_moderation_decision",
        entityType,
        entityId: post.id,
        description: `${isRecipe ? "Recipe" : "Standard post"} auto-classified as UNSAFE and rejected.`,
        metadata: {
          ...classificationMetadata(classification, post, "REJECTED"),
          rejectionReason,
        },
      },
      client,
    );
    return;
  }

  await client.query(
    `UPDATE posts
     SET status = 'UNDER_REVIEW',
         auto_classified_at = NOW(),
         auto_classification_decision = $2,
         auto_classification_layer = $3,
         auto_classification_error = $4
     WHERE id = $1`,
    [
      post.id,
      classification.decision,
      classification.layer,
      classification.error ?? null,
    ],
  );

  await logAdminAction(
    {
      adminId: null,
      module,
      action: "automated_moderation_decision",
      entityType,
      entityId: post.id,
      description: `${isRecipe ? "Recipe" : "Standard post"} auto-classified as UNCERTAIN and left for review.`,
      metadata: classificationMetadata(classification, post, "UNDER_REVIEW"),
    },
    client,
  );
};

const processPendingPosts = async () => {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    if (!(await isToggleEnabled(client))) {
      await client.query("COMMIT");
      return;
    }

    const result = await client.query(
      `SELECT *
       FROM posts
       WHERE UPPER(status::text) = 'PENDING'
         AND auto_classified_at IS NULL
         AND post_type IN ('recipe', 'standard')
       ORDER BY created_at ASC
       LIMIT $1
       FOR UPDATE SKIP LOCKED`,
      [BATCH_LIMIT],
    );

    for (const post of result.rows) {
      await processPost(client, post);
    }

    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
};

const tick = async () => {
  if (running) return;
  running = true;

  try {
    await processPendingPosts();
  } catch (error) {
    console.error("[moderation-poller] Pending post poll failed:", error);
  } finally {
    running = false;
  }
};

export const startPendingPostPoller = () => {
  if (interval) return;
  void tick();
  interval = setInterval(tick, POLL_INTERVAL_MS);
  console.log(`Pending post moderation poller started (${POLL_INTERVAL_MS}ms).`);
};

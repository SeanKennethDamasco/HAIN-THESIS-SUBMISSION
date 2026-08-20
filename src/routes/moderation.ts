import { Router, Request, Response } from "express";
import pool from "../db/neon";
import { verifyToken } from "../middleware/verifyToken";
import { requireRole } from "../middleware/requireRole";
import { getAuditRequestDetails, logAdminAction } from "../audit/logAdminAction";
import {
  MODERATION_SAFE_THRESHOLD,
  MODERATION_UNSAFE_THRESHOLD,
  classifyContent,
  type ContentClassification,
} from "../moderation/classifyContent";

const router = Router();
const moderationAccess = requireRole(["super_admin", "admin", "moderator"]);
const FLAGGED_CONTENT_TOGGLE_KEY = "auto_approve_reject_flagged_content";

// ── Helpers ───────────────────────────────────────────────────────────────────

const STOP_WORDS = new Set([
  // English
  "the","a","an","and","or","but","in","on","at","to","for","of","with","by",
  "from","is","are","was","were","be","been","being","have","has","had","do",
  "does","did","will","would","could","should","may","might","this","that",
  "these","those","i","you","he","she","it","we","they","my","your","his",
  "her","its","our","their","what","which","who","when","where","how","all",
  "not","no","only","so","than","too","very","just","also","like","can","get",
  // Filipino
  "ang","ng","mga","sa","na","at","ay","si","ni","para","din","rin","ko","mo",
  "niya","namin","natin","nila","ito","iyan","iyon","dito","diyan","doon",
  "wala","walang","may","mayroon","kung","pero","kaya","dahil","habang",
  "bago","upang","kapag","lang","po","yung","ung","ito","yan","yun",
]);

function extractCandidateWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !STOP_WORDS.has(w));
}

function getHighestSeverity(severities: string[]): string {
  if (severities.includes("severe"))   return "severe";
  if (severities.includes("moderate")) return "moderate";
  return "mild";
}

function matchBannedWords(
  text: string,
  bannedWords: { word: string; severity: string }[],
) {
  const lower = text.toLowerCase();
  return bannedWords.filter((bw) => lower.includes(bw.word.toLowerCase()));
}

const stripCommentTablePrefix = (contentId: string) =>
  contentId.replace(/^(post_comments|comments):/, "");

const getCommentTableHint = (contentId: string) => {
  if (contentId.startsWith("post_comments:")) return "post_comments";
  if (contentId.startsWith("comments:")) return "comments";
  return null;
};

const getTableColumns = async (tableName: string) => {
  const result = await pool.query(
    `SELECT column_name FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = $1`,
    [tableName],
  );
  return new Set(result.rows.map((row) => row.column_name as string));
};

const getActiveRowSql = (columns: Set<string>, alias?: string) => {
  const prefix = alias ? `${alias}.` : "";
  if (columns.has("deleted_at")) return `${prefix}deleted_at IS NULL`;
  if (columns.has("is_active")) return `${prefix}is_active IS DISTINCT FROM FALSE`;
  return "";
};

const isFlaggedContentAutomationEnabled = async () => {
  const result = await pool.query(
    "SELECT value FROM system_settings WHERE key = $1",
    [FLAGGED_CONTENT_TOGGLE_KEY],
  );
  return Boolean(result.rows[0]?.value);
};

const moderationAuditMetadata = (
  classification: ContentClassification,
  extra: Record<string, unknown>,
) => ({
  actor: "system",
  decision: classification.decision,
  layer: classification.layer,
  matchedWords: classification.matchedWords,
  maxScore: classification.maxScore ?? null,
  maxCategory: classification.maxCategory ?? null,
  thresholds: {
    safe: MODERATION_SAFE_THRESHOLD,
    unsafe: MODERATION_UNSAFE_THRESHOLD,
  },
  toggleKey: FLAGGED_CONTENT_TOGGLE_KEY,
  error: classification.error ?? null,
  ...extra,
});

const applyAutomatedFlagDecision = async (
  item: {
    content_type: string;
    content_id: string;
    content_text: string;
    matched_words: string[];
    severity: string;
  },
  classification: ContentClassification,
  req: Request,
) => {
  if (classification.decision === "SAFE") {
    await logAdminAction({
      adminId: null,
      module: "moderation",
      action: "automated_moderation_decision",
      entityType: "flagged_content",
      entityId: item.content_id,
      description: `${item.content_type} ${item.content_id} auto-classified as SAFE and not queued.`,
      metadata: moderationAuditMetadata(classification, {
        contentType: item.content_type,
        contentId: item.content_id,
        nextStatus: "not_queued",
      }),
      ...getAuditRequestDetails(req),
    });
    return false;
  }

  const status = classification.decision === "UNSAFE" ? "pending" : "under_review";
  const severity = classification.severity ?? item.severity;
  const matchedWords =
    classification.matchedWords.length > 0
      ? classification.matchedWords
      : item.matched_words;

  const result = await pool.query(
    `INSERT INTO flagged_content
       (content_type, content_id, content_text, matched_words, severity, status)
     VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (content_type, content_id)
     DO UPDATE
       SET matched_words = EXCLUDED.matched_words,
           severity      = EXCLUDED.severity,
           content_text  = EXCLUDED.content_text,
           status        = CASE
             WHEN flagged_content.status = 'resolved' THEN flagged_content.status
             ELSE flagged_content.status
           END
     WHERE flagged_content.status <> 'resolved'
     RETURNING id, status`,
    [
      item.content_type,
      item.content_id,
      item.content_text,
      matchedWords,
      severity,
      status,
    ],
  );

  if (result.rowCount === 0) {
    await logAdminAction({
      adminId: null,
      module: "moderation",
      action: "automated_moderation_decision",
      entityType: "flagged_content",
      entityId: item.content_id,
      description: `${item.content_type} ${item.content_id} remained resolved and was not re-queued.`,
      metadata: moderationAuditMetadata(classification, {
        contentType: item.content_type,
        contentId: item.content_id,
        nextStatus: "already_resolved",
      }),
      ...getAuditRequestDetails(req),
    });
    return false;
  }

  await logAdminAction({
    adminId: null,
    module: "moderation",
    action: "automated_moderation_decision",
    entityType: "flagged_content",
    entityId: result.rows[0]?.id ?? item.content_id,
    description: `${item.content_type} ${item.content_id} auto-classified as ${classification.decision}.`,
    metadata: moderationAuditMetadata(classification, {
      contentType: item.content_type,
      contentId: item.content_id,
      nextStatus: status,
      flagId: result.rows[0]?.id ?? null,
    }),
    ...getAuditRequestDetails(req),
  });

  if (classification.decision !== "UNSAFE") {
    return true;
  }

  if (item.content_type === "post") {
    await pool.query(
      `UPDATE posts
       SET status = 'REJECTED',
           rejection_reason = $2,
           reviewed_at = NOW()
       WHERE id::text = $1`,
      [
        item.content_id,
        `Auto-rejected after automated moderation classified content as unsafe.`,
      ],
    );
  }

  return true;
};

// ── Banned Words ──────────────────────────────────────────────────────────────

router.get("/banned-words", verifyToken, moderationAccess, async (_req: Request, res: Response) => {
  try {
    const result = await pool.query(
      `SELECT id, word, severity, source, created_at
       FROM banned_words ORDER BY severity DESC, word ASC`,
    );
    res.json({ words: result.rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
});

router.post("/banned-words", verifyToken, moderationAccess, async (req: Request, res: Response) => {
  const { word, severity = "moderate" } = req.body;
  const adminId = (req as any).user?.id ?? null;

  if (!word?.trim()) return res.status(400).json({ message: "Word is required" });

  const validSeverities = ["mild", "moderate", "severe"];
  if (!validSeverities.includes(severity))
    return res.status(400).json({ message: "Invalid severity" });

  try {
    const result = await pool.query(
      `INSERT INTO banned_words (word, severity, source, added_by)
       VALUES ($1, $2, 'manual', $3)
       ON CONFLICT (LOWER(word)) DO NOTHING
       RETURNING *`,
      [word.trim().toLowerCase(), severity, adminId],
    );

    if (result.rowCount === 0)
      return res.status(409).json({ message: "Word already exists" });

    await logAdminAction({
      adminId, module: "moderation", action: "add_banned_word",
      entityType: "banned_word", entityId: String(result.rows[0].id),
      description: `Added "${word.trim()}" to banned words list.`,
      metadata: { word, severity },
      ...getAuditRequestDetails(req),
    });

    res.json({ word: result.rows[0] });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
});

router.delete("/banned-words/:id", verifyToken, moderationAccess, async (req: Request, res: Response) => {
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const adminId = (req as any).user?.id ?? null;

  try {
    const result = await pool.query(
      `DELETE FROM banned_words WHERE id = $1 RETURNING word`,
      [id],
    );
    if (result.rowCount === 0)
      return res.status(404).json({ message: "Word not found" });

    await logAdminAction({
      adminId, module: "moderation", action: "remove_banned_word",
      entityType: "banned_word", entityId: id,
      description: `Removed "${result.rows[0].word}" from banned words list.`,
      metadata: { word: result.rows[0].word },
      ...getAuditRequestDetails(req),
    });

    res.json({ success: true });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
});

// ── Scanner ───────────────────────────────────────────────────────────────────

router.post("/scan/posts", verifyToken, moderationAccess, async (req: Request, res: Response) => {
  try {
    const wordsResult = await pool.query(
      `SELECT word, severity FROM banned_words ORDER BY LENGTH(word) DESC`,
    );
    const bannedWords: { word: string; severity: string }[] = wordsResult.rows;

    const automationEnabled = await isFlaggedContentAutomationEnabled();

    // Detect posts columns
    const postColsResult = await pool.query(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'posts'`,
    );
    const postCols = new Set(postColsResult.rows.map((r: any) => r.column_name as string));

    const descCol    = postCols.has("description") ? `COALESCE(description,'')` : `''`;
    const activePostFilter = getActiveRowSql(postCols);
    const activePostWhere = activePostFilter ? `WHERE ${activePostFilter}` : ``;

    const postsResult = await pool.query(
      `SELECT id::text AS id,
              COALESCE(title,'') || ' ' || ${descCol} AS text
       FROM posts ${activePostWhere}`,
    );

    // Detect comment table + columns
    const tableCheck = await pool.query(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public'
       AND table_name IN ('post_comments', 'comments')`,
    );

    let commentsRows: { id: string; text: string }[] = [];
    for (const tableRow of tableCheck.rows) {
      const commentTable = tableRow.table_name as "post_comments" | "comments";
      const commentCols = await getTableColumns(commentTable);

      const idCol   = ["comment_id", "id"].find((c) => commentCols.has(c)) ?? "id";
      const textCol = ["content", "body", "text", "comment"].find((c) => commentCols.has(c));
      const commentConditions: string[] = [];

      const activeCommentFilter = getActiveRowSql(commentCols);
      if (activeCommentFilter) commentConditions.push(activeCommentFilter);
      if (commentCols.has("is_hidden")) commentConditions.push("is_hidden IS DISTINCT FROM TRUE");

      if (textCol) {
        const cr = await pool.query(
          `SELECT ($1 || ':' || ${idCol}::text) AS id, COALESCE(${textCol}, '') AS text
           FROM ${commentTable}
           ${commentConditions.length ? `WHERE ${commentConditions.join(" AND ")}` : ""}`,
          [commentTable],
        );
        commentsRows = [...commentsRows, ...cr.rows];
      }
    }

    const toFlag: {
      content_type: string;
      content_id: string;
      content_text: string;
      matched_words: string[];
      severity: string;
    }[] = [];

    for (const post of postsResult.rows) {
      const matches = matchBannedWords(post.text, bannedWords);
      if (!automationEnabled && matches.length === 0) continue;
      toFlag.push({
        content_type: "post",
        content_id: post.id,
        content_text: post.text.slice(0, 500),
        matched_words: matches.map((m) => m.word),
        severity: getHighestSeverity(matches.map((m) => m.severity)),
      });
    }

    for (const comment of commentsRows) {
      const matches = matchBannedWords(comment.text, bannedWords);
      if (!automationEnabled && matches.length === 0) continue;
      toFlag.push({
        content_type: "comment",
        content_id: comment.id,
        content_text: comment.text.slice(0, 500),
        matched_words: matches.map((m) => m.word),
        severity: getHighestSeverity(matches.map((m) => m.severity)),
      });
    }

    if (toFlag.length === 0) return res.json({ flagged: 0 });

    // Upsert — skip already-resolved flags
    let inserted = 0;
    for (const item of toFlag) {
      if (automationEnabled) {
        const classification = await classifyContent(item.content_text, pool);
        const queued = await applyAutomatedFlagDecision(item, classification, req);
        if (queued) inserted++;
        continue;
      }

      const r = await pool.query(
        `INSERT INTO flagged_content
           (content_type, content_id, content_text, matched_words, severity)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (content_type, content_id) DO UPDATE
           SET matched_words = EXCLUDED.matched_words,
               severity      = EXCLUDED.severity,
               content_text  = EXCLUDED.content_text,
               status        = CASE
                 WHEN flagged_content.status = 'resolved' THEN flagged_content.status
                 ELSE flagged_content.status
               END
         WHERE flagged_content.status <> 'resolved'
         RETURNING id`,
        [item.content_type, item.content_id, item.content_text,
         item.matched_words, item.severity],
      );
      if (r.rowCount! > 0) inserted++;
    }

    res.json({ flagged: inserted });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
});

router.post("/scan/usernames", verifyToken, moderationAccess, async (req: Request, res: Response) => {
  try {
    const wordsResult = await pool.query(
      `SELECT word, severity FROM banned_words ORDER BY LENGTH(word) DESC`,
    );
    const bannedWords: { word: string; severity: string }[] = wordsResult.rows;

    const automationEnabled = await isFlaggedContentAutomationEnabled();

    const usersResult = await pool.query(
      `SELECT user_id::text AS id,
              COALESCE(display_name, username, '') AS display_name,
              COALESCE(username, '') AS username,
              email
       FROM users WHERE deleted_at IS NULL`,
    );

    let flagged = 0;
    for (const user of usersResult.rows) {
      const combined = `${user.display_name} ${user.username}`.trim();
      const matches  = matchBannedWords(combined, bannedWords);
      if (!automationEnabled && matches.length === 0) continue;

      if (automationEnabled) {
        const item = {
          content_type: "username",
          content_id: user.id,
          content_text: `${user.display_name} (${user.email})`,
          matched_words: matches.map((m) => m.word),
          severity: matches.length > 0
            ? getHighestSeverity(matches.map((m) => m.severity))
            : "moderate",
        };
        const classification = await classifyContent(combined, pool);
        const queued = await applyAutomatedFlagDecision(item, classification, req);
        if (queued) flagged++;
        continue;
      }

      const r = await pool.query(
        `INSERT INTO flagged_content
           (content_type, content_id, content_text, matched_words, severity)
         VALUES ('username', $1, $2, $3, $4)
         ON CONFLICT (content_type, content_id) DO UPDATE
           SET matched_words = EXCLUDED.matched_words,
               severity      = EXCLUDED.severity,
               content_text  = EXCLUDED.content_text,
               status        = CASE
                 WHEN flagged_content.status = 'resolved' THEN flagged_content.status
                 ELSE flagged_content.status
               END
         WHERE flagged_content.status <> 'resolved'
         RETURNING id`,
        [user.id, `${user.display_name} (${user.email})`,
         matches.map((m) => m.word),
         getHighestSeverity(matches.map((m) => m.severity))],
      );
      if (r.rowCount! > 0) flagged++;
    }

    res.json({ flagged });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
});

// ── Flagged Queue ─────────────────────────────────────────────────────────────

router.get("/queue", verifyToken, moderationAccess, async (req: Request, res: Response) => {
  try {
    const page  = Math.max(parseInt((req.query.page  as string) || "1",  10), 1);
    const limit = Math.min(parseInt((req.query.limit as string) || "20", 10), 100);
    const type  = (req.query.type as string) || "";
    const offset = (page - 1) * limit;

    const conditions = [
      "f.status IN ('pending', 'under_review')",
      "f.resolution IS NULL",
      "f.resolved_at IS NULL",
    ];
    const params: any[] = [];

    if (type && ["post", "comment", "username"].includes(type)) {
      params.push(type);
      conditions.push(`f.content_type = $${params.length}`);
    }

    const where    = conditions.join(" AND ");
    const countWhere = conditions.map((c) => c.replace(/^f\./, "")).join(" AND ");
    params.push(limit, offset);

    const [rows, count] = await Promise.all([
      pool.query(
        `SELECT
           f.id, f.content_type, f.content_id, f.content_text,
           f.matched_words, f.severity, f.created_at,
           CASE WHEN f.content_type = 'post' THEN p.image_url ELSE NULL END AS image_url,
           CASE
             WHEN f.content_type = 'post' THEN p.title
             WHEN pc.id IS NOT NULL THEN pc_post.title
             WHEN rc.comment_id IS NOT NULL THEN recipe.title
             ELSE NULL
           END AS post_title,
           CASE
             WHEN f.content_type = 'post' THEN p.post_type
             WHEN pc.id IS NOT NULL THEN 'comment'
             WHEN rc.comment_id IS NOT NULL THEN 'recipe_comment'
             ELSE NULL
           END AS post_type,
           CASE WHEN f.content_type IN ('post','comment','username') THEN
             json_build_object(
               'displayName',     COALESCE(author.display_name, author.username, author.email),
               'email',           author.email,
               'profileImageUrl', author.profile_image_url
             )
           ELSE NULL END AS author
         FROM flagged_content f
         LEFT JOIN posts p
           ON f.content_type = 'post' AND p.id::text = f.content_id
         LEFT JOIN post_comments pc
           ON f.content_type = 'comment'
          AND pc.id::text = regexp_replace(f.content_id, '^(post_comments|comments):', '')
         LEFT JOIN comments rc
           ON f.content_type = 'comment'
          AND rc.comment_id::text = regexp_replace(f.content_id, '^(post_comments|comments):', '')
         LEFT JOIN posts pc_post ON pc_post.id = pc.post_id
         LEFT JOIN recipes recipe ON recipe.recipe_id = rc.recipe_id
         LEFT JOIN users author
           ON author.user_id = COALESCE(p.user_id, pc.user_id, rc.user_id, CASE WHEN f.content_type = 'username' THEN f.content_id::uuid ELSE NULL END)
         WHERE ${where}
         ORDER BY
           CASE f.severity WHEN 'severe' THEN 1 WHEN 'moderate' THEN 2 ELSE 3 END,
           f.created_at DESC
         LIMIT $${params.length - 1} OFFSET $${params.length}`,
        params,
      ),
      pool.query(
        `SELECT COUNT(*)::int AS total FROM flagged_content WHERE ${countWhere}`,
        params.slice(0, -2),
      ),
    ]);

    res.json({ items: rows.rows, total: count.rows[0]?.total ?? 0, page, limit });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
});

router.post("/queue/:id/resolve", verifyToken, moderationAccess, async (req: Request, res: Response) => {
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const { resolution } = req.body; // "cleared" | "action_taken"
  const adminId = (req as any).user?.id ?? null;

  if (!["cleared", "action_taken"].includes(resolution))
    return res.status(400).json({ message: "Invalid resolution" });

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const flagResult = await client.query(
      `UPDATE flagged_content
       SET status = 'resolved', resolution = $1,
           resolved_by = $2, resolved_at = NOW()
       WHERE id = $3 AND status IN ('pending', 'under_review')
       RETURNING content_type, content_id, content_text, matched_words`,
      [resolution, adminId, id],
    );

    if (flagResult.rowCount === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ message: "Flag not found or already resolved" });
    }

    const flag = flagResult.rows[0];
    let enforcementAction: string | null = null;

    if (resolution === "action_taken" && flag.content_type === "post") {
      enforcementAction = "reject_post";
    }

    if (resolution === "action_taken" && flag.content_type === "comment") {
      const commentId = stripCommentTablePrefix(String(flag.content_id));
      const tableHint = getCommentTableHint(String(flag.content_id));
      let affectedRows = 0;

      if (!tableHint || tableHint === "post_comments") {
        const postCommentCols = await getTableColumns("post_comments");
        const setClauses: string[] = [];
        if (postCommentCols.has("is_active")) setClauses.push("is_active = FALSE");
        if (postCommentCols.has("is_hidden")) setClauses.push("is_hidden = TRUE");
        if (postCommentCols.has("is_flagged")) setClauses.push("is_flagged = TRUE");
        if (postCommentCols.has("deleted_at")) setClauses.push("deleted_at = COALESCE(deleted_at, NOW())");
        if (postCommentCols.has("updated_at")) setClauses.push("updated_at = NOW()");

        const idColumns = ["comment_id", "id"].filter((column) => postCommentCols.has(column));
        for (const idColumn of idColumns) {
          if (affectedRows > 0 || setClauses.length === 0) break;
          const postCommentUpdate = await client.query(
            `UPDATE post_comments
             SET ${setClauses.join(", ")}
             WHERE ${idColumn}::text = $1`,
            [commentId],
          );
          affectedRows += postCommentUpdate.rowCount ?? 0;
        }
      }

      if ((!tableHint || tableHint === "comments") && affectedRows === 0) {
        const recipeCommentCols = await getTableColumns("comments");
        const setClauses: string[] = [];
        if (recipeCommentCols.has("is_active")) setClauses.push("is_active = FALSE");
        if (recipeCommentCols.has("is_hidden")) setClauses.push("is_hidden = TRUE");
        if (recipeCommentCols.has("is_flagged")) setClauses.push("is_flagged = TRUE");
        if (recipeCommentCols.has("deleted_at")) setClauses.push("deleted_at = COALESCE(deleted_at, NOW())");
        if (recipeCommentCols.has("updated_at")) setClauses.push("updated_at = NOW()");

        const idColumns = ["comment_id", "id"].filter((column) => recipeCommentCols.has(column));
        for (const idColumn of idColumns) {
          if (affectedRows > 0 || setClauses.length === 0) break;
          const recipeCommentUpdate = await client.query(
            `UPDATE comments
             SET ${setClauses.join(", ")}
             WHERE ${idColumn}::text = $1`,
            [commentId],
          );
          affectedRows += recipeCommentUpdate.rowCount ?? 0;
        }
      }

      if (affectedRows === 0) {
        await client.query("ROLLBACK");
        return res.status(404).json({ message: "Flagged comment target not found" });
      }

      enforcementAction = "remove_comment";
    }

    if (resolution === "action_taken" && flag.content_type === "username") {
      const reason = `Suspended after scanner flag. Matched words: ${(flag.matched_words || []).join(", ")}.`;
      const userUpdate = await client.query(
        `UPDATE users
         SET status = 'suspended',
             is_active = FALSE,
             updated_at = NOW()
         WHERE user_id::text = $1
         AND deleted_at IS NULL
         RETURNING user_id`,
        [flag.content_id],
      );

      if (userUpdate.rowCount === 0) {
        await client.query("ROLLBACK");
        return res.status(404).json({ message: "Flagged user target not found" });
      }

      const existingModeration = await client.query(
        "SELECT id FROM user_moderation WHERE user_id::text = $1 LIMIT 1",
        [flag.content_id],
      );

      if ((existingModeration.rowCount ?? 0) > 0) {
        await client.query(
          `UPDATE user_moderation
           SET status = 'suspend',
               reason = $2,
               suspended_until = NOW() + INTERVAL '7 days',
               ban_type = 'temporary',
               actioned_by = $3,
               updated_at = NOW()
           WHERE user_id::text = $1`,
          [flag.content_id, reason, adminId],
        );
      } else {
        await client.query(
          `INSERT INTO user_moderation (
             user_id, status, reason, suspended_until, ban_type, actioned_by, updated_at
           )
           VALUES ($1, 'suspend', $2, NOW() + INTERVAL '7 days', 'temporary', $3, NOW())`,
          [flag.content_id, reason, adminId],
        );
      }

      enforcementAction = "suspend_user";
    }

    // If action was taken on a post → reject it
    if (resolution === "action_taken" && flag.content_type === "post") {
      await client.query(
        `UPDATE posts SET status = 'REJECTED' WHERE id::text = $1`,
        [flag.content_id],
      );
    }

    // Auto-suggest new words from content when action is taken
    if (resolution === "action_taken" && flag.content_text) {
      const existingWords = await client.query(
        `SELECT LOWER(word) AS word FROM banned_words`,
      );
      const existingSet = new Set(existingWords.rows.map((r: any) => r.word));

      const candidates = extractCandidateWords(flag.content_text).filter(
        (w) => !existingSet.has(w) && !flag.matched_words.includes(w),
      );

      for (const candidate of candidates) {
        await client.query(
          `INSERT INTO word_suggestions (word, source, occurrence_count)
           VALUES ($1, 'feedback', 1)
           ON CONFLICT (LOWER(word)) DO UPDATE
             SET occurrence_count = word_suggestions.occurrence_count + 1`,
          [candidate],
        );
      }
    }

    await logAdminAction(
      {
        adminId, module: "moderation", action: `flag_${resolution}`,
        entityType: flag.content_type, entityId: flag.content_id,
        description: `Flagged ${flag.content_type} ${resolution === "cleared" ? "cleared (false positive)" : "actioned"}.`,
        metadata: {
          flagId: id,
          resolution,
          contentType: flag.content_type,
          enforcementAction,
        },
        ...getAuditRequestDetails(req),
      },
      client,
    );

    await client.query("COMMIT");
    res.json({ success: true });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error(err);
    res.status(500).json({ message: "Server error" });
  } finally {
    client.release();
  }
});

// ── Word Suggestions ──────────────────────────────────────────────────────────

router.get("/suggestions", verifyToken, moderationAccess, async (_req: Request, res: Response) => {
  try {
    // Also compute report-threshold suggestions on-the-fly
    await pool.query(`
      INSERT INTO word_suggestions (word, source, occurrence_count)
      SELECT candidate, 'report_threshold', COUNT(*) AS cnt
      FROM (
        SELECT LOWER(REGEXP_REPLACE(
          REGEXP_SPLIT_TO_TABLE(COALESCE(p.title,'') || ' ' || COALESCE(p.description,''), '\\s+'),
          '[^a-z]', '', 'g'
        )) AS candidate
        FROM reports r
        JOIN posts p ON p.id::text = r.target_id::text
        WHERE r.status IN ('pending','under_review')
      ) tokens
      WHERE LENGTH(candidate) >= 4
      AND candidate NOT IN (SELECT LOWER(word) FROM banned_words)
      AND candidate NOT IN (SELECT LOWER(word) FROM word_suggestions WHERE status != 'pending')
      GROUP BY candidate
      HAVING COUNT(*) >= 5
      ON CONFLICT (LOWER(word)) DO UPDATE
        SET occurrence_count = EXCLUDED.occurrence_count
    `).catch(() => {
      // Silently skip if reports/posts join fails (schema differences)
    });

    const result = await pool.query(
      `SELECT id, word, source, occurrence_count, created_at
       FROM word_suggestions
       WHERE status = 'pending'
       ORDER BY occurrence_count DESC, created_at DESC`,
    );
    res.json({ suggestions: result.rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Server error" });
  }
});

router.post("/suggestions/:id/review", verifyToken, moderationAccess, async (req: Request, res: Response) => {
  const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const { action, severity = "moderate" } = req.body; // action: "confirm" | "dismiss"
  const adminId = (req as any).user?.id ?? null;

  if (!["confirm", "dismiss"].includes(action))
    return res.status(400).json({ message: "Invalid action" });

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const suggestion = await client.query(
      `UPDATE word_suggestions
       SET status = $1, reviewed_by = $2, reviewed_at = NOW()
       WHERE id = $3 AND status = 'pending'
       RETURNING word`,
      [action === "confirm" ? "confirmed" : "dismissed", adminId, id],
    );

    if (suggestion.rowCount === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ message: "Suggestion not found or already reviewed" });
    }

    if (action === "confirm") {
      await client.query(
        `INSERT INTO banned_words (word, severity, source, added_by)
         VALUES ($1, $2, 'feedback', $3)
         ON CONFLICT DO NOTHING`,
        [suggestion.rows[0].word, severity, adminId],
      );
    }

    await client.query("COMMIT");
    res.json({ success: true });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error(err);
    res.status(500).json({ message: "Server error" });
  } finally {
    client.release();
  }
});

export default router;

import { query } from "../../db.js";
import { RECIPE_OPTIONS } from "../utils/recipeOptions.js";
import { createPost as createPostService, resubmitPost as resubmitPostService } from "../services/postService.js";
import { enqueueRecipeVectorSync } from "../services/recipeVectorQueue.js";
import { getUserTier, getLimits } from "../utils/subscriptionLimits.js";
import { foodSearchKeySql, foodSearchPattern } from "../utils/foodSearch.js";
import { getDishWords, isIngredientSearch, validateDishTitle } from "../utils/foodNames.js";
import { removeContradictedTags } from "../utils/dietTags.js";
import { reviewPostContent } from "../services/postModeration.js";
import {
  NotificationType,
  createNotification,
  createPostModerationNotification,
} from "../services/notificationService.js";
import {
  toPhISO,
  topLevelCommentsCountSql,
  instructionsAsTextArraySql,
  normalizeInstructionPayload,
  scheduleLikeNotification,
  cancelLikeNotification,
} from "./feedHelpers.js";

// post_views comes from migration 0003. Checked once; until it exists the
// shuffled feed is plain random and markPostsSeen is a no-op.
let postViewsTableReady = false;
async function hasPostViewsTable() {
  if (postViewsTableReady) return true;
  try {
    const result = await query(`SELECT to_regclass('public.post_views') AS name`);
    postViewsTableReady = Boolean(result.rows[0]?.name);
  } catch {
    postViewsTableReady = false;
  }
  return postViewsTableReady;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * POST /feed/seen  { postIds: string[] }
 * Records feed posts the user scrolled past, so the next shuffle shows
 * unseen ones first. Also prunes views older than 7 days.
 */
export async function markPostsSeen(req, res) {
  try {
    const userId = req.user.user_id;
    const postIds = Array.isArray(req.body?.postIds)
      ? [...new Set(req.body.postIds.filter((id) => typeof id === "string" && UUID_RE.test(id)))].slice(0, 100)
      : [];
    if (postIds.length === 0 || !(await hasPostViewsTable())) {
      return res.json({ recorded: 0 });
    }
    await query(
      `INSERT INTO post_views (user_id, post_id, seen_at)
       SELECT $1, UNNEST($2::uuid[]), NOW()
       ON CONFLICT (user_id, post_id) DO UPDATE SET seen_at = NOW()`,
      [userId, postIds],
    );
    await query(
      `DELETE FROM post_views WHERE user_id = $1 AND seen_at < NOW() - INTERVAL '7 days'`,
      [userId],
    );
    return res.json({ recorded: postIds.length });
  } catch (err) {
    console.error("Mark posts seen error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
}

/**
 * GET /feed
 * Get feed posts - only from users the current user follows
 * Optimized for low latency
 */
export async function getFeed(req, res) {
  try {
    const userId = req.user.user_id;
    const { limit = 15, before, order } = req.query;
    const parsedLimit = Math.min(Math.max(parseInt(limit, 10) || 15, 1), 50);
    const shouldRandomize = order === "random" && !before;

    const params = [userId, parsedLimit];
    const beforeClause = before ? `AND p.created_at < $3::timestamptz` : "";
    if (before) params.push(before);

    // Shuffled loads (Home tap, pull-to-refresh): posts from the last 7 days
    // that the user hasn't seen in the last 7 days come first, in random
    // order. Once those run out, the whole pool (seen + older) is shuffled.
    // Views older than 7 days count as unseen again. post_views may be
    // missing until its migration runs, so that case falls back to random.
    let feedTierSql = "0";
    if (shouldRandomize && (await hasPostViewsTable())) {
      feedTierSql = `
        CASE WHEN p.created_at >= NOW() - INTERVAL '7 days'
              AND NOT EXISTS (
                SELECT 1 FROM post_views pv
                WHERE pv.user_id = $1 AND pv.post_id = p.id
                  AND pv.seen_at >= NOW() - INTERVAL '7 days'
              )
             THEN 0 ELSE 1 END`;
    }
    const shuffleColumnsSql = shouldRandomize
      ? `${feedTierSql} AS feed_tier, RANDOM() AS feed_rand,`
      : "";

    const result = await query(
      `
      WITH latest_posts AS (
      SELECT
        ${shuffleColumnsSql}
        p.id,
        p.title,
        p.description,
        p.image_url,
        p.video_url,
        COALESCE(p.post_type, 'standard') AS post_type,
        COALESCE(p.tags, ARRAY[]::TEXT[]) AS tags,
        COALESCE(p.ingredients, '[]'::jsonb) AS ingredients,
        COALESCE(r.instructions, ${instructionsAsTextArraySql("p.instructions")}, ARRAY[]::TEXT[]) AS instructions,
        COALESCE(p.step_images, ARRAY[]::TEXT[]) AS step_images,
        COALESCE(p.likes_count, 0) AS likes_count,
        ${topLevelCommentsCountSql("p")} AS comments_count,
        COALESCE(p.visibility, 'public') AS visibility,
        p.cuisine, p.cooking_time, p.servings,
        p.meal_type, p.course_type, p.food_category, p.allergens, p.dietary_tags,
        TO_CHAR(p.created_at AT TIME ZONE 'Asia/Manila', 'YYYY-MM-DD"T"HH24:MI:SS.US+08:00') AS created_at,
        u.user_id,
        u.username,
        u.display_name,
        u.first_name,
        u.last_name,
        u.profile_image_url,
        COALESCE(u.is_verified, FALSE) AS is_verified,
        COALESCE(u.subscription_tier, 'free') AS subscription_tier,
        EXISTS(SELECT 1 FROM post_likes pl WHERE pl.post_id = p.id AND pl.user_id = $1) AS is_liked,
        EXISTS(SELECT 1 FROM post_bookmarks pb WHERE pb.post_id = p.id AND pb.user_id = $1) AS is_bookmarked,
        (SELECT status FROM user_followers uf WHERE uf.follower_id = $1 AND uf.following_id = p.user_id) AS follow_status
      FROM posts p
      JOIN users u ON p.user_id = u.user_id
      LEFT JOIN recipes r ON r.user_post_id = p.id
      WHERE p.is_active = TRUE
        AND LOWER(COALESCE(p.status, 'approved')) = 'approved'
        ${beforeClause}
        AND NOT (p.user_id = ANY(
          SELECT unnest(muted_users) FROM users WHERE user_id = $1
        ))
        AND NOT (p.user_id = ANY(
          SELECT unnest(blocked_users) FROM users WHERE user_id = $1
        ))
        AND NOT (p.user_id IN (
          SELECT user_id FROM users WHERE $1::uuid = ANY(blocked_users)
        ))
        AND (
          p.user_id = $1
          OR COALESCE(p.visibility, 'public') = 'public'
          OR (
            COALESCE(p.visibility, 'public') = 'followers'
            AND EXISTS(
              SELECT 1 FROM user_followers uf
              WHERE uf.follower_id = $1 AND uf.following_id = p.user_id AND uf.status = 'accepted'
            )
          )
        )
      ORDER BY ${shouldRandomize ? "feed_tier, feed_rand" : "p.created_at DESC"}
      LIMIT $2
      )
      SELECT * FROM latest_posts
      ORDER BY ${shouldRandomize ? "feed_tier, feed_rand" : "created_at DESC"}
      `,
      params
    );

    const posts = result.rows.map((row) => ({
      id: row.id,
      title: row.title,
      description: row.description,
      image: row.image_url,
      video: row.video_url,
      tags: row.tags || [],
      ingredients: row.ingredients || [],
      instructions: row.instructions || [],
      steps: row.instructions || [],
      stepImages: row.step_images || [],
      likesCount: row.likes_count,
      commentsCount: row.comments_count,
      visibility: row.visibility,
      postType: row.post_type,
      cuisine: row.cuisine,
      cookingTime: row.cooking_time,
      servings: row.servings,
      mealType: row.meal_type || [],
      course: row.course_type || [],
      foodCategory: row.food_category || [],
      allergens: row.allergens || [],
      dietaryTags: row.dietary_tags || [],
      isLiked: row.is_liked,
      isBookmarked: row.is_bookmarked,
      createdAt: row.created_at,
      user: {
        id: row.user_id,
        name: row.display_name || [row.first_name, row.last_name].filter(Boolean).join(" ") || row.username,
        avatar: row.profile_image_url,
        isVerified: row.is_verified,
        isPremium: row.subscription_tier === 'premium',
        subscription_tier: row.subscription_tier || 'free',
        isFollowing: row.follow_status === 'accepted',
        followStatus: row.follow_status || 'none',
      },
    }));

    return res.json(posts);
  } catch (err) {
    console.error("Get feed error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
}

// Instruction steps as plain strings, for the moderation check.
const stepsAsText = (raw) =>
  (Array.isArray(raw) ? raw : [])
    .map((s) => (typeof s === "string" ? s : s?.text ?? s?.instruction ?? ""))
    .filter(Boolean);

/**
 * Runs the content check (services/postModeration.js). Returns a 400
 * response to send, or null if the post may go ahead. `override` lets an
 * off-topic (but clean) post through to admin review when the user insists.
 */
async function moderationBlock(res, { title, caption, steps, postType, override }) {
  const review = await reviewPostContent({ title, caption, steps, postType });
  if (review.ok || (review.canOverride && override === true)) return null;
  return res.status(400).json({ error: review.reason, moderation: review });
}

/**
 * POST /feed/posts/check — the same check, before Share, so the app can
 * show what to fix: { ok, verdict, reason, flagged, canOverride, aiChecked }.
 */
export async function checkPost(req, res) {
  try {
    const { title, description, instructions, methods, post_type } = req.body ?? {};
    const review = await reviewPostContent({
      title: String(title ?? "").slice(0, 200),
      caption: String(description ?? "").slice(0, 2200),
      steps: stepsAsText(instructions ?? methods),
      postType: post_type === "recipe" ? "recipe" : "standard",
    });
    return res.json(review);
  } catch (err) {
    console.error("POST /feed/posts/check error:", err);
    return res.json({ ok: true, verdict: "ok", reason: "", flagged: [], canOverride: false, aiChecked: false });
  }
}

// Diet tags the recipe's own ingredients contradict are dropped ("Egg-Free"
// on a dish with eggs, "Dairy-Free" with cheese); other tags stay.
const recipeTexts = (title, ingredients, allergens) => [
  title,
  ...(Array.isArray(ingredients) ? ingredients : []).map((i) => (typeof i === "string" ? i : i?.name)),
  ...(Array.isArray(allergens) ? allergens : []),
].filter(Boolean);

// One photo URL per step ("" = no photo), so each photo stays with its step.
// Only https links (Cloudinary uploads) are kept.
const cleanStepImages = (value, stepCount) =>
  Array.from({ length: stepCount }, (_, i) => {
    const url = Array.isArray(value) ? value[i] : null;
    return typeof url === "string" && /^https:\/\/\S+$/i.test(url.trim()) ? url.trim() : "";
  });

/**
 * POST /feed/posts
 * Create a new post
 */
export async function createPost(req, res) {
  try {
    const userId = req.user.user_id;
    const {
      title, description, image, video, tags,
      ingredients, instructions, methods, visibility,
      post_type,
      cuisine, cooking_time, servings,
      meal_type, course_type, food_category,
      allergens, dietary_tags, substitutions,
      stepImages,
    } = req.body;

    const rawInstructions = instructions ?? methods;

    if (!title && !description) {
      return res.status(400).json({ error: "A title or caption is required." });
    }

    const safeVisibility = ["public", "followers", "private"].includes(visibility) ? visibility : "public";
    const safePostType   = post_type === "recipe" ? "recipe" : "standard";
    const safeTitle      = safePostType === "recipe"
      ? String(title ?? description ?? "").trim() || "Untitled Recipe"
      : (title || null);

    const normalizedInstructions = normalizeInstructionPayload(rawInstructions);
    if (safePostType === "recipe" && normalizedInstructions.length < 2) {
      return res.status(400).json({ error: "A recipe post needs at least 2 cooking steps." });
    }

    // A recipe's title must be a real dish name (no misspellings or flagged words).
    if (safePostType === "recipe") {
      const titleError = validateDishTitle(title, await getDishWords());
      if (titleError) return res.status(400).json({ error: titleError, field: "title" });
    }

    // Appropriate, ethical and about food? (Can't be skipped by the app.)
    const blocked = await moderationBlock(res, {
      title: title ?? "",
      caption: description ?? "",
      steps: stepsAsText(rawInstructions),
      postType: safePostType,
      override: req.body.moderationOverride,
    });
    if (blocked) return blocked;

    const createdPost = await createPostService({
      user_id:      userId,
      title:        safeTitle,
      description:  description  || null,
      image_url:    image        || null,
      video_url:    video        || null,
      post_type:    safePostType,
      visibility:   safeVisibility,
      tags:         removeContradictedTags(Array.isArray(tags) ? tags : [], recipeTexts(title, ingredients, allergens)),
      ingredients:  Array.isArray(ingredients) ? ingredients : [],
      instructions: normalizedInstructions,
      step_images:  safePostType === "recipe" ? cleanStepImages(stepImages, normalizedInstructions.length) : [],
      cuisine:      cuisine      || null,
      cooking_time: cooking_time != null ? Number(cooking_time) : null,
      servings:     servings     != null ? Number(servings)     : null,
      meal_type:    meal_type    ?? [],
      course_type:  course_type  ?? [],
      food_category: food_category ?? [],
      allergens:    allergens    ?? [],
      dietary_tags: removeContradictedTags(dietary_tags ?? [], recipeTexts(title, ingredients, allergens)),
    });

    // Respond immediately — notification fires in the background
    res.status(201).json({
      id: createdPost.post_id,
      status: "pending",
      message: "Post submitted for review. It will appear in the feed once approved.",
    });

    createPostModerationNotification({
      userId,
      postId: createdPost.post_id,
      currentStatus: "pending",
      postType: safePostType,
      submittedAt: createdPost.created_at,
    }).catch((err) => console.error("post moderation notification error:", err));
  } catch (err) {
    console.error("Create post error:", err);
    return res.status(500).json({ error: err.message || "Internal server error." });
  }
}

/**
 * GET /feed/posts/my
 * Returns the current user's own posts with full status info (pending, approved, rejected, etc.)
 */
export async function getMyPosts(req, res) {
  try {
    const userId = req.user.user_id;
    const { limit = 50, offset = 0 } = req.query;

    const result = await query(
      `SELECT
        p.id,
        p.title,
        p.description,
        p.image_url,
        p.video_url,
        p.post_type,
        p.visibility,
        p.status,
        p.rejection_reason,
        p.admin_remarks,
        p.edit_attempts,
        p.tags,
        COALESCE(NULLIF(p.ingredients, '[]'::jsonb), r.ingredients, '[]'::jsonb) AS ingredients,
        COALESCE(r.instructions, ${instructionsAsTextArraySql("p.instructions")}, ARRAY[]::TEXT[]) AS instructions,
        COALESCE(p.step_images, ARRAY[]::TEXT[]) AS step_images,
        p.cuisine,
        p.cooking_time,
        p.servings,
        p.meal_type,
        p.course_type,
        p.food_category,
        p.allergens,
        p.dietary_tags,
        TO_CHAR(p.created_at AT TIME ZONE 'Asia/Manila', 'YYYY-MM-DD"T"HH24:MI:SS+08:00') AS created_at,
        TO_CHAR(p.updated_at AT TIME ZONE 'Asia/Manila', 'YYYY-MM-DD"T"HH24:MI:SS+08:00') AS updated_at,
        COALESCE(p.likes_count, 0)    AS likes_count,
        ${topLevelCommentsCountSql("p")} AS comments_count,
        EXISTS(SELECT 1 FROM post_likes pl WHERE pl.post_id = p.id AND pl.user_id = $1) AS is_liked,
        EXISTS(SELECT 1 FROM post_bookmarks pb WHERE pb.post_id = p.id AND pb.user_id = $1) AS is_bookmarked,
        u.user_id,
        u.username,
        u.display_name,
        u.first_name,
        u.last_name,
        u.profile_image_url,
        COALESCE(u.is_verified, FALSE) AS is_verified,
        COALESCE(u.subscription_tier, 'free') AS subscription_tier
      FROM posts p
      JOIN users u ON p.user_id = u.user_id
      LEFT JOIN recipes r ON r.user_post_id = p.id
      WHERE p.user_id = $1
        AND p.is_active = TRUE
        AND LOWER(COALESCE(p.status, 'approved')) NOT IN ('rejected', 'permanently_rejected')
      ORDER BY p.created_at DESC
      LIMIT $2 OFFSET $3`,
      [userId, parseInt(limit), parseInt(offset)]
    );

    const posts = result.rows.map((row) => ({
      id:              row.id,
      title:           row.title,
      description:     row.description,
      image:           row.image_url,
      video:           row.video_url,
      postType:        row.post_type,
      visibility:      row.visibility,
      status:          row.status?.toLowerCase(),
      rejectionReason: row.rejection_reason ?? row.admin_remarks ?? null,
      adminRemarks:    row.admin_remarks ?? null,
      editAttempts:    row.edit_attempts ?? 0,
      canResubmit:     row.status?.toLowerCase() === "revision" && !!(row.rejection_reason ?? row.admin_remarks) && (row.edit_attempts ?? 0) < 1,
      tags:            row.tags         || [],
      ingredients:     row.ingredients  || [],
      instructions:    row.instructions || [],
      steps:           row.instructions || [],
      stepImages:      row.step_images  || [],
      cuisine:         row.cuisine,
      cookingTime:     row.cooking_time,
      servings:        row.servings,
      mealType:        row.meal_type     || [],
      course:          row.course_type   || [],
      foodCategory:    row.food_category || [],
      allergens:       row.allergens     || [],
      dietaryTags:     row.dietary_tags  || [],
      likesCount:      row.likes_count,
      commentsCount:   row.comments_count,
      isLiked:         row.is_liked,
      isBookmarked:    row.is_bookmarked,
      createdAt:       row.created_at,
      updatedAt:       row.updated_at,
      user: {
        id:          row.user_id,
        name:        row.display_name || [row.first_name, row.last_name].filter(Boolean).join(" ") || row.username,
        avatar:      row.profile_image_url ?? null,
        isVerified:  row.is_verified,
        isPremium:   row.subscription_tier === 'premium',
        subscription_tier: row.subscription_tier || 'free',
        isFollowing: true,
        followStatus: 'accepted',
      },
    }));

    return res.json(posts);
  } catch (err) {
    console.error("Get my posts error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
}

/**
 * GET /feed/posts/recipe-options
 * Returns the static option lists used by the create/edit recipe form.
 */
export function getRecipeOptions(req, res) {
  return res.json(RECIPE_OPTIONS);
}

/**
 * GET /feed/posts/:id
 * Get a single post by ID.
 */
export async function getPostById(req, res) {
  try {
    const userId = req.user.user_id;
    const postId = req.params.id;

    const result = await query(
      `SELECT
        p.id, p.title, p.description, p.image_url, p.video_url,
        COALESCE(p.tags, ARRAY[]::TEXT[]) AS tags,
        COALESCE(p.ingredients, '[]'::jsonb) AS ingredients,
        COALESCE(r.instructions, ${instructionsAsTextArraySql("p.instructions")}, ARRAY[]::TEXT[]) AS instructions,
        COALESCE(p.step_images, ARRAY[]::TEXT[]) AS step_images,
        COALESCE(p.likes_count, 0) AS likes_count,
        ${topLevelCommentsCountSql("p")} AS comments_count,
        COALESCE(p.visibility, 'public') AS visibility,
        COALESCE(p.post_type, 'standard') AS post_type,
        p.status, p.rejection_reason, p.admin_remarks, p.edit_attempts,
        p.cuisine, p.cooking_time, p.servings,
        p.meal_type, p.course_type, p.food_category, p.allergens, p.dietary_tags,
        TO_CHAR(p.created_at AT TIME ZONE 'Asia/Manila', 'YYYY-MM-DD"T"HH24:MI:SS+08:00') AS created_at,
        u.user_id, u.username, u.display_name, u.first_name, u.last_name,
        u.profile_image_url, COALESCE(u.is_verified, FALSE) AS is_verified,
        COALESCE(u.subscription_tier, 'free') AS subscription_tier,
        EXISTS(SELECT 1 FROM post_likes pl WHERE pl.post_id = p.id AND pl.user_id = $1) AS is_liked,
        EXISTS(SELECT 1 FROM post_bookmarks pb WHERE pb.post_id = p.id AND pb.user_id = $1) AS is_bookmarked,
        (SELECT status FROM user_followers uf WHERE uf.follower_id = $1 AND uf.following_id = p.user_id) AS follow_status
      FROM posts p
      JOIN users u ON p.user_id = u.user_id
      LEFT JOIN recipes r ON r.user_post_id = p.id
      WHERE p.id = $2 AND p.is_active = TRUE`,
      [userId, postId]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: "Post not found." });
    }

    const row = result.rows[0];
    const isOwner = row.user_id === userId;

    // Non-owners cannot view posts that are not approved
    const status = (row.status ?? 'approved').toLowerCase();
    if (!isOwner && status !== 'approved') {
      return res.status(404).json({ error: "Post not found." });
    }

    return res.json({
      id:           row.id,
      title:        row.title,
      description:  row.description,
      image:        row.image_url,
      video:        row.video_url,
      tags:         row.tags || [],
      ingredients:  row.ingredients || [],
      instructions: row.instructions || [],
      steps:        row.instructions || [],
      stepImages:   row.step_images  || [],
      likesCount:   row.likes_count,
      commentsCount: row.comments_count,
      visibility:   row.visibility,
      postType:     row.post_type,
      isLiked:      row.is_liked,
      isBookmarked: row.is_bookmarked,
      createdAt:    row.created_at,
      cuisine:      row.cuisine,
      cookingTime:  row.cooking_time,
      servings:     row.servings,
      mealType:     row.meal_type || [],
      course:       row.course_type || [],
      foodCategory: row.food_category || [],
      allergens:    row.allergens || [],
      dietaryTags:  row.dietary_tags || [],
      ...(isOwner ? {
        status:          row.status?.toLowerCase(),
        rejectionReason: row.rejection_reason ?? row.admin_remarks ?? null,
        editAttempts:    row.edit_attempts ?? 0,
        canResubmit:     row.status?.toLowerCase() === 'revision' && !!(row.rejection_reason ?? row.admin_remarks) && (row.edit_attempts ?? 0) < 1,
      } : {}),
      user: {
        id:          row.user_id,
        name:        row.display_name || [row.first_name, row.last_name].filter(Boolean).join(" ") || row.username,
        avatar:      row.profile_image_url,
        isVerified:  row.is_verified,
        isPremium:   row.subscription_tier === 'premium',
        subscription_tier: row.subscription_tier || 'free',
        isFollowing: row.follow_status === 'accepted',
        followStatus: row.follow_status || 'none',
      },
    });
  } catch (err) {
    console.error("Get post by id error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
}

/**
 * PATCH /feed/posts/:id/resubmit
 * User edits a rejected post and resubmits for review (one chance only).
 */
export async function resubmitPost(req, res) {
  try {
    const userId = req.user.user_id;
    const postId = req.params.id;

    const {
      title, description, image, video,
      cuisine, cooking_time, servings,
      meal_type, course_type, food_category,
      allergens, dietary_tags,
      ingredients, instructions, substitutions,
    } = req.body;

    // A recipe's title must be a real dish name (no misspellings or flagged words).
    if (Array.isArray(instructions) && instructions.length) {
      const titleError = validateDishTitle(title, await getDishWords());
      if (titleError) return res.status(400).json({ error: titleError, field: "title" });
    }

    const blocked = await moderationBlock(res, {
      title: title ?? "",
      caption: description ?? "",
      steps: stepsAsText(instructions),
      postType: Array.isArray(instructions) && instructions.length ? "recipe" : "standard",
      override: req.body.moderationOverride,
    });
    if (blocked) return blocked;

    const result = await resubmitPostService({
      post_id:      postId,
      user_id:      userId,
      title:        title        || null,
      description:  description  || null,
      image_url:    image        || null,
      video_url:    video        || null,
      cuisine, cooking_time, servings,
      meal_type, course_type, food_category,
      allergens,
      dietary_tags: removeContradictedTags(dietary_tags ?? [], recipeTexts(title, ingredients, allergens)),
      ingredients:  ingredients  || [],
      instructions: instructions || null,
      // Older app versions don't send step photos: keep the saved ones.
      step_images:  Array.isArray(req.body.stepImages)
        ? cleanStepImages(req.body.stepImages, normalizeInstructionPayload(instructions).length)
        : null,
      substitutions: substitutions || [],
    });

    // Respond immediately — notification fires in the background
    res.json({
      message: "Post resubmitted for review. This was your one edit chance.",
      status: "pending",
    });

    createPostModerationNotification({
      userId,
      postId: result.post_id,
      currentStatus: "pending",
      postType: result.post_type || "standard",
      submittedAt: new Date().toISOString(),
    }).catch((err) => console.error("post moderation resubmit notification error:", err));
  } catch (err) {
    console.error("Resubmit post error:", err);
    return res.status(400).json({ error: err.message });
  }
}

/**
 * DELETE /feed/posts/:id
 * Deletes from posts AND recipes (if a linked recipe row exists).
 */
export async function deletePost(req, res) {
  try {
    const userId = req.user.user_id;
    const postId = req.params.id;

    const result = await query(
      `DELETE FROM posts WHERE id = $1 AND user_id = $2 RETURNING id`,
      [postId, userId]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: "Post not found or not authorized." });
    }

    // Cascade delete from recipes table if this was a recipe post
    const deletedRecipe = await query(`DELETE FROM recipes WHERE user_post_id = $1 RETURNING recipe_id`, [postId]);
    for (const recipe of deletedRecipe.rows) await enqueueRecipeVectorSync(recipe.recipe_id);

    return res.json({ message: "Post deleted." });
  } catch (err) {
    console.error("Delete post error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
}

/**
 * PATCH /feed/posts/:id
 * Edit a post. Owner only.
 * Recipe posts: title, description, ingredients, instructions, image, video.
 * Simple posts: description, image, video.
 */
export async function editPost(req, res) {
  try {
    const userId = req.user.user_id;
    const postId = req.params.id;
    const { title, description, ingredients, instructions, image, video } = req.body;

    // Verify ownership and get current state
    const check = await query(
      `SELECT id, title, ingredients, instructions FROM posts
       WHERE id = $1 AND user_id = $2 AND is_active = TRUE`,
      [postId, userId]
    );
    if (check.rowCount === 0) {
      return res.status(404).json({ error: "Post not found or not authorized." });
    }

    const existing = check.rows[0];
    const existingIngredients = existing.ingredients || [];
    const existingInstructions = existing.instructions || [];
    const isRecipePost =
      (Array.isArray(existingIngredients) && existingIngredients.length > 0) ||
      (Array.isArray(existingInstructions) && existingInstructions.length > 0);

    // Build dynamic media SET clauses (only update if key was present in request body)
    const buildMediaClauses = (startIdx) => {
      const mediaSet = [];
      const mediaParams = [];
      let idx = startIdx;
      if (image !== undefined) {
        mediaSet.push(`image_url = $${idx++}`);
        mediaParams.push(image ?? null);
      }
      if (video !== undefined) {
        mediaSet.push(`video_url = $${idx++}`);
        mediaParams.push(video ?? null);
      }
      return { mediaSet, mediaParams, nextIdx: idx };
    };

    let updated;
    if (isRecipePost) {
      const ingredientsJson = Array.isArray(ingredients) ? JSON.stringify(ingredients) : null;
      const normalizedInstructions = normalizeInstructionPayload(instructions);
      const { mediaSet, mediaParams, nextIdx } = buildMediaClauses(5);
      const mediaClause = mediaSet.length > 0 ? `, ${mediaSet.join(", ")}` : "";
      const result = await query(
        `UPDATE posts
         SET title = $1, description = $2, ingredients = $3::jsonb, instructions = $4::text[]
             ${mediaClause}, updated_at = NOW()
         WHERE id = $${nextIdx} AND user_id = $${nextIdx + 1}
         RETURNING id, title, description, image_url, video_url, tags,
                   ingredients, instructions, visibility, likes_count, comments_count, created_at`,
        [title ?? null, description ?? null, ingredientsJson, normalizedInstructions, ...mediaParams, postId, userId]
      );
      updated = result.rows[0];

      // Sync the linked recipe row if it exists
      await query(
        `UPDATE recipes SET title = $1, ingredients = $2::jsonb, instructions = $3::text[]
         WHERE user_post_id = $4`,
        [title ?? existing.title, ingredientsJson, normalizedInstructions, postId]
      );
    } else {
      const { mediaSet, mediaParams, nextIdx } = buildMediaClauses(2);
      const mediaClause = mediaSet.length > 0 ? `, ${mediaSet.join(", ")}` : "";
      const result = await query(
        `UPDATE posts SET description = $1${mediaClause}, updated_at = NOW()
         WHERE id = $${nextIdx} AND user_id = $${nextIdx + 1}
         RETURNING id, title, description, image_url, video_url, tags,
                   ingredients, instructions, visibility, likes_count, comments_count, created_at`,
        [description ?? null, ...mediaParams, postId, userId]
      );
      updated = result.rows[0];
    }

    return res.json({
      id:           updated.id,
      title:        updated.title ?? null,
      description:  updated.description ?? null,
      image:        updated.image_url ?? null,
      video:        updated.video_url ?? null,
      tags:         updated.tags || [],
      ingredients:  updated.ingredients || [],
      instructions: updated.instructions || [],
      steps:        updated.instructions || [],
      visibility:   updated.visibility,
      likesCount:   updated.likes_count ?? 0,
      commentsCount: updated.comments_count ?? 0,
      createdAt:    toPhISO(updated.created_at),
    });
  } catch (err) {
    console.error("Edit post error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
}

/**
 * PATCH /feed/posts/:id/visibility
 * Change post visibility. Owner only.
 */
export async function updatePostVisibility(req, res) {
  try {
    const userId = req.user.user_id;
    const postId = req.params.id;
    const { visibility } = req.body;

    const safe = ["public", "followers", "private"].includes(visibility) ? visibility : null;
    if (!safe) return res.status(400).json({ error: "Invalid visibility value." });

    const result = await query(
      `UPDATE posts SET visibility = $1, updated_at = NOW()
       WHERE id = $2 AND user_id = $3 RETURNING id`,
      [safe, postId, userId]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: "Post not found or not authorized." });
    }

    return res.json({ visibility: safe });
  } catch (err) {
    console.error("Update visibility error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
}

/**
 * POST /feed/posts/:id/like
 */
export async function likePost(req, res) {
  try {
    const userId = req.user.user_id;
    const postId = req.params.id;

    const insert = await query(
      `INSERT INTO post_likes (post_id, user_id) VALUES ($1, $2) ON CONFLICT (post_id, user_id) DO NOTHING RETURNING *`,
      [postId, userId]
    );

    console.log(`[LIKE] post=${postId} user=${userId} inserted=${insert.rowCount}`);
    if (insert.rowCount > 0) {
      scheduleLikeNotification({ postId, likerId: userId });
    }

    // Always resync likes_count from actual post_likes rows (self-heals any drift)
    const confirmed = await query(
      `UPDATE posts SET likes_count = (SELECT COUNT(*) FROM post_likes WHERE post_id = $1) WHERE id = $1 RETURNING likes_count`,
      [postId]
    );
    return res.json({
      isLiked: true,
      likesCount: parseInt(confirmed.rows[0]?.likes_count ?? 0),
    });
  } catch (err) {
    console.error("Like post error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
}

/**
 * DELETE /feed/posts/:id/like
 */
export async function unlikePost(req, res) {
  try {
    const userId = req.user.user_id;
    const postId = req.params.id;

    await query(
      `DELETE FROM post_likes WHERE post_id = $1 AND user_id = $2`,
      [postId, userId]
    );
    cancelLikeNotification({ postId, likerId: userId });
    // Always resync likes_count from actual post_likes rows (self-heals any drift)
    const confirmed = await query(
      `UPDATE posts SET likes_count = (SELECT COUNT(*) FROM post_likes WHERE post_id = $1) WHERE id = $1 RETURNING likes_count`,
      [postId]
    );
    return res.json({
      isLiked: false,
      likesCount: parseInt(confirmed.rows[0]?.likes_count ?? 0),
    });
  } catch (err) {
    console.error("Unlike post error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
}

/**
 * POST /feed/posts/:id/bookmark
 */
export async function bookmarkPost(req, res) {
  try {
    const userId = req.user.user_id;
    const postId = req.params.id;

    // ── Subscription limit: saved recipes ────────────────────────────────
    const tier = await getUserTier(userId);
    const limits = getLimits(tier);
    if (limits.bookmarks !== Infinity) {
      const countResult = await query(
        `SELECT COUNT(*) AS count FROM post_bookmarks WHERE user_id = $1`,
        [userId],
      );
      const currentCount = parseInt(countResult.rows[0]?.count || "0");
      if (currentCount >= limits.bookmarks) {
        return res.status(403).json({
          error: `Saved recipes limit reached (${limits.bookmarks}). Upgrade to save more.`,
          limit_reached: true,
          limit: limits.bookmarks,
          feature: "bookmarks",
        });
      }
    }
    // ─────────────────────────────────────────────────────────────────────

    await query(
      `INSERT INTO post_bookmarks (post_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [postId, userId]
    );

    return res.json({ message: "Post bookmarked." });
  } catch (err) {
    console.error("Bookmark post error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
}

/**
 * DELETE /feed/posts/:id/bookmark
 */
export async function unbookmarkPost(req, res) {
  try {
    const userId = req.user.user_id;
    const postId = req.params.id;

    await query(
      `DELETE FROM post_bookmarks WHERE post_id = $1 AND user_id = $2`,
      [postId, userId]
    );

    return res.json({ message: "Bookmark removed." });
  } catch (err) {
    console.error("Remove bookmark error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
}

/**
 * POST /feed/posts/:id/report
 */
export async function reportPost(req, res) {
  try {
    const userId = req.user.user_id;
    const postId = req.params.id;
    const { reason, reason_text } = req.body;

    // Fetch post to get owner and post_type
    const postResult = await query(
      `SELECT user_id, post_type FROM posts WHERE id = $1`,
      [postId]
    );

    if (postResult.rows.length === 0) {
      return res.status(404).json({ error: "Post not found." });
    }

    const post = postResult.rows[0];

    const reportResult = await query(
      `INSERT INTO reports (
        report_type,
        target_subtype,
        target_id,
        target_owner_user_id,
        reporter_user_id,
        reason_category,
        reason_text,
        status
      ) VALUES ('post', $1, $2, $3, $4, $5, $6, 'pending')
       RETURNING report_id`,
      [
        post.post_type || null,
        postId,
        post.user_id,
        userId,
        reason || null,
        reason_text || null,
      ]
    );

    createNotification({
      userId,
      type: NotificationType.REPORT_SENT,
      title: "Reviewing your report",
      message: "Reviewing your report. Our team will check it shortly.",
      data: { report_id: reportResult.rows[0]?.report_id, post_id: postId },
    }).catch((notifErr) => console.error("Report sent notification error:", notifErr));

    return res.json({ message: "Post reported." });
  } catch (err) {
    if (err.code === "23505") {
      return res.status(409).json({ error: "You have already reported this post and it is still under review." });
    }
    console.error("Report post error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
}

/**
 * POST /feed/recipes/:id/bookmark
 */
export async function bookmarkRecipe(req, res) {
  try {
    const userId = req.user.user_id;
    const recipeId = req.params.id;
    const savedVia = req.body?.savedVia === "ai" ? "ai" : "official";

    await query(
      `INSERT INTO recipe_bookmarks (recipe_id, user_id, saved_via) VALUES ($1, $2, $3)
       ON CONFLICT (recipe_id, user_id) DO NOTHING`,
      [recipeId, userId, savedVia]
    );

    return res.json({ message: "Recipe bookmarked." });
  } catch (err) {
    console.error("Bookmark recipe error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
}

/**
 * DELETE /feed/recipes/:id/bookmark
 */
export async function unbookmarkRecipe(req, res) {
  try {
    const userId = req.user.user_id;
    const recipeId = req.params.id;

    await query(
      `DELETE FROM recipe_bookmarks WHERE recipe_id = $1 AND user_id = $2`,
      [recipeId, userId]
    );

    return res.json({ message: "Recipe bookmark removed." });
  } catch (err) {
    console.error("Remove recipe bookmark error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
}

/**
 * GET /feed/recipes/bookmarked
 * The current user's saved Hain library / AI-suggested recipes, most
 * recently saved first. Both are just rows in `recipes` (official recipes,
 * or ones surfaced via the AI assistant) — there's no separate storage for
 * "AI recipes", so one query covers both.
 */
export async function getBookmarkedRecipes(req, res) {
  try {
    const userId = req.user.user_id;

    const result = await query(
      `
      SELECT
        r.recipe_id,
        r.title,
        COALESCE(r.cuisine, '') AS cuisine,
        COALESCE(r.region, '') AS region,
        r.food_image,
        COALESCE(r.cooking_time, '') AS cooking_time,
        COALESCE(r.servings, '') AS servings,
        rb.created_at AS bookmarked_at,
        rb.saved_via
      FROM recipe_bookmarks rb
      JOIN recipes r ON r.recipe_id = rb.recipe_id
      WHERE rb.user_id = $1
      ORDER BY rb.created_at DESC
      `,
      [userId]
    );

    const recipes = result.rows.map((row) => ({
      id: row.recipe_id,
      title: row.title,
      cuisine: row.cuisine,
      region: row.region,
      image: row.food_image,
      cookingTime: row.cooking_time,
      servings: row.servings,
      bookmarkedAt: row.bookmarked_at,
      savedVia: row.saved_via === "ai" ? "ai" : "official",
    }));

    return res.json(recipes);
  } catch (err) {
    console.error("Get bookmarked recipes error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
}

/**
 * POST /feed/recipes/:id/report
 */
export async function reportRecipe(req, res) {
  try {
    const userId = req.user.user_id;
    const recipeId = req.params.id;
    const { reason, reason_text, report_context } = req.body;

    const reportResult = await query(
      `INSERT INTO reports (
        report_type,
        target_subtype,
        target_id,
        target_owner_user_id,
        reporter_user_id,
        reason_category,
        reason_text,
        status
      ) VALUES ('recipe', $1, $2, NULL, $3, $4, $5, 'pending')
       ON CONFLICT DO NOTHING
       RETURNING report_id`,
      [report_context || null, recipeId, userId, reason || null, reason_text || null]
    );

    if (reportResult.rowCount === 0) {
      return res.status(409).json({ error: "You have already reported this recipe and it is still under review." });
    }

    createNotification({
      userId,
      type: NotificationType.REPORT_SENT,
      title: "Reviewing your report",
      message: "Reviewing your report. Our team will check it shortly.",
      data: { report_id: reportResult.rows[0]?.report_id, recipe_id: recipeId },
    }).catch((notifErr) => console.error("Recipe report notification error:", notifErr));

    return res.json({ message: "Recipe reported." });
  } catch (err) {
    console.error("Report recipe error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
}

/**
 * GET /feed/bookmarks
 */
export async function getBookmarks(req, res) {
  try {
    const userId = req.user.user_id;

    const result = await query(
      `
      SELECT
        p.id,
        p.title,
        p.description,
        p.image_url,
        p.video_url,
        p.tags,
        p.likes_count,
        ${topLevelCommentsCountSql("p")} AS comments_count,
        TO_CHAR(p.created_at AT TIME ZONE 'Asia/Manila', 'YYYY-MM-DD"T"HH24:MI:SS+08:00') AS created_at,
        COALESCE(p.post_type, 'standard') AS post_type,
        COALESCE(p.visibility, 'public') AS visibility,
        p.cuisine,
        p.cooking_time,
        p.servings,
        p.meal_type,
        p.course_type,
        p.food_category,
        p.allergens,
        p.dietary_tags,
        u.user_id,
        u.username,
        u.display_name,
        u.first_name,
        u.last_name,
        u.profile_image_url,
        COALESCE(u.is_verified, FALSE) as is_verified,
        COALESCE(u.subscription_tier, 'free') as subscription_tier,
        EXISTS(SELECT 1 FROM post_likes pl WHERE pl.post_id = p.id AND pl.user_id = $1) as is_liked,
        TRUE as is_bookmarked,
        (SELECT status FROM user_followers uf WHERE uf.follower_id = $1 AND uf.following_id = u.user_id) AS follow_status
      FROM posts p
      JOIN users u ON p.user_id = u.user_id
      JOIN post_bookmarks pb ON pb.post_id = p.id AND pb.user_id = $1
      WHERE p.is_active = TRUE
        AND LOWER(COALESCE(p.status, 'approved')) = 'approved'
      ORDER BY pb.created_at DESC
      `,
      [userId]
    );

    const posts = result.rows.map((row) => ({
      id: row.id,
      title: row.title,
      description: row.description,
      image: row.image_url,
      video: row.video_url,
      tags: row.tags || [],
      likesCount: row.likes_count,
      commentsCount: row.comments_count,
      isLiked: row.is_liked,
      isBookmarked: true,
      createdAt: row.created_at,
      postType: row.post_type,
      visibility: row.visibility,
      cuisine: row.cuisine,
      cookingTime: row.cooking_time,
      servings: row.servings,
      mealType: row.meal_type || [],
      course: row.course_type || [],
      foodCategory: row.food_category || [],
      allergens: row.allergens || [],
      dietaryTags: row.dietary_tags || [],
      user: {
        id: row.user_id,
        name: row.display_name || [row.first_name, row.last_name].filter(Boolean).join(" ") || row.username,
        avatar: row.profile_image_url,
        isVerified: row.is_verified,
        isPremium: row.subscription_tier === 'premium',
        subscription_tier: row.subscription_tier || 'free',
        isFollowing: row.follow_status === 'accepted',
        followStatus: row.follow_status || 'none',
      },
    }));

    return res.json(posts);
  } catch (err) {
    console.error("Get bookmarks error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
}

/**
 * GET /feed/posts/discover
 * Returns popular/random approved public posts for food-keyword discovery.
 */
export async function discoverPosts(req, res) {
  try {
    const userId = req.user.user_id;
    const limit  = Math.min(parseInt(req.query.limit) || 10, 20);

    const result = await query(
      `
      SELECT
        p.id,
        p.title,
        p.description,
        p.image_url,
        p.video_url,
        COALESCE(p.post_type, 'standard') AS post_type,
        COALESCE(p.tags, ARRAY[]::TEXT[]) AS tags,
        COALESCE(p.likes_count, 0) AS likes_count,
        ${topLevelCommentsCountSql("p")} AS comments_count,
        COALESCE(p.visibility, 'public') AS visibility,
        TO_CHAR(p.created_at AT TIME ZONE 'Asia/Manila', 'YYYY-MM-DD"T"HH24:MI:SS+08:00') AS created_at,
        u.user_id,
        u.display_name, u.first_name, u.last_name, u.username,
        u.profile_image_url,
        COALESCE(u.is_verified, FALSE) AS is_verified,
        COALESCE(u.subscription_tier, 'free') AS subscription_tier,
        EXISTS(SELECT 1 FROM post_likes pl WHERE pl.post_id = p.id AND pl.user_id = $1) AS is_liked,
        EXISTS(SELECT 1 FROM post_bookmarks pb WHERE pb.post_id = p.id AND pb.user_id = $1) AS is_bookmarked,
        (SELECT status FROM user_followers uf WHERE uf.follower_id = $1 AND uf.following_id = p.user_id) AS follow_status
      FROM posts p
      JOIN users u ON p.user_id = u.user_id
      WHERE p.is_active = TRUE
        AND LOWER(COALESCE(p.status, 'approved')) = 'approved'
        AND COALESCE(p.visibility, 'public') = 'public'
      ORDER BY p.likes_count DESC, RANDOM()
      LIMIT $2
      `,
      [userId, limit]
    );

    const posts = result.rows.map((row) => ({
      id: row.id,
      title: row.title,
      description: row.description,
      image: row.image_url,
      video: row.video_url,
      postType: row.post_type,
      tags: row.tags || [],
      likesCount: parseInt(row.likes_count),
      commentsCount: parseInt(row.comments_count),
      visibility: row.visibility,
      isLiked: row.is_liked,
      isBookmarked: row.is_bookmarked,
      isRecipePost: row.post_type === 'recipe',
      source: 'user',
      createdAt: row.created_at,
      score: 0,
      user: {
        id: row.user_id,
        name: row.display_name || [row.first_name, row.last_name].filter(Boolean).join(" ") || row.username,
        avatar: row.profile_image_url,
        isVerified: row.is_verified,
        isPremium: row.subscription_tier === 'premium',
        subscription_tier: row.subscription_tier || 'free',
        isFollowing: row.follow_status === 'accepted',
        followStatus: row.follow_status || 'none',
      },
    }));

    return res.json(posts);
  } catch (err) {
    console.error("Discover posts error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
}

/**
 * GET /feed/hain/discover
 * Returns random HAIN Library recipes for food-keyword discovery.
 */
export async function discoverHain(req, res) {
  try {
    const limit = Math.min(parseInt(req.query.limit) || 8, 20);

    const result = await query(
      `
      SELECT
        recipe_id,
        title,
        COALESCE(cuisine, '') AS cuisine,
        COALESCE(region, '') AS region,
        food_image,
        COALESCE(cooking_time::text, '') AS cooking_time,
        servings,
        COALESCE(dietary_tags, '[]'::jsonb) AS dietary_tags
      FROM recipes
      WHERE source = 'official'
      ORDER BY RANDOM()
      LIMIT $1
      `,
      [limit]
    );

    const recipes = result.rows.map((row) => ({
      id: row.recipe_id,
      title: row.title,
      cuisine: row.cuisine,
      region: row.region,
      image: row.food_image,
      cookingTime: row.cooking_time,
      servings: row.servings,
      tags: row.dietary_tags || [],
      ingredients: [],
      instructions: [],
      source: 'official',
      score: 0,
    }));

    return res.json(recipes);
  } catch (err) {
    console.error("Discover HAIN error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
}

/**
 * GET /feed/posts/:id/related
 * Returns the focal post first, then related posts by tag overlap.
 * Used for the post-feed screen after clicking a search result.
 */
export async function getRelatedPosts(req, res) {
  try {
    const userId = req.user.user_id;
    const postId = req.params.id;

    // Get the focal post with its tags
    const focalResult = await query(
      `
      SELECT
        p.id, p.title, p.description, p.image_url, p.video_url,
        COALESCE(p.tags, ARRAY[]::TEXT[]) AS tags,
        COALESCE(NULLIF(p.ingredients, '[]'::jsonb), r.ingredients, '[]'::jsonb) AS ingredients,
        COALESCE(r.instructions, ${instructionsAsTextArraySql("p.instructions")}, ARRAY[]::TEXT[]) AS instructions,
        COALESCE(p.step_images, ARRAY[]::TEXT[]) AS step_images,
        COALESCE(p.likes_count, 0) AS likes_count,
        ${topLevelCommentsCountSql("p")} AS comments_count,
        COALESCE(p.visibility, 'public') AS visibility,
        COALESCE(p.post_type, 'standard') AS post_type,
        p.cuisine, p.cooking_time, p.servings,
        p.meal_type, p.course_type, p.food_category, p.allergens, p.dietary_tags,
        TO_CHAR(p.created_at AT TIME ZONE 'Asia/Manila', 'YYYY-MM-DD"T"HH24:MI:SS+08:00') AS created_at,
        u.user_id, u.username, u.display_name, u.first_name, u.last_name, u.profile_image_url,
        COALESCE(u.is_verified, FALSE) AS is_verified,
        COALESCE(u.subscription_tier, 'free') AS subscription_tier,
        EXISTS(SELECT 1 FROM post_likes pl WHERE pl.post_id = p.id AND pl.user_id = $1) AS is_liked,
        EXISTS(SELECT 1 FROM post_bookmarks pb WHERE pb.post_id = p.id AND pb.user_id = $1) AS is_bookmarked,
        (SELECT status FROM user_followers uf WHERE uf.follower_id = $1 AND uf.following_id = p.user_id) AS follow_status
      FROM posts p
      JOIN users u ON p.user_id = u.user_id
      LEFT JOIN recipes r ON r.user_post_id = p.id
      WHERE p.id = $2
        AND p.is_active = TRUE
        AND LOWER(COALESCE(p.status, 'approved')) = 'approved'
      `,
      [userId, postId]
    );

    if (focalResult.rowCount === 0) {
      return res.status(404).json({ error: "Post not found." });
    }

    const focalRow = focalResult.rows[0];
    const focalTags = focalRow.tags || [];

    const mapPost = (row) => ({
      id: row.id,
      title: row.title,
      description: row.description,
      image: row.image_url,
      video: row.video_url,
      tags: row.tags || [],
      ingredients: row.ingredients || [],
      instructions: row.instructions || [],
      steps: row.instructions || [],
      // One photo URL per step ("" = none) — shown in the Instructions tab.
      stepImages: row.step_images || [],
      likesCount: parseInt(row.likes_count),
      commentsCount: parseInt(row.comments_count),
      visibility: row.visibility,
      postType: row.post_type,
      cuisine: row.cuisine,
      cookingTime: row.cooking_time,
      servings: row.servings,
      mealType: row.meal_type || [],
      course: row.course_type || [],
      foodCategory: row.food_category || [],
      allergens: row.allergens || [],
      dietaryTags: row.dietary_tags || [],
      isLiked: row.is_liked,
      isBookmarked: row.is_bookmarked,
      createdAt: row.created_at,
      user: {
        id: row.user_id,
        name: row.display_name || [row.first_name, row.last_name].filter(Boolean).join(" ") || row.username,
        avatar: row.profile_image_url,
        isVerified: row.is_verified,
        isPremium: row.subscription_tier === 'premium',
        subscription_tier: row.subscription_tier || 'free',
        isFollowing: row.follow_status === 'accepted',
        followStatus: row.follow_status || 'none',
      },
    });

    const focalPost = mapPost(focalRow);

    // Get related posts by tag overlap, privacy-filtered
    const relatedResult = await query(
      `
      SELECT
        p.id, p.title, p.description, p.image_url, p.video_url,
        COALESCE(p.tags, ARRAY[]::TEXT[]) AS tags,
        COALESCE(NULLIF(p.ingredients, '[]'::jsonb), r.ingredients, '[]'::jsonb) AS ingredients,
        COALESCE(r.instructions, ${instructionsAsTextArraySql("p.instructions")}, ARRAY[]::TEXT[]) AS instructions,
        COALESCE(p.likes_count, 0) AS likes_count,
        ${topLevelCommentsCountSql("p")} AS comments_count,
        COALESCE(p.visibility, 'public') AS visibility,
        COALESCE(p.post_type, 'standard') AS post_type,
        p.cuisine, p.cooking_time, p.servings,
        p.meal_type, p.course_type, p.food_category, p.allergens, p.dietary_tags,
        TO_CHAR(p.created_at AT TIME ZONE 'Asia/Manila', 'YYYY-MM-DD"T"HH24:MI:SS+08:00') AS created_at,
        u.user_id, u.username, u.display_name, u.first_name, u.last_name, u.profile_image_url,
        COALESCE(u.is_verified, FALSE) AS is_verified,
        COALESCE(u.subscription_tier, 'free') AS subscription_tier,
        EXISTS(SELECT 1 FROM post_likes pl WHERE pl.post_id = p.id AND pl.user_id = $1) AS is_liked,
        EXISTS(SELECT 1 FROM post_bookmarks pb WHERE pb.post_id = p.id AND pb.user_id = $1) AS is_bookmarked,
        (SELECT status FROM user_followers uf WHERE uf.follower_id = $1 AND uf.following_id = p.user_id) AS follow_status,
        (
          SELECT COUNT(*) FROM unnest(p.tags) pt
          WHERE pt = ANY($3::TEXT[])
        ) AS tag_overlap
      FROM posts p
      JOIN users u ON p.user_id = u.user_id
      LEFT JOIN recipes r ON r.user_post_id = p.id
      WHERE p.id != $2
        AND p.is_active = TRUE
        AND LOWER(COALESCE(p.status, 'approved')) = 'approved'
        AND COALESCE(p.visibility, 'public') != 'private'
        AND (
          COALESCE(p.visibility, 'public') = 'public'
          OR p.user_id = $1
          OR (
            COALESCE(p.visibility, 'public') = 'followers'
            AND EXISTS(
              SELECT 1 FROM user_followers uf
              WHERE uf.follower_id = $1 AND uf.following_id = p.user_id AND uf.status = 'accepted'
            )
          )
        )
        AND (
          p.tags && $3::TEXT[]
          OR LOWER(p.title) LIKE $4
        )
      ORDER BY tag_overlap DESC, p.created_at DESC
      LIMIT 20
      `,
      [userId, postId, focalTags, focalTags.length > 0 ? `%${focalTags[0].toLowerCase()}%` : '%']
    );

    const relatedPosts = relatedResult.rows.map(mapPost);

    return res.json({ focalPost, relatedPosts });
  } catch (err) {
    console.error("Related posts error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
}

/**
 * GET /feed/profile/stats
 * Get current user's profile stats (followers, following, posts count)
 */
export async function getProfileStats(req, res) {
  try {
    const userId = req.user.user_id;

    const result = await query(
      `
      SELECT
        (SELECT COUNT(*) FROM user_followers WHERE following_id = $1 AND status = 'accepted') as followers_count,
        (SELECT COUNT(*) FROM user_followers WHERE follower_id = $1 AND status = 'accepted') as following_count,
        (SELECT COUNT(*) FROM posts WHERE user_id = $1 AND is_active = TRUE AND LOWER(COALESCE(status, 'approved')) = 'approved') as posts_count
      `,
      [userId]
    );

    const stats = result.rows[0];

    return res.json({
      followersCount: parseInt(stats.followers_count),
      followingCount: parseInt(stats.following_count),
      postsCount: parseInt(stats.posts_count),
    });
  } catch (err) {
    console.error("Get profile stats error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
}

/**
 * GET /feed/profile/posts
 * Get current user's posts
 */
export async function getProfilePosts(req, res) {
  try {
    const userId = req.user.user_id;

    const result = await query(
      `
      SELECT
        p.id,
        p.title,
        p.description,
        p.image_url,
        p.video_url,
        COALESCE(p.tags, ARRAY[]::TEXT[]) AS tags,
        COALESCE(p.ingredients, '[]'::jsonb) AS ingredients,
        COALESCE(r.instructions, ${instructionsAsTextArraySql("p.instructions")}, ARRAY[]::TEXT[]) AS instructions,
        COALESCE(p.likes_count, 0) AS likes_count,
        ${topLevelCommentsCountSql("p")} AS comments_count,
        COALESCE(p.visibility, 'public') AS visibility,
        TO_CHAR(p.created_at AT TIME ZONE 'Asia/Manila', 'YYYY-MM-DD"T"HH24:MI:SS+08:00') AS created_at,
        u.user_id,
        u.username,
        u.first_name,
        u.last_name,
        u.profile_image_url,
        COALESCE(u.is_verified, FALSE) AS is_verified,
        COALESCE(u.subscription_tier, 'free') AS subscription_tier,
        EXISTS(SELECT 1 FROM post_likes pl WHERE pl.post_id = p.id AND pl.user_id = $1) AS is_liked,
        EXISTS(SELECT 1 FROM post_bookmarks pb WHERE pb.post_id = p.id AND pb.user_id = $1) AS is_bookmarked
      FROM posts p
      JOIN users u ON p.user_id = u.user_id
      LEFT JOIN recipes r ON r.user_post_id = p.id
      WHERE p.user_id = $1
        AND p.is_active = TRUE
        AND LOWER(COALESCE(p.status, 'approved')) = 'approved'
      ORDER BY p.created_at DESC
      `,
      [userId]
    );

    const posts = result.rows.map((row) => ({
      id: row.id,
      title: row.title ?? null,
      description: row.description ?? null,
      image: row.image_url ?? null,
      video: row.video_url ?? null,
      postType: row.post_type,
      tags: row.tags || [],
      ingredients: row.ingredients || [],
      instructions: row.instructions || [],
      steps: row.instructions || [],
      likesCount: row.likes_count,
      commentsCount: row.comments_count,
      visibility: row.visibility,
      isLiked: row.is_liked,
      isBookmarked: row.is_bookmarked,
      createdAt: row.created_at,
      user: {
        id: row.user_id,
        name: row.display_name || [row.first_name, row.last_name].filter(Boolean).join(" ") || row.username,
        avatar: row.profile_image_url ?? null,
        isVerified: row.is_verified,
        isPremium: row.subscription_tier === 'premium',
        subscription_tier: row.subscription_tier || 'free',
        isFollowing: false,
        followStatus: 'none',
      },
    }));

    return res.json(posts);
  } catch (err) {
    console.error("Get profile posts error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
}

/** Escapes LIKE wildcards so a typed "%" or "_" is matched literally. */
function escapeLike(text) {
  return text.replace(/[\\%_]/g, "\\$&");
}

/** Escapes regex metacharacters for a Postgres `~` match. */
function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * GET /feed/search/suggestions
 * Lightweight keyword suggestions while user is typing.
 * Returns string array — does NOT save to recent searches.
 */
export async function searchSuggestions(req, res) {
  try {
    const { q } = req.query;
    if (!q || q.trim().length < 1) return res.json([]);

    const term  = q.trim().toLowerCase();
    const like  = `%${escapeLike(term)}%`;
    const starts = `${escapeLike(term)}%`;
    const fuzzy = foodSearchPattern(term);

    // Tags + ingredient names from public recipe posts + official recipe titles
    const [tagResult, ingredientResult, recipeResult] = await Promise.all([
      query(
        `SELECT DISTINCT LOWER(t) AS suggestion
         FROM posts p, unnest(p.tags) t
         WHERE p.is_active = TRUE
           AND COALESCE(p.visibility, 'public') = 'public'
           AND LOWER(t) LIKE $1
         LIMIT 5`,
        [like]
      ),
      query(
        `SELECT DISTINCT LOWER(ing->>'name') AS suggestion
         FROM posts p, jsonb_array_elements(COALESCE(p.ingredients, '[]'::jsonb)) ing
         WHERE p.is_active = TRUE
           AND COALESCE(p.visibility, 'public') = 'public'
           AND jsonb_array_length(COALESCE(p.ingredients, '[]'::jsonb)) > 0
           AND (LOWER(ing->>'name') LIKE $1
                OR ($2::text IS NOT NULL AND ${foodSearchKeySql("ing->>'name'")} ~ $2))
         LIMIT 5`,
        [like, fuzzy]
      ),
      query(
        `SELECT DISTINCT LOWER(title) AS suggestion
         FROM recipes
         WHERE source = 'official'
           AND (LOWER(title) LIKE $1
                OR ($2::text IS NOT NULL AND ${foodSearchKeySql("title")} ~ $2))
         LIMIT 5`,
        [starts, fuzzy]
      ),
    ]);

    const seen = new Set();
    const suggestions = [];

    // Priority: official recipe titles first, then post tags, then ingredient names
    for (const row of [...recipeResult.rows, ...tagResult.rows, ...ingredientResult.rows]) {
      const s = row.suggestion;
      if (s && !seen.has(s)) {
        seen.add(s);
        suggestions.push(s);
        if (suggestions.length >= 8) break;
      }
    }

    return res.json(suggestions);
  } catch (err) {
    console.error("Suggestions error:", err);
    return res.json([]);
  }
}

/**
 * GET /feed/search
 * Hybrid weighted search — returns users + recipe posts + official recipes.
 * Privacy rules: public = everyone, followers = accepted followers only, private = never shown.
 * Simple posts (no ingredients/instructions) are excluded from full result cards.
 */
export async function search(req, res) {
  try {
    const userId = req.user.user_id;
    const { q } = req.query;

    if (!q || q.trim().length < 1) {
      return res.json({ users: [], posts: [], officialRecipes: [], userScore: 0, postScore: 0, officialScore: 0 });
    }

    const term   = q.trim().toLowerCase();
    // Matching pattern (Postgres regex, case-folded via LOWER()). Very short
    // queries only match at the start of a word — a plain substring match on
    // "a" hits nearly every row and reads as unrelated results.
    const escapedRe = escapeRegex(term);
    const match  = term.length < 3 ? `(^|[^a-z0-9])${escapedRe}` : escapedRe;
    const starts = `${escapeLike(term)}%`;
    // Spelling-tolerant food match ("letson" finds "Lechon", "baboy" finds
    // "pork"); null for 1-2 letter queries. See utils/foodSearch.js.
    const fuzzy = foodSearchPattern(term);

    // ── Users (with latest recipe post preview) ───────────────────────────
    const userResult = await query(
      `
      SELECT
        u.user_id,
        u.display_name,
        u.first_name,
        u.last_name,
        u.username,
        u.profile_image_url,
        COALESCE(u.is_verified, FALSE) AS is_verified,
        COALESCE(u.subscription_tier, 'free') AS subscription_tier,
        EXISTS(
          SELECT 1 FROM user_followers uf
          WHERE uf.follower_id = $1 AND uf.following_id = u.user_id
        ) AS is_following,
        (SELECT status FROM user_followers uf
         WHERE uf.follower_id = $1 AND uf.following_id = u.user_id) AS follow_status,
        -- Latest public recipe post for thumbnail preview
        (
          SELECT p.image_url FROM posts p
          WHERE p.user_id = u.user_id
            AND p.is_active = TRUE
            AND LOWER(COALESCE(p.status, 'approved')) = 'approved'
            AND COALESCE(p.visibility, 'public') = 'public'
            AND jsonb_array_length(COALESCE(p.ingredients, '[]'::jsonb)) > 0
          ORDER BY p.created_at DESC LIMIT 1
        ) AS latest_post_image,
        (
          SELECT p.title FROM posts p
          WHERE p.user_id = u.user_id
            AND p.is_active = TRUE
            AND LOWER(COALESCE(p.status, 'approved')) = 'approved'
            AND COALESCE(p.visibility, 'public') = 'public'
            AND jsonb_array_length(COALESCE(p.ingredients, '[]'::jsonb)) > 0
          ORDER BY p.created_at DESC LIMIT 1
        ) AS latest_post_title,
        (
          SELECT p.id FROM posts p
          WHERE p.user_id = u.user_id
            AND p.is_active = TRUE
            AND LOWER(COALESCE(p.status, 'approved')) = 'approved'
            AND COALESCE(p.visibility, 'public') = 'public'
            AND jsonb_array_length(COALESCE(p.ingredients, '[]'::jsonb)) > 0
          ORDER BY p.created_at DESC LIMIT 1
        ) AS latest_post_id,
        CASE
          WHEN LOWER(CONCAT(u.first_name, ' ', u.last_name)) = $2 THEN 10
          WHEN LOWER(u.first_name) = $2 OR LOWER(u.username) = $2 THEN 10
          WHEN LOWER(COALESCE(u.display_name, '')) = $2 THEN 10
          WHEN LOWER(u.username) LIKE $4 OR LOWER(u.first_name) LIKE $4 OR LOWER(CONCAT(u.first_name,' ',u.last_name)) LIKE $4 THEN 5
          WHEN LOWER(COALESCE(u.display_name, '')) LIKE $4 THEN 5
          ELSE 2
        END AS score
      FROM users u
      WHERE u.user_id != $1
        AND u.is_active = TRUE
        AND u.deleted_at IS NULL
        -- Only match on identity fields the searcher can actually see in the
        -- results (username, display name, first/last name) — matching on
        -- email surfaced accounts with no visible connection to the query,
        -- which looked like broken/unrelated results.
        AND (
          LOWER(u.first_name) ~ $3
          OR LOWER(u.last_name) ~ $3
          OR LOWER(u.username) ~ $3
          OR LOWER(CONCAT(u.first_name, ' ', u.last_name)) ~ $3
          OR LOWER(COALESCE(u.display_name, '')) ~ $3
        )
      ORDER BY score DESC, u.first_name
      LIMIT 30
      `,
      [userId, term, match, starts]
    );

    // ── Recipe Posts only (privacy-filtered, simple posts excluded) ────────
    const postResult = await query(
      `
      SELECT
        p.id,
        p.title,
        p.description,
        p.image_url,
        p.video_url,
        COALESCE(p.post_type, 'standard') AS post_type,
        COALESCE(p.tags, ARRAY[]::TEXT[]) AS tags,
        COALESCE(p.ingredients, '[]'::jsonb) AS ingredients,
        ${instructionsAsTextArraySql("p.instructions")} AS instructions,
        COALESCE(p.likes_count, 0) AS likes_count,
        ${topLevelCommentsCountSql("p")} AS comments_count,
        COALESCE(p.visibility, 'public') AS visibility,
        COALESCE(p.post_type, 'standard') AS post_type,
        TO_CHAR(p.created_at AT TIME ZONE 'Asia/Manila', 'YYYY-MM-DD"T"HH24:MI:SS+08:00') AS created_at,
        u.user_id,
        u.display_name,
        u.first_name,
        u.last_name,
        u.username,
        u.profile_image_url,
        COALESCE(u.is_verified, FALSE) AS is_verified,
        COALESCE(u.subscription_tier, 'free') AS subscription_tier,
        EXISTS(SELECT 1 FROM post_likes pl WHERE pl.post_id = p.id AND pl.user_id = $1) AS is_liked,
        EXISTS(SELECT 1 FROM post_bookmarks pb WHERE pb.post_id = p.id AND pb.user_id = $1) AS is_bookmarked,
        (SELECT status FROM user_followers uf WHERE uf.follower_id = $1 AND uf.following_id = p.user_id) AS follow_status,
        (
          -- User recipe posts score 2× higher base than official recipes.
          -- Only title and caption (description) count toward a match —
          -- tags/ingredients used to also count, which surfaced posts whose
          -- title had nothing visibly to do with the query (e.g. a post
          -- only matched because some ingredient's name happened to contain
          -- the search term), looking like broken/unrelated results.
          CASE
            WHEN LOWER(p.title) = $2 THEN 20
            WHEN LOWER(p.title) LIKE $4 THEN 12
            WHEN LOWER(p.title) ~ $3 THEN 6
            WHEN $5::text IS NOT NULL AND ${foodSearchKeySql("p.title")} ~ $5 THEN 5
            WHEN LOWER(p.description) ~ $3 THEN 3
            WHEN $5::text IS NOT NULL AND ${foodSearchKeySql("p.description")} ~ $5 THEN 2
            ELSE 0
          END
        ) AS score
      FROM posts p
      JOIN users u ON p.user_id = u.user_id
      WHERE p.is_active = TRUE
        AND LOWER(COALESCE(p.status, 'approved')) = 'approved'
        -- Privacy rules: public = everyone, followers = accepted followers only, private = NEVER
        AND COALESCE(p.visibility, 'public') != 'private'
        AND (
          COALESCE(p.visibility, 'public') = 'public'
          OR p.user_id = $1
          OR (
            COALESCE(p.visibility, 'public') = 'followers'
            AND EXISTS(
              SELECT 1 FROM user_followers uf
              WHERE uf.follower_id = $1 AND uf.following_id = p.user_id AND uf.status = 'accepted'
            )
          )
        )
        -- Simple posts (no recipe — no title, no ingredients) are excluded:
        -- a caption-only match on one of these renders as a blank/untitled
        -- card, which reads as a broken result.
        AND jsonb_array_length(COALESCE(p.ingredients, '[]'::jsonb)) > 0
        -- Match on recipe title or caption only.
        AND (
          LOWER(p.title) ~ $3
          OR LOWER(p.description) ~ $3
          OR ($5::text IS NOT NULL AND (
            ${foodSearchKeySql("p.title")} ~ $5
            OR ${foodSearchKeySql("p.description")} ~ $5
          ))
        )
      -- 4. Popularity: sort by score DESC, then likes (trending) DESC, then recency
      ORDER BY score DESC, p.likes_count DESC, p.created_at DESC
      LIMIT 30
      `,
      [userId, term, match, starts, fuzzy]
    );

    // ── Official Recipes from recipes table ───────────────────────────────
    // Searching an ingredient ("chicken", "baboy") shows what the community
    // cooks with it — user posts only, not the HAIN library.
    const ingredientOnly = await isIngredientSearch(term);
    const officialResult = ingredientOnly ? { rows: [] } : await query(
      `
      SELECT
        recipe_id,
        title,
        COALESCE(cuisine, '') AS cuisine,
        COALESCE(region, '') AS region,
        food_image,
        COALESCE(cooking_time, '') AS cooking_time,
        COALESCE(servings, '') AS servings,
        COALESCE(dietary_tags, '[]'::jsonb) AS dietary_tags,
        COALESCE(ingredients, '[]'::jsonb) AS ingredients,
        COALESCE(to_jsonb(instructions), '[]'::jsonb) AS instructions,
        CASE
          WHEN LOWER(title) = $1 THEN 10
          WHEN LOWER(title) LIKE $3 THEN 6
          WHEN LOWER(title) ~ $2 THEN 3
          WHEN $5::text IS NOT NULL AND ${foodSearchKeySql("title")} ~ $5 THEN 2
          ELSE 1
        END AS score
      FROM recipes
      WHERE source = 'official'
        AND (
          LOWER(title) ~ $2
          OR ($5::text IS NOT NULL AND ${foodSearchKeySql("title")} ~ $5)
          -- Tag / cuisine / meal-type matches ("korean", "breakfast") only for
          -- full words — for 1-2 letters they'd pull in unrelated recipes.
          OR ($4::boolean AND (
            EXISTS (
              SELECT 1
              FROM jsonb_array_elements_text(COALESCE(dietary_tags, '[]'::jsonb)) t
              WHERE LOWER(t) ~ $2
            )
            OR LOWER(COALESCE(cuisine, '')) ~ $2
            OR EXISTS (
              SELECT 1
              FROM jsonb_array_elements_text(COALESCE(meal_type, '[]'::jsonb)) t
              WHERE LOWER(t) ~ $2
            )
          ))
        )
      ORDER BY score DESC, title
      LIMIT 8
      `,
      [term, match, starts, term.length >= 3, fuzzy]
    );

    const users = userResult.rows.map((row) => ({
      id: row.user_id,
      name: row.display_name || [row.first_name, row.last_name].filter(Boolean).join(" ") || row.username,
      avatar: row.profile_image_url,
      isVerified: row.is_verified,
      isPremium: row.subscription_tier === 'premium',
      subscription_tier: row.subscription_tier || 'free',
      isFollowing: row.is_following,
      followStatus: row.follow_status || "none",
      score: parseInt(row.score) || 0,
      latestPost: row.latest_post_id ? {
        id: row.latest_post_id,
        title: row.latest_post_title || null,
        image: row.latest_post_image || null,
      } : null,
    }));

    const posts = postResult.rows.map((row) => ({
      id: row.id,
      title: row.title,
      description: row.description,
      image: row.image_url,
      video: row.video_url,
      tags: row.tags || [],
      ingredients: row.ingredients || [],
      instructions: row.instructions || [],
      steps: row.instructions || [],
      likesCount: parseInt(row.likes_count),
      commentsCount: parseInt(row.comments_count),
      visibility: row.visibility,
      isLiked: row.is_liked,
      isBookmarked: row.is_bookmarked,
      postType: row.post_type,
      isRecipePost: row.post_type === 'recipe',
      source: 'user',
      createdAt: row.created_at,
      score: parseInt(row.score) || 0,
      user: {
        id: row.user_id,
        name: row.display_name || [row.first_name, row.last_name].filter(Boolean).join(" ") || row.username,
        avatar: row.profile_image_url,
        isVerified: row.is_verified,
        isPremium: row.subscription_tier === 'premium',
        subscription_tier: row.subscription_tier || 'free',
        isFollowing: row.follow_status === "accepted",
        followStatus: row.follow_status || "none",
      },
    }));

    const officialRecipes = officialResult.rows.map((row) => ({
      id: row.recipe_id,
      title: row.title,
      cuisine: row.cuisine,
      region: row.region,
      image: row.food_image,
      cookingTime: row.cooking_time,
      servings: row.servings,
      tags: row.dietary_tags || [],
      ingredients: row.ingredients || [],
      instructions: row.instructions || [],
      steps: row.instructions || [],
      source: 'official',
      score: parseInt(row.score) || 0,
    }));

    const userScore     = users.reduce((s, u) => s + u.score, 0);
    const postScore     = posts.reduce((s, p) => s + p.score, 0);
    const officialScore = officialRecipes.reduce((s, r) => s + r.score, 0);

    // Freemium's "Limited" recipe search: only the top recipe results.
    const recipeCap = getLimits(await getUserTier(userId)).recipe_search_results;
    if (recipeCap !== Infinity && posts.length + officialRecipes.length > recipeCap) {
      const officialShown = officialRecipes.slice(0, recipeCap);
      return res.json({
        users,
        posts: posts.slice(0, Math.max(0, recipeCap - officialShown.length)),
        officialRecipes: officialShown,
        userScore,
        postScore,
        officialScore,
        ingredientOnly,
        resultsLimited: true,
      });
    }

    return res.json({ users, posts, officialRecipes, userScore, postScore, officialScore, ingredientOnly });
  } catch (err) {
    console.error("Unified search error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
}

/**
 * GET /feed/users/search
 * Search users by name or username
 */
export async function searchUsers(req, res) {
  try {
    const userId = req.user.user_id;
    const { q } = req.query;

    if (!q || q.trim().length < 1) {
      return res.json([]);
    }

    const searchTerm = `%${escapeLike(q.trim().toLowerCase())}%`;

    const result = await query(
      `
      SELECT
        u.user_id,
        u.username,
        u.display_name,
        u.first_name,
        u.last_name,
        u.profile_image_url,
        COALESCE(u.is_verified, FALSE) as is_verified,
        COALESCE(u.subscription_tier, 'free') as subscription_tier,
        EXISTS(SELECT 1 FROM user_followers uf WHERE uf.follower_id = $1 AND uf.following_id = u.user_id) as is_following
      FROM users u
      WHERE u.user_id != $1
        AND u.is_active = TRUE
        AND u.deleted_at IS NULL
        AND (
          LOWER(u.first_name) LIKE $2
          OR LOWER(u.last_name) LIKE $2
          OR LOWER(u.username) LIKE $2
          OR LOWER(CONCAT(u.first_name, ' ', u.last_name)) LIKE $2
          OR LOWER(COALESCE(u.display_name, '')) LIKE $2
        )
      ORDER BY
        CASE WHEN LOWER(u.first_name) LIKE $2 THEN 0 ELSE 1 END,
        u.first_name
      LIMIT 20
      `,
      [userId, searchTerm]
    );

    const users = result.rows.map((row) => ({
      id: row.user_id,
      name: row.display_name || [row.first_name, row.last_name].filter(Boolean).join(" ") || row.username,
      avatar: row.profile_image_url,
      isVerified: row.is_verified,
      isPremium: row.subscription_tier === 'premium',
      subscription_tier: row.subscription_tier || 'free',
      isFollowing: row.is_following,
    }));

    return res.json(users);
  } catch (err) {
    console.error("Search users error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
}

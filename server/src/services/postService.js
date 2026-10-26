import pool from "../../db.js";
import { enqueueRecipeVectorSync } from "./recipeVectorQueue.js";

const normalizeInstructionText = (value) =>
  String(value ?? "")
    .trim()
    .split(/\r?\n+/)
    .map((line) =>
      line
        .replace(/^\s*(?:step\s*)?\d+[\.\)]\s*/i, "")
        .replace(/^\s*[-*•]\s*/, "")
        .trim()
    )
    .filter(Boolean);

const normalizeInstructionsArray = (instructions) => {
  const values = Array.isArray(instructions)
    ? instructions
    : (instructions ? [instructions] : []);

  return values.flatMap((item) =>
    normalizeInstructionText(
      typeof item === "string"
        ? item
        : item?.text ?? item?.step ?? item?.instruction ?? item
    )
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// TASK A — Atomic Post Creation (status: 'pending')
// ─────────────────────────────────────────────────────────────────────────────
export async function createPost({
  user_id,
  title,
  description,
  image_url,
  video_url,
  post_type,      // 'recipe' | 'standard'
  visibility,
  tags,
  // Recipe-specific
  cuisine,
  cooking_time,
  servings,
  meal_type,
  course_type,
  food_category,
  allergens,
  dietary_tags,
  ingredients,    // [{ name, qty, unit }]
  instructions,   // string[]
  step_images,    // string[]
  substitutions,  // string[]
}) {
  // Transform data before acquiring a connection — keeps transaction as short as possible
  const ingredientsArr = Array.isArray(ingredients) ? ingredients : [];
  const cleanIngredients = ingredientsArr.map(({ substitutions: _subs, ...rest }) => rest);
  const substitutionsData = ingredientsArr
    .filter(ing => ing && Array.isArray(ing.substitutions) && ing.substitutions.some(s => s && s.trim()))
    .map(ing => ({ name: ing.name, substitutions: ing.substitutions.filter(s => s && s.trim()) }));
  const instructionsArr = normalizeInstructionsArray(instructions);
  const safeTitle =
    post_type === "recipe"
      ? String(title ?? description ?? "").trim() || "Untitled Recipe"
      : (title ?? null);

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    // Insert into posts
    const postResult = await client.query(
      `INSERT INTO posts (
        user_id, title, description, image_url, video_url,
        post_type, visibility, tags, ingredients, instructions, step_images,
        cuisine, cooking_time, servings,
        meal_type, course_type, food_category, allergens, dietary_tags,
        substitutions, status, edit_attempts, created_at
      ) VALUES (
        $1, $2, $3, $4, $5,
        $6, $7, $8::TEXT[], $9::jsonb, $10::TEXT[], $11::TEXT[],
        $12, $13, $14,
        $15::jsonb, $16::jsonb, $17::jsonb, $18::jsonb, $19::jsonb,
        $20::jsonb, 'pending', 0, NOW()
      ) RETURNING id, user_id, post_type, title, created_at`,
      [
        user_id,
        safeTitle,
        description  || null,
        image_url    || null,
        video_url    || null,
        post_type    || 'standard',
        visibility   || 'public',
        Array.isArray(tags) ? tags : [],
        JSON.stringify(cleanIngredients),
        instructionsArr,
        Array.isArray(step_images) ? step_images : [],
        cuisine      || null,
        cooking_time != null ? Number(cooking_time) : null,
        servings     != null ? Number(servings)     : null,
        JSON.stringify(meal_type     ?? []),
        JSON.stringify(course_type   ?? []),
        JSON.stringify(food_category ?? []),
        JSON.stringify(allergens     ?? []),
        JSON.stringify(dietary_tags  ?? []),
        JSON.stringify(substitutionsData),
      ]
    );

    // Step 2: Capture post id
    const post_id = postResult.rows[0].id;

    await client.query("COMMIT");
    return {
      success: true,
      post_id,
      user_id,
      post_type: post_type || "standard",
      title: safeTitle,
      created_at: postResult.rows[0].created_at,
    };

  } catch (err) {
    await client.query("ROLLBACK");
    console.error("[createPost] Transaction rolled back:", err.message, err.detail ?? "", err.hint ?? "");
    throw new Error(err.message);
  } finally {
    client.release();
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// TASK B — Resubmit After Rejection (user's one edit chance)
// ─────────────────────────────────────────────────────────────────────────────
export async function resubmitPost({
  post_id,
  user_id,
  title,
  description,
  image_url,
  video_url,
  cuisine,
  cooking_time,
  servings,
  meal_type,
  course_type,
  food_category,
  allergens,
  dietary_tags,
  ingredients,
  instructions,
  step_images,    // string[] (one per step) or null to keep the saved ones
  substitutions,
}) {
  // Transform data before touching the DB — no connection held during CPU work
  const ingredientsArr = Array.isArray(ingredients) ? ingredients : [];
  const cleanIngredients = ingredientsArr.map(({ substitutions: _subs, ...rest }) => rest);
  const substitutionsData = ingredientsArr
    .filter(ing => ing && Array.isArray(ing.substitutions) && ing.substitutions.some(s => s && s.trim()))
    .map(ing => ({ name: ing.name, substitutions: ing.substitutions.filter(s => s && s.trim()) }));
  const instructionsArr = normalizeInstructionsArray(instructions);
  const safeTitle = String(title ?? description ?? "").trim() || "Untitled Recipe";

  // Single atomic UPDATE — validates auth, status, and edit_attempts in the WHERE clause.
  // If rowCount === 0 the post either doesn't exist, belongs to another user,
  // isn't in revision state, has no revision signal, or has already been resubmitted.
  const result = await pool.query(
    `UPDATE posts SET
      title        = $1,
      description  = $2,
      image_url    = $3,
      video_url    = $4,
      cuisine      = $5,
      cooking_time = $6,
      servings     = $7,
      meal_type    = $8::jsonb,
      course_type  = $9::jsonb,
      food_category = $10::jsonb,
      allergens    = $11::jsonb,
      dietary_tags = $12::jsonb,
      ingredients  = $13::jsonb,
      instructions = $14::TEXT[],
      substitutions    = $15::jsonb,
      step_images      = COALESCE($18::TEXT[], step_images),
      status           = 'pending',
      rejection_reason = NULL,
      admin_remarks    = NULL,
      edit_attempts    = edit_attempts + 1,
      updated_at       = NOW()
    WHERE id = $16
      AND user_id = $17
      AND LOWER(status) = 'revision'
      AND edit_attempts < 1
      AND (rejection_reason IS NOT NULL OR admin_remarks IS NOT NULL)
    RETURNING id, post_type`,
    [
      safeTitle,
      description  || null,
      image_url    || null,
      video_url    || null,
      cuisine      || null,
      cooking_time != null ? Number(cooking_time) : null,
      servings     != null ? Number(servings)     : null,
      JSON.stringify(meal_type     ?? []),
      JSON.stringify(course_type   ?? []),
      JSON.stringify(food_category ?? []),
      JSON.stringify(allergens     ?? []),
      JSON.stringify(dietary_tags  ?? []),
      JSON.stringify(cleanIngredients),
      instructionsArr,
      JSON.stringify(substitutionsData),
      post_id,
      user_id,
      Array.isArray(step_images) ? step_images : null,
    ]
  );

  if (result.rowCount === 0) {
    throw new Error("Post not found, not authorized, or cannot be resubmitted.");
  }

  return {
    success: true,
    post_id,
    user_id,
    post_type: result.rows[0].post_type || "standard",
    title: safeTitle,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// TASK C — Admin Approve (synchronized, atomic)
// ─────────────────────────────────────────────────────────────────────────────
export async function approvePost(post_id) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const postResult = await client.query(
      `UPDATE posts
       SET status = 'approved', rejection_reason = NULL, reviewed_at = NOW()
       WHERE id = $1 AND LOWER(status) IN ('pending', 'resubmitted')
      RETURNING id, user_id, post_type, title, description, image_url, cuisine,
                 cooking_time, servings, ingredients, instructions,
                 meal_type, course_type, food_category, allergens, dietary_tags,
                 substitutions, reviewed_at`,
      [post_id]
    );

    if (postResult.rowCount === 0) {
      throw new Error("Post not found or not in a reviewable state.");
    }

    const post = postResult.rows[0];

    // Insert into recipes table only upon approval
    if (post.post_type === "recipe") {
      const recipeResult = await client.query(
        `INSERT INTO recipes (
          recipe_id, user_post_id, title,
          food_image, cuisine, cooking_time, servings,
          ingredients, instructions,
          meal_type, course_type, food_category,
          allergens, dietary_tags, substitutions,
          source, status, reviewed_at, created_at
        ) VALUES (
          gen_random_uuid(), $1, $2,
          $3, $4, $5, $6,
          $7::jsonb, $8::TEXT[],
          $9::jsonb, $10::jsonb, $11::jsonb,
          $12::jsonb, $13::jsonb, $14::jsonb,
          'user', 'approved', NOW(), NOW()
        )
        ON CONFLICT (user_post_id) WHERE user_post_id IS NOT NULL DO UPDATE SET
          title         = EXCLUDED.title,
          food_image    = EXCLUDED.food_image,
          cuisine       = EXCLUDED.cuisine,
          cooking_time  = EXCLUDED.cooking_time,
          servings      = EXCLUDED.servings,
          ingredients   = EXCLUDED.ingredients,
          instructions  = EXCLUDED.instructions,
          meal_type     = EXCLUDED.meal_type,
          course_type   = EXCLUDED.course_type,
          food_category = EXCLUDED.food_category,
          allergens     = EXCLUDED.allergens,
          dietary_tags  = EXCLUDED.dietary_tags,
          substitutions = EXCLUDED.substitutions,
          status        = 'approved',
          reviewed_at   = NOW()
        RETURNING recipe_id`,
        [
          post.id,
          post.title || post.description || "Untitled Recipe",
          post.image_url    || null,
          post.cuisine      || null,
          post.cooking_time != null ? String(post.cooking_time) : null,
          post.servings     != null ? Number(post.servings)     : null,
          JSON.stringify(post.ingredients   ?? []),
          normalizeInstructionsArray(post.instructions),
          JSON.stringify(post.meal_type     ?? []),
          JSON.stringify(post.course_type   ?? []),
          JSON.stringify(post.food_category ?? []),
          JSON.stringify(post.allergens     ?? []),
          JSON.stringify(post.dietary_tags  ?? []),
          JSON.stringify(post.substitutions ?? []),
        ]
      );
      await enqueueRecipeVectorSync(recipeResult.rows[0].recipe_id, client);
    }

    await client.query("COMMIT");
    return {
      success: true,
      post_id,
      user_id: post.user_id,
      post_type: post.post_type || "standard",
      title: post.title || post.description || null,
      current_status: "approved",
      reviewed_at: post.reviewed_at,
    };

  } catch (err) {
    await client.query("ROLLBACK");
    console.error("[approvePost] Transaction rolled back:", err.message);
    throw new Error(err.message);
  } finally {
    client.release();
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// TASK D — Admin Reject (permanent, no edit chance)
// ─────────────────────────────────────────────────────────────────────────────
export async function rejectPost(post_id, rejection_reason) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    // Ensure archived_posts table exists
    await client.query(`
      CREATE TABLE IF NOT EXISTS archived_posts (
        id UUID PRIMARY KEY,
        user_id UUID NOT NULL,
        post_type TEXT,
        title TEXT,
        description TEXT,
        image_url TEXT,
        video_url TEXT,
        status TEXT NOT NULL,
        rejection_reason TEXT,
        archived_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);

    const check = await client.query(
      `SELECT id, user_id, post_type, title, description, image_url, video_url FROM posts WHERE id = $1 AND LOWER(status) = 'pending'`,
      [post_id]
    );

    if (check.rowCount === 0) {
      throw new Error("Post not found or not in a reviewable state.");
    }

    const post = check.rows[0];
    const reason = rejection_reason || "Your post did not meet our community guidelines.";

    // Archive the post before marking rejected
    await client.query(
      `INSERT INTO archived_posts (id, user_id, post_type, title, description, image_url, video_url, status, rejection_reason)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'rejected', $8)
       ON CONFLICT (id) DO UPDATE SET status = 'rejected', rejection_reason = $8, archived_at = NOW()`,
      [post.id, post.user_id, post.post_type, post.title, post.description, post.image_url, post.video_url, reason]
    );

    // edit_attempts = 1 marks this as permanently rejected — user cannot resubmit
    await client.query(
      `UPDATE posts
       SET status = 'rejected', rejection_reason = $1, admin_remarks = $1,
           edit_attempts = 1, reviewed_at = NOW()
       WHERE id = $2
       RETURNING reviewed_at`,
      [reason, post_id]
    );

    await client.query("COMMIT");
    return {
      success: true,
      post_id,
      user_id: check.rows[0].user_id,
      post_type: check.rows[0].post_type || "standard",
      title: check.rows[0].title || null,
      current_status: "rejected",
      admin_remarks: rejection_reason || "Your post did not meet our community guidelines.",
    };

  } catch (err) {
    await client.query("ROLLBACK");
    console.error("[rejectPost] Transaction rolled back:", err.message);
    throw new Error(err.message);
  } finally {
    client.release();
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// TASK E — Admin Needs Revision (user gets one edit chance)
//   Status stays 'pending' — rejection_reason signals the user to edit.
// ─────────────────────────────────────────────────────────────────────────────
export async function needsRevisionPost(post_id, revision_reason) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const check = await client.query(
      `SELECT id, edit_attempts, user_id, post_type, title FROM posts
       WHERE id = $1 AND LOWER(status) = 'pending'
         AND rejection_reason IS NULL AND admin_remarks IS NULL`,
      [post_id]
    );

    if (check.rowCount === 0) {
      throw new Error("Post not found or not in a reviewable state.");
    }

    if (check.rows[0].edit_attempts >= 1) {
      throw new Error("This post has already been given a revision chance.");
    }

    const reason = revision_reason || "Please revise your post before resubmitting.";
    await client.query(
      `UPDATE posts
       SET status = 'revision', rejection_reason = $1, admin_remarks = $1, reviewed_at = NOW()
       WHERE id = $2`,
      [reason, post_id]
    );

    await client.query("COMMIT");
    return {
      success: true,
      post_id,
      user_id: check.rows[0].user_id,
      post_type: check.rows[0].post_type || "standard",
      title: check.rows[0].title || null,
      current_status: "revision",
      admin_remarks: reason,
    };

  } catch (err) {
    await client.query("ROLLBACK");
    console.error("[needsRevisionPost] Transaction rolled back:", err.message);
    throw new Error(err.message);
  } finally {
    client.release();
  }
}

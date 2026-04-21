import pool from "../../db.js";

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
  substitutions,  // string[]
}) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    // Separate substitutions from ingredients — store each in its own column
    const ingredientsArr = Array.isArray(ingredients) ? ingredients : [];
    const cleanIngredients = ingredientsArr.map(({ substitutions: _subs, ...rest }) => rest);
    const substitutionsData = ingredientsArr
      .filter(ing => ing && Array.isArray(ing.substitutions) && ing.substitutions.some(s => s && s.trim()))
      .map(ing => ({ name: ing.name, substitutions: ing.substitutions.filter(s => s && s.trim()) }));

    // Step 1: Insert into posts
    const postResult = await client.query(
      `INSERT INTO posts (
        user_id, title, description, image_url, video_url,
        post_type, visibility, tags, ingredients, instructions,
        cuisine, cooking_time, servings,
        meal_type, course_type, food_category, allergens, dietary_tags,
        substitutions, status, edit_attempts, created_at
      ) VALUES (
        $1, $2, $3, $4, $5,
        $6, $7, $8::TEXT[], $9::jsonb, $10::jsonb,
        $11, $12, $13,
        $14::jsonb, $15::jsonb, $16::jsonb, $17::jsonb, $18::jsonb,
        $19::jsonb, 'pending', 0, NOW()
      ) RETURNING id`,
      [
        user_id,
        title        || null,
        description  || null,
        image_url    || null,
        video_url    || null,
        post_type    || 'standard',
        visibility   || 'public',
        Array.isArray(tags) ? tags : [],
        JSON.stringify(cleanIngredients),
        JSON.stringify(Array.isArray(instructions) ? instructions : []),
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
    return { success: true, post_id };

  } catch (err) {
    await client.query("ROLLBACK");
    console.error("[createPost] Transaction rolled back:", err.message);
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
  substitutions,
}) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    // Verify post belongs to user and is in a rejectable state
    const check = await client.query(
      `SELECT id, post_type, status, edit_attempts
       FROM posts WHERE id = $1 AND user_id = $2`,
      [post_id, user_id]
    );

    if (check.rowCount === 0) {
      throw new Error("Post not found or not authorized.");
    }

    const post = check.rows[0];

    if (post.status?.toLowerCase() !== "rejected") {
      throw new Error("Only rejected posts can be resubmitted.");
    }
    if (post.edit_attempts >= 1) {
      throw new Error("You have already used your one edit chance for this post.");
    }

    // Separate substitutions from ingredients — store each in its own column
    const ingredientsArr = Array.isArray(ingredients) ? ingredients : [];
    const cleanIngredients = ingredientsArr.map(({ substitutions: _subs, ...rest }) => rest);
    const substitutionsData = ingredientsArr
      .filter(ing => ing && Array.isArray(ing.substitutions) && ing.substitutions.some(s => s && s.trim()))
      .map(ing => ({ name: ing.name, substitutions: ing.substitutions.filter(s => s && s.trim()) }));

    // Update post: clear rejection, set resubmitted, increment edit_attempts
    await client.query(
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
        instructions = $14::jsonb,
        substitutions    = $15::jsonb,
        status           = 'resubmitted',
        rejection_reason = NULL,
        edit_attempts    = edit_attempts + 1,
        updated_at       = NOW()
      WHERE id = $16`,
      [
        title        || null,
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
        JSON.stringify(Array.isArray(instructions) ? instructions : []),
        JSON.stringify(substitutionsData),
        post_id,
      ]
    );

    await client.query("COMMIT");
    return { success: true, post_id };

  } catch (err) {
    await client.query("ROLLBACK");
    console.error("[resubmitPost] Transaction rolled back:", err.message);
    throw new Error(err.message);
  } finally {
    client.release();
  }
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
       RETURNING id, post_type, title, description, image_url, cuisine,
                 cooking_time, servings, ingredients, instructions,
                 meal_type, course_type, food_category, allergens, dietary_tags,
                 substitutions`,
      [post_id]
    );

    if (postResult.rowCount === 0) {
      throw new Error("Post not found or not in a reviewable state.");
    }

    const post = postResult.rows[0];

    // Insert into recipes table only upon approval
    if (post.post_type === "recipe") {
      await client.query(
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
        ON CONFLICT (user_post_id) DO UPDATE SET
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
          reviewed_at   = NOW()`,
        [
          post.id,
          post.title || post.description || "Untitled Recipe",
          post.image_url    || null,
          post.cuisine      || null,
          post.cooking_time != null ? String(post.cooking_time) : null,
          post.servings     != null ? Number(post.servings)     : null,
          JSON.stringify(post.ingredients   ?? []),
          Array.isArray(post.instructions) ? post.instructions : null,
          JSON.stringify(post.meal_type     ?? []),
          JSON.stringify(post.course_type   ?? []),
          JSON.stringify(post.food_category ?? []),
          JSON.stringify(post.allergens     ?? []),
          JSON.stringify(post.dietary_tags  ?? []),
          JSON.stringify(post.substitutions ?? []),
        ]
      );
    }

    await client.query("COMMIT");
    return { success: true, post_id };

  } catch (err) {
    await client.query("ROLLBACK");
    console.error("[approvePost] Transaction rolled back:", err.message);
    throw new Error(err.message);
  } finally {
    client.release();
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// TASK D — Admin Reject (synchronized, atomic)
//   - First rejection  → status: 'rejected'         (user gets 1 edit chance)
//   - Second rejection → status: 'permanently_rejected' (no more chances)
// ─────────────────────────────────────────────────────────────────────────────
export async function rejectPost(post_id, rejection_reason) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    // Check current state to determine final status
    const check = await client.query(
      `SELECT id, post_type, status, edit_attempts
       FROM posts WHERE id = $1 AND LOWER(status) IN ('pending', 'resubmitted')`,
      [post_id]
    );

    if (check.rowCount === 0) {
      throw new Error("Post not found or not in a reviewable state.");
    }

    const post = check.rows[0];

    // If user already used their edit chance (edit_attempts >= 1) → permanently reject
    const finalStatus = post.edit_attempts >= 1
      ? "permanently_rejected"
      : "rejected";

    await client.query(
      `UPDATE posts
       SET status = $1, rejection_reason = $2, reviewed_at = NOW()
       WHERE id = $3`,
      [finalStatus, rejection_reason || "Your post did not meet our community guidelines.", post_id]
    );

    await client.query("COMMIT");
    return { success: true, post_id, final_status: finalStatus };

  } catch (err) {
    await client.query("ROLLBACK");
    console.error("[rejectPost] Transaction rolled back:", err.message);
    throw new Error(err.message);
  } finally {
    client.release();
  }
}

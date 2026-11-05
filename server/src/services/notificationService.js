import { query } from "../../db.js";

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";

export const NotificationType = Object.freeze({
  REPORT_SENT: "REPORT_SENT",
  REPORT_ACTION: "REPORT_ACTION",
  SYSTEM_INFO: "SYSTEM_INFO",
  POST_UNDER_REVIEW: "POST_UNDER_REVIEW",
  POST_ACCEPTED: "POST_ACCEPTED",
  POST_REJECTED: "POST_REJECTED",
  POST_NEEDS_REVISION: "POST_NEEDS_REVISION",
  LIKE_POST: "LIKE_POST",
  COMMENT_POST: "COMMENT_POST",
  COMMENT_REPLY: "COMMENT_REPLY",
  COMMENT_LIKE: "COMMENT_LIKE",
  FOLLOW_REQUEST: "FOLLOW_REQUEST",
  FOLLOW_NEW: "FOLLOW_NEW",
  FOLLOW_SUCCESS: "FOLLOW_SUCCESS",
  MEAL_REMINDER: "MEAL_REMINDER",
  SUBSCRIPTION_DUE: "SUBSCRIPTION_DUE",
  HELP_REPLY: "HELP_REPLY",
  DELETION_UPDATE: "DELETION_UPDATE",
  ADMIN_ACTION: "ADMIN_ACTION",
});

const TYPE_ALIASES = Object.freeze({
  follow_request: "FOLLOW_REQUEST",
  follow_new: "FOLLOW_NEW",
  follow_accept: "FOLLOW_SUCCESS",
  like: "LIKE_POST",
  post_like: "LIKE_POST",
  comment: "COMMENT_POST",
  post_comment: "COMMENT_POST",
  comment_reply: "COMMENT_REPLY",
  comment_like: "COMMENT_LIKE",
  report_reviewing: "POST_UNDER_REVIEW",
  post_hidden: "POST_REJECTED",
  system: "SYSTEM_INFO",
  system_announcement: "SYSTEM_INFO",
  account_deletion_update: "DELETION_UPDATE",
  help_center_update: "HELP_REPLY",
  subscription_due: "SUBSCRIPTION_DUE",
  meal_plan_today: "MEAL_REMINDER",
  meal_prep_reminder: "MEAL_REMINDER",
  meal_schedule: "MEAL_REMINDER",
});

function canonicalType(type) {
  return TYPE_ALIASES[type] ?? type;
}

export function notificationCategory(type) {
  const t = canonicalType(type);
  switch (t) {
    case NotificationType.LIKE_POST:
    case NotificationType.COMMENT_POST:
    case NotificationType.COMMENT_REPLY:
    case NotificationType.COMMENT_LIKE:
    case NotificationType.FOLLOW_REQUEST:
    case NotificationType.FOLLOW_NEW:
    case NotificationType.FOLLOW_SUCCESS:
      return "social";
    case NotificationType.REPORT_SENT:
    case NotificationType.REPORT_ACTION:
    case NotificationType.SYSTEM_INFO:
    case NotificationType.POST_UNDER_REVIEW:
    case NotificationType.POST_ACCEPTED:
    case NotificationType.POST_REJECTED:
    case NotificationType.POST_NEEDS_REVISION:
      return "system";
    case NotificationType.MEAL_REMINDER:
      return "meal";
    case NotificationType.SUBSCRIPTION_DUE:
    case NotificationType.HELP_REPLY:
    case NotificationType.DELETION_UPDATE:
    case NotificationType.ADMIN_ACTION:
      return "account";
    default:
      return "system";
  }
}

export async function createNotification({
  userId,
  type: rawType,
  title,
  message,
  data = {},
  senderId = null,
  category,
}) {
  const type = canonicalType(rawType);
  if (category === undefined) category = notificationCategory(type);
  if (!userId || !type) return null;

  const dedupeClauses = [];
  const dedupeParams = [userId, type];

  if (senderId) {
    dedupeParams.push(senderId);
    dedupeClauses.push(`sender_id = $${dedupeParams.length}`);
  }

  for (const key of ["post_id", "comment_id", "meal_item_id", "ticket_id", "report_id", "follower_id"]) {
    if (data?.[key]) {
      dedupeParams.push(String(data[key]));
      dedupeClauses.push(`data->>'${key}' = $${dedupeParams.length}`);
    }
  }

  if (dedupeClauses.length > 0) {
    const existing = await query(
      `SELECT notification_id
       FROM notifications
       WHERE user_id = $1 AND type = $2 AND ${dedupeClauses.join(" AND ")}
       LIMIT 1`,
      dedupeParams,
    );

    if (existing.rowCount > 0) {
      const existingNotification = existing.rows[0];
      // Re-alert as unread (and resend the push) without touching created_at
      // — that must stay anchored to when the notification was first
      // created, or grouping/relative-time ("Today" vs "Earlier", "32m")
      // breaks for anything that gets re-triggered (e.g. tapping "Follow"
      // again on an already-pending request).
      await query(
        `UPDATE notifications
         SET title = $2,
             message = $3,
             data = $4::jsonb,
             sender_id = $5,
             category = $6,
             is_read = FALSE,
             read_at = NULL
         WHERE notification_id = $1`,
        [
          existingNotification.notification_id,
          title || null,
          message || null,
          JSON.stringify(data || {}),
          senderId,
          category,
        ],
      );
      await sendPushNotification({
        userId,
        title,
        message,
        data: { ...(data || {}), notification_id: existingNotification.notification_id, type },
      });
      return existingNotification;
    }
  }

  let result;
  try {
    result = await query(
      `INSERT INTO notifications (user_id, type, category, title, message, sender_id, data, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, NOW())
       RETURNING notification_id`,
      [
        userId,
        type,
        category,
        title || null,
        message || null,
        senderId,
        JSON.stringify(data || {}),
      ],
    );
  } catch (err) {
    console.error(`[createNotification] INSERT failed — userId=${userId} type=${type} senderId=${senderId}:`, err.message);
    return null;
  }

  const notification = result.rows[0] || null;
  if (notification) {
    await sendPushNotification({
      userId,
      title,
      message,
      data: { ...(data || {}), notification_id: notification.notification_id, type },
    });
  }

  return notification;
}

export async function sendPushNotification({ userId, title, message, data = {} }) {
  if (!userId || !title || !message) return;

  try {
    const tokenResult = await query(
      `SELECT expo_push_token
       FROM user_push_tokens
       WHERE user_id = $1 AND is_active = TRUE`,
      [userId],
    );

    const tokens = tokenResult.rows
      .map((row) => row.expo_push_token)
      .filter((token) => typeof token === "string" && token.startsWith("ExponentPushToken["));
    if (tokens.length === 0) return;

    // The red number on the app icon = unread notifications (like Facebook).
    const unread = await query(
      `SELECT COUNT(*)::int AS count FROM notifications WHERE user_id = $1 AND is_read = FALSE`,
      [userId],
    ).catch(() => null);
    const badge = unread?.rows?.[0]?.count;

    const messages = tokens.map((token) => ({
      to: token,
      sound: "default",
      title,
      body: message,
      data,
      priority: "high",
      channelId: "default",
      ...(Number.isInteger(badge) ? { badge } : {}),
    }));

    const response = await fetch(EXPO_PUSH_URL, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Accept-Encoding": "gzip, deflate",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(messages),
    });

    if (!response.ok) {
      console.error("Expo push send failed:", response.status, await response.text());
    }
  } catch (err) {
    console.error("Push notification error:", err.message);
  }
}

export function formatPhilippineTimestamp(dateValue) {
  const date = dateValue ? new Date(dateValue) : new Date();

  try {
    return new Intl.DateTimeFormat("en-US", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Asia/Manila",
    }).format(date);
  } catch {
    return date.toLocaleString();
  }
}

function buildPostModerationPayload({
  currentStatus,
  adminRemarks,
  submittedAt,
}) {
  const normalizedStatus = String(currentStatus || "").toLowerCase();
  const timestamp = formatPhilippineTimestamp(submittedAt);

  switch (normalizedStatus) {
    case "pending":
      return {
        type: NotificationType.POST_UNDER_REVIEW,
        title: "Post Under Review",
        message: `Under Review: Wait for the admin to review your post. ${timestamp}`,
      };
    case "approved":
      return {
        type: NotificationType.POST_ACCEPTED,
        title: "Post Accepted",
        message: `Accepted: Your post was accepted! It is now visible to the community. Reviewed at ${timestamp}.`,
      };
    case "rejected":
      return {
        type: NotificationType.POST_REJECTED,
        title: "Post Rejected",
        message: `Rejected: Your post was rejected due to community guidelines. Reviewed at ${timestamp}.`,
      };
    case "revision":
      return {
        type: NotificationType.POST_NEEDS_REVISION,
        title: "Post Needs Revision",
        message: `Needs Revision: Your post needs revision. Admin remarks: ${adminRemarks?.trim() || "No remarks provided."} Reviewed at ${timestamp}.`,
      };
    default:
      return null;
  }
}

export async function createPostModerationNotification({
  userId,
  postId,
  currentStatus,
  adminRemarks = null,
  postType = "standard",
  submittedAt = null,
  postTitle = null,
}) {
  const payload = buildPostModerationPayload({
    currentStatus,
    adminRemarks,
    submittedAt,
  });

  if (!payload || !userId || !postId) return null;

  const data = {
    post_id: postId,
    current_status: String(currentStatus || "").toLowerCase(),
    post_type: postType || "standard",
  };

  if (postTitle) {
    data.post_title = postTitle;
  }

  if (adminRemarks) {
    data.admin_remarks = adminRemarks;
  }

  if (submittedAt) {
    data.submitted_at = submittedAt;
  }

  const existing = await query(
    `SELECT notification_id
     FROM notifications
     WHERE user_id = $1
       AND type = $2
       AND data->>'post_id' = $3
     LIMIT 1`,
    [userId, payload.type, String(postId)],
  );

  if (existing.rowCount > 0) {
    const notificationId = existing.rows[0].notification_id;
    // Same as above — leave created_at alone so re-triggering a status
    // notification doesn't corrupt its place in the timeline.
    await query(
      `UPDATE notifications
       SET title = $2,
           message = $3,
           category = $4,
           data = $5::jsonb,
           is_read = FALSE,
           read_at = NULL
       WHERE notification_id = $1`,
      [
        notificationId,
        payload.title,
        payload.message,
        notificationCategory(payload.type),
        JSON.stringify(data),
      ],
    );
    await sendPushNotification({
      userId,
      title: payload.title,
      message: payload.message,
      data: { ...data, notification_id: notificationId, type: payload.type },
    });
    return { notification_id: notificationId, type: payload.type };
  }

  const result = await query(
    `INSERT INTO notifications (user_id, type, category, title, message, data, created_at)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, NOW())
     RETURNING notification_id`,
    [
      userId,
      payload.type,
      notificationCategory(payload.type),
      payload.title,
      payload.message,
      JSON.stringify(data),
    ],
  );

  const notification = result.rows[0] || null;
  if (notification) {
    await sendPushNotification({
      userId,
      title: payload.title,
      message: payload.message,
      data: { ...data, notification_id: notification.notification_id, type: payload.type },
    });
  }
  return notification;
}

export async function broadcastSystemInfo({ title, message, data = {} }) {
  const result = await query(
    `INSERT INTO notifications (user_id, type, category, title, message, data)
     SELECT user_id, $1, 'system', $2, $3, $4::jsonb
     FROM users
     WHERE deleted_at IS NULL
     RETURNING notification_id, user_id`,
    [
      NotificationType.SYSTEM_INFO,
      title || "Update from HAIN Devs",
      message,
      JSON.stringify(data || {}),
    ],
  );

  // Send push to each user in the background — fire-and-forget, don't block the response
  for (const row of result.rows) {
    sendPushNotification({
      userId: row.user_id,
      title: title || "Update from HAIN Devs",
      message,
      data: { ...data, notification_id: row.notification_id, type: NotificationType.SYSTEM_INFO },
    }).catch((err) => console.error("Broadcast push error for user", row.user_id, err.message));
  }

  return result.rowCount || 0;
}

export async function ensureMealReminderNotifications(userId) {
  try {
    await query(
      `INSERT INTO notifications (user_id, type, category, title, message, data)
       SELECT
         mpg.user_id,
         $2::varchar,
         'meal',
         'Meal Schedule Reminder',
         'Time to cook your scheduled ' || COALESCE(r.title, mpi.meal_type, 'meal') || '!',
         jsonb_build_object(
           'meal_item_id', mpi.meal_item_id,
           'group_id', mpg.group_id,
           'recipe_id', mpi.recipe_id,
           'scheduled_date', mpi.scheduled_date,
           'meal_type', mpi.meal_type
         )
       FROM meal_plan_items mpi
       JOIN meal_plan_groups mpg ON mpg.group_id = mpi.group_id
       LEFT JOIN recipes r ON r.recipe_id = mpi.recipe_id
       WHERE mpg.user_id = $1
         AND COALESCE(mpg.is_active, TRUE) = TRUE
         AND COALESCE(mpi.is_completed, FALSE) = FALSE
         AND mpi.scheduled_date::date = CURRENT_DATE
         AND NOT EXISTS (
           SELECT 1 FROM notifications n
           WHERE n.user_id = mpg.user_id
             AND n.type = $2::varchar
             AND n.data->>'meal_item_id' = mpi.meal_item_id::text
         )`,
      [userId, NotificationType.MEAL_REMINDER],
    );
  } catch (err) {
    console.error("Meal reminder notification sync error:", err.message);
  }
}

// ─── One-time startup backfill ────────────────────────────────────────────────
// Re-stamps all old notification message timestamps to Philippine time (Asia/Manila).
// Idempotent — safe to run on every server start.
(async () => {
  const PH_TIME = `TO_CHAR(created_at AT TIME ZONE 'Asia/Manila', 'Mon DD, YYYY HH12:MI AM')`;

  try {
    // Post moderation — regenerate full message from stored data + PH timestamp
    await query(`
      UPDATE notifications
      SET message = CASE type
        WHEN 'POST_UNDER_REVIEW' THEN
          'Under Review: Wait for the admin to review your post. ' || ${PH_TIME}
        WHEN 'POST_ACCEPTED' THEN
          'Accepted: Your post was accepted! It is now visible to the community. Reviewed at ' || ${PH_TIME} || '.'
        WHEN 'POST_REJECTED' THEN
          'Rejected: Your post was rejected due to community guidelines. Reviewed at ' || ${PH_TIME} || '.'
        WHEN 'POST_NEEDS_REVISION' THEN
          'Needs Revision: Your post needs revision. Admin remarks: ' ||
          COALESCE(NULLIF(TRIM(data->>'admin_remarks'), ''), 'No remarks provided.') ||
          ' Reviewed at ' || ${PH_TIME} || '.'
      END
      WHERE type IN ('POST_UNDER_REVIEW', 'POST_ACCEPTED', 'POST_REJECTED', 'POST_NEEDS_REVISION')
    `);

    // Report / system notifications — replace any trailing "Reviewed at <...>" with PH time
    await query(`
      UPDATE notifications
      SET message = REGEXP_REPLACE(
        message,
        'Reviewed at [^.]+\\.',
        'Reviewed at ' || ${PH_TIME} || '.',
        'g'
      )
      WHERE type IN ('REPORT_SENT', 'REPORT_ACTION', 'SYSTEM_INFO')
        AND message LIKE '%Reviewed at%'
    `);

    console.log("[Notifications] Timestamp backfill to Philippine time complete.");
  } catch (err) {
    console.error("[Notifications] Timestamp backfill error:", err.message);
  }
})();

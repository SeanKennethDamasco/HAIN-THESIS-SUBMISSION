import { query } from "../../db.js";

export const NotificationType = Object.freeze({
  REPORT_SENT: "REPORT_SENT",
  REPORT_ACTION: "REPORT_ACTION",
  SYSTEM_INFO: "SYSTEM_INFO",
  LIKE_POST: "LIKE_POST",
  COMMENT_POST: "COMMENT_POST",
  FOLLOW_REQUEST: "FOLLOW_REQUEST",
  FOLLOW_SUCCESS: "FOLLOW_SUCCESS",
  MEAL_REMINDER: "MEAL_REMINDER",
  SUBSCRIPTION_DUE: "SUBSCRIPTION_DUE",
  HELP_REPLY: "HELP_REPLY",
  DELETION_UPDATE: "DELETION_UPDATE",
});

export function notificationCategory(type) {
  switch (type) {
    case NotificationType.LIKE_POST:
    case NotificationType.COMMENT_POST:
    case NotificationType.FOLLOW_REQUEST:
    case NotificationType.FOLLOW_SUCCESS:
      return "social";
    case NotificationType.REPORT_SENT:
    case NotificationType.REPORT_ACTION:
    case NotificationType.SYSTEM_INFO:
      return "system";
    case NotificationType.MEAL_REMINDER:
      return "meal";
    case NotificationType.SUBSCRIPTION_DUE:
    case NotificationType.HELP_REPLY:
    case NotificationType.DELETION_UPDATE:
      return "account";
    default:
      return "system";
  }
}

export async function createNotification({
  userId,
  type,
  title,
  message,
  data = {},
  senderId = null,
  category = notificationCategory(type),
}) {
  if (!userId || !type) return null;

  const dedupeClauses = [];
  const dedupeParams = [userId, type];

  if (senderId) {
    dedupeParams.push(senderId);
    dedupeClauses.push(`sender_id = $${dedupeParams.length}`);
  }

  for (const key of ["post_id", "comment_id", "meal_item_id", "ticket_id", "report_id"]) {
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

    if (existing.rowCount > 0) return existing.rows[0];
  }

  const result = await query(
    `INSERT INTO notifications (user_id, type, category, title, message, sender_id, data)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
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

  return result.rows[0] || null;
}

export async function broadcastSystemInfo({ title, message, data = {} }) {
  const result = await query(
    `INSERT INTO notifications (user_id, type, category, title, message, data)
     SELECT user_id, $1, 'system', $2, $3, $4::jsonb
     FROM users
     WHERE deleted_at IS NULL`,
    [
      NotificationType.SYSTEM_INFO,
      title || "Update from HAIN Devs",
      message,
      JSON.stringify(data || {}),
    ],
  );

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

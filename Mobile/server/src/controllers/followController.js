import { query } from "../../db.js";
import { NotificationType, createNotification, ensureMealReminderNotifications } from "../services/notificationService.js";
import {
  cancelFollowNotificationTimer,
  scheduleFollowNotification,
  clearFollowNotifications,
  formatFollowTimestamp,
  instructionsAsTextArraySql,
  topLevelCommentsCountSql,
} from "./feedHelpers.js";

/**
 * POST /feed/users/:id/block
 */
export const blockUser = async (req, res) => {
  try {
    const blockerId = req.user.user_id;
    const blockedId = req.params.id;

    if (blockerId === blockedId) {
      return res.status(400).json({ error: "Cannot block yourself." });
    }

    await query(
      `UPDATE users SET blocked_users = array_append(blocked_users, $2::uuid) WHERE user_id = $1 AND NOT ($2::uuid = ANY(blocked_users))`,
      [blockerId, blockedId]
    );

    // Remove any follow relationship in both directions
    await query(
      `DELETE FROM user_followers
       WHERE (follower_id = $1 AND following_id = $2)
          OR (follower_id = $2 AND following_id = $1)`,
      [blockerId, blockedId]
    );

    return res.json({ message: "User blocked." });
  } catch (err) {
    console.error("Block user error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
};

/**
 * POST /feed/users/:id/report
 * Report a user. Inserts into reports table.
 */
export const reportUser = async (req, res) => {
  try {
    const reporterId = req.user.user_id;
    const reportedId = req.params.id;
    const { reason, reason_text } = req.body;

    // Validate the reported user exists
    const userResult = await query(
      `SELECT user_id FROM users WHERE user_id = $1 AND is_active = true`,
      [reportedId]
    );

    if (userResult.rows.length === 0) {
      return res.status(404).json({ error: "User not found." });
    }

    const reportResult = await query(
      `INSERT INTO reports (
        report_type,
        target_id,
        target_owner_user_id,
        reporter_user_id,
        reason_category,
        reason_text,
        status
      ) VALUES ('user', $1, $2, $3, $4, $5, 'pending')
       RETURNING report_id`,
      [reportedId, reportedId, reporterId, reason || null, reason_text || null]
    );

    createNotification({
      userId: reporterId,
      type: NotificationType.REPORT_SENT,
      title: "Reviewing your report",
      message: "Reviewing your report. Our team will check it shortly.",
      data: { report_id: reportResult.rows[0]?.report_id, reported_user_id: reportedId },
    }).catch((notifErr) => console.error("User report notification error:", notifErr));

    return res.json({ message: "User reported." });
  } catch (err) {
    if (err.code === "23505") {
      return res.status(409).json({ error: "You have already reported this user and it is still under review." });
    }
    console.error("Report user error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
};

/**
 * GET /feed/users/followers
 */
export const getFollowers = async (req, res) => {
  try {
    const userId = req.user.user_id;
    const result = await query(
      `SELECT
        u.user_id,
        u.username,
        u.display_name,
        u.first_name,
        u.last_name,
        u.profile_image_url,
        COALESCE(u.is_verified, FALSE) as is_verified,
        COALESCE(u.subscription_tier, 'free') as subscription_tier,
        EXISTS(
          SELECT 1 FROM user_followers uf2
          WHERE uf2.follower_id = $1 AND uf2.following_id = u.user_id AND uf2.status = 'accepted'
        ) as is_following_back,
        (u.last_login_at > now() - interval '30 minutes') as is_online
      FROM users u
      JOIN user_followers uf ON uf.follower_id = u.user_id
      WHERE uf.following_id = $1
        AND uf.status = 'accepted'
        AND u.is_active = TRUE
        AND u.deleted_at IS NULL
      ORDER BY uf.created_at DESC`,
      [userId]
    );
    const users = result.rows.map((row) => ({
      id: row.user_id,
      name: row.display_name || [row.first_name, row.last_name].filter(Boolean).join(" ") || row.username,
      username: row.username,
      avatar: row.profile_image_url,
      isVerified: row.is_verified,
      subscription_tier: row.subscription_tier || 'free',
      isFollowingBack: row.is_following_back,
      isOnline: row.is_online === true,
    }));
    return res.json(users);
  } catch (err) {
    console.error("Get followers error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
};

/**
 * GET /feed/users/discover
 * Returns suggested users the current user doesn't follow yet.
 * Priority: mutual followers first, then active users ordered by follower count.
 */
export const discoverUsers = async (req, res) => {
  try {
    const userId = req.user.user_id;
    const limit  = Math.min(parseInt(req.query.limit) || 15, 30);

    const result = await query(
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
        (SELECT status FROM user_followers uf WHERE uf.follower_id = $1 AND uf.following_id = u.user_id) AS follow_status,
        -- Mutual score: how many of this user's followers also follow me
        (
          SELECT COUNT(*) FROM user_followers mf
          WHERE mf.following_id = u.user_id
            AND mf.status = 'accepted'
            AND EXISTS(
              SELECT 1 FROM user_followers mf2
              WHERE mf2.follower_id = mf.follower_id AND mf2.following_id = $1 AND mf2.status = 'accepted'
            )
        ) AS mutual_count,
        -- Follower count as tiebreaker
        (SELECT COUNT(*) FROM user_followers fc WHERE fc.following_id = u.user_id AND fc.status = 'accepted') AS follower_count
      FROM users u
      WHERE u.user_id != $1
        AND u.is_active = TRUE
        AND u.deleted_at IS NULL
        -- Exclude users already followed or with pending request
        AND NOT EXISTS(
          SELECT 1 FROM user_followers uf
          WHERE uf.follower_id = $1 AND uf.following_id = u.user_id
        )
      ORDER BY mutual_count DESC, follower_count DESC, RANDOM()
      LIMIT $2
      `,
      [userId, limit]
    );

    const users = result.rows.map((row) => ({
      id: row.user_id,
      name: row.display_name || [row.first_name, row.last_name].filter(Boolean).join(" ") || row.username,
      username: row.username,
      avatar: row.profile_image_url,
      isVerified: row.is_verified,
      isPremium: row.subscription_tier === 'premium',
      subscription_tier: row.subscription_tier || 'free',
      isFollowing: false,
      followStatus: row.follow_status || 'none',
      mutualCount: parseInt(row.mutual_count) || 0,
    }));

    return res.json(users);
  } catch (err) {
    console.error("Discover users error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
};

/**
 * GET /feed/users/following
 * Get users the current user is following (for stories/status display)
 */
export const getFollowing = async (req, res) => {
  try {
    const userId = req.user.user_id;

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
        TRUE as is_following,
        (u.last_login_at > now() - interval '30 minutes') as is_online
      FROM users u
      JOIN user_followers uf ON uf.following_id = u.user_id
      WHERE uf.follower_id = $1
        AND u.is_active = TRUE
        AND u.deleted_at IS NULL
      ORDER BY RANDOM()
      LIMIT 20
      `,
      [userId]
    );

    const users = result.rows.map((row) => ({
      id: row.user_id,
      name: row.display_name || [row.first_name, row.last_name].filter(Boolean).join(" ") || row.username,
      fullName: row.display_name || [row.first_name, row.last_name].filter(Boolean).join(" ") || row.username,
      avatar: row.profile_image_url,
      isVerified: row.is_verified,
      isPremium: row.subscription_tier === 'premium',
      subscription_tier: row.subscription_tier || 'free',
      isFollowing: true,
      isOnline: row.is_online === true,
    }));

    return res.json(users);
  } catch (err) {
    console.error("Get following users error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
};

/**
 * GET /feed/users/suggested
 * Get users who the current user doesn't follow yet
 */
export const getSuggestedUsers = async (req, res) => {
  try {
    const userId = req.user.user_id;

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
        FALSE as is_following,
        (u.last_login_at > now() - interval '30 minutes') as is_online
      FROM users u
      WHERE u.user_id != $1
        AND u.is_active = TRUE
        AND u.deleted_at IS NULL
        AND NOT EXISTS(SELECT 1 FROM user_followers uf WHERE uf.follower_id = $1 AND uf.following_id = u.user_id)
      ORDER BY u.created_at DESC
      LIMIT 10
      `,
      [userId]
    );

    const users = result.rows.map((row) => ({
      id: row.user_id,
      name: row.display_name || [row.first_name, row.last_name].filter(Boolean).join(" ") || row.username,
      avatar: row.profile_image_url,
      isVerified: row.is_verified,
      isPremium: row.subscription_tier === 'premium',
      subscription_tier: row.subscription_tier || 'free',
      isFollowing: false,
      followStatus: 'none',
      isOnline: row.is_online === true,
    }));

    return res.json(users);
  } catch (err) {
    console.error("Get suggested users error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
};

/**
 * POST /feed/users/:id/follow
 * Sends a follow request (pending until the target user accepts).
 */
export const followUser = async (req, res) => {
  try {
    const followerId = req.user.user_id;
    const followingId = req.params.id;

    console.log(`[FOLLOW] followerId=${followerId} → followingId=${followingId}`);

    if (followerId === followingId) {
      return res.status(400).json({ error: "Cannot follow yourself." });
    }

    const targetUserResult = await query(
      `SELECT user_id FROM users WHERE user_id = $1 AND is_active = TRUE AND deleted_at IS NULL`,
      [followingId]
    );
    if (targetUserResult.rowCount === 0) {
      return res.status(404).json({ error: "User not found." });
    }

    // Get sender's display name for the notification message
    const senderResult = await query(
      `SELECT display_name, profile_image_url FROM users WHERE user_id = $1`,
      [followerId]
    );
    const sender = senderResult.rows[0];
    const senderName = sender?.display_name?.trim() || "Someone";

    // Idempotent — return existing status if already requested/accepted
    const existing = await query(
      `SELECT status FROM user_followers WHERE follower_id = $1 AND following_id = $2`,
      [followerId, followingId]
    );
    if (existing.rowCount > 0) {
      const existingStatus = existing.rows[0].status;
      if (existingStatus === "pending") {
        cancelFollowNotificationTimer(followerId, followingId, NotificationType.FOLLOW_REQUEST);
        scheduleFollowNotification({
          fromUserId: followerId,
          toUserId: followingId,
          type: NotificationType.FOLLOW_REQUEST,
          title: "New Follow Request",
          message: `${senderName} wants to follow you.`,
          senderId: followerId,
          requiredStatus: "pending",
          data: {
            sender_id: followerId,
            sender_name: senderName,
            follower_id: followerId,
            following_id: followingId,
            current_follow_status: "pending",
            request_refreshed_at: new Date().toISOString(),
          },
        });
        return res.json({ status: "pending", refreshed: true });
      }
      console.log(`[FOLLOW] Existing row found with status=${existingStatus}, skipping insert`);
      return res.json({ status: existingStatus });
    }

    await query(
      `INSERT INTO user_followers (follower_id, following_id, status) VALUES ($1, $2, 'pending')`,
      [followerId, followingId]
    );
    console.log(`[FOLLOW] Inserted pending follow request`);

    // A brand-new request (e.g. after an unfollow or a cancelled request):
    // drop any old follow-request notification for this pair so a fresh one
    // is created at the top of their list with Accept / Decline — otherwise
    // the old row is reused and keeps its old date, buried under "Earlier".
    await query(
      `DELETE FROM notifications
       WHERE user_id = $1
         AND type IN ('follow_request', 'FOLLOW_REQUEST')
         AND (data->>'sender_id' = $2 OR data->>'follower_id' = $2)`,
      [followingId, followerId]
    ).catch((err) => console.error("Clear stale follow request notification (non-fatal):", err));

    scheduleFollowNotification({
      fromUserId: followerId,
      toUserId: followingId,
      type: NotificationType.FOLLOW_REQUEST,
      title: "New Follow Request",
      message: `${senderName} wants to follow you.`,
      senderId: followerId,
      requiredStatus: "pending",
      data: {
        sender_id: followerId,
        sender_name: senderName,
        sender_avatar: sender?.profile_image_url || null,
        follower_id: followerId,
        following_id: followingId,
        current_follow_status: "pending",
      },
    });

    return res.json({ status: "pending" });
  } catch (err) {
    console.error("Follow user error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
};

/**
 * POST /feed/users/:id/follow/accept
 * Accept a pending follow request. Called by the recipient.
 */
export const acceptFollow = async (req, res) => {
  try {
    const userId = req.user.user_id;   // recipient (the one accepting)
    const followerId = req.params.id;  // requester

    const followBackResult = await query(
      `SELECT NOT EXISTS(
         SELECT 1
         FROM user_followers
         WHERE follower_id = $1 AND following_id = $2 AND status = 'accepted'
       ) AS follow_back_available`,
      [userId, followerId]
    );
    const followBackAvailable = Boolean(followBackResult.rows[0]?.follow_back_available);

    const followResult = await query(
      `INSERT INTO user_followers (follower_id, following_id, status)
       VALUES ($1, $2, 'accepted')
       ON CONFLICT (follower_id, following_id)
       DO UPDATE SET status = 'accepted'
       RETURNING status`,
      [followerId, userId]
    );

    // Mark the incoming follow_request notification as read
    await query(
      `UPDATE notifications
       SET is_read = TRUE,
           read_at = NOW(),
           data = COALESCE(data, '{}'::jsonb)
                  || jsonb_build_object(
                       'current_follow_status', 'accepted',
                       'follow_back_available', to_jsonb($3::boolean)
                     )
       WHERE user_id = $1 AND type IN ('follow_request', 'FOLLOW_REQUEST')
         AND (data->>'sender_id' = $2 OR data->>'follower_id' = $2)`,
      [userId, followerId, followBackAvailable]
    );

    // Notify the requester that their request was accepted
    const acceptorResult = await query(
      `SELECT display_name, profile_image_url FROM users WHERE user_id = $1`,
      [userId]
    );
    const acceptor = acceptorResult.rows[0];
    if (acceptor) {
      const acceptorName = acceptor.display_name?.trim() || "Someone";
      const acceptedAt = formatFollowTimestamp(new Date());
      scheduleFollowNotification({
        fromUserId: userId,
        toUserId: followerId,
        type: NotificationType.FOLLOW_SUCCESS,
        title: "Follow Request Accepted",
        message: `${acceptorName} accepted your follow request. ${acceptedAt}`,
        senderId: userId,
        requiredStatus: "accepted",
        data: {
          sender_id: userId,
          sender_name: acceptorName,
          sender_avatar: acceptor?.profile_image_url || null,
          follower_id: followerId,
          following_id: userId,
          current_follow_status: "accepted",
        },
      });
    }

    return res.json({
      message: "Follow request accepted.",
      followBackAvailable,
    });
  } catch (err) {
    console.error("Accept follow error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
};

/**
 * DELETE /feed/users/:id/follow/decline
 * Decline a pending follow request. Called by the recipient.
 */
export const declineFollow = async (req, res) => {
  try {
    const userId = req.user.user_id;  // recipient
    const followerId = req.params.id; // requester

    const result = await query(
      `DELETE FROM user_followers WHERE follower_id = $1 AND following_id = $2`,
      [followerId, userId]
    );

    clearFollowNotifications({ followerId, followingId: userId }).catch((err) =>
      console.error("clearFollowNotifications error (non-fatal):", err)
    );

    return res.json({ message: "Follow request declined.", deleted: result.rowCount > 0 });
  } catch (err) {
    console.error("Decline follow error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
};

/**
 * DELETE /feed/users/:id/follow
 */
export const unfollowUser = async (req, res) => {
  try {
    const followerId = req.user.user_id;
    const followingId = req.params.id;

    const result = await query(
      `DELETE FROM user_followers WHERE follower_id = $1 AND following_id = $2`,
      [followerId, followingId]
    );

    clearFollowNotifications({ followerId, followingId }).catch((err) =>
      console.error("clearFollowNotifications error (non-fatal):", err)
    );

    // If follower is cancelling a follow-back, reset follow_back_available in their
    // FOLLOW_REQUEST notification so the button shows "Follow Back" on next load.
    query(
      `UPDATE notifications
       SET data = (data - 'current_follow_status') || jsonb_build_object('follow_back_available', true)
       WHERE user_id = $1
         AND type IN ('follow_request', 'FOLLOW_REQUEST')
         AND (data->>'sender_id' = $2 OR data->>'follower_id' = $2)`,
      [followerId, followingId]
    ).catch((err) => console.error("Reset follow_back_available error (non-fatal):", err));

    return res.json({ message: "User unfollowed.", deleted: result.rowCount > 0 });
  } catch (err) {
    console.error("Unfollow user error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
};

/**
 * GET /feed/users/:id/followers
 * Get followers of any user (public read)
 */
export const getUserFollowers = async (req, res) => {
  try {
    const targetUserId = req.params.id;
    const result = await query(
      `SELECT
        u.user_id, u.username, u.display_name, u.first_name, u.last_name,
        u.profile_image_url,
        COALESCE(u.is_verified, FALSE) as is_verified,
        COALESCE(u.subscription_tier, 'free') as subscription_tier
      FROM users u
      JOIN user_followers uf ON uf.follower_id = u.user_id
      WHERE uf.following_id = $1
        AND uf.status = 'accepted'
        AND u.is_active = TRUE
        AND u.deleted_at IS NULL
      ORDER BY uf.created_at DESC`,
      [targetUserId]
    );
    return res.json(result.rows.map((row) => ({
      id: row.user_id,
      name: row.display_name || [row.first_name, row.last_name].filter(Boolean).join(" ") || row.username,
      username: row.username,
      avatar: row.profile_image_url,
      isVerified: row.is_verified,
      subscription_tier: row.subscription_tier || 'free',
    })));
  } catch (err) {
    console.error("Get user followers error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
};

/**
 * GET /feed/users/:id/following
 * Get users that any user is following (public read)
 */
export const getUserFollowing = async (req, res) => {
  try {
    const targetUserId = req.params.id;
    const result = await query(
      `SELECT
        u.user_id, u.username, u.display_name, u.first_name, u.last_name,
        u.profile_image_url,
        COALESCE(u.is_verified, FALSE) as is_verified,
        COALESCE(u.subscription_tier, 'free') as subscription_tier
      FROM users u
      JOIN user_followers uf ON uf.following_id = u.user_id
      WHERE uf.follower_id = $1
        AND uf.status = 'accepted'
        AND u.is_active = TRUE
        AND u.deleted_at IS NULL
      ORDER BY uf.created_at DESC`,
      [targetUserId]
    );
    return res.json(result.rows.map((row) => ({
      id: row.user_id,
      name: row.display_name || [row.first_name, row.last_name].filter(Boolean).join(" ") || row.username,
      username: row.username,
      avatar: row.profile_image_url,
      isVerified: row.is_verified,
      subscription_tier: row.subscription_tier || 'free',
    })));
  } catch (err) {
    console.error("Get user following error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
};

/**
 * GET /feed/users/following/list
 * Full list of users the current user is following (for Connections screen)
 */
export const getFollowingList = async (req, res) => {
  try {
    const userId = req.user.user_id;
    const result = await query(
      `SELECT
        u.user_id,
        u.username,
        u.display_name,
        u.first_name,
        u.last_name,
        u.profile_image_url,
        COALESCE(u.is_verified, FALSE) as is_verified,
        COALESCE(u.subscription_tier, 'free') as subscription_tier,
        (u.user_id = ANY(
          SELECT unnest(muted_users) FROM users WHERE user_id = $1
        )) as is_muted
      FROM users u
      JOIN user_followers uf ON uf.following_id = u.user_id
      WHERE uf.follower_id = $1
        AND uf.status = 'accepted'
        AND u.is_active = TRUE
        AND u.deleted_at IS NULL
      ORDER BY uf.created_at DESC`,
      [userId]
    );
    return res.json(result.rows.map((row) => ({
      id: row.user_id,
      name: row.display_name || [row.first_name, row.last_name].filter(Boolean).join(" ") || row.username,
      username: row.username,
      avatar: row.profile_image_url,
      isVerified: row.is_verified,
      subscription_tier: row.subscription_tier || 'free',
      isMuted: row.is_muted === true,
    })));
  } catch (err) {
    console.error("Get following list error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
};

/**
 * DELETE /feed/users/:id/follower
 * Remove a user from your own followers list
 */
export const removeFollower = async (req, res) => {
  try {
    const currentUserId = req.user.user_id;
    const followerToRemove = req.params.id;
    await query(
      `DELETE FROM user_followers WHERE follower_id = $1 AND following_id = $2`,
      [followerToRemove, currentUserId]
    );
    return res.json({ message: "Follower removed." });
  } catch (err) {
    console.error("Remove follower error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
};

/**
 * POST /feed/users/:id/mute
 * Mute a user (their posts stop appearing in feed)
 */
export const muteUser = async (req, res) => {
  try {
    const muterId = req.user.user_id;
    const mutedId = req.params.id;
    await query(
      `UPDATE users SET muted_users = array_append(muted_users, $2::uuid) WHERE user_id = $1 AND NOT ($2::uuid = ANY(muted_users))`,
      [muterId, mutedId]
    );
    return res.json({ message: "User muted." });
  } catch (err) {
    console.error("Mute user error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
};

/**
 * DELETE /feed/users/:id/mute
 * Unmute a user
 */
export const unmuteUser = async (req, res) => {
  try {
    const muterId = req.user.user_id;
    const mutedId = req.params.id;
    await query(
      `UPDATE users SET muted_users = array_remove(muted_users, $2::uuid) WHERE user_id = $1`,
      [muterId, mutedId]
    );
    return res.json({ message: "User unmuted." });
  } catch (err) {
    console.error("Unmute user error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
};

/**
 * GET /feed/notifications
 */
export const getNotifications = async (req, res) => {
  res.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
  res.set("Pragma", "no-cache");
  res.set("Expires", "0");

  try {
    const userId = req.user.user_id;
    await ensureMealReminderNotifications(userId);
    const { limit = 50, before, period, category } = req.query;
    const parsedLimit = Math.min(Math.max(parseInt(limit, 10) || 50, 1), 100);
    const params = [userId, parsedLimit];
    const notificationClauses = [];

    if (period === "earlier") {
      notificationClauses.push(
        "AND (n.created_at AT TIME ZONE 'Asia/Manila')::date < (NOW() AT TIME ZONE 'Asia/Manila')::date"
      );
    }

    if (["social", "system", "meal", "account"].includes(category)) {
      params.push(category);
      notificationClauses.push(`AND n.category = $${params.length}`);
    }

    if (before) {
      params.push(before);
      notificationClauses.push(`AND n.created_at < $${params.length}::timestamptz`);
    }

    const result = await query(
      `SELECT n.notification_id, n.type, n.category, n.title, n.message, n.data, n.is_read,
              n.read_at,
              n.created_at,
              n.sender_id,
              COALESCE(u.profile_image_url, NULLIF(n.data->>'sender_avatar', '')) AS sender_avatar,
              mf.status AS viewer_follow_status
       FROM notifications n
       LEFT JOIN users u ON n.sender_id = u.user_id
       -- Follow requests: do I follow the requester back RIGHT NOW? (live,
       -- so "Follow Back" / "Following" survives reloads and follow/unfollow
       -- done anywhere else in the app)
       LEFT JOIN user_followers mf
         ON n.type IN ('FOLLOW_REQUEST', 'follow_request')
        AND mf.follower_id = $1
        AND mf.following_id::text = COALESCE(n.data->>'follower_id', n.data->>'sender_id')
       WHERE n.user_id = $1
       ${notificationClauses.join("\n       ")}
       ORDER BY n.created_at DESC
       LIMIT $2`,
      params
    );

    const withLiveFollowState = (row) => {
      const data = row.data || {};
      const isFollowRequest = ["FOLLOW_REQUEST", "follow_request"].includes(row.type);
      if (!isFollowRequest || data.current_follow_status !== "accepted") return data;
      const viewerStatus = row.viewer_follow_status || "none"; // none | pending | accepted
      return {
        ...data,
        viewer_follow_status: viewerStatus,
        follow_back_available: viewerStatus === "none",
      };
    };

    return res.json(result.rows.map((row) => ({
      id: row.notification_id,
      type: row.type,
      category: row.category || null,
      title: row.title,
      message: row.message,
      data: withLiveFollowState(row),
      isRead: row.is_read,
      readAt: row.read_at,
      senderId: row.sender_id || null,
      senderAvatar: row.sender_avatar || null,
      createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
    })));
  } catch (err) {
    console.error("Get notifications error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
};

/**
 * GET /feed/notifications/unread-count
 */
export const getUnreadCount = async (req, res) => {
  try {
    const userId = req.user.user_id;
    const result = await query(
      `SELECT COUNT(*) FROM notifications WHERE user_id = $1 AND is_read = FALSE`,
      [userId]
    );
    return res.json({ count: parseInt(result.rows[0].count) });
  } catch (err) {
    console.error("Unread count error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
};

/**
 * PATCH /feed/notifications/read-all
 */
export const markAllRead = async (req, res) => {
  try {
    const userId = req.user.user_id;
    await query(
      `UPDATE notifications SET is_read = TRUE, read_at = NOW()
       WHERE user_id = $1 AND is_read = FALSE`,
      [userId]
    );
    return res.json({ message: "All notifications marked as read." });
  } catch (err) {
    console.error("Mark all read error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
};

/**
 * PATCH /feed/notifications/:id/read
 */
export const markRead = async (req, res) => {
  try {
    const userId = req.user.user_id;
    const notifId = req.params.id;
    await query(
      `UPDATE notifications SET is_read = TRUE, read_at = NOW()
       WHERE notification_id = $1 AND user_id = $2`,
      [notifId, userId]
    );
    return res.json({ message: "Notification marked as read." });
  } catch (err) {
    console.error("Mark read error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
};

/**
 * PATCH /feed/notifications/:id/unread
 * Puts a read notification back to unread (three-dot menu "Mark as unread").
 */
export const markUnread = async (req, res) => {
  try {
    const userId = req.user.user_id;
    const notifId = req.params.id;
    await query(
      `UPDATE notifications SET is_read = FALSE, read_at = NULL
       WHERE notification_id = $1 AND user_id = $2`,
      [notifId, userId]
    );
    return res.json({ message: "Notification marked as unread." });
  } catch (err) {
    console.error("Mark unread error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
};

/**
 * POST /feed/notifications/push-token
 */
export const registerPushToken = async (req, res) => {
  try {
    const userId = req.user.user_id;
    const { token, platform } = req.body || {};

    if (!token || typeof token !== "string" || !token.startsWith("ExponentPushToken[")) {
      return res.status(400).json({ error: "Invalid push token." });
    }

    await query(
      `INSERT INTO user_push_tokens (user_id, expo_push_token, device_platform, is_active, created_at, updated_at)
       VALUES ($1, $2, $3, TRUE, NOW(), NOW())
       ON CONFLICT (user_id, expo_push_token)
       DO UPDATE SET
         device_platform = EXCLUDED.device_platform,
         is_active = TRUE,
         updated_at = NOW()`,
      [userId, token, platform || null],
    );

    return res.json({ message: "Push token registered." });
  } catch (err) {
    console.error("Register push token error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
};

/**
 * DELETE /feed/notifications/:id
 */
export const deleteNotification = async (req, res) => {
  try {
    const userId = req.user.user_id;
    const notifId = req.params.id;

    const result = await query(
      `DELETE FROM notifications
       WHERE notification_id = $1 AND user_id = $2
       RETURNING notification_id`,
      [notifId, userId]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: "Notification not found." });
    }

    return res.json({ message: "Notification deleted." });
  } catch (err) {
    console.error("Delete notification error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
};

/**
 * GET /feed/users/:id/profile
 * Get a user's public profile info (name, bio, avatar).
 */
export const getUserProfile = async (req, res) => {
  try {
    const targetId = req.params.id;

    const result = await query(
      `SELECT user_id, first_name, last_name, display_name, username, bio, profile_image_url, cover_image_url,
              COALESCE(subscription_tier, 'free') AS subscription_tier,
              COALESCE(follow_requests_required, FALSE) AS follow_requests_required
       FROM users
       WHERE user_id = $1 AND is_active = TRUE AND deleted_at IS NULL`,
      [targetId]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: "User not found." });
    }

    const u = result.rows[0];
    const name =
      u.display_name ||
      [u.first_name, u.last_name].filter(Boolean).join(" ") ||
      u.username;

    return res.json({
      id: u.user_id,
      name,
      username: u.username || null,
      bio: u.bio || null,
      avatar: u.profile_image_url || null,
      cover: u.cover_image_url || null,
      subscription_tier: u.subscription_tier || 'free',
      follow_requests_required: Boolean(u.follow_requests_required),
    });
  } catch (err) {
    console.error("Get user profile error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
};

/**
 * GET /feed/users/:id/stats
 * Get a user's follower/following/posts counts + current user's follow status.
 */
export const getUserStats = async (req, res) => {
  try {
    const currentUserId = req.user.user_id;
    const targetId = req.params.id;

    const result = await query(
      `
      SELECT
        (SELECT COUNT(*) FROM user_followers WHERE following_id = $1 AND status = 'accepted') AS followers_count,
        (SELECT COUNT(*) FROM user_followers WHERE follower_id  = $1 AND status = 'accepted') AS following_count,
        (SELECT COUNT(*) FROM posts WHERE user_id = $1 AND is_active = TRUE AND LOWER(COALESCE(status, 'approved')) = 'approved') AS posts_count,
        (SELECT status FROM user_followers WHERE follower_id = $2 AND following_id = $1)      AS follow_status,
        (SELECT status FROM user_followers WHERE follower_id = $1 AND following_id = $2)      AS follows_you_status,
        ($1 = ANY(SELECT unnest(muted_users) FROM users WHERE user_id = $2))                  AS is_muted
      `,
      [targetId, currentUserId]
    );

    const row = result.rows[0];
    const followStatus = row.follow_status || "none";
    const followsYou = row.follows_you_status === "accepted";

    return res.json({
      followersCount: parseInt(row.followers_count),
      followingCount: parseInt(row.following_count),
      postsCount:     parseInt(row.posts_count),
      isFollowing:    followStatus === "accepted",
      followStatus,
      followsYou,
      isMuted:        row.is_muted === true,
    });
  } catch (err) {
    console.error("Get user stats error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
};

/**
 * GET /feed/users/:id/posts
 * Get a user's publicly visible posts (respects visibility rules).
 */
export const getUserPosts = async (req, res) => {
  try {
    const currentUserId = req.user.user_id;
    const targetId = req.params.id;

    const result = await query(
      `
      SELECT
        p.id,
        p.title,
        p.description,
        p.image_url,
        p.video_url,
        COALESCE(p.tags, ARRAY[]::TEXT[])    AS tags,
        COALESCE(p.ingredients, '[]'::jsonb) AS ingredients,
        COALESCE(r.instructions, ${instructionsAsTextArraySql("p.instructions")}, ARRAY[]::TEXT[]) AS instructions,
        COALESCE(p.likes_count, 0)           AS likes_count,
        ${topLevelCommentsCountSql("p")} AS comments_count,
        COALESCE(p.visibility, 'public')     AS visibility,
        COALESCE(p.post_type, 'standard')    AS post_type,
        TO_CHAR(p.created_at AT TIME ZONE 'Asia/Manila', 'YYYY-MM-DD"T"HH24:MI:SS+08:00') AS created_at,
        u.user_id,
        u.first_name,
        u.last_name,
        u.display_name,
        u.username,
        u.profile_image_url,
        COALESCE(u.is_verified, FALSE)       AS is_verified,
        COALESCE(u.subscription_tier, 'free') AS subscription_tier,
        EXISTS(SELECT 1 FROM post_likes pl WHERE pl.post_id = p.id AND pl.user_id = $1)     AS is_liked,
        EXISTS(SELECT 1 FROM post_bookmarks pb WHERE pb.post_id = p.id AND pb.user_id = $1) AS is_bookmarked,
        (SELECT status FROM user_followers WHERE follower_id = $1 AND following_id = $2)    AS follow_status
      FROM posts p
      JOIN users u ON p.user_id = u.user_id
      LEFT JOIN recipes r ON r.user_post_id = p.id
      WHERE p.user_id = $2
        AND p.is_active = TRUE
        AND LOWER(COALESCE(p.status, 'approved')) = 'approved'
        AND (
          $1 = $2
          OR COALESCE(p.visibility, 'public') = 'public'
          OR (
            COALESCE(p.visibility, 'public') = 'followers'
            AND EXISTS(
              SELECT 1 FROM user_followers uf
              WHERE uf.follower_id = $1 AND uf.following_id = $2 AND uf.status = 'accepted'
            )
          )
        )
      ORDER BY p.created_at DESC
      `,
      [currentUserId, targetId]
    );

    const posts = result.rows.map((row) => ({
      id:           row.id,
      title:        row.title ?? null,
      description:  row.description ?? null,
      image:        row.image_url ?? null,
      video:        row.video_url ?? null,
      tags:         row.tags || [],
      ingredients:  row.ingredients || [],
      instructions: row.instructions || [],
      steps:        row.instructions || [],
      likesCount:   row.likes_count,
      commentsCount: row.comments_count,
      visibility:   row.visibility,
      isLiked:      row.is_liked,
      isBookmarked: row.is_bookmarked,
      postType:     row.post_type,
      createdAt:    row.created_at,
      user: {
        id:          row.user_id,
        name:        row.display_name || [row.first_name, row.last_name].filter(Boolean).join(" ") || row.username,
        avatar:      row.profile_image_url ?? null,
        isVerified:  row.is_verified,
        isPremium:   row.subscription_tier === 'premium',
        subscription_tier: row.subscription_tier || 'free',
        isFollowing: row.follow_status === "accepted",
        followStatus: row.follow_status || "none",
      },
    }));

    return res.json(posts);
  } catch (err) {
    console.error("Get user posts error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
};

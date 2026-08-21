import { Router } from "express";
import { query } from "../../db.js";
import { authMiddleware } from "../middleware/auth.js";
import { adminMiddleware } from "../middleware/adminAuth.js";
import { NotificationType, createNotification } from "../services/notificationService.js";

const router = Router();

// POST /help — create a help ticket (authenticated user)
router.post("/", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.user_id;
    const { subject, description, category } = req.body;

    if (!subject?.trim() || !description?.trim()) {
      return res.status(400).json({ error: "Subject and description are required." });
    }

    const result = await query(
      `INSERT INTO help_tickets (user_id, subject, description, category, status)
       VALUES ($1, $2, $3, $4, 'open')
       RETURNING ticket_id, subject, description, category, status, created_at`,
      [userId, subject.trim(), description.trim(), category || "general"]
    );

    return res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error("POST /help error:", err);
    return res.status(500).json({ error: "Failed to create help ticket." });
  }
});

// GET /help — list user's own tickets
router.get("/", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.user_id;

    const result = await query(
      `SELECT ticket_id, subject, description, category, status, admin_reply, replied_at, created_at, updated_at
       FROM help_tickets
       WHERE user_id = $1
       ORDER BY created_at DESC`,
      [userId]
    );

    return res.json(result.rows);
  } catch (err) {
    console.error("GET /help error:", err);
    return res.status(500).json({ error: "Failed to fetch help tickets." });
  }
});

// GET /help/admin — list all tickets (admin only)
router.get("/admin", adminMiddleware, async (req, res) => {
  try {
    const status = req.query.status || "open";
    const limit = Math.min(parseInt(req.query.limit) || 50, 200);
    const offset = parseInt(req.query.offset) || 0;

    const result = await query(
      `SELECT ht.ticket_id, ht.subject, ht.description, ht.category, ht.status,
              ht.admin_reply, ht.replied_at, ht.created_at,
              u.user_id, u.username, u.display_name, u.first_name, u.last_name, u.email
       FROM help_tickets ht
       JOIN users u ON ht.user_id = u.user_id
       WHERE ht.status = $1
       ORDER BY ht.created_at ASC
       LIMIT $2 OFFSET $3`,
      [status, limit, offset]
    );

    return res.json(result.rows);
  } catch (err) {
    console.error("GET /help/admin error:", err);
    return res.status(500).json({ error: "Failed to fetch help tickets." });
  }
});

// PATCH /help/:id/reply — admin replies to a ticket
router.patch("/:id/reply", adminMiddleware, async (req, res) => {
  try {
    const { reply } = req.body;
    if (!reply?.trim()) {
      return res.status(400).json({ error: "Reply text is required." });
    }

    const ticketResult = await query(
      `UPDATE help_tickets
       SET admin_reply = $1, replied_at = NOW(), status = 'answered', updated_at = NOW()
       WHERE ticket_id = $2
       RETURNING ticket_id, user_id, subject`,
      [reply.trim(), req.params.id]
    );

    if (ticketResult.rowCount === 0) {
      return res.status(404).json({ error: "Help ticket not found." });
    }

    const ticket = ticketResult.rows[0];

    // Notify the user their ticket got a reply
    createNotification({
      userId: ticket.user_id,
      type: NotificationType.HELP_REPLY,
      title: "Update from Help Center",
      message: `Update from Help Center: ${reply.trim()}`,
      data: { ticket_id: ticket.ticket_id },
    }).catch((err) => console.error("Help ticket notification error:", err));

    return res.json({ message: "Reply sent.", ticket_id: ticket.ticket_id });
  } catch (err) {
    console.error("PATCH /help/:id/reply error:", err);
    return res.status(500).json({ error: "Failed to reply to ticket." });
  }
});

// PATCH /help/admin/:id/close — admin closes any ticket
router.patch("/admin/:id/close", adminMiddleware, async (req, res) => {
  try {
    const result = await query(
      `UPDATE help_tickets SET status = 'closed', updated_at = NOW()
       WHERE ticket_id = $1
       RETURNING ticket_id, user_id, subject`,
      [req.params.id]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: "Help ticket not found." });
    }

    const ticket = result.rows[0];

    createNotification({
      userId: ticket.user_id,
      type: NotificationType.HELP_REPLY,
      title: "Update from Help Center",
      message: `Your support ticket "${ticket.subject}" has been closed.`,
      data: { ticket_id: ticket.ticket_id },
    }).catch((err) => console.error("Help ticket close notification error:", err));

    return res.json({ message: "Ticket closed.", ticket_id: ticket.ticket_id });
  } catch (err) {
    console.error("PATCH /help/admin/:id/close error:", err);
    return res.status(500).json({ error: "Failed to close ticket." });
  }
});

// PATCH /help/:id/close — user closes their own ticket
router.patch("/:id/close", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.user_id;

    const result = await query(
      `UPDATE help_tickets SET status = 'closed', updated_at = NOW()
       WHERE ticket_id = $1 AND user_id = $2
       RETURNING ticket_id`,
      [req.params.id, userId]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: "Ticket not found." });
    }

    return res.json({ message: "Ticket closed.", ticket_id: req.params.id });
  } catch (err) {
    console.error("PATCH /help/:id/close error:", err);
    return res.status(500).json({ error: "Failed to close ticket." });
  }
});

export default router;

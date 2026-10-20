import express from "express";
import { query } from "../../db.js";
import { authMiddleware } from "../middleware/auth.js";
import { rateLimit } from "../middleware/rateLimit.js";
import {
  buildDataExport,
  exportFileName,
  listExportModules,
  normalizeModuleKeys,
} from "../services/dataExport.js";
import { sendDataExportEmail } from "../services/emailService.js";
import { maskEmail } from "../utils/dataExportHelpers.js";

const router = express.Router();

// Exports read a lot of rows, so each user gets a handful per 15 minutes.
const exportLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  message: "You've requested several exports already. Please try again in a few minutes.",
});

// GET /data-export/modules — what can be exported, with item counts.
router.get("/modules", authMiddleware, async (req, res) => {
  try {
    const modules = await listExportModules(req.user.user_id);
    return res.json({ modules });
  } catch (err) {
    console.error("GET /data-export/modules error:", err);
    return res.status(500).json({ error: "Could not load your data categories." });
  }
});

// POST /data-export  { modules: ["posts", "pantry"], delivery: "download" | "email" }
// "download" returns the file's contents; "email" sends it to the account's
// own email address (never one from the request).
router.post("/", authMiddleware, exportLimit, async (req, res) => {
  const modules = normalizeModuleKeys(req.body?.modules);
  const delivery = req.body?.delivery === "email" ? "email" : "download";

  if (modules.length === 0) {
    return res.status(400).json({ error: "Choose at least one category to export." });
  }

  try {
    const userId = req.user.user_id;
    const exportData = await buildDataExport(userId, modules);
    const fileName = exportFileName();

    if (delivery === "download") {
      return res.json({ file_name: fileName, export: exportData });
    }

    const account = await query(`SELECT email FROM users WHERE user_id = $1`, [userId]);
    const email = account.rows[0]?.email;
    if (!email) {
      return res.status(400).json({ error: "Your account has no email address to send to." });
    }

    const result = await sendDataExportEmail(email, {
      fileName,
      json: JSON.stringify(exportData, null, 2),
      moduleLabels: exportData.modules.map((m) => m.label),
    });
    if (!result.delivered) {
      return res.status(502).json({ error: "We couldn't email your data right now. Try saving it to your phone instead." });
    }
    return res.json({ delivered: true, sent_to: maskEmail(email), file_name: fileName });
  } catch (err) {
    console.error("POST /data-export error:", err);
    return res.status(500).json({ error: "Could not prepare your data export. Please try again." });
  }
});

export default router;

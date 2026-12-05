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
import { buildDataExportPdf } from "../services/dataExportPdf.js";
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

// POST /data-export  { modules: ["posts", "pantry"], delivery: "download" | "email", format: "pdf" | "json" }
// "download" returns the file's contents; "email" sends it to the account's
// own email address (never one from the request).
// format "pdf" is a report like the admin dashboard's exports
// (services/dataExportPdf.js), returned as base64; "json" (the default, for
// older app versions) is the raw data.
router.post("/", authMiddleware, exportLimit, async (req, res) => {
  const modules = normalizeModuleKeys(req.body?.modules);
  const delivery = req.body?.delivery === "email" ? "email" : "download";
  const format = req.body?.format === "pdf" ? "pdf" : "json";

  if (modules.length === 0) {
    return res.status(400).json({ error: "Choose at least one category to export." });
  }

  try {
    const userId = req.user.user_id;
    const account = (
      await query(`SELECT email, username, display_name FROM users WHERE user_id = $1`, [userId])
    ).rows[0];
    const exportData = await buildDataExport(userId, modules);
    const fileName = exportFileName(new Date(), format);
    const content =
      format === "pdf"
        ? await buildDataExportPdf(exportData, account ?? {})
        : Buffer.from(JSON.stringify(exportData, null, 2), "utf8");

    if (delivery === "download") {
      return format === "pdf"
        ? res.json({ file_name: fileName, format, content_base64: content.toString("base64") })
        : res.json({ file_name: fileName, format, export: exportData });
    }

    const email = account?.email;
    if (!email) {
      return res.status(400).json({ error: "Your account has no email address to send to." });
    }

    const result = await sendDataExportEmail(email, {
      fileName,
      content,
      format,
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

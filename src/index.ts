import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import helmet from "helmet";
import authRoutes from "./routes/auth";
import statsRoutes from "./routes/stats";
import usersRoutes from "./routes/users";
import postsRoutes from "./routes/posts";
import reportsRoutes from "./routes/reports";
import settingsRoutes from "./routes/settings";
import auditLogsRoutes from "./routes/auditLogs";
import recipesRoutes from "./routes/recipes";
import recipeMetadataEnrichmentRoutes from "./routes/recipeMetadataEnrichment";
import recipeAutomationRoutes from "./routes/recipeAutomation";
import moderationRoutes from "./routes/moderation";
import adminsRoutes from "./routes/admins";
import adsRoutes from "./routes/ads";
import pool from "./db/neon";
import { maintenanceMode } from "./middleware/maintenanceMode";
import { startPendingPostPoller } from "./moderation/pendingPostPoller";

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;
const allowedOrigins = [
  "https://hainadmin.vercel.app",
  "http://localhost:5173",
  "http://localhost:5174",
  ...(process.env.FRONTEND_URL ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
];

const initDb = async () => {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS system_backups (
      backup_id        SERIAL PRIMARY KEY,
      backup_type      VARCHAR(50)  NOT NULL DEFAULT 'manual',
      status           VARCHAR(50)  NOT NULL DEFAULT 'success',
      integrity_status VARCHAR(50)  NOT NULL DEFAULT 'passed',
      started_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
      completed_at     TIMESTAMPTZ,
      file_path        TEXT,
      notes            TEXT,
      triggered_by     VARCHAR(100),
      created_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW()
    );
    ALTER TABLE system_backups
      ADD COLUMN IF NOT EXISTS triggered_by VARCHAR(100);
    CREATE INDEX IF NOT EXISTS idx_system_backups_created_at
      ON system_backups(created_at DESC);

    CREATE TABLE IF NOT EXISTS system_diagnostics (
      diagnostic_id SERIAL PRIMARY KEY,
      error_message TEXT        NOT NULL,
      diagnostics   TEXT,
      status        VARCHAR(20) NOT NULL DEFAULT 'INFO',
      source_module VARCHAR(100),
      logged_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_system_diagnostics_logged_at
      ON system_diagnostics(logged_at DESC);
    CREATE INDEX IF NOT EXISTS idx_system_diagnostics_status
      ON system_diagnostics(status);
  `);
  console.log("DB tables verified.");
};

// The deployed API sits behind a single reverse proxy. This keeps client IPs
// accurate for login rate limiting without trusting arbitrary proxy chains.
app.set("trust proxy", 1);
app.use(helmet());
app.use(
  cors({
    origin: Array.from(new Set(allowedOrigins)),
  }),
);
app.use(express.json({ limit: "2mb" }));
app.use(maintenanceMode);

app.use("/api", authRoutes);
app.use("/api/stats", statsRoutes);
app.use("/api/settings", settingsRoutes);
app.use("/api/users", usersRoutes);
app.use("/api/posts", postsRoutes);
app.use("/api/reports", reportsRoutes);
app.use("/api/recipes/metadata-enrichment", recipeMetadataEnrichmentRoutes);
app.use("/api/recipes", recipesRoutes);
app.use("/api/recipe-automation", recipeAutomationRoutes);
app.use("/api/audit-logs", auditLogsRoutes);
app.use("/api/moderation", moderationRoutes);
app.use("/api/admins", adminsRoutes);
app.use("/api/ads", adsRoutes);

app.get("/health", (_, res) => {
  res.json({ status: "ok" });
});

app.use(
  (
    err: any,
    req: express.Request,
    res: express.Response,
    next: express.NextFunction,
  ) => {
    console.error(err.stack);
    res.status(500).json({ error: "Something went wrong!" });
  },
);

initDb()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`Server running on port ${PORT}`);
      startPendingPostPoller();
    });
  })
  .catch((err) => {
    console.error("Failed to initialize DB tables:", err);
    process.exit(1);
  });

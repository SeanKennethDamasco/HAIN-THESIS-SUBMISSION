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
import recipeDesiredPolicyRoutes from "./routes/recipeDesiredPolicy";
import recipeImportCandidatesRoutes from "./routes/recipeImportCandidates";
import moderationRoutes from "./routes/moderation";
import adminsRoutes from "./routes/admins";
import adsRoutes from "./routes/ads";
import { maintenanceMode } from "./middleware/maintenanceMode";
import { startPendingPostPoller } from "./moderation/pendingPostPoller";
import { startAutomationIfEnabled } from "./moderation/automationConfig";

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
app.use("/api/recipe-desired-policy", recipeDesiredPolicyRoutes);
app.use("/api/recipe-import-candidates", recipeImportCandidatesRoutes);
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

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
  const pollerSetting = startAutomationIfEnabled(process.env.AUTO_MODERATION_ENABLED, startPendingPostPoller);
  if (pollerSetting === "invalid") {
    console.error("AUTO_MODERATION_ENABLED must be true or false; automated moderation remains disabled.");
  }
});

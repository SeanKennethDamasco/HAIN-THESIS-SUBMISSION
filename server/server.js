import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import path from "path";
import crypto from "crypto";
import { fileURLToPath } from "url";
import chalk from "chalk";
import figlet from "figlet";
import gradient from "gradient-string";
import boxen from "boxen";
import authRouter from "./src/routes/auth.js";
import pantryRouter from "./src/routes/pantry.js";
import mealsRouter from "./src/routes/meals.js";
import mealPlanRouter from "./src/routes/mealPlan.js";
import feedRouter from "./src/routes/feed.js";
import uploadRouter from "./src/routes/upload.js";
import adminRouter from "./src/routes/admin.js";
import groceryRouter from "./src/routes/grocery.js";
import helpRouter from "./src/routes/help.js";
import inoRouter from "./src/routes/ino.js";
import paymentRouter from "./src/routes/payment.js";
import recipeDraftRouter from "./src/routes/recipeDraft.js";
import foodLogRouter from "./src/routes/foodLog.js";
import dataExportRouter from "./src/routes/dataExport.js";
import evalLabRouter from "./src/routes/evalLab.js";
import { adminAdsRouter, feedAdsRouter } from "./src/routes/ads.js";
import { logger } from "./src/middleware/logger.js";
import { rateLimit } from "./src/middleware/rateLimit.js";
import { initFeatureUsageTable } from "./src/utils/subscriptionLimits.js";
import { initPendingPaymentsTable } from "./src/routes/payment.js";
import { runScheduledJobs } from "./src/utils/scheduledJobs.js";
import { runMigrations } from "./src/utils/migrations.js";
import { startRecipeVectorWorker } from "./src/services/recipeVectorWorker.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, ".env") });

const app = express();
const PORT = process.env.PORT || 4000;

// Middlewares

// CORS: the mobile app doesn't need it (only browsers enforce CORS), so by
// default no other website may call this API from a browser. To allow a web
// dashboard, set ALLOWED_ORIGINS on Render, e.g. "https://admin.example.com".
const allowedOrigins = (process.env.ALLOWED_ORIGINS || "")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);
app.use(cors({ origin: allowedOrigins.length > 0 ? allowedOrigins : false }));

// Request limits per user (or per IP when signed out). AI and voice routes
// call paid services, so they get a tighter limit. Payment webhooks are
// never limited.
app.use(
  rateLimit({
    windowMs: 60 * 1000,
    max: 300,
    skip: (req) => req.originalUrl.startsWith("/payment/gcash/webhook"),
  }),
);
app.use(
  ["/ino", "/meals/suggest", "/meal-plan/generate", "/recipe-draft", "/feed/posts/check", "/pantry/voice-items"],
  rateLimit({
    windowMs: 60 * 1000,
    max: 30,
    message: "You're sending AI requests too quickly. Please wait a minute and try again.",
  }),
);

// Body size: voice transcription sends recorded audio as base64 JSON, so
// only that route accepts large bodies. Photos and videos upload as files
// (multipart), not JSON, and aren't affected.
app.use("/ino/transcribe", express.json({ limit: "50mb" }));
app.use(
  express.json({
    limit: "2mb",
    // Keep the exact bytes of webhook requests — the PayMongo signature is
    // computed over the raw body, so it can't be checked on re-serialized JSON.
    verify: (req, _res, buf) => {
      if (req.originalUrl?.startsWith("/payment/gcash/webhook")) req.rawBody = buf;
    },
  }),
);
app.use(express.urlencoded({ limit: "2mb", extended: true }));
app.use(logger);

// Routes
// Images used in emails (the Ino mascot in the OTP emails). Email apps
// load them from this public URL, so they must stay reachable.
app.use(
  "/email-assets",
  express.static(path.join(__dirname, "public", "email"), { maxAge: "30d", fallthrough: false }),
);

app.use("/auth", authRouter);
app.use("/pantry", pantryRouter);
app.use("/meals", mealsRouter);
app.use("/meal-plan", mealPlanRouter);
// Newsfeed ads: before /feed and /admin so these paths reach them.
app.use("/feed/ads", feedAdsRouter);
app.use("/admin/ads", adminAdsRouter);
app.use("/feed", feedRouter);
app.use("/upload", uploadRouter);
app.use("/admin", adminRouter);
app.use("/grocery", groceryRouter);
app.use("/help", helpRouter);
app.use("/ino", inoRouter);
app.use("/payment", paymentRouter);
app.use("/recipe-draft", recipeDraftRouter);
app.use("/food-log", foodLogRouter);
app.use("/data-export", dataExportRouter);
// Meal Test Lab (thesis evaluation) — only when EVAL_LAB_ENABLED=true.
app.use("/eval-lab", evalLabRouter);

app.get("/", (req, res) => {
  res.json({ message: "HAIN API is running" });
});

// POST /internal/run-jobs — called hourly by the GitHub Actions schedule
// (.github/workflows/scheduled-jobs.yml) so jobs still run on time after the
// free Render server has slept. Needs the CRON_SECRET header; disabled
// entirely when CRON_SECRET isn't set.
app.post("/internal/run-jobs", async (req, res) => {
  const secret = process.env.CRON_SECRET;
  if (!secret) return res.status(404).json({ error: "Not found" });
  const given = Buffer.from(String(req.get("x-cron-secret") || ""));
  const expected = Buffer.from(secret);
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
    return res.status(401).json({ error: "Unauthorized" });
  }
  res.json({ jobs: await runScheduledJobs() });
});

// Pretty Server Start Screen
function startBanner() {
  const title = figlet.textSync("HAIN API", {
    font: "Standard",
    horizontalLayout: "default",
    verticalLayout: "default",
  });

  const gradientTitle = gradient.pastel.multiline(title);

  const info = `
${chalk.white("Status:")} ${chalk.green("ONLINE")}
${chalk.white("Port:")}   ${chalk.cyan(PORT)}
${chalk.white("DB:")}     ${chalk.yellow("Neon PostgreSQL")}
${chalk.white("Mode:")}   ${chalk.magenta("Development")}
`;

  const boxed = boxen(info, {
    padding: 1,
    borderColor: "green",
    borderStyle: "round",
  });

  console.log(gradientTitle);
  console.log(boxed);
}

// Tracked schema changes from server/migrations (see utils/migrations.js).
// Applied before the server accepts requests, so routes can rely on new
// columns (e.g. users.cover_image_url) existing.
await runMigrations().catch((e) => console.error("Database migrations failed:", e.message));

// Start Server
app.listen(PORT, "0.0.0.0", async () => {
  startBanner();
  await initFeatureUsageTable().catch((e) =>
    console.error("feature_usage table init failed:", e.message),
  );
  await initPendingPaymentsTable().catch((e) =>
    console.error("pending_payments table init failed:", e.message),
  );

  // Finalize account deletions whose 30-day grace period has elapsed, and
  // move users whose paid plan has ended back to free. Runs once on boot
  // (after the columns exist), then every hour — see utils/scheduledJobs.js.
  runScheduledJobs();
  setInterval(runScheduledJobs, 60 * 60 * 1000);
  await startRecipeVectorWorker();
});

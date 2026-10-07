import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import path from "path";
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
import { logger } from "./src/middleware/logger.js";
import { initFeatureUsageTable } from "./src/utils/subscriptionLimits.js";
import { initPendingPaymentsTable, expireSubscriptions } from "./src/routes/payment.js";
import { finalizeScheduledDeletions } from "./src/controllers/authController.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, ".env") });

const app = express();
const PORT = process.env.PORT || 4000;

// Middlewares
app.use(cors());
app.use(
  express.json({
    limit: "50mb",
    // Keep the exact bytes of webhook requests — the PayMongo signature is
    // computed over the raw body, so it can't be checked on re-serialized JSON.
    verify: (req, _res, buf) => {
      if (req.originalUrl?.startsWith("/payment/gcash/webhook")) req.rawBody = buf;
    },
  }),
);
app.use(express.urlencoded({ limit: "50mb", extended: true }));
app.use(logger);

// Routes
app.use("/auth", authRouter);
app.use("/pantry", pantryRouter);
app.use("/meals", mealsRouter);
app.use("/meal-plan", mealPlanRouter);
app.use("/feed", feedRouter);
app.use("/upload", uploadRouter);
app.use("/admin", adminRouter);
app.use("/grocery", groceryRouter);
app.use("/help", helpRouter);
app.use("/ino", inoRouter);
app.use("/payment", paymentRouter);
app.use("/recipe-draft", recipeDraftRouter);
app.use("/food-log", foodLogRouter);

app.get("/", (req, res) => {
  res.json({ message: "HAIN API is running" });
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

// Start Server
app.listen(PORT, "0.0.0.0", async () => {
  startBanner();
  await initFeatureUsageTable().catch((e) =>
    console.error("feature_usage table init failed:", e.message),
  );
  await initPendingPaymentsTable().catch((e) =>
    console.error("pending_payments table init failed:", e.message),
  );

  // Finalize any account deletions whose 30-day grace period has elapsed.
  // Runs once on boot, then every hour.
  finalizeScheduledDeletions().catch((e) =>
    console.error("finalizeScheduledDeletions failed:", e.message),
  );
  setInterval(
    () => {
      finalizeScheduledDeletions().catch((e) =>
        console.error("finalizeScheduledDeletions failed:", e.message),
      );
    },
    60 * 60 * 1000,
  );

  // Move users whose paid plan has ended back to the free plan.
  // Runs once on boot (after the column exists), then every hour.
  expireSubscriptions().catch((e) =>
    console.error("expireSubscriptions failed:", e.message),
  );
  setInterval(
    () => {
      expireSubscriptions().catch((e) =>
        console.error("expireSubscriptions failed:", e.message),
      );
    },
    60 * 60 * 1000,
  );
});

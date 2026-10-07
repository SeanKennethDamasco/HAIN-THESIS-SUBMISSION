import express from "express";
import crypto from "crypto";
import pool, { query } from "../../db.js";
import { authMiddleware } from "../middleware/auth.js";

const router = express.Router();
const PAYMONGO_BASE = "https://api.paymongo.com/v1";
const SERVER_URL = process.env.SERVER_URL || "https://hain.onrender.com";

function paymongoAuthHeader() {
  const secret = process.env.PAYMONGO_SECRET_KEY;
  if (!secret) throw new Error("PAYMONGO_SECRET_KEY not configured.");
  return {
    Authorization: `Basic ${Buffer.from(secret + ":").toString("base64")}`,
    "Content-Type": "application/json",
  };
}

// Amount in centavos (PayMongo requires it)
const PLAN_AMOUNTS = {
  basic_monthly:  9900,
  basic_annual:  95000,
  pro_monthly:  14900,
  pro_annual:  144000,
};

// How long each billing period lasts once paid.
const BILLING_INTERVALS = {
  monthly: "1 month",
  annual: "1 year",
};

// ─── INIT TABLE ────────────────────────────────────────────────────────────────

export async function initPendingPaymentsTable() {
  // When the paid plan ends. NULL = no end date (free users, or a plan given
  // manually, e.g. to testers).
  await query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS subscription_expires_at TIMESTAMPTZ`);
  await query(`
    CREATE TABLE IF NOT EXISTS pending_payments (
      id           SERIAL PRIMARY KEY,
      source_id    TEXT UNIQUE NOT NULL,
      user_id      UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
      plan         TEXT NOT NULL,
      billing_period TEXT NOT NULL,
      amount       INTEGER NOT NULL,
      status       TEXT DEFAULT 'pending',
      payment_id   TEXT,
      created_at   TIMESTAMPTZ DEFAULT NOW(),
      updated_at   TIMESTAMPTZ DEFAULT NOW()
    )
  `);
}

// ─── ACTIVATE A PAID SUBSCRIPTION ──────────────────────────────────────────────

/**
 * Marks a pending payment as paid and upgrades the user — at most once per
 * payment, even if the status poll and the webhook both get here (the
 * UPDATE … WHERE status <> 'paid' only succeeds for the first one).
 *
 * The plan runs for one billing period from now; paying again for the same
 * plan before it ends extends it from the current end date instead, so an
 * early renewal doesn't lose the remaining days.
 */
async function activateSubscription(sourceId, paymentId) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const claimed = await client.query(
      `UPDATE pending_payments
       SET status = 'paid', payment_id = $1, updated_at = NOW()
       WHERE source_id = $2 AND status <> 'paid'
       RETURNING user_id, plan, billing_period`,
      [paymentId, sourceId],
    );
    if (claimed.rowCount === 0) {
      await client.query("ROLLBACK");
      return false; // already activated
    }
    const { user_id, plan, billing_period } = claimed.rows[0];
    const interval = BILLING_INTERVALS[billing_period] || BILLING_INTERVALS.monthly;
    await client.query(
      `UPDATE users SET
         subscription_expires_at =
           CASE
             WHEN subscription_tier = $1 AND subscription_expires_at > NOW()
               THEN subscription_expires_at + $2::interval
             ELSE NOW() + $2::interval
           END,
         subscription_tier = $1
       WHERE user_id = $3`,
      [plan, interval, user_id],
    );
    await client.query("COMMIT");
    return true;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/** Charges a chargeable GCash source. Returns PayMongo's payment data. */
async function chargeSource(sourceId, pending) {
  const payRes = await fetch(`${PAYMONGO_BASE}/payments`, {
    method: "POST",
    headers: paymongoAuthHeader(),
    body: JSON.stringify({
      data: {
        attributes: {
          amount:   pending.amount,
          currency: "PHP",
          source:   { id: sourceId, type: "source" },
          description: `HAIN ${pending.plan} ${pending.billing_period} subscription`,
        },
      },
    }),
  });
  const payData = await payRes.json();
  return { ok: payRes.ok, payData };
}

/**
 * Moves users whose paid plan has ended back to the free plan. Runs on
 * server start and every hour (server.js). Limits already treat an expired
 * plan as free right away (getUserTier), this just tidies the stored tier.
 */
export async function expireSubscriptions() {
  const result = await query(
    `UPDATE users
     SET subscription_tier = 'free'
     WHERE subscription_tier IS NOT NULL
       AND subscription_tier <> 'free'
       AND subscription_expires_at IS NOT NULL
       AND subscription_expires_at <= NOW()
     RETURNING user_id`,
  );
  if (result.rowCount > 0) {
    console.log(`Subscriptions expired → free: ${result.rowCount} user(s)`);
  }
}

// ─── WEBHOOK SIGNATURE ─────────────────────────────────────────────────────────

/**
 * Checks the Paymongo-Signature header ("t=<timestamp>,te=<test sig>,li=<live sig>").
 * The signature is HMAC-SHA256 of "<timestamp>.<raw body>" with the webhook's
 * secret key (PAYMONGO_WEBHOOK_SECRET); test-mode events are signed in "te",
 * live-mode events in "li".
 */
function isValidPaymongoSignature(req) {
  const secret = process.env.PAYMONGO_WEBHOOK_SECRET;
  const header = req.get("Paymongo-Signature");
  if (!secret || !header || !req.rawBody) return false;

  const parts = Object.fromEntries(
    header.split(",").map((part) => {
      const [key, ...rest] = part.trim().split("=");
      return [key, rest.join("=")];
    }),
  );
  const livemode = Boolean(req.body?.data?.attributes?.livemode);
  const received = livemode ? parts.li : parts.te;
  if (!parts.t || !received) return false;

  const expected = crypto
    .createHmac("sha256", secret)
    .update(`${parts.t}.${req.rawBody.toString("utf8")}`)
    .digest("hex");

  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(received, "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// ─── CREATE GCASH SOURCE ───────────────────────────────────────────────────────

router.post("/gcash/create", authMiddleware, async (req, res) => {
  if (!process.env.PAYMONGO_SECRET_KEY) {
    return res.status(503).json({ error: "Payment service not configured." });
  }

  const { plan, billing_period } = req.body;
  const userId = req.user.user_id;
  const key = `${plan}_${billing_period}`;
  const amount = PLAN_AMOUNTS[key];

  if (!amount) {
    return res.status(400).json({ error: "Invalid plan or billing period." });
  }

  try {
    const pmRes = await fetch(`${PAYMONGO_BASE}/sources`, {
      method: "POST",
      headers: paymongoAuthHeader(),
      body: JSON.stringify({
        data: {
          attributes: {
            amount,
            currency: "PHP",
            type: "gcash",
            redirect: {
              success: `${SERVER_URL}/payment/gcash/success`,
              failed:  `${SERVER_URL}/payment/gcash/failed`,
            },
          },
        },
      }),
    });

    const pmData = await pmRes.json();

    if (!pmRes.ok) {
      const errMsg = pmData.errors?.[0]?.detail || "Failed to initiate GCash payment.";
      return res.status(400).json({ error: errMsg });
    }

    const source = pmData.data;

    await query(
      `INSERT INTO pending_payments (source_id, user_id, plan, billing_period, amount, status)
       VALUES ($1, $2, $3, $4, $5, 'pending')
       ON CONFLICT (source_id) DO NOTHING`,
      [source.id, userId, plan, billing_period, amount],
    );

    return res.json({
      source_id:    source.id,
      checkout_url: source.attributes.redirect.checkout_url,
      amount,
    });
  } catch (err) {
    console.error("POST /payment/gcash/create error:", err);
    return res.status(500).json({ error: "Failed to create GCash payment." });
  }
});

// ─── POLL STATUS + CHARGE ──────────────────────────────────────────────────────

router.get("/gcash/status/:sourceId", authMiddleware, async (req, res) => {
  if (!process.env.PAYMONGO_SECRET_KEY) {
    return res.status(503).json({ error: "Payment service not configured." });
  }

  const { sourceId } = req.params;
  const userId = req.user.user_id;

  try {
    const pending = await query(
      `SELECT * FROM pending_payments WHERE source_id = $1 AND user_id = $2 LIMIT 1`,
      [sourceId, userId],
    );

    if (pending.rowCount === 0) {
      return res.status(404).json({ error: "Payment not found." });
    }

    const p = pending.rows[0];

    if (p.status === "paid") {
      return res.json({ status: "paid" });
    }

    // Fetch source from PayMongo
    const pmRes = await fetch(`${PAYMONGO_BASE}/sources/${sourceId}`, {
      headers: paymongoAuthHeader(),
    });
    const pmData = await pmRes.json();
    const sourceStatus = pmData.data?.attributes?.status;

    // Source is ready — charge it
    if (sourceStatus === "chargeable") {
      const { ok, payData } = await chargeSource(sourceId, p);

      if (ok && payData.data?.attributes?.status === "paid") {
        await activateSubscription(sourceId, payData.data.id);
        return res.json({ status: "paid" });
      }

      return res.json({ status: "chargeable" });
    }

    // Already charged (e.g. by the webhook) — make sure the plan is active.
    if (sourceStatus === "consumed") {
      const latest = await query(
        `SELECT status FROM pending_payments WHERE source_id = $1`,
        [sourceId],
      );
      if (latest.rows[0]?.status === "paid") return res.json({ status: "paid" });
    }

    if (sourceStatus === "cancelled" || sourceStatus === "failed") {
      await query(
        `UPDATE pending_payments SET status = $1, updated_at = NOW() WHERE source_id = $2`,
        [sourceStatus, sourceId],
      );
      return res.json({ status: sourceStatus });
    }

    return res.json({ status: sourceStatus || "pending" });
  } catch (err) {
    console.error("GET /payment/gcash/status error:", err);
    return res.status(500).json({ error: "Failed to check payment status." });
  }
});

// ─── PAYMONGO WEBHOOK ─────────────────────────────────────────────────────────

// GET /payment/history — the signed-in user's own payments (newest first) and
// their current plan, for the Billing history screen. A checkout still
// "pending" after 30 minutes was abandoned in GCash — shown as not completed.
router.get("/history", authMiddleware, async (req, res) => {
  try {
    const userId = req.user.user_id;
    const [payments, account] = await Promise.all([
      query(
        `SELECT id, source_id, plan, billing_period, amount, status, payment_id, created_at, updated_at,
                (status = 'pending' AND created_at < NOW() - INTERVAL '30 minutes') AS abandoned
         FROM pending_payments
         WHERE user_id = $1
         ORDER BY created_at DESC
         LIMIT 100`,
        [userId],
      ),
      query(
        `SELECT COALESCE(subscription_tier, 'free') AS tier,
                CASE WHEN subscription_expires_at > NOW() THEN subscription_expires_at END AS expires_at
         FROM users WHERE user_id = $1`,
        [userId],
      ),
    ]);

    return res.json({
      plan: {
        tier: account.rows[0]?.tier ?? "free",
        expires_at: account.rows[0]?.expires_at ?? null,
      },
      transactions: payments.rows.map((p) => ({
        id: p.id,
        plan: p.plan,
        billing_period: p.billing_period,
        amount: p.amount / 100, // centavos → pesos
        currency: "PHP",
        method: "GCash",
        status: p.abandoned ? "not_completed" : p.status,
        reference: p.payment_id || p.source_id,
        created_at: p.created_at,
        paid_at: p.status === "paid" ? p.updated_at : null,
      })),
    });
  } catch (err) {
    console.error("GET /payment/history error:", err);
    return res.status(500).json({ error: "Could not load your billing history." });
  }
});

router.post("/gcash/webhook", async (req, res) => {
  // Only accept events PayMongo really sent. Anyone can POST to this URL.
  if (!isValidPaymongoSignature(req)) {
    console.warn(
      process.env.PAYMONGO_WEBHOOK_SECRET
        ? "Rejected PayMongo webhook: invalid signature."
        : "Rejected PayMongo webhook: PAYMONGO_WEBHOOK_SECRET is not set.",
    );
    return res.sendStatus(401);
  }

  try {
    const eventType = req.body?.data?.attributes?.type;

    if (eventType === "source.chargeable") {
      const sourceId = req.body.data.attributes.data.id;

      const pending = await query(
        `SELECT * FROM pending_payments WHERE source_id = $1 AND status = 'pending' LIMIT 1`,
        [sourceId],
      );

      if (pending.rowCount === 0) return res.sendStatus(200);

      const { ok, payData } = await chargeSource(sourceId, pending.rows[0]);

      if (ok && payData.data?.attributes?.status === "paid") {
        await activateSubscription(sourceId, payData.data.id);
      } else {
        console.error("Webhook charge not paid:", payData?.errors ?? payData?.data?.attributes?.status);
      }
    }

    return res.sendStatus(200);
  } catch (err) {
    console.error("Webhook error:", err);
    return res.sendStatus(200); // Always 200 so PayMongo doesn't retry unnecessarily
  }
});

// ─── REDIRECT PAGES ───────────────────────────────────────────────────────────

router.get("/gcash/success", (req, res) => {
  const sourceId = req.query.id || "";
  res.send(`<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
           display: flex; align-items: center; justify-content: center;
           min-height: 100vh; background: #f9fafb; }
    .card { text-align: center; padding: 40px 24px; }
    .icon { font-size: 64px; margin-bottom: 20px; }
    h1 { color: #194132; font-size: 22px; font-weight: 700; margin-bottom: 10px; }
    p { color: #6b7280; font-size: 15px; line-height: 1.6; }
  </style>
</head>
<body>
  <div class="card">
    <div class="icon">✅</div>
    <h1>Payment Authorized</h1>
    <p>Returning you to the HAIN app...</p>
  </div>
  <script>
    window.location.href = "mobile://payment/success";
    setTimeout(function() {
      document.querySelector("p").textContent = "Please close this tab and return to the HAIN app.";
    }, 2000);
  </script>
</body>
</html>`);
});

router.get("/gcash/failed", (req, res) => {
  res.send(`<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
           display: flex; align-items: center; justify-content: center;
           min-height: 100vh; background: #f9fafb; }
    .card { text-align: center; padding: 40px 24px; }
    .icon { font-size: 64px; margin-bottom: 20px; }
    h1 { color: #dc2626; font-size: 22px; font-weight: 700; margin-bottom: 10px; }
    p { color: #6b7280; font-size: 15px; line-height: 1.6; }
  </style>
</head>
<body>
  <div class="card">
    <div class="icon">❌</div>
    <h1>Payment Failed</h1>
    <p>Returning you to the HAIN app...</p>
  </div>
  <script>
    window.location.href = "mobile://payment/failed";
    setTimeout(function() {
      document.querySelector("p").textContent = "Please close this tab and return to the HAIN app.";
    }, 2000);
  </script>
</body>
</html>`);
});

export default router;

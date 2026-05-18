import express from "express";
import { query } from "../../db.js";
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

// ─── INIT TABLE ────────────────────────────────────────────────────────────────

export async function initPendingPaymentsTable() {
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
      const payRes = await fetch(`${PAYMONGO_BASE}/payments`, {
        method: "POST",
        headers: paymongoAuthHeader(),
        body: JSON.stringify({
          data: {
            attributes: {
              amount:   p.amount,
              currency: "PHP",
              source:   { id: sourceId, type: "source" },
              description: `HAIN ${p.plan} ${p.billing_period} subscription`,
            },
          },
        }),
      });

      const payData = await payRes.json();

      if (payRes.ok && payData.data?.attributes?.status === "paid") {
        // DB constraint only allows 'free','premium','pro' — map 'basic' → 'premium'
        const dbTier = p.plan === "basic" ? "premium" : p.plan;
        await query(`UPDATE users SET subscription_tier = $1 WHERE user_id = $2`, [dbTier, p.user_id]);
        await query(
          `UPDATE pending_payments SET status = 'paid', payment_id = $1, updated_at = NOW() WHERE source_id = $2`,
          [payData.data.id, sourceId],
        );
        return res.json({ status: "paid" });
      }

      return res.json({ status: "chargeable" });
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

router.post("/gcash/webhook", async (req, res) => {
  try {
    const eventType = req.body?.data?.attributes?.type;

    if (eventType === "source.chargeable") {
      const sourceId = req.body.data.attributes.data.id;

      const pending = await query(
        `SELECT * FROM pending_payments WHERE source_id = $1 AND status = 'pending' LIMIT 1`,
        [sourceId],
      );

      if (pending.rowCount === 0) return res.sendStatus(200);

      const p = pending.rows[0];

      const payRes = await fetch(`${PAYMONGO_BASE}/payments`, {
        method: "POST",
        headers: paymongoAuthHeader(),
        body: JSON.stringify({
          data: {
            attributes: {
              amount:   p.amount,
              currency: "PHP",
              source:   { id: sourceId, type: "source" },
              description: `HAIN ${p.plan} ${p.billing_period} subscription`,
            },
          },
        }),
      });

      const payData = await payRes.json();

      if (payRes.ok) {
        const dbTier = p.plan === "basic" ? "premium" : p.plan;
        await query(`UPDATE users SET subscription_tier = $1 WHERE user_id = $2`, [dbTier, p.user_id]);
        await query(
          `UPDATE pending_payments SET status = 'paid', payment_id = $1, updated_at = NOW() WHERE source_id = $2`,
          [payData.data?.id, sourceId],
        );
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

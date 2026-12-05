import dotenv from "dotenv";
import { Resend } from "resend";

dotenv.config();

function getResendClient() {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return null;
  return new Resend(apiKey);
}

function getFromAddress() {
  return process.env.RESEND_FROM || "HAIN <noreply@hain.app>";
}

async function sendMail({ to, subject, text, html, attachments, fallbackLog }) {
  const resend = getResendClient();

  if (!resend) {
    console.warn(fallbackLog);
    return { delivered: false, reason: "resend_unavailable" };
  }

  try {
    const { data, error } = await resend.emails.send({
      from: getFromAddress(),
      to,
      subject,
      text,
      html,
      ...(attachments?.length ? { attachments } : {}),
    });

    if (error) {
      console.error(`[email] Failed to send "${subject}" to ${to}:`, error);
      return { delivered: false, reason: "send_failed", message: error.message };
    }

    return { delivered: true, messageId: data?.id ?? null };
  } catch (error) {
    console.error(`[email] Failed to send "${subject}" to ${to}:`, error);
    return {
      delivered: false,
      reason: error?.code || "send_failed",
      message: error?.message || "Unknown email delivery error",
    };
  }
}

// ─── OTP email design ────────────────────────────────────────────────────────
// HAIN theme: dark green header with the Ino mascot, white card, the code
// large and spaced in brand green. Tables + inline styles only — that's what
// Gmail, Outlook and Apple Mail all render the same.

const BRAND_GREEN = "#194132";
const BRAND_GREEN_SOFT = "#c2d4cb";
const BRAND_ORANGE = "#CD6C37";
const FONT = "'Montserrat', 'Segoe UI', Helvetica, Arial, sans-serif";

// The Ino image is served by this server (server.js → /email-assets).
function emailAssetUrl(file) {
  const base = (process.env.EMAIL_ASSET_URL || process.env.SERVER_URL || "https://hain.onrender.com").replace(/\/+$/, "");
  return `${base}/email-assets/${file}`;
}

export function otpEmailHtml({ preheader, title, intro, code, minutes, footnote }) {
  const digits = String(code)
    .split("")
    .map(
      (d) =>
        `<td align="center" style="width:44px;height:56px;font-family:${FONT};font-size:28px;font-weight:700;color:${BRAND_GREEN};background:#ffffff;border:1px solid #dfe6e2;border-radius:12px;">${d}</td>`,
    )
    .join('<td style="width:8px;font-size:0;line-height:0;">&nbsp;</td>');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light">
  <meta name="supported-color-schemes" content="light">
  <title>${title}</title>
  <link href="https://400;600;700&display=swap" rel="stylesheet">
</head>
<body style="margin:0;padding:0;background:#f2f5f3;">
  <!-- Inbox preview line -->
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${preheader}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f2f5f3;">
    <tr>
      <td align="center" style="padding:32px 16px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:20px;overflow:hidden;border:1px solid #e3eae6;">
          <!-- Header -->
          <tr>
            <td align="center" style="background:${BRAND_GREEN};padding:28px 24px 22px;">
              <img src="${emailAssetUrl("ino-chef.png")}" width="96" height="106" alt="Ino, the HAIN kitchen helper" style="display:block;border:0;outline:none;width:96px;height:auto;">
              <div style="font-family:${FONT};font-size:22px;font-weight:700;letter-spacing:4px;color:#ffffff;margin-top:12px;">HAIN</div>
              <div style="font-family:${FONT};font-size:12px;font-style:italic;color:${BRAND_GREEN_SOFT};margin-top:4px;">Less preparation time, more family time!</div>
            </td>
          </tr>
          <!-- Body -->
          <tr>
            <td style="padding:32px 32px 8px;">
              <div style="font-family:${FONT};font-size:22px;font-weight:700;color:#111827;margin:0 0 10px;">${title}</div>
              <div style="font-family:${FONT};font-size:15px;line-height:1.6;color:#4b5563;margin:0 0 24px;">${intro}</div>
              <table role="presentation" cellpadding="0" cellspacing="0" align="center" style="margin:0 auto;">
                <tr>${digits}</tr>
              </table>
              <div style="font-family:${FONT};font-size:13px;color:#6b7280;text-align:center;margin:18px 0 0;">
                This code expires in <strong style="color:#111827;">${minutes} minutes</strong>.
              </div>
            </td>
          </tr>
          <!-- Divider -->
          <tr>
            <td style="padding:24px 32px 0;">
              <div style="height:1px;background:#edf1ef;line-height:1px;font-size:0;">&nbsp;</div>
            </td>
          </tr>
          <!-- Safety note -->
          <tr>
            <td style="padding:18px 32px 30px;">
              <div style="font-family:${FONT};font-size:13px;line-height:1.6;color:#6b7280;">
                ${footnote}<br>
                Never share this code. The HAIN team will never ask you for it.
              </div>
            </td>
          </tr>
        </table>
        <!-- Footer -->
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;">
          <tr>
            <td align="center" style="padding:20px 16px 0;font-family:${FONT};font-size:12px;line-height:1.6;color:#9ca3af;">
              <span style="color:${BRAND_ORANGE};font-weight:600;">HAIN</span> · Your Filipino kitchen companion<br>
              This is an automated email, please don't reply.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

const OTP_MINUTES = 15;

export async function sendVerificationEmail(email, code) {
  return sendMail({
    to: email,
    subject: `${code} is your HAIN verification code`,
    text:
      `Verify your email\n\n` +
      `Use this code to finish creating your HAIN account: ${code}\n\n` +
      `It expires in ${OTP_MINUTES} minutes. Never share this code.\n\n` +
      `Didn't sign up for HAIN? You can ignore this email.`,
    html: otpEmailHtml({
      preheader: `Your HAIN verification code is ${code}. It expires in ${OTP_MINUTES} minutes.`,
      title: "Verify your email",
      intro: "Welcome to HAIN! Enter this code in the app to finish creating your account.",
      code,
      minutes: OTP_MINUTES,
      footnote: "Didn't sign up for HAIN? You can safely ignore this email.",
    }),
    fallbackLog: `[email-verification] SMTP not configured or nodemailer unavailable. Verification code for ${email}: ${code}`,
  });
}

export async function sendPasswordResetEmail(email, code) {
  return sendMail({
    to: email,
    subject: `${code} is your HAIN password reset code`,
    text:
      `Reset your password\n\n` +
      `Use this code to reset your HAIN password: ${code}\n\n` +
      `It expires in ${OTP_MINUTES} minutes. Never share this code.\n\n` +
      `Didn't ask to reset your password? You can ignore this email — your password stays the same.`,
    html: otpEmailHtml({
      preheader: `Your HAIN password reset code is ${code}. It expires in ${OTP_MINUTES} minutes.`,
      title: "Reset your password",
      intro: "We got a request to reset your HAIN password. Enter this code in the app to choose a new one.",
      code,
      minutes: OTP_MINUTES,
      footnote: "Didn't ask to reset your password? You can ignore this email — your password stays the same.",
    }),
    fallbackLog: `[password-reset] SMTP not configured or nodemailer unavailable. Reset code for ${email}: ${code}`,
  });
}

const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** Sends the user's data export (PDF report or JSON file) as an attachment. */
export async function sendDataExportEmail(email, { fileName, content, format = "json", moduleLabels }) {
  const list = moduleLabels.map((label) => `<li>${escapeHtml(label)}</li>`).join("");
  const what =
    format === "pdf"
      ? "It is a PDF report you can open on any phone or computer."
      : "It is a JSON file you can open in any text editor.";
  return sendMail({
    to: email,
    subject: "Your HAIN data export",
    text:
      `Here is the copy of your HAIN data you requested.\n\n` +
      `Included: ${moduleLabels.join(", ")}.\n\n` +
      `The file ${fileName} is attached. ${what}\n\n` +
      `If you didn't request this, change your HAIN password.`,
    html: `
      <div style="font-family: Arial, sans-serif; color: #111827; line-height: 1.6;">
        <h2 style="margin-bottom: 12px;">Your HAIN data export</h2>
        <p style="margin: 0 0 12px;">Here is the copy of your HAIN data you requested. It includes:</p>
        <ul style="margin: 0 0 12px; padding-left: 20px;">${list}</ul>
        <p style="margin: 0 0 12px;">The file <strong>${escapeHtml(fileName)}</strong> is attached. ${what}</p>
        <p style="margin: 16px 0 0; color: #6b7280; font-size: 13px;">If you didn't request this, change your HAIN password.</p>
      </div>
    `,
    attachments: [{ filename: fileName, content }],
    fallbackLog: `[data-export] Resend not configured. Data export for ${email} was not emailed.`,
  });
}

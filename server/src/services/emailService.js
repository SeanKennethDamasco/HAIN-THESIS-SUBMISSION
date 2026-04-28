import dotenv from "dotenv";

dotenv.config();

let nodemailerModulePromise = null;
let transporterPromise = null;

async function loadNodemailer() {
  if (!nodemailerModulePromise) {
    nodemailerModulePromise = import("nodemailer").catch(() => null);
  }

  const mod = await nodemailerModulePromise;
  return mod?.default ?? mod;
}

async function getTransporter() {
  if (!transporterPromise) {
    transporterPromise = (async () => {
      const smtp = getSmtpConfig();
      const nodemailer = await loadNodemailer();

      if (!smtp || !nodemailer) {
        return null;
      }

      return nodemailer.createTransport({
        host: smtp.host,
        port: smtp.port,
        secure: smtp.secure,
        auth: smtp.auth,
      });
    })().catch((error) => {
      transporterPromise = null;
      throw error;
    });
  }

  return transporterPromise;
}

function getSmtpConfig() {
  const host = process.env.SMTP_HOST;
  const port = Number(process.env.SMTP_PORT || 587);
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  const from = process.env.SMTP_FROM;

  if (!host || !user || !pass || !from) return null;

  return {
    host,
    port,
    secure: port === 465,
    auth: { user, pass },
    from,
  };
}

async function sendMail({ to, subject, text, html, fallbackLog }) {
  const smtp = getSmtpConfig();
  const transporter = await getTransporter();

  if (!smtp || !transporter) {
    console.warn(fallbackLog);
    return { delivered: false, reason: "smtp_unavailable" };
  }

  try {
    const info = await transporter.sendMail({
      from: smtp.from,
      to,
      subject,
      text,
      html,
    });

    return {
      delivered: true,
      messageId: info?.messageId ?? null,
      response: info?.response ?? null,
    };
  } catch (error) {
    console.error(`[email] Failed to send "${subject}" to ${to}:`, error);
    return {
      delivered: false,
      reason: error?.code || "send_failed",
      message: error?.message || "Unknown email delivery error",
    };
  }
}

export async function sendVerificationEmail(email, code) {
  return sendMail({
    to: email,
    subject: "Verify your HAIN account",
    text: `Your HAIN verification code is ${code}. This code expires in 15 minutes.`,
    html: `
      <div style="font-family: Arial, sans-serif; color: #111827; line-height: 1.6;">
        <h2 style="margin-bottom: 12px;">Verify your HAIN account</h2>
        <p style="margin: 0 0 12px;">Use this verification code to finish activating your account:</p>
        <div style="display: inline-block; padding: 12px 18px; font-size: 24px; font-weight: 700; letter-spacing: 4px; background: #f3f4f6; border-radius: 12px;">
          ${code}
        </div>
        <p style="margin: 16px 0 0;">This code expires in 15 minutes.</p>
      </div>
    `,
    fallbackLog: `[email-verification] SMTP not configured or nodemailer unavailable. Verification code for ${email}: ${code}`,
  });
}

export async function sendPasswordResetEmail(email, code) {
  return sendMail({
    to: email,
    subject: "Reset your HAIN password",
    text: `Your HAIN password reset code is ${code}. This code expires in 15 minutes.`,
    html: `
      <div style="font-family: Arial, sans-serif; color: #111827; line-height: 1.6;">
        <h2 style="margin-bottom: 12px;">Reset your HAIN password</h2>
        <p style="margin: 0 0 12px;">Use this code to reset your password:</p>
        <div style="display: inline-block; padding: 12px 18px; font-size: 24px; font-weight: 700; letter-spacing: 4px; background: #f3f4f6; border-radius: 12px;">
          ${code}
        </div>
        <p style="margin: 16px 0 0;">This code expires in 15 minutes.</p>
      </div>
    `,
    fallbackLog: `[password-reset] SMTP not configured or nodemailer unavailable. Reset code for ${email}: ${code}`,
  });
}

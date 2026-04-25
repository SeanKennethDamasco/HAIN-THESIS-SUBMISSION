import dotenv from "dotenv";

dotenv.config();

let nodemailerModulePromise = null;

async function loadNodemailer() {
  if (!nodemailerModulePromise) {
    nodemailerModulePromise = import("nodemailer").catch(() => null);
  }

  const mod = await nodemailerModulePromise;
  return mod?.default ?? mod;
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

export async function sendVerificationEmail(email, code) {
  const smtp = getSmtpConfig();
  const nodemailer = await loadNodemailer();

  if (!smtp || !nodemailer) {
    console.warn(
      `[email-verification] SMTP not configured or nodemailer unavailable. Verification code for ${email}: ${code}`,
    );
    return { delivered: false };
  }

  const transporter = nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    auth: smtp.auth,
  });

  await transporter.sendMail({
    from: smtp.from,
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
  });

  return { delivered: true };
}

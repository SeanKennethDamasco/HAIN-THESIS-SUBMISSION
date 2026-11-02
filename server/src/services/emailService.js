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

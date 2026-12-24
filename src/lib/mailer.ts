import nodemailer, { type Transporter } from "nodemailer";

export interface SendMailOptions {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

let cachedTransporter: Transporter | null = null;

function getTransporter(): Transporter | null {
  const host = process.env.SMTP_HOST?.trim();
  if (!host) {
    return null;
  }

  if (cachedTransporter) {
    return cachedTransporter;
  }

  const port = Number.parseInt(process.env.SMTP_PORT ?? "587", 10);
  const secure = process.env.SMTP_SECURE === "true" || port === 465;
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASS?.trim();

  cachedTransporter = nodemailer.createTransport({
    host,
    port: Number.isNaN(port) ? 587 : port,
    secure,
    ...(user && pass ? { auth: { user, pass } } : {}),
  });

  return cachedTransporter;
}

/**
 * Sends a transactional email (verification or password reset) via SMTP.
 * When SMTP_HOST is not configured in local development, logs the payload
 * so auth flows remain testable without an external mail server.
 */
export async function sendTransactionalEmail(
  options: SendMailOptions,
): Promise<void> {
  const transporter = getTransporter();
  const from =
    process.env.SMTP_FROM?.trim() ?? "CertifiCat <no-reply@certificat.local>";

  if (!transporter) {
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        "SMTP_HOST is not configured. Configure SMTP environment variables to send transactional emails.",
      );
    }
    console.info(
      `[mailer:dev] To: ${options.to} | Subject: ${options.subject}\n${options.text}`,
    );
    return;
  }

  await transporter.sendMail({
    from,
    to: options.to,
    subject: options.subject,
    text: options.text,
    html: options.html,
  });
}

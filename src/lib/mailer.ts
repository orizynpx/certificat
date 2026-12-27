import nodemailer, { type Transporter } from "nodemailer";

export interface SendMailOptions {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

let cachedTransporter: Transporter | null = null;

function readEnv(...names: string[]): string | undefined {
  for (const name of names) {
    const value = process.env[name]?.trim();
    if (value) return value;
  }
  return undefined;
}

function getTransporter(): Transporter | null {
  const host = readEnv("AUTH_MAILER_SMTP_HOST", "SMTP_HOST");
  if (!host) {
    return null;
  }

  if (cachedTransporter) {
    return cachedTransporter;
  }

  const port = Number.parseInt(
    readEnv("AUTH_MAILER_SMTP_PORT", "SMTP_PORT") ?? "587",
    10,
  );
  const secure =
    readEnv("AUTH_MAILER_SMTP_SECURE", "SMTP_SECURE") === "true" ||
    port === 465;
  const user = readEnv("AUTH_MAILER_USER", "SMTP_USER");
  const pass = readEnv("AUTH_MAILER_PASS", "SMTP_PASS");

  cachedTransporter = nodemailer.createTransport({
    host,
    port: Number.isNaN(port) ? 587 : port,
    secure,
    ...(user && pass ? { auth: { user, pass } } : {}),
  });

  return cachedTransporter;
}

/**
 * Sends a transactional email (password reset) via SMTP.
 * Reads the documented `AUTH_MAILER_*` variables with `SMTP_*` fallbacks.
 * When no SMTP host is configured in local development, logs the payload
 * so auth flows remain testable without an external mail server.
 */
export async function sendTransactionalEmail(
  options: SendMailOptions,
): Promise<void> {
  if (readEnv("AUTH_MAILER_CONSOLE_MODE") === "true") {
    console.info(
      `[mailer:console] To: ${options.to} | Subject: ${options.subject}\n${options.text}`,
    );
    return;
  }

  const transporter = getTransporter();
  const from =
    readEnv("AUTH_MAILER_FROM", "SMTP_FROM") ??
    "CertifiCat <no-reply@certificat.local>";

  if (!transporter) {
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        "AUTH_MAILER_SMTP_HOST is not configured. Configure SMTP environment variables, or set AUTH_MAILER_CONSOLE_MODE=true to print emails to the server logs.",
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

import nodemailer from 'nodemailer';

export const DEFAULT_SUPPORT_EMAIL = 'support@startbill.ca';

export interface ContactNotificationPayload {
  referenceId: string;
  name: string;
  email: string;
  subject: string;
  message: string;
  createdAt: string;
}

export interface SendContactEmailsResult {
  configured: boolean;
  provider: 'resend' | 'smtp' | 'none';
  notificationSent: boolean;
  confirmationSent: boolean;
  recipient: string;
  error?: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

export function getSupportRecipientEmail(): string {
  const configured = (process.env.SUPPORT_EMAIL || '').trim().toLowerCase();
  if (configured && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(configured)) {
    return configured;
  }
  return DEFAULT_SUPPORT_EMAIL;
}

function getFromAddress(): string {
  const configured = sanitizeHeaderValue(process.env.EMAIL_FROM || '');
  if (configured) return configured;
  const smtpUser = sanitizeHeaderValue(process.env.SMTP_USER || '');
  if (smtpUser && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(smtpUser)) {
    return `StartBill Support <${smtpUser}>`;
  }
  return `StartBill Support <${getSupportRecipientEmail()}>`;
}

function buildSupportNotificationContent(payload: ContactNotificationPayload) {
  const safeRef = escapeHtml(payload.referenceId);
  const safeName = escapeHtml(payload.name);
  const safeEmail = escapeHtml(payload.email);
  const safeSubject = escapeHtml(payload.subject);
  const safeMessage = escapeHtml(payload.message).replace(/\n/g, '<br/>');
  const safeDate = escapeHtml(payload.createdAt);

  const emailSubject = `[${sanitizeHeaderValue(payload.referenceId)}] ${sanitizeHeaderValue(payload.subject)} — ${sanitizeHeaderValue(payload.name)}`;

  const text = [
    `Nouvelle demande Service client StartBill`,
    `Référence : ${payload.referenceId}`,
    `Date : ${payload.createdAt}`,
    `Nom : ${payload.name}`,
    `Courriel : ${payload.email}`,
    `Sujet : ${payload.subject}`,
    ``,
    `Message :`,
    payload.message,
  ].join('\n');

  const html = `
    <div style="font-family: Arial, Helvetica, sans-serif; max-width: 640px; margin: 0 auto; color: #0f172a; line-height: 1.5;">
      <div style="background: #2563eb; color: #ffffff; padding: 16px 20px; border-radius: 10px 10px 0 0;">
        <h2 style="margin: 0; font-size: 18px;">Nouvelle demande Service client</h2>
        <p style="margin: 4px 0 0; font-size: 12px; opacity: 0.9;">Référence : ${safeRef}</p>
      </div>
      <div style="border: 1px solid #e2e8f0; border-top: none; padding: 20px; border-radius: 0 0 10px 10px; background: #ffffff;">
        <table style="width: 100%; border-collapse: collapse; font-size: 14px; margin-bottom: 16px;">
          <tr>
            <td style="padding: 6px 0; color: #64748b; width: 120px;"><strong>Nom :</strong></td>
            <td style="padding: 6px 0;">${safeName}</td>
          </tr>
          <tr>
            <td style="padding: 6px 0; color: #64748b;"><strong>Courriel :</strong></td>
            <td style="padding: 6px 0;"><a href="mailto:${safeEmail}" style="color: #2563eb;">${safeEmail}</a></td>
          </tr>
          <tr>
            <td style="padding: 6px 0; color: #64748b;"><strong>Sujet :</strong></td>
            <td style="padding: 6px 0;">${safeSubject}</td>
          </tr>
          <tr>
            <td style="padding: 6px 0; color: #64748b;"><strong>Date (UTC) :</strong></td>
            <td style="padding: 6px 0;">${safeDate}</td>
          </tr>
        </table>
        <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px; font-size: 14px;">
          ${safeMessage}
        </div>
        <p style="margin: 16px 0 0; font-size: 12px; color: #64748b;">
          Répondez directement à ce courriel pour écrire au client (${safeEmail}).
        </p>
      </div>
    </div>
  `.trim();

  return { emailSubject, text, html };
}

function buildCustomerConfirmationContent(payload: ContactNotificationPayload, supportEmail: string) {
  const safeRef = escapeHtml(payload.referenceId);
  const safeName = escapeHtml(payload.name);
  const safeSubject = escapeHtml(payload.subject);
  const safeSupportEmail = escapeHtml(supportEmail);

  const emailSubject = `Confirmation de votre demande StartBill (${sanitizeHeaderValue(payload.referenceId)})`;

  const text = [
    `Bonjour ${payload.name},`,
    ``,
    `Nous avons bien reçu votre demande au Service client StartBill.`,
    `Numéro de référence : ${payload.referenceId}`,
    `Sujet : ${payload.subject}`,
    ``,
    `Notre équipe vous répondra dès que possible depuis ${supportEmail}.`,
    ``,
    `Merci,`,
    `L'équipe StartBill INC.`,
  ].join('\n');

  const html = `
    <div style="font-family: Arial, Helvetica, sans-serif; max-width: 600px; margin: 0 auto; color: #0f172a; line-height: 1.6;">
      <h2 style="color: #2563eb; margin-bottom: 8px;">Demande bien reçue</h2>
      <p>Bonjour ${safeName},</p>
      <p>Nous avons bien reçu votre message concernant <strong>${safeSubject}</strong>.</p>
      <p style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px 14px; font-size: 14px;">
        <strong>Numéro de référence :</strong> ${safeRef}
      </p>
      <p>Notre équipe du service client vous répondra dès que possible à partir de <a href="mailto:${safeSupportEmail}" style="color: #2563eb;">${safeSupportEmail}</a>.</p>
      <p style="font-size: 12px; color: #64748b; margin-top: 24px;">STARTBILL INC. — Service client Canada</p>
    </div>
  `.trim();

  return { emailSubject, text, html };
}

async function sendViaResend(params: {
  apiKey: string;
  from: string;
  to: string;
  replyTo?: string;
  subject: string;
  text: string;
  html: string;
}): Promise<void> {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: params.from,
      to: [params.to],
      ...(params.replyTo ? { reply_to: params.replyTo } : {}),
      subject: params.subject,
      text: params.text,
      html: params.html,
    }),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Resend HTTP ${res.status}: ${errText.slice(0, 200)}`);
  }
}

export async function sendContactFormEmails(
  payload: ContactNotificationPayload
): Promise<SendContactEmailsResult> {
  const recipient = getSupportRecipientEmail();
  const from = getFromAddress();
  const notification = buildSupportNotificationContent(payload);
  const confirmation = buildCustomerConfirmationContent(payload, recipient);

  const resendApiKey = (process.env.RESEND_API_KEY || '').trim();
  if (resendApiKey) {
    try {
      await sendViaResend({
        apiKey: resendApiKey,
        from,
        to: recipient,
        replyTo: payload.email,
        subject: notification.emailSubject,
        text: notification.text,
        html: notification.html,
      });
      let confirmationSent = false;
      try {
        await sendViaResend({
          apiKey: resendApiKey,
          from,
          to: payload.email,
          replyTo: recipient,
          subject: confirmation.emailSubject,
          text: confirmation.text,
          html: confirmation.html,
        });
        confirmationSent = true;
      } catch (confErr) {
        console.warn('[Mailer] Customer confirmation email failed:', confErr);
      }
      return { configured: true, provider: 'resend', notificationSent: true, confirmationSent, recipient };
    } catch (err: any) {
      console.error('[Mailer] Resend delivery failed:', err?.message || err);
      return {
        configured: true,
        provider: 'resend',
        notificationSent: false,
        confirmationSent: false,
        recipient,
        error: 'Échec de transmission courriel via Resend.',
      };
    }
  }

  const smtpHost = (process.env.SMTP_HOST || '').trim();
  const smtpUser = (process.env.SMTP_USER || '').trim();
  const smtpPass = (process.env.SMTP_PASS || '').trim();
  if (smtpHost && smtpUser && smtpPass) {
    const smtpPort = Number(process.env.SMTP_PORT) || 465;
    const smtpSecure =
      process.env.SMTP_SECURE !== undefined
        ? String(process.env.SMTP_SECURE).toLowerCase() === 'true'
        : smtpPort === 465;

    try {
      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port: smtpPort,
        secure: smtpSecure,
        auth: { user: smtpUser, pass: smtpPass },
        connectionTimeout: 10000,
        socketTimeout: 15000,
      });

      await transporter.sendMail({
        from,
        to: recipient,
        replyTo: payload.email,
        subject: notification.emailSubject,
        text: notification.text,
        html: notification.html,
      });

      let confirmationSent = false;
      try {
        await transporter.sendMail({
          from,
          to: payload.email,
          replyTo: recipient,
          subject: confirmation.emailSubject,
          text: confirmation.text,
          html: confirmation.html,
        });
        confirmationSent = true;
      } catch (confErr) {
        console.warn('[Mailer] Customer confirmation SMTP email failed:', confErr);
      }

      return { configured: true, provider: 'smtp', notificationSent: true, confirmationSent, recipient };
    } catch (err: any) {
      console.error('[Mailer] SMTP delivery failed:', err?.message || err);
      return {
        configured: true,
        provider: 'smtp',
        notificationSent: false,
        confirmationSent: false,
        recipient,
        error: 'Échec de transmission courriel via SMTP.',
      };
    }
  }

  return {
    configured: false,
    provider: 'none',
    notificationSent: false,
    confirmationSent: false,
    recipient,
  };
}

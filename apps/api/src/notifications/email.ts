import nodemailer from 'nodemailer';
import { env } from '../config/env.js';

export interface SendEmailInput {
  to: string;
  subject: string;
  text: string;
}

export interface SendEmailResult {
  delivered: boolean;
  provider: 'smtp' | 'resend' | 'preview';
  messageId?: string;
  note?: string;
}

/**
 * Deliver email via Gmail SMTP (App Password) or Resend HTTP API.
 * Falls back to preview mode when neither email credential is configured.
 */
export async function sendWorkflowEmail(input: SendEmailInput): Promise<SendEmailResult> {
  if (env.SMTP_USER && env.SMTP_PASS) {
    const transporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_PORT === 465,
      auth: {
        user: env.SMTP_USER,
        pass: env.SMTP_PASS.replace(/\s+/g, ''),
      },
    });

    const info = await transporter.sendMail({
      from: env.SMTP_FROM || env.SMTP_USER,
      to: input.to,
      subject: input.subject,
      text: input.text,
    });

    return {
      delivered: true,
      provider: 'smtp',
      messageId: info.messageId,
    };
  }

  if (env.RESEND_API_KEY) {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: env.SMTP_FROM || 'Nodus <onboarding@resend.dev>',
        to: [input.to],
        subject: input.subject,
        text: input.text,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
    if (!res.ok) {
      throw new Error(data.message || `Resend API error (${res.status})`);
    }
    return {
      delivered: true,
      provider: 'resend',
      messageId: data.id,
    };
  }

  return {
    delivered: false,
    provider: 'preview',
    note: 'Add SMTP_USER + SMTP_PASS (Gmail App Password) or RESEND_API_KEY in .env to send live emails.',
  };
}

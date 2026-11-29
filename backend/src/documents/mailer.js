import nodemailer from 'nodemailer';

export function createMailer() {
  const {SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, SMTP_SECURE, SMTP_FROM} = process.env;
  if (!SMTP_HOST || !SMTP_PORT || !SMTP_FROM) {
    const error = new Error('Email delivery is not configured. Set SMTP_HOST, SMTP_PORT, and SMTP_FROM.');
    error.status = 503;
    throw error;
  }
  const transport = nodemailer.createTransport({
    host: SMTP_HOST,
    port: Number(SMTP_PORT),
    secure: SMTP_SECURE === 'true',
    auth: SMTP_USER ? {user: SMTP_USER, pass: SMTP_PASSWORD || ''} : undefined,
  });
  return {transport, from: SMTP_FROM};
}

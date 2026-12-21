import nodemailer from 'nodemailer';
import HrSettingsModel, { HR_SETTINGS_KEY } from '../models/HrSettings.js';

/** Where mail for this person goes: their chosen notification address, or their login email when they have not set one. */
export const resolveRecipient = (user) => (user?.notificationEmail || user?.email || '').trim();

/**
 * Sends one email through the SMTP server an Admin configured on the HR Settings screen (never falls back to a
 * server-side default - see the HR plan's "SMTP for all mail setup by admin"). Never throws: a missing config or a
 * failed send both come back as { success: false, message }, so a caller can report it without a try/catch.
 */
export const sendMail = async ({ to, subject, html, text }) => {
  if (!to) return { success: false, message: 'No recipient email address.' };

  const settings = await HrSettingsModel.findOne({ key: HR_SETTINGS_KEY }).select('+smtp.pass');
  const smtp = settings?.smtp;
  if (!smtp?.host || !smtp?.fromAddress) {
    return { success: false, message: 'SMTP is not configured yet. Set it up on the HR Settings screen.' };
  }

  try {
    const transport = nodemailer.createTransport({
      host: smtp.host,
      port: smtp.port || 587,
      secure: Boolean(smtp.secure),
      auth: smtp.user ? { user: smtp.user, pass: smtp.pass } : undefined
    });
    await transport.sendMail({
      from: smtp.fromName ? `"${smtp.fromName}" <${smtp.fromAddress}>` : smtp.fromAddress,
      to,
      subject,
      html,
      text: text || undefined
    });
    return { success: true, message: 'Email sent.' };
  } catch (error) {
    return { success: false, message: `Could not send the email: ${error.message}` };
  }
};

export default sendMail;

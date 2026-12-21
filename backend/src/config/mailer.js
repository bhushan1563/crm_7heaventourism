import nodemailer from 'nodemailer';
import HrSettingsModel, { HR_SETTINGS_KEY } from '../models/HrSettings.js';

/** Where mail for this person goes: their chosen notification address, or their login email when they have not set one. */
export const resolveRecipient = (user) => (user?.notificationEmail || user?.email || '').trim();

/**
 * Sends one email through the SMTP server an Admin configured on the HR Settings screen (never falls back to a
 * server-side default - see the HR plan's "SMTP for all mail setup by admin"). Never throws: a missing config or a
 * failed send both come back as { success: false, message }, so a caller can report it without a try/catch.
 */
/** The app address an Admin set in HR Settings (else the APP_URL environment value, else none): what email links point at. */
export const getAppUrl = async () => {
  try {
    const settings = await HrSettingsModel.findOne({ key: HR_SETTINGS_KEY }).select('appUrl');
    return settings?.appUrl || String(process.env.APP_URL || '').replace(/\/+$/, '');
  } catch {
    return '';
  }
};

/** An email failure in words an Admin can act on (the raw network/SMTP text is kept after it, for whoever has to dig deeper). */
export const explainMailError = (error) => {
  const code = error?.code || '';
  const raw = error?.message || 'unknown error';
  if (code === 'EAUTH' || error?.responseCode === 535) return `The mail server refused the username or password. For Gmail, use an App password (not your normal password). (${raw})`;
  if (code === 'ECONNREFUSED' || code === 'ENOTFOUND' || code === 'EDNS') return `The mail server could not be reached - check the Host and Port. (${raw})`;
  if (code === 'ETIMEDOUT' || code === 'ESOCKET' || code === 'ECONNECTION') return `The mail server did not answer - check the Host, Port and the Use TLS box (port 465 needs it on, 587 off). (${raw})`;
  if (code === 'EENVELOPE') return `The from or to address was refused by the mail server. (${raw})`;
  return `Could not send the email: ${raw}`;
};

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
      secure: Boolean(smtp.secure) || Number(smtp.port) === 465, // port 465 is always the encrypted-from-the-start kind; 587 upgrades itself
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
    return { success: false, message: explainMailError(error) };
  }
};

export default sendMail;

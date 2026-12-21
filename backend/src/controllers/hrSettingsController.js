import HrSettingsModel, { HR_SETTINGS_KEY } from '../models/HrSettings.js';
import { friendlyMessage } from '../utils/errors.js';
import { cleanPayslipSettings } from '../utils/payslipSettings.js';
import { appLinkHtml, cleanAppUrl } from '../utils/appUrl.js';
import { sendMail, resolveRecipient, getAppUrl } from '../config/mailer.js';

const MAX_TEST_LOG = 10;

const fail = (res, message) => res.status(200).json({ success: false, message });
const fullName = (user) => `${user.firstName} ${user.lastName}`.trim();

/** Creates the one settings row with its schema defaults the first time anything asks for it. Exported so other
 * controllers (attendance's lateness check) read the same live policy instead of a hard-coded copy of it. */
export const getOrCreateHrSettings = () =>
  HrSettingsModel.findOneAndUpdate(
    { key: HR_SETTINGS_KEY },
    { $setOnInsert: { key: HR_SETTINGS_KEY } },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  );

/** Whether geolocation should even be requested from the browser, for login/logout and attendance check-in/out.
 * Deliberately public (no rights check) - the login page itself needs this before anyone is signed in, and every
 * signed-in employee (not just Admins, who alone may read the rest of HR Settings) needs it for their own
 * check-in. Nothing sensitive is in the response: just the one on/off switch. */
export const getLocationFlag = async (req, res) => {
  try {
    const settings = await getOrCreateHrSettings();
    res.json({ success: true, enabled: Boolean(settings.locationTrackingEnabled) });
  } catch (error) {
    res.json({ success: true, enabled: true }); // fails open: never block login/attendance over this lookup
  }
};

/** The settings as sent to the screen: the SMTP password itself never leaves the server, only whether one is saved. */
const withPasswordFlag = async (settings) => {
  const withPass = await HrSettingsModel.findOne({ key: HR_SETTINGS_KEY }).select('+smtp.pass').lean();
  return { ...settings.toObject(), smtp: { ...settings.toObject().smtp, pass: undefined, hasPassword: Boolean(withPass?.smtp?.pass) } };
};

export const getHrSettings = async (req, res) => {
  try {
    const settings = await getOrCreateHrSettings();
    res.json({ success: true, data: await withPasswordFlag(settings) });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to load HR settings'));
  }
};

export const updateHrSettings = async (req, res) => {
  try {
    const { weeklyOffDays, shiftStart, shiftEnd, lateGraceMinutes, payslipDrawDay, smtp, locationTrackingEnabled, payslip, appUrl } = req.body;
    const update = { updatedBy: String(req.user._id), updatedByName: fullName(req.user) };
    if (weeklyOffDays !== undefined) update.weeklyOffDays = weeklyOffDays;
    if (shiftStart !== undefined) update.shiftStart = shiftStart;
    if (shiftEnd !== undefined) update.shiftEnd = shiftEnd;
    if (lateGraceMinutes !== undefined) update.lateGraceMinutes = lateGraceMinutes;
    if (payslipDrawDay !== undefined) update.payslipDrawDay = payslipDrawDay;
    if (smtp !== undefined) {
      if (!smtp || typeof smtp !== 'object' || Array.isArray(smtp)) return fail(res, 'The email settings are not valid.');
      // Field by field (never the whole block): sending the form without a password must keep the saved one.
      const text = (v) => String(v ?? '').trim();
      for (const key of ['host', 'user', 'fromAddress', 'fromName', 'pass']) {
        if (smtp[key] !== undefined && typeof smtp[key] !== 'string') return fail(res, 'The email settings are not valid.');
      }
      for (const key of ['host', 'user', 'fromAddress', 'fromName']) if (smtp[key] !== undefined) update[`smtp.${key}`] = text(smtp[key]).slice(0, 200);
      if (smtp.port !== undefined) {
        const port = Number(smtp.port);
        if (!Number.isInteger(port) || port < 1 || port > 65535) return fail(res, 'The port must be a number between 1 and 65535 (587 for most providers).');
        update['smtp.port'] = port;
      }
      if (smtp.secure !== undefined) update['smtp.secure'] = Boolean(smtp.secure);
      if (typeof smtp.pass === 'string' && smtp.pass !== '') update['smtp.pass'] = smtp.pass.replace(/\s+/g, ''); // Google shows App passwords in groups of four letters
    }
    if (locationTrackingEnabled !== undefined) update.locationTrackingEnabled = Boolean(locationTrackingEnabled);
    if (appUrl !== undefined) {
      const cleaned = cleanAppUrl(appUrl);
      if (cleaned.error) return fail(res, cleaned.error);
      update.appUrl = cleaned.value;
    }
    if (payslip !== undefined) {
      const cleaned = cleanPayslipSettings(payslip);
      if (cleaned.error) return fail(res, cleaned.error);
      // Only the parts that were sent are replaced (dotted paths), so saving the letterhead never wipes the salary structure.
      for (const [part, value] of Object.entries(cleaned.value)) {
        if (part === 'company') for (const [k, v] of Object.entries(value)) update[`payslip.company.${k}`] = v;
        else if (part === 'defaultStructure' && value.earnings === undefined) update['payslip.defaultStructure.enabled'] = value.enabled; // just the switch
        else if (part === 'defaultStructure') update['payslip.defaultStructure'] = value;
        else update[`payslip.${part}`] = value;
      }
    }

    const settings = await HrSettingsModel.findOneAndUpdate(
      { key: HR_SETTINGS_KEY },
      { $set: update, $setOnInsert: { key: HR_SETTINGS_KEY } },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
    );
    res.json({ success: true, message: 'HR settings saved.', data: await withPasswordFlag(settings) });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to save HR settings'));
  }
};

/** Sends a one-line test email to the requesting Admin's own address, using whatever SMTP config is currently
 * saved (including any unsaved-but-just-submitted values), and records the outcome in smtpTestLog. */
export const sendTestEmail = async (req, res) => {
  try {
    const to = resolveRecipient(req.user);
    const result = await sendMail({
      to,
      subject: '7Heaven HR - test email',
      text: 'This is a test email from the 7Heaven HR Settings screen. If you received this, SMTP is configured correctly.',
      html: `<p>This is a test email from the 7Heaven HR Settings screen. If you received this, email is set up correctly.</p>${appLinkHtml(await getAppUrl(), '/hr/settings', 'Open HR Settings')}`
    });

    const settings = await HrSettingsModel.findOneAndUpdate(
      { key: HR_SETTINGS_KEY },
      {
        $push: {
          smtpTestLog: {
            $each: [{ at: new Date(), to, success: result.success, message: result.message }],
            $position: 0,
            $slice: MAX_TEST_LOG
          }
        }
      },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );

    res.json({ success: result.success, message: result.message, data: await withPasswordFlag(settings) });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to send the test email'));
  }
};

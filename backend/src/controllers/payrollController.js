import PayslipModel from '../models/Payslip.js';
import UserModel from '../models/User.js';
import { sendMail, resolveRecipient, getAppUrl } from '../config/mailer.js';
import { appLinkHtml } from '../utils/appUrl.js';
import { amountInWords } from '../utils/numberWords.js';
import { friendlyMessage } from '../utils/errors.js';
import { isAdminRole } from '../utils/security.js';
import { notifyUser } from '../utils/notify.js';
import { cleanStructure, cleanLines, DEFAULT_COMPANY, DEFAULT_FOOTER } from '../utils/payslipSettings.js';
import { DEFAULT_COMPONENTS, legacyFromLines, linesFromLegacy, linesOfPayslip, totalsFromLines } from '../utils/payslipLines.js';
import { getOrCreateHrSettings } from './hrSettingsController.js';

const MONTH_NAME = ['', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const fail = (res, message) => res.status(200).json({ success: false, message });
const sum = (...values) => values.reduce((total, v) => total + (Number(v) || 0), 0);

const totalsOf = ({ earnings = {}, contributions = {}, deductions = {} }) => {
  const grossEarnings = sum(earnings.basicDA, earnings.hra, earnings.cca, earnings.otherAllowances);
  const totalDeductions = sum(contributions.pfEmployee, deductions.professionalTax, deductions.incomeTax, deductions.otherDeductions);
  const netPayable = Math.max(0, grossEarnings - totalDeductions);
  return { grossEarnings, totalDeductions, netPayable };
};

/**
 * The one place a payslip is actually written - shared by the Admin's "Generate" button (below) and the monthly
 * auto-generation job (jobs/payslipMailer.js), so both ways of creating one compute totals the same way and notify
 * the employee the same way. `actor` is `{ id, name }`; the job passes a system actor since there is no signed-in
 * admin behind a cron tick.
 */
export const createOrUpdatePayslip = async ({ userId, month, year, earnings, contributions, deductions, lines, actor }) => {
  // The payslip is a list of named lines. Callers that still send the old fixed fields are converted; either way the totals
  // are worked out here from the lines, and the old fixed fields are kept in step for the default lines.
  const payslipLines = Array.isArray(lines) && lines.length ? lines : linesFromLegacy({ earnings, contributions, deductions });
  const parts = legacyFromLines(payslipLines);
  const totals = totalsFromLines(payslipLines);

  const payslip = await PayslipModel.findOneAndUpdate(
    { user: userId, month, year },
    {
      $set: {
        ...parts,
        lines: payslipLines,
        ...totals,
        netPayableWords: amountInWords(totals.netPayable),
        generatedAt: new Date(),
        generatedBy: actor?.id || '',
        generatedByName: actor?.name || '',
        emailedAt: null
      }
    },
    { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
  );
  notifyUser(userId, {
    type: 'payslip_ready',
    title: `Your payslip for ${MONTH_NAME[month]} ${year} is ready`,
    body: `Net payable: Rs ${totals.netPayable.toLocaleString('en-IN')}.`,
    link: '/hr/payroll'
  }).catch(() => {});
  return payslip;
};

/** Generates (or regenerates) one person's payslip for one month. Totals are always recomputed, never trusted as typed. */
export const generatePayslip = async (req, res) => {
  try {
    const { userId, month, year, earnings, contributions, deductions, lines } = req.body;
    const m = Number(month);
    const y = Number(year);
    if (!userId) return fail(res, 'Please choose an employee.');
    if (!(m >= 1 && m <= 12)) return fail(res, 'Please choose a valid month.');
    if (!(y >= 2000 && y <= 2100)) return fail(res, 'Please choose a valid year.');

    const employee = await UserModel.findById(userId);
    if (!employee || employee.deleted) return fail(res, 'Employee not found.');
    // Every line is checked: a number pasted into the wrong box must never become someone's payslip.
    // New clients send `lines` (any names the company wants); old ones send the fixed fields. Both are fully checked.
    let checkedLines;
    let checked;
    if (lines !== undefined) {
      checkedLines = cleanLines(lines);
      if (checkedLines.error) return fail(res, checkedLines.error);
    } else {
      checked = cleanStructure({ earnings, contributions, deductions });
      if (checked.error) return fail(res, checked.error);
    }

    const payslip = await createOrUpdatePayslip({
      userId, month: m, year: y, ...(checkedLines ? { lines: checkedLines.value.lines } : checked.value),
      actor: { id: String(req.user._id), name: `${req.user.firstName} ${req.user.lastName}`.trim() }
    });
    res.json({ success: true, message: 'Payslip generated.', data: payslip });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to generate the payslip'));
  }
};

/** An employee sees only their own; an Admin can ask for anyone's with ?userId=. `user` is populated (name,
 * employee ID, role, department) so a payslip PDF can be built client-side without a second round trip. */
export const listPayslips = async (req, res) => {
  try {
    const userId = isAdminRole(req.user.role) && req.query.userId ? req.query.userId : req.user._id;
    const query = { user: userId };
    if (req.query.year) query.year = Number(req.query.year);
    const payslips = await PayslipModel.find(query)
      .sort({ year: -1, month: -1 })
      .populate({ path: 'user', select: 'firstName lastName email employeeId role department', populate: { path: 'department', select: 'name' } });
    // The letterhead and footer line the payslip prints (set by an Admin in HR Settings) travel with the list, so an
    // employee - who cannot read HR Settings - still sees their own payslip exactly as the company wants it.
    const settings = await getOrCreateHrSettings();
    const company = { ...DEFAULT_COMPANY, ...(settings.payslip?.company?.toObject?.() || settings.payslip?.company || {}) };
    // every payslip comes with its lines (an old one is converted from the fixed fields it was made with)
    const data = payslips.map((p) => ({ ...p.toObject(), lines: linesOfPayslip(p) }));
    res.json({ success: true, data, company, footerNote: settings.payslip?.footerNote || DEFAULT_FOOTER });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to load payslips'));
  }
};

/** The company's payslip lines (with default amounts) and, for one employee, the lines of their latest payslip - what the Admin's
 * "Generate a payslip" form starts from. */
export const getPayslipForm = async (req, res) => {
  try {
    const settings = await getOrCreateHrSettings();
    const stored = settings.payslip?.components;
    let components;
    if (stored && stored.length) {
      components = stored.map((c) => ({ key: c.key, label: c.label, kind: c.kind, defaultAmount: Number(c.defaultAmount) || 0 }));
    } else {
      const legacy = settings.payslip?.defaultStructure;
      const defaults = linesOfPayslip({ earnings: legacy?.earnings, contributions: legacy?.contributions, deductions: legacy?.deductions });
      components = DEFAULT_COMPONENTS.map((c) => ({ ...c, defaultAmount: defaults.find((d) => d.key === c.key)?.amount || 0 }));
    }
    let latest = null;
    if (req.query.userId && /^[0-9a-f]{24}$/i.test(String(req.query.userId))) {
      const last = await PayslipModel.findOne({ user: req.query.userId }).sort({ year: -1, month: -1 });
      if (last) latest = { month: last.month, year: last.year, lines: linesOfPayslip(last) };
    }
    res.json({ success: true, data: { components, latest } });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to load the payslip lines'));
  }
};

export const emailPayslip = async (req, res) => {
  try {
    const payslip = await PayslipModel.findById(req.params.id).populate('user', 'firstName lastName email notificationEmail');
    if (!payslip) return fail(res, 'Payslip not found.');
    const to = resolveRecipient(payslip.user);
    const label = `${MONTH_NAME[payslip.month]} ${payslip.year}`;
    const result = await sendMail({
      to,
      subject: `Your payslip for ${label} - 7Heaven Tourism`,
      html: `<p>Dear ${payslip.user.firstName},</p><p>Your payslip for <strong>${label}</strong> is ready. Net payable: <strong>Rs ${payslip.netPayable.toLocaleString('en-IN')}</strong> (${payslip.netPayableWords}).</p><p>Sign in to HR Management to view the full breakdown.</p>${appLinkHtml(await getAppUrl(), '/hr/payroll', 'View my payslip')}`
    });
    if (!result.success) return fail(res, result.message);
    payslip.emailedAt = new Date();
    await payslip.save();
    res.json({ success: true, message: `Payslip emailed to ${to}.`, data: payslip });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to email the payslip'));
  }
};

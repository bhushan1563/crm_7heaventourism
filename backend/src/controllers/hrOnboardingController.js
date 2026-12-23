import UserModel from '../models/User.js';
import MediaModel from '../models/Media.js';
import { friendlyMessage } from '../utils/errors.js';
import { notifyUser, notifyUsers } from '../utils/notify.js';
import { sendMail, getAppUrl } from '../config/mailer.js';
import { appLinkHtml } from '../utils/appUrl.js';
import { isValidEmail } from '../utils/security.js';
import { aadhaarProblem, panProblem, mobileProblem, bloodGroupProblem, bareMobile } from '../utils/hrValidators.js';

const fail = (res, message) => res.status(200).json({ success: false, message });

const REQUIRED_TEXT_FIELDS = ['aadharNumber', 'panNumber', 'personalEmail', 'mobile', 'parentsMobile', 'bloodGroup', 'currentAddress'];
const REQUIRED_DOC_FIELDS = ['aadharDocToken', 'panDocToken', 'educationDocToken'];

/** "EMP-" + the last 6 hex characters of the user's own _id, upper-cased - always unique (it comes from a unique
 * ObjectId) without a separate counter collection to keep in sync. */
const employeeIdFor = (user) => `EMP-${String(user._id).slice(-6).toUpperCase()}`;

const escapeHtml = (text) => String(text || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Emails the decision to the person: their chosen notification address, else the personal email they gave while
 * onboarding, else their login email. Uses the SMTP an Admin set up on HR Settings; with none configured (or a
 * failed send) it only logs - the in-app/push notification still reaches them, and the decision itself stands. */
const emailDecision = async (user, decision) => {
  const to = (user.notificationEmail || user.hrProfile?.personalEmail || user.email || '').trim();
  const name = escapeHtml(user.firstName || 'there');
  const approved = decision === 'approved';
  const appLink = appLinkHtml(await getAppUrl(), '/hr', approved ? 'Open HR Management' : 'Open the app to resubmit');
  const result = await sendMail({
    to,
    subject: approved ? 'Your HR onboarding is verified - 7Heaven Tourism' : 'Your HR onboarding needs changes - 7Heaven Tourism',
    html: approved
      ? `<p>Dear ${name},</p><p>Your documents have been verified and your HR onboarding is <strong>approved</strong>.${user.employeeId ? ` Your employee ID is <strong>${escapeHtml(user.employeeId)}</strong>.` : ''}</p><p>You can now sign in and use HR Management - attendance, leave, tasks, payslips and chat.</p><p>Welcome aboard!<br />7Heaven Tourism</p>${appLink}`
      : `<p>Dear ${name},</p><p>Your HR onboarding could not be approved yet.</p><p><strong>Reason:</strong> ${escapeHtml(user.hrProfile?.rejectionReason)}</p><p>Please sign in, correct your details or documents and submit again.</p><p>7Heaven Tourism</p>${appLink}`
  });
  if (!result.success) console.warn(`[7Heaven] Onboarding ${decision} email not sent: ${result.message}`);
};

const AVATAR_MAX_CHARS = 150000; // the same limit as a photo the person sets themselves (see authController.setAvatar)

/** The onboarding photo as a profile picture: the small preview of the stored photo as a data URL (profile pictures are kept
 * that way everywhere else), or the full photo if that is small enough. Empty when neither fits - the avatar simply stays blank. */
export const avatarFromPhoto = async (token) => {
  try {
    const media = await MediaModel.findOne({ token }).select('+thumb +data mime thumbMime').lean();
    if (!media) return '';
    const asUrl = (mime, bytes) => (bytes && mime ? `data:${mime};base64,${Buffer.from(bytes.buffer || bytes).toString('base64')}` : '');
    const thumb = asUrl(media.thumbMime, media.thumb);
    if (thumb && thumb.length <= AVATAR_MAX_CHARS) return thumb;
    const full = asUrl(media.mime, media.data);
    return full && full.length <= AVATAR_MAX_CHARS ? full : '';
  } catch {
    return '';
  }
};

const present = (user) => ({
  hrStatus: user.hrStatus,
  employeeId: user.employeeId || '',
  department: user.department || null,
  hrProfile: user.hrProfile || {}
});

export const submitOnboarding = async (req, res) => {
  try {
    const user = req.user;
    if (user.hrStatus === 'pending_verification') return fail(res, 'Your HR onboarding is already submitted and awaiting verification.');
    if (user.hrStatus === 'verified') return fail(res, 'Your HR onboarding is already verified.');

    const missingText = REQUIRED_TEXT_FIELDS.filter((f) => !String(req.body[f] || '').trim());
    if (missingText.length) return fail(res, `Please fill in: ${missingText.join(', ')}.`);
    const missingDocs = REQUIRED_DOC_FIELDS.filter((f) => !String(req.body[f] || '').trim());
    if (missingDocs.length) return fail(res, 'Please upload all three required documents (Aadhar, PAN, last education copy).');

    const problem =
      aadhaarProblem(req.body.aadharNumber) ||
      panProblem(req.body.panNumber) ||
      (isValidEmail(req.body.personalEmail) ? null : 'Please enter a valid email address.') ||
      mobileProblem(req.body.mobile, 'Mobile number') ||
      mobileProblem(req.body.parentsMobile, "Parent's mobile number") ||
      (bareMobile(req.body.mobile) === bareMobile(req.body.parentsMobile) ? "Parent's mobile number must be different from your own." : null) ||
      bloodGroupProblem(req.body.bloodGroup) ||
      (String(req.body.currentAddress || '').trim().length < 10 ? 'Please enter your full current address.' : null);
    if (problem) return fail(res, problem);

    const photoToken = String(req.body.photoToken || '').trim();
    if (!photoToken) return fail(res, 'Please add your photo - a clear picture of your face (a selfie is fine).');

    const tokens = [...REQUIRED_DOC_FIELDS.map((f) => req.body[f]), photoToken];
    const found = await MediaModel.find({ token: { $in: tokens } }).select('token').lean();
    if (found.length !== new Set(tokens).size) return fail(res, 'One or more uploaded documents or your photo could not be found. Please upload them again.');

    user.hrProfile = {
      aadharNumber: String(req.body.aadharNumber).trim(),
      aadharDocToken: req.body.aadharDocToken,
      panNumber: String(req.body.panNumber).trim(),
      panDocToken: req.body.panDocToken,
      educationDocToken: req.body.educationDocToken,
      photoToken,
      personalEmail: String(req.body.personalEmail).trim().toLowerCase(),
      mobile: String(req.body.mobile).trim(),
      parentsMobile: String(req.body.parentsMobile).trim(),
      bloodGroup: String(req.body.bloodGroup).trim(),
      currentAddress: String(req.body.currentAddress).trim(),
      dateOfBirth: req.body.dateOfBirth ? new Date(req.body.dateOfBirth) : null,
      dateOfJoining: req.body.dateOfJoining ? new Date(req.body.dateOfJoining) : null,
      submittedAt: new Date(),
      decidedAt: null,
      decidedBy: '',
      rejectionReason: ''
    };
    user.hrStatus = 'pending_verification';
    await user.save();

    // Tell every Admin there is something to verify (bell + live socket + phone push). Fire-and-forget: a failed
    // notification must never fail the person's submission.
    UserModel.find({ role: { $in: ['Admin', 'SuperAdmin'] }, deleted: false, active: true, _id: { $ne: user._id } })
      .distinct('_id')
      .then((ids) =>
        notifyUsers(ids, {
          type: 'onboarding_submitted',
          title: 'New HR onboarding to verify',
          body: `${`${user.firstName || ''} ${user.lastName || ''}`.trim() || user.email} submitted their details and documents.`,
          link: '/hr/onboarding'
        })
      )
      .catch(() => {});

    res.json({ success: true, message: 'Submitted. An administrator will verify your details shortly.', data: present(user) });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to submit your HR onboarding details'));
  }
};

export const getMyOnboarding = async (req, res) => {
  res.json({ success: true, data: present(req.user) });
};

export const listPendingOnboarding = async (req, res) => {
  try {
    const users = await UserModel.find({ hrStatus: 'pending_verification', deleted: false })
      .select('firstName lastName email role hrProfile hrStatus')
      .sort({ 'hrProfile.submittedAt': 1 });
    res.json({ success: true, data: users });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to load pending HR verifications'));
  }
};

export const decideOnboarding = async (req, res) => {
  try {
    const { decision, reason, departmentId } = req.body;
    if (!['approved', 'rejected'].includes(decision)) return fail(res, 'decision must be "approved" or "rejected".');

    const user = await UserModel.findById(req.params.id);
    if (!user || user.deleted) return fail(res, 'User not found.');
    if (user.hrStatus !== 'pending_verification') return fail(res, 'This person has no pending HR verification.');

    user.hrProfile.decidedAt = new Date();
    user.hrProfile.decidedBy = String(req.user._id);

    if (decision === 'approved') {
      user.hrStatus = 'verified';
      user.hrProfile.rejectionReason = '';
      if (!user.employeeId) user.employeeId = employeeIdFor(user);
      if (departmentId) user.department = departmentId;
      // their onboarding photo becomes their profile picture - unless they have already chosen one
      if (!user.avatar && user.hrProfile?.photoToken) user.avatar = await avatarFromPhoto(user.hrProfile.photoToken);
    } else {
      user.hrStatus = 'rejected';
      user.hrProfile.rejectionReason = String(reason || '').trim() || 'No reason given.';
    }

    await user.save();

    notifyUser(user._id, {
      type: 'onboarding_decided',
      title: decision === 'approved' ? 'Your HR onboarding is verified' : 'Your HR onboarding was rejected',
      body: decision === 'approved' ? 'You can now use HR Management.' : user.hrProfile.rejectionReason,
      link: '/hr'
    }).catch(() => {});
    emailDecision(user, decision).catch(() => {});

    res.json({ success: true, message: decision === 'approved' ? 'Onboarding verified.' : 'Onboarding rejected.', data: present(user) });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to record the verification decision'));
  }
};

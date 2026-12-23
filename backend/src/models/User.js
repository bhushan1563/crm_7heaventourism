import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';

const userSchema = new mongoose.Schema({
  email: {
    type: String,
    required: true,
    unique: true,
    trim: true,
    lowercase: true
  },
  password: {
    type: String,
    required: true
  },
  firstName: {
    type: String,
    required: true,
    trim: true
  },
  lastName: {
    type: String,
    required: true,
    trim: true
  },
  active: {
    type: Boolean,
    default: true
  },
  deleted: {
    type: Boolean,
    default: false
  },
  role: {
    type: String,
    enum: ['Admin', 'Sales', 'Ops', 'Viewer'],
    default: 'Sales'
  },
  phone: {
    type: String,
    default: ''
  },
  avatar: {
    type: String,
    default: ''
  },
  // The WhatsApp / phone number the messages this person sends to clients carry ("+" and the digits). Only an Admin sets it, on the Rights & Security screen.
  senderNumber: {
    type: String,
    default: ''
  },
  // Sessions issued before this moment are rejected (set whenever the password changes).
  passwordChangedAt: {
    type: Date,
    default: null
  },
  // Where payroll, leave-decision and announcement mail goes, when an Admin wants it to go somewhere other than the
  // login email (e.g. a personal address). Empty means "use the login email" - see mailer.js's resolveRecipient.
  notificationEmail: {
    type: String,
    default: ''
  },
  // HR module: every account starts outside it. Set once an Admin verifies the onboarding submission below.
  department: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Department',
    default: null
  },
  // "EMP-<6 hex chars of _id>", assigned the moment onboarding is verified - see hrOnboardingController.js.
  employeeId: {
    type: String,
    default: ''
  },
  hrStatus: {
    type: String,
    enum: ['not_started', 'pending_verification', 'verified', 'rejected'],
    default: 'not_started'
  },
  // The onboarding form's answers; doc fields reference the existing Media collection by its token, not a new
  // upload pipeline. Left empty until the person opens HR Management and submits it.
  hrProfile: {
    aadharNumber: { type: String, default: '' },
    aadharDocToken: { type: String, default: '' },
    panNumber: { type: String, default: '' },
    panDocToken: { type: String, default: '' },
    educationDocToken: { type: String, default: '' },
    // The person's own photo (a clear face photo / selfie), taken at onboarding: the Admin sees it when verifying, and it becomes
    // their profile picture on approval when they have not set one themselves.
    photoToken: { type: String, default: '' },
    personalEmail: { type: String, default: '' },
    mobile: { type: String, default: '' },
    parentsMobile: { type: String, default: '' },
    bloodGroup: { type: String, default: '' },
    currentAddress: { type: String, default: '' },
    // Collected once at onboarding so the dashboard can surface birthdays and work anniversaries without anyone
    // re-entering them later. Both optional - older accounts onboarded before this field existed simply have none.
    dateOfBirth: { type: Date, default: null },
    dateOfJoining: { type: Date, default: null },
    submittedAt: { type: Date, default: null },
    decidedAt: { type: Date, default: null },
    decidedBy: { type: String, default: '' },
    rejectionReason: { type: String, default: '' }
  },
  // Web Push (VAPID) endpoints registered from this account's browsers/PWA tabs - see notificationController.js.
  // One entry per device/browser; a stale endpoint is dropped the next time a push to it fails.
  pushSubscriptions: {
    type: [{
      endpoint: { type: String, required: true },
      keys: { p256dh: { type: String, required: true }, auth: { type: String, required: true } },
      deviceType: { type: String, default: '' }, // 'android' | 'ios' | 'desktop' | ... (informational)
      userAgent: { type: String, default: '' },
      createdAt: { type: Date, default: Date.now }
    }],
    default: []
  },
  // Per-person notification preferences. hidePreview: system/lock-screen notifications say "New message" instead of
  // showing who wrote and what (the in-app bell is unaffected).
  notificationPrefs: {
    hidePreview: { type: Boolean, default: false }
  }
}, {
  timestamps: true
});

userSchema.pre('save', async function(next) {
  if (!this.isModified('password')) return next();
  try {
    const salt = await bcrypt.genSalt(10);
    this.password = await bcrypt.hash(this.password, salt);
    next();
  } catch (err) {
    next(err);
  }
});

userSchema.methods.matchPassword = async function(enteredPassword) {
  return await bcrypt.compare(enteredPassword, this.password);
};

export const UserModel = mongoose.model('User', userSchema);
export default UserModel;

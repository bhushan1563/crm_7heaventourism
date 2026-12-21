import mongoose from 'mongoose';

// The company's HR policy knobs: one record, edited by an Admin on the HR Settings screen. Attendance, leave and
// payroll logic all read this instead of a hard-coded constant, so a policy change never needs a redeploy.

export const HR_SETTINGS_KEY = 'hr-settings';

const hrSettingsSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, default: HR_SETTINGS_KEY },
    // 0 = Sunday ... 6 = Saturday (JS Date#getDay() convention). Default: Sunday off, 6-day week.
    weeklyOffDays: { type: [Number], default: [0] },
    shiftStart: { type: String, default: '09:30' }, // "HH:mm", 24h
    shiftEnd: { type: String, default: '18:30' },
    lateGraceMinutes: { type: Number, default: 15 },
    payslipDrawDay: { type: Number, default: 5 }, // day of the month payslips are generated
    // Admin-facing on/off switch for geolocation capture across check-in/out and login/logout. Off means the
    // browser is never asked for a location at all, not just that it's discarded after capture.
    locationTrackingEnabled: { type: Boolean, default: true },
    smtp: {
      host: { type: String, default: '' },
      port: { type: Number, default: 587 },
      secure: { type: Boolean, default: false },
      user: { type: String, default: '' },
      pass: { type: String, default: '', select: false },
      fromAddress: { type: String, default: '' },
      fromName: { type: String, default: '7Heaven Tourism' }
    },
    updatedBy: { type: String, default: '' },
    updatedByName: { type: String, default: '' },
    // Last few "send test email" attempts, newest first - so an Admin can tell whether the SMTP config above
    // actually works without digging through server logs.
    smtpTestLog: {
      type: [
        {
          _id: false,
          at: { type: Date, default: Date.now },
          to: { type: String, default: '' },
          success: { type: Boolean, default: false },
          message: { type: String, default: '' }
        }
      ],
      default: []
    }
  },
  { timestamps: true, minimize: false }
);

hrSettingsSchema.index({ key: 1 }, { unique: true });

export const HrSettingsModel = mongoose.model('HrSettings', hrSettingsSchema);
export default HrSettingsModel;

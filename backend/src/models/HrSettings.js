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
    // The address the app is opened at (https://crm.example.com): emails link into it. Empty = emails carry no links.
    appUrl: { type: String, default: '' },
    locationTrackingEnabled: { type: Boolean, default: true },
    // Set once the departments that match the CRM roles were created and everyone without a department was filled in (utils/roleDepartments.js).
    roleDepartmentsSyncedAt: { type: Date, default: null },
    smtp: {
      host: { type: String, default: '' },
      port: { type: Number, default: 587 },
      secure: { type: Boolean, default: false },
      user: { type: String, default: '' },
      pass: { type: String, default: '', select: false },
      fromAddress: { type: String, default: '' },
      fromName: { type: String, default: '7Heaven Tourism' }
    },
    // Payslips: the letterhead printed on each one, whether they are made/emailed automatically, and the salary
    // structure used for people who do not have a payslip yet. Edited on the HR Settings screen.
    payslip: {
      company: {
        name: { type: String, default: '7HEAVEN TOURISM' },
        tagline: { type: String, default: 'Travel with the Trust' },
        address: { type: String, default: '405 (FOF) Kanha Capital, Above IDFC bank, Opp Express Tower Hotel, Alkapuri 390007, Vadodara' },
        phone: { type: String, default: '+91 7862829178' },
        email: { type: String, default: 'sales@7heaventourism.in' },
        website: { type: String, default: 'www.7heaventourism.in' }
      },
      // The company's own list of payslip lines (name, kind, default amount). Empty = the standard ten lines (utils/payslipLines.js).
      components: [{ _id: false, key: String, label: String, kind: { type: String, enum: ['earning', 'deduction', 'employer'] }, defaultAmount: { type: Number, default: 0 } }],
      footerNote: { type: String, default: 'This is a system-generated payslip and does not require a signature.' },
      autoGenerate: { type: Boolean, default: true }, // make this month's payslip for everyone who has one before (carried forward)
      autoEmail: { type: Boolean, default: true }, // email payslips on the draw day
      defaultStructure: {
        enabled: { type: Boolean, default: false }, // also make payslips for people with none yet, from the figures below
        earnings: { basicDA: { type: Number, default: 0 }, hra: { type: Number, default: 0 }, cca: { type: Number, default: 0 }, otherAllowances: { type: Number, default: 0 } },
        contributions: { pfEmployee: { type: Number, default: 0 }, pfEmployer: { type: Number, default: 0 }, esi: { type: Number, default: 0 } },
        deductions: { professionalTax: { type: Number, default: 0 }, incomeTax: { type: Number, default: 0 }, otherDeductions: { type: Number, default: 0 } }
      }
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

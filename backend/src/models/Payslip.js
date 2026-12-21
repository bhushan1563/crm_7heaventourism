import mongoose from 'mongoose';

// One person's pay for one month, in the shape of the client's reference payslip (basic/DA, HRA, CCA, PF, ESI,
// professional tax...). Totals are always recomputed from the parts when a payslip is generated, never trusted as
// typed - see payrollController.js's totalsOf.
const payslipSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    month: { type: Number, required: true, min: 1, max: 12 },
    year: { type: Number, required: true },
    earnings: {
      basicDA: { type: Number, default: 0 },
      hra: { type: Number, default: 0 },
      cca: { type: Number, default: 0 },
      otherAllowances: { type: Number, default: 0 }
    },
    contributions: {
      pfEmployee: { type: Number, default: 0 },
      pfEmployer: { type: Number, default: 0 },
      esi: { type: Number, default: 0 }
    },
    deductions: {
      professionalTax: { type: Number, default: 0 },
      incomeTax: { type: Number, default: 0 },
      otherDeductions: { type: Number, default: 0 }
    },
    // The payslip as a list of named lines (earning / deduction / employer). The fixed fields above are kept in step for the default
    // lines so older code keeps working; a payslip made before lines existed has none and is read through linesFromLegacy.
    lines: [{ _id: false, key: String, label: String, kind: { type: String, enum: ['earning', 'deduction', 'employer'] }, amount: { type: Number, default: 0 } }],
    grossEarnings: { type: Number, default: 0 },
    totalDeductions: { type: Number, default: 0 },
    netPayable: { type: Number, default: 0 },
    netPayableWords: { type: String, default: '' },
    generatedAt: { type: Date, default: Date.now },
    generatedBy: { type: String, default: '' },
    generatedByName: { type: String, default: '' },
    emailedAt: { type: Date, default: null }
  },
  { timestamps: true }
);

payslipSchema.index({ user: 1, year: 1, month: 1 }, { unique: true });

export const PayslipModel = mongoose.model('Payslip', payslipSchema);
export default PayslipModel;

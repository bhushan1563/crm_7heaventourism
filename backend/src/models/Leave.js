import mongoose from 'mongoose';

// A leave request. Approving or rejecting one is not a role-based right - it is whoever manages the requester's
// department (or an Admin); see leaveController.js's isApproverFor.
const leaveSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    type: { type: String, enum: ['casual', 'sick', 'earned', 'unpaid', 'other'], default: 'casual' },
    fromDate: { type: String, required: true }, // "YYYY-MM-DD"
    toDate: { type: String, required: true },
    reason: { type: String, required: true, trim: true },
    status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending' },
    approver: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    approverNote: { type: String, default: '' },
    appliedAt: { type: Date, default: Date.now },
    decidedAt: { type: Date, default: null }
  },
  { timestamps: true }
);

leaveSchema.index({ user: 1, status: 1 });

export const LeaveModel = mongoose.model('Leave', leaveSchema);
export default LeaveModel;

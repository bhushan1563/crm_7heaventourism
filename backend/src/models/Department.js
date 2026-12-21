import mongoose from 'mongoose';

// A staff department (Sales, Ops, Accounts, ...). The manager is who leave requests from this department route to
// for approval (see leaveRoutes.js) - a department with no manager yet routes straight to an Admin instead.
const departmentSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, unique: true },
    code: { type: String, trim: true, uppercase: true, default: '' },
    managerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    active: { type: Boolean, default: true }
  },
  { timestamps: true }
);

export const DepartmentModel = mongoose.model('Department', departmentSchema);
export default DepartmentModel;

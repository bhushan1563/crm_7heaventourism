import UserModel from '../models/User.js';
import { friendlyMessage } from '../utils/errors.js';

const fail = (res, message) => res.status(200).json({ success: false, message });

/** The HR view of every account: department, employee ID, HR status and notification email - not a second place to
 * create accounts (that stays on the existing Users screen). */
export const listEmployees = async (req, res) => {
  try {
    // Admins aren't employees in the HR sense - they don't punch in, don't get a payslip, and shouldn't be
    // mistaken for one in the directory or the payroll dropdown. An account that has not yet submitted onboarding
    // documents, or whose submission is still awaiting Admin review, isn't an "employee" in this directory yet
    // either - it stays visible only in the Onboarding review queue until Admin verifies it.
    const employees = await UserModel.find({ deleted: false, role: { $nin: ['Admin', 'SuperAdmin'] }, hrStatus: 'verified' })
      .select('firstName lastName email role department employeeId hrStatus notificationEmail active avatar hrProfile.dateOfBirth hrProfile.dateOfJoining')
      .populate('department', 'name')
      .sort({ firstName: 1, lastName: 1 });
    res.json({ success: true, data: employees });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to load employees'));
  }
};

export const updateEmployee = async (req, res) => {
  try {
    const { department, notificationEmail, employeeId } = req.body;
    const update = {};
    if (department !== undefined) update.department = department || null;
    if (notificationEmail !== undefined) update.notificationEmail = String(notificationEmail || '').trim();
    if (employeeId !== undefined) update.employeeId = String(employeeId || '').trim();

    const employee = await UserModel.findOneAndUpdate({ _id: req.params.id, deleted: false }, update, { new: true, runValidators: true })
      .select('firstName lastName email role department employeeId hrStatus notificationEmail active avatar hrProfile.dateOfBirth hrProfile.dateOfJoining')
      .populate('department', 'name');
    if (!employee) return fail(res, 'Employee not found.');
    res.json({ success: true, message: 'Employee updated.', data: employee });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to update the employee'));
  }
};

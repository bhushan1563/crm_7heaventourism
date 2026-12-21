import LeaveModel from '../models/Leave.js';
import DepartmentModel from '../models/Department.js';
import UserModel from '../models/User.js';
import { friendlyMessage } from '../utils/errors.js';
import { isAdminRole } from '../utils/security.js';
import { notifyUser, notifyUsers } from '../utils/notify.js';

const fail = (res, message) => res.status(200).json({ success: false, message });
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
// Types that can be requested now. 'earned' is not offered any more (the model still accepts it, so old records stay valid).
const LEAVE_TYPES = ['casual', 'sick', 'unpaid', 'other'];

export const createLeave = async (req, res) => {
  try {
    if (!isAdminRole(req.user.role) && req.user.hrStatus !== 'verified') {
      return fail(res, 'Please complete HR onboarding and get verified before requesting leave.');
    }
    const { type, fromDate, toDate, reason } = req.body;
    if (!DATE_PATTERN.test(fromDate || '') || !DATE_PATTERN.test(toDate || '')) return fail(res, 'Please pick a from and to date.');
    if (toDate < fromDate) return fail(res, 'The to date cannot be before the from date.');
    if (!String(reason || '').trim()) return fail(res, 'Please give a reason for the leave.');

    const leave = await LeaveModel.create({
      user: req.user._id,
      type: LEAVE_TYPES.includes(type) ? type : 'casual',
      fromDate,
      toDate,
      reason: String(reason).trim()
    });

    // Tell everyone who can decide it - every Admin, and the manager of the employee's department - by bell, live popup and
    // (where set up) phone push. Fire-and-forget: a failed notification never fails the request.
    (async () => {
      const department = req.user.department ? await DepartmentModel.findById(req.user.department).select('managerId') : null;
      const approvers = new Set((await UserModel.find({ role: { $in: ['Admin', 'SuperAdmin'] }, deleted: false, active: true }).distinct('_id')).map(String));
      if (department?.managerId) approvers.add(String(department.managerId));
      approvers.delete(String(req.user._id)); // not to the person who asked
      if (!approvers.size) return;
      const name = `${req.user.firstName || ''} ${req.user.lastName || ''}`.trim() || 'An employee';
      const days = leave.fromDate === leave.toDate ? leave.fromDate : `${leave.fromDate} to ${leave.toDate}`;
      await notifyUsers([...approvers], {
        type: 'leave_requested',
        title: `Leave request from ${name}`,
        body: `${leave.type.charAt(0).toUpperCase()}${leave.type.slice(1)} leave, ${days}. Tap to review.`,
        link: '/hr/leave',
        meta: { senderName: name, senderAvatar: req.user.avatar || '' }
      });
    })().catch(() => {});

    res.json({ success: true, message: 'Leave request submitted.', data: leave });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to submit the leave request'));
  }
};

export const listMyLeave = async (req, res) => {
  try {
    const leaves = await LeaveModel.find({ user: req.user._id }).sort({ appliedAt: -1 });
    res.json({ success: true, data: leaves });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to load your leave requests'));
  }
};

/** Department ids this person manages; empty for everyone except a department manager. */
const managedDepartmentIds = async (userId) => DepartmentModel.find({ managerId: userId }).distinct('_id');

export const listForApproval = async (req, res) => {
  try {
    if (isAdminRole(req.user.role)) {
      const leaves = await LeaveModel.find({ status: 'pending' }).populate('user', 'firstName lastName email department avatar').sort({ appliedAt: 1 });
      return res.json({ success: true, data: leaves });
    }
    const deptIds = await managedDepartmentIds(req.user._id);
    if (!deptIds.length) return fail(res, 'Permission Denied: you do not manage a department.');
    const employeeIds = await UserModel.find({ department: { $in: deptIds } }).distinct('_id');
    const leaves = await LeaveModel.find({ user: { $in: employeeIds }, status: 'pending' }).populate('user', 'firstName lastName email department avatar').sort({ appliedAt: 1 });
    res.json({ success: true, data: leaves });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to load leave requests awaiting approval'));
  }
};

export const decideLeave = async (req, res) => {
  try {
    const { decision, note } = req.body;
    if (!['approved', 'rejected'].includes(decision)) return fail(res, 'decision must be "approved" or "rejected".');

    const leave = await LeaveModel.findById(req.params.id).populate('user', 'department');
    if (!leave) return fail(res, 'Leave request not found.');
    if (leave.status !== 'pending') return fail(res, 'This leave request has already been decided.');

    if (!isAdminRole(req.user.role)) {
      const department = leave.user?.department ? await DepartmentModel.findById(leave.user.department) : null;
      if (!department || String(department.managerId) !== String(req.user._id)) {
        return fail(res, 'Permission Denied: you do not manage this person\'s department.');
      }
    }

    leave.status = decision;
    leave.approver = req.user._id;
    leave.approverNote = String(note || '').trim();
    leave.decidedAt = new Date();
    await leave.save();
    notifyUser(leave.user._id || leave.user, {
      type: 'leave_decided',
      title: decision === 'approved' ? 'Your leave request was approved' : 'Your leave request was rejected',
      body: leave.approverNote,
      link: '/hr/leave'
    }).catch(() => {});
    res.json({ success: true, message: decision === 'approved' ? 'Leave approved.' : 'Leave rejected.', data: leave });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to record the leave decision'));
  }
};

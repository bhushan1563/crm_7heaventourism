import AttendanceModel from '../models/Attendance.js';
import LeaveModel from '../models/Leave.js';
import PayslipModel from '../models/Payslip.js';
import UserModel from '../models/User.js';
import { friendlyMessage } from '../utils/errors.js';
import { istDateStr } from './attendanceController.js';

// Attendance/leave dates are always stamped in IST (see attendanceController's istDateStr) - the default report
// window must use the same calendar day, or "today" briefly falls outside it for part of the UTC day (the report
// would silently miss today's own check-in for ~5.5 hours every night, IST 00:00-05:30).
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const monthAgo = () => {
  const d = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  return istDateStr(d);
};

const attendanceSummary = async (userId, from, to) => {
  const rows = await AttendanceModel.aggregate([
    { $match: { user: userId, date: { $gte: from, $lte: to } } },
    { $group: { _id: '$status', count: { $sum: 1 } } }
  ]);
  return Object.fromEntries(rows.map((r) => [r._id, r.count]));
};

const leaveSummary = async (userId) => {
  const rows = await LeaveModel.aggregate([{ $match: { user: userId } }, { $group: { _id: '$status', count: { $sum: 1 } } }]);
  return Object.fromEntries(rows.map((r) => [r._id, r.count]));
};

/** Day-by-day status counts across the whole filtered team, e.g. [{ date: '2026-12-01', present: 4, absent: 1 }, ...] -
 * the one place a report shows a trend over time rather than just a single-range total. */
const attendanceDailyTrend = async (userIds, from, to) => {
  const rows = await AttendanceModel.aggregate([
    { $match: { user: { $in: userIds }, date: { $gte: from, $lte: to } } },
    { $group: { _id: { date: '$date', status: '$status' }, count: { $sum: 1 } } },
    { $sort: { '_id.date': 1 } }
  ]);
  const byDate = new Map();
  for (const row of rows) {
    const { date, status } = row._id;
    if (!byDate.has(date)) byDate.set(date, { date });
    byDate.get(date)[status] = row.count;
  }
  return Array.from(byDate.values());
};

export const getMyReport = async (req, res) => {
  try {
    const from = DATE_PATTERN.test(req.query.from || '') ? req.query.from : monthAgo();
    const to = DATE_PATTERN.test(req.query.to || '') ? req.query.to : istDateStr();

    const [attendance, leave, latestPayslip] = await Promise.all([
      attendanceSummary(req.user._id, from, to),
      leaveSummary(req.user._id),
      PayslipModel.findOne({ user: req.user._id }).sort({ year: -1, month: -1 })
    ]);
    res.json({ success: true, data: { from, to, attendance, leave, latestPayslip } });
  } catch (error) {
    res.status(200).json({ success: false, message: friendlyMessage(error, 'Failed to load your report') });
  }
};

export const getTeamReport = async (req, res) => {
  try {
    const from = DATE_PATTERN.test(req.query.from || '') ? req.query.from : monthAgo();
    const to = DATE_PATTERN.test(req.query.to || '') ? req.query.to : istDateStr();

    const filter = { deleted: false, role: { $ne: 'SuperAdmin' } };
    if (req.query.department) filter.department = req.query.department;
    const employees = await UserModel.find(filter).select('firstName lastName email department employeeId avatar role hrStatus').populate('department', 'name');

    const rows = await Promise.all(
      employees.map(async (employee) => ({
        user: { _id: employee._id, firstName: employee.firstName, lastName: employee.lastName, email: employee.email, department: employee.department, employeeId: employee.employeeId, role: employee.role, hrStatus: employee.hrStatus },
        attendance: await attendanceSummary(employee._id, from, to),
        leave: await leaveSummary(employee._id)
      }))
    );
    const dailyTrend = await attendanceDailyTrend(employees.map((e) => e._id), from, to);
    res.json({ success: true, data: { from, to, rows, dailyTrend } });
  } catch (error) {
    res.status(200).json({ success: false, message: friendlyMessage(error, 'Failed to load the team report') });
  }
};

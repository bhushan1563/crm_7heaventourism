import AttendanceModel from '../models/Attendance.js';
import LeaveModel from '../models/Leave.js';
import PayslipModel from '../models/Payslip.js';
import UserModel from '../models/User.js';
import { friendlyMessage } from '../utils/errors.js';
import DailyTaskModel from '../models/DailyTask.js';
import { istDateStr, istMinutesOfDay, lateByMinutes } from './attendanceController.js';
import { getOrCreateHrSettings } from './hrSettingsController.js';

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

/** Same shape as attendanceSummary/leaveSummary, but one aggregate query for the whole team instead of one per
 * person - the team report used to run 2 queries per employee (N+1), which is what made the HR dashboard's load
 * time grow with headcount. Returns a Map keyed by user id string. */
const groupedByUser = async (Model, userIds, extraMatch = {}) => {
  const rows = await Model.aggregate([
    { $match: { user: { $in: userIds }, ...extraMatch } },
    { $group: { _id: { user: '$user', status: '$status' }, count: { $sum: 1 } } }
  ]);
  const byUser = new Map();
  for (const row of rows) {
    const key = String(row._id.user);
    if (!byUser.has(key)) byUser.set(key, {});
    byUser.get(key)[row._id.status] = row.count;
  }
  return byUser;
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

const MAX_RANGE_DAYS = 366;
const DAY_MS = 86400000;
/** A usable from/to pair: swapped if backwards, and never wider than a year (a wider range only slows the report down). */
const rangeFrom = (query) => {
  let from = DATE_PATTERN.test(query.from || '') ? query.from : monthAgo();
  let to = DATE_PATTERN.test(query.to || '') ? query.to : istDateStr();
  if (from > to) [from, to] = [to, from];
  const span = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS;
  if (span > MAX_RANGE_DAYS) from = new Date(Date.parse(`${to}T00:00:00Z`) - MAX_RANGE_DAYS * DAY_MS).toISOString().slice(0, 10);
  return { from, to };
};

const round1 = (n) => Math.round(n * 10) / 10;
const hhmm = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(Math.round(minutes % 60)).padStart(2, '0')}`;
const hoursBetween = (a, b) => (a && b && new Date(b) > new Date(a) ? round1((new Date(b) - new Date(a)) / 3600000) : 0);

/** Half-hour arrival bins from 8:00 to 12:00, with an open "before" and "after" bin at the ends. */
const ARRIVAL_EDGES = Array.from({ length: 9 }, (_, i) => 480 + i * 30); // 8:00 ... 12:00
const arrivalLabel = (m) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
const arrivalBins = () => [{ label: 'Before 8:00', from: 0, to: ARRIVAL_EDGES[0], value: 0 }, ...ARRIVAL_EDGES.slice(0, -1).map((e, i) => ({ label: `${arrivalLabel(e)}-${arrivalLabel(ARRIVAL_EDGES[i + 1])}`, from: e, to: ARRIVAL_EDGES[i + 1], value: 0 })), { label: 'After 12:00', from: ARRIVAL_EDGES[ARRIVAL_EDGES.length - 1], to: 24 * 60 + 1, value: 0 }];

/** Lateness, arrival times and hours worked from attendance records, using the same shift/grace policy as the
 * "Late" badge everywhere else. Only days someone actually checked in count. */
const punctuality = (records, settings) => {
  const bins = arrivalBins();
  let checkedIn = 0; let lateDays = 0; let totalLate = 0; let arrivalSum = 0; let hoursSum = 0; let hoursDays = 0;
  const perUser = new Map();
  const perDate = new Map();
  for (const r of records) {
    const time = r.checkIn?.time;
    if (!time) continue;
    checkedIn += 1;
    const minute = istMinutesOfDay(time);
    arrivalSum += minute;
    bins.find((b) => minute >= b.from && minute < b.to).value += 1;
    const late = lateByMinutes(time, settings);
    if (late > 0) { lateDays += 1; totalLate += late; }
    const worked = hoursBetween(time, r.checkOut?.time);
    if (worked > 0) { hoursSum += worked; hoursDays += 1; }
    const u = perUser.get(String(r.user)) || { days: 0, minutes: 0 };
    if (late > 0) { u.days += 1; u.minutes += late; }
    perUser.set(String(r.user), u);
    const d = perDate.get(r.date) || { date: r.date, checkedIn: 0, late: 0, lateMinutes: 0 };
    d.checkedIn += 1;
    if (late > 0) { d.late += 1; d.lateMinutes += late; }
    perDate.set(r.date, d);
  }
  return {
    summary: {
      checkedIn, lateDays, onTimeDays: checkedIn - lateDays, totalLateMinutes: totalLate,
      avgLateMinutes: lateDays ? Math.round(totalLate / lateDays) : 0,
      onTimeRate: checkedIn ? Math.round(((checkedIn - lateDays) / checkedIn) * 100) : 0,
      avgArrival: checkedIn ? hhmm(arrivalSum / checkedIn) : null,
      avgHoursWorked: hoursDays ? round1(hoursSum / hoursDays) : 0
    },
    arrivalBins: bins.map(({ label, value }) => ({ label, value })),
    perUser,
    lateTrend: [...perDate.values()].sort((a, b) => a.date.localeCompare(b.date))
  };
};

export const getMyReport = async (req, res) => {
  try {
    const { from, to } = rangeFrom(req.query);

    const [attendance, leave, latestPayslip, settings, records] = await Promise.all([
      attendanceSummary(req.user._id, from, to),
      leaveSummary(req.user._id),
      PayslipModel.findOne({ user: req.user._id }).sort({ year: -1, month: -1 }),
      getOrCreateHrSettings(),
      AttendanceModel.find({ user: req.user._id, date: { $gte: from, $lte: to } }).select('user date status checkIn.time checkOut.time').sort({ date: 1 }).lean()
    ]);
    const p = punctuality(records, settings);
    // one entry per day with a check-in: when they arrived, how late, and how long they worked - for the day-by-day chart
    const days = records.filter((r) => r.checkIn?.time).map((r) => ({ date: r.date, status: r.status, arrival: hhmm(istMinutesOfDay(r.checkIn.time)), lateByMinutes: lateByMinutes(r.checkIn.time, settings), hours: hoursBetween(r.checkIn.time, r.checkOut?.time) }));
    res.json({ success: true, data: { from, to, attendance, leave, latestPayslip, punctuality: p.summary, arrivalBins: p.arrivalBins, days } });
  } catch (error) {
    res.status(200).json({ success: false, message: friendlyMessage(error, 'Failed to load your report') });
  }
};

export const getTeamReport = async (req, res) => {
  try {
    const { from, to } = rangeFrom(req.query);

    const filter = { deleted: false, role: { $ne: 'SuperAdmin' } };
    if (req.query.department) filter.department = req.query.department;
    const employees = await UserModel.find(filter).select('firstName lastName email department employeeId avatar role hrStatus').populate('department', 'name');
    const ids = employees.map((e) => e._id);

    const sixMonthsAgo = new Date(); sixMonthsAgo.setUTCDate(1); sixMonthsAgo.setUTCMonth(sixMonthsAgo.getUTCMonth() - 5);
    const [attendanceByUser, leaveByUser, dailyTrend, settings, records, leaveTypes, payroll, taskRows] = await Promise.all([
      groupedByUser(AttendanceModel, ids, { date: { $gte: from, $lte: to } }),
      groupedByUser(LeaveModel, ids),
      attendanceDailyTrend(ids, from, to),
      getOrCreateHrSettings(),
      AttendanceModel.find({ user: { $in: ids }, date: { $gte: from, $lte: to } }).select('user date status checkIn.time checkOut.time').lean(),
      // leave that overlaps the range, by type
      LeaveModel.aggregate([{ $match: { user: { $in: ids }, status: { $ne: 'rejected' }, fromDate: { $lte: to }, toDate: { $gte: from } } }, { $group: { _id: '$type', count: { $sum: 1 } } }]),
      // what the company paid, month by month, over the last six months
      PayslipModel.aggregate([
        { $match: { user: { $in: ids }, $expr: { $gte: [{ $add: [{ $multiply: ['$year', 12] }, '$month'] }, sixMonthsAgo.getUTCFullYear() * 12 + sixMonthsAgo.getUTCMonth() + 1] } } },
        { $group: { _id: { year: '$year', month: '$month' }, total: { $sum: '$netPayable' }, count: { $sum: 1 } } },
        { $sort: { '_id.year': 1, '_id.month': 1 } }
      ]),
      DailyTaskModel.aggregate([{ $match: { assignedTo: { $in: ids } } }, { $group: { _id: '$status', count: { $sum: 1 } } }])
    ]);
    const p = punctuality(records, settings);
    const rows = employees.map((employee) => {
      const late = p.perUser.get(String(employee._id)) || { days: 0, minutes: 0 };
      return {
        user: { _id: employee._id, firstName: employee.firstName, lastName: employee.lastName, email: employee.email, department: employee.department, employeeId: employee.employeeId, role: employee.role, hrStatus: employee.hrStatus },
        attendance: attendanceByUser.get(String(employee._id)) || {},
        leave: leaveByUser.get(String(employee._id)) || {},
        late
      };
    });
    const topLate = rows.filter((r) => r.late.days > 0).sort((a, b) => b.late.minutes - a.late.minutes).slice(0, 5)
      .map((r) => ({ name: `${r.user.firstName} ${r.user.lastName}`.trim(), days: r.late.days, minutes: r.late.minutes }));
    res.json({
      success: true,
      data: {
        from, to, rows, dailyTrend,
        punctuality: p.summary, arrivalBins: p.arrivalBins, lateTrend: p.lateTrend, topLate,
        leaveByType: Object.fromEntries(leaveTypes.map((l) => [l._id, l.count])),
        payrollTrend: payroll.map((m) => ({ year: m._id.year, month: m._id.month, total: Math.round(m.total), count: m.count })),
        taskStatus: Object.fromEntries(taskRows.map((t) => [t._id, t.count]))
      }
    });
  } catch (error) {
    res.status(200).json({ success: false, message: friendlyMessage(error, 'Failed to load the team report') });
  }
};

import AttendanceModel from '../models/Attendance.js';
import UserModel from '../models/User.js';
import { getOrCreateHrSettings } from './hrSettingsController.js';
import { friendlyMessage } from '../utils/errors.js';
import { isAdminRole } from '../utils/security.js';
import { attachPlace } from '../utils/reverseGeocode.js';
import LoginEventModel from '../models/LoginEvent.js';

const fail = (res, message) => res.status(200).json({ success: false, message });

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/** Today's (or any moment's) calendar day in IST, "YYYY-MM-DD" - the server's own clock, never a client-supplied date. */
export const istDateStr = (moment = new Date()) => new Date(moment.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);

export const istMinutesOfDay = (date) => {
  const ist = new Date(new Date(date).getTime() + IST_OFFSET_MS);
  return ist.getUTCHours() * 60 + ist.getUTCMinutes();
};

const minutesOf = (hhmm, fallback) => {
  const [h, m] = String(hhmm || '').split(':').map(Number);
  return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : fallback;
};

/** True once the check-in time is later than the shift start plus the grace period HR Settings allows - the same
 * policy everywhere a "late" badge is shown, never a hard-coded cutoff. */
export const isLateCheckIn = (checkInTime, settings) => {
  if (!checkInTime) return false;
  const cutoff = minutesOf(settings?.shiftStart, 9 * 60 + 30) + Number(settings?.lateGraceMinutes ?? 15);
  return istMinutesOfDay(checkInTime) > cutoff;
};

/** How many minutes after the shift start someone checked in (0 when on time or inside the grace period). Counted from
 * the shift start itself, not from the end of the grace period: arriving at 10:05 for a 9:30 shift is 35 minutes late. */
export const lateByMinutes = (checkInTime, settings) => {
  if (!isLateCheckIn(checkInTime, settings)) return 0;
  return Math.max(0, istMinutesOfDay(checkInTime) - minutesOf(settings?.shiftStart, 9 * 60 + 30));
};

const withLateness = (record, settings) => {
  const plain = record.toObject ? record.toObject() : record;
  return { ...plain, isLate: isLateCheckIn(plain.checkIn?.time, settings), lateByMinutes: lateByMinutes(plain.checkIn?.time, settings) };
};

const place = (body) => {
  const lat = Number(body?.lat);
  const lng = Number(body?.lng);
  const accuracy = Number(body?.accuracy);
  return {
    time: new Date(),
    lat: Number.isFinite(lat) ? lat : null,
    lng: Number.isFinite(lng) ? lng : null,
    accuracy: Number.isFinite(accuracy) ? accuracy : null
  };
};

export const checkIn = async (req, res) => {
  try {
    if (!isAdminRole(req.user.role) && req.user.hrStatus !== 'verified') {
      return fail(res, 'Please complete HR onboarding and get verified before marking attendance.');
    }
    const date = istDateStr();
    let record = await AttendanceModel.findOne({ user: req.user._id, date });
    if (record?.checkIn?.time) return fail(res, 'You have already checked in today.');
    if (!record) record = new AttendanceModel({ user: req.user._id, date });
    record.checkIn = place(req.body);
    await record.save();
    attachPlace(AttendanceModel, record._id, 'checkIn.place', record.checkIn.lat, record.checkIn.lng);
    res.json({ success: true, message: 'Checked in.', data: record });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to record your check-in'));
  }
};

export const checkOut = async (req, res) => {
  try {
    const date = istDateStr();
    const record = await AttendanceModel.findOne({ user: req.user._id, date });
    if (!record?.checkIn?.time) return fail(res, 'Please check in before checking out.');
    if (record.checkOut?.time) return fail(res, 'You have already checked out today.');
    record.checkOut = place(req.body);
    await record.save();
    attachPlace(AttendanceModel, record._id, 'checkOut.place', record.checkOut.lat, record.checkOut.lng);
    res.json({ success: true, message: 'Checked out.', data: record });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to record your check-out'));
  }
};

const MONTH_PATTERN = /^\d{4}-\d{2}$/;

/** The caller's own attendance for one calendar month (defaults to the current IST month). */
export const listMine = async (req, res) => {
  try {
    const month = MONTH_PATTERN.test(req.query.month || '') ? req.query.month : istDateStr().slice(0, 7);
    const records = await AttendanceModel.find({ user: req.user._id, date: { $gte: `${month}-01`, $lte: `${month}-31` } }).sort({ date: 1 });
    const settings = await getOrCreateHrSettings();
    res.json({ success: true, data: records.map((r) => withLateness(r, settings)) });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to load your attendance'));
  }
};

export const getToday = async (req, res) => {
  try {
    const record = await AttendanceModel.findOne({ user: req.user._id, date: istDateStr() });
    if (!record) return res.json({ success: true, data: null });
    const settings = await getOrCreateHrSettings();
    res.json({ success: true, data: withLateness(record, settings) });
  } catch (error) {
    fail(res, friendlyMessage(error, "Failed to load today's attendance"));
  }
};

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export const getReport = async (req, res) => {
  try {
    const { from, to, department, userId } = req.query;
    const query = {};
    if (from && to && DATE_PATTERN.test(from) && DATE_PATTERN.test(to)) query.date = { $gte: from, $lte: to };
    else if (from && DATE_PATTERN.test(from)) query.date = { $gte: from };
    else if (to && DATE_PATTERN.test(to)) query.date = { $lte: to };

    if (userId) {
      query.user = userId;
    } else if (department) {
      const ids = await UserModel.find({ department }).distinct('_id');
      query.user = { $in: ids };
    }

    const records = await AttendanceModel.find(query).populate('user', 'firstName lastName email employeeId department avatar').sort({ date: -1 });
    const settings = await getOrCreateHrSettings();
    res.json({ success: true, data: records.map((r) => withLateness(r, settings)) });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to load the attendance report'));
  }
};

/** Admin: every sign-in and sign-out with where it happened - coordinates and the place name - newest first. */
export const listLoginActivity = async (req, res) => {
  try {
    const query = loginActivityFilter(req.query);
    const events = await LoginEventModel.find(query).sort({ at: -1 }).limit(500).populate('user', 'firstName lastName email employeeId avatar role').lean();
    res.json({ success: true, data: events });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to load the sign-in activity'));
  }
};

/** The date range / person filter shared by the sign-in activity list and its bulk delete. */
const loginActivityFilter = ({ from, to, userId }) => {
  const query = {};
  const range = {};
  if (DATE_PATTERN.test(from || '')) range.$gte = new Date(`${from}T00:00:00+05:30`);
  if (DATE_PATTERN.test(to || '')) range.$lte = new Date(`${to}T23:59:59.999+05:30`);
  if (Object.keys(range).length) query.at = range;
  if (typeof userId === 'string' && /^[0-9a-f]{24}$/i.test(userId)) query.user = userId;
  return query;
};

/** Admin: delete sign-in/out records - the ones picked (`ids`), or everything in the date range (`all: true` with from/to). */
export const deleteLoginActivity = async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    let filter;
    if (body.all === true) {
      filter = loginActivityFilter(body);
    } else if (Array.isArray(body.ids)) {
      const ids = [...new Set(body.ids.filter((id) => typeof id === 'string' && /^[0-9a-f]{24}$/i.test(id)))];
      if (ids.length === 0) return fail(res, 'Pick at least one record to delete.');
      if (ids.length > 5000) return fail(res, 'Too many records at once. Delete them in smaller groups.');
      filter = { _id: { $in: ids } };
    } else {
      return fail(res, 'Pick the records to delete, or choose to delete everything in the date range.');
    }
    const result = await LoginEventModel.deleteMany(filter);
    res.json({ success: true, message: `${result.deletedCount} record${result.deletedCount === 1 ? '' : 's'} deleted.`, data: { deleted: result.deletedCount } });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to delete the sign-in activity'));
  }
};

export const correctAttendance = async (req, res) => {
  try {
    const record = await AttendanceModel.findById(req.params.id);
    if (!record) return fail(res, 'Attendance record not found.');

    const { checkIn: checkInUpdate, checkOut: checkOutUpdate, status, correctionNote } = req.body;
    if (checkInUpdate !== undefined) {
      record.checkIn = { ...record.checkIn.toObject(), ...checkInUpdate, time: checkInUpdate.time ? new Date(checkInUpdate.time) : record.checkIn.time };
    }
    if (checkOutUpdate !== undefined) {
      record.checkOut = { ...record.checkOut.toObject(), ...checkOutUpdate, time: checkOutUpdate.time ? new Date(checkOutUpdate.time) : record.checkOut.time };
    }
    if (status !== undefined) record.status = status;
    record.source = 'admin-correction';
    record.correctedBy = String(req.user._id);
    record.correctionNote = String(correctionNote || '').trim();

    await record.save();
    res.json({ success: true, message: 'Attendance record updated.', data: record });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to update the attendance record'));
  }
};

export const deleteAttendance = async (req, res) => {
  try {
    const record = await AttendanceModel.findByIdAndDelete(req.params.id);
    if (!record) return fail(res, 'Attendance record not found.');
    res.json({ success: true, message: 'Attendance record deleted.', data: { _id: String(record._id) } });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to delete the attendance record'));
  }
};

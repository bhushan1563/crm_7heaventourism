import mongoose from 'mongoose';

// One record per person per calendar day (IST - see attendanceController.js's istDateStr). Check-in and check-out times,
// and location, are always stamped by the server itself; a client never gets to say what time it is.
const stampSchema = new mongoose.Schema(
  {
    time: { type: Date, default: null },
    lat: { type: Number, default: null },
    lng: { type: Number, default: null },
    accuracy: { type: Number, default: null },
    place: { type: String, default: '' }
  },
  { _id: false }
);

const attendanceSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    date: { type: String, required: true }, // "YYYY-MM-DD", IST calendar day
    checkIn: { type: stampSchema, default: () => ({}) },
    checkOut: { type: stampSchema, default: () => ({}) },
    status: { type: String, enum: ['present', 'half_day', 'absent', 'on_leave', 'weekly_off', 'holiday'], default: 'present' },
    source: { type: String, enum: ['self', 'admin-correction'], default: 'self' },
    correctedBy: { type: String, default: '' },
    correctionNote: { type: String, default: '' }
  },
  { timestamps: true }
);

attendanceSchema.index({ user: 1, date: 1 }, { unique: true });

export const AttendanceModel = mongoose.model('Attendance', attendanceSchema);
export default AttendanceModel;

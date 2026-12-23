import express from 'express';
import { checkIn, checkOut, correctAttendance, deleteAttendance, getReport, getToday, listLoginActivity, deleteLoginActivity, listMine } from '../controllers/attendanceController.js';
import { protect } from '../middleware/auth.js';
import { checkRights } from '../middleware/checkRights.js';

const router = express.Router();

router.use(protect);

router.post('/check-in', checkRights('hr_attendance', 'canCreate'), checkIn);
router.post('/check-out', checkRights('hr_attendance', 'canCreate'), checkOut);
router.get('/today', checkRights('hr_attendance', 'canRead'), getToday);
router.get('/me', checkRights('hr_attendance', 'canRead'), listMine);
// Everyone else's attendance, across any date range: canEditOthers (not canRead) so this stays admin-only, same
// as the HR onboarding pending queue.
router.get('/report', checkRights('hr_attendance', 'canEditOthers'), getReport);
// Where people signed in and out (coordinates and place name): the same admin-only grant as the team report.
router.get('/login-activity', checkRights('hr_attendance', 'canEditOthers'), listLoginActivity);
// Removing sign-in records (picked ones, or a whole date range) is a delete.
router.delete('/login-activity', checkRights('hr_attendance', 'canDelete'), deleteLoginActivity);
router.patch('/:id', checkRights('hr_attendance', 'canUpdate'), correctAttendance);
router.delete('/:id', checkRights('hr_attendance', 'canDelete'), deleteAttendance);

export default router;

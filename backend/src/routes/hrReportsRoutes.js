import express from 'express';
import { getMyReport, getTeamReport } from '../controllers/hrReportsController.js';
import { protect } from '../middleware/auth.js';
import { checkRights } from '../middleware/checkRights.js';

const router = express.Router();

router.use(protect);

router.get('/me', checkRights('hr_reports', 'canRead'), getMyReport);
// Every employee's summary at once is for administrators - canUpdate, not the canRead everyone has by the fallback.
router.get('/team', checkRights('hr_reports', 'canUpdate'), getTeamReport);

export default router;

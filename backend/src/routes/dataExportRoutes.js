import express from 'express';
import { downloadAllData } from '../controllers/dataExportController.js';
import { protect } from '../middleware/auth.js';
import { checkRights } from '../middleware/checkRights.js';
import { dataExportLimiter } from '../middleware/rateLimit.js';

const router = express.Router();

router.use(protect);

// The HR-settings right gets a person to the settings screen; the controller then insists on an actual Admin.
router.get('/', checkRights('hr_settings', 'canUpdate'), dataExportLimiter, downloadAllData);

export default router;

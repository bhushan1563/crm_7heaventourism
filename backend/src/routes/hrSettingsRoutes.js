import express from 'express';
import { getHrSettings, updateHrSettings, sendTestEmail, getLocationFlag } from '../controllers/hrSettingsController.js';
import { protect } from '../middleware/auth.js';
import { checkRights } from '../middleware/checkRights.js';

const router = express.Router();

// Public: the login page needs this before anyone is signed in, and it's not sensitive (see the controller).
router.get('/location-enabled', getLocationFlag);

router.use(protect);

// Same reasoning as the rights screen itself: reading this needs the same right as changing it, so the canRead
// the fallback grants everyone never actually opens HR Settings to them.
router.get('/', checkRights('hr_settings', 'canUpdate'), getHrSettings);
router.patch('/', checkRights('hr_settings', 'canUpdate'), updateHrSettings);
router.post('/test-email', checkRights('hr_settings', 'canUpdate'), sendTestEmail);

export default router;

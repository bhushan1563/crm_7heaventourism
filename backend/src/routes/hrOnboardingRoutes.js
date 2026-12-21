import express from 'express';
import { decideOnboarding, getMyOnboarding, listPendingOnboarding, submitOnboarding } from '../controllers/hrOnboardingController.js';
import { protect } from '../middleware/auth.js';
import { checkRights } from '../middleware/checkRights.js';

const router = express.Router();

router.use(protect);

router.post('/', checkRights('hr_onboarding', 'canCreate'), submitOnboarding);
router.get('/me', checkRights('hr_onboarding', 'canRead'), getMyOnboarding);
// The pending queue is for administrators: canEditOthers (not canRead) so the ordinary canRead everyone has on
// their own onboarding status never also opens this list of other people's submissions.
router.get('/pending', checkRights('hr_onboarding', 'canEditOthers'), listPendingOnboarding);
router.patch('/:id/decide', checkRights('hr_onboarding', 'canUpdate'), decideOnboarding);

export default router;

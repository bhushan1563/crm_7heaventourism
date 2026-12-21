import express from 'express';
import { createLeave, decideLeave, listForApproval, listMyLeave } from '../controllers/leaveController.js';
import { protect } from '../middleware/auth.js';
import { checkRights } from '../middleware/checkRights.js';

const router = express.Router();

router.use(protect);

router.post('/', checkRights('hr_leave', 'canCreate'), createLeave);
router.get('/me', checkRights('hr_leave', 'canRead'), listMyLeave);
// Approving or rejecting leave is not a role-based right - it is whoever manages the requester's department (or an
// Admin); see leaveController.js's listForApproval/decideLeave.
router.get('/for-approval', listForApproval);
router.patch('/:id/decide', decideLeave);

export default router;

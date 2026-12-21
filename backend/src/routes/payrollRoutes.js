import express from 'express';
import { emailPayslip, generatePayslip, listPayslips } from '../controllers/payrollController.js';
import { protect } from '../middleware/auth.js';
import { checkRights } from '../middleware/checkRights.js';

const router = express.Router();

router.use(protect);

router.post('/', checkRights('hr_payroll', 'canCreate'), generatePayslip);
router.get('/', checkRights('hr_payroll', 'canRead'), listPayslips);
router.post('/:id/email', checkRights('hr_payroll', 'canUpdate'), emailPayslip);

export default router;

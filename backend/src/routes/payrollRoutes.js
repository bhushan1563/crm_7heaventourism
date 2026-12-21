import express from 'express';
import { emailPayslip, generatePayslip, getPayslipForm, listPayslips } from '../controllers/payrollController.js';
import { protect } from '../middleware/auth.js';
import { checkRights } from '../middleware/checkRights.js';

const router = express.Router();

router.use(protect);

router.post('/', checkRights('hr_payroll', 'canCreate'), generatePayslip);
router.get('/', checkRights('hr_payroll', 'canRead'), listPayslips);
// What the Admin's "Generate a payslip" form starts from (the company's lines + an employee's latest payslip): generating rights.
router.get('/form', checkRights('hr_payroll', 'canCreate'), getPayslipForm);
router.post('/:id/email', checkRights('hr_payroll', 'canUpdate'), emailPayslip);

export default router;

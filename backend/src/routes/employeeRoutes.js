import express from 'express';
import { listEmployees, updateEmployee } from '../controllers/employeeController.js';
import { protect } from '../middleware/auth.js';
import { checkRights } from '../middleware/checkRights.js';

const router = express.Router();

router.use(protect);

// The full roster (names, departments, HR status) is for administrators - canUpdate, not the canRead everyone has
// by the normal fallback, same reasoning as departments/hrSettings.
router.get('/', checkRights('hr_employees', 'canUpdate'), listEmployees);
router.patch('/:id', checkRights('hr_employees', 'canUpdate'), updateEmployee);

export default router;

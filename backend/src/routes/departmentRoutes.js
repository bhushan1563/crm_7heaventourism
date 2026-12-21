import express from 'express';
import { createDepartment, deleteDepartment, listDepartments, updateDepartment } from '../controllers/departmentController.js';
import { protect } from '../middleware/auth.js';
import { checkRights } from '../middleware/checkRights.js';

const router = express.Router();

router.use(protect);

// Departments (and who manages them) are an HR setting, not team-shared data - same canUpdate-everywhere gate as
// the rights screen itself, so the canRead the fallback grants everyone never actually opens this screen to them.
router.get('/', checkRights('hr_settings', 'canUpdate'), listDepartments);
router.post('/', checkRights('hr_settings', 'canCreate'), createDepartment);
router.patch('/:id', checkRights('hr_settings', 'canUpdate'), updateDepartment);
router.delete('/:id', checkRights('hr_settings', 'canDelete'), deleteDepartment);

export default router;

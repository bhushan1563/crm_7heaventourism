import express from 'express';
import { protect } from '../middleware/auth.js';
import { checkRights } from '../middleware/checkRights.js';
import { createTask, listMyTasks, listAllTasks, updateTask, updateTaskStatus, deleteTask } from '../controllers/dailyTaskController.js';

const router = express.Router();
router.use(protect);

router.get('/me', checkRights('hr_tasks', 'canRead'), listMyTasks);
// Every task of every person is for administrators (hr_tasks.canUpdate) - see EXCEPTIONS in routes-rights.test.js.
router.get('/', checkRights('hr_tasks', 'canUpdate'), listAllTasks);
router.post('/', checkRights('hr_tasks', 'canCreate'), createTask);
router.patch('/:id', checkRights('hr_tasks', 'canUpdate'), updateTask);
// Marking a task's own status is based on being its assignee (or an Admin), not a role-based right - see dailyTaskController.js.
router.patch('/:id/status', updateTaskStatus);
router.delete('/:id', checkRights('hr_tasks', 'canDelete'), deleteTask);

export default router;

import express from 'express';
import { createAnnouncement, deleteAnnouncement, listAnnouncements, updateAnnouncement } from '../controllers/announcementController.js';
import { protect } from '../middleware/auth.js';
import { checkRights } from '../middleware/checkRights.js';

const router = express.Router();

router.use(protect);

router.get('/', checkRights('hr_announcements', 'canRead'), listAnnouncements);
router.post('/', checkRights('hr_announcements', 'canCreate'), createAnnouncement);
router.patch('/:id', checkRights('hr_announcements', 'canUpdate'), updateAnnouncement);
router.delete('/:id', checkRights('hr_announcements', 'canDelete'), deleteAnnouncement);

export default router;

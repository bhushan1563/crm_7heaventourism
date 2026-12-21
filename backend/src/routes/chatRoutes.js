import express from 'express';
import { protect } from '../middleware/auth.js';
import { checkRights } from '../middleware/checkRights.js';
import {
  listThreads,
  createThread,
  listMessages,
  sendMessage,
  markThreadRead,
  adminListThreads,
  adminListMessages,
  listChatPeople
} from '../controllers/chatController.js';

const router = express.Router();
router.use(protect);

router.get('/people', checkRights('hr_chat', 'canRead'), listChatPeople);
router.get('/threads', checkRights('hr_chat', 'canRead'), listThreads);
router.post('/threads', checkRights('hr_chat', 'canCreate'), createThread);
router.get('/threads/:id/messages', checkRights('hr_chat', 'canRead'), listMessages);
router.post('/threads/:id/messages', checkRights('hr_chat', 'canCreate'), sendMessage);
// Marking messages read is a read-side action (it never changes what anyone wrote) - see EXCEPTIONS in routes-rights.test.js.
router.patch('/threads/:id/read', checkRights('hr_chat', 'canRead'), markThreadRead);

// Admin audit: every thread, decrypted - a deliberate, explicit grant separate from ordinary chat access.
router.get('/admin/threads', checkRights('hr_chat_admin', 'canUpdate'), adminListThreads);
router.get('/admin/threads/:id/messages', checkRights('hr_chat_admin', 'canUpdate'), adminListMessages);

export default router;

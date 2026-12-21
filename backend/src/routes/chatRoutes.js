import express from 'express';
import { protect } from '../middleware/auth.js';
import { checkRights } from '../middleware/checkRights.js';
import {
  listThreads,
  createThread,
  listMessages,
  sendMessage,
  markThreadRead,
  deleteMessage,
  removeThreadForMe,
  setThreadMuted,
  setThreadPinned,
  clearThreadForMe,
  updateThread,
  adminListThreads,
  adminListMessages,
  adminDeleteThread,
  adminDeleteMessage,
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
// Self-service actions on one's own message/conversation - no rights tag (see NO_RIGHTS_TAG in routes-rights.test.js).
router.delete('/threads/:id/messages/:messageId', deleteMessage);
router.delete('/threads/:id', removeThreadForMe);
router.patch('/threads/:id/mute', setThreadMuted);
router.patch('/threads/:id/pin', setThreadPinned);
router.post('/threads/:id/clear', clearThreadForMe);
// Renaming/managing a group one already belongs to needs only the right to use chat at all - see EXCEPTIONS.
router.patch('/threads/:id', checkRights('hr_chat', 'canCreate'), updateThread);

// Admin audit: every thread, decrypted - a deliberate, explicit grant separate from ordinary chat access.
router.get('/admin/threads', checkRights('hr_chat_admin', 'canUpdate'), adminListThreads);
router.get('/admin/threads/:id/messages', checkRights('hr_chat_admin', 'canUpdate'), adminListMessages);
// Permanent removal - for everybody, not just one person's view - so it needs the audit grant's delete right.
router.delete('/admin/threads/:id', checkRights('hr_chat_admin', 'canDelete'), adminDeleteThread);
router.delete('/admin/threads/:id/messages/:messageId', checkRights('hr_chat_admin', 'canDelete'), adminDeleteMessage);

export default router;

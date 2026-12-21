import express from 'express';
import { protect } from '../middleware/auth.js';
import {
  listMyNotifications,
  markNotificationRead,
  markAllNotificationsRead,
  deleteNotification,
  clearMyNotifications,
  markSeenByLink,
  getNotificationPrefs,
  updateNotificationPrefs,
  sendTestPush,
  subscribeToPush,
  unsubscribeFromPush
} from '../controllers/notificationController.js';

const router = express.Router();
router.use(protect);

// Every route here only ever touches the signed-in person's own notifications/subscriptions - no rights module
// fits "read your own alerts" any better than the auth routes' own profile/password endpoints do (see
// NO_RIGHTS_TAG in routes-rights.test.js), so none of these carry a checkRights tag.
router.get('/', listMyNotifications);
router.patch('/:id/read', markNotificationRead);
router.patch('/read-all', markAllNotificationsRead);
router.post('/push-subscribe', subscribeToPush);
router.delete('/push-subscribe', unsubscribeFromPush);
router.post('/seen', markSeenByLink);
router.get('/prefs', getNotificationPrefs);
router.patch('/prefs', updateNotificationPrefs);
router.post('/push-test', sendTestPush);
router.delete('/:id', deleteNotification);
router.delete('/', clearMyNotifications);

export default router;

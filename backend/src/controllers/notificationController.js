import NotificationModel from '../models/Notification.js';
import UserModel from '../models/User.js';
import { friendlyMessage } from '../utils/errors.js';
import { isPushConfigured, sendPushToUser } from '../utils/webPush.js';
import { emitToUser } from '../realtime/io.js';

const fail = (res, message) => res.status(200).json({ success: false, message });

export const listMyNotifications = async (req, res) => {
  try {
    const notifications = await NotificationModel.find({ user: req.user._id }).sort({ createdAt: -1 }).limit(50);
    const unreadCount = await NotificationModel.countDocuments({ user: req.user._id, read: false });
    res.json({ success: true, data: { notifications, unreadCount } });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to load your notifications'));
  }
};

export const markNotificationRead = async (req, res) => {
  try {
    const notification = await NotificationModel.findOneAndUpdate(
      { _id: req.params.id, user: req.user._id },
      { read: true },
      { new: true }
    );
    if (!notification) return fail(res, 'Notification not found.');
    res.json({ success: true, data: notification });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to update the notification'));
  }
};

export const markAllNotificationsRead = async (req, res) => {
  try {
    await NotificationModel.updateMany({ user: req.user._id, read: false }, { read: true });
    res.json({ success: true });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to update your notifications'));
  }
};

/** Checking a notification removes it from the bell for good (only the person's own). */
export const deleteNotification = async (req, res) => {
  try {
    await NotificationModel.deleteOne({ _id: req.params.id, user: req.user._id });
    res.json({ success: true });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to remove the notification'));
  }
};

/** The person opened the page a notification points to: every notification of theirs for that page is done with. Other
 * open tabs/devices of theirs are told so their bells clear too. */
export const markSeenByLink = async (req, res) => {
  try {
    const link = req.body?.link;
    if (typeof link !== 'string' || !link.startsWith('/') || link.length > 300) return fail(res, 'link must be a page path.');
    await NotificationModel.deleteMany({ user: req.user._id, link });
    emitToUser(req.user._id, 'notification:removed', { link });
    res.json({ success: true });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to update your notifications'));
  }
};

export const clearMyNotifications = async (req, res) => {
  try {
    await NotificationModel.deleteMany({ user: req.user._id });
    res.json({ success: true });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to clear your notifications'));
  }
};

export const subscribeToPush = async (req, res) => {
  try {
    const { endpoint, keys } = req.body?.subscription || req.body || {};
    if (!endpoint || !keys?.p256dh || !keys?.auth) return fail(res, 'That push subscription looks incomplete.');

    // A device (endpoint) belongs to exactly one person at a time: if someone else signed in on this browser before,
    // detach it from them first, so their private messages never reach the next person's phone.
    await UserModel.updateMany({ _id: { $ne: req.user._id } }, { $pull: { pushSubscriptions: { endpoint } } });
    await UserModel.updateOne({ _id: req.user._id }, { $pull: { pushSubscriptions: { endpoint } } });
    const userAgent = String(req.headers['user-agent'] || '').slice(0, 200);
    const deviceType = /iPhone|iPad|iPod/i.test(userAgent) ? 'ios' : /Android/i.test(userAgent) ? 'android' : 'desktop';
    await UserModel.updateOne(
      { _id: req.user._id },
      { $push: { pushSubscriptions: { endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth }, deviceType, userAgent } } }
    );
    res.json({ success: true, message: 'Push notifications enabled on this device.' });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to enable push notifications'));
  }
};

export const unsubscribeFromPush = async (req, res) => {
  try {
    const endpoint = req.body?.endpoint || req.query?.endpoint;
    if (!endpoint) return fail(res, 'No subscription to remove.');
    await UserModel.updateOne({ _id: req.user._id }, { $pull: { pushSubscriptions: { endpoint } } });
    res.json({ success: true, message: 'Push notifications disabled on this device.' });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to disable push notifications'));
  }
};

/** What push can do right now, plus this person's own settings - drives the notification settings panel. */
export const getNotificationPrefs = async (req, res) => {
  try {
    const user = await UserModel.findById(req.user._id).select('pushSubscriptions notificationPrefs');
    res.json({
      success: true,
      data: {
        pushAvailable: isPushConfigured(),
        devices: (user?.pushSubscriptions || []).length,
        hidePreview: Boolean(user?.notificationPrefs?.hidePreview)
      }
    });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to load your notification settings'));
  }
};

export const updateNotificationPrefs = async (req, res) => {
  try {
    if (typeof req.body?.hidePreview !== 'boolean') return fail(res, 'hidePreview must be true or false.');
    await UserModel.updateOne({ _id: req.user._id }, { $set: { 'notificationPrefs.hidePreview': req.body.hidePreview } });
    res.json({ success: true, data: { hidePreview: req.body.hidePreview } });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to save your notification settings'));
  }
};

/** Sends a test system notification to this person's own subscribed devices (nobody else's). */
export const sendTestPush = async (req, res) => {
  try {
    if (!isPushConfigured()) return fail(res, 'Push notifications are not set up on the server yet (VAPID keys are missing).');
    const result = await sendPushToUser(req.user._id, {
      title: '7Heaven test notification',
      body: 'Notifications are working on this device.',
      link: '/hr',
      type: 'test',
      tag: 'test'
    });
    if (!result.sent) return fail(res, result.removed ? 'That device had expired; turn notifications on again.' : 'No device is subscribed yet. Tap "Turn on notifications" first.');
    res.json({ success: true, message: `Test sent to ${result.sent} device${result.sent === 1 ? '' : 's'}.`, data: result });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to send the test notification'));
  }
};

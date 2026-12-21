import NotificationModel from '../models/Notification.js';
import UserModel from '../models/User.js';
import { friendlyMessage } from '../utils/errors.js';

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

    await UserModel.updateOne({ _id: req.user._id }, { $pull: { pushSubscriptions: { endpoint } } });
    await UserModel.updateOne(
      { _id: req.user._id },
      { $push: { pushSubscriptions: { endpoint, keys: { p256dh: keys.p256dh, auth: keys.auth } } } }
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

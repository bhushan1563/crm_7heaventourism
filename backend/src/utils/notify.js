import NotificationModel from '../models/Notification.js';
import { emitToUser } from '../realtime/io.js';
import { sendPushToUser } from './webPush.js';

/** Creates the in-app notification row, pushes it live over the socket, and - if the person has a push
 * subscription - over Web Push. Used for every HR event that should alert someone: a new chat message, a leave
 * decision, a payslip becoming available, a new announcement. Never throws; a failed push/socket push just means
 * the person sees it next time they open the bell instead of immediately. */
export const notifyUser = async (userId, { type, title, body = '', link = '' }) => {
  const notification = await NotificationModel.create({ user: userId, type, title, body, link });
  emitToUser(userId, 'notification', notification.toObject());
  sendPushToUser(userId, { title, body, link }).catch(() => {});
  return notification;
};

export const notifyUsers = (userIds, payload) => Promise.all(userIds.map((id) => notifyUser(id, payload)));

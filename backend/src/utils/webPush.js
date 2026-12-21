import { setVapidDetails, sendNotification } from 'web-push';
import { config } from '../config/env.js';
import UserModel from '../models/User.js';

const configured = Boolean(config.vapidPublicKey && config.vapidPrivateKey);
if (configured) {
  setVapidDetails(config.vapidSubject, config.vapidPublicKey, config.vapidPrivateKey);
}

/** Pushes to every browser/PWA/phone the person has subscribed from. Silently does nothing if VAPID isn't
 * configured (in-app + email notifications still work) - mirrors mailer.js's "not configured yet" behaviour.
 * If the person chose to hide previews, the system notification says only "New message" (no sender, no text).
 * Resolves to { sent, failed, removed } so a "send me a test" button can report what happened. Never throws. */
export const sendPushToUser = async (userId, payload) => {
  const result = { sent: 0, failed: 0, removed: 0 };
  if (!configured) return result;
  try {
    const user = await UserModel.findById(userId).select('pushSubscriptions notificationPrefs');
    if (!user?.pushSubscriptions?.length) return result;

    const safe = user.notificationPrefs?.hidePreview ? { ...payload, title: 'New notification', body: 'Open the app to read it.', senderName: undefined } : payload;
    const body = JSON.stringify(safe);
    const stale = [];
    await Promise.all(
      user.pushSubscriptions.map(async (sub) => {
        try {
          await sendNotification({ endpoint: sub.endpoint, keys: sub.keys }, body, { TTL: 60 * 60 * 24, urgency: 'high' });
          result.sent += 1;
        } catch (error) {
          result.failed += 1;
          if (error.statusCode === 404 || error.statusCode === 410) stale.push(sub.endpoint); // the browser dropped this subscription
          else console.warn(`[7Heaven] Web push failed (${error.statusCode || error.code || 'error'}): ${error.message}`);
        }
      })
    );
    if (stale.length) {
      result.removed = stale.length;
      await UserModel.updateOne({ _id: userId }, { $pull: { pushSubscriptions: { endpoint: { $in: stale } } } });
    }
  } catch (error) {
    console.warn(`[7Heaven] Web push skipped: ${error.message}`);
  }
  return result;
};

export const isPushConfigured = () => configured;

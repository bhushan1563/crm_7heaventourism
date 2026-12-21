import { setVapidDetails, sendNotification } from 'web-push';
import { config } from '../config/env.js';
import UserModel from '../models/User.js';

const configured = Boolean(config.vapidPublicKey && config.vapidPrivateKey);
if (configured) {
  setVapidDetails(config.vapidSubject, config.vapidPublicKey, config.vapidPrivateKey);
}

/** Pushes to every browser/PWA tab the person has subscribed from. Silently does nothing if VAPID isn't
 * configured (in-app + email notifications still work) - mirrors mailer.js's "not configured yet" behaviour. */
export const sendPushToUser = async (userId, payload) => {
  if (!configured) return;
  const user = await UserModel.findById(userId).select('pushSubscriptions');
  if (!user?.pushSubscriptions?.length) return;

  const body = JSON.stringify(payload);
  const stale = [];
  await Promise.all(
    user.pushSubscriptions.map(async (sub) => {
      try {
        await sendNotification({ endpoint: sub.endpoint, keys: sub.keys }, body);
      } catch (error) {
        if (error.statusCode === 404 || error.statusCode === 410) stale.push(sub.endpoint); // the browser dropped this subscription
      }
    })
  );
  if (stale.length) {
    await UserModel.updateOne({ _id: userId }, { $pull: { pushSubscriptions: { endpoint: { $in: stale } } } });
  }
};

export const isPushConfigured = () => configured;

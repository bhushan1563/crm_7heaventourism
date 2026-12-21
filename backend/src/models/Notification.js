import mongoose from 'mongoose';

// One row per person per event (new chat message, leave decided, payslip ready, announcement posted, ...). The
// in-app bell reads this; the same event also goes out over the socket and, if the person has a push
// subscription, over Web Push - see utils/notify.js.
const notificationSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    type: { type: String, required: true }, // 'chat_message' | 'leave_decided' | 'payslip_ready' | 'announcement' | ...
    title: { type: String, required: true },
    body: { type: String, default: '' },
    link: { type: String, default: '' }, // where clicking the notification should go, e.g. /hr/chat/<threadId>
    read: { type: Boolean, default: false },
    meta: { type: Object, default: {} } // optional display details for the popup, e.g. { senderName, senderAvatar, conversationName }
  },
  { timestamps: true }
);

notificationSchema.index({ user: 1, createdAt: -1 });

export const NotificationModel = mongoose.model('Notification', notificationSchema);
export default NotificationModel;

import mongoose from 'mongoose';

// A direct (2-person) or group conversation. Membership lives here, not on the messages, so leaving/joining a
// group doesn't require touching every message in it.
const chatThreadSchema = new mongoose.Schema(
  {
    type: { type: String, enum: ['direct', 'group'], required: true },
    name: { type: String, default: '' }, // group chats only; a direct thread is named from the other participant
    participants: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }],
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    lastMessageAt: { type: Date, default: null },
    // Soft "delete" of a direct conversation, per person - it stays intact for the other side (and for Admin audit)
    // and reappears for anyone here the moment new activity happens (see sendMessage in chatController.js).
    hiddenFor: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    // Per-person notification mute - messages still arrive and count as unread, they just never ping the bell/push.
    mutedBy: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    // Per-person "pin to the top of my list".
    pinnedBy: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    // Per-person "clear chat": this person no longer sees anything sent before `at`. It stays intact for everyone else
    // (and for Admin audit); messages sent afterwards show up normally.
    clearedAt: [{ _id: false, user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, at: { type: Date, default: Date.now } }]
  },
  { timestamps: true }
);

chatThreadSchema.index({ participants: 1 });

export const ChatThreadModel = mongoose.model('ChatThread', chatThreadSchema);
export default ChatThreadModel;

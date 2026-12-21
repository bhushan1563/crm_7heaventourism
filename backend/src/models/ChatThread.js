import mongoose from 'mongoose';

// A direct (2-person) or group conversation. Membership lives here, not on the messages, so leaving/joining a
// group doesn't require touching every message in it.
const chatThreadSchema = new mongoose.Schema(
  {
    type: { type: String, enum: ['direct', 'group'], required: true },
    name: { type: String, default: '' }, // group chats only; a direct thread is named from the other participant
    participants: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }],
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    lastMessageAt: { type: Date, default: null }
  },
  { timestamps: true }
);

chatThreadSchema.index({ participants: 1 });

export const ChatThreadModel = mongoose.model('ChatThread', chatThreadSchema);
export default ChatThreadModel;

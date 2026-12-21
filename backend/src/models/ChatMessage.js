import mongoose from 'mongoose';

// The message body is AES-256-GCM encrypted at rest (ciphertext/iv/authTag from utils/chatCrypto.js) - never stored
// as plain text, even though it isn't end-to-end (an Admin can still decrypt it for audit purposes).
const chatMessageSchema = new mongoose.Schema(
  {
    thread: { type: mongoose.Schema.Types.ObjectId, ref: 'ChatThread', required: true, index: true },
    sender: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    senderName: { type: String, default: '' },
    // A photo sent without a caption has no text, and an empty text encrypts to an empty ciphertext (still a valid, decryptable
    // value) - so it is only required when the message has no photo.
    ciphertext: { type: String, default: '', required: [function () { return !(this.attachments && this.attachments.length); }, 'Ciphertext is required'] },
    iv: { type: String, required: true },
    authTag: { type: String, required: true },
    // Embedded, not a ref: same lightweight photo-reference shape every other module stores (see toPhotoRef in
    // mediaController.js) rather than a Media ObjectId, since the message only ever needs to render the photo, never look
    // the Media doc back up.
    attachments: [
      {
        _id: false,
        token: { type: String, required: true },
        mime: { type: String, required: true },
        width: { type: Number, required: true },
        height: { type: Number, required: true },
        size: { type: Number, required: true }
      }
    ],
    readBy: [{ user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, at: { type: Date, default: Date.now } }],
    // Soft delete: the sender can remove their own message. The encrypted content stays in place for Admin audit;
    // everyone else just sees "Message deleted" (see decryptMessage in chatController.js).
    deletedAt: { type: Date, default: null },
    deletedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }
  },
  { timestamps: true }
);

chatMessageSchema.index({ thread: 1, createdAt: 1 });

export const ChatMessageModel = mongoose.model('ChatMessage', chatMessageSchema);
export default ChatMessageModel;

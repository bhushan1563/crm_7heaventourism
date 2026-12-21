import ChatThreadModel from '../models/ChatThread.js';
import ChatMessageModel from '../models/ChatMessage.js';
import UserModel from '../models/User.js';
import NotificationModel from '../models/Notification.js';
import MediaModel from '../models/Media.js';
import { encryptText, decryptText } from '../utils/chatCrypto.js';
import { emitToUser } from '../realtime/io.js';
import { notifyUsers } from '../utils/notify.js';
import { friendlyMessage } from '../utils/errors.js';
import { isAdminRole } from '../utils/security.js';

const fail = (res, message) => res.status(200).json({ success: false, message });
const MESSAGE_PAGE_SIZE = 50;
const MAX_ATTACHMENTS_PER_MESSAGE = 6;

/** Looks each attachment token back up in Media rather than trusting the mime/width/height/size the client sent -
 * the token is the only thing that has to be right. Silently drops anything that doesn't resolve to a real photo
 * (a stale or tampered-with token) instead of failing the whole send.
 * The photo's stored "purpose" is deliberately NOT checked: an identical photo is stored once (see mediaController),
 * so a picture that was first uploaded for onboarding or a quotation comes back with that purpose when it is sent in
 * chat. Requiring 'hr_chat' made such photos fail with "could not be found". The token is already unguessable and is
 * the same thing that gates /media/<token>, so no access is gained by attaching it. */
const resolveAttachments = async (tokens) => {
  if (!Array.isArray(tokens) || tokens.length === 0) return [];
  const clean = tokens.filter((t) => typeof t === 'string').slice(0, MAX_ATTACHMENTS_PER_MESSAGE);
  if (clean.length === 0) return [];
  const media = await MediaModel.find({ token: { $in: clean } }).select('token mime width height size');
  const byToken = new Map(media.map((m) => [m.token, m]));
  return clean
    .map((t) => byToken.get(t))
    .filter(Boolean)
    .map((m) => ({ token: m.token, mime: m.mime, width: m.width, height: m.height, size: m.size }));
};

const otherParticipants = (thread, userId) => thread.participants.filter((p) => String(p._id || p) !== String(userId));

const isParticipant = (thread, userId) => thread.participants.some((p) => String(p._id || p) === String(userId));

/** `forAdmin` is the one case a deleted message is still shown in full - the Chat Audit screen, gated by its own
 * separate hr_chat_admin grant (see routes/chatRoutes.js). Everyone else just sees "Message deleted". */
const decryptMessage = (message, { forAdmin = false } = {}) => {
  const hidden = !forAdmin && message.deletedAt;
  return {
    _id: message._id,
    thread: message.thread,
    sender: message.sender,
    senderName: message.senderName,
    text: hidden ? null : decryptText(message),
    attachments: hidden ? [] : message.attachments,
    deletedAt: message.deletedAt || null,
    readBy: message.readBy,
    createdAt: message.createdAt
  };
};

/** When this person last cleared the conversation (messages before it are hidden from them), or null. */
const clearedAtFor = (thread, userId) => {
  const entry = (thread.clearedAt || []).find((c) => String(c.user) === String(userId));
  return entry ? entry.at : null;
};

const threadSummary = async (thread, userId) => {
  const last = await ChatMessageModel.findOne({ thread: thread._id }).sort({ createdAt: -1 });
  return {
    _id: thread._id,
    type: thread.type,
    name: thread.name,
    participants: thread.participants,
    lastMessageAt: thread.lastMessageAt,
    lastMessagePreview: last ? (last.deletedAt ? 'Message deleted.' : decryptText(last).slice(0, 80) || (last.attachments?.length ? '📷 Photo' : '')) : '',
    muted: (thread.mutedBy || []).some((id) => String(id) === String(userId)),
    pinned: (thread.pinnedBy || []).some((id) => String(id) === String(userId)),
    unreadCount: await ChatMessageModel.countDocuments({
      thread: thread._id,
      sender: { $ne: userId },
      'readBy.user': { $ne: userId },
      deletedAt: null,
      ...(clearedAtFor(thread, userId) ? { createdAt: { $gt: clearedAtFor(thread, userId) } } : {})
    })
  };
};

export const listThreads = async (req, res) => {
  try {
    const threads = await ChatThreadModel.find({ participants: req.user._id, hiddenFor: { $ne: req.user._id } })
      .populate('participants', 'firstName lastName email avatar')
      .sort({ lastMessageAt: -1, createdAt: -1 });
    const data = await Promise.all(threads.map((t) => threadSummary(t, req.user._id)));
    // Pinned conversations first (each person's own pins), otherwise newest activity first - like WhatsApp.
    data.sort((a, b) => Number(b.pinned) - Number(a.pinned));
    res.json({ success: true, data });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to load your conversations'));
  }
};

export const createThread = async (req, res) => {
  try {
    if (!isAdminRole(req.user.role) && req.user.hrStatus !== 'verified') {
      return fail(res, 'Please complete HR onboarding and get verified before using chat.');
    }
    const { participantIds, name, type } = req.body;
    const ids = Array.from(new Set([...(Array.isArray(participantIds) ? participantIds : []), String(req.user._id)]));
    if (ids.length < 2) return fail(res, 'Pick at least one other person to chat with.');

    const users = await UserModel.find({ _id: { $in: ids }, deleted: false }).select('_id');
    if (users.length !== ids.length) return fail(res, 'One of the chosen people could not be found.');

    const kind = type === 'group' || ids.length > 2 ? 'group' : 'direct';
    if (kind === 'direct') {
      const existing = await ChatThreadModel.findOne({ type: 'direct', participants: { $all: ids, $size: 2 } });
      if (existing) return res.json({ success: true, data: existing });
    }

    const thread = await ChatThreadModel.create({
      type: kind,
      name: kind === 'group' ? String(name || '').trim() || 'Group chat' : '',
      participants: ids,
      createdBy: req.user._id
    });
    res.json({ success: true, message: 'Conversation started.', data: thread });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to start the conversation'));
  }
};

export const listMessages = async (req, res) => {
  try {
    const thread = await ChatThreadModel.findById(req.params.id);
    if (!thread || !isParticipant(thread, req.user._id)) return fail(res, 'Conversation not found.');

    const before = req.query.before && /^\d+$/.test(req.query.before) ? new Date(Number(req.query.before)) : null;
    const cleared = clearedAtFor(thread, req.user._id);
    const createdAt = { ...(before ? { $lt: before } : {}), ...(cleared ? { $gt: cleared } : {}) };
    const filter = { thread: thread._id, ...(Object.keys(createdAt).length ? { createdAt } : {}) };
    const messages = await ChatMessageModel.find(filter).sort({ createdAt: -1 }).limit(MESSAGE_PAGE_SIZE);
    res.json({ success: true, data: messages.reverse().map(decryptMessage) });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to load the conversation'));
  }
};

export const sendMessage = async (req, res) => {
  try {
    if (!isAdminRole(req.user.role) && req.user.hrStatus !== 'verified') {
      return fail(res, 'Please complete HR onboarding and get verified before using chat.');
    }
    const thread = await ChatThreadModel.findById(req.params.id).populate('participants', 'firstName lastName avatar');
    if (!thread || !isParticipant(thread, req.user._id)) return fail(res, 'Conversation not found.');

    const text = String(req.body.text || '').trim();
    const attachments = await resolveAttachments(req.body.attachments?.map((a) => (typeof a === 'string' ? a : a?.token)));
    if (!text && attachments.length === 0) {
      const asked = Array.isArray(req.body.attachments) && req.body.attachments.length > 0;
      return fail(res, asked ? 'That photo could not be found. Please attach it again.' : 'Write something, or attach a photo, first.');
    }

    const { ciphertext, iv, authTag } = encryptText(text);
    const message = await ChatMessageModel.create({
      thread: thread._id,
      sender: req.user._id,
      senderName: `${req.user.firstName} ${req.user.lastName}`.trim(),
      ciphertext,
      iv,
      authTag,
      attachments,
      readBy: [{ user: req.user._id }]
    });
    thread.lastMessageAt = message.createdAt;
    // New activity surfaces the conversation again for anyone who had hidden it (see removeThreadForMe).
    thread.hiddenFor = [];
    await thread.save();

    const recipients = otherParticipants(thread, req.user._id);
    const decrypted = decryptMessage(message);
    for (const recipient of recipients) {
      emitToUser(recipient._id, 'chat:message', { ...decrypted, thread: thread._id });
    }
    const mutedSet = new Set((thread.mutedBy || []).map(String));
    const toNotify = recipients.filter((r) => !mutedSet.has(String(r._id)));
    notifyUsers(
      toNotify.map((r) => r._id),
      {
        type: 'chat_message',
        title: `New message from ${decrypted.senderName}`,
        body: text ? text.slice(0, 120) : 'Sent a photo',
        link: `/hr/chat/${thread._id}`,
        meta: {
          threadId: String(thread._id),
          messageId: String(message._id),
          senderName: decrypted.senderName,
          senderAvatar: req.user.avatar || '',
          conversationName: thread.type === 'group' ? thread.name || 'Group chat' : ''
        }
      }
    ).catch(() => {});

    res.json({ success: true, data: decrypted });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to send the message'));
  }
};

export const markThreadRead = async (req, res) => {
  try {
    const thread = await ChatThreadModel.findById(req.params.id);
    if (!thread || !isParticipant(thread, req.user._id)) return fail(res, 'Conversation not found.');

    await ChatMessageModel.updateMany(
      { thread: thread._id, 'readBy.user': { $ne: req.user._id } },
      { $push: { readBy: { user: req.user._id } } }
    );

    // Seen it: the bell no longer needs to remind this person about that conversation. Removed (not just marked
    // read), and every open tab/device of theirs is told so its bell clears at once.
    const link = `/hr/chat/${thread._id}`;
    await NotificationModel.deleteMany({ user: req.user._id, type: 'chat_message', link });
    emitToUser(req.user._id, 'notification:removed', { link });

    // The others see their ticks turn blue without refreshing.
    for (const other of otherParticipants(thread, req.user._id)) {
      emitToUser(other._id, 'chat:read', { thread: thread._id, userId: String(req.user._id) });
    }

    res.json({ success: true });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to mark the conversation read'));
  }
};

/** Anyone may delete their own message (not a colleague's) - it is soft-deleted so Admin audit can still see it. */
export const deleteMessage = async (req, res) => {
  try {
    const thread = await ChatThreadModel.findById(req.params.id);
    if (!thread || !isParticipant(thread, req.user._id)) return fail(res, 'Conversation not found.');
    const message = await ChatMessageModel.findOne({ _id: req.params.messageId, thread: thread._id });
    if (!message) return fail(res, 'Message not found.');
    if (String(message.sender) !== String(req.user._id)) return fail(res, 'You can only delete your own messages.');

    if (!message.deletedAt) {
      message.deletedAt = new Date();
      message.deletedBy = req.user._id;
      await message.save();
    }
    for (const recipient of otherParticipants(thread, req.user._id)) {
      emitToUser(recipient._id, 'chat:message-deleted', { thread: thread._id, messageId: message._id });
    }
    res.json({ success: true, data: { _id: message._id, deletedAt: message.deletedAt } });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to delete the message'));
  }
};

/** Removing a conversation from one's own view: for a direct chat that just hides it for this person (it reappears
 * the moment the other side writes again); for a group it means leaving - the group itself, and the history, stay
 * intact for everyone else. */
export const removeThreadForMe = async (req, res) => {
  try {
    const thread = await ChatThreadModel.findById(req.params.id);
    if (!thread || !isParticipant(thread, req.user._id)) return fail(res, 'Conversation not found.');

    if (thread.type === 'group') {
      thread.participants = thread.participants.filter((p) => String(p) !== String(req.user._id));
      thread.mutedBy = (thread.mutedBy || []).filter((id) => String(id) !== String(req.user._id));
    } else if (!thread.hiddenFor.some((id) => String(id) === String(req.user._id))) {
      thread.hiddenFor.push(req.user._id);
    }
    await thread.save();
    res.json({ success: true, message: thread.type === 'group' ? 'You left the group.' : 'Conversation removed.' });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to remove the conversation'));
  }
};

/** Mutes/unmutes a conversation for the caller only - messages still arrive and still count unread, they just
 * never trigger the bell or a push notification. */
/** Pins or unpins a conversation to the top of the caller's own list. */
export const setThreadPinned = async (req, res) => {
  try {
    const thread = await ChatThreadModel.findById(req.params.id);
    if (!thread || !isParticipant(thread, req.user._id)) return fail(res, 'Conversation not found.');
    const pinned = Boolean(req.body.pinned);
    const already = (thread.pinnedBy || []).some((id) => String(id) === String(req.user._id));
    if (pinned && !already) thread.pinnedBy.push(req.user._id);
    if (!pinned && already) thread.pinnedBy = thread.pinnedBy.filter((id) => String(id) !== String(req.user._id));
    await thread.save();
    res.json({ success: true, data: { pinned } });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to update the pin'));
  }
};

/** "Clear chat": hides everything sent so far from the caller only. Others still see it; new messages appear normally. */
export const clearThreadForMe = async (req, res) => {
  try {
    const thread = await ChatThreadModel.findById(req.params.id);
    if (!thread || !isParticipant(thread, req.user._id)) return fail(res, 'Conversation not found.');
    thread.clearedAt = (thread.clearedAt || []).filter((c) => String(c.user) !== String(req.user._id));
    thread.clearedAt.push({ user: req.user._id, at: new Date() });
    await thread.save();
    // Whatever the bell was holding for this conversation is part of what was cleared.
    await NotificationModel.deleteMany({ user: req.user._id, type: 'chat_message', link: `/hr/chat/${thread._id}` });
    emitToUser(req.user._id, 'notification:removed', { link: `/hr/chat/${thread._id}` });
    res.json({ success: true, message: 'Chat cleared.' });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to clear the chat'));
  }
};

export const setThreadMuted = async (req, res) => {
  try {
    const thread = await ChatThreadModel.findById(req.params.id);
    if (!thread || !isParticipant(thread, req.user._id)) return fail(res, 'Conversation not found.');

    const muted = Boolean(req.body.muted);
    const already = (thread.mutedBy || []).some((id) => String(id) === String(req.user._id));
    if (muted && !already) thread.mutedBy.push(req.user._id);
    if (!muted && already) thread.mutedBy = thread.mutedBy.filter((id) => String(id) !== String(req.user._id));
    await thread.save();
    res.json({ success: true, data: { muted } });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to update notification settings'));
  }
};

/** Renaming a group, or adding/removing its members - any current member may do this, the same right that lets
 * them start a group chat in the first place (see routes/chatRoutes.js). Direct chats can't be renamed/managed:
 * their two participants are fixed. */
export const updateThread = async (req, res) => {
  try {
    const thread = await ChatThreadModel.findById(req.params.id);
    if (!thread || !isParticipant(thread, req.user._id)) return fail(res, 'Conversation not found.');
    if (thread.type !== 'group') return fail(res, 'Only group chats can be renamed or managed.');

    const { name, addParticipantIds, removeParticipantIds } = req.body;
    if (name !== undefined) {
      const trimmed = String(name).trim();
      if (!trimmed) return fail(res, 'The group needs a name.');
      thread.name = trimmed;
    }
    if (Array.isArray(addParticipantIds) && addParticipantIds.length) {
      const users = await UserModel.find({ _id: { $in: addParticipantIds }, deleted: false }).select('_id');
      const existing = new Set(thread.participants.map((p) => String(p)));
      for (const u of users) if (!existing.has(String(u._id))) thread.participants.push(u._id);
    }
    if (Array.isArray(removeParticipantIds) && removeParticipantIds.length) {
      const removeSet = new Set(removeParticipantIds.map(String));
      thread.participants = thread.participants.filter((p) => !removeSet.has(String(p)));
    }
    if (thread.participants.length < 2) return fail(res, 'A group needs at least two people.');

    await thread.save();
    await thread.populate('participants', 'firstName lastName email avatar');
    res.json({ success: true, message: 'Group updated.', data: await threadSummary(thread, req.user._id) });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to update the group'));
  }
};

/** Admin audit: every thread, and the decrypted messages of any one of them - gated by hr_chat_admin, a separate,
 * explicit grant from ordinary chat access (see routes/chatRoutes.js). */
export const adminListThreads = async (req, res) => {
  try {
    const threads = await ChatThreadModel.find({}).populate('participants', 'firstName lastName email avatar').sort({ lastMessageAt: -1 });
    const data = await Promise.all(threads.map((t) => threadSummary(t, req.user._id)));
    res.json({ success: true, data });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to load conversations'));
  }
};

export const adminListMessages = async (req, res) => {
  try {
    const thread = await ChatThreadModel.findById(req.params.id);
    if (!thread) return fail(res, 'Conversation not found.');
    const messages = await ChatMessageModel.find({ thread: thread._id }).sort({ createdAt: 1 });
    res.json({ success: true, data: messages.map((m) => decryptMessage(m, { forAdmin: true })) });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to load the conversation'));
  }
};

/** Admin: permanently delete a whole conversation - the thread, every message in it and the unread bell items it
 * produced - for everyone in it. (The sender's own "delete" only hides a message; this really removes it.) */
export const adminDeleteThread = async (req, res) => {
  try {
    const thread = await ChatThreadModel.findById(req.params.id);
    if (!thread) return fail(res, 'Conversation not found.');
    const removed = await ChatMessageModel.deleteMany({ thread: thread._id });
    await NotificationModel.deleteMany({ type: 'chat_message', 'meta.threadId': String(thread._id) }).catch(() => {});
    await ChatThreadModel.deleteOne({ _id: thread._id });
    for (const p of thread.participants) emitToUser(p, 'chat:thread-removed', { thread: thread._id });
    res.json({ success: true, message: `Conversation deleted (${removed.deletedCount} message${removed.deletedCount === 1 ? '' : 's'}).`, data: { _id: thread._id } });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to delete the conversation'));
  }
};

/** Admin: permanently delete one message (even one that was only soft-deleted by its sender) and refresh the
 * conversation's "last message" line. */
export const adminDeleteMessage = async (req, res) => {
  try {
    const thread = await ChatThreadModel.findById(req.params.id);
    if (!thread) return fail(res, 'Conversation not found.');
    const message = await ChatMessageModel.findOneAndDelete({ _id: req.params.messageId, thread: thread._id });
    if (!message) return fail(res, 'Message not found.');
    const last = await ChatMessageModel.findOne({ thread: thread._id }).sort({ createdAt: -1 }).select('createdAt');
    thread.lastMessageAt = last ? last.createdAt : null;
    await thread.save();
    for (const p of thread.participants) emitToUser(p, 'chat:message-deleted', { thread: thread._id, messageId: message._id });
    res.json({ success: true, message: 'Message deleted.', data: { _id: message._id } });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to delete the message'));
  }
};

export const listChatPeople = async (req, res) => {
  try {
    const filter = { deleted: false, active: true, role: { $ne: 'SuperAdmin' }, _id: { $ne: req.user._id } };
    if (!isAdminRole(req.user.role)) filter.hrStatus = 'verified';
    const people = await UserModel.find(filter).select('firstName lastName email role avatar').sort({ firstName: 1 });
    res.json({ success: true, data: people });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to load people'));
  }
};

import ChatThreadModel from '../models/ChatThread.js';
import ChatMessageModel from '../models/ChatMessage.js';
import UserModel from '../models/User.js';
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
 * the token is the only thing that has to be right. Silently drops anything that doesn't resolve to a real,
 * same-purpose photo (a stale or tampered-with token) instead of failing the whole send. */
const resolveAttachments = async (tokens) => {
  if (!Array.isArray(tokens) || tokens.length === 0) return [];
  const clean = tokens.filter((t) => typeof t === 'string').slice(0, MAX_ATTACHMENTS_PER_MESSAGE);
  if (clean.length === 0) return [];
  const media = await MediaModel.find({ token: { $in: clean }, purpose: 'hr_chat' }).select('token mime width height size');
  const byToken = new Map(media.map((m) => [m.token, m]));
  return clean
    .map((t) => byToken.get(t))
    .filter(Boolean)
    .map((m) => ({ token: m.token, mime: m.mime, width: m.width, height: m.height, size: m.size }));
};

const otherParticipants = (thread, userId) => thread.participants.filter((p) => String(p._id || p) !== String(userId));

const isParticipant = (thread, userId) => thread.participants.some((p) => String(p._id || p) === String(userId));

const decryptMessage = (message) => ({
  _id: message._id,
  thread: message.thread,
  sender: message.sender,
  senderName: message.senderName,
  text: decryptText(message),
  attachments: message.attachments,
  readBy: message.readBy,
  createdAt: message.createdAt
});

const threadSummary = async (thread, userId) => {
  const last = await ChatMessageModel.findOne({ thread: thread._id }).sort({ createdAt: -1 });
  return {
    _id: thread._id,
    type: thread.type,
    name: thread.name,
    participants: thread.participants,
    lastMessageAt: thread.lastMessageAt,
    lastMessagePreview: last ? decryptText(last).slice(0, 80) : '',
    unreadCount: await ChatMessageModel.countDocuments({
      thread: thread._id,
      sender: { $ne: userId },
      'readBy.user': { $ne: userId }
    })
  };
};

export const listThreads = async (req, res) => {
  try {
    const threads = await ChatThreadModel.find({ participants: req.user._id })
      .populate('participants', 'firstName lastName email avatar')
      .sort({ lastMessageAt: -1, createdAt: -1 });
    const data = await Promise.all(threads.map((t) => threadSummary(t, req.user._id)));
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
    const filter = { thread: thread._id, ...(before ? { createdAt: { $lt: before } } : {}) };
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
    if (!text && attachments.length === 0) return fail(res, 'Write something, or attach a photo, first.');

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
    await thread.save();

    const recipients = otherParticipants(thread, req.user._id);
    const decrypted = decryptMessage(message);
    for (const recipient of recipients) {
      emitToUser(recipient._id, 'chat:message', { ...decrypted, thread: thread._id });
    }
    notifyUsers(
      recipients.map((r) => r._id),
      { type: 'chat_message', title: `New message from ${decrypted.senderName}`, body: text ? text.slice(0, 120) : 'Sent a photo', link: `/hr/chat/${thread._id}` }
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
    res.json({ success: true });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to mark the conversation read'));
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
    res.json({ success: true, data: messages.map(decryptMessage) });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to load the conversation'));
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

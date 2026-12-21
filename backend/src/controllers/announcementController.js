import AnnouncementModel from '../models/Announcement.js';
import UserModel from '../models/User.js';
import { notifyUsers } from '../utils/notify.js';
import { friendlyMessage } from '../utils/errors.js';

const fail = (res, message) => res.status(200).json({ success: false, message });

export const listAnnouncements = async (req, res) => {
  try {
    const announcements = await AnnouncementModel.find({}).sort({ pinned: -1, createdAt: -1 });
    res.json({ success: true, data: announcements });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to load announcements'));
  }
};

export const createAnnouncement = async (req, res) => {
  try {
    const { title, body, pinned } = req.body;
    if (!String(title || '').trim()) return fail(res, 'Please give the announcement a title.');
    if (!String(body || '').trim()) return fail(res, 'Please write the announcement.');
    const announcement = await AnnouncementModel.create({
      title: String(title).trim(),
      body: String(body).trim(),
      pinned: Boolean(pinned),
      createdBy: String(req.user._id),
      createdByName: `${req.user.firstName} ${req.user.lastName}`.trim()
    });
    UserModel.find({ deleted: false, active: true, _id: { $ne: req.user._id } })
      .distinct('_id')
      .then((ids) => notifyUsers(ids, { type: 'announcement', title: announcement.title, body: announcement.body.slice(0, 120), link: '/hr/announcements' }))
      .catch(() => {});
    res.json({ success: true, message: 'Announcement posted.', data: announcement });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to post the announcement'));
  }
};

export const updateAnnouncement = async (req, res) => {
  try {
    const { title, body, pinned } = req.body;
    const update = {};
    if (title !== undefined) update.title = String(title).trim();
    if (body !== undefined) update.body = String(body).trim();
    if (pinned !== undefined) update.pinned = Boolean(pinned);

    const announcement = await AnnouncementModel.findByIdAndUpdate(req.params.id, update, { new: true, runValidators: true });
    if (!announcement) return fail(res, 'Announcement not found.');
    res.json({ success: true, message: 'Announcement updated.', data: announcement });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to update the announcement'));
  }
};

export const deleteAnnouncement = async (req, res) => {
  try {
    const announcement = await AnnouncementModel.findByIdAndDelete(req.params.id);
    if (!announcement) return fail(res, 'Announcement not found.');
    res.json({ success: true, message: 'Announcement removed.' });
  } catch (error) {
    fail(res, friendlyMessage(error, 'Failed to remove the announcement'));
  }
};

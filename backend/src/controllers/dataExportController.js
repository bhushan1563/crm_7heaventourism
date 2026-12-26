import mongoose from 'mongoose';
import UserModel from '../models/User.js';
import { exportAllCollections } from '../utils/dataExport.js';
import { isAdminRole } from '../utils/security.js';
import { notifyUsers } from '../utils/notify.js';
import { friendlyMessage } from '../utils/errors.js';

const fullName = (user) => `${user.firstName || ''} ${user.lastName || ''}`.trim() || user.email;

/**
 * GET /api/data-export - every table of the app in one response, for an Admin to save as Excel / CSV.
 * Only an Admin may ask (a role check here, on top of the HR-settings right on the route, so granting someone the settings
 * screen never hands them every customer's details). Every download is announced to the other Admins.
 */
export const downloadAllData = async (req, res) => {
  if (!isAdminRole(req.user.role)) {
    return res.status(403).json({ success: false, message: 'Only an Admin can download all of the app\'s data.' });
  }
  try {
    const data = await exportAllCollections(mongoose.connection.db);
    const totalRows = data.collections.reduce((n, c) => n + c.rows.length, 0);
    console.log(`[data-export] ${req.user.email} downloaded ${data.collections.length} tables, ${totalRows} rows`);

    // Tell the other Admins; failing to tell them never blocks the download.
    UserModel.find({ active: true, deleted: { $ne: true }, role: { $in: ['Admin', 'SuperAdmin'] }, _id: { $ne: req.user._id } }).select('_id').lean()
      .then((admins) => notifyUsers(admins.map((a) => a._id), {
        type: 'data_exported',
        title: 'All app data was downloaded',
        body: `${fullName(req.user)} downloaded a copy of all the app's data (${data.collections.length} tables).`,
        link: '/hr/settings',
        meta: { senderName: fullName(req.user) }
      }))
      .catch(() => {});

    res.set('Cache-Control', 'no-store');
    res.json({ success: true, generatedAt: new Date().toISOString(), generatedBy: fullName(req.user), collections: data.collections });
  } catch (error) {
    console.error('[data-export] failed:', error.message);
    res.status(500).json({ success: false, message: friendlyMessage(error, 'Could not prepare the data download. Please try again.') });
  }
};

import mongoose from 'mongoose';

// A company-wide notice: written by an Admin, read by everyone. Same shape as the existing standard-notes lists -
// plain text with no per-recipient state (no "read by" tracking in Phase 2).
const announcementSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    body: { type: String, required: true, trim: true },
    pinned: { type: Boolean, default: false },
    createdBy: { type: String, required: true },
    createdByName: { type: String, default: '' }
  },
  { timestamps: true }
);

announcementSchema.index({ pinned: -1, createdAt: -1 });

export const AnnouncementModel = mongoose.model('Announcement', announcementSchema);
export default AnnouncementModel;

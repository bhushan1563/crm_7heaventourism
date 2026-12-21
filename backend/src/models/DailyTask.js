import mongoose from 'mongoose';

// A task an Admin (or a department manager) assigns to one person, with a due date and a status they update
// themselves - the HR equivalent of a simple to-do list, not a project-management tool.
const dailyTaskSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    description: { type: String, default: '', trim: true },
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    assignedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    assignedByName: { type: String, default: '' },
    dueDate: { type: String, default: '' }, // "YYYY-MM-DD", IST - optional
    priority: { type: String, enum: ['low', 'medium', 'high'], default: 'medium' },
    status: { type: String, enum: ['pending', 'in_progress', 'done', 'cancelled'], default: 'pending' },
    completedAt: { type: Date, default: null },
    // Every status change and comment, oldest first: who, when, from -> to, and what they wrote (a comment can also be
    // added without changing the status).
    history: [{
      _id: false,
      at: { type: Date, default: Date.now },
      by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      byName: { type: String, default: '' },
      fromStatus: { type: String, default: '' },
      toStatus: { type: String, default: '' },
      comment: { type: String, default: '' }
    }]
  },
  { timestamps: true }
);

dailyTaskSchema.index({ assignedTo: 1, status: 1 });

export const DailyTaskModel = mongoose.model('DailyTask', dailyTaskSchema);
export default DailyTaskModel;

import React, { useState } from 'react';
import { MessageSquare } from 'lucide-react';
import './hrShell.css';

const LABEL = { pending: 'Pending', in_progress: 'In progress', done: 'Done', cancelled: 'Cancelled' };
const when = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : d.toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }); };

/** A task's history: every status change and comment, newest last - who, when, and what they wrote. */
export const TaskHistory = ({ history = [] }) => {
  if (!history.length) return null;
  return (
    <ul className="hr-task-history" aria-label="Task history">
      {history.map((h, i) => (
        <li key={`${h.at}-${i}`}>
          <span className="hr-task-history-meta">
            <strong>{h.byName || 'Someone'}</strong> · {when(h.at)}
            {h.fromStatus !== h.toStatus && <span className="hr-task-history-change"> · {LABEL[h.fromStatus] || h.fromStatus} → {LABEL[h.toStatus] || h.toStatus}</span>}
          </span>
          {h.comment && <span className="hr-task-history-comment">{h.comment}</span>}
        </li>
      ))}
    </ul>
  );
};

/** The little form that opens when the status is changed (or "Add comment" is pressed): an optional comment, then Save. */
export const TaskUpdatePanel = ({ task, status, saving, onSave, onCancel }) => {
  const [comment, setComment] = useState('');
  const changing = status !== task.status;
  return (
    <div className="hr-task-update" role="group" aria-label={`Update ${task.title}`}>
      <p className="hr-task-update-title">
        {changing ? <>Change <strong>{task.title}</strong> to <strong>{LABEL[status]}</strong></> : <>Add a comment on <strong>{task.title}</strong></>}
      </p>
      <label className="form-label" htmlFor={`task-comment-${task._id}`}>Comment {changing ? '(optional)' : ''}</label>
      <textarea
        id={`task-comment-${task._id}`}
        className="form-textarea"
        rows={3}
        maxLength={500}
        placeholder={changing ? 'Anything to add? For example what is left, or why it changed.' : 'Write your comment…'}
        value={comment}
        onChange={(e) => setComment(e.target.value)}
        autoFocus
      />
      <div className="hr-task-update-actions">
        <span className="hr-queue-meta">{comment.length}/500</span>
        <button type="button" className="btn btn-outline btn-sm" onClick={onCancel} disabled={saving}>Cancel</button>
        <button type="button" className="btn btn-primary btn-sm" disabled={saving || (!changing && !comment.trim())} onClick={() => onSave(comment)}>
          {saving ? 'Saving…' : changing ? 'Save status' : 'Add comment'}
        </button>
      </div>
    </div>
  );
};

/** "Comments (n)" toggle shown under a task's title. */
export const CommentsToggle = ({ count, open, onToggle }) => (
  <button type="button" className="hr-task-comments-btn" onClick={onToggle} aria-expanded={open}>
    <MessageSquare size={12} /> {count ? `Comments (${count})` : 'No comments yet'}
  </button>
);

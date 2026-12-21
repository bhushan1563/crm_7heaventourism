// The same status colors every attendance/leave badge in the app already uses (see hrCalendar.css's .hr-cal-tag) -
// charts reuse them too, so a color always means the same thing everywhere, not a palette invented just for charts.
export const STATUS_COLOR = {
  present: 'var(--chip-green-fg)',
  half_day: 'var(--chip-amber-fg)',
  absent: 'var(--chip-red-fg)',
  on_leave: 'var(--chip-blue-fg)',
  weekly_off: 'var(--chip-purple-fg)',
  holiday: 'var(--chip-purple-fg)',
  pending: 'var(--chip-amber-fg)',
  approved: 'var(--chip-green-fg)',
  rejected: 'var(--chip-red-fg)',
  verified: 'var(--chip-green-fg)',
  pending_verification: 'var(--chip-amber-fg)',
  not_started: 'var(--text-secondary)',
  in_progress: 'var(--chip-blue-fg)',
  done: 'var(--chip-green-fg)',
  cancelled: 'var(--text-secondary)',
  casual: 'var(--chip-blue-fg)',
  sick: 'var(--chip-red-fg)',
  unpaid: 'var(--chip-amber-fg)',
  other: 'var(--chip-purple-fg)',
  earned: 'var(--chip-green-fg)'
};

// The matching pill background for each status - same color family as STATUS_COLOR's foreground, paired the same
// way the onboarding status chips already do it (hr-status-chip.is-verified etc. in hrShell.css).
export const STATUS_CHIP_BG = {
  present: 'var(--chip-green-bg)',
  half_day: 'var(--chip-amber-bg)',
  absent: 'var(--chip-red-bg)',
  on_leave: 'var(--chip-blue-bg)',
  weekly_off: 'var(--chip-purple-bg)',
  holiday: 'var(--chip-purple-bg)',
  pending: 'var(--chip-amber-bg)',
  approved: 'var(--chip-green-bg)',
  rejected: 'var(--chip-red-bg)',
  verified: 'var(--chip-green-bg)',
  pending_verification: 'var(--chip-amber-bg)',
  not_started: 'var(--surface-3)'
};

export const STATUS_LABEL = {
  present: 'Present',
  half_day: 'Half day',
  absent: 'Absent',
  on_leave: 'On leave',
  weekly_off: 'Weekly off',
  holiday: 'Holiday',
  pending: 'Pending',
  approved: 'Approved',
  rejected: 'Rejected',
  verified: 'Verified',
  pending_verification: 'Pending verification',
  not_started: 'Not started',
  in_progress: 'In progress',
  done: 'Done',
  cancelled: 'Cancelled',
  casual: 'Casual',
  sick: 'Sick',
  unpaid: 'Unpaid',
  other: 'Other',
  earned: 'Earned'
};

export default STATUS_COLOR;

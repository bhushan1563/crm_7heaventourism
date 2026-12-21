/** "2 min ago" / "3h ago" / "5d ago" - the same relative format the notification bell uses, shared so the HR
 * dashboard's activity feed reads the same way. */
export const timeAgo = (iso) => {
  const diffMs = Date.now() - new Date(iso).getTime();
  const minutes = Math.round(diffMs / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
};

export default timeAgo;

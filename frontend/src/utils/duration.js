/** "35 min", "1h 25m", "2h" - a length of time given in minutes, for lateness and the like. */
export const formatMinutes = (minutes) => {
  const total = Math.round(Number(minutes) || 0);
  if (total <= 0) return '0 min';
  if (total < 60) return `${total} min`;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
};

/** "2.5" hours -> "2h 30m" */
export const formatHours = (hours) => formatMinutes(Math.round((Number(hours) || 0) * 60));

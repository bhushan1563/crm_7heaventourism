// Shared by the dashboard's and Reports' KPI tiles so "attendance rate" means the same thing in both places: the
// share of a day's *working* records (present/half-day/absent/on-leave) that were present, excluding weekly offs
// since those aren't working days to begin with. `day` is one entry of hrReportsController's dailyTrend.
export const attendanceRateOf = (day) => {
  if (!day) return 0;
  const total = (day.present || 0) + (day.half_day || 0) + (day.absent || 0) + (day.on_leave || 0);
  return total ? Math.round(((day.present || 0) + (day.half_day || 0)) / total * 100) : 0;
};

export const onLeaveRateOf = (day) => {
  if (!day) return 0;
  const total = (day.present || 0) + (day.half_day || 0) + (day.absent || 0) + (day.on_leave || 0);
  return total ? Math.round((day.on_leave || 0) / total * 100) : 0;
};

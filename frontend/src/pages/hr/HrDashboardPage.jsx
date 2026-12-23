import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Users,
  CheckCircle2,
  CalendarClock,
  ListChecks,
  MessageSquare,
  ClipboardCheck,
  Banknote,
  Megaphone,
  CalendarCheck,
  UserCheck,
  ArrowRight,
  Settings,
  AlertCircle,
  RefreshCw
} from 'lucide-react';
import hrService from '../../services/hrService';
import { getErrorMessage } from '../../services/api';
import { todayIso, addDays } from '../../utils/calendarGrid';
import { formatLongDate } from '../../utils/dateHelper';
import { timeAgo } from '../../utils/timeAgo';
import { attendanceRateOf } from '../../utils/attendanceRate';
import PageLoader from '../../components/PageLoader';
import Avatar from '../../components/hr/Avatar';
import MarkAttendance from '../../components/hr/MarkAttendance';
import StatusDonut from '../../components/hr/charts/StatusDonut';
import KpiTile from '../../components/hr/charts/KpiTile';
import '../itineraries.css';
import '../../components/hr/hrShell.css';
import '../../components/hr/hrCalendar.css';

const formatTime = (iso) => (iso ? new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }).format(new Date(iso)) : '—');
const STATUS_LABEL = { present: 'Present', half_day: 'Half day', absent: 'Absent', on_leave: 'On leave', weekly_off: 'Weekly off', holiday: 'Holiday' };
const STATUS_TAG_CLASS = { present: 'present', half_day: 'half_day', absent: 'absent', on_leave: 'on_leave', weekly_off: 'weekly_off', holiday: 'holiday' };

/** Birthdays and work anniversaries landing within the next `days`, nearest first - only for employees who have
 * that date on file (collected, optionally, at onboarding). Year-end wraps correctly (e.g. Dec 28 -> Jan 3). */
const celebrationsWithin = (employees, days) => {
  const today = new Date();
  const todayMidnight = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const nextOccurrence = (month, day) => {
    let next = new Date(todayMidnight.getFullYear(), month, day);
    if (next < todayMidnight) next = new Date(todayMidnight.getFullYear() + 1, month, day);
    return next;
  };
  const out = [];
  for (const e of employees) {
    const dob = e.hrProfile?.dateOfBirth ? new Date(e.hrProfile.dateOfBirth) : null;
    const doj = e.hrProfile?.dateOfJoining ? new Date(e.hrProfile.dateOfJoining) : null;
    if (dob) {
      const next = nextOccurrence(dob.getMonth(), dob.getDate());
      const inDays = Math.round((next - todayMidnight) / 86400000);
      if (inDays <= days) out.push({ key: `b-${e._id}`, employee: e, date: next, inDays, emoji: '🎂', label: 'Birthday' });
    }
    if (doj) {
      const next = nextOccurrence(doj.getMonth(), doj.getDate());
      const inDays = Math.round((next - todayMidnight) / 86400000);
      if (inDays <= days) {
        const years = next.getFullYear() - doj.getFullYear();
        out.push({ key: `w-${e._id}`, employee: e, date: next, inDays, emoji: '🎉', label: years > 0 ? `${years} year work anniversary` : 'Work anniversary' });
      }
    }
  }
  return out.sort((a, b) => a.inDays - b.inDays);
};

/** Admin / manager landing page: a team-wide overview, styled after the reference Keka-style dashboard - stat
 * tiles, a live attendance donut + check-in list, recent activity, and quick links into the rest of HR Management. */
const AdminDashboard = ({ me }) => {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [employees, setEmployees] = useState([]);
  const [todayRecords, setTodayRecords] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [threads, setThreads] = useState([]);
  const [leaveQueue, setLeaveQueue] = useState([]);
  const [pendingOnboarding, setPendingOnboarding] = useState([]);
  const [announcements, setAnnouncements] = useState([]);
  const [trend, setTrend] = useState([]);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const today = todayIso();
      const [emp, report, taskList, threadList, leaves, onboarding, notices, teamReport] = await Promise.all([
        hrService.listEmployees(),
        hrService.getAttendanceReport({ from: today, to: today }),
        hrService.listAllTasks(),
        hrService.listThreads(),
        hrService.getLeaveForApproval(),
        hrService.listPendingOnboarding(),
        hrService.listAnnouncements(),
        hrService.getTeamHrReport({ from: addDays(today, -6), to: today })
      ]);
      setEmployees(emp.success ? emp.data : []);
      setTodayRecords(report.success ? report.data : []);
      setTasks(taskList.success ? taskList.data : []);
      setThreads(threadList.success ? threadList.data : []);
      setLeaveQueue(leaves.success ? leaves.data : []);
      setPendingOnboarding(onboarding.success ? onboarding.data : []);
      setAnnouncements(notices.success ? notices.data : []);
      setTrend(teamReport?.success ? teamReport.data.dailyTrend || [] : []);
    } catch (err) {
      setLoadError(getErrorMessage(err, 'The dashboard could not be loaded.'));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  if (loading) return <PageLoader label="Loading your HR dashboard…" />;
  if (loadError) {
    return (
      <div className="hr-soon" role="alert">
        <AlertCircle size={32} aria-hidden="true" />
        <h3>Could not load the HR dashboard</h3>
        <p>{loadError}</p>
        <button type="button" className="btn btn-outline" onClick={load}><RefreshCw size={14} /> Try again</button>
      </div>
    );
  }

  // Admins are never required to punch in (see the HR plan) - their accounts never get an attendance status, so
  // they are left out of the check-in list and the present/absent/on-leave counts entirely, not shown as "Absent".
  // `employees` itself already only ever holds verified, non-admin accounts (see listEmployees on the server) -
  // someone who hasn't submitted onboarding, or is still awaiting Admin's review, never reaches this directory at
  // all; they live only in the Onboarding review queue (pendingOnboarding) until Admin verifies them.
  const trackedEmployees = employees.filter((e) => e.role !== 'Admin' && e.role !== 'SuperAdmin');
  const trackedIds = new Set(trackedEmployees.map((e) => String(e._id)));
  const trackedRecords = todayRecords.filter((r) => trackedIds.has(String(r.user?._id || r.user)));
  const byUser = Object.fromEntries(trackedRecords.map((r) => [String(r.user?._id || r.user), r]));
  const presentToday = trackedRecords.filter((r) => r.status === 'present' || r.status === 'half_day').length;
  const onLeaveToday = trackedRecords.filter((r) => r.status === 'on_leave').length;
  const pendingTasks = tasks.filter((t) => t.status === 'pending' || t.status === 'in_progress').length;
  const newMessages = threads.reduce((sum, t) => sum + (t.unreadCount || 0), 0);
  const presentPct = trackedEmployees.length ? Math.round((presentToday / trackedEmployees.length) * 100) : 0;
  const attendanceCounts = trackedEmployees.reduce((acc, e) => {
    const status = byUser[String(e._id)]?.status || 'absent';
    acc[status] = (acc[status] || 0) + 1;
    return acc;
  }, {});
  const checkedInRecords = trackedRecords.filter((r) => r.checkIn?.time);
  const lateToday = checkedInRecords.filter((r) => r.isLate).length;
  const avgCheckInTime = checkedInRecords.length
    ? formatTime(new Date(checkedInRecords.reduce((sum, r) => sum + new Date(r.checkIn.time).getTime(), 0) / checkedInRecords.length))
    : '—';

  // Attendance-rate sparkline: a fixed 7-day window, filled in from the dailyTrend series (a day with no
  // attendance docs yet reads as 0 rather than being skipped, so the sparkline always has 7 points). Today's own
  // point is overwritten with presentPct - the same number already shown above - so the big number and the
  // sparkline's last dot never disagree.
  const today = todayIso();
  const trendByDate = Object.fromEntries(trend.map((d) => [d.date, d]));
  const rateSeries = Array.from({ length: 7 }, (_, i) => attendanceRateOf(trendByDate[addDays(today, i - 6)]));
  if (trackedEmployees.length > 0) rateSeries[6] = presentPct;
  const rateDelta = rateSeries[6] - rateSeries[5];

  // New hires per month, from the join date collected at onboarding - six fixed calendar-month buckets.
  const monthKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  const now = new Date();
  const months = Array.from({ length: 6 }, (_, i) => monthKey(new Date(now.getFullYear(), now.getMonth() - 5 + i, 1)));
  const hireCounts = Object.fromEntries(months.map((m) => [m, 0]));
  for (const e of trackedEmployees) {
    if (!e.hrProfile?.dateOfJoining) continue;
    const key = monthKey(new Date(e.hrProfile.dateOfJoining));
    if (key in hireCounts) hireCounts[key] += 1;
  }
  const hireSeries = months.map((m) => hireCounts[m]);
  const newHiresThisMonth = hireSeries[5];
  const hiresDelta = newHiresThisMonth - hireSeries[4];

  // trackedEmployees is already all-verified (see above), so "completion" here means verified vs. everyone
  // currently known to HR at all - verified employees plus submissions still waiting on Admin's review.
  const verifiedCount = trackedEmployees.length;
  const totalOnboardingKnown = verifiedCount + pendingOnboarding.length;
  const completionPct = totalOnboardingKnown ? Math.round((verifiedCount / totalOnboardingKnown) * 100) : 0;

  const stats = [
    { label: 'Total Employees', value: employees.length, icon: Users, sub: `${employees.length} active`, tone: 'blue' },
    { label: 'Present Today', value: presentToday, icon: CheckCircle2, sub: `${presentPct}% of team`, tone: 'green' },
    { label: 'On Leave', value: onLeaveToday, icon: CalendarClock, sub: 'Today', tone: 'orange' },
    { label: 'Pending Tasks', value: pendingTasks, icon: ListChecks, sub: 'Requires attention', tone: 'purple' },
    { label: 'New Messages', value: newMessages, icon: MessageSquare, sub: 'Unread', tone: 'blue' },
    { label: 'Pending Onboarding', value: pendingOnboarding.length, icon: UserCheck, sub: pendingOnboarding.length ? 'Awaiting verification' : 'All verified', tone: 'pink', to: '/hr/onboarding' }
  ];

  const recent = [
    ...trackedRecords.filter((r) => r.checkIn?.time).map((r) => ({ key: `a-${r._id}`, at: r.checkIn.time, text: `${r.user?.firstName} ${r.user?.lastName} checked in`, icon: CheckCircle2, tone: 'green' })),
    ...leaveQueue.map((l) => ({ key: `l-${l._id}`, at: l.appliedAt, text: `Leave request from ${l.user?.firstName} ${l.user?.lastName}`, icon: CalendarClock, tone: 'orange' })),
    ...threads.filter((t) => t.lastMessageAt).map((t) => ({ key: `t-${t._id}`, at: t.lastMessageAt, text: `New message in ${t.type === 'group' ? (t.name || 'a group chat') : 'a conversation'}`, icon: MessageSquare, tone: 'blue' })),
    ...tasks.filter((t) => t.createdAt).map((t) => ({ key: `k-${t._id}`, at: t.createdAt, text: `New task assigned: ${t.title}`, icon: ListChecks, tone: 'purple' }))
  ].sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, 6);

  const upcomingLeave = [...leaveQueue].sort((a, b) => a.fromDate.localeCompare(b.fromDate)).slice(0, 3);
  const latestAnnouncements = [...announcements].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)).slice(0, 3);
  const upcomingCelebrations = celebrationsWithin(trackedEmployees, 14).slice(0, 4);

  const quickAccess = [
    { to: '/hr/attendance', label: 'Attendance', icon: CalendarCheck, tone: 'blue' },
    { to: '/hr/leave', label: 'Leave', icon: CalendarClock, tone: 'green' },
    { to: '/hr/tasks', label: 'My Tasks', icon: ClipboardCheck, tone: 'purple' },
    { to: '/hr/payroll', label: 'Payslips', icon: Banknote, tone: 'orange' },
    { to: '/hr/chat', label: 'Team Chat', icon: MessageSquare, tone: 'blue' },
    { to: '/hr/announcements', label: 'Announcements', icon: Megaphone, tone: 'pink' },
    { to: '/hr/onboarding', label: `Onboarding${pendingOnboarding.length ? ` (${pendingOnboarding.length})` : ''}`, icon: UserCheck, tone: 'green' },
    { to: '/hr/settings', label: 'Settings', icon: Settings, tone: 'blue' }
  ];

  return (
    <div className="hr-page">
      <div className="page-header">
        <div className="page-header-text">
          <h2 className="page-title">Good day, {me?.firstName}</h2>
          <p className="page-subtitle">Your team's live attendance, tasks and activity at a glance · {formatLongDate(todayIso())}</p>
        </div>
      </div>

      {pendingOnboarding.length > 0 && (
        <Link to="/hr/onboarding" className="hr-status-card" style={{ textDecoration: 'none' }}>
          <span className="hr-status-chip is-pending"><UserCheck size={14} /> Onboarding</span>
          <h3>{pendingOnboarding.length} submission{pendingOnboarding.length === 1 ? '' : 's'} waiting for verification</h3>
          <p>Review Aadhar, PAN and education documents for new employees.</p>
        </Link>
      )}

      {trackedEmployees.length > 0 && (
        <div className="hr-kpi-row">
          <KpiTile
            label="Attendance rate"
            value={`${rateSeries[6]}%`}
            delta={rateDelta}
            deltaGoodDirection="up"
            sparkValues={rateSeries}
            color="var(--chip-green-fg)"
          />
          <KpiTile
            label="New hires this month"
            value={newHiresThisMonth}
            delta={hiresDelta}
            deltaSuffix=""
            deltaGoodDirection="up"
            sparkValues={hireSeries}
          />
          <KpiTile
            label="Onboarding completion"
            value={`${completionPct}%`}
            sub={`${verifiedCount} of ${totalOnboardingKnown} verified`}
            color="var(--chip-purple-fg)"
          />
        </div>
      )}

      <div className="hr-stat-grid">
        {stats.map((s) => {
          const body = (
            <>
              <div className="hr-stat-card-head">
                <span className="hr-stat-label">{s.label}</span>
                <span className={`hr-stat-icon tone-${s.tone}`}><s.icon size={16} /></span>
              </div>
              <div className="hr-stat-value">{s.value}</div>
              <div className="hr-stat-sub">{s.sub}</div>
            </>
          );
          return s.to
            ? <Link to={s.to} className="hr-stat-card" key={s.label} style={{ textDecoration: 'none' }}>{body}</Link>
            : <div className="hr-stat-card" key={s.label}>{body}</div>;
        })}
      </div>

      <div className="hr-dash-grid">
        <section className="glass-panel edit-section hr-attendance-overview">
          <h3>Attendance overview</h3>
          <div className="hr-donut-row">
            {trackedEmployees.length > 0 && <StatusDonut counts={attendanceCounts} title="Today's attendance breakdown" />}
            <div className="hr-checkin-list">
              {trackedEmployees.length === 0 ? (
                <div className="hr-panel-empty"><p className="hr-soon-tag">No employees yet</p></div>
              ) : (
                trackedEmployees.map((e) => {
                  const r = byUser[String(e._id)];
                  const status = r?.status || 'absent';
                  return (
                    <div className="hr-checkin-row" key={e._id}>
                      <Avatar firstName={e.firstName} lastName={e.lastName} avatar={e.avatar} size={28} />
                      <span className="hr-checkin-name">{e.firstName} {e.lastName}</span>
                      <span className="hr-checkin-time">{r?.checkIn?.time ? formatTime(r.checkIn.time) : '—'}</span>
                      <span className={`hr-cal-tag ${STATUS_TAG_CLASS[status]}`}>{STATUS_LABEL[status]}</span>
                    </div>
                  );
                })
              )}
            </div>
          </div>
          {trackedEmployees.length > 0 && (
            <div className="hr-mini-stat-row">
              <div className="hr-mini-stat">
                <span className="hr-mini-stat-value">{avgCheckInTime}</span>
                <span className="hr-mini-stat-label">Avg check-in time</span>
              </div>
              <div className="hr-mini-stat">
                <span className="hr-mini-stat-value">{lateToday}</span>
                <span className="hr-mini-stat-label">Late arrival{lateToday === 1 ? '' : 's'} today</span>
              </div>
              <div className="hr-mini-stat">
                <span className="hr-mini-stat-value">{checkedInRecords.length}/{trackedEmployees.length}</span>
                <span className="hr-mini-stat-label">Checked in so far</span>
              </div>
            </div>
          )}
        </section>

        <section className="glass-panel edit-section">
          <div className="hr-panel-head">
            <h3>Recent activity</h3>
          </div>
          {recent.length === 0 ? (
            <div className="hr-panel-empty"><p className="hr-soon-tag">Nothing yet</p></div>
          ) : (
            <div className="hr-activity-list">
              {recent.map((r) => (
                <div className="hr-activity-row" key={r.key}>
                  <span className={`hr-activity-icon tone-${r.tone}`}><r.icon size={15} /></span>
                  <span className="hr-activity-main">
                    <span className="hr-activity-text">{r.text}</span>
                    <span className="hr-activity-time">{timeAgo(r.at)}</span>
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <div className="hr-dash-grid">
        <section className="glass-panel edit-section">
          <h3>Quick access</h3>
          <div className="hr-quick-grid">
            {quickAccess.map((q) => (
              <Link to={q.to} className="hr-quick-tile" key={q.to}>
                <span className={`hr-quick-icon tone-${q.tone}`}><q.icon size={18} /></span>
                <span>{q.label}</span>
              </Link>
            ))}
          </div>
        </section>

        <section className="glass-panel edit-section">
          <div className="hr-panel-head">
            <h3>Upcoming</h3>
            <Link to="/hr/leave" className="hr-panel-link">View leave <ArrowRight size={12} /></Link>
          </div>
          {upcomingLeave.length === 0 && latestAnnouncements.length === 0 && upcomingCelebrations.length === 0 ? (
            <div className="hr-panel-empty"><p className="hr-soon-tag">Nothing upcoming</p></div>
          ) : (
            <div className="hr-activity-list">
              {upcomingCelebrations.map((c) => (
                <div className="hr-activity-row" key={c.key}>
                  <span className="hr-activity-icon tone-pink" aria-hidden="true" style={{ fontSize: 15 }}>{c.emoji}</span>
                  <span className="hr-activity-main">
                    <span className="hr-activity-text">{c.employee.firstName} {c.employee.lastName} · {c.label}</span>
                    <span className="hr-activity-time">{c.inDays === 0 ? 'Today' : c.inDays === 1 ? 'Tomorrow' : formatLongDate(c.date.toISOString().slice(0, 10))}</span>
                  </span>
                </div>
              ))}
              {upcomingLeave.map((l) => (
                <div className="hr-activity-row" key={`l-${l._id}`}>
                  <span className="hr-upcoming-dot" aria-hidden="true" />
                  <span className="hr-activity-main">
                    <span className="hr-activity-text">{l.user?.firstName} {l.user?.lastName} · {l.type} leave</span>
                    <span className="hr-activity-time">{formatLongDate(l.fromDate)}{l.fromDate !== l.toDate ? ` – ${formatLongDate(l.toDate)}` : ''}</span>
                  </span>
                </div>
              ))}
              {latestAnnouncements.map((a) => (
                <div className="hr-activity-row" key={`an-${a._id}`}>
                  <span className="hr-activity-icon tone-pink"><Megaphone size={15} /></span>
                  <span className="hr-activity-main">
                    <span className="hr-activity-text">{a.title}</span>
                    <span className="hr-activity-time">{timeAgo(a.createdAt)}</span>
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};

/** The HR Management landing page for a verified employee: this month at a glance, quick links, and recent activity. */
const EmployeeDashboard = ({ me }) => {
  const [attendance, setAttendance] = useState([]);
  const [leaves, setLeaves] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const [a, l] = await Promise.all([hrService.getMyAttendance(), hrService.getMyLeave()]);
      setAttendance(a.success ? a.data : []);
      setLeaves(l.success ? l.data : []);
    } catch (err) {
      setLoadError(getErrorMessage(err, 'The dashboard could not be loaded.'));
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  if (loading) return <PageLoader label="Loading your HR dashboard…" />;
  if (loadError) {
    return (
      <div className="hr-soon" role="alert">
        <AlertCircle size={32} aria-hidden="true" />
        <h3>Could not load the HR dashboard</h3>
        <p>{loadError}</p>
        <button type="button" className="btn btn-outline" onClick={load}><RefreshCw size={14} /> Try again</button>
      </div>
    );
  }

  const present = attendance.filter((a) => a.status === 'present').length;
  const halfDays = attendance.filter((a) => a.status === 'half_day').length;
  const leavesTaken = leaves.filter((l) => l.status === 'approved' && l.fromDate.slice(0, 7) === todayIso().slice(0, 7)).length;
  const pendingLeaves = leaves.filter((l) => l.status === 'pending').length;

  const recent = [
    ...attendance.slice(-5).map((a) => ({ key: `a-${a._id}`, date: a.date, text: `Marked ${a.status.replace('_', ' ')}` })),
    ...leaves.slice(0, 5).map((l) => ({ key: `l-${l._id}`, date: l.fromDate, text: `Leave request ${l.status}` }))
  ].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6);

  return (
    <div className="hr-page">
      <div className="page-header">
        <div className="page-header-text">
          <h2 className="page-title">Welcome back</h2>
          <p className="page-subtitle">Employee ID <strong>{me?.employeeId}</strong> · {formatLongDate(todayIso())}</p>
        </div>
      </div>

      <div className="hr-onboard-docs">
        <div className="hr-status-card">
          <span className="hr-status-chip is-verified"><CheckCircle2 size={14} /> This month</span>
          <h3>{present} day{present === 1 ? '' : 's'} present</h3>
          <p>{halfDays} half day{halfDays === 1 ? '' : 's'} · {leavesTaken} day{leavesTaken === 1 ? '' : 's'} on approved leave</p>
        </div>
        <MarkAttendance compact />

        <div className="hr-status-card">
          <span className="hr-status-chip is-pending"><CalendarClock size={14} /> Leave</span>
          <h3>{pendingLeaves} pending request{pendingLeaves === 1 ? '' : 's'}</h3>
          <p> </p>
          <Link to="/hr/leave" className="btn btn-outline btn-sm">Request / view leave</Link>
        </div>
      </div>

      <section className="glass-panel edit-section">
        <h3>Recent activity</h3>
        {recent.length === 0 ? (
          <div className="hr-empty-center"><p className="hr-soon-tag">Nothing yet</p></div>
        ) : (
          <div className="hr-queue">
            {recent.map((r) => (
              <div className="hr-queue-row" key={r.key}>
                <div className="hr-queue-info">
                  <span className="hr-queue-meta"><CalendarCheck size={13} /> {formatLongDate(r.date)}</span>
                  <span className="hr-queue-name">{r.text}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};

export const HrDashboardPage = ({ me }) => (
  me?.role === 'Admin' || me?.role === 'SuperAdmin' ? <AdminDashboard me={me} /> : <EmployeeDashboard me={me} />
);

export default HrDashboardPage;

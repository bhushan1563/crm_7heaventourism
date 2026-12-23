import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, BarChart3, CalendarCheck, CalendarOff, Clock, ListChecks, RefreshCw, Timer, UserCheck, Wallet } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import hrService from '../../services/hrService';
import { getErrorMessage } from '../../services/api';
import { addMonths, todayIso } from '../../utils/calendarGrid';
import PageLoader from '../../components/PageLoader';
import StatusDonut from '../../components/hr/charts/StatusDonut';
import MagnitudeBarList from '../../components/hr/charts/MagnitudeBarList';
import AttendanceTrendChart from '../../components/hr/charts/AttendanceTrendChart';
import KpiTile from '../../components/hr/charts/KpiTile';
import ColumnChart from '../../components/hr/charts/ColumnChart';
import { formatHours, formatMinutes } from '../../utils/duration';
import Avatar from '../../components/hr/Avatar';
import { attendanceRateOf, onLeaveRateOf } from '../../utils/attendanceRate';
import ExportButton from '../../components/ExportButton';
import { STATUS_COLOR, STATUS_CHIP_BG, STATUS_LABEL } from '../../components/hr/charts/statusColors';

const ATTENDANCE_STATUSES = ['present', 'half_day', 'on_leave', 'weekly_off', 'absent'];
import '../itineraries.css';
import '../../components/hr/hrShell.css';

const countTiles = (counts) => Object.entries(counts || {}).map(([status, count]) => (
  <div
    className="hr-status-chip"
    key={status}
    style={{ background: STATUS_CHIP_BG[status] || 'var(--surface-3)', color: STATUS_COLOR[status] || 'var(--text-secondary)' }}
  >
    {STATUS_LABEL[status] || status.replace('_', ' ')}: {count}
  </div>
));

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const shortDate = (key) => { const [, m, d] = key.split('-').map(Number); return `${d} ${MONTHS[m - 1]}`; };
const rupees = (v) => (v >= 10000000 ? `₹${(v / 10000000).toFixed(1)}Cr` : v >= 100000 ? `₹${(v / 100000).toFixed(1)}L` : v >= 1000 ? `₹${Math.round(v / 1000)}k` : `₹${v}`);
const Legend = ({ items }) => (
  <div className="hr-legend-row">{items.map(([color, label]) => <span key={label}><i style={{ background: color }} />{label}</span>)}</div>
);
const Empty = ({ children }) => <div className="hr-empty-center"><p className="hr-soon-tag">{children}</p></div>;

const hasCounts = (counts) => counts && Object.values(counts).some((n) => n > 0);

const countBy = (rows, getKey) => {
  const tally = {};
  for (const row of rows) {
    const key = getKey(row) || 'Unassigned';
    tally[key] = (tally[key] || 0) + 1;
  }
  return Object.entries(tally).sort((a, b) => b[1] - a[1]).map(([label, value]) => ({ label, value }));
};

const MyReport = () => {
  const [from, setFrom] = useState(() => addMonths(todayIso(), -1));
  const [to, setTo] = useState(todayIso());
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const res = await hrService.getMyHrReport({ from, to });
      if (res.success) setReport(res.data);
      else setLoadError(res.message || 'Your report could not be loaded.');
    } catch (err) {
      setLoadError(getErrorMessage(err, 'Your report could not be loaded.'));
    } finally {
      setLoading(false);
    }
  }, [from, to]);
  useEffect(() => { load(); }, [load]);

  return (
    <section className="glass-panel edit-section">
      <div className="edit-section-head">
        <h3>My summary</h3>
        <div className="edit-section-tools">
          <input type="date" className="form-input" value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From date" />
          <input type="date" className="form-input" value={to} onChange={(e) => setTo(e.target.value)} aria-label="To date" />
          <button type="button" className="btn btn-outline btn-sm" onClick={load}><RefreshCw size={14} /> Load</button>
        </div>
      </div>
      {loading ? (
        <PageLoader label="Loading your summary…" />
      ) : loadError ? (
        <div className="hr-soon" role="alert"><AlertCircle size={28} /><p>{loadError}</p></div>
      ) : (
        <>
          {(() => {
            const pu = report?.punctuality;
            const days = report?.days || [];
            return (
              <>
                <div className="hr-kpi-row">
                  <KpiTile label="My attendance rate" value={`${attendanceRateOf(report?.attendance)}%`} icon={CalendarCheck} color="var(--chip-green-fg)" />
                  {pu && (
                    <>
                      <KpiTile label="On-time arrivals" value={pu.checkedIn ? `${pu.onTimeRate}%` : '—'} sub={pu.checkedIn ? `${pu.lateDays} late of ${pu.checkedIn} check-ins` : 'No check-ins yet'} icon={Clock} color="var(--chip-green-fg)" />
                      <KpiTile label="Time lost to lateness" value={formatMinutes(pu.totalLateMinutes)} sub={pu.lateDays ? `about ${formatMinutes(pu.avgLateMinutes)} each late day` : 'Never late - well done'} icon={Timer} color="var(--chip-red-fg)" />
                      <KpiTile label="Usual arrival" value={pu.avgArrival || '—'} sub={pu.avgHoursWorked ? `works about ${formatHours(pu.avgHoursWorked)} a day` : 'average check-in time'} icon={Clock} color="var(--chip-blue-fg)" />
                    </>
                  )}
                  <KpiTile label="My on-leave rate" value={`${onLeaveRateOf(report?.attendance)}%`} icon={CalendarOff} color="var(--chip-blue-fg)" />
                  <KpiTile
                    label="Latest payslip"
                    value={report?.latestPayslip ? `₹${Number(report.latestPayslip.netPayable || 0).toLocaleString('en-IN')}` : '—'}
                    sub={report?.latestPayslip ? `${report.latestPayslip.month}/${report.latestPayslip.year}` : 'None generated yet'}
                    icon={Wallet}
                    color="var(--chip-amber-fg)"
                  />
                </div>
                <div className="hr-report-chart-grid">
                  <div className="hr-report-chart-card">
                    <h4>Attendance breakdown</h4>
                    {hasCounts(report?.attendance) ? <StatusDonut counts={report.attendance} title="Attendance breakdown" /> : <Empty>No attendance recorded in this range.</Empty>}
                    <div className="hr-status-chip-row" style={{ marginTop: 10 }}>{countTiles(report?.attendance)}</div>
                  </div>
                  <div className="hr-report-chart-card">
                    <h4>Leave breakdown</h4>
                    {hasCounts(report?.leave) ? <StatusDonut counts={report.leave} title="Leave breakdown" /> : <Empty>No leave requests yet.</Empty>}
                    <div className="hr-status-chip-row" style={{ marginTop: 10 }}>{countTiles(report?.leave)}</div>
                  </div>
                  {pu && (
                    <>
                      <div className="hr-report-chart-card">
                        <h4>How late you arrived, day by day</h4>
                        {days.length ? (
                          <>
                            <ColumnChart ariaLabel="Minutes late each day" data={days.map((d) => ({ label: shortDate(d.date), title: `${shortDate(d.date)} - arrived ${d.arrival}`, value: d.lateByMinutes, color: 'var(--chip-red-fg)' }))} format={formatMinutes} />
                            <p className="hr-queue-meta">Days with no bar: you arrived on time.</p>
                          </>
                        ) : <Empty>No check-ins in this range.</Empty>}
                      </div>
                      <div className="hr-report-chart-card">
                        <h4>Hours worked, day by day</h4>
                        {days.some((d) => d.hours > 0) ? <ColumnChart ariaLabel="Hours worked each day" color="var(--chip-blue-fg)" data={days.map((d) => ({ label: shortDate(d.date), value: d.hours }))} format={formatHours} /> : <Empty>Hours appear once you check out.</Empty>}
                      </div>
                      <div className="hr-report-chart-card" style={{ gridColumn: '1 / -1' }}>
                        <h4>When you usually arrive</h4>
                        {pu.checkedIn ? <ColumnChart ariaLabel="Arrival times" data={report.arrivalBins} color="var(--chip-green-fg)" height={120} /> : <Empty>No check-ins in this range.</Empty>}
                      </div>
                    </>
                  )}
                </div>
              </>
            );
          })()}
        </>
      )}
    </section>
  );
};

const TeamReport = () => {
  const [department, setDepartment] = useState('');
  const [departments, setDepartments] = useState([]);
  const [rows, setRows] = useState([]);
  const [trend, setTrend] = useState([]);
  const [extra, setExtra] = useState({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const load = useCallback(async (dept) => {
    setLoading(true);
    setLoadError('');
    try {
      const [deptRes, res] = await Promise.all([
        departments.length ? Promise.resolve({ success: true, data: departments }) : hrService.listDepartments(),
        hrService.getTeamHrReport(dept ? { department: dept } : {})
      ]);
      if (deptRes.success) setDepartments(deptRes.data);
      if (res.success) { setRows(res.data.rows); setTrend(res.data.dailyTrend || []); setExtra(res.data); }
      else setLoadError(res.message || 'The team report could not be loaded.');
    } catch (err) {
      setLoadError(getErrorMessage(err, 'The team report could not be loaded.'));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { load(department); }, [department, load]);

  const exportData = useMemo(() => rows.map((row) => ({
    'Employee': row.user ? `${row.user.firstName} ${row.user.lastName}` : '',
    'Email': row.user?.email || '',
    'Department': row.user?.department?.name || '',
    'Role': row.user?.role || '',
    'Present': row.attendance?.present || 0,
    'Half day': row.attendance?.half_day || 0,
    'Absent': row.attendance?.absent || 0,
    'On leave': row.attendance?.on_leave || 0,
    'Weekly off': row.attendance?.weekly_off || 0,
    'Late days': row.late?.days || 0,
    'Total late time (min)': row.late?.minutes || 0,
    'Leave pending': row.leave?.pending || 0,
    'Leave approved': row.leave?.approved || 0,
    'Leave rejected': row.leave?.rejected || 0
  })), [rows]);

  return (
    <section className="glass-panel edit-section">
      <div className="edit-section-head">
        <h3>Team summary</h3>
        <div className="edit-section-tools">
          <select className="form-select" value={department} onChange={(e) => setDepartment(e.target.value)} aria-label="Filter by department">
            <option value="">All departments</option>
            {departments.map((d) => <option key={d._id} value={d._id}>{d.name}</option>)}
          </select>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => load(department)}><RefreshCw size={14} /> Load</button>
          {rows.length > 0 && (
            <ExportButton
              moduleName="hr_reports"
              data={exportData}
              excelFilename="7Heaven_Team_Report.xlsx"
              csvFilename="7Heaven_Team_Report.csv"
              pdfTitle="7Heaven Team Report"
            />
          )}
        </div>
      </div>
      {loading ? (
        <PageLoader label="Loading the team report…" />
      ) : loadError ? (
        <div className="hr-soon" role="alert"><AlertCircle size={28} /><p>{loadError}</p></div>
      ) : (
        <>
          {rows.length > 0 && (() => {
            const rateSeries = trend.map(attendanceRateOf);
            const leaveSeries = trend.map(onLeaveRateOf);
            const avgRate = rateSeries.length ? Math.round(rateSeries.reduce((a, b) => a + b, 0) / rateSeries.length) : 0;
            const avgLeave = leaveSeries.length ? Math.round(leaveSeries.reduce((a, b) => a + b, 0) / leaveSeries.length) : 0;
            const verifiedCount = rows.filter((r) => r.user?.hrStatus === 'verified').length;
            const completionPct = Math.round((verifiedCount / rows.length) * 100);
            const pu = extra.punctuality;
            const tasks = extra.taskStatus || {};
            const taskTotal = Object.values(tasks).reduce((a, b) => a + b, 0);
            return (
              <div className="hr-kpi-row">
                <KpiTile
                  label="Avg attendance rate"
                  value={`${avgRate}%`}
                  delta={rateSeries.length > 1 ? rateSeries[rateSeries.length - 1] - rateSeries[0] : undefined}
                  deltaGoodDirection="up"
                  sparkValues={rateSeries.length > 1 ? rateSeries : undefined}
                  icon={CalendarCheck}
                  color="var(--chip-green-fg)"
                />
                {pu && (
                  <>
                    <KpiTile label="On-time arrivals" value={pu.checkedIn ? `${pu.onTimeRate}%` : '—'} sub={`${pu.lateDays} late of ${pu.checkedIn} check-ins`} icon={Clock} color="var(--chip-green-fg)" />
                    <KpiTile label="Average lateness" value={pu.lateDays ? formatMinutes(pu.avgLateMinutes) : '—'} sub={`${formatMinutes(pu.totalLateMinutes)} lost in total`} icon={Timer} color="var(--chip-red-fg)" />
                    <KpiTile label="Usual arrival" value={pu.avgArrival || '—'} sub={pu.avgHoursWorked ? `team works ~${formatHours(pu.avgHoursWorked)} a day` : 'average check-in time'} icon={Clock} color="var(--chip-blue-fg)" />
                  </>
                )}
                <KpiTile
                  label="Avg on-leave rate"
                  value={`${avgLeave}%`}
                  delta={leaveSeries.length > 1 ? leaveSeries[leaveSeries.length - 1] - leaveSeries[0] : undefined}
                  sparkValues={leaveSeries.length > 1 ? leaveSeries : undefined}
                  icon={CalendarOff}
                  color="var(--chip-blue-fg)"
                />
                {taskTotal > 0 && <KpiTile label="Tasks done" value={`${Math.round(((tasks.done || 0) / taskTotal) * 100)}%`} sub={`${tasks.done || 0} of ${taskTotal} tasks`} icon={ListChecks} color="var(--chip-green-fg)" />}
                <KpiTile
                  label="Onboarding completion"
                  value={`${completionPct}%`}
                  sub={`${verifiedCount} of ${rows.length} verified`}
                  icon={UserCheck}
                  color="var(--chip-purple-fg)"
                />
              </div>
            );
          })()}
          {trend.length > 1 && (
            <>
              <h4 className="hr-report-section-title">Attendance &amp; punctuality</h4>
              <div className="hr-report-chart-card" style={{ marginBottom: 16 }}>
                <h4>Attendance trend across the selected range</h4>
                <AttendanceTrendChart rows={trend} statuses={ATTENDANCE_STATUSES} />
              </div>
            </>
          )}
          {extra.punctuality && (
            <div className="hr-report-chart-grid">
              <div className="hr-report-chart-card">
                <h4>Late arrivals each day</h4>
                {(extra.lateTrend || []).length ? (
                  <ColumnChart ariaLabel="Late arrivals each day" color="var(--chip-red-fg)" data={extra.lateTrend.map((d) => ({ label: shortDate(d.date), title: `${shortDate(d.date)} - ${d.late} of ${d.checkedIn} late`, value: d.late }))} />
                ) : <Empty>No check-ins in this range.</Empty>}
              </div>
              <div className="hr-report-chart-card">
                <h4>When the team arrives</h4>
                {extra.punctuality.checkedIn ? <ColumnChart ariaLabel="Arrival times" color="var(--chip-green-fg)" data={extra.arrivalBins} /> : <Empty>No check-ins in this range.</Empty>}
              </div>
              <div className="hr-report-chart-card" style={{ gridColumn: '1 / -1' }}>
                <h4>Most time lost to lateness</h4>
                {(extra.topLate || []).length ? <MagnitudeBarList rows={extra.topLate.map((p) => ({ label: p.name, value: p.minutes, display: `${formatMinutes(p.minutes)} · ${p.days} day${p.days === 1 ? '' : 's'}` }))} color="var(--chip-red-fg)" format={formatMinutes} /> : <Empty>Nobody was late in this range.</Empty>}
              </div>
            </div>
          )}
          {rows.length > 0 && (
            <>
              <h4 className="hr-report-section-title">Leave, payroll &amp; work</h4>
              <div className="hr-report-chart-grid">
                <div className="hr-report-chart-card">
                  <h4>Leave by type</h4>
                  {hasCounts(extra.leaveByType) ? <StatusDonut counts={extra.leaveByType} title="Leave by type" /> : <Empty>No leave in this range.</Empty>}
                </div>
                <div className="hr-report-chart-card">
                  <h4>Task progress</h4>
                  {hasCounts(extra.taskStatus) ? <StatusDonut counts={extra.taskStatus} title="Task progress" /> : <Empty>No tasks assigned yet.</Empty>}
                </div>
                <div className="hr-report-chart-card" style={{ gridColumn: '1 / -1' }}>
                  <h4>Salary paid, last 6 months</h4>
                  {(extra.payrollTrend || []).length ? (
                    <ColumnChart ariaLabel="Salary paid each month" color="var(--chip-amber-fg)" format={rupees} data={extra.payrollTrend.map((m) => ({ label: `${MONTHS[m.month - 1]} ${String(m.year).slice(2)}`, title: `${MONTHS[m.month - 1]} ${m.year} (${m.count} payslips)`, value: m.total }))} />
                  ) : <Empty>No payslips yet.</Empty>}
                </div>
              </div>
              <h4 className="hr-report-section-title">People</h4>
            </>
          )}
          {rows.length > 0 && (
            <div className="hr-report-chart-grid">
              <div className="hr-report-chart-card">
                <h4>Headcount by department</h4>
                <MagnitudeBarList rows={countBy(rows, (r) => r.user?.department?.name)} />
              </div>
              <div className="hr-report-chart-card">
                <h4>Headcount by role</h4>
                <MagnitudeBarList rows={countBy(rows, (r) => r.user?.role)} color="var(--chip-purple-fg)" />
              </div>
              <div className="hr-report-chart-card" style={{ gridColumn: '1 / -1' }}>
                <h4>Onboarding status across the team</h4>
                <StatusDonut counts={countBy(rows, (r) => r.user?.hrStatus).reduce((acc, { label, value }) => ({ ...acc, [label]: value }), {})} title="Onboarding status" />
              </div>
            </div>
          )}
          <div className="table-container">
          <table className="luxury-table hr-report-team-table">
            <thead><tr><th>Employee</th><th>Attendance</th><th>Lateness</th><th>Leave</th></tr></thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.user?._id}>
                  <td>
                    {row.user ? (
                      <span className="hr-report-emp-cell">
                        <Avatar firstName={row.user.firstName} lastName={row.user.lastName} avatar={row.user.avatar} size={28} />
                        {row.user.firstName} {row.user.lastName}
                      </span>
                    ) : '—'}
                  </td>
                  <td><div className="hr-status-chip-row">{countTiles(row.attendance)}</div></td>
                  <td>{row.late?.days ? <>{row.late.days} late day{row.late.days === 1 ? '' : 's'}<span className="hr-late-pill">{formatMinutes(row.late.minutes)} in all</span></> : <span className="hr-queue-meta">On time</span>}</td>
                  <td><div className="hr-status-chip-row">{countTiles(row.leave)}</div></td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </>
      )}
    </section>
  );
};

/** Everyone sees their own attendance/leave/payslip summary; admins additionally see every employee's summary at once. */
export const HrReportsPage = () => {
  const { user } = useAuth();
  const isAdmin = user?.role === 'Admin' || user?.role === 'SuperAdmin';

  return (
    <div className="hr-page">
      <div className="page-header">
        <div className="page-header-text">
          <h2 className="page-title"><BarChart3 size={18} /> Reports</h2>
          <p className="page-subtitle">{isAdmin ? 'Attendance and leave summaries across the team.' : 'Your attendance, leave and payroll summary.'}</p>
        </div>
      </div>
      <MyReport />
      {isAdmin && <TeamReport />}
    </div>
  );
};

export default HrReportsPage;

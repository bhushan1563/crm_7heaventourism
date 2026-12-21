import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, BarChart3, CalendarCheck, CalendarOff, RefreshCw, UserCheck, Wallet } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import hrService from '../../services/hrService';
import { getErrorMessage } from '../../services/api';
import { addMonths, todayIso } from '../../utils/calendarGrid';
import PageLoader from '../../components/PageLoader';
import StatusDonut from '../../components/hr/charts/StatusDonut';
import MagnitudeBarList from '../../components/hr/charts/MagnitudeBarList';
import AttendanceTrendChart from '../../components/hr/charts/AttendanceTrendChart';
import KpiTile from '../../components/hr/charts/KpiTile';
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
          <div className="hr-kpi-row">
            <KpiTile
              label="My attendance rate"
              value={`${attendanceRateOf(report?.attendance)}%`}
              icon={CalendarCheck}
              color="var(--chip-green-fg)"
            />
            <KpiTile
              label="My on-leave rate"
              value={`${onLeaveRateOf(report?.attendance)}%`}
              icon={CalendarOff}
              color="var(--chip-blue-fg)"
            />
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
              {hasCounts(report?.attendance) ? <StatusDonut counts={report.attendance} title="Attendance breakdown" /> : <p className="hr-soon-tag">No attendance recorded in this range.</p>}
              <div className="hr-status-chip-row" style={{ marginTop: 10 }}>{countTiles(report?.attendance)}</div>
            </div>
            <div className="hr-report-chart-card">
              <h4>Leave breakdown</h4>
              {hasCounts(report?.leave) ? <StatusDonut counts={report.leave} title="Leave breakdown" /> : <p className="hr-soon-tag">No leave requests yet.</p>}
              <div className="hr-status-chip-row" style={{ marginTop: 10 }}>{countTiles(report?.leave)}</div>
            </div>
          </div>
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
      if (res.success) { setRows(res.data.rows); setTrend(res.data.dailyTrend || []); }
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
                <KpiTile
                  label="Avg on-leave rate"
                  value={`${avgLeave}%`}
                  delta={leaveSeries.length > 1 ? leaveSeries[leaveSeries.length - 1] - leaveSeries[0] : undefined}
                  sparkValues={leaveSeries.length > 1 ? leaveSeries : undefined}
                  icon={CalendarOff}
                  color="var(--chip-blue-fg)"
                />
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
          {trend.length > 1 && (
            <div className="hr-report-chart-card" style={{ marginBottom: 16 }}>
              <h4>Attendance trend across the selected range</h4>
              <AttendanceTrendChart rows={trend} statuses={ATTENDANCE_STATUSES} />
            </div>
          )}
          <div className="table-container">
          <table className="luxury-table hr-report-team-table">
            <thead><tr><th>Employee</th><th>Attendance</th><th>Leave</th></tr></thead>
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

import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { dayNumber, monthGrid, monthName, todayIso, weekdayHeads } from '../../utils/calendarGrid';
import './hrCalendar.css';

/**
 * A plain month grid (reuses the travel calendar's date math) for Attendance/Leave's Keka-style calendar view.
 * `renderDay(iso)` returns whatever belongs in that cell; days outside the shown month are dimmed.
 */
export const HrMonthCalendar = ({ anchor, onPrev, onNext, renderDay }) => {
  const weeks = monthGrid(anchor);
  const today = todayIso();
  const month = anchor.slice(0, 7);

  return (
    <div className="hr-cal">
      <div className="hr-cal-toolbar">
        <button type="button" className="btn-icon" onClick={onPrev} aria-label="Previous month"><ChevronLeft size={16} /></button>
        <strong>{monthName(anchor)}</strong>
        <button type="button" className="btn-icon" onClick={onNext} aria-label="Next month"><ChevronRight size={16} /></button>
      </div>
      <div className="hr-cal-heads">
        {weekdayHeads().map((d) => <div key={d}>{d}</div>)}
      </div>
      {weeks.map((week) => (
        <div className="hr-cal-week" key={week[0]}>
          {week.map((iso) => (
            <div key={iso} className={`hr-cal-day${iso.slice(0, 7) !== month ? ' is-other' : ''}${iso === today ? ' is-today' : ''}`}>
              <span className="hr-cal-num">{dayNumber(iso)}</span>
              {renderDay(iso)}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
};

export default HrMonthCalendar;

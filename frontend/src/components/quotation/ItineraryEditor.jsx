import React, { useRef } from 'react';
import { ArrowDown, ArrowUp, BookOpen, Calendar, Plus, Sparkles, Trash2 } from 'lucide-react';
import LazyRichTextEditor from '../LazyRichTextEditor';
import PhotoGallery from '../PhotoGallery';
import FormattedLine from './FormattedLine';
import { moveItem } from '../../utils/itinerary';

/**
 * Shared Day-by-Day Itinerary editor used by both QuotationBuilderPage and ConfirmationEditorPage.
 */
export const ItineraryEditor = ({
  itinerary = [],
  endOfTourNote = '***End of the Tour***',
  quotationType = 'Package',
  onChangeItinerary,
  onChangeEndOfTourNote,
  onOpenLibrary,
  canReadLibrary = false,
  readOnly = false
}) => {
  const days = Array.isArray(itinerary) ? itinerary : [];

  const handleAddDay = () => {
    const nextDayNum = days.length + 1;
    const dayStr = nextDayNum < 10 ? `Day 0${nextDayNum}` : `Day ${nextDayNum}`;
    onChangeItinerary([...days, { dayNumber: dayStr, title: '', description: '' }]);
  };

  // A key per day that travels with it, so each text box and photo gallery stays with its own day when the order changes.
  const keys = useRef([]);
  const nextKey = useRef(0);
  while (keys.current.length < days.length) keys.current.push((nextKey.current += 1));
  keys.current.length = days.length;
  const cards = useRef(new Map());
  // A photo upload finishes later, so updates must read the newest list.
  const latest = useRef(days);
  latest.current = days;

  const handleRemoveDay = (index) => {
    keys.current = keys.current.filter((_, i) => i !== index);
    onChangeItinerary(days.filter((_, i) => i !== index));
  };

  const handleUpdateDay = (key, field, value) => {
    const index = keys.current.indexOf(key);
    if (index === -1) return;
    onChangeItinerary(latest.current.map((d, i) => (i === index ? { ...d, [field]: value } : d)));
  };

  // The day numbers stay in their places; only what is planned for the day moves.
  const handleMoveDay = (from, to) => {
    const moved = moveItem(days, from, to);
    if (moved === days) return;
    const key = keys.current[from];
    keys.current = moveItem(keys.current, from, to);
    onChangeItinerary(moved.map((d, i) => ({ ...d, dayNumber: days[i].dayNumber })));
    setTimeout(() => cards.current.get(key)?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' }), 0);
  };

  const dayName = (day, index) => day.dayNumber || `Day ${index + 1}`;

  return (
    <div className="animate-fade-in" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
        <div style={{ fontSize: '0.85rem', fontWeight: 700 }}>
          {quotationType === 'Events / Corporate' ? 'Event & Schedule Itinerary' : 'Day-by-Day Tour Itinerary'} ({days.length} Days)
        </div>
        {!readOnly && (
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            {canReadLibrary && onOpenLibrary && (
              <button
                type="button"
                onClick={onOpenLibrary}
                className="btn btn-outline btn-sm"
                title="Copy a saved itinerary from the library into this document"
              >
                <BookOpen size={14} />
                <span>Insert from library</span>
              </button>
            )}
            <button type="button" onClick={handleAddDay} className="btn btn-outline-azure btn-sm">
              <Plus size={14} />
              <span>Add Day</span>
            </button>
          </div>
        )}
      </div>

      {quotationType === 'Only Hotel' && (
        <div style={{ fontSize: '0.78rem', color: 'var(--fg-0369A1)', background: 'var(--bg-E0F2FE)', padding: '8px 12px', borderRadius: '6px' }}>
          ℹ️ Note: For &quot;Only Hotel&quot; quotations, day-wise tour itinerary is optional.
        </div>
      )}

      {days.length === 0 ? (
        <div
          style={{
            textAlign: 'center',
            padding: '36px 16px',
            borderRadius: '12px',
            border: '1px dashed var(--border-subtle)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: '10px'
          }}
        >
          <Calendar size={36} style={{ color: 'var(--fg-0EA5E9)', opacity: 0.8 }} />
          <div style={{ fontWeight: 700, color: 'var(--text-primary)', fontSize: '0.95rem' }}>
            No Itinerary Days Added Yet
          </div>
          {!readOnly && (
            <>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', maxWidth: '340px' }}>
                Add Day 01 and write the plan yourself{canReadLibrary && onOpenLibrary ? ', or copy a ready-made itinerary from the library' : ''}.
              </div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', justifyContent: 'center', marginTop: '6px' }}>
                <button type="button" onClick={handleAddDay} className="btn btn-primary btn-sm">
                  <Plus size={14} />
                  <span>Add Day 01</span>
                </button>
                {canReadLibrary && onOpenLibrary && (
                  <button type="button" onClick={onOpenLibrary} className="btn btn-outline btn-sm">
                    <BookOpen size={14} />
                    <span>Insert from library</span>
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {days.map((day, idx) => {
            const key = keys.current[idx];
            return (
            <div
              key={key}
              ref={(el) => (el ? cards.current.set(key, el) : undefined)}
              style={{
                padding: '12px',
                borderRadius: '10px',
                border: '1px solid var(--border-subtle)',
                backgroundColor: 'var(--bg-F8FAFC)',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                <div style={{ display: 'flex', gap: '8px', flex: '1 1 260px', minWidth: 0 }}>
                  <input
                    type="text"
                    className="form-input"
                    style={{ width: '90px', flexShrink: 0, fontWeight: 700, color: 'var(--fg-0284C7)' }}
                    value={day.dayNumber || ''}
                    disabled={readOnly}
                    aria-label={`Day number ${idx + 1}`}
                    onChange={(e) => handleUpdateDay(key,'dayNumber', e.target.value)}
                    placeholder="Day 01"
                  />
                  <input
                    type="text"
                    className="form-input"
                    style={{ flex: 1, minWidth: 0, fontWeight: 600 }}
                    value={day.title || ''}
                    disabled={readOnly}
                    aria-label={`Title for ${dayName(day, idx)}`}
                    onChange={(e) => handleUpdateDay(key,'title', e.target.value)}
                    placeholder="Day Title, e.g. Arrival & Local Sightseeing"
                  />
                </div>
                {!readOnly && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginLeft: 'auto' }}>
                    {days.length > 1 && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleMoveDay(idx, idx - 1)}
                          disabled={idx === 0}
                          className="btn btn-outline btn-sm btn-icon"
                          title="Move up"
                          aria-label={`Move ${dayName(day, idx)} up`}
                        >
                          <ArrowUp size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMoveDay(idx, idx + 1)}
                          disabled={idx === days.length - 1}
                          className="btn btn-outline btn-sm btn-icon"
                          title="Move down"
                          aria-label={`Move ${dayName(day, idx)} down`}
                        >
                          <ArrowDown size={14} />
                        </button>
                        <select
                          className="form-select"
                          style={{ width: '120px' }}
                          value=""
                          onChange={(e) => handleMoveDay(idx, Number(e.target.value))}
                          aria-label={`Move ${dayName(day, idx)} to another day`}
                        >
                          <option value="" disabled>Move to…</option>
                          {days.map((other, i) => (i === idx ? null : <option key={keys.current[i]} value={i}>{dayName(other, i)}</option>))}
                        </select>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => handleRemoveDay(idx)}
                      className="btn btn-danger btn-sm btn-icon"
                      title="Delete Day"
                      aria-label={`Delete ${dayName(day, idx)}`}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                )}
              </div>

              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <input
                  type="text"
                  className="form-input"
                  style={{ flex: '1 1 180px' }}
                  value={day.stay || ''}
                  maxLength={120}
                  disabled={readOnly}
                  onChange={(e) => handleUpdateDay(key,'stay', e.target.value)}
                  placeholder="Overnight stay (optional), e.g. Ubud"
                  aria-label={`Overnight stay for ${day.dayNumber || `Day ${idx + 1}`}`}
                />
                <input
                  type="text"
                  className="form-input"
                  style={{ flex: '1 1 180px' }}
                  value={day.meals || ''}
                  maxLength={120}
                  disabled={readOnly}
                  onChange={(e) => handleUpdateDay(key,'meals', e.target.value)}
                  placeholder="Meals (optional), e.g. Breakfast, Dinner"
                  aria-label={`Meals for ${day.dayNumber || `Day ${idx + 1}`}`}
                />
              </div>

              <LazyRichTextEditor
                value={day.description || ''}
                onChange={(description) => handleUpdateDay(key,'description', description)}
                maxLength={20000}
                minHeight={110}
                disabled={readOnly}
                ariaLabel={`Description of ${day.dayNumber || `Day ${idx + 1}`}`}
                placeholder="Enter detailed day activities, pickup timings, visits, overnight stay..."
              />

              <PhotoGallery
                photos={day.photos || []}
                onChange={(photos) => handleUpdateDay(key,'photos', photos)}
                purpose="quotation"
                max={6}
                readOnly={readOnly}
                label={`Photos for ${day.dayNumber || `Day ${idx + 1}`}`}
                help="Shown with this day in the document and its PDF."
              />
            </div>
            );
          })}
        </div>
      )}

      {onChangeEndOfTourNote && (
        <div
          style={{
            marginTop: '12px',
            padding: '14px 16px',
            borderRadius: '10px',
            border: '1px solid rgba(14, 165, 233, 0.3)',
            background: 'rgba(14, 165, 233, 0.05)',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.825rem', fontWeight: 700, color: 'var(--fg-0284C7)' }}>
            <Sparkles size={15} />
            <span>End of Tour / Event Conclusion Banner</span>
          </div>
          <FormattedLine
            value={endOfTourNote || '***End of the Tour***'}
            placeholder="e.g. ***End of the Tour***"
            ariaLabel="End of the tour banner"
            maxLength={200}
            disabled={readOnly}
            onChange={onChangeEndOfTourNote}
          />
        </div>
      )}
    </div>
  );
};

export default ItineraryEditor;


import React, { useState } from 'react';
import { ChevronDown, ChevronUp, ExternalLink, Leaf, PlaneTakeoff } from 'lucide-react';
import { formatClockTime, formatDuration, formatPrice, stopsLabel } from '../../utils/flightCheck';

const BADGE_LABEL = { cheapest: 'Cheapest', fastest: 'Fastest', nonstop: 'Nonstop' };

/** One itinerary from a Flight Check search/compare result. Every field shown here is relayed verbatim from the
 * flight-check service's response - this component never computes or guesses a price or time. */
export const FlightResultCard = ({ itinerary }) => {
  const [open, setOpen] = useState(false);
  if (!itinerary) return null;
  const { price, currency, airlines, stops, total_duration_min, segments = [], co2_grams, badges = [], verify_url, section } = itinerary;
  const first = segments[0];
  const last = segments[segments.length - 1];

  return (
    <div className="fc-card">
      <div className="fc-card-main">
        <div className="fc-card-price">
          <div className="fc-price">{formatPrice(price, currency)}</div>
          {badges.length > 0 && (
            <div className="fc-badges">
              {badges.map((b) => <span key={b} className={`fc-badge fc-badge-${b}`}>{BADGE_LABEL[b] || b}</span>)}
            </div>
          )}
        </div>
        <div className="fc-card-route">
          <div className="fc-route-times">
            <span>{first ? formatClockTime(first.departure) : '—'}</span>
            <PlaneTakeoff size={13} aria-hidden="true" />
            <span>{last ? formatClockTime(last.arrival) : '—'}{last?.arrival_next_day ? <sup className="fc-nextday">+1</sup> : null}</span>
          </div>
          <div className="fc-route-meta">
            <span>{first?.from?.code}</span>
            <span aria-hidden="true">→</span>
            <span>{last?.to?.code}</span>
            <span className="fc-dot">•</span>
            <span>{stopsLabel(stops)}</span>
            <span className="fc-dot">•</span>
            <span>{formatDuration(total_duration_min)}</span>
          </div>
          <div className="fc-route-airlines">{(airlines || []).join(', ')}</div>
        </div>
        <div className="fc-card-side">
          {co2_grams != null && <span className="fc-co2"><Leaf size={13} aria-hidden="true" /> {Math.round(co2_grams / 1000)} kg CO₂</span>}
          <button type="button" className="btn btn-outline btn-sm" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
            {open ? <ChevronUp size={14} /> : <ChevronDown size={14} />} Details
          </button>
        </div>
      </div>

      {open && (
        <div className="fc-card-details">
          <ol className="fc-segments">
            {segments.map((s, i) => (
              <li key={i}>
                <strong>{s.from?.code}</strong> {formatClockTime(s.departure)} → <strong>{s.to?.code}</strong>{' '}
                {formatClockTime(s.arrival)}{s.arrival_next_day ? <sup className="fc-nextday">+1</sup> : null}
                {' '}· {formatDuration(s.duration_min)}{s.aircraft ? ` · ${s.aircraft}` : ''}
              </li>
            ))}
          </ol>
          <p className="fc-section-note">From Google Flights' "{section === 'top' ? 'Top flights' : 'Other flights'}" section.</p>
          {verify_url && (
            <a className="fc-verify" href={verify_url} target="_blank" rel="noreferrer">
              Verify current price on Google Flights <ExternalLink size={12} aria-hidden="true" />
            </a>
          )}
        </div>
      )}
    </div>
  );
};

export default FlightResultCard;

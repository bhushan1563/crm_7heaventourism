import React, { useEffect, useRef, useState } from 'react';
import { airportByCode, airportLabel, searchAirports } from '../../utils/airports';

/**
 * A From/To box: type a city, an airport name or the 3-letter code; pick a match from the dropdown (or press Enter
 * to take the top one). `onChange` only ever receives a real 3-letter IATA code, or '' while nothing valid is chosen -
 * the flight-check service only ever searches real, known airports.
 */
export const AirportInput = ({ id, value, onChange, placeholder, disabled }) => {
  const [query, setQuery] = useState(() => airportLabel(airportByCode(value)) || value || '');
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState([]);
  const [highlight, setHighlight] = useState(0);
  const boxRef = useRef(null);
  const lastValue = useRef(value);

  useEffect(() => {
    // Only resync the shown text when the parent changes the value itself (e.g. a reset) - not on every keystroke,
    // since typing deliberately clears the committed value until a new match is picked (see handleChange below).
    if (value === lastValue.current) return;
    lastValue.current = value;
    setQuery(airportLabel(airportByCode(value)) || value || '');
  }, [value]);

  const pick = (a) => {
    lastValue.current = a.code;
    onChange(a.code);
    setQuery(airportLabel(a));
    setOpen(false);
  };

  const handleChange = (e) => {
    const text = e.target.value;
    setQuery(text);
    const matches = searchAirports(text);
    setOptions(matches);
    setOpen(matches.length > 0);
    setHighlight(0);
    if (value) { lastValue.current = ''; onChange(''); }
  };

  const handleBlur = () => {
    setOpen(false);
    if (value) return;
    const exact = searchAirports(query).find((a) => a.code.toLowerCase() === query.trim().toLowerCase());
    if (exact) { lastValue.current = exact.code; onChange(exact.code); setQuery(airportLabel(exact)); }
    else if (query.trim()) setQuery('');
  };

  const handleKeyDown = (e) => {
    if (!open || options.length === 0) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setHighlight((h) => (h + 1) % options.length); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHighlight((h) => (h - 1 + options.length) % options.length); }
    else if (e.key === 'Enter') { e.preventDefault(); pick(options[highlight]); }
    else if (e.key === 'Escape') setOpen(false);
  };

  return (
    <div className="fc-airport-box" ref={boxRef}>
      <input
        id={id}
        className="form-input"
        value={query}
        onChange={handleChange}
        onFocus={() => { if (options.length) setOpen(true); }}
        onBlur={handleBlur}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        disabled={disabled}
        autoComplete="off"
        role="combobox"
        aria-expanded={open}
        aria-autocomplete="list"
        aria-controls={`${id}-listbox`}
      />
      {open && (
        <ul className="fc-airport-dropdown" role="listbox" id={`${id}-listbox`}>
          {options.map((a, i) => (
            <li
              key={a.code}
              role="option"
              aria-selected={i === highlight}
              className={`fc-airport-option${i === highlight ? ' is-highlighted' : ''}`}
              onMouseDown={(e) => { e.preventDefault(); pick(a); }}
              onMouseEnter={() => setHighlight(i)}
            >
              <span className="fc-airport-code">{a.code}</span>
              <span className="fc-airport-text">{a.city ? `${a.city}, ` : ''}{a.country} — {a.name}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export default AirportInput;

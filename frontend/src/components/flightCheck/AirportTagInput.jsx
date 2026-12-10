import React, { useState } from 'react';
import { X } from 'lucide-react';
import { airportByCode, airportLabel, searchAirports } from '../../utils/airports';

/** Several airports at once (Compare's origins/destinations): type a city or code, pick a match to add it as a chip.
 * `codes` and `onChange` are always real 3-letter IATA codes - never raw typed text. */
export const AirportTagInput = ({ id, codes, onChange, placeholder, disabled }) => {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState([]);
  const [highlight, setHighlight] = useState(0);

  const add = (a) => {
    if (!codes.includes(a.code)) onChange([...codes, a.code]);
    setQuery('');
    setOptions([]);
    setOpen(false);
  };

  const remove = (code) => onChange(codes.filter((c) => c !== code));

  const handleChange = (e) => {
    const text = e.target.value;
    setQuery(text);
    const matches = searchAirports(text);
    setOptions(matches);
    setOpen(matches.length > 0);
    setHighlight(0);
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && open && options.length) { e.preventDefault(); add(options[highlight]); return; }
    if (e.key === 'Backspace' && !query && codes.length) { onChange(codes.slice(0, -1)); return; }
    if (!open || options.length === 0) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setHighlight((h) => (h + 1) % options.length); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHighlight((h) => (h - 1 + options.length) % options.length); }
    else if (e.key === 'Escape') setOpen(false);
  };

  return (
    <div className="fc-airport-box">
      <div className="tag-input-box">
        {codes.map((code) => {
          const a = airportByCode(code);
          return (
            <span className="tag-chip" key={code}>
              {a ? airportLabel(a) : code}
              {!disabled && (
                <button type="button" onClick={() => remove(code)} aria-label={`Remove ${code}`}>
                  <X size={12} />
                </button>
              )}
            </span>
          );
        })}
        <input
          id={id}
          value={query}
          onChange={handleChange}
          onFocus={() => { if (options.length) setOpen(true); }}
          onBlur={() => setOpen(false)}
          onKeyDown={handleKeyDown}
          placeholder={codes.length ? 'Add another…' : placeholder}
          disabled={disabled}
          autoComplete="off"
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          aria-controls={`${id}-listbox`}
        />
      </div>
      {open && (
        <ul className="fc-airport-dropdown" role="listbox" id={`${id}-listbox`}>
          {options.map((a, i) => (
            <li
              key={a.code}
              role="option"
              aria-selected={i === highlight}
              className={`fc-airport-option${i === highlight ? ' is-highlighted' : ''}`}
              onMouseDown={(e) => { e.preventDefault(); add(a); }}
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

export default AirportTagInput;

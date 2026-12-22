import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';

// The complete Unicode emoji set (every standard emoji, in its category, with search keywords and skin-tone variants),
// from the open "emojibase" dataset. It is large, so it is fetched only when someone first opens the picker - the chat
// itself loads exactly as fast as before.
let datasetPromise;
const loadDataset = () => {
  datasetPromise = datasetPromise || import('emojibase-data/en/data.json').then((mod) => mod.default || mod);
  return datasetPromise;
};

const CATEGORIES = [
  { id: 'recent', icon: '🕘', label: 'Recently used' },
  { id: 0, icon: '😀', label: 'Smileys & emotion' },
  { id: 1, icon: '👋', label: 'People & body' },
  { id: 3, icon: '🐻', label: 'Animals & nature' },
  { id: 4, icon: '🍔', label: 'Food & drink' },
  { id: 5, icon: '🚗', label: 'Travel & places' },
  { id: 6, icon: '⚽', label: 'Activities' },
  { id: 7, icon: '💡', label: 'Objects' },
  { id: 8, icon: '❤️', label: 'Symbols' },
  { id: 9, icon: '🏁', label: 'Flags' }
];

const SKIN_TONES = [
  { tone: 0, label: 'Default', color: '#FFC83D' },
  { tone: 1, label: 'Light', color: '#FADCBC' },
  { tone: 2, label: 'Medium-light', color: '#E0BB95' },
  { tone: 3, label: 'Medium', color: '#BF8F68' },
  { tone: 4, label: 'Medium-dark', color: '#9B643D' },
  { tone: 5, label: 'Dark', color: '#594539' }
];

const RECENT_KEY = 'hr:emoji-recent';
const SKIN_KEY = 'hr:emoji-skin';
const readRecent = () => { try { return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]').slice(0, 30); } catch { return []; } };
const readSkin = () => { try { return Number(localStorage.getItem(SKIN_KEY)) || 0; } catch { return 0; } };

// Emoji from the newest Unicode releases show as an empty box on devices whose system fonts are older. A real color emoji
// always has colored pixels and that empty box never does, so for the newest ones, check what this device really draws.
let probe;
const drawsAsColor = (emoji) => {
  try {
    if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) return true;
    if (!probe) {
      const canvas = document.createElement('canvas');
      canvas.width = 36; canvas.height = 36;
      probe = canvas.getContext('2d', { willReadFrequently: true });
    }
    if (!probe) return true;
    probe.clearRect(0, 0, 36, 36);
    probe.font = '26px "Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif';
    probe.textBaseline = 'top';
    probe.fillText(emoji, 2, 2);
    const px = probe.getImageData(0, 0, 36, 36).data;
    for (let i = 0; i < px.length; i += 4) {
      if (px[i + 3] > 160 && (Math.abs(px[i] - px[i + 1]) > 14 || Math.abs(px[i + 1] - px[i + 2]) > 14)) return true;
    }
    return false;
  } catch {
    return true;
  }
};
const supportCache = new Map();
const isShown = (entry) => {
  if (entry.version <= 13.1) return true;
  if (!supportCache.has(entry.emoji)) supportCache.set(entry.emoji, drawsAsColor(entry.emoji));
  return supportCache.get(entry.emoji);
};

/** An entry as shown in the grid, in the chosen skin tone (only people/hand emoji have tones). */
const shape = (entry, tone) => {
  const skin = tone && entry.skins ? entry.skins.find((s) => s.tone === tone) : null;
  return skin ? { key: skin.hexcode, emoji: skin.emoji, label: skin.label } : { key: entry.hexcode, emoji: entry.emoji, label: entry.label };
};

/** The emoji picker: search, categories, recently used and skin tones. `onPick` receives the emoji character; the picker stays
 * open so several can be added in a row.
 *  - On a computer it floats above the composer and closes on an outside click or Escape.
 *  - `panel` (phones) turns it into a full-width panel that takes the place of the keyboard, like the emoji page of Google's
 *    keyboard: it stays until the emoji button is pressed again or the message box is tapped, and it never pops the
 *    phone's own keyboard up on top of itself (so the search box is not focused for you). */
export const EmojiPicker = ({ onPick, onClose, panel = false }) => {
  const ref = useRef(null);
  const [all, setAll] = useState(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState('');
  const [recent, setRecent] = useState(readRecent);
  const [category, setCategory] = useState(() => (readRecent().length ? 'recent' : 0));
  const [tone, setTone] = useState(readSkin);

  useEffect(() => {
    let alive = true;
    loadDataset().then((data) => { if (alive) setAll(data.filter((e) => typeof e.group === 'number' && e.group !== 2)); }).catch(() => alive && setFailed(true));
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    // the emoji button itself toggles the picker, so a press on it must not also count as an "outside" click
    const onPointerDown = (event) => { if (ref.current && !ref.current.contains(event.target) && !event.target.closest?.('[data-emoji-toggle]')) onClose(); };
    const onKeyDown = (event) => { if (event.key === 'Escape') onClose(); };
    if (!panel) document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => { document.removeEventListener('mousedown', onPointerDown); window.removeEventListener('keydown', onKeyDown); };
  }, [onClose, panel]);

  // emoji character -> its name (also for every skin-tone variant), so "Recently used" is as readable as the rest
  const labels = useMemo(() => {
    const map = new Map();
    for (const e of all || []) { map.set(e.emoji, e.label); for (const sk of e.skins || []) map.set(sk.emoji, sk.label); }
    return map;
  }, [all]);

  const shown = useMemo(() => {
    if (!all) return [];
    const q = query.trim().toLowerCase();
    if (q) {
      return all
        .filter((e) => e.label.toLowerCase().includes(q) || (e.tags || []).some((t) => t.toLowerCase().includes(q)))
        .filter(isShown)
        .slice(0, 150)
        .map((e) => shape(e, tone));
    }
    if (category === 'recent') return recent.map((emoji) => ({ key: emoji, emoji, label: labels.get(emoji) || emoji }));
    return all.filter((e) => e.group === category).filter(isShown).map((e) => shape(e, tone));
  }, [all, query, category, tone, recent, labels]);

  const pick = (emoji) => {
    onPick(emoji);
    const next = [emoji, ...recent.filter((e) => e !== emoji)].slice(0, 30);
    setRecent(next);
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch { /* the recents just will not be remembered */ }
  };
  const chooseTone = (t) => {
    setTone(t);
    try { localStorage.setItem(SKIN_KEY, String(t)); } catch { /* ignore */ }
  };

  return (
    <div className={`hr-chat-emoji-popover${panel ? ' is-panel' : ''}`} ref={ref} role="dialog" aria-label="Pick an emoji">
      <div className="hr-emoji-search">
        <Search size={14} aria-hidden="true" />
        <input
          type="search"
          autoFocus={!panel}
          placeholder="Search emoji (smile, heart, pizza…)"
          aria-label="Search emoji"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      {!query && (
        <div className="hr-emoji-tabs" role="tablist" aria-label="Emoji categories">
          {CATEGORIES.map((c) => (
            <button
              type="button"
              key={c.id}
              role="tab"
              aria-selected={category === c.id}
              aria-label={c.label}
              title={c.label}
              className={`hr-emoji-tab ${category === c.id ? 'is-active' : ''}`}
              onClick={() => setCategory(c.id)}
            >
              {c.icon}
            </button>
          ))}
        </div>
      )}

      <div className="hr-emoji-grid" role="listbox" aria-label={query ? 'Search results' : CATEGORIES.find((c) => c.id === category)?.label}>
        {failed && <p className="hr-emoji-empty">The emoji list could not be loaded. Check your connection and try again.</p>}
        {!failed && !all && <p className="hr-emoji-empty">Loading emoji…</p>}
        {all && shown.length === 0 && <p className="hr-emoji-empty">{query ? 'No emoji found.' : 'Emoji you use will appear here.'}</p>}
        {shown.map((e) => (
          <button type="button" key={e.key} className="hr-chat-emoji-btn" title={e.label} aria-label={e.label} onClick={() => pick(e.emoji)}>
            {e.emoji}
          </button>
        ))}
      </div>

      <div className="hr-emoji-tones" role="group" aria-label="Skin tone">
        {SKIN_TONES.map((s) => (
          <button
            type="button"
            key={s.tone}
            className={`hr-emoji-tone ${tone === s.tone ? 'is-active' : ''}`}
            style={{ background: s.color }}
            aria-label={`Skin tone: ${s.label}`}
            aria-pressed={tone === s.tone}
            onClick={() => chooseTone(s.tone)}
          />
        ))}
      </div>
    </div>
  );
};

export default EmojiPicker;

import React, { useEffect, useRef } from 'react';

// A small curated set rather than a full emoji library: fast to load (no extra dependency, matters on the WebView
// APK), and covers what workplace chat actually uses.
const EMOJIS = [
  '😀', '😁', '😂', '🙂', '😉', '😊', '😍', '🤔', '😐', '😮',
  '😢', '😭', '😡', '👍', '👎', '👏', '🙏', '💪', '🤝', '✅',
  '❌', '🔥', '🎉', '🎂', '💡', '📌', '📎', '📅', '⏰', '❤️'
];

/** A tiny emoji grid popover, anchored above the composer. Closes on outside click or Escape. */
export const EmojiPicker = ({ onPick, onClose }) => {
  const ref = useRef(null);

  useEffect(() => {
    const onPointerDown = (event) => {
      if (ref.current && !ref.current.contains(event.target)) onClose();
    };
    const onKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  return (
    <div className="hr-chat-emoji-popover" ref={ref} role="menu" aria-label="Pick an emoji">
      {EMOJIS.map((emoji) => (
        <button type="button" key={emoji} className="hr-chat-emoji-btn" onClick={() => onPick(emoji)}>
          {emoji}
        </button>
      ))}
    </div>
  );
};

export default EmojiPicker;

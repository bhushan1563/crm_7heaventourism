import React from 'react';

/** Lightweight loading state shown while a screen's code (or the session check) is loading. */
export const PageLoader = ({ fullScreen = false, label = 'Loading…' }) => (
  <div className={`page-loader${fullScreen ? ' page-loader-full' : ''}`} role="status" aria-live="polite">
    {/* The opening screen: the company logo at a sensible size on a solid background (the same look as the page the browser
        shows before the app has loaded - see index.html), so nothing jumps or overlaps when the app starts. */}
    {fullScreen && <img className="page-loader-logo" src="/icon-v2-192.png" alt="" width="84" height="84" draggable="false" />}
    <div className="page-loader-spinner" aria-hidden="true" />
    <span className="page-loader-label">{label}</span>
  </div>
);

export default PageLoader;

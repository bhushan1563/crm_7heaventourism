import React, { useEffect, useRef, useState } from 'react';
import { Download, Mail, Maximize2, Minimize2 } from 'lucide-react';
import PayslipDocument from './PayslipDocument';

const PAGE_W = 794;
const PAGE_H = 1123;

/** The payslip page on screen, scaled to the width available (so it is whole and readable on any screen), with an optional
 * "Actual size" view for phones (scroll sideways). It is the very page the PDF is made from. */
export const PayslipViewer = ({ slip, company, footerNote, onDownload, downloading = false, onEmail, emailLabel = 'Email payslip' }) => {
  const stage = useRef(null);
  const [width, setWidth] = useState(PAGE_W);
  const [full, setFull] = useState(false);

  useEffect(() => {
    const el = stage.current;
    if (!el) return undefined;
    const measure = () => setWidth(el.clientWidth || PAGE_W);
    measure();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const scale = full ? 1 : Math.min(1, width / PAGE_W);
  const narrow = width < PAGE_W - 40;

  return (
    <div className={`ps-viewer${full ? ' is-full' : ''}`}>
      <div className="ps-viewer-stage" ref={stage} style={{ height: full ? PAGE_H + 2 : Math.round(PAGE_H * scale) }}>
        <div className="ps-viewer-page" style={{ width: PAGE_W, height: PAGE_H, transform: `scale(${scale})` }}>
          <PayslipDocument slip={slip} company={company} footerNote={footerNote} />
        </div>
      </div>
      <div className="ps-viewer-bar">
        {onDownload && (
          <button type="button" className="btn btn-primary btn-sm" disabled={downloading} onClick={onDownload}>
            <Download size={14} /> {downloading ? 'Preparing…' : 'Download PDF'}
          </button>
        )}
        {onEmail && <button type="button" className="btn btn-outline btn-sm" onClick={onEmail}><Mail size={14} /> {emailLabel}</button>}
        <span className="grow" />
        {(narrow || full) && (
          <button type="button" className="btn btn-outline btn-sm" onClick={() => setFull((v) => !v)} aria-pressed={full}>
            {full ? <><Minimize2 size={14} /> Fit to screen</> : <><Maximize2 size={14} /> Actual size</>}
          </button>
        )}
      </div>
    </div>
  );
};

export default PayslipViewer;

import { describe, expect, it } from 'vitest';
import { greyAndStretch, planScale, prepareScanImage } from './scanPrep';

describe('planScale', () => {
  it('enlarges small photos (up to 3x), shrinks huge ones, leaves good sizes alone', () => {
    expect(planScale(900, 600)).toBeCloseTo(2, 5);       // 900 -> 1800
    expect(planScale(400, 300)).toBe(3);                 // never more than 3x
    expect(planScale(2000, 1300)).toBe(1);
    expect(planScale(4000, 3000)).toBeCloseTo(0.65, 5);  // a phone camera: 4000 -> 2600
    expect(planScale(0, 0)).toBe(1);
  });
});

describe('greyAndStretch', () => {
  const px = (...vals) => Uint8ClampedArray.from(vals.flatMap((v) => (Array.isArray(v) ? [...v, 255] : [v, v, v, 255])));
  it('makes a dim, low-contrast image use the full black-to-white range', () => {
    const data = [];
    for (let i = 0; i < 1000; i++) data.push(i % 2 ? 100 : 160); // dark grey text on a mid grey card
    const out = greyAndStretch(px(...data));
    const values = new Set();
    for (let i = 0; i < out.length; i += 4) values.add(out[i]);
    expect([...values].sort((a, b) => a - b)).toEqual([0, 255]);
  });
  it('turns colour into grey (r = g = b) and keeps alpha', () => {
    const out = greyAndStretch(px([200, 30, 30], [30, 30, 200], ...Array(50).fill([255, 255, 255]), ...Array(50).fill([0, 0, 0])));
    for (let i = 0; i < out.length; i += 4) { expect(out[i]).toBe(out[i + 1]); expect(out[i + 1]).toBe(out[i + 2]); expect(out[i + 3]).toBe(255); }
  });
  it('leaves a flat image alone instead of stretching noise', () => {
    const out = greyAndStretch(px(...Array(100).fill(128)));
    expect(new Set(Array.from(out).filter((_, i) => i % 4 === 0))).toEqual(new Set([128]));
  });
});

describe('prepareScanImage', () => {
  it('returns the original when the browser cannot process the image (never blocks a scan)', async () => {
    const original = 'data:image/png;base64,not-really-an-image';
    expect(await prepareScanImage(original, { timeoutMs: 50 })).toBe(original);
  });
});

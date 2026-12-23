import path from 'path';
import { fileURLToPath } from 'url';
import Tesseract from 'tesseract.js';

// eng.traineddata ships in backend/. Pointing the cache there makes OCR work from any working directory and offline.
// errorHandler: by default the OCR engine THROWS from inside its worker when it cannot read an image, which Node treats as an
// uncaught exception that takes the whole server down. Handled here, a bad picture can only fail its own scan.
const OCR_OPTIONS = {
  cachePath: path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'),
  errorHandler: (err) => console.error('OCR worker error:', err?.message || err)
};

/** What kind of picture these bytes are, by their first bytes - so something that is not a picture is turned away before the OCR engine sees it. */
export const looksLikeImage = (buf) => {
  if (!buf || buf.length < 12) return false;
  const ascii = (a, b) => buf.toString('latin1', a, b);
  return (
    (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) ||                       // JPEG
    ascii(1, 4) === 'PNG' ||                                                         // PNG
    ascii(0, 3) === 'GIF' ||                                                         // GIF
    ascii(0, 2) === 'BM' ||                                                          // BMP
    (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') ||                           // WebP
    (buf[0] === 0x49 && buf[1] === 0x49 && buf[2] === 0x2a && buf[3] === 0x00) ||    // TIFF (little endian)
    (buf[0] === 0x4d && buf[1] === 0x4d && buf[2] === 0x00 && buf[3] === 0x2a)       // TIFF (big endian)
  );
};

import { parseCardText, mergeParsed, completeness } from '../utils/cardParser.js';

// Helper to clean OCR text
const cleanOCRText = (text) => {
  return String(text || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[|│]/g, ' ')
    .trim();
};

// A complete reading has a name, a company, an email and a phone number.
const COMPLETE = 16;

/** Reads the image and understands it. The usual page layout reading goes first; when it leaves something out (a number, an
 * email, the company or the person) the image is read a second time as scattered text - which separates two-column cards and
 * text beside icons - and everything found by either reading is kept. */
const readCard = async (buffer, originalBuffer = null) => {
  const worker = await Tesseract.createWorker('eng', 1, OCR_OPTIONS);
  try {
    const first = cleanOCRText((await worker.recognize(buffer))?.data?.text);
    let parsed = parseCardText(first);
    if (first && completeness(parsed) < COMPLETE) {
      try {
        await worker.setParameters({ tessedit_pageseg_mode: '11' }); // sparse text
        const second = cleanOCRText((await worker.recognize(buffer))?.data?.text);
        if (second) parsed = mergeParsed(parsed, parseCardText(second));
      } catch (err) {
        console.error('Second OCR pass failed (the first reading is used):', err.message);
      }
    }
    // The untouched photo was sent too: read that as well and keep what either reading found. A clean-up that helps one photo can
    // blur another, and a number or an email that one reading missed is often clear in the other.
    if (originalBuffer && first) {
      try {
        await worker.setParameters({ tessedit_pageseg_mode: '3' });
        const third = cleanOCRText((await worker.recognize(originalBuffer))?.data?.text);
        if (third) parsed = mergeParsed(parsed, parseCardText(third));
      } catch (err) {
        console.error('Reading the original photo failed (the other readings are used):', err.message);
      }
    }
    return { rawText: first, parsed };
  } finally {
    await worker.terminate().catch(() => {});
  }
};

/** The scan as the screens use it: the best of each field as before, plus every email and number found. Fields that were not
 * found are empty - nothing is made up. */
const toResponse = (parsed, rawText) => ({
  guestNames: parsed.name,
  contactPerson: parsed.name,
  designation: parsed.designation,
  email: parsed.emails[0] || '',
  emails: parsed.emails,
  contactNumber: parsed.phones[0]?.number || '',
  phone: parsed.phones[0]?.number || '',
  phones: parsed.phones,
  companyName: parsed.company,
  website: parsed.website,
  address: parsed.address,
  pincode: parsed.pincode,
  city: parsed.city,
  country: parsed.country,
  guessed: parsed.guessed,
  missing: parsed.missing,
  rawText
});

export const processScan = async (req, res) => {
  try {
    let rawText = '';
    let parsed = null;

    // 1. text passed directly (already read elsewhere)
    if (req.body?.text && typeof req.body.text === 'string' && req.body.text.trim()) {
      rawText = cleanOCRText(req.body.text);
      parsed = parseCardText(rawText);
    } else {
      // 2. an uploaded file, or 3. a base64 image / data URL
      let buffer = null;
      if (req.file && req.file.buffer) buffer = req.file.buffer;
      else if (req.body?.image && typeof req.body.image === 'string') buffer = Buffer.from(req.body.image.replace(/^data:image\/[\w.+-]+;base64,/, ''), 'base64');
      const toBuffer = (v) => (typeof v === 'string' && v ? Buffer.from(v.replace(/^data:image\/[\w.+-]+;base64,/, ''), 'base64') : null);
      if (buffer && !looksLikeImage(buffer)) {
        return res.status(200).json({ success: false, message: 'That file is not a readable picture. Please choose a JPEG, PNG or WebP photo of the card.' });
      }
      if (buffer) {
        try {
          ({ rawText, parsed } = await readCard(buffer, toBuffer(req.body?.originalImage)));
        } catch (ocrErr) {
          console.error('Tesseract OCR error:', ocrErr);
          return res.status(200).json({ success: false, message: 'OCR Engine failed to read the image. Please try a clearer photo.' });
        }
      }
    }

    if (!parsed || !rawText || rawText.trim().length === 0) {
      return res.status(200).json({
        success: false,
        message: 'No readable text could be recognized from the document. Please ensure the card/image is clear, well-lit, and in focus.'
      });
    }

    const data = toResponse(parsed, rawText);
    const labels = { name: 'name', company: 'company', email: 'email address', phone: 'phone number' };
    const message = parsed.missing.length === 0
      ? 'Document read: name, company, email and phone number found.'
      : `Document read, but no ${parsed.missing.map((m) => labels[m]).join(', ').replace(/, ([^,]*)$/, ' or $1')} could be found. Check the photo, or fill it in by hand.`;
    res.json({ success: true, message, data });
  } catch (error) {
    console.error('Scanner error:', error);
    res.status(200).json({ success: false, message: 'The scan could not be processed. Please try again.' });
  }
};
export default processScan;

// src/utils/cancellationPdf.js
// Fills in the official NEXT Prototypes "Austrittantrag" (version 26.05.2024).
// The template has no form fields, only drawn boxes, so name, date and
// signature are placed by position. If NEXT Prototypes publishes a new version:
// replace the PDF in src/assets/documents and check BOXES and the summary in
// CancellationForm.jsx.
import templateUrl from "@assets/documents/austrittantrag-next-prototypes.pdf";
import { makeSafeText } from "@utils/certificatePdf";

export const CANCELLATION_TEMPLATE_URL = templateUrl;

// Boxes on the template in points; `top` is measured from the page's top edge.
const BOXES = {
  name: { left: 210.5, top: 90, width: 316.5, height: 21 },
  date: { left: 151.5, top: 284, width: 101.5, height: 21 },
  signature: { left: 357.5, top: 284, width: 163, height: 21 },
};
const PADDING = 5;
const FONT_SIZE = 11;

/** Today as "23.12.2026". */
const formatGermanDate = () =>
  new Date().toLocaleDateString("de-DE", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });

/**
 * @param {{ fullName: string, signature: Blob }} args
 *   signature = PNG from signatureStrokesToFile()
 * @returns {Promise<Uint8Array>}
 */
export async function buildCancellationPdf({ fullName, signature }) {
  const [{ PDFDocument, StandardFonts, rgb }, response] = await Promise.all([
    import("pdf-lib"),
    fetch(templateUrl),
  ]);
  if (!response.ok) throw new Error("Could not load the cancellation form.");

  const doc = await PDFDocument.load(await response.arrayBuffer());
  const page = doc.getPage(0);
  const pageHeight = page.getHeight();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const safe = makeSafeText(font);

  const writeInBox = (text, box) => {
    const value = safe(text);
    const width = font.widthOfTextAtSize(value, FONT_SIZE);
    // Shrink long names so they stay inside the box.
    const size = Math.min(FONT_SIZE, (FONT_SIZE * (box.width - 2 * PADDING)) / width);
    page.drawText(value, {
      x: box.left + PADDING,
      y: pageHeight - box.top - box.height / 2 - size * 0.35,
      size,
      font,
      color: rgb(0.07, 0.07, 0.07),
    });
  };
  writeInBox(fullName.trim(), BOXES.name);
  writeInBox(formatGermanDate(), BOXES.date);

  // The box is only 21 pt high: let the signature reach over its edges, like
  // on paper (free space above and below), centred on the box.
  const image = await doc.embedPng(new Uint8Array(await signature.arrayBuffer()));
  const { left, top, width, height } = BOXES.signature;
  const scale = Math.min((width - 2 * PADDING) / image.width, 36 / image.height);
  page.drawImage(image, {
    x: left + PADDING,
    y: pageHeight - top - height / 2 - (image.height * scale) / 2,
    width: image.width * scale,
    height: image.height * scale,
  });

  return doc.save();
}

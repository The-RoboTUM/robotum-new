// src/utils/certificatePdf.js
// Builds the signed membership certificate as an A4 PDF in the browser.
// pdf-lib is loaded on demand so it only ships with the certificate page.
// Layout follows the roboTUM certificate template (logo top right, title,
// justified body, place/date, signature, footer address).
import { certificateLogo } from "@assets";
import {
  CERTIFICATE_FOOTER,
  CERTIFICATE_INTRO,
  CERTIFICATE_PLACE,
  CERTIFICATE_RECOGNITION,
  CERTIFICATE_SIGNER_ROLE,
  CERTIFICATE_TITLE_LINES,
  certificateBodySegments,
  formatSignDate,
} from "@utils/certificateText";

// A4 in points, measured from the template.
const PAGE = { width: 595.28, height: 841.89 };
const MARGIN_LEFT = 71;
const CONTENT_WIDTH = 448;
const LOGO_WIDTH = 156;
const LOGO_TOP = 72;
const INK = { r: 0.07, g: 0.07, b: 0.07 };

/** Rasterize an SVG URL to PNG bytes (pdf-lib cannot embed SVG). */
async function svgToPngBytes(url, width) {
  const img = new Image();
  img.decoding = "async";
  img.src = url;
  await img.decode();
  const scale = 4; // sharp when printed
  const height = (img.naturalHeight / img.naturalWidth) * width;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  return new Uint8Array(await blob.arrayBuffer());
}

// Letters without a Unicode decomposition, so NFKD can't strip them.
const LATIN_FALLBACKS = {
  Ł: "L", ł: "l", Đ: "D", đ: "d", Ħ: "H", ħ: "h", ı: "i", Ŀ: "L", ŀ: "l",
  Ŧ: "T", ŧ: "t", Ɓ: "B", ƀ: "b",
};

/**
 * Standard PDF fonts only cover Western European characters. Replace any
 * character the font cannot encode: first by its base letter (ś -> s, ł -> l),
 * else by "?", instead of failing to build the PDF.
 */
export function makeSafeText(font) {
  const cache = new Map();
  const ok = (ch) => {
    if (!cache.has(ch)) {
      try {
        font.encodeText(ch);
        cache.set(ch, true);
      } catch {
        cache.set(ch, false);
      }
    }
    return cache.get(ch);
  };
  return (text) =>
    Array.from(String(text ?? ""))
      .map((ch) => {
        if (ok(ch)) return ch;
        const base =
          LATIN_FALLBACKS[ch] ?? ch.normalize("NFKD").replace(/[̀-ͯ]/g, "");
        return base && Array.from(base).every(ok) ? base : "?";
      })
      .join("");
}

/** Greedy word wrap; returns lines as arrays of words. */
function wrapWords(words, font, size, maxWidth) {
  const space = font.widthOfTextAtSize(" ", size);
  const lines = [];
  let line = [];
  let width = 0;
  for (const word of words) {
    const w = font.widthOfTextAtSize(word, size);
    const next = line.length ? width + space + w : w;
    if (line.length && next > maxWidth) {
      lines.push(line);
      line = [word];
      width = w;
    } else {
      line.push(word);
      width = next;
    }
  }
  if (line.length) lines.push(line);
  return lines;
}

/** Draw a justified paragraph (last line left-aligned); returns the next y. */
function drawJustified(page, text, { x, y, width, font, size, lineHeight, color }) {
  const words = text.split(/\s+/).filter(Boolean);
  const lines = wrapWords(words, font, size, width);
  lines.forEach((line, i) => {
    const isLast = i === lines.length - 1;
    const wordsWidth = line.reduce((sum, w) => sum + font.widthOfTextAtSize(w, size), 0);
    const gap =
      isLast || line.length === 1
        ? font.widthOfTextAtSize(" ", size)
        : (width - wordsWidth) / (line.length - 1);
    let cx = x;
    for (const word of line) {
      page.drawText(word, { x: cx, y, size, font, color });
      cx += font.widthOfTextAtSize(word, size) + gap;
    }
    y -= lineHeight;
  });
  return y;
}

/**
 * @param {object} args
 * @param {object} args.request   normalized certificate request (certificatesApi)
 * @param {string} args.signerName
 * @param {string} args.signedOn  "YYYY-MM-DD"
 * @param {Blob}   args.signature PNG or JPG image
 * @returns {Promise<Uint8Array>}
 */
export async function buildCertificatePdf({ request, signerName, signedOn, signature }) {
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");

  const doc = await PDFDocument.create();
  doc.setTitle(`Certificate of Membership and Contribution - ${request.fullName}`);
  doc.setAuthor("roboTUM");
  doc.setCreator("roboTUM admin");
  const page = doc.addPage([PAGE.width, PAGE.height]);
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const safe = makeSafeText(regular);
  const color = rgb(INK.r, INK.g, INK.b);
  const top = (fromTop) => PAGE.height - fromTop; // template coords -> PDF coords

  // Logo, top right
  const logoPng = await doc.embedPng(await svgToPngBytes(certificateLogo, LOGO_WIDTH));
  const logoHeight = (logoPng.height / logoPng.width) * LOGO_WIDTH;
  page.drawImage(logoPng, {
    x: MARGIN_LEFT + CONTENT_WIDTH - LOGO_WIDTH,
    y: top(LOGO_TOP) - logoHeight,
    width: LOGO_WIDTH,
    height: logoHeight,
  });

  // Title
  CERTIFICATE_TITLE_LINES.forEach((line, i) => {
    page.drawText(line, { x: MARGIN_LEFT, y: top(145 + i * 24), size: 21, font: bold, color });
  });

  const body = { x: MARGIN_LEFT, width: CONTENT_WIDTH, font: regular, size: 12.5, lineHeight: 18.6, color };

  page.drawText(CERTIFICATE_INTRO, { x: MARGIN_LEFT, y: top(222), size: 12.5, font: regular, color });
  page.drawText(safe(request.fullName), { x: MARGIN_LEFT, y: top(260), size: 16.5, font: bold, color });

  const bodyText = safe(
    certificateBodySegments(request).map((s) => s.text).join(""),
  );
  let y = drawJustified(page, bodyText, { ...body, y: top(295) });
  y = drawJustified(page, CERTIFICATE_RECOGNITION, { ...body, y: y - 12 });

  // Place + date, signature, signer. Fixed positions from the template, pushed
  // down if a long project list made the body taller.
  const placeY = Math.min(top(466), y - 40);
  page.drawText(`${CERTIFICATE_PLACE}, ${formatSignDate(signedOn)}`, {
    x: MARGIN_LEFT, y: placeY, size: 12.5, font: regular, color,
  });

  const sigBytes = new Uint8Array(await signature.arrayBuffer());
  const isPng = sigBytes[0] === 0x89 && sigBytes[1] === 0x50; // "\x89P"
  const sigImage = isPng ? await doc.embedPng(sigBytes) : await doc.embedJpg(sigBytes);
  const sigBox = { width: 160, height: 44 };
  const sigScale = Math.min(sigBox.width / sigImage.width, sigBox.height / sigImage.height);
  const sigW = sigImage.width * sigScale;
  const sigH = sigImage.height * sigScale;
  const nameY = placeY - 70;
  page.drawImage(sigImage, { x: MARGIN_LEFT, y: nameY + 14, width: sigW, height: sigH });

  page.drawText(safe(signerName), { x: MARGIN_LEFT, y: nameY, size: 12.5, font: regular, color });
  page.drawText(CERTIFICATE_SIGNER_ROLE, { x: MARGIN_LEFT, y: nameY - 24, size: 12.5, font: regular, color });

  // Footer
  const footerY = Math.min(top(653), nameY - 90);
  page.drawText(CERTIFICATE_FOOTER.heading, { x: MARGIN_LEFT, y: footerY, size: 9.5, font: bold, color });
  CERTIFICATE_FOOTER.address.forEach((line, i) => {
    page.drawText(safe(line), {
      x: MARGIN_LEFT, y: footerY - 29 - i * 13.4, size: 9, font: regular, color,
    });
  });
  page.drawText(CERTIFICATE_FOOTER.website, {
    x: MARGIN_LEFT, y: footerY - 29 - CERTIFICATE_FOOTER.address.length * 13.4 - 13, size: 9, font: regular, color,
  });

  return doc.save();
}

/** Save a Blob as a file download. */
export function downloadBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

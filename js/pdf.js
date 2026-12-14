/** Minimal A4 PDF writer with embedded JPEG pages and optional link areas. No external library. */

import { canvasToJpegBlob } from "./render.js";

const PAGE_WIDTH = 595.28;
const PAGE_HEIGHT = 841.89;
const MARGIN = 16;

function ascii(value) {
  return new TextEncoder().encode(value);
}

function concat(parts) {
  const length = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function pdfNumber(value) {
  return (Math.round(value * 1000) / 1000).toString();
}

function pdfString(value) {
  return "(" + value.replace(/[\\()]/g, "\\$&") + ")";
}

function object(number, body) {
  return concat([ascii(number + " 0 obj\n"), body, ascii("\nendobj\n")]);
}

/**
 * pages: [{ jpeg, width, height, links? }]
 * links: [{ left, top, right, bottom, url }] with 0..1 coordinates measured from the
 * image's top-left corner, so they match the drawn image wherever it lands on the page.
 */
export function buildPdfBytes(pages) {
  const maxWidth = PAGE_WIDTH - MARGIN * 2;
  const maxHeight = PAGE_HEIGHT - MARGIN * 2;
  const bodies = [];
  const kids = [];
  let next = 3;

  for (const page of pages) {
    const pageNumber = next++;
    const imageNumber = next++;
    const contentNumber = next++;
    const linkNumbers = (page.links || []).map(() => next++);
    kids.push(pageNumber + " 0 R");

    const scale = Math.min(maxWidth / page.width, maxHeight / page.height);
    const drawWidth = page.width * scale;
    const drawHeight = page.height * scale;
    const x = (PAGE_WIDTH - drawWidth) / 2;
    const y = (PAGE_HEIGHT - drawHeight) / 2;

    const content = ascii([
      "q",
      pdfNumber(drawWidth) + " 0 0 " + pdfNumber(drawHeight) + " " + pdfNumber(x) + " " + pdfNumber(y) + " cm",
      "/Im" + imageNumber + " Do",
      "Q",
      ""
    ].join("\n"));

    const annots = linkNumbers;
    (page.links || []).forEach((link, index) => {
      const rect = [
        x + link.left * drawWidth,
        y + (1 - link.bottom) * drawHeight,
        x + link.right * drawWidth,
        y + (1 - link.top) * drawHeight
      ].map(pdfNumber).join(" ");
      bodies[linkNumbers[index]] = object(linkNumbers[index], ascii(
        "<< /Type /Annot /Subtype /Link /Rect [" + rect + "] /Border [0 0 0] " +
        "/A << /S /URI /URI " + pdfString(link.url) + " >> >>"
      ));
    });

    bodies[pageNumber] = object(pageNumber, ascii(
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + pdfNumber(PAGE_WIDTH) + " " + pdfNumber(PAGE_HEIGHT) +
      "] /Resources << /XObject << /Im" + imageNumber + " " + imageNumber + " 0 R >> >> /Contents " +
      contentNumber + " 0 R" + (annots.length ? " /Annots [" + annots.map((n) => n + " 0 R").join(" ") + "]" : "") +
      " >>"
    ));
    bodies[imageNumber] = concat([
      ascii(
        imageNumber + " 0 obj\n<< /Type /XObject /Subtype /Image /Width " + page.width + " /Height " + page.height +
        " /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length " + page.jpeg.length + " >>\nstream\n"
      ),
      page.jpeg,
      ascii("\nendstream\nendobj\n")
    ]);
    bodies[contentNumber] = concat([
      ascii(contentNumber + " 0 obj\n<< /Length " + content.length + " >>\nstream\n"),
      content,
      ascii("endstream\nendobj\n")
    ]);
  }

  const catalogBody = ascii("<< /Type /Catalog /Pages 2 0 R >>");
  const pagesBody = ascii("<< /Type /Pages /Kids [" + kids.join(" ") + "] /Count " + pages.length + " >>");
  const all = [];
  all[1] = object(1, catalogBody);
  all[2] = object(2, pagesBody);
  for (let number = 3; number < next; number += 1) all[number] = bodies[number];

  const header = ascii("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
  const parts = [header];
  let offset = header.length;
  const offsets = [];
  for (let number = 1; number < next; number += 1) {
    offsets[number] = offset;
    parts.push(all[number]);
    offset += all[number].length;
  }
  const xrefOffset = offset;
  const xref = ["xref", "0 " + next, "0000000000 65535 f "];
  for (let number = 1; number < next; number += 1) {
    xref.push(String(offsets[number]).padStart(10, "0") + " 00000 n ");
  }
  xref.push("trailer", "<< /Size " + next + " /Root 1 0 R >>", "startxref", String(xrefOffset), "%%EOF", "");
  parts.push(ascii(xref.join("\n")));
  return concat(parts);
}

/** pages: [{ canvas, links? }] — one A4 page per canvas. */
export async function createPdfBlob(pages, quality = 0.95) {
  const embedded = [];
  for (const page of pages) {
    const jpegBlob = await canvasToJpegBlob(page.canvas, quality);
    embedded.push({
      jpeg: new Uint8Array(await jpegBlob.arrayBuffer()),
      width: page.canvas.width,
      height: page.canvas.height,
      links: page.links
    });
  }
  return new Blob([buildPdfBytes(embedded)], { type: "application/pdf" });
}

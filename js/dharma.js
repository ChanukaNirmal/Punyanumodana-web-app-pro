/** “පුණ්‍යානුමෝදනා ධර්ම විමංසා” third PDF page. */

import { personTerms } from "./text.js";

export const DHARMA_URL = "https://punnyanumodana-dharma-vimansa.vercel.app/";
export const DHARMA_TITLE = "පුණ්‍යානුමෝදනා ධර්ම විමංසා";
export const DHARMA_PARAGRAPH_ONE = "ජීවිතයේ එදිනෙදා මුහුණ දීමට සිදුවන, සිතට දුකක් හෝ බරක් ගෙන දෙන ඕනෑම ගැටලුවකට බුදු දහමේ ආලෝකයෙන් සැනසීමක් සහ නිවැරදි මඟ පෙන්වීමක් ලබා දීමේ අරමුණින් මෙම පුණ්‍යානුමෝදනා ධර්ම විමංසාව පිංවත් දායක ඔබ වෙනුවෙන්ම සාදා ඇත.";
export const DHARMA_PARAGRAPH_TWO = "මෙහිදී ඔබේ සිතේ ඇති ගැටලුව හෝ දුක සරලව සටහන් කළ සැණින්, ධර්මය තුළින් ඊට අදාළ සැනසිලිදායක පිළිතුරක් සහ විසඳුමක් ඔබ වෙත ලැබෙනු ඇත.";
export const DHARMA_INSTRUCTION = "\"පුණ්‍යානුමෝදනා ධර්ම විමංසා\" වෙත පිවිසෙන්න පහත බොත්තම ක්ලික් කරන්න.";
export const DHARMA_THANKS = "🙏 තෙරුවන් සරණයි!";

export const DHARMA_PAGE_WIDTH = 1240;
export const DHARMA_PAGE_HEIGHT = 1754;
const BUTTON = { left: 240, top: 1238, right: 1000, bottom: 1352 };
export const DHARMA_LINK_RECT = Object.freeze({
  left: BUTTON.left / DHARMA_PAGE_WIDTH,
  top: BUTTON.top / DHARMA_PAGE_HEIGHT,
  right: BUTTON.right / DHARMA_PAGE_WIDTH,
  bottom: BUTTON.bottom / DHARMA_PAGE_HEIGHT
});

export function dharmaGreeting(name, female, child = false) {
  return "පින්වත් " + String(name || "").trim() + " " +
    personTerms({ female, child }).address + ",";
}

export function buildDharmaCaption(name, female, child = false) {
  return [
    DHARMA_TITLE,
    dharmaGreeting(name, female, child),
    DHARMA_PARAGRAPH_ONE,
    DHARMA_PARAGRAPH_TWO,
    DHARMA_INSTRUCTION,
    DHARMA_THANKS,
    DHARMA_URL
  ].join("\n\n");
}

function roundRect(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawWheel(ctx, cx, cy, radius, color, leafColor) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = color;
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.78, 0, Math.PI * 2);
  ctx.stroke();
  for (let i = 0; i < 8; i += 1) {
    ctx.save();
    ctx.rotate((Math.PI * 2 * i) / 8);
    ctx.beginPath();
    ctx.moveTo(0, -radius * 0.12);
    ctx.lineTo(0, -radius * 0.76);
    ctx.stroke();
    ctx.restore();
  }
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.30, 0, Math.PI * 2);
  ctx.fillStyle = leafColor;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.10, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

function drawLeaf(ctx, cx, cy, radius, color) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.fillStyle = color;
  for (let i = 0; i < 4; i += 1) {
    ctx.save();
    ctx.rotate((Math.PI / 2) * i + Math.PI / 4);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(-radius * 0.5, -radius * 0.4, -radius * 0.25, -radius, 0, -radius * 1.05);
    ctx.bezierCurveTo(radius * 0.25, -radius, radius * 0.5, -radius * 0.4, 0, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

function wrapLines(ctx, text, maxWidth) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const linesOut = [];
  let line = "";
  for (const word of words) {
    const next = line ? line + " " + word : word;
    if (ctx.measureText(next).width <= maxWidth || !line) line = next;
    else {
      linesOut.push(line);
      line = word;
    }
  }
  if (line) linesOut.push(line);
  return linesOut;
}

function layoutParagraph(ctx, text, size, maxWidth) {
  ctx.font = "400 " + size + "px \"Noto Serif Sinhala\", serif";
  const linesOut = wrapLines(ctx, text, maxWidth);
  const lineHeight = Math.round(size * 1.58);
  return { lines: linesOut, size, lineHeight, height: linesOut.length * lineHeight };
}

function drawParagraph(ctx, layout, x, y, color) {
  ctx.font = "400 " + layout.size + "px \"Noto Serif Sinhala\", serif";
  ctx.fillStyle = color;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  let baseline = y + layout.size;
  for (const line of layout.lines) {
    ctx.fillText(line, x, baseline);
    baseline += layout.lineHeight;
  }
}

function drawCenteredText(ctx, text, cx, y, font, color) {
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(text, cx, y);
}

function drawCornerFlourish(ctx, x, y, flipX, flipY) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(flipX, flipY);
  ctx.strokeStyle = "rgba(201, 162, 39, 0.82)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, 58);
  ctx.quadraticCurveTo(0, 0, 58, 0);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(18, 58);
  ctx.quadraticCurveTo(18, 18, 58, 18);
  ctx.stroke();
  ctx.fillStyle = "rgba(201, 162, 39, 0.9)";
  ctx.beginPath();
  ctx.arc(27, 27, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function renderDharmaPage(name, female, child = false) {
  const canvas = document.createElement("canvas");
  canvas.width = DHARMA_PAGE_WIDTH;
  canvas.height = DHARMA_PAGE_HEIGHT;
  const ctx = canvas.getContext("2d");
  const W = DHARMA_PAGE_WIDTH;
  const H = DHARMA_PAGE_HEIGHT;
  const cx = W / 2;
  const safeName = String(name || "").trim();
  const cream = "#F7F7F0";
  const creamDeep = "#E8EEE7";
  const teal = "#164A43";
  const tealDark = "#082B27";
  const gold = "#C9A227";
  const goldLight = "#EFD88B";
  const ink = "#1E2A28";
  const inkSoft = "#5C6B66";

  ctx.fillStyle = cream;
  ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(cx, 720, 80, cx, 720, 760);
  glow.addColorStop(0, "rgba(247, 247, 240, 0.95)");
  glow.addColorStop(0.62, "rgba(232, 238, 231, 0.62)");
  glow.addColorStop(1, "rgba(232, 238, 231, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 120, W, H - 120);

  ctx.fillStyle = teal;
  ctx.fillRect(0, 0, W, 118);
  ctx.fillStyle = tealDark;
  ctx.fillRect(0, 0, W, 10);
  ctx.fillStyle = gold;
  ctx.fillRect(0, 118, W, 4);
  ctx.fillStyle = goldLight;
  ctx.fillRect(0, 126, W, 1.2);
  ctx.fillStyle = teal;
  ctx.fillRect(0, H - 66, W, 66);
  ctx.fillStyle = gold;
  ctx.fillRect(0, H - 70, W, 4);

  ctx.strokeStyle = "rgba(22, 74, 67, 0.24)";
  ctx.lineWidth = 2;
  ctx.strokeRect(30, 154, W - 60, H - 246);
  ctx.strokeStyle = "rgba(201, 162, 39, 0.82)";
  ctx.lineWidth = 1.4;
  ctx.strokeRect(40, 164, W - 80, H - 266);
  drawCornerFlourish(ctx, 54, 178, 1, 1);
  drawCornerFlourish(ctx, W - 54, 178, -1, 1);
  drawCornerFlourish(ctx, 54, H - 94, 1, -1);
  drawCornerFlourish(ctx, W - 54, H - 94, -1, -1);

  ctx.save();
  ctx.shadowColor = "rgba(8, 43, 39, 0.18)";
  ctx.shadowBlur = 26;
  ctx.fillStyle = creamDeep;
  ctx.beginPath();
  ctx.arc(cx, 188, 84, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = gold;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, 188, 84, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = "rgba(201, 162, 39, 0.5)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(cx, 188, 73, 0, Math.PI * 2);
  ctx.stroke();
  drawLeaf(ctx, cx, 188, 42, "rgba(22, 74, 67, 0.55)");
  drawWheel(ctx, cx, 188, 44, teal, goldLight);

  drawCenteredText(ctx, DHARMA_TITLE, cx, 344,
    "700 60px \"Noto Serif Sinhala\", serif", tealDark);
  drawCenteredText(ctx, "ධර්මාලෝකය · සිත් සැනසුම · නිවැරදි මඟ", cx, 398,
    "400 25px \"Noto Serif Sinhala\", serif", inkSoft);
  ctx.strokeStyle = gold;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx - 160, 428);
  ctx.lineTo(cx + 160, 428);
  ctx.stroke();
  ctx.fillStyle = gold;
  ctx.beginPath();
  ctx.arc(cx, 428, 5, 0, Math.PI * 2);
  ctx.fill();

  drawCenteredText(ctx, dharmaGreeting(safeName, female, child), cx, 500,
    "700 38px \"Noto Serif Sinhala\", serif", teal);

  const bodyX = 140;
  const bodyWidth = W - bodyX * 2;
  let bodySize = 33;
  let one = layoutParagraph(ctx, DHARMA_PARAGRAPH_ONE, bodySize, bodyWidth);
  let two = layoutParagraph(ctx, DHARMA_PARAGRAPH_TWO, bodySize, bodyWidth);
  let instruction = layoutParagraph(ctx, DHARMA_INSTRUCTION, bodySize, bodyWidth - 40);
  const blockGap = 34;
  const available = BUTTON.top - 552 - 42;
  while (bodySize > 25 && one.height + two.height + instruction.height + blockGap * 2 > available) {
    bodySize -= 1;
    one = layoutParagraph(ctx, DHARMA_PARAGRAPH_ONE, bodySize, bodyWidth);
    two = layoutParagraph(ctx, DHARMA_PARAGRAPH_TWO, bodySize, bodyWidth);
    instruction = layoutParagraph(ctx, DHARMA_INSTRUCTION, bodySize, bodyWidth - 40);
  }
  let y = 548;
  drawParagraph(ctx, one, cx, y, ink);
  y += one.height + blockGap;
  drawParagraph(ctx, two, cx, y, ink);
  y += two.height + blockGap;
  drawParagraph(ctx, instruction, cx, y, teal);

  const button = BUTTON;
  const buttonWidth = button.right - button.left;
  const buttonHeight = button.bottom - button.top;
  ctx.save();
  ctx.shadowColor = "rgba(8, 43, 39, 0.24)";
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 10;
  const gradient = ctx.createLinearGradient(button.left, button.top, button.right, button.bottom);
  gradient.addColorStop(0, tealDark);
  gradient.addColorStop(0.55, teal);
  gradient.addColorStop(1, "#1F5D54");
  ctx.fillStyle = gradient;
  roundRect(ctx, button.left, button.top, buttonWidth, buttonHeight, 26);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = goldLight;
  ctx.lineWidth = 3;
  roundRect(ctx, button.left + 5, button.top + 5, buttonWidth - 10, buttonHeight - 10, 22);
  ctx.stroke();
  drawCenteredText(ctx, "ධර්ම විමංසා වෙත පිවිසෙන්න  ›", cx, button.top + 76,
    "700 35px \"Noto Serif Sinhala\", serif", "#FFF9EE");
  drawCenteredText(ctx, DHARMA_URL, cx, button.bottom + 52,
    "400 23px \"Noto Serif Sinhala\", serif", teal);

  drawCenteredText(ctx, DHARMA_THANKS, cx, 1516,
    "700 33px \"Noto Serif Sinhala\", serif", tealDark);
  drawCenteredText(ctx, "සාධු! සාධු!! සාධු!!!", cx, 1570,
    "400 24px \"Noto Serif Sinhala\", serif", inkSoft);
  drawCenteredText(ctx, "පුණ්‍යානුමෝදනා පත · ධර්ම විමංසා", cx, H - 28,
    "400 19px \"Noto Serif Sinhala\", serif", goldLight);
  return canvas;
}

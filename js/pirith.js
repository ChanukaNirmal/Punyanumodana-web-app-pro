/** Pirith Piyasa second PDF page and share caption. */

import { personTerms } from "./text.js";

export const PIRITH_URL = "https://punyanumodana-pirith-piyasa.vercel.app/";
export const PIRITH_TITLE = "පුණ්‍යානුමෝදනා පිරිත් පියස";
export const PIRITH_PARAGRAPH_ONE = "බුදුරජාණන් වහන්සේ විසින් දේශිත මහා බලගතු පිරිත් සජ්ඣායනා රාශියක් ඒකරාශී කරමින් නිමවා ඇති \"මෙම පුණ්‍යානුමෝදනා පිරිත් පියස\" වෙබ් අඩවියේ ඇති පිරිත් ඔබට ජීවිතයේ අවශ්‍ය ඕනෑම අවස්ථාවක ශ්‍රවණය කළ හැකිය.";
export const PIRITH_PARAGRAPH_TWO = "පිරිතේ සැබෑ අර්ථය හා වටිනාකම මැනවින් අවබෝධ කරගෙන, ශ්‍රද්ධාවෙන් යුතුව පිරිත් ශ්‍රවණය කරන ලෙස කාරුණිකව සිහිපත් කරමු.";
export const PIRITH_INSTRUCTION = "පුණ්‍යානුමෝදනා පිරිත් පියස වෙත පිවිසීමට පහත බොත්තම ක්ලික් කරන්න.";
export const PIRITH_THANKS = "🙏 තෙරුවන් සරණයි!";

export const PIRITH_PAGE_WIDTH = 1240;
export const PIRITH_PAGE_HEIGHT = 1754;
const BUTTON = { left: 240, top: 1238, right: 1000, bottom: 1352 };
export const PIRITH_LINK_RECT = Object.freeze({
  left: BUTTON.left / PIRITH_PAGE_WIDTH,
  top: BUTTON.top / PIRITH_PAGE_HEIGHT,
  right: BUTTON.right / PIRITH_PAGE_WIDTH,
  bottom: BUTTON.bottom / PIRITH_PAGE_HEIGHT
});

export function pirithHonorific(female, child = false) {
  return personTerms({ female, child }).address;
}

export function buildPirithGreeting(name, female, child = false) {
  return "පින්වත් " + String(name || "").trim() + " " + pirithHonorific(female, child) + ",";
}

export function buildPirithCaption(name, female, child = false) {
  return [
    PIRITH_TITLE,
    buildPirithGreeting(name, female, child),
    PIRITH_PARAGRAPH_ONE,
    PIRITH_PARAGRAPH_TWO,
    PIRITH_INSTRUCTION,
    PIRITH_THANKS,
    PIRITH_URL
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

function drawLotus(ctx, cx, cy, radius, petalColor, centerColor) {
  ctx.save();
  ctx.translate(cx, cy);
  for (let i = 0; i < 12; i += 1) {
    ctx.save();
    ctx.rotate((Math.PI * 2 * i) / 12);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(-radius * 0.58, -radius * 0.34, -radius * 0.3, -radius, 0, -radius * 1.18);
    ctx.bezierCurveTo(radius * 0.3, -radius, radius * 0.58, -radius * 0.34, 0, 0);
    ctx.closePath();
    ctx.fillStyle = i % 2 === 0 ? petalColor : centerColor;
    ctx.globalAlpha = i % 2 === 0 ? 0.94 : 0.55;
    ctx.fill();
    ctx.restore();
  }
  ctx.globalAlpha = 1;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.24, 0, Math.PI * 2);
  ctx.fillStyle = centerColor;
  ctx.fill();
  ctx.restore();
}

function drawWheel(ctx, cx, cy, radius, color) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = color;
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 2.2;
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
  ctx.arc(0, 0, radius * 0.11, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

function wrapLines(ctx, text, maxWidth) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const linesOut = [];
  let line = "";
  for (const word of words) {
    const next = line ? line + " " + word : word;
    if (ctx.measureText(next).width <= maxWidth || !line) {
      line = next;
    } else {
      linesOut.push(line);
      line = word;
    }
  }
  if (line) linesOut.push(line);
  return linesOut;
}

function drawCenteredText(ctx, text, cx, y, font, color) {
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(text, cx, y);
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

function drawCornerFlourish(ctx, x, y, flipX, flipY) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(flipX, flipY);
  ctx.strokeStyle = "rgba(213, 160, 33, 0.86)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, 58);
  ctx.quadraticCurveTo(0, 0, 58, 0);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(18, 58);
  ctx.quadraticCurveTo(18, 18, 58, 18);
  ctx.stroke();
  ctx.fillStyle = "rgba(213, 160, 33, 0.9)";
  ctx.beginPath();
  ctx.arc(27, 27, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function renderPirithPage(name, female, child = false) {
  const canvas = document.createElement("canvas");
  canvas.width = PIRITH_PAGE_WIDTH;
  canvas.height = PIRITH_PAGE_HEIGHT;
  const ctx = canvas.getContext("2d");
  const W = PIRITH_PAGE_WIDTH;
  const H = PIRITH_PAGE_HEIGHT;
  const cx = W / 2;
  const safeName = String(name || "").trim();
  const cream = "#FFF9EE";
  const creamDeep = "#F7EDDA";
  const maroon = "#64121F";
  const maroonDark = "#3E0912";
  const gold = "#D5A021";
  const goldLight = "#F0D184";
  const ink = "#2D1A12";
  const inkSoft = "#6B5044";

  ctx.fillStyle = cream;
  ctx.fillRect(0, 0, W, H);

  const glow = ctx.createRadialGradient(cx, 720, 80, cx, 720, 760);
  glow.addColorStop(0, "rgba(255, 250, 236, 0.92)");
  glow.addColorStop(0.62, "rgba(247, 237, 218, 0.55)");
  glow.addColorStop(1, "rgba(247, 237, 218, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 120, W, H - 120);

  ctx.fillStyle = maroon;
  ctx.fillRect(0, 0, W, 118);
  ctx.fillStyle = maroonDark;
  ctx.fillRect(0, 0, W, 10);
  ctx.fillStyle = gold;
  ctx.fillRect(0, 118, W, 4);
  ctx.fillStyle = goldLight;
  ctx.fillRect(0, 126, W, 1.2);
  ctx.fillStyle = maroon;
  ctx.fillRect(0, H - 66, W, 66);
  ctx.fillStyle = gold;
  ctx.fillRect(0, H - 70, W, 4);

  ctx.strokeStyle = "rgba(100, 18, 31, 0.22)";
  ctx.lineWidth = 2;
  ctx.strokeRect(30, 154, W - 60, H - 246);
  ctx.strokeStyle = "rgba(213, 160, 33, 0.82)";
  ctx.lineWidth = 1.4;
  ctx.strokeRect(40, 164, W - 80, H - 266);
  drawCornerFlourish(ctx, 54, 178, 1, 1);
  drawCornerFlourish(ctx, W - 54, 178, -1, 1);
  drawCornerFlourish(ctx, 54, H - 94, 1, -1);
  drawCornerFlourish(ctx, W - 54, H - 94, -1, -1);

  ctx.save();
  ctx.shadowColor = "rgba(62, 9, 18, 0.18)";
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
  ctx.strokeStyle = "rgba(213, 160, 33, 0.5)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(cx, 188, 73, 0, Math.PI * 2);
  ctx.stroke();
  drawLotus(ctx, cx, 188, 52, maroon, gold);
  drawWheel(ctx, cx, 188, 35, goldLight);

  drawCenteredText(ctx, PIRITH_TITLE, cx, 344,
    "700 67px \"Noto Serif Sinhala\", serif", maroonDark);
  drawCenteredText(ctx, "පිරිත් ශ්‍රවණය · සිත් සැනසුම · තෙරුවන් සරණයි", cx, 398,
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

  drawCenteredText(ctx, buildPirithGreeting(safeName, female, child), cx, 500,
    "700 38px \"Noto Serif Sinhala\", serif", maroon);

  const bodyX = 140;
  const bodyWidth = W - bodyX * 2;
  let bodySize = 33;
  let one = layoutParagraph(ctx, PIRITH_PARAGRAPH_ONE, bodySize, bodyWidth);
  let two = layoutParagraph(ctx, PIRITH_PARAGRAPH_TWO, bodySize, bodyWidth);
  let instruction = layoutParagraph(ctx, PIRITH_INSTRUCTION, bodySize, bodyWidth - 40);
  const blockGap = 34;
  const available = BUTTON.top - 552 - 42;
  while (bodySize > 25 && one.height + two.height + instruction.height + blockGap * 2 > available) {
    bodySize -= 1;
    one = layoutParagraph(ctx, PIRITH_PARAGRAPH_ONE, bodySize, bodyWidth);
    two = layoutParagraph(ctx, PIRITH_PARAGRAPH_TWO, bodySize, bodyWidth);
    instruction = layoutParagraph(ctx, PIRITH_INSTRUCTION, bodySize, bodyWidth - 40);
  }
  let y = 548;
  drawParagraph(ctx, one, cx, y, ink);
  y += one.height + blockGap;
  drawParagraph(ctx, two, cx, y, ink);
  y += two.height + blockGap;
  drawParagraph(ctx, instruction, cx, y, maroon);

  const button = BUTTON;
  const buttonWidth = button.right - button.left;
  const buttonHeight = button.bottom - button.top;
  ctx.save();
  ctx.shadowColor = "rgba(62, 9, 18, 0.24)";
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 10;
  const buttonGradient = ctx.createLinearGradient(button.left, button.top, button.right, button.bottom);
  buttonGradient.addColorStop(0, maroonDark);
  buttonGradient.addColorStop(0.55, maroon);
  buttonGradient.addColorStop(1, "#7A1C2A");
  ctx.fillStyle = buttonGradient;
  roundRect(ctx, button.left, button.top, buttonWidth, buttonHeight, 26);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = goldLight;
  ctx.lineWidth = 3;
  roundRect(ctx, button.left + 5, button.top + 5, buttonWidth - 10, buttonHeight - 10, 22);
  ctx.stroke();
  drawCenteredText(ctx, "පිරිත් පියස වෙත පිවිසෙන්න  ›", cx, button.top + 76,
    "700 35px \"Noto Serif Sinhala\", serif", "#FFF9EE");
  drawCenteredText(ctx, PIRITH_URL, cx, button.bottom + 52,
    "400 23px \"Noto Serif Sinhala\", serif", maroon);

  drawCenteredText(ctx, PIRITH_THANKS, cx, 1516,
    "700 33px \"Noto Serif Sinhala\", serif", maroonDark);
  drawCenteredText(ctx, "සාධු! සාධු!! සාධු!!!", cx, 1570,
    "400 24px \"Noto Serif Sinhala\", serif", inkSoft);
  drawCenteredText(ctx, "පුණ්‍යානුමෝදනා පත · පිරිත් පියස", cx, H - 28,
    "400 19px \"Noto Serif Sinhala\", serif", goldLight);
  return canvas;
}

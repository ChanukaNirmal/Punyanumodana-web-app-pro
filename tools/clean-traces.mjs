/** Strip the temporary debug markers added while diagnosing the flow. */
import { readFileSync, writeFileSync } from "node:fs";

const edit = (path, pairs) => {
  let text = readFileSync(path, "utf8");
  for (const [from, to] of pairs) {
    if (!text.includes(from)) {
      console.log("skip (not found):", path, from.slice(0, 60).replace(/\n/g, "\\n"));
      continue;
    }
    text = text.split(from).join(to);
  }
  writeFileSync(path, text, "utf8");
};

edit("js/app.js", [
  ['  window.__pnmHooked = "static";\n', ""],
  ['    window.__pnmPicked = (window.__pnmPicked || 0) + 1;\n', ""],
  [
    `async function loadSheetFromSource(source) {
  const image = await loadImageElement(source);
  window.__pnmSteps += "img ";
  if (!image.naturalWidth) throw new Error("රූපය හිස්ය.");
  const raw = rasterizeTemplate(image, false);
  window.__pnmSteps += "raster ";
  const found = detectPlaceholder(raw);
  window.__pnmSteps += "detect ";
  const composed = composeTemplate(raw, found);
  window.__pnmSteps += "compose:" + composed.canvas.width + "x" + composed.canvas.height + " ";
  const canvas = composed.canvas;
  const blob = await canvasToBlob(canvas, "image/jpeg", 0.94);
  window.__pnmSteps += "blob:" + (blob ? blob.size : "null") + " ";`,
    `async function loadSheetFromSource(source) {
  const image = await loadImageElement(source);
  if (!image.naturalWidth) throw new Error("රූපය හිස්ය.");
  const raw = rasterizeTemplate(image, false);
  const found = detectPlaceholder(raw);
  const composed = composeTemplate(raw, found);
  const canvas = composed.canvas;
  const blob = await canvasToBlob(canvas, "image/jpeg", 0.94);`
  ],
  [
    `  try {
    window.__pnmSteps = (window.__pnmSteps || "") + "src ";
    const sheet = await loadSheetFromSource(source);
    window.__pnmSteps += "sheet ";
    await commitSheet(sheet);
    window.__pnmSteps += "commit ";
    showToast("ChatGPT පත පෙරදසුනට එකතු විය.");
    return sheet;
  } catch (error) {
    window.__pnmError = (error && error.stack) || String(error);
    const message = error.message || "පත ගැනීමට නොහැක.";
    setDesignStatus(message, "error");
    showToast(message);
    return null;
  } finally {
    window.__pnmSteps = (window.__pnmSteps || "") + "finally ";
    setBusy(false);
  }
}`,
    `  try {
    const sheet = await loadSheetFromSource(source);
    await commitSheet(sheet);
    showToast("ChatGPT පත පෙරදසුනට එකතු විය.");
    return sheet;
  } catch (error) {
    const message = error.message || "පත ගැනීමට නොහැක.";
    setDesignStatus(message, "error");
    showToast(message);
    return null;
  } finally {
    setBusy(false);
  }
}`
  ],
  [
    `  state.sheetBlob = sheet.blob;
  window.__pnmSteps += "save: ";
  const saved = await saveAiTemplate(sheet.blob);
  window.__pnmSteps += "saved(" + saved + ") ";
  if (saved) setTemplateMode("ai");
  window.__pnmSteps += "mode ";
  const titleImage = await loadTitleImage(state.titleVariant);
  window.__pnmSteps += "title ";
  state.titleImage = titleImage;
  state.titleBox = prepareTitleBox(titleImage, getTitleBox());
  writeRegion(state.region);
  window.__pnmSteps += "region ";
  syncStageState();
  await renderTemplatePreview();
  window.__pnmSteps += "preview ";
  showTitleLayer(true);
  window.__pnmSteps += "layer ";
}`,
    `  state.sheetBlob = sheet.blob;
  const saved = await saveAiTemplate(sheet.blob);
  if (saved) setTemplateMode("ai");
  const titleImage = await loadTitleImage(state.titleVariant);
  state.titleImage = titleImage;
  state.titleBox = prepareTitleBox(titleImage, getTitleBox());
  writeRegion(state.region);
  syncStageState();
  await renderTemplatePreview();
  showTitleLayer(true);
}`
  ],
  [
    `  event.preventDefault();
  const mark = (name) => { window.__pnmGen = (window.__pnmGen || "") + name + " "; };
  mark("enter");
  clearFieldErrors();
  mark("cleared");
  $("topicError").hidden = true;
  $("refError").hidden = true;
  const topic = currentTopic();
  mark("topic:" + topic.length);
  const name = $("donorName").value.trim();
  const donation = $("donation").value.trim();
  mark("fields:" + name.length + "/" + donation.length);
  const gender = document.querySelector("input[name=gender]:checked");
  mark("gender:" + Boolean(gender));
  const female = gender ? gender.value === "female" : false;
  const age = document.querySelector("input[name=age]:checked");
  const child = age ? age.value === "child" : false;
  const manual = $("manualParagraph").value.trim();
  mark("manual:" + manual.length);
  window.__pnmDbg = { canGenerate: () => canGenerate(), proceed: () => proceedGenerate({ topic, name, donation, female, child, manual }), state };`,
    `  event.preventDefault();
  clearFieldErrors();
  $("topicError").hidden = true;
  $("refError").hidden = true;
  const topic = currentTopic();
  const name = $("donorName").value.trim();
  const donation = $("donation").value.trim();
  const gender = document.querySelector("input[name=gender]:checked");
  const female = gender ? gender.value === "female" : false;
  const age = document.querySelector("input[name=age]:checked");
  const child = age ? age.value === "child" : false;
  const manual = $("manualParagraph").value.trim();`
  ],
  [
    `  await proceedGenerate({ topic, name, donation, female, child, manual });
  mark("proceeded");
}`,
    `  await proceedGenerate({ topic, name, donation, female, child, manual });
}`
  ],
  [
    `async function proceedGenerate(fields) {
  const mark = (name) => { window.__pnmGen = (window.__pnmGen || "") + name + " "; };
  mark("proceed");
  if (!canGenerate()) {
    mark("noQuota");
    showGenerateError("නොමිලේ පත් " + FREE_GENERATION_LIMIT + " අවසන්. දිගටම පත් සැදීමට ඇප් එක සක්‍රීය කරන්න.");
    refreshUsageUi();
    return;
  }
  mark("quota");`,
    `async function proceedGenerate(fields) {
  if (!canGenerate()) {
    showGenerateError("නොමිලේ පත් " + FREE_GENERATION_LIMIT + " අවසන්. දිගටම පත් සැදීමට ඇප් එක සක්‍රීය කරන්න.");
    refreshUsageUi();
    return;
  }`
  ],
  [
    `  if (!state.sheet) {
    mark("noSheet");
    showGenerateError(`,
    `  if (!state.sheet) {
    showGenerateError(`
  ],
  [
    `  mark("sheet");
  if (!state.region) {
    mark("noRegion");
    showGenerateError("පතේ හිස් තැන හඳුනාගත නොහැක. \\"පෙළ ස්ථානය\\" මගින් අතින් සලකුණු කරන්න.");
    openRegionEditor();
    return;
  }
  mark("region");
  await renderPoster(fields);
  mark("rendered");
}`,
    `  if (!state.region) {
    showGenerateError("පතේ හිස් තැන හඳුනාගත නොහැක. \\"පෙළ ස්ථානය\\" මගින් අතින් සලකුණු කරන්න.");
    openRegionEditor();
    return;
  }
  await renderPoster(fields);
}`
  ],
  [
    `  setBusy(true, "පුණ්‍යානුමෝදනා පත සකසමින්...");
  window.__pnmGen = "start ";
  try {
    await ensureFont();
    window.__pnmGen += "font ";
    await nextPaint();
    window.__pnmGen += "paint ";
    const text = buildReceiptText({ name, donation, female, child, manualParagraph: manual });
    window.__pnmGen += "text ";`,
    `  setBusy(true, "පුණ්‍යානුමෝදනා පත සකසමින්...");
  try {
    await ensureFont();
    await nextPaint();
    const text = buildReceiptText({ name, donation, female, child, manualParagraph: manual });`
  ],
  [`    state.result = rendered;\n    window.__pnmGen += "rendered ";`, "    state.result = rendered;"],
  [
    `  } catch (error) {
    window.__pnmGen += "threw:" + (error && error.message) + " ";
    $("resultView").hidden = true;`,
    `  } catch (error) {
    $("resultView").hidden = true;`
  ]
]);

for (const marker of ["__pnmSteps", "__pnmGen", "__pnmDbg", "__pnmHooked", "__pnmPicked", "__pnmError"]) {
  const text = readFileSync("js/app.js", "utf8");
  if (text.includes(marker)) console.log("LEFT OVER:", marker);
}
console.log("app.js clean");

/* ------------------------------------------------------------------ */
/* Topic + reference photos                                            */
/* ------------------------------------------------------------------ */

function currentTopic() {
  return $("eventTopic").value.replace(/\s+/g, " ").trim();
}

function updateTopicCount() {
  $("topicCount").textContent = $("eventTopic").value.length + " / 160";
}

function onTopicEdited() {
  updateTopicCount();
  $("topicError").hidden = true;
  $("eventTopic").removeAttribute("aria-invalid");
  refreshPromptPreview();
  if (state.sheet) schedulePreviewRender();
}

function onTitlePicked(event) {
  state.titleVariant = TITLE_VARIANTS.some((item) => item.id === event.target.value)
    ? event.target.value
    : "title1";
  setTitleVariant(state.titleVariant);
  // The title is a local overlay, so only the preview has to be repainted.
  applyTitleVariant();
}

function onStylePicked(event) {
  state.styleVariant = event.target.value || "serene";
  setStyleVariant(state.styleVariant);
  refreshPromptPreview();
}

function setReference(slot, image, source, blob) {
  const current = state.refs[slot];
  if (current && current.url && current.url.startsWith("blob:")) URL.revokeObjectURL(current.url);
  state.refs[slot] = { image, url: source, blob: blob || current && current.blob || null };
  const thumb = $(slot + "Thumb");
  if (thumb) {
    const img = document.createElement("img");
    img.alt = "";
    img.src = source;
    thumb.replaceChildren(img);
  }
  const card = document.querySelector(".ref-slot[data-slot=\"" + slot + "\"]");
  if (card) card.classList.add("is-filled");
  const clearBtn = document.querySelector(".ref-clear[data-slot=\"" + slot + "\"]");
  if (clearBtn) clearBtn.hidden = false;
  updatePhotoCount();
}

async function clearReference(slot) {
  const current = state.refs[slot];
  if (current && current.url && current.url.startsWith("blob:")) URL.revokeObjectURL(current.url);
  state.refs[slot] = null;
  const thumb = $(slot + "Thumb");
  if (thumb) {
    const mark = document.createElement("span");
    mark.setAttribute("aria-hidden", "true");
    mark.textContent = "☸";
    thumb.replaceChildren(mark);
  }
  const card = document.querySelector(".ref-slot[data-slot=\"" + slot + "\"]");
  if (card) card.classList.remove("is-filled");
  const clearBtn = document.querySelector(".ref-clear[data-slot=\"" + slot + "\"]");
  if (clearBtn) clearBtn.hidden = true;
  updatePhotoCount();
  refreshPromptPreview();
  await clearReferencePhoto(slot);
}

function updatePhotoCount() {
  const count = REF_SLOTS.filter((slot) => state.refs[slot]).length;
  $("photoCount").textContent = state.refs.primary
    ? count + " / 3 ඡායාරූප"
    : count + " / 2 අවශ්‍ය";
  $("refsCard").classList.toggle("is-ready", Boolean(state.refs.primary));
}

let activeRefSlot = "primary";

function pickReference(slot) {
  activeRefSlot = REF_SLOTS.includes(slot) ? slot : "primary";
  $("refInput").value = "";
  $("refInput").click();
}

async function onReferencePicked(event) {
  const input = event.target;
  const file = input.files && input.files[0];
  if (!file) return;
  if (file.type && !file.type.startsWith("image/")) {
    showToast("කරුණාකර රූප ගොනුවක් තෝරන්න.");
    input.value = "";
    return;
  }
  setBusy(true, "ඡායාරූපය සකසමින්...");
  try {
    const blob = await normalizeReference(file);
    const source = URL.createObjectURL(blob);
    const image = await loadImage(source);
    setReference(activeRefSlot, image, source, blob);
    saveReferencePhoto(activeRefSlot, blob).catch(() => {});
    $("refError").hidden = true;
    $("refsCard").classList.remove("has-error");
    refreshPromptPreview();
    showToast("ඡායාරූපය එක් කරන ලදී.");
  } catch (error) {
    showToast(error.message || "ඡායාරූපය කියවිය නොහැක.");
  } finally {
    input.value = "";
    setBusy(false);
  }
}

/**
 * The badge is drawn into the canvas, so the sweep animation would erase it on
 * the next frame; a plain static overlay keeps the state visible instead.
 */
function setStageBusy(on) {
  $("templateStage").classList.toggle("is-busy", Boolean(on));
}

async function normalizeReference(file) {
  const image = await imageFromFile(file);
  const width = image.naturalWidth || image.width;
  const height = image.naturalHeight || image.height;
  const longest = Math.max(width, height);
  if (longest <= 2000 && file.size <= 3.5 * 1024 * 1024) {
    return file;
  }
  const scale = Math.min(1, 2000 / longest);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvasToBlob(canvas, "image/jpeg", 0.9);
}

async function restoreReferences() {
  for (const slot of REF_SLOTS) {
    const blob = await loadReferencePhoto(slot);
    if (!blob) continue;
    try {
      const source = URL.createObjectURL(blob);
      const image = await loadImage(source);
      setReference(slot, image, source, blob);
    } catch (error) {
      // A broken entry is simply treated as empty.
    }
  }
  updatePhotoCount();
}

/* ------------------------------------------------------------------ */
/* The prompt that is sent to ChatGPT                                  */
/* ------------------------------------------------------------------ */

function currentEventDate() {
  const field = $("eventDate");
  return field ? field.value : "";
}

function currentPrompt() {
  return buildPrompt({ eventDate: currentEventDate() });
}

function refreshPromptPreview() {
  const prompt = currentPrompt();
  $("promptPreview").textContent = prompt;
  const photos = REF_SLOTS.filter((slot) => state.refs[slot]).length;
  $("promptMeta").textContent = prompt.length + " අකුරු · ඡායාරූප " + photos;
  const dateHint = $("eventDateHint");
  if (dateHint) {
    dateHint.textContent = currentEventDate()
      ? "මෙම දිනය ChatGPT prompt එකට වෙනම පේළියක් ලෙස එකතු වේ."
      : "දිනයක් දුන්නොත් එය directory පතේ ඉංග්‍රීසි අංක ලෙස දිස්වන ආකාරයට prompt එකට එකතු වේ.";
  }
}

async function copyPrompt() {
  const prompt = currentPrompt();
  await copyText(prompt, "ChatGPT prompt එක copy කරන ලදී. ChatGPT එකේ paste කරන්න.");
}

function openChatGptPrompt() {
  const prompt = currentPrompt();
  saveChatRequest({
    prompt,
    eventDate: currentEventDate(),
    images: REF_SLOTS.filter((slot) => state.refs[slot]),
    browser: navigator.userAgent
  });
  if (!openChatGpt(prompt)) {
    copyPrompt();
    showToast("ChatGPT විවෘත කළ නොහැක. Prompt එක copy කළා; ChatGPT එකේ paste කරන්න.");
    return;
  }
  setDesignStatus("ChatGPT විවෘත විය. එහි prompt එක paste කර, ඡායාරූප 3 ද අමුණන්න. පත සාදාගත් පසු මෙම app එකට ආපසු එන්න.", "info");
}

/* ------------------------------------------------------------------ */
/* ChatGPT template (the whole sheet is made by ChatGPT)               */
/* ------------------------------------------------------------------ */

/**
 * Hand the brief and the photos to the ChatGPT app, then take the sheet it
 * paints straight into the preview. The bridge is optional: when it is not
 * available the exact prompt is kept locally and the screenshot can be
 * pasted/uploaded, which produces the same sheet.
 */
async function designTemplate() {
  if (state.designing) return null;
  const topic = currentTopic();
  const name = $("donorName").value.trim();
  const donation = $("donation").value.trim();
  let valid = true;
  if (!topic) {
    setFieldError("eventTopic", "topicError", "පින්කම / ඉදිකිරීමේ මාතෘකාව ඇතුළත් කරන්න.");
    valid = false;
  }
  if (!name) {
    setFieldError("donorName", "nameError", "දායකයාගේ නම ඇතුළත් කරන්න.");
    valid = false;
  }
  if (!donation) {
    setFieldError("donation", "donationError", "දායකත්වය ඇතුළත් කරන්න.");
    valid = false;
  }
  if (!state.refs.primary) {
    $("refError").textContent = "පින්කමට / ඉදිකිරීමට අදාළ ඡායාරූපයක් (2 වැනි කොටුව) අවශ්‍යයි.";
    $("refError").hidden = false;
    $("refsCard").classList.add("has-error");
    valid = false;
  }
  if (!valid) {
    const target = !topic ? $("eventTopic") : !name ? $("donorName") : !donation ? $("donation") : $("refsCard");
    target.scrollIntoView({ behavior: "smooth", block: "center" });
    const focusTarget = $("topicError").hidden ? ($("nameError").hidden ? ($("donationError").hidden ? null : $("donation")) : $("donorName")) : $("eventTopic");
    if (focusTarget) focusTarget.focus({ preventScroll: true });
    return null;
  }

  const prompt = currentPrompt();
  saveChatRequest({
    prompt,
    eventDate: currentEventDate(),
    images: REF_SLOTS.filter((slot) => state.refs[slot]),
    browser: navigator.userAgent
  });
  setDesignBusy(true);
  state.designing = true;
  const controller = new AbortController();
  state.designAbort = controller;
  try {
    setDesignStatus("ඡායාරූප ChatGPT ට යවමින්...", "info");
    const result = await runChatGptInbox({
      prompt,
      files: referenceFiles(),
      signal: controller.signal,
      onStatus: (status) => {
        if (status.phase === "waiting") {
          setDesignStatus("ChatGPT පත සාදමින්... " + chatPhaseLabel(status), "info");
        } else {
          setDesignStatus(chatPhaseLabel(status), "info");
        }
      }
    });
    setDesignStatus("ChatGPT පත ලැබුණි. පෙරදසුනට එකතු කරමින්...", "info");
    await applyGeneratedTemplate(result.dataUrl);
    setDesignStatus("ChatGPT පත සාදන ලදී. title එක අවශ්‍ය තැනට ඇදගෙන ලොකු/කුඩා කරන්න.", "done");
    showToast("ChatGPT පත සාදන ලදී.");
    return state.sheet;
  } catch (error) {
    if (error && error.name === "AbortError") {
      setDesignStatus("පත සෑදීම නතර කරන ලදී.", "info");
      return null;
    }
    // Any bridge failure stops at the same place: the brief is already saved so
    // the user can finish the sheet in ChatGPT and paste the screenshot.
    saveChatRequest({
      prompt,
      eventDate: currentEventDate(),
      images: REF_SLOTS.filter((slot) => state.refs[slot]),
      browser: navigator.userAgent
    });
    setDesignStatus(designErrorText(error), "error");
    return null;
  } finally {
    state.designing = false;
    state.designAbort = null;
    setDesignBusy(false);
  }
}

function referenceFiles() {
  return REF_SLOTS
    .map((slot) => state.refs[slot] && state.refs[slot].blob)
    .filter(Boolean)
    .map((blob, index) => new File([blob], "reference-" + (index + 1) + ".jpg", { type: blob.type || "image/jpeg" }));
}

function chatPhaseLabel(status) {
  switch (status.phase) {
    case "connect":
      return "ChatGPT app එක සම්බන්ධ කරමින්...";
    case "tab":
      return "ChatGPT විවෘත වන තුරු බලා සිටී...";
    case "compose":
      return "ChatGPT විවෘත කරමින්...";
    case "typing":
      return status.attached && status.attached.length
        ? "ඡායාරූප " + status.attached.length + "ක් අමුණා, prompt එක ලියමින්..."
        : "prompt එක ChatGPT box එකට ලියමින්...";
    case "waiting": {
      const seconds = Math.max(0, Math.round((status.elapsed || 0) / 1000));
      return seconds > 2 ? "ChatGPT පත සාදමින්... " + seconds + "s" : "ChatGPT පත සාදමින්...";
    }
    default:
      return "ChatGPT සමඟ කටයුතු කරමින්...";
  }
}

function designErrorText(error) {
  if (!error) return "පත සෑදීමේ දෝෂයක්.";
  const reason = error.message || String(error);
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return "අන්තර්ජාලය නොමැත. ChatGPT app එකට යා නොහැක. Prompt එක copy කර ChatGPT app එකේම පත සාදා, screenshot එක paste කරන්න.";
  }
  return reason + " Prompt එක copy කර ChatGPT app එකේම පත සාදා, screenshot එක \"Screenshot paste\" මගින් එක් කළ හැක.";
}

function setDesignStatus(message, kind) {
  const status = $("designStatus");
  status.textContent = message || "";
  status.className = "design-status" + (kind ? " is-" + kind : "");
}

function setDesignBusy(on) {
  $("designBtn").disabled = Boolean(on);
  $("designBtn").classList.toggle("is-working", Boolean(on));
  $("designBtnText").textContent = on ? "ChatGPT පත සාදමින්..." : "ChatGPT එකෙන් පත සාදන්න";
  setStageBusy(on);
  if (on) setDesignStatus("", "info");
}

function loadImageElement(dataUrl) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("ChatGPT ලබා දුන් රූපය කියවිය නොහැක."));
    image.src = dataUrl;
  });
}

/** Lay the new artwork out and find the empty panel the blessing goes into. */
async function loadSheetFromSource(source) {
  const image = await loadImageElement(source);
  if (!image.naturalWidth) throw new Error("රූපය හිස්ය.");
  const raw = rasterizeTemplate(image, false);
  const found = detectPlaceholder(raw);
  const composed = composeTemplate(raw, found);
  const canvas = composed.canvas;
  const blob = await canvasToBlob(canvas, "image/jpeg", 0.94);
  return {
    canvas,
    region: normalizeRegion(composed.region),
    align: composed.band > 0 || found.found ? "heading" : "middle",
    detected: Boolean(found && found.found),
    found: canvas,
    blob
  };
}

async function applyGeneratedTemplate(source) {
  setBusy(true, "ChatGPT පත මෙම app එකට ගනිමින්...");
  try {
    const sheet = await loadSheetFromSource(source);
    await commitSheet(sheet);
    showToast("ChatGPT පත පෙරදසුනට එකතු විය.");
    return sheet;
  } catch (error) {
    const message = error.message || "පතා ගැනීමට නොහැක.";
    setDesignStatus(message, "error");
    showToast(message);
    return null;
  } finally {
    setBusy(false);
  }
}

async function commitSheet(sheet) {
  state.sheet = sheet.canvas;
  state.composed = sheet.canvas;
  state.region = sheet.region;
  state.align = sheet.align;
  state.isCustom = false;
  state.isAi = true;
  state.sheetBlob = sheet.blob;
  const saved = await saveAiTemplate(sheet.blob);
  if (saved) setTemplateMode("ai");
  const titleImage = await loadTitleImage(state.titleVariant);
  state.titleImage = titleImage;
  state.titleBox = prepareTitleBox(titleImage, getTitleBox());
  writeRegion(state.region);
  $("templateStage").classList.add("has-sheet");
  await renderTemplatePreview();
  showTitleLayer(true);
}

async function loadAiSheetFromStore() {
  let blob = null;
  try {
    blob = await loadAiTemplate();
  } catch (error) {
    return false;
  }
  if (!blob) return false;
  try {
    const source = URL.createObjectURL(blob);
    const image = await loadImage(source);
    URL.revokeObjectURL(source);
    const saved = state.region || readRegion();
    state.sheet = rasterizeTemplate(image, false);
    state.composed = state.sheet;
    state.region = normalizeRegion(saved);
    state.align = state.region.top > 0.16 ? "heading" : "middle";
    const titleImage = await loadTitleImage(state.titleVariant);
    state.titleImage = titleImage;
    state.titleBox = prepareTitleBox(titleImage, getTitleBox());
    state.isAi = true;
    $("templateStage").classList.add("has-sheet");
    return true;
  } catch (error) {
    return false;
  }
}

async function onTemplatePicked(event) {
  const input = event.target;
  const file = input.files && input.files[0];
  if (!file) return;
  if (file.type && !file.type.startsWith("image/")) {
    showToast("කරුණාකර රූප ගොනුවක් තෝරන්න.");
    input.value = "";
    return;
  }
  try {
    const source = await readAsDataUrl(file);
    await applyGeneratedTemplate(source);
  } finally {
    input.value = "";
  }
}

function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("ගොනුව කියවිය නොහැක."));
    reader.readAsDataURL(file);
  });
}

/** Take the ChatGPT screenshot straight from the clipboard. */
async function pasteTemplate() {
  setBusy(true, "Clipboard එක බලමින්...");
  const types = [];
  try {
    if (navigator.clipboard && navigator.clipboard.read) {
      for (const item of await navigator.clipboard.read()) {
        const type = item.types.find((value) => value.startsWith("image/"));
        if (!type) continue;
        const blob = await item.getType(type);
        if (blob) types.push(blob);
      }
    }
  } catch (error) {
    // Fall through to the paste event handler below.
  }
  setBusy(false);
  if (!types.length) {
    showToast("Clipboard එකේ රූපයක් නැත, හෝ අවසරය නැත. Side panel එකේ ඇති පෙට්ටියට screenshot එක paste කරන්න.");
    openPasteBox();
    return;
  }
  const source = await readAsDataUrl(types[0]);
  await applyGeneratedTemplate(source);
}

/** A large box that accepts a Ctrl/⌘+V paste of the ChatGPT screenshot. */
function openPasteBox() {
  const html = [
    "<p class=\"eyebrow\">ChatGPT පත</p>",
    "<h2>Screenshot එක paste කරන්න</h2>",
    "<p class=\"modal-lede\">ChatGPT එකේ සාදාගත් පත screenshot කරගෙන, මෙම කොටුවේ ඇතුළත paste කරන්න. පසුව app එක හිස් තැන ස්වයංක්‍රීයව හඳුනාගනී.</p>",
    "<div id=\"pasteDrop\" class=\"paste-drop\" tabindex=\"0\">",
    "<span aria-hidden=\"true\">⇩</span>",
    "<p>මෙතන Ctrl + V (හෝ ⌘ + V) ඔබන්න</p>",
    "<small>රූපයක් තිබෙනාවද? එසේ නම් පහළ බොත්තමෙන් ගොනුවක් තෝරන්න.</small>",
    "</div>",
    "<div class=\"modal-actions\"><button class=\"btn btn-quiet\" data-close>වසන්න</button>",
    "<button class=\"btn btn-primary\" id=\"pastePickBtn\">ගොනුවක් තෝරන්න</button></div>"
  ].join("");
  const modal = openModal(html, { wide: true });
  const drop = $("pasteDrop");
  const use = async (blob) => {
    modal.close();
    if (!blob) return;
    const source = await readAsDataUrl(blob);
    await applyGeneratedTemplate(source);
  };
  const onPaste = (event) => {
    const items = event.clipboardData ? event.clipboardData.items : [];
    for (const item of items) {
      if (item.kind === "file" && item.type.startsWith("image/")) {
        event.preventDefault();
        use(item.getAsFile());
        return;
      }
    }
  };
  const onDrop = (event) => {
    event.preventDefault();
    drop.classList.remove("is-over");
    const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
    if (file) use(file);
  };
  drop.addEventListener("paste", onPaste);
  drop.addEventListener("dragover", (event) => {
    event.preventDefault();
    drop.classList.add("is-over");
  });
  drop.addEventListener("dragleave", () => drop.classList.remove("is-over"));
  drop.addEventListener("drop", onDrop);
  document.addEventListener("paste", onPaste);
  $("pastePickBtn").addEventListener("click", () => $("templateInput").click());
  window.setTimeout(() => drop.focus({ preventScroll: true }), 60);
}

async function resetTemplate() {
  await clearAiTemplate();
  state.sheet = null;
  state.composed = null;
  state.sheetBlob = null;
  state.isAi = false;
  state.titleImage = null;
  setTemplateMode("builtin");
  $("templateStage").classList.remove("has-sheet");
  showTitleLayer(false);
  renderTemplatePreview();
  showToast("ChatGPT පත ඉවත් කරන ලදී. නැවත සාදන්න.");
}

/* ------------------------------------------------------------------ */
/* Preview: the ChatGPT sheet + the draggable title                    */
/* ------------------------------------------------------------------ */

let previewRenderToken = 0;
let previewTimer = 0;

function schedulePreviewRender() {
  window.clearTimeout(previewTimer);
  previewTimer = window.setTimeout(() => {
    renderTemplatePreview();
  }, 160);
}

async function loadTemplate() {
  try {
    if (await loadAiSheetFromStore()) await renderTemplatePreview();
  } catch (error) {
    state.sheet = null;
  }
}

async function renderTemplatePreview() {
  const canvas = $("templatePreview");
  const token = ++previewRenderToken;
  if (!state.sheet) {
    canvas.width = 600;
    canvas.height = Math.round(600 / SHEET_ASPECT);
    canvas.getContext("2d").clearRect(0, 0, canvas.width, canvas.height);
    $("templateStage").classList.remove("has-sheet");
    showTitleLayer(false);
    updateTemplateMeta();
    return;
  }
  await ensureFont();
  $("templateStage").classList.add("has-sheet");
  const preview = previewCanvas(state.sheet, 900);
  if (token !== previewRenderToken) return;
  canvas.width = preview.width;
  canvas.height = preview.height;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(preview, 0, 0);
  // The topic heading is painted at the top of the empty panel, so the user can
  // see where the blessing will start before the text is generated.
  const topic = currentTopic();
  if (topic) {
    paintAiTopic(ctx, state.region, topic, {
      width: canvas.width,
      height: canvas.height,
      align: state.align === "middle" ? "middle" : "top",
      backdrop: state.align === "middle"
    });
  }
  if (state.titleImage && state.titleBox) {
    bakeTitle(ctx, state.titleImage, state.titleBox, canvas.width, canvas.height, { outline: true });
  }
  positionTitleLayer();
  updateTemplateMeta();
  if (state.result) markResultStale();
}

function positionTitleLayer() {
  if (!state.sheet || !state.titleBox) {
    showTitleLayer(false);
    return;
  }
  chooseTitleBoxSize();
  const box = $("titleBox");
  const stage = $("templateStage");
  const canvas = $("templatePreview");
  const stageRect = stage.getBoundingClientRect();
  const canvasRect = canvas.getBoundingClientRect();
  if (!stageRect.width) return;
  const left = canvasRect.left - stageRect.left;
  const top = canvasRect.top - stageRect.top;
  box.style.left = (left + state.titleBox.x * canvasRect.width) + "px";
  box.style.top = (top + state.titleBox.y * canvasRect.height) + "px";
  box.style.width = (state.titleBox.w * canvasRect.width) + "px";
  box.style.transform = "rotate(" + (Number(state.titleBox.rotation) || 0) + "deg)";
  box.style.transformOrigin = "0 0";
}

/**
 * The preview shows the sheet itself; the embedded element gets the artwork
 * scaled to the same box the canvas drew.
 */
function chooseTitleBoxSize() {
  const box = $("titleBox");
  if (box && state.titleBox) {
    box.style.transformOrigin = "0 0";
    box.style.aspectRatio = String(1 / (state.titleBox.aspect || (319 / 1331)));
  }
}

function showTitleLayer(visible) {
  const layer = $("titleLayer");
  if (!layer) return;
  layer.hidden = !visible;
  if (!visible) return;
  applyTitleVariant();
  positionTitleLayer();
}

async function applyTitleVariant() {
  const image = await loadTitleImage(state.titleVariant);
  state.titleImage = image;
  if (!state.sheet) return;
  state.titleBox = prepareTitleBox(image, state.titleBox || getTitleBox());
  const thumb = $("titleBoxImage");
  if (thumb) thumb.src = TITLE_VARIANTS.find((item) => item.id === state.titleVariant).src;
  await renderTemplatePreview();
}

let titleBinding = null;

function bindTitleStage() {
  const box = $("titleBox");
  if (!box) return;
  const stage = $("templateStage");
  const canvas = $("templatePreview");
  titleBinding = bindTitleInteractions(box, { element: box }, {
    getBox: () => state.titleBox,
    stageAspect: () => {
      const rect = canvas.getBoundingClientRect();
      return rect.width ? rect.height / rect.width : 1;
    },
    commit: (next) => {
      state.titleBox = prepareTitleBox(state.titleImage, next);
      positionTitleLayer();
      drawPreviewTitleOnly();
    }
  });
  let commitTimer = 0;
  window.addEventListener("pointerup", () => {
    if (!state.titleBox) return;
    const saved = normalizeTitleBox(state.titleBox);
    if (!saved) return;
    setTitleBox(saved);
    window.clearTimeout(commitTimer);
    commitTimer = window.setTimeout(() => renderTemplatePreview(), 120);
  });
  $("rotateLeftBtn").addEventListener("click", () => {
    titleBinding.rotate(-3);
    afterTitleChange();
  });
  $("rotateRightBtn").addEventListener("click", () => {
    titleBinding.rotate(3);
    afterTitleChange();
  });
  $("resetTitleBtn").addEventListener("click", () => {
    state.titleBox = prepareTitleBox(state.titleImage, defaultTitleBox());
    setTitleBox(normalizeTitleBox(state.titleBox));
    afterTitleChange();
  });
  window.addEventListener("resize", () => {
    positionTitleLayer();
  });
  void stage;
  void canvas;
}

function afterTitleChange() {
  positionTitleLayer();
  renderTemplatePreview();
}

/** Re-draw the preview with the current title without re-painting the heading. */
function drawPreviewTitleOnly() {
  const canvas = $("templatePreview");
  if (!canvas || !state.sheet) return;
  const base = previewCanvas(state.sheet, 900);
  canvas.width = base.width;
  canvas.height = base.height;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(base, 0, 0);
  const topic = currentTopic();
  if (topic) {
    paintAiTopic(ctx, state.region, topic, {
      width: canvas.width,
      height: canvas.height,
      align: state.align === "middle" ? "middle" : "top",
      backdrop: state.align === "middle"
    });
  }
  if (state.titleImage && state.titleBox) {
    bakeTitle(ctx, state.titleImage, state.titleBox, canvas.width, canvas.height, { outline: true });
  }
}

function updateRegionOverlay() {
  const overlay = $("regionOverlay");
  if (!overlay) return;
  const region = normalizeRegion(state.region || DEFAULT_REGION);
  overlay.style.left = (region.left * 100) + "%";
  overlay.style.top = (region.top * 100) + "%";
  overlay.style.width = ((region.right - region.left) * 100) + "%";
  overlay.style.height = ((region.bottom - region.top) * 100) + "%";
  overlay.classList.toggle("is-tight", region.right - region.left < 0.35);
}

function updateTemplateMeta() {
  if (!state.sheet) {
    $("templateName").textContent = "පතක් නැත";
    $("templateSize").textContent = "";
    $("titleMeta").textContent = "";
    return;
  }
  $("templateName").textContent = "ChatGPT පත";
  $("templateSize").textContent = state.sheet.width + " × " + state.sheet.height + " px";
  const box = state.titleBox;
  const target = TITLE_VARIANTS.find((item) => item.id === state.titleVariant);
  $("titleMeta").textContent = target
    ? target.id + " · title " + Math.round((box ? box.w : 0) * 100) + "% විස්තාරය"
    : "";
}

function markResultStale() {
  state.result = null;
  state.pngBlob = null;
  state.pdfBlob = null;
  $("resultView").hidden = true;
}

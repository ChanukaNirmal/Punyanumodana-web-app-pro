/** Draggable / zoomable donor photo cropper used before a photo is added. */

const MAX_CROP_WIDTH = 1000;

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function openPhotoCropper(image, aspect, onApply) {
  const ratio = clamp(Number(aspect) || 1, 0.5, 2.4);
  const sourceWidth = image.naturalWidth || image.width;
  const sourceHeight = image.naturalHeight || image.height;
  if (!sourceWidth || !sourceHeight) {
    throw new Error("රූපයේ මානයන් නොමැත");
  }

  const backdrop = document.createElement("div");
  backdrop.className = "modal-backdrop crop-backdrop is-visible";
  const panel = document.createElement("div");
  panel.className = "modal-panel crop-panel";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-modal", "true");
  panel.innerHTML = [
    "<button type=\"button\" class=\"modal-close\" aria-label=\"වසන්න\">&times;</button>",
    "<p class=\"eyebrow\">ඡායාරූපය</p>",
    "<h2>ඡායාරූපය කපන්න</h2>",
    "<p class=\"modal-lede\">ඇඟිල්ලෙන් අදිමින් ඡායාරූපය ලස්සනට තබන්න. Zoom slider එකෙන් ලොකු කරන්න. මෙහි පෙනෙන කොටස පමණක් පතට යොදනු ඇත.</p>",
    "<div class=\"crop-stage\"><canvas id=\"cropCanvas\" aria-label=\"ඡායාරූප කැපීමේ පෙරදසුන\"></canvas></div>",
    "<div class=\"crop-controls\"><label for=\"cropZoom\">Zoom</label>",
    "<input id=\"cropZoom\" type=\"range\" min=\"1\" max=\"4\" step=\"0.01\" value=\"1\">",
    "<span id=\"cropZoomValue\">1.0×</span></div>",
    "<p class=\"hint\">ඉඟි: ඡායාරූපයේ මුහුණ මැදට ගෙන එන්න. පසුව <b>කපන්න</b> ඔබා නැවත සකසා ගත හැක.</p>",
    "<div class=\"modal-actions\"><button class=\"btn btn-quiet\" type=\"button\" data-cancel>අවලංගු</button>",
    "<button class=\"btn btn-primary\" id=\"cropApplyBtn\" type=\"button\">මෙම කොටස යොදන්න</button></div>"
  ].join("");
  backdrop.appendChild(panel);
  document.body.appendChild(backdrop);
  document.body.classList.add("modal-open");

  const canvas = panel.querySelector("#cropCanvas");
  const stage = panel.querySelector(".crop-stage");
  const zoomInput = panel.querySelector("#cropZoom");
  const zoomLabel = panel.querySelector("#cropZoomValue");
  const ctx = canvas.getContext("2d");
  const width = 720;
  const height = Math.max(1, Math.round(width / ratio));
  canvas.width = width;
  canvas.height = height;
  stage.style.aspectRatio = width + " / " + height;

  let zoom = 1;
  let offsetX = 0;
  let offsetY = 0;
  let drag = null;

  const coverScale = Math.max(width / sourceWidth, height / sourceHeight);
  const drawScale = () => coverScale * zoom;
  const limitX = () => Math.max(0, (sourceWidth * drawScale() - width) / 2);
  const limitY = () => Math.max(0, (sourceHeight * drawScale() - height) / 2);
  const clampOffsets = () => {
    offsetX = clamp(offsetX, -limitX(), limitX());
    offsetY = clamp(offsetY, -limitY(), limitY());
  };

  const paint = () => {
    clampOffsets();
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = "#1b1110";
    ctx.fillRect(0, 0, width, height);
    const scale = drawScale();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(
      image,
      (width - sourceWidth * scale) / 2 + offsetX,
      (height - sourceHeight * scale) / 2 + offsetY,
      sourceWidth * scale,
      sourceHeight * scale
    );
    ctx.strokeStyle = "rgba(244, 213, 122, 0.75)";
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, width - 2, height - 2);
  };

  const close = () => {
    document.removeEventListener("keydown", onKey);
    backdrop.remove();
    if (!document.querySelector(".modal-backdrop")) {
      document.body.classList.remove("modal-open");
    }
  };
  const onKey = (event) => {
    if (event.key === "Escape") close();
  };

  zoomInput.addEventListener("input", () => {
    zoom = Number(zoomInput.value) || 1;
    zoomLabel.textContent = zoom.toFixed(1) + "×";
    paint();
  });

  canvas.addEventListener("pointerdown", (event) => {
    if (event.button != null && event.button !== 0) return;
    drag = { x: event.clientX, y: event.clientY, startX: offsetX, startY: offsetY };
    canvas.setPointerCapture(event.pointerId);
    event.preventDefault();
  });
  canvas.addEventListener("pointermove", (event) => {
    if (!drag) return;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    offsetX = drag.startX + (event.clientX - drag.x) * (width / rect.width);
    offsetY = drag.startY + (event.clientY - drag.y) * (height / rect.height);
    paint();
  });
  const endDrag = (event) => {
    if (!drag) return;
    drag = null;
    try { canvas.releasePointerCapture(event.pointerId); } catch (error) { /* already released */ }
  };
  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", endDrag);
  canvas.addEventListener("wheel", (event) => {
    event.preventDefault();
    zoom = clamp(zoom + (event.deltaY < 0 ? 0.12 : -0.12), 1, 4);
    zoomInput.value = String(zoom);
    zoomLabel.textContent = zoom.toFixed(1) + "×";
    paint();
  }, { passive: false });

  panel.querySelector(".modal-close").addEventListener("click", close);
  panel.querySelector("[data-cancel]").addEventListener("click", close);
  backdrop.addEventListener("click", (event) => {
    if (event.target === backdrop) close();
  });
  document.addEventListener("keydown", onKey);

  panel.querySelector("#cropApplyBtn").addEventListener("click", () => {
    const outWidth = Math.min(MAX_CROP_WIDTH, Math.max(480, Math.round(sourceWidth)));
    const outHeight = Math.max(1, Math.round(outWidth / ratio));
    const output = document.createElement("canvas");
    output.width = outWidth;
    output.height = outHeight;
    const outCtx = output.getContext("2d");
    outCtx.imageSmoothingEnabled = true;
    outCtx.imageSmoothingQuality = "high";
    const fx = outWidth / width;
    const scale = drawScale() * fx;
    outCtx.fillStyle = "#FFF9EE";
    outCtx.fillRect(0, 0, outWidth, outHeight);
    outCtx.drawImage(
      image,
      (outWidth - sourceWidth * scale) / 2 + offsetX * fx,
      (outHeight - sourceHeight * scale) / 2 + offsetY * fx,
      sourceWidth * scale,
      sourceHeight * scale
    );
    close();
    onApply(output);
  });

  paint();
  window.setTimeout(() => panel.focus({ preventScroll: true }), 30);
  return { close, canvas, panel };
}


/** Distance (in pixels) from a pale pixel to the nearest non-pale pixel, capped. */
function dirtMap(pale, width, height, radius) {
  const dirt = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = y * width + x;
      if (!pale[index]) continue;
      let hit = 0;
      for (let dy = -radius; dy <= radius && !hit; dy += 1) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -radius; dx <= radius; dx += 1) {
          if (!dx && !dy) continue;
          const nx = x + dx;
          if (nx < 0 || nx >= width) {
            hit = 1;
            break;
          }
          if (!pale[ny * width + nx]) {
            hit = 1;
            break;
          }
        }
      }
      dirt[index] = hit;
    }
  }
  return dirt;
}

function dirtInside(dirt, width, rect) {
  let total = 0;
  let inked = 0;
  for (let y = rect.y; y < rect.y + rect.h; y += 1) {
    for (let x = rect.x; x < rect.x + rect.w; x += 1) {
      total += 1;
      if (dirt[y * width + x]) inked += 1;
    }
  }
  return total ? inked / total : 1;
}

/**
 * When no clean rectangle is found, the pale rows are still a fair guide: the
 * widest band of mostly pale rows is the panel the design left empty.
 */
function fallbackRegion(pale, width, height) {
  let top = height;
  let bottom = 0;
  let paleTotal = 0;
  for (let y = 0; y < height; y += 1) {
    let count = 0;
    for (let x = 0; x < width; x += 1) {
      if (pale[y * width + x]) count += 1;
    }
    paleTotal += count;
    if (count > width * 0.4) {
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
  }
  if (bottom - top < height * 0.12 || paleTotal < width * height * 0.2) {
    return { ...DEFAULT_REGION };
  }
  return normalize({
    left: 0.06,
    top: Math.max(0.2, top / height),
    right: 0.94,
    bottom: Math.min(0.97, (bottom + 1) / height)
  });
}

/** 屏幕打样：先铺白墨，再把彩墨叠在纸上。白墨保留少量纸色。 */
export function printChannel(
  paper: number,
  ink: number,
  underlay: boolean,
  whitePaper: number,
) {
  const substrate = underlay ? paper + (whitePaper - paper) * 0.9 : paper;
  return Math.round((substrate * ink) / 255);
}
export function paleArtwork(pixels: Uint8ClampedArray) {
  let visible = 0,
    light = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const a = pixels[i + 3]! / 255;
    visible += a;
    if (Math.min(pixels[i]!, pixels[i + 1]!, pixels[i + 2]!) >= 224) light += a;
  }
  return visible > 0 && light / visible >= 0.005;
}

/** Remove only white connected to the image boundary; keep enclosed white details for the underlay. */
export function removePaperBackground(
  px: Uint8ClampedArray,
  w: number,
  h: number,
) {
  const count = w * h,
    queue = new Uint32Array(count),
    seen = new Uint8Array(count);
  let head = 0,
    tail = 0;
  function enqueue(i: number) {
    if (seen[i]) return;
    seen[i] = 1;
    const n = 4 * i;
    if (px[n + 3] === 0 || Math.min(px[n]!, px[n + 1]!, px[n + 2]!) <= 238)
      return;
    queue[tail++] = i;
  }
  for (let x = 0; x < w; x++) {
    enqueue(x);
    enqueue(count - w + x);
  }
  for (let y = 1; y < h - 1; y++) {
    enqueue(y * w);
    enqueue(y * w + w - 1);
  }
  while (head < tail) {
    const i = queue[head++]!,
      n = i * 4,
      x = i % w;
    const min = Math.min(px[n]!, px[n + 1]!, px[n + 2]!);
    px[n + 3] = Math.round((px[n + 3]! * (255 - min)) / 17);
    if (x > 0) enqueue(i - 1);
    if (x < w - 1) enqueue(i + 1);
    if (i >= w) enqueue(i - w);
    if (i + w < count) enqueue(i + w);
  }
}

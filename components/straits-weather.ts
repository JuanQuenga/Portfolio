// Tileable value noise. The widest octave wraps at the canvas edge so the
// cloud bank can drift continuously without rebuilding noise each frame.
function noiseField(random: () => number) {
  const values = Float32Array.from({ length: 256 * 256 }, random);
  return (x: number, y: number, period: number) => {
    const i = Math.floor(x),
      j = Math.floor(y);
    const u = x - i,
      v = y - j;
    const a = u * u * (3 - 2 * u),
      b = v * v * (3 - 2 * v);
    const left = i % period,
      right = (i + 1) % period;
    const row = (j & 255) * 256,
      next = ((j + 1) & 255) * 256;
    return (
      (1 - b) * (values[row + left] * (1 - a) + values[row + right] * a) +
      b * (values[next + left] * (1 - a) + values[next + right] * a)
    );
  };
}

export function cloudBank(random: () => number) {
  const canvas = document.createElement("canvas");
  const w = (canvas.width = 1024),
    h = (canvas.height = 320);
  const ctx = canvas.getContext("2d")!;
  const pixels = ctx.createImageData(w, h);
  const noise = noiseField(random);
  for (let y = 0; y < h; y++) {
    const altitude = y / h;
    const distance = 1 / (1.15 - altitude);
    for (let x = 0; x < w; x++) {
      let density = 0;
      for (let scale = 4; scale <= 256; scale *= 2) {
        density += (noise((x / w) * scale, distance * scale, scale) - 0.5) * (4 / scale) ** 0.65;
      }
      const i = (y * w + x) * 4;
      const light = altitude ** 4 * Math.max(0, 1 - density * 1.8);
      pixels.data[i] = 24 + 235 * light;
      pixels.data[i + 1] = 38 + 103 * light;
      pixels.data[i + 2] = 83 + 57 * light;
      pixels.data[i + 3] = (density + 0.1) * 400 * Math.min(1, (1 - altitude) * 14, altitude * 6);
    }
  }
  ctx.putImageData(pixels, 0, 0);
  return canvas;
}

export function drawMoon(
  ctx: CanvasRenderingContext2D,
  w: number,
  horizon: number,
  random: () => number,
) {
  const r = Math.min(w * 0.036, horizon * 0.059);
  ctx.save();
  ctx.translate(w * 0.878, horizon * 0.39);
  const halo = ctx.createRadialGradient(0, 0, r, 0, 0, r * 6);
  halo.addColorStop(0, "#b8dfff55");
  halo.addColorStop(0.22, "#95c9ff27");
  halo.addColorStop(1, "#8db5ff00");
  ctx.fillStyle = halo;
  ctx.fillRect(-6 * r, -6 * r, 12 * r, 12 * r);
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, 2 * Math.PI);
  ctx.clip();
  const disc = ctx.createLinearGradient(-r, -r, r, r);
  disc.addColorStop(0, "#fffbe4");
  disc.addColorStop(1, "#c8ddfa");
  ctx.fillStyle = disc;
  ctx.fillRect(-r, -r, 2 * r, 2 * r);
  ctx.fillStyle = "#425d8510";
  for (let i = 0; i < 180; i++) {
    ctx.beginPath();
    ctx.arc(
      (random() * 2 - 1) * r,
      (random() * 2 - 1) * r,
      random() ** 3 * r * 0.24,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }
  ctx.restore();
}

export function drawClouds(
  ctx: CanvasRenderingContext2D,
  bank: HTMLCanvasElement,
  w: number,
  horizon: number,
  t: number,
) {
  const width = Math.max(w, horizon * 2);
  for (const high of [true, false]) {
    const offset = (t * (high ? 4 : 8)) % width;
    const y = high ? 0 : horizon * 0.46;
    ctx.globalAlpha = high ? 0.46 : 0.73;
    for (const x of [offset - width, offset]) ctx.drawImage(bank, x, y, width, horizon - y);
  }
  ctx.globalAlpha = 1;
}

// Sample the reflected skyline through two crossing wave fields. Work at
// lake resolution only, with a bounded pixel count on high-DPI screens.
export function createLake(mirror: HTMLCanvasElement, horizon: number) {
  const canvas = document.createElement("canvas");
  const w = (canvas.width = Math.min(1120, mirror.width));
  const h = (canvas.height = Math.min(335, mirror.height - horizon));
  const ctx = canvas.getContext("2d")!;
  const sky = mirror.getContext("2d")!.getImageData(0, 0, mirror.width, horizon).data;
  const frame = ctx.createImageData(w, h);
  const data = frame.data;
  const table = Float32Array.from({ length: 4096 }, (_, i) => Math.sin((i * Math.PI) / 2048));
  const sin = (i: number) => table[i & 4095];
  const noise = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      noise[y * w + x] =
        410 * sin(x * 34 + y * 412) +
        310 * sin(x * 67 - y * 291) +
        210 * sin(x * 132 + y * 1203) +
        120 * sin(x * 218 - y * 832);
    }
  }
  // Reuse the last water frame on high-refresh displays.
  let last = -Infinity;
  return (target: CanvasRenderingContext2D, width: number, height: number, t: number) => {
    if (t < last || t - last >= 0.031) {
      last = t;
      for (let y = 0; y < h; y++) {
        const k = y / h;
        const phase = Math.log(1 + y * 0.044) * 15000;
        const fade = (1 - k) ** 1.45;
        for (let x = 0; x < w; x++) {
          const i = y * w + x;
          const n = noise[i];
          const wave =
            sin(phase + x * 24 + n - t * 1430) +
            0.55 * sin(phase * 1.71 - x * 46 + n + t * 1130) +
            0.32 * sin(y * 1839 + x * 89 + n - t * 2030);
          const chop = sin(x * 135 + y * 1297 - n + t * 1870);
          const depth = Math.abs(k * 0.82 + (0.013 + k * 0.16) * wave + (0.009 + k * 0.05) * chop);
          const u = Math.min(
            mirror.width - 1,
            Math.max(0, ((x / w) * mirror.width + (wave + chop) * (1 + k * 13)) | 0),
          );
          const v = Math.max(0, horizon - 1 - ((depth * horizon) | 0));
          const j = (v * mirror.width + u) * 4;
          const dx = ((x / w - 0.878) * width) / (12 + 60 * k);
          const silver = Math.max(0, wave + 0.55 * chop - 0.56 - dx * dx) * 114;
          const crest = Math.max(0, 0.58 * wave + chop - 0.81) * 24;
          const light = 0.33 + wave * 0.085 + chop * 0.034;
          data[i * 4] = sky[j] * light + silver + 4 + crest * 0.58;
          data[i * 4 + 1] = sky[j + 1] * light + silver + 19 + crest * 0.86;
          data[i * 4 + 2] = sky[j + 2] * light + silver + 48 + crest;
          data[i * 4 + 3] = 250 * fade;
        }
      }
      ctx.putImageData(frame, 0, 0);
    }
    target.drawImage(canvas, 0, horizon + 1, width, height - horizon);
  };
}

// Successive headlands lose contrast in the haze over the straits.
export function drawShore(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  random: () => number,
) {
  const scale = Math.min(1.35, h / 54, w / 560 + 0.35);
  const noise = noiseField(random);
  for (const [index, ink] of ["#885e77", "#4e435f", "#252941", "#101a30"].entries()) {
    for (let x = 0; x < w; x++) {
      const q = x / w;
      const coast = Math.max(0, 1 - q * 3.1, 1 - (1 - q) * 4.8);
      const ridge =
        noise(q * 8, index * 5, 16) * 0.65 +
        noise(q * 29, index * 3, 32) * 0.26 +
        noise(q * 104, index, 128) * 0.09;
      const height =
        scale *
        Math.max(
          0,
          (coast + 0.11 - index * 0.06) * (17 + ridge * 26) + (3 - index) * 4 * ridge - 2,
        );
      if (height < 0.5) continue;
      ctx.fillStyle = ink;
      ctx.fillRect(x, h - height, 1, height + 1);
      if (index >= 2 && random() < 0.45) {
        const tree = (2 + random() * 9) * scale * Math.min(1, height / 8);
        ctx.beginPath();
        ctx.moveTo(x - tree * 0.25, h - height + 2);
        ctx.lineTo(x, h - height - tree);
        ctx.lineTo(x + tree * 0.25, h - height + 2);
        ctx.fill();
      }
    }
  }
  // Low houses along the waterfront, with uneven rooflines and lit windows.
  for (let i = 0; i < w * 0.065; i++) {
    const x = random() ** 1.3 * w * 0.22;
    const left = random() < 0.58 ? x : w - x * 0.63;
    const roof = h - 2 - random() * 7 * scale;
    const size = (3 + random() * 7) * scale;
    ctx.fillStyle = "#101527";
    ctx.fillRect(left, roof, size, h - roof);
    ctx.beginPath();
    ctx.moveTo(left - 1, roof);
    ctx.lineTo(left + size * 0.45, roof - size * 0.36);
    ctx.lineTo(left + size + 1, roof);
    ctx.fill();
    ctx.fillStyle = random() < 0.75 ? "#ffbd71" : "#dce6ff";
    for (let dx = 1; dx < size - 1; dx += 2.6)
      if (random() < 0.6) ctx.fillRect(left + dx, roof + 1, 1.3, 1.25);
  }
  ctx.save();
  ctx.translate(w * 0.082, h);
  ctx.scale(scale, scale);
  ctx.fillStyle = "#15182b";
  ctx.beginPath();
  ctx.moveTo(-6, 0);
  ctx.lineTo(-3, -33);
  ctx.lineTo(3, -33);
  ctx.lineTo(6, 0);
  ctx.fill();
  ctx.fillStyle = "#a17671";
  ctx.beginPath();
  ctx.moveTo(1, -31);
  ctx.lineTo(3, -31);
  ctx.lineTo(5, -3);
  ctx.lineTo(2, -3);
  ctx.fill();
  ctx.fillStyle = "#15182b";
  ctx.fillRect(-5, -35, 10, 3);
  ctx.fillRect(-3, -41, 6, 6);
  ctx.beginPath();
  ctx.moveTo(-5, -41);
  ctx.lineTo(0, -46);
  ctx.lineTo(5, -41);
  ctx.fill();
  ctx.fillStyle = "#ffdb92";
  ctx.shadowColor = "#ffac50";
  ctx.shadowBlur = 8;
  ctx.fillRect(-2, -40, 4, 4);
  ctx.restore();
  return { x: w * 0.082, y: h - 38 * scale };
}

import { drawShore, cloudBank, drawClouds, createLake, drawMoon } from "./straits-weather";
import { useEffect, useRef, type ReactNode } from "react";

// The Mackinac Bridge at dusk, seen from the Mackinaw City shore. The bridge
// is modelled in feet and projected through a camera, then drawn in two
// layers so the page's own content (the name) sits between sky and bridge.

type Lamp = {
  x: number;
  y: number;
  r: number;
  delay: number;
  seed: number;
  mirror: number;
  dim: number;
};

type Star = { x: number; y: number; r: number; a: number; speed: number };

type Point = { x: number; y: number; z: number };

type Camera = {
  focal: number;
  project: (x: number, y: number, z: number) => Point;
};

type Scene = {
  w: number;
  h: number;
  horizon: number;
  camera: Camera;
  shipStart: number;
  shipScale: number;
  background: HTMLCanvasElement;
  shore: HTMLCanvasElement;
  lighthouse: { x: number; y: number };
  lake: ReturnType<typeof createLake>;
  bridge: HTMLCanvasElement;
  lamps: Lamp[];
  beacons: Point[];
  towers: { x: number; y: number; width: number; length: number }[];
  stars: Star[];
  shade: CanvasGradient;
};

const IGNITE_START = 650;
const IGNITE_SWEEP = 1700;
const IGNITE_FADE = 520;

// Real proportions, in feet: 552 ft towers, 3,800 ft main span, 1,800 ft
// side spans, a 38 ft deep stiffening truss, and long approach viaducts.
const TOWER_HEIGHT = 552;
const TOWERS = [1800, 5600];
const ANCHORAGES = [0, 7400];
const SOUTH_END = -2800;
const NORTH_END = 17000;
const CABLE_Z = 34;
const LEG_Z = 44;
const EYE_HEIGHT = 45;

const IVORY = "#efe5c8";
const FOLIAGE = ["#071622aa", "#0b262e44"];

function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function layer(w: number, h: number, dpr: number) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext("2d")!;
  ctx.scale(dpr, dpr);
  return { canvas, ctx };
}

const smooth = (t: number) => {
  const k = Math.min(1, Math.max(0, t));
  return k * k * (3 - 2 * k);
};

function road(x: number) {
  if (x < ANCHORAGES[0]) return 55 + 120 * smooth((x - SOUTH_END) / -SOUTH_END);
  if (x <= ANCHORAGES[1]) return 175 + 24 * Math.sin((Math.PI * x) / ANCHORAGES[1]);
  return 55 + 120 * smooth((NORTH_END - x) / (NORTH_END - ANCHORAGES[1]));
}

const trussDepth = (x: number) => (x >= ANCHORAGES[0] && x <= ANCHORAGES[1] ? 38 : 26);

function cable(x: number) {
  const [south, north] = TOWERS;
  const top = TOWER_HEIGHT - 12;
  if (x <= south) {
    const u = x / south;
    return 170 + (top - 170) * u - 220 * u * (1 - u);
  }
  if (x <= north) {
    const u = (x - (south + north) / 2) / ((north - south) / 2);
    return 210 + (top - 210) * u * u;
  }
  const u = (x - north) / (ANCHORAGES[1] - north);
  return top + (170 - top) * u - 220 * u * (1 - u);
}

// Place the camera so the near tower lands at `near` and the far tower at
// `far` (fractions of the width), then back away until the near tower's top
// sits at `top` (a fraction of the height).
function makeCamera(w: number, h: number, horizon: number, anchor?: number): Camera {
  const narrow = w / h < 0.8;
  const eyeX = narrow ? -1500 : -500;
  const near = Math.min(anchor ?? 0.31 * w, 0.45 * w);
  const s1 = near - w / 2;
  const s2 = 0.8 * w - w / 2;
  const rise = horizon - h * (narrow ? 0.13 : 0.1);

  const aim = (distance: number) => {
    const a1 = Math.atan2(TOWERS[0] - eyeX, distance);
    const a2 = Math.atan2(TOWERS[1] - eyeX, distance);
    let lo = a1;
    let hi = a2;
    for (let i = 0; i < 50; i++) {
      const yaw = (lo + hi) / 2;
      if (s2 * Math.tan(a1 - yaw) - s1 * Math.tan(a2 - yaw) > 0) lo = yaw;
      else hi = yaw;
    }
    const yaw = (lo + hi) / 2;
    const focal = s2 / Math.tan(a2 - yaw);
    const depth = Math.hypot(TOWERS[0] - eyeX, distance) * Math.cos(a1 - yaw);
    return { yaw, focal, top: (focal * (TOWER_HEIGHT - EYE_HEIGHT)) / depth };
  };

  let lo = 150;
  let hi = 9000;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (aim(mid).top > rise) lo = mid;
    else hi = mid;
  }
  const distance = (lo + hi) / 2;
  const { yaw, focal } = aim(distance);
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);

  return {
    focal,
    project: (x, y, z) => {
      const vx = x - eyeX;
      const vz = z + distance;
      const depth = vx * sin + vz * cos;
      return {
        x: w / 2 + (focal * (vx * cos - vz * sin)) / depth,
        y: horizon - (focal * (y - EYE_HEIGHT)) / depth,
        z: depth,
      };
    },
  };
}

const horizonFor = (w: number, h: number) => Math.round(h * (w < 720 ? 0.6 : 0.62));

// Screen width of the near tower, legs included, where it crosses the name.
function nearTowerWidth(camera: Camera) {
  const xs = [-1, 1].flatMap((side) =>
    [-LEG_Z - 8, LEG_Z + 8].map((z) => camera.project(TOWERS[0] + side * 9, 440, z).x),
  );
  return Math.max(...xs) - Math.min(...xs);
}

function build(w: number, h: number, dpr: number, anchor?: number): Scene {
  const rand = seeded(1957);
  const narrow = w < 720;
  const horizon = horizonFor(w, h);
  const camera = makeCamera(w, h, horizon, anchor);
  const P = camera.project;
  const NEAR = 80;
  const px = (feet: number, depth: number) => (camera.focal * feet) / depth;

  // Sky, far shores, and water: everything that never moves.
  const bg = layer(w, h, dpr);
  const sky = bg.ctx.createLinearGradient(0, 0, 0, horizon);
  sky.addColorStop(0, "#050f26");
  sky.addColorStop(0.48, "#133570");
  sky.addColorStop(0.72, "#4264a3");
  sky.addColorStop(0.87, "#946b9b");
  sky.addColorStop(1, "#ffad76");
  bg.ctx.fillStyle = sky;
  bg.ctx.fillRect(0, 0, w, horizon);

  bg.ctx.save();
  bg.ctx.translate(w * 0.1, horizon);
  bg.ctx.scale(1, 0.32);
  const glow = bg.ctx.createRadialGradient(0, 0, 0, 0, 0, w * 0.7);
  glow.addColorStop(0, "rgba(240, 164, 108, 0.42)");
  glow.addColorStop(0.45, "rgba(196, 120, 110, 0.14)");
  glow.addColorStop(1, "rgba(120, 90, 120, 0)");
  bg.ctx.fillStyle = glow;
  bg.ctx.fillRect(-w, -h * 3, w * 3, h * 6);
  bg.ctx.restore();

  drawMoon(bg.ctx, w, horizon, seeded(99));

  const water = bg.ctx.createLinearGradient(0, horizon, 0, h);
  water.addColorStop(0, "#19396a");
  water.addColorStop(0.35, "#0e2346");
  water.addColorStop(1, "#08162b");
  bg.ctx.fillStyle = water;
  bg.ctx.fillRect(0, horizon, w, h - horizon);

  const shore = layer(w, Math.ceil(Math.min(h * 0.09, 90)), dpr);
  const lighthouse = drawShore(shore.ctx, w, shore.canvas.height / dpr, seeded(583));
  lighthouse.y += horizon - shore.canvas.height / dpr;
  // The bridge.
  const br = layer(w, h, dpr);
  const ctx = br.ctx;
  const xs: number[] = [];
  for (let x = SOUTH_END; x <= NORTH_END; x += x < 9000 ? 25 : 120) xs.push(x);

  const polygon = (points: Point[], fill: string | CanvasGradient) => {
    if (points.some((p) => p.z < NEAR)) return;
    ctx.fillStyle = fill;
    ctx.beginPath();
    points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
    ctx.fill();
  };
  const line = (a: Point, b: Point, width: number, style: string) => {
    if (a.z < NEAR || b.z < NEAR) return;
    ctx.strokeStyle = style;
    ctx.lineWidth = Math.max(0.6, width);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  };
  const box = (
    x0: number,
    x1: number,
    y0: number,
    y1: number,
    z0: number,
    z1: number,
    front: string | CanvasGradient,
    side: string | CanvasGradient,
  ) => {
    polygon([P(x0, y0, z0), P(x0, y0, z1), P(x0, y1, z1), P(x0, y1, z0)], side);
    polygon([P(x0, y0, z0), P(x1, y0, z0), P(x1, y1, z0), P(x0, y1, z0)], front);
  };

  // Concrete lit from the roadway above, falling off toward the water.
  const concrete = (x: number, y0: number, y1: number, z: number, lit: number) => {
    const top = P(x, y1, z);
    const base = P(x, y0, z);
    const g = ctx.createLinearGradient(0, top.y, 0, base.y);
    g.addColorStop(0, `rgb(${74 * lit}, ${82 * lit}, ${96 * lit})`);
    g.addColorStop(1, `rgb(${18 * lit}, ${24 * lit}, ${34 * lit})`);
    return g;
  };

  // Approach piers: twin columns under a cap beam.
  for (let x = SOUTH_END + 300; x < NORTH_END; x += x < 0 ? 420 : 480) {
    if (x > ANCHORAGES[0] - 80 && x < ANCHORAGES[1] + 120) continue;
    if (P(x, 0, 0).z < NEAR) continue;
    const top = road(x) - trussDepth(x);
    for (const z of [22, -22]) {
      box(
        x - 5,
        x + 5,
        0,
        top - 6,
        z - 5,
        z + 5,
        concrete(x, 0, top, z, 1),
        concrete(x, 0, top, z, 0.72),
      );
    }
    box(
      x - 6,
      x + 6,
      top - 7,
      top,
      -30,
      30,
      concrete(x, top - 7, top, -30, 1.1),
      concrete(x, top - 7, top, -30, 0.8),
    );
  }
  // Anchorages carry the deck; the cables disappear into them below it.
  for (const ax of ANCHORAGES) {
    const top = road(ax) - trussDepth(ax);
    box(
      ax - 60,
      ax + 60,
      0,
      top,
      -46,
      46,
      concrete(ax, 0, top, -46, 1.05),
      concrete(ax, 0, top, -46, 0.75),
    );
  }
  // Tower caissons, just proud of the water.
  for (const x of TOWERS) {
    box(
      x - 34,
      x + 34,
      -2,
      14,
      -54,
      54,
      concrete(x, -2, 14, -54, 0.8),
      concrete(x, -2, 14, -54, 0.6),
    );
  }

  const leg = (tx: number, z: number) => {
    const half = (y: number) => 11 - (4 * y) / TOWER_HEIGHT;
    const top = P(tx, TOWER_HEIGHT, z);
    const base = P(tx, 0, z);
    const lit = ctx.createLinearGradient(0, top.y, 0, base.y);
    lit.addColorStop(0, IVORY);
    lit.addColorStop(0.19, "#ac9776");
    lit.addColorStop(0.51, "#ffe2a1");
    lit.addColorStop(0.61, "#fff2bf");
    lit.addColorStop(0.68, "#665847");
    lit.addColorStop(0.88, "#ae8050");
    lit.addColorStop(1, "#39374a");
    polygon(
      [
        P(tx - half(0), 0, z - 8),
        P(tx + half(0), 0, z - 8),
        P(tx + half(TOWER_HEIGHT), TOWER_HEIGHT, z - 8),
        P(tx - half(TOWER_HEIGHT), TOWER_HEIGHT, z - 8),
      ],
      lit,
    );
    polygon(
      [
        P(tx - half(0), 0, z - 8),
        P(tx - half(0), 0, z + 8),
        P(tx - half(TOWER_HEIGHT), TOWER_HEIGHT, z + 8),
        P(tx - half(TOWER_HEIGHT), TOWER_HEIGHT, z - 8),
      ],
      "#514756",
    );
    // Steel corner flanges, splice plates and the beacon pedestal.
    for (const edge of [-1, 1]) {
      line(
        P(tx + edge * half(0), 0, z - 8),
        P(tx + edge * half(TOWER_HEIGHT), TOWER_HEIGHT, z - 8),
        px(1.8, base.z),
        edge < 0 ? "#ffe4a6" : "#907350",
      );
    }
    for (let y = 20; y < TOWER_HEIGHT; y += 27) {
      line(P(tx - half(y), y, z - 8), P(tx + half(y), y, z - 8), 0.8, "#39233266");
      line(P(tx - half(y), y + 1, z - 8), P(tx + half(y), y + 1, z - 8), 0.6, "#fff6cf88");
    }
    box(tx - 8, tx + 8, TOWER_HEIGHT - 4, TOWER_HEIGHT, z - 9, z + 9, "#ffdfaa", "#ad8861");
    line(top, P(tx, TOWER_HEIGHT + 6, z), 1.5, "#222947");
  };

  // Stacked X-bracing between the legs: the towers' signature.
  const bracing = (tx: number) => {
    const depth = P(tx, 300, 0).z;
    const width = px(6, depth);
    const levels = [215, 325, 435, TOWER_HEIGHT - 14];
    const z = LEG_Z - 9;
    const member = (y0: number, z0: number, y1: number, z1: number, w = width) => {
      line(P(tx + 3, y0 - 2, z0), P(tx + 3, y1 - 2, z1), w * 1.25, "#574957");
      line(P(tx, y0, z0), P(tx, y1, z1), w, y0 < 150 ? "#947853" : "#dca967");
      line(P(tx, y0 + 2, z0), P(tx, y1 + 2, z1), w * 0.28, "#fff5c9");
    };
    member(26, -z, 150, z);
    member(26, z, 150, -z);
    member(150, -z, 150, z);
    levels.forEach((y, i) => {
      member(y, -z, y, z, i === levels.length - 1 ? width * 1.6 : width);
      const next = levels[i + 1];
      if (next) {
        member(y, -z, next, z);
        member(y, z, next, -z);
      }
    });
  };

  const truss = (z: number, fill: string) => {
    const top: Point[] = [];
    const bottom: Point[] = [];
    for (const x of xs) {
      const a = P(x, road(x), z);
      if (a.z < NEAR) continue;
      top.push(a);
      bottom.push(P(x, road(x) - trussDepth(x), z));
    }
    polygon([...top, ...bottom.reverse()], fill);
    // A recessed web behind each girder, picked out by a narrow lit flange.
    const near = z < 0;
    for (let x = SOUTH_END; x < NORTH_END; x += 60) {
      const joint = (offset: number, level: number) =>
        P(x + offset, road(x + offset) - level * trussDepth(x + offset), z);
      const a = joint(0, 0),
        b = joint(30, 1),
        c = joint(60, 0);
      if (a.z < NEAR || c.x < -40 || a.x > w + 40) continue;
      const span = Math.abs(c.x - a.x);
      // Fade subpixel details over several panels. A hard cutoff creates a
      // visible paint seam across the receding span.
      const steel = smooth((span - 0.5) / 2.5);
      if (!steel) continue;
      const detail = smooth((span - 2) / 10);
      const highlight = smooth((span - 1) / 11);
      ctx.save();
      ctx.globalAlpha = steel;
      const girder = (p: Point, q: Point, feet: number) => {
        const size = px(feet, p.z);
        line(p, q, size + 1, near ? "#071724" : "#0a1725");
        line(p, q, size, near ? "#31605d" : "#1b3842");
        if (near && highlight) {
          const opacity = ctx.globalAlpha;
          ctx.globalAlpha *= highlight;
          line(
            { ...p, y: p.y - size * 0.36 },
            { ...q, y: q.y - size * 0.36 },
            size * 0.24,
            "#99af92",
          );
          ctx.globalAlpha = opacity;
        }
      };
      girder(a, c, 4);
      girder(joint(0, 1), joint(60, 1), 3.2);
      girder(a, b, 2.7);
      girder(b, c, 2.7);
      if (detail) {
        ctx.globalAlpha = steel * detail;
        girder(a, joint(0, 1), 1.8);
        girder(joint(30, 0), b, 1.6);
        line(joint(0, 0.5), joint(60, 0.5), px(1, a.z), "#37535a");
        if (near) {
          line(joint(0, -0.14), joint(60, -0.14), 0.8, "#111d2f");
          for (let j = 0; j < 60; j += 10) line(joint(j, 0), joint(j, -0.14), 0.8, "#111d2f");
          for (const p of [a, b]) {
            const r = px(2.5, p.z);
            ctx.fillStyle = "#294440";
            ctx.fillRect(p.x - r, p.y - r, r * 2, r * 2);
            ctx.fillStyle = "#a09d76";
            ctx.fillRect(p.x - r * 0.55, p.y - r * 0.6, r * 1.1, 0.85);
          }
        }
      }
      ctx.restore();
    }
    ctx.strokeStyle = "rgba(255, 210, 140, 0.3)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    top.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.stroke();
  };

  const strands = (z: number, alpha: number) => {
    ctx.strokeStyle = `rgba(200, 206, 214, ${alpha})`;
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    let last = -Infinity;
    for (let x = 50; x < ANCHORAGES[1]; x += 50) {
      if (TOWERS.some((t) => Math.abs(x - t) < 20)) continue;
      const a = P(x, cable(x), z);
      if (a.z < NEAR || Math.abs(a.x - last) < 2.5) continue;
      last = a.x;
      const b = P(x, road(x), z);
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    ctx.stroke();
    const mid = P(TOWERS[1] - 1900, 300, z);
    ctx.strokeStyle = "rgba(226, 220, 196, 0.7)";
    ctx.lineWidth = Math.max(1, px(2.5, mid.z));
    ctx.beginPath();
    let started = false;
    for (let x = 0; x <= ANCHORAGES[1]; x += 20) {
      const a = P(x, cable(x), z);
      if (a.z < NEAR) continue;
      if (started) ctx.lineTo(a.x, a.y);
      else ctx.moveTo(a.x, a.y);
      started = true;
    }
    ctx.stroke();
  };

  // Bracing first, so each leg covers the ends of its members.
  for (const tx of TOWERS) bracing(tx);
  for (const tx of TOWERS) leg(tx, LEG_Z);
  truss(CABLE_Z, FOLIAGE[0]);
  strands(CABLE_Z, 0.14);

  const underside: Point[] = [];
  const farSide: Point[] = [];
  for (const x of xs) {
    const a = P(x, road(x) - trussDepth(x), -CABLE_Z);
    if (a.z < NEAR) continue;
    underside.push(a);
    farSide.push(P(x, road(x) - trussDepth(x), CABLE_Z));
  }
  polygon([...underside, ...farSide.reverse()], "#09130f");

  truss(-CABLE_Z, FOLIAGE[1]);
  strands(-CABLE_Z, 0.2);
  for (const tx of TOWERS) leg(tx, -LEG_Z);

  // Necklace lights on both main cables and lamps along the roadway.
  const lamps: Lamp[] = [];
  const add = (x: number, y: number, z: number, scale: number, dim: number) => {
    const p = P(x, y, z);
    if (p.z < NEAR || p.x < -20 || p.x > w + 20) return;
    const mirror = P(x, -y, z).y;
    lamps.push({
      x: p.x,
      y: p.y,
      r: Math.min(2.6, Math.max(0.55, px(scale, p.z))),
      seed: rand() * 100,
      mirror,
      dim,
      delay: IGNITE_START + (Math.max(0, p.x) / w) * IGNITE_SWEEP,
    });
  };
  for (const z of [CABLE_Z, -CABLE_Z]) {
    for (let x = 60; x < ANCHORAGES[1]; x += 105) {
      if (TOWERS.some((t) => Math.abs(x - t) < 40)) continue;
      add(x, cable(x) + 3, z, 3.2, z > 0 ? 0.7 : 1);
    }
    for (let x = SOUTH_END + 100; x < NORTH_END; x += 160) {
      const foot = P(x, road(x), z);
      if (foot.z > NEAR) line(foot, P(x, road(x) + 12, z), px(1.1, foot.z), "#162536");
      add(x, road(x) + 12, z, 2.4, z > 0 ? 0.55 : 0.85);
    }
  }

  const beacons = TOWERS.flatMap((x) => [LEG_Z, -LEG_Z].map((z) => P(x, TOWER_HEIGHT + 6, z - 8)));
  // One reflection per leg, starting where the caisson meets the water.
  const towers = TOWERS.flatMap((x) =>
    [LEG_Z, -LEG_Z].map((z) => {
      const base = P(x, 0, z - 8);
      return {
        x: base.x,
        y: base.y,
        width: px(16, base.z),
        length: (P(x, -TOWER_HEIGHT, z - 8).y - base.y) * 0.5,
      };
    }),
  );

  const stars: Star[] = Array.from({ length: narrow ? 45 : 90 }, () => ({
    x: rand() * w,
    y: rand() ** 1.4 * horizon * 0.62,
    r: 0.35 + rand() * 0.8,
    a: 0.15 + rand() * 0.55,
    speed: 0.4 + rand() * 1.4,
  }));

  const shade = bg.ctx.createLinearGradient(0, horizon, 0, h);
  shade.addColorStop(0, "#05132b00");
  shade.addColorStop(0.38, narrow ? "#05132b99" : "#05132b3d");
  shade.addColorStop(1, "#08162b");
  const mirror = layer(w, h, 1);
  mirror.ctx.drawImage(bg.canvas, 0, 0, w, h);
  mirror.ctx.drawImage(
    shore.canvas,
    0,
    horizon - shore.canvas.height / dpr,
    w,
    shore.canvas.height / dpr,
  );
  mirror.ctx.globalAlpha = 0.62;
  mirror.ctx.drawImage(br.canvas, 0, 0, w, h);
  // Small highlights broaden in the water even before wave distortion.
  mirror.ctx.filter = "blur(2px)";
  mirror.ctx.drawImage(mirror.canvas, 0, 0);
  // Frame the vessel between the lighthouse and the near pier at first paint.
  const target = P(TOWERS[0], 0, LEG_Z).x - w * 0.025;
  let low = SHIP_PATH[1],
    high = SHIP_PATH[0];
  for (let i = 0; i < 20; i++) {
    const mid = (low + high) / 2;
    if (P(SHIP_X, 0, mid).x > target) low = mid;
    else high = mid;
  }
  const span = target - P(SHIP_X, 0, high + SHIP_LENGTH).x;
  const shipScale = Math.min(1, Math.max(0.2, (target - w * 0.1) / span));
  return {
    shipStart: high,
    shipScale,
    shade,
    lake: createLake(mirror.canvas, horizon),
    w,
    h,
    horizon,
    camera,
    background: bg.canvas,
    shore: shore.canvas,
    lighthouse,
    bridge: br.canvas,
    lamps,
    beacons,
    towers,
    stars,
  };
}

// A Great Lakes freighter: long and low, pilothouse forward, engine room aft.
// It steams east through the straits, under the main span.
const SHIP_X = (TOWERS[0] + TOWERS[1]) / 2 + 250;
const SHIP_LENGTH = 730;
const SHIP_SPEED = 30;
const SHIP_PATH = [5600, -4200];
const SHIP_PROFILE: [number, number][] = [
  [0.02, -3],
  [0.01, 18],
  [0, 54],
  [0.025, 50],
  [0.025, 92],
  [0.1, 92],
  [0.1, 46],
  [0.84, 44],
  [0.84, 80],
  [0.9, 80],
  [0.9, 108],
  [0.935, 108],
  [0.935, 80],
  [0.985, 80],
  [0.985, 46],
  [1, 46],
  [0.986, -3],
];
const SHIP_LIGHTS: [number, number, string][] = [
  [0.06, 127, "255, 250, 235"],
  [0.035, 84, "255, 214, 140"],
  [0.05, 84, "255, 214, 140"],
  [0.065, 84, "255, 214, 140"],
  [0.08, 84, "255, 214, 140"],
  [0.06, 72, "90, 255, 150"],
  [0.25, 54, "255, 236, 200"],
  [0.42, 54, "255, 236, 200"],
  [0.59, 54, "255, 236, 200"],
  [0.76, 54, "255, 236, 200"],
  [0.87, 68, "255, 214, 140"],
  [0.95, 68, "255, 214, 140"],
  [1, 58, "255, 250, 235"],
];

function shipBow(seconds: number, scene: Scene) {
  const [from, to] = SHIP_PATH;
  const span = from - to;
  return from - ((from - scene.shipStart + seconds * SHIP_SPEED * scene.shipScale) % span);
}

function glowSprite(core: string, tint: string) {
  const size = 96;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, `rgba(${core}, 1)`);
  g.addColorStop(0.12, `rgba(${tint}, 0.7)`);
  g.addColorStop(0.4, `rgba(${tint}, 0.14)`);
  g.addColorStop(1, `rgba(${tint}, 0)`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return canvas;
}

// Once the ship's midpoint passes under the deck it is nearer than the
// bridge, so it moves from the back layer to the front one.
const shipInFront = (seconds: number, scene: Scene) =>
  shipBow(seconds, scene) + (SHIP_LENGTH * scene.shipScale) / 2 < 0;

function drawShip(ctx: CanvasRenderingContext2D, scene: Scene, seconds: number) {
  const bow = shipBow(seconds, scene);
  const scale = scene.shipScale;
  const at = (s: number, y: number) =>
    scene.camera.project(SHIP_X, y * scale, bow + s * SHIP_LENGTH * scale);
  const hull = SHIP_PROFILE.map(([s, y]) => at(s, y));
  if (hull.some((p) => p.z < 200)) return;
  const xs = hull.map((p) => p.x);
  if (Math.max(...xs) < -20 || Math.min(...xs) > scene.w + 20) return;

  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
  ctx.fillStyle = "#0a1220";
  ctx.beginPath();
  hull.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = "rgba(170, 186, 210, 0.22)";
  ctx.lineWidth = 1;
  ctx.stroke();

  // Waterline paint, deck rail, navigation masts and the trailing wake.
  const stroke = (a: Point, b: Point, color: string, width: number) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  };
  // All fittings share the hull's projection, including the inclined boom.
  const plate = (points: [number, number][], color: string) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    for (const [s, y] of points) {
      const p = at(s, y);
      ctx.lineTo(p.x, p.y);
    }
    ctx.closePath();
    ctx.fill();
  };
  const panel = (s: number, end: number, base: number, top: number, color: string) =>
    plate(
      [
        [s, base],
        [s, top],
        [end, top],
        [end, base],
      ],
      color,
    );
  plate(
    [
      [0.018, 0],
      [0, 47],
      [0.14, 39],
      [0.8, 37],
      [1, 43],
      [0.987, 0],
    ],
    "#432334",
  );
  plate(
    [
      [0.018, 0],
      [0.01, 16],
      [0.99, 14],
      [0.987, 0],
    ],
    "#872f2b",
  );
  stroke(at(0.014, 18), at(0.99, 16), "#e18455", 0.8);
  for (let j = 0; j < 18; j++) {
    const s = 0.12 + j * 0.039;
    panel(s, s + 0.034, 44, 49, "#202537");
    stroke(at(s, 50), at(s + 0.033, 50), "#d8a177", 0.8);
    stroke(at(s, 19), at(s, 37), "#231e3088", 0.8);
  }
  panel(0.028, 0.118, 47, 77, "#8f8080");
  panel(0.023, 0.104, 77, 92, "#ded0b3");
  panel(0.024, 0.103, 80, 88, "#23283a");
  panel(0.018, 0.113, 92, 96, "#252539");
  panel(0.832, 0.98, 44, 76, "#8c7771");
  panel(0.89, 0.954, 77, 105, "#aa4436");
  panel(0.888, 0.956, 100, 111, "#1a1d30");
  panel(0.89, 0.954, 89, 94, "#e2b68a");
  for (const s of [0.03, 0.84]) {
    for (const y of [52, 65]) {
      stroke(at(s, y + 7), at(s + 0.1, y + 7), "#292638", 1);
      for (let j = 0; j < 5; j++)
        panel(s + j * 0.018, s + j * 0.018 + 0.01, y, y + 5, j % 3 === 1 ? "#ffc16c" : "#182238");
    }
  }
  stroke(at(0.06, 94), at(0.06, 127), "#16223a", 1);
  stroke(at(0.038, 113), at(0.083, 113), "#16223a", 1);
  stroke(at(0.06, 122), at(0.18, 48), "#22283b", 0.7);
  stroke(at(0.81, 48), at(0.78, 98), "#171c30", 2);
  stroke(at(0.78, 98), at(0.5, 58), "#22253a", 0.8);
  stroke(at(0.78, 98), at(0.86, 66), "#22253a", 0.8);
  for (const y of [51, 59]) stroke(at(0.32, y), at(0.83, y + 6), "#191c2c", 1);
  for (let j = 0; j < 22; j++) {
    const s = 0.32 + j * 0.023,
      y = 51 + j * 0.27;
    stroke(at(s, y), at(s + 0.021, y + 8), "#1b2335", 0.8);
  }
  // Broken hull reflection and two diverging bands of foam.
  for (let j = 0; j < 24; j++) {
    const drift = Math.sin(seconds * 2.8 + j * 12.6 + j * j) * 0.03;
    ctx.globalAlpha = (1 - j / 24) * 0.55;
    stroke(
      at(0.02 + drift, -4 - j * 1.4),
      at(0.986 + drift, -4 - j * 1.4),
      j % 3 ? "#130f25" : "#93352b",
      1.3,
    );
  }
  for (let i = 0; i < 80; i++) {
    const age = (i / 80 + seconds * 0.16) % 1;
    const y = -3 + (i % 2 ? 1 : -1) * age * 17 + Math.sin(i * 71 + seconds * 4) * 3;
    ctx.globalAlpha = (1 - age) * 0.6;
    const s = 0.98 + age * 0.45;
    stroke(at(s, y), at(s + 0.008 + age * 0.04, y + 0.7), "#b9dbef", 0.85);
    stroke(at(age * 0.2, -2 + y * 0.32), at(age * 0.2 + 0.014, -2 + y * 0.32), "#d7e9ff", 1);
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "lighter";
  for (const [s, y, rgb] of SHIP_LIGHTS) {
    const p = at(s, y);
    const r = Math.max(1.25, Math.min(2.5, (scene.camera.focal * 3.6) / p.z));
    ctx.fillStyle = `rgb(${rgb})`;
    ctx.globalAlpha = 0.9;
    ctx.fillRect(p.x - r / 2, p.y - r / 2, r, r);
    const mirror = at(s, -y);
    for (let yy = mirror.y - 6; yy < mirror.y + 10; yy += 3) {
      ctx.globalAlpha = 0.25 * (0.5 + 0.5 * Math.sin(seconds * 2.4 + yy * 0.4 + s * 40));
      ctx.fillRect(p.x - r + Math.sin(yy * 0.3 + seconds) * 1.5, yy, r * 2, 1.4);
    }
  }
  ctx.globalAlpha = 1;
}

function drawTraffic(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  t: number,
  headlights: HTMLCanvasElement,
  taillights: HTMLCanvasElement,
) {
  const { camera, w } = scene;
  for (let i = 0; i < 32; i++) {
    const direction = i % 2 ? 1 : -1;
    const x = ((i * 719 + ((direction * t * (55 + (i % 5) * 4)) % 12000) + 12000) % 12000) - 1500;
    const z = direction * 18;
    const p = camera.project(x, road(x) + 4, z);
    if (p.z < 80 || p.x < -30 || p.x > w + 30) continue;
    if (
      TOWERS.some((tx) => {
        const leg = camera.project(tx, road(tx), -LEG_Z);
        return Math.abs(leg.x - p.x) < (camera.focal * 10) / leg.z;
      })
    )
      continue;
    const size = Math.max(4, (camera.focal * 19) / p.z);
    ctx.globalAlpha = 0.95;
    ctx.drawImage(
      direction > 0 ? taillights : headlights,
      p.x - size / 2,
      p.y - size / 2,
      size,
      size,
    );
    ctx.fillStyle = direction > 0 ? "#ff3d20" : "#c4ebff";
    ctx.fillRect(p.x - size * 0.14, p.y - 0.8, size * 0.28, 1.6);
  }
  ctx.globalAlpha = 1;
}

// Layer nested cones once to soften the edge of the beam in the mist.
function lighthouseBeam() {
  const { canvas, ctx } = layer(480, 84, 1);
  const haze = ctx.createLinearGradient(0, 0, 480, 0);
  haze.addColorStop(0, "#fff5cf26");
  haze.addColorStop(0.28, "#ffdf9e12");
  haze.addColorStop(0.7, "#ffdda707");
  haze.addColorStop(1, "#ffdda700");
  ctx.fillStyle = haze;
  for (let i = 0; i < 12; i++) {
    const spread = 18 + i * 2;
    ctx.beginPath();
    ctx.moveTo(0, 40);
    ctx.lineTo(480, 42 - spread);
    ctx.lineTo(480, 42 + spread);
    ctx.lineTo(0, 44);
    ctx.fill();
  }
  return canvas;
}

function drawLighthouse(
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  t: number,
  beam: HTMLCanvasElement,
  sprite: HTMLCanvasElement,
) {
  const { lighthouse: light, horizon, w } = scene;
  const scale = (horizon - light.y) / 38;
  const angle = (t * Math.PI) / 4 - 0.95;
  const facing = Math.cos(angle);
  const flash = Math.max(0, facing) ** 36;
  const reach = Math.min(w * 0.38, 310 * scale);
  const dx = -Math.sin(angle) * reach;
  const dy = facing * reach * 0.065;
  const length = Math.hypot(dx, dy);
  ctx.save();
  ctx.translate(light.x, light.y);
  ctx.globalCompositeOperation = "lighter";
  ctx.save();
  ctx.rotate(Math.atan2(dy, dx));
  ctx.globalAlpha = (0.48 + 0.28 * facing) * Math.min(1, length / (reach * 0.32));
  const spread = length * 0.09 + 3 * scale;
  ctx.drawImage(beam, 0, -spread, length, 2 * spread);
  ctx.restore();
  const radius = scale * (15 + 27 * flash);
  ctx.globalAlpha = 0.4 + 0.45 * flash + 0.15 * facing;
  ctx.drawImage(sprite, -radius, -radius, radius * 2, radius * 2);
  ctx.globalAlpha = flash * 0.7;
  ctx.drawImage(sprite, -radius * 1.5, -4 * scale, radius * 3, 8 * scale);
  ctx.restore();
  return flash;
}

export function StraitsScene({ children }: { children: ReactNode }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const backRef = useRef<HTMLCanvasElement>(null);
  const frontRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    const back = backRef.current;
    const front = frontRef.current;
    const bctx = back?.getContext("2d");
    const fctx = front?.getContext("2d");
    if (!root || !back || !front || !bctx || !fctx) return;

    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    const beam = lighthouseBeam();
    const clouds = cloudBank(seeded(107));
    const sprite = glowSprite("255, 236, 190", "244, 178, 84");
    const beacon = glowSprite("255, 150, 130", "255, 70, 56");
    let start = performance.now();
    let scene: Scene | null = null;
    let dpr = 1;
    let raf = 0;
    let visible = true;
    let pointer = -1;
    let focus = -1;
    let boost = 0;

    const ignition = (lamp: Lamp, elapsed: number) => {
      if (still.matches) return 1;
      const k = Math.min(1, Math.max(0, (elapsed - lamp.delay) / IGNITE_FADE));
      return 1 - (1 - k) ** 3;
    };

    const draw = (now: number) => {
      if (!scene) return;
      const { w, h, horizon, lamps } = scene;
      const elapsed = still.matches ? Infinity : now - start;
      const t = still.matches ? 0 : (now - start) / 1000;

      if (pointer >= 0) {
        focus = focus < 0 ? pointer : focus + (pointer - focus) * 0.12;
        boost += (1 - boost) * 0.08;
      } else {
        boost *= 0.94;
      }
      const lift = (x: number) =>
        focus < 0 ? 0 : boost * Math.exp(-(((x - focus) / (w * 0.07)) ** 2));

      bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      bctx.globalCompositeOperation = "source-over";
      bctx.drawImage(scene.background, 0, 0, w, h);
      for (const s of scene.stars) {
        if (
          Math.hypot(s.x - w * 0.878, s.y - horizon * 0.39) < Math.min(w * 0.036, horizon * 0.059)
        )
          continue;
        bctx.globalAlpha = s.a * (0.7 + 0.3 * Math.sin(t * s.speed + s.x));
        bctx.fillStyle = "#e6edff";
        bctx.fillRect(s.x, s.y, s.r, s.r);
      }

      drawClouds(bctx, clouds, w, horizon, t);
      // A small flock crossing the open sky beyond the suspension cables.
      bctx.strokeStyle = "#0e1c39";
      for (let i = 0; i < 7; i++) {
        const x = ((w * 0.68 + t * 24) % (w + 220)) - 80 + i * 16;
        const y = horizon * 0.64 + Math.abs(i - 3) * 6 + Math.sin(t * 1.4 + i) * 4;
        const wing = Math.sin(t * 5.6 + i * 2) * 3;
        bctx.lineWidth = 1.2;
        bctx.beginPath();
        bctx.moveTo(x - 5, y - wing);
        bctx.quadraticCurveTo(x - 2, y - 2, x, y);
        bctx.quadraticCurveTo(x + 2, y - 2, x + 5, y - wing);
        bctx.stroke();
      }
      const strip = scene.shore.height / dpr;
      bctx.drawImage(scene.shore, 0, horizon - strip, w, strip);
      const light = scene.lighthouse;
      const flash = drawLighthouse(bctx, scene, t, beam, sprite);
      scene.lake(bctx, w, h, t);
      bctx.globalCompositeOperation = "lighter";
      bctx.fillStyle = "#ffd082";
      for (let i = 0; i < 48; i++) {
        const wave = Math.sin(i * 49 + t * 3.3);
        bctx.globalAlpha = (1 - i / 48) * (0.25 + 0.22 * wave) * (1 + flash);
        bctx.fillRect(
          light.x + wave * (1 + i * 0.13) - 2,
          horizon + i * 1.3,
          3 + i * 0.085 + flash * 4,
          1,
        );
      }
      for (const tower of scene.towers) {
        for (let y = tower.y; y < tower.y + tower.length; y += 1.6) {
          const k = (y - tower.y) / tower.length;
          const phase = y * 5.37 + t * 2.3 + tower.x;
          const ripple = (0.5 + 0.5 * Math.sin(phase + Math.sin(y * 17 - t * 3) * 2)) ** 2;
          const sway = Math.sin(y * 0.14 - t * 1.5) + Math.sin(y * 27 + t * 2) * 1.6;
          const width = tower.width * (0.9 + ripple + k);
          bctx.globalAlpha = 0.66 * (1 - k) ** 1.8 * (0.24 + ripple);
          bctx.drawImage(
            sprite,
            tower.x - width / 2 + sway * (1.8 + k * 6),
            y,
            width,
            2 + ripple * 2,
          );
        }
      }
      const shipAhead = shipInFront(t, scene);
      bctx.fillStyle = "#ffc86e";
      for (const lamp of lamps) {
        const on = ignition(lamp, elapsed);
        if (on <= 0) continue;
        // Reflections of high lamps land deep in the water; keep them faint.
        const y0 = lamp.mirror;
        if (y0 > h || lamp.r < 1) continue;
        const reach = (y0 - horizon) / (h - horizon);
        if (reach > 0.65) continue;
        const len = lamp.r * h * 0.035;
        const strength =
          on * lamp.dim * Math.min(1, lamp.r / 2) * (0.4 - reach * 0.45 + lift(lamp.x) * 0.4);
        for (let y = y0; y < y0 + len; y += 3) {
          const k = (y - y0) / len;
          const depth = (y - horizon) / (h - horizon);
          const sway =
            (Math.sin(y * 0.11 + t * 1.6 + lamp.seed) +
              Math.sin(y * 0.037 - t * 0.9 + lamp.seed * 2) * 0.6) *
            (0.5 + depth * 2.5);
          const shimmer = (0.5 + 0.5 * Math.sin(t * 2.6 + y * 0.29 + lamp.seed)) ** 2;
          bctx.globalAlpha = strength * (1 - k) ** 1.6 * shimmer;
          const width = lamp.r * (1.3 + depth * 3) * (0.7 + 0.5 * Math.sin(y * 0.5 + t * 3));
          bctx.fillRect(lamp.x - width / 2 + sway, y, width, 1.5);
        }
      }
      bctx.globalAlpha = 1;

      bctx.globalCompositeOperation = "source-over";
      if (!shipAhead) drawShip(bctx, scene, t);
      bctx.fillStyle = scene.shade;
      bctx.fillRect(0, horizon, w, h - horizon);

      fctx.setTransform(1, 0, 0, 1, 0, 0);
      fctx.clearRect(0, 0, front.width, front.height);
      fctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      fctx.globalCompositeOperation = "source-over";
      fctx.drawImage(scene.bridge, 0, 0, w, h);
      if (shipAhead) drawShip(fctx, scene, t);
      fctx.globalCompositeOperation = "lighter";
      for (const lamp of lamps) {
        const on = ignition(lamp, elapsed);
        if (on <= 0) continue;
        const near = lift(lamp.x);
        const size = lamp.r * (14 + near * 10);
        fctx.globalAlpha = on * lamp.dim * (0.8 + near * 0.2);
        fctx.drawImage(sprite, lamp.x - size / 2, lamp.y - size / 2, size, size);
      }
      drawTraffic(fctx, scene, t, sprite, beacon);
      const blink = still.matches ? 1 : 0.5 + 0.5 * Math.sin(t * 2.4);
      for (const b of scene.beacons) {
        fctx.globalAlpha = 0.35 + blink * 0.65;
        fctx.fillStyle = "#ff4b3e";
        fctx.beginPath();
        const r = Math.max(1, Math.min(2.4, (scene.camera.focal * 3) / b.z));
        fctx.arc(b.x, b.y, r, 0, Math.PI * 2);
        fctx.fill();
        fctx.globalAlpha = blink * 0.5;
        const size = r * 16;
        fctx.drawImage(beacon, b.x - size / 2, b.y - size / 2, size, size);
      }
      fctx.globalAlpha = 1;
    };

    const loop = (now: number) => {
      draw(now);
      raf = visible && !still.matches ? requestAnimationFrame(loop) : 0;
    };
    const run = () => {
      if (!raf) raf = requestAnimationFrame(loop);
    };

    // Aim the near tower at the gap between first and last name, and widen
    // that gap until the tower fits, so it frames the name instead of hiding
    // a letter.
    const nameGap = (left: number) => {
      const text = root.querySelector("h1")?.firstChild;
      const space = text?.textContent?.indexOf(" ") ?? -1;
      if (!text || space < 1) return undefined;
      const range = document.createRange();
      range.setStart(text, 0);
      range.setEnd(text, 1);
      const first = range.getBoundingClientRect();
      range.setStart(text, space + 1);
      range.setEnd(text, space + 2);
      const last = range.getBoundingClientRect();
      range.setStart(text, space);
      range.setEnd(text, space + 1);
      const gap = range.getBoundingClientRect();
      if (Math.abs(first.top - last.top) > 4) return undefined;
      return { center: gap.left + gap.width / 2 - left, width: gap.width };
    };

    const fitName = (left: number, width: number, height: number) => {
      const name = root.querySelector("h1");
      if (!name) return undefined;
      name.style.wordSpacing = "";
      let gap = nameGap(left);
      for (let i = 0; i < 3 && gap; i++) {
        const camera = makeCamera(width, height, horizonFor(width, height), gap.center);
        const need = nearTowerWidth(camera) * 1.3;
        if (gap.width >= need) break;
        const current = parseFloat(getComputedStyle(name).wordSpacing) || 0;
        name.style.wordSpacing = `${current + need - gap.width}px`;
        gap = nameGap(left);
      }
      return gap?.center;
    };

    // Aiming the tower depends on the name's real width, so hold the first
    // draw until the web font is in (or a short timeout passes).
    let fontsSettled = false;
    const resize = () => {
      const { width, height, left } = root.getBoundingClientRect();
      if (!fontsSettled || !width || !height) return;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      for (const canvas of [back, front]) {
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
      }
      scene = build(width, height, dpr, fitName(left, width, height));
      draw(performance.now());
      front.dataset.drawn = "";
      run();
    };

    const fontsIn = document.fonts?.ready ?? Promise.resolve();
    let fontsLate = false;
    Promise.race([
      fontsIn.then(() => false),
      new Promise<boolean>((done) => setTimeout(() => done(true), 700)),
    ]).then((late) => {
      fontsLate = late;
      fontsSettled = true;
      start = performance.now();
      resize();
    });
    // If the font arrives after the timeout, re-aim the tower at the new gap.
    fontsIn.then(() => fontsLate && resize());
    const sizeObserver = new ResizeObserver(resize);
    sizeObserver.observe(root);
    const viewObserver = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) run();
    });
    viewObserver.observe(root);

    const onMove = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      pointer = event.clientX - root.getBoundingClientRect().left;
    };
    const onLeave = () => {
      pointer = -1;
    };
    const onMotionChange = () => {
      draw(performance.now());
      run();
    };
    root.addEventListener("pointermove", onMove);
    root.addEventListener("pointerleave", onLeave);
    still.addEventListener("change", onMotionChange);

    return () => {
      cancelAnimationFrame(raf);
      sizeObserver.disconnect();
      viewObserver.disconnect();
      root.removeEventListener("pointermove", onMove);
      root.removeEventListener("pointerleave", onLeave);
      still.removeEventListener("change", onMotionChange);
    };
  }, []);

  return (
    <div className="scene" ref={rootRef}>
      <canvas className="scene-back" ref={backRef} aria-hidden="true" />
      {children}
      <canvas className="scene-front" ref={frontRef} aria-hidden="true" />
    </div>
  );
}

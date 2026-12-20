const DEG = Math.PI / 180;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/**
 * 27 种标准光学透视与投影定义（来自 Frustum 参考库）
 * 约定相机空间方向 (x, y, z)：x 右、y 上、z 前（z > 0 为视线前方）。
 */
export const PERSPECTIVE_PROJECTIONS = [
  // --- 直线与广角 (5) ---
  {
    id: 'rect_1pt', name: '一点透视', cat: '直线与广角', defaultFov: 75, maxFov: 145, isRectilinear: true,
    presetYaw: 0, presetPitch: 0,
    project: (x, y, z) => (z <= 0.08 ? null : { u: x / z, v: y / z }),
  },
  {
    id: 'rect_2pt', name: '两点透视', cat: '直线与广角', defaultFov: 75, maxFov: 145, isRectilinear: true,
    presetYaw: 32, presetPitch: 0,
    project: (x, y, z) => (z <= 0.08 ? null : { u: x / z, v: y / z }),
  },
  {
    id: 'rect_3pt', name: '三点透视', cat: '直线与广角', defaultFov: 80, maxFov: 145, isRectilinear: true,
    presetYaw: 32, presetPitch: -26,
    project: (x, y, z) => (z <= 0.08 ? null : { u: x / z, v: y / z }),
  },
  {
    id: 'pannini', name: '帕尼尼广角', cat: '直线与广角', defaultFov: 120, maxFov: 210,
    presetPitch: 0,
    project: (x, y, z) => {
      const lon = Math.atan2(x, z);
      const lat = Math.asin(clamp(y, -1, 1));
      const d = 1.0;
      const denom = d + Math.cos(lon);
      if (denom <= 0.12 || Math.abs(lon) > Math.PI * 0.78) return null;
      const s = (d + 1) / denom;
      const v = s * Math.tan(clamp(lat, -1.42, 1.42));
      if (Math.abs(v) > 8) return null;
      return { u: s * Math.sin(lon), v };
    },
  },
  {
    id: 'pannini_arch', name: '建筑广角帕尼尼', cat: '直线与广角', defaultFov: 110, maxFov: 190,
    project: (x, y, z) => {
      const lon = Math.atan2(x, z);
      const lat = Math.asin(clamp(y, -1, 1));
      const d = 0.55;
      const denom = d + Math.cos(lon);
      if (denom <= 0.15 || Math.abs(lon) > Math.PI * 0.68) return null;
      const s = (d + 1) / denom;
      const v = s * Math.tan(clamp(lat, -1.4, 1.4));
      if (Math.abs(v) > 8) return null;
      return { u: s * Math.sin(lon), v };
    },
  },

  // --- 鱼眼与球面 (7) ---
  {
    id: 'stereographic', name: '五点/球极平面', cat: '鱼眼与球面', defaultFov: 150, maxFov: 310,
    project: (x, y, z) => {
      const theta = Math.acos(clamp(z, -1, 1));
      if (theta > Math.PI * 0.94) return null;
      const r2d = Math.hypot(x, y);
      if (r2d < 1e-7) return { u: 0, v: 0 };
      const r = 2 * Math.tan(theta * 0.5);
      return { u: (x / r2d) * r, v: (y / r2d) * r };
    },
  },
  {
    id: 'equidistant', name: '等距鱼眼', cat: '鱼眼与球面', defaultFov: 180, maxFov: 360,
    project: (x, y, z) => {
      const theta = Math.acos(clamp(z, -1, 1));
      const r2d = Math.hypot(x, y);
      if (r2d < 1e-7) return { u: 0, v: 0 };
      return { u: (x / r2d) * theta, v: (y / r2d) * theta };
    },
  },
  {
    id: 'equisolid', name: '等立体角鱼眼', cat: '鱼眼与球面', defaultFov: 180, maxFov: 360,
    project: (x, y, z) => {
      const theta = Math.acos(clamp(z, -1, 1));
      const r2d = Math.hypot(x, y);
      if (r2d < 1e-7) return { u: 0, v: 0 };
      const r = 2 * Math.sin(theta * 0.5);
      return { u: (x / r2d) * r, v: (y / r2d) * r };
    },
  },
  {
    id: 'ortho_sphere', name: '正交球面/水晶球', cat: '鱼眼与球面', defaultFov: 180, maxFov: 180,
    project: (x, y, z) => (z < -0.02 ? null : { u: x, v: y }),
  },
  {
    id: 'thoby', name: '托比艺术鱼眼', cat: '鱼眼与球面', defaultFov: 180, maxFov: 300,
    project: (x, y, z) => {
      const theta = Math.acos(clamp(z, -1, 1));
      if (theta > Math.PI * 0.9) return null;
      const r2d = Math.hypot(x, y);
      if (r2d < 1e-7) return { u: 0, v: 0 };
      const r = 1.47 * Math.sin(0.713 * theta);
      return { u: (x / r2d) * r, v: (y / r2d) * r };
    },
  },
  {
    id: 'six_point', name: '六点全向球面', cat: '鱼眼与球面', defaultFov: 320, maxFov: 360,
    project: (x, y, z) => {
      const theta = Math.acos(clamp(z, -1, 1));
      const r2d = Math.hypot(x, y);
      if (r2d < 1e-7) return { u: 0, v: 0 };
      const r = theta * 0.72 + 0.55 * Math.sin(theta * 0.5);
      return { u: (x / r2d) * r, v: (y / r2d) * r };
    },
  },
  {
    id: 'tiny_planet', name: '小行星透视', cat: '鱼眼与球面', defaultFov: 260, maxFov: 340,
    project: (x, y, z) => {
      const nx = x;
      const ny = -z;
      const nz = y;
      const theta = Math.acos(clamp(nz, -1, 1));
      if (theta > Math.PI * 0.92) return null;
      const r2d = Math.hypot(nx, ny);
      if (r2d < 1e-7) return { u: 0, v: 0 };
      const r = 1.6 * Math.tan(theta * 0.48);
      return { u: (nx / r2d) * r, v: (ny / r2d) * r };
    },
  },

  // --- 柱面与全景 (6) ---
  {
    id: 'cyl_h', name: '四点水平柱面', cat: '柱面与全景', defaultFov: 150, maxFov: 360,
    project: (x, y, z) => {
      const lon = Math.atan2(x, z);
      const horiz = Math.hypot(x, z);
      if (horiz < 0.08) return null;
      const v = y / horiz;
      if (Math.abs(v) > 5.5) return null;
      return { u: lon, v };
    },
  },
  {
    id: 'cyl_v', name: '四点垂直柱面', cat: '柱面与全景', defaultFov: 150, maxFov: 360,
    project: (x, y, z) => {
      const lat = Math.atan2(y, z);
      const vert = Math.hypot(y, z);
      if (vert < 0.08) return null;
      const u = x / vert;
      if (Math.abs(u) > 5.5) return null;
      return { u, v: lat };
    },
  },
  {
    id: 'equirect', name: '等距全景展开', cat: '柱面与全景', defaultFov: 240, maxFov: 360,
    project: (x, y, z) => ({ u: Math.atan2(x, z), v: Math.asin(clamp(y, -1, 1)) }),
  },
  {
    id: 'mercator', name: '墨卡托柱面', cat: '柱面与全景', defaultFov: 200, maxFov: 360,
    project: (x, y, z) => {
      const lat = Math.asin(clamp(y, -0.995, 0.995));
      if (Math.abs(lat) > 1.42) return null;
      return { u: Math.atan2(x, z), v: Math.log(Math.tan(Math.PI / 4 + lat / 2)) };
    },
  },
  {
    id: 'lambert_cyl', name: '兰伯特等积柱面', cat: '柱面与全景', defaultFov: 220, maxFov: 360,
    project: (x, y, z) => ({ u: Math.atan2(x, z), v: y }),
  },
  {
    id: 'miller', name: '米勒柱面透视', cat: '柱面与全景', defaultFov: 220, maxFov: 360,
    project: (x, y, z) => {
      const lat = Math.asin(clamp(y, -1, 1));
      return { u: Math.atan2(x, z), v: 1.25 * Math.log(Math.tan(Math.PI / 4 + 0.4 * lat)) };
    },
  },

  // --- 伪柱面与艺术 (5) ---
  {
    id: 'aitoff', name: '艾托夫椭圆全景', cat: '伪柱面与艺术', defaultFov: 260, maxFov: 360,
    project: (x, y, z) => {
      const lon = Math.atan2(x, z);
      const lat = Math.asin(clamp(y, -1, 1));
      const alpha = Math.acos(clamp(Math.cos(lat) * Math.cos(lon * 0.5), -1, 1));
      const sinc = alpha < 1e-6 ? 1 : Math.sin(alpha) / alpha;
      return { u: (2 * Math.cos(lat) * Math.sin(lon * 0.5)) / sinc, v: Math.sin(lat) / sinc };
    },
  },
  {
    id: 'hammer', name: '哈默等积椭圆', cat: '伪柱面与艺术', defaultFov: 260, maxFov: 360,
    project: (x, y, z) => {
      const lon = Math.atan2(x, z);
      const lat = Math.asin(clamp(y, -1, 1));
      const denom = Math.sqrt(Math.max(1e-6, 1 + Math.cos(lat) * Math.cos(lon * 0.5)));
      return {
        u: (2 * Math.SQRT2 * Math.cos(lat) * Math.sin(lon * 0.5)) / denom,
        v: (Math.SQRT2 * Math.sin(lat)) / denom,
      };
    },
  },
  {
    id: 'sinusoidal', name: '正弦曲面透视', cat: '伪柱面与艺术', defaultFov: 260, maxFov: 360,
    project: (x, y, z) => {
      const lon = Math.atan2(x, z);
      const lat = Math.asin(clamp(y, -1, 1));
      return { u: lon * Math.cos(lat), v: lat };
    },
  },
  {
    id: 'mollweide', name: '摩尔魏特椭圆', cat: '伪柱面与艺术', defaultFov: 260, maxFov: 360,
    project: (x, y, z) => {
      const lon = Math.atan2(x, z);
      const lat = Math.asin(clamp(y, -1, 1));
      let t = lat;
      const target = Math.PI * Math.sin(lat);
      for (let i = 0; i < 4; i++) {
        const dt = (2 * t + Math.sin(2 * t) - target) / (2 + 2 * Math.cos(2 * t) + 1e-5);
        t -= dt;
      }
      return { u: (2 * Math.SQRT2 / Math.PI) * lon * Math.cos(t), v: Math.SQRT2 * Math.sin(t) };
    },
  },
  {
    id: 'dual_fisheye', name: '双半球鱼眼', cat: '伪柱面与艺术', defaultFov: 260, maxFov: 360,
    project: (x, y, z) => {
      if (z >= 0) {
        const theta = Math.acos(clamp(z, -1, 1));
        const r2d = Math.hypot(x, y);
        const r = r2d < 1e-7 ? 0 : theta / (Math.PI * 0.5);
        return { u: -1.12 + (r2d < 1e-7 ? 0 : (x / r2d) * r), v: r2d < 1e-7 ? 0 : (y / r2d) * r, hemi: 0 };
      }
      const theta = Math.acos(clamp(-z, -1, 1));
      const r2d = Math.hypot(-x, y);
      const r = r2d < 1e-7 ? 0 : theta / (Math.PI * 0.5);
      return { u: 1.12 + (r2d < 1e-7 ? 0 : (-x / r2d) * r), v: r2d < 1e-7 ? 0 : (y / r2d) * r, hemi: 1 };
    },
  },

  // --- 平行与畸变 (4) ---
  {
    id: 'axon_iso', name: '等轴测平行', cat: '平行与畸变', defaultFov: 80, maxFov: 180, isParallel: true,
    renderFov: 24, presetYaw: 45, presetPitch: -35,
    project: (x, y) => ({ u: x, v: y }),
  },
  {
    id: 'oblique', name: '斜二测/骑士透视', cat: '平行与畸变', defaultFov: 80, maxFov: 180, isParallel: true,
    renderFov: 32, presetYaw: 22, presetPitch: -12,
    project: (x, y, z) => ({ u: x + 0.45 * z, v: y + 0.45 * z }),
  },
  {
    id: 'barrel', name: '桶形广角混合', cat: '平行与畸变', defaultFov: 115, maxFov: 220,
    renderFov: 108,
    project: (x, y, z) => {
      const theta = Math.acos(clamp(z, -1, 1));
      if (theta > Math.PI * 0.78) return null;
      const r2d = Math.hypot(x, y);
      if (r2d < 1e-7) return { u: 0, v: 0 };
      const r = Math.tan(theta * 0.68) / 0.68;
      return { u: (x / r2d) * r, v: (y / r2d) * r };
    },
  },
  {
    id: 'pincushion', name: '枕形反曲透视', cat: '平行与畸变', defaultFov: 70, maxFov: 130,
    project: (x, y, z) => {
      if (z <= 0.18) return null;
      const u0 = x / z;
      const v0 = y / z;
      const r2 = u0 * u0 + v0 * v0;
      const k = 1 + 0.24 * Math.min(r2, 4);
      return { u: u0 * k, v: v0 * k };
    },
  },
];

export const PERSPECTIVE_MAP = Object.fromEntries(PERSPECTIVE_PROJECTIONS.map((p) => [p.id, p]));

export const PERSPECTIVE_GROUPS = (() => {
  const groups = [];
  const byCat = new Map();
  PERSPECTIVE_PROJECTIONS.forEach((p) => {
    let g = byCat.get(p.cat);
    if (!g) {
      g = { cat: p.cat, items: [] };
      byCat.set(p.cat, g);
      groups.push(g);
    }
    g.items.push(p);
  });
  return groups;
})();

const UNIT_STEPS = 128;
const UNIT_COS = new Float32Array(UNIT_STEPS + 1);
const UNIT_SIN = new Float32Array(UNIT_STEPS + 1);
for (let i = 0; i <= UNIT_STEPS; i++) {
  const a = (i / UNIT_STEPS) * Math.PI * 2;
  UNIT_COS[i] = Math.cos(a);
  UNIT_SIN[i] = Math.sin(a);
}

const GUIDE_COLORS = {
  x: '#fb7185',
  y: '#34d399',
  z: '#38bdf8',
  horizon: '#fbbf24',
  fov: '#f97316',
};

function drawPillLabel(ctx, x, y, text, color) {
  ctx.save();
  ctx.font = '600 10px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif';
  const tw = ctx.measureText(text).width;
  const pw = tw + 11;
  const ph = 16;
  ctx.fillStyle = 'rgba(18, 18, 22, 0.84)';
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x - pw / 2, y - ph / 2, pw, ph, ph / 2);
  } else {
    ctx.rect(x - pw / 2, y - ph / 2, pw, ph);
  }
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y + 0.5);
  ctx.restore();
}

function worldToCam(wx, wy, wz, basis) {
  return {
    x: wx * basis.right.x + wy * basis.right.y + wz * basis.right.z,
    y: wx * basis.up.x + wy * basis.up.y + wz * basis.up.z,
    z: wx * basis.fwd.x + wy * basis.fwd.y + wz * basis.fwd.z,
  };
}

function getScaleFactor(proj, width, height, fovDeg) {
  if (proj.isRectilinear) {
    const vHalf = (clamp(fovDeg, 10, 165) * 0.5) * DEG;
    return (height * 0.5) / Math.max(0.05, Math.tan(vHalf));
  }
  const minDim = Math.min(width, height);
  if (proj.isParallel) {
    return (minDim * 0.42) / Math.max(0.25, fovDeg / 75);
  }
  const halfFovRad = (clamp(fovDeg, 15, 360) * 0.5) * DEG;
  const sample = proj.project(Math.sin(halfFovRad), 0, Math.cos(halfFovRad));
  const refR = sample && Number.isFinite(sample.u) && Math.abs(sample.u) > 0.05 ? Math.abs(sample.u) : 1.0;
  return (minDim * 0.44) / refR;
}

/**
 * 渲染标准透视参考线叠加层（与 Three.js 实时相机完全同步）
 * @param {HTMLCanvasElement} canvas
 * @param {object} opts
 * @param {string} opts.projId
 * @param {{ right:{x,y,z}, up:{x,y,z}, fwd:{x,y,z} }} opts.basis
 * @param {number} opts.fovDeg
 * @param {number} [opts.opacity=0.48]
 * @param {boolean} [opts.showFovRings=true]
 * @param {boolean} [opts.showVpMarkers=true]
 * @param {boolean} [opts.showHorizon=true]
 * @param {number} [opts.gridDensity=12]
 */
export function renderPerspectiveGuideOverlay(canvas, opts) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const width = canvas.clientWidth || window.innerWidth;
  const height = canvas.clientHeight || window.innerHeight;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const targetW = Math.max(1, Math.round(width * dpr));
  const targetH = Math.max(1, Math.round(height * dpr));
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  const proj = PERSPECTIVE_MAP[opts?.projId];
  if (!proj || !opts?.basis) return;

  const {
    basis,
    fovDeg = 53,
    opacity = 0.48,
    showFovRings = true,
    showVpMarkers = true,
    showHorizon = true,
    gridDensity = 12,
  } = opts;

  const cx0 = width * 0.5;
  const cy0 = height * 0.5;
  const scale = getScaleFactor(proj, width, height, fovDeg);
  const maxJump = Math.min(width, height) * 0.28;

  const projectWorldDir = (wx, wy, wz) => {
    const c = worldToCam(wx, wy, wz, basis);
    const p = proj.project(c.x, c.y, c.z);
    if (!p || !Number.isFinite(p.u) || !Number.isFinite(p.v)) return null;
    return {
      x: cx0 + p.u * scale,
      y: cy0 - p.v * scale,
      hemi: p.hemi,
    };
  };

  if (proj.isParallel) {
    const drawParallelAxis = (dir, ortho, color) => {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.globalAlpha = opacity;
      const count = Math.max(4, Math.min(12, Math.round(gridDensity * 0.75)));
      for (let i = -count; i <= count; i++) {
        const ax = ortho.x * i * 0.25 - dir.x * 4;
        const ay = ortho.y * i * 0.25 - dir.y * 4;
        const az = ortho.z * i * 0.25 - dir.z * 4;
        const bx = ortho.x * i * 0.25 + dir.x * 4;
        const by = ortho.y * i * 0.25 + dir.y * 4;
        const bz = ortho.z * i * 0.25 + dir.z * 4;
        const c1 = worldToCam(ax, ay, az, basis);
        const c2 = worldToCam(bx, by, bz, basis);
        const p1 = proj.project(c1.x, c1.y, c1.z);
        const p2 = proj.project(c2.x, c2.y, c2.z);
        if (!p1 || !p2) continue;
        ctx.beginPath();
        ctx.moveTo(cx0 + p1.u * scale, cy0 - p1.v * scale);
        ctx.lineTo(cx0 + p2.u * scale, cy0 - p2.v * scale);
        ctx.stroke();
      }
      ctx.restore();
    };
    drawParallelAxis({ x: 1, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }, GUIDE_COLORS.x);
    drawParallelAxis({ x: 0, y: 1, z: 0 }, { x: 1, y: 0, z: 0 }, GUIDE_COLORS.y);
    drawParallelAxis({ x: 0, y: 0, z: 1 }, { x: 1, y: 0, z: 0 }, GUIDE_COLORS.z);
  } else {
    const drawGreatCircle = (uVec, vVec, color, lineWidth, alpha) => {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = lineWidth;
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      let prev = null;
      for (let i = 0; i <= UNIT_STEPS; i++) {
        const ca = UNIT_COS[i];
        const sa = UNIT_SIN[i];
        const wx = uVec.x * ca + vVec.x * sa;
        const wy = uVec.y * ca + vVec.y * sa;
        const wz = uVec.z * ca + vVec.z * sa;
        const pt = projectWorldDir(wx, wy, wz);
        if (!pt || Math.abs(pt.x - cx0) > width * 2.5 || Math.abs(pt.y - cy0) > height * 2.5) {
          prev = null;
          continue;
        }
        if (prev && prev.hemi === pt.hemi && Math.hypot(pt.x - prev.x, pt.y - prev.y) < maxJump) {
          ctx.lineTo(pt.x, pt.y);
        } else {
          ctx.moveTo(pt.x, pt.y);
        }
        prev = pt;
      }
      ctx.stroke();
      ctx.restore();
    };

    const N = gridDensity;
    for (let i = 0; i < N; i++) {
      const ang = (i / N) * Math.PI;
      const isMain = i === 0 || i === N / 2;
      drawGreatCircle(
        { x: 1, y: 0, z: 0 },
        { x: 0, y: Math.cos(ang), z: Math.sin(ang) },
        GUIDE_COLORS.x,
        isMain ? 1.5 : 0.95,
        isMain ? Math.min(0.95, opacity * 1.55) : opacity
      );
      drawGreatCircle(
        { x: 0, y: 1, z: 0 },
        { x: Math.cos(ang), y: 0, z: Math.sin(ang) },
        GUIDE_COLORS.y,
        isMain ? 1.5 : 0.95,
        isMain ? Math.min(0.95, opacity * 1.55) : opacity
      );
      drawGreatCircle(
        { x: 0, y: 0, z: 1 },
        { x: Math.cos(ang), y: Math.sin(ang), z: 0 },
        GUIDE_COLORS.z,
        isMain ? 1.5 : 0.95,
        isMain ? Math.min(0.95, opacity * 1.55) : opacity
      );
    }

    if (showHorizon) {
      drawGreatCircle(
        { x: 1, y: 0, z: 0 },
        { x: 0, y: 0, z: 1 },
        GUIDE_COLORS.horizon,
        1.8,
        Math.min(0.95, opacity + 0.32)
      );
      const hp = projectWorldDir(basis.right.x, 0, basis.right.z);
      if (hp && hp.y > 24 && hp.y < height - 24) {
        drawPillLabel(ctx, Math.min(width - 48, cx0 + Math.min(width, height) * 0.38), hp.y, '视平线', GUIDE_COLORS.horizon);
      }
    }

    if (showFovRings) {
      const rings = [
        { deg: 90, color: GUIDE_COLORS.x },
        { deg: 180, color: GUIDE_COLORS.y },
        { deg: 270, color: GUIDE_COLORS.z },
        { deg: 360, color: GUIDE_COLORS.fov },
      ];
      rings.forEach((ring) => {
        if (ring.deg > fovDeg + 45) return;
        const halfRad = (ring.deg * 0.5) * DEG;
        const s = Math.sin(halfRad);
        const c = Math.cos(halfRad);
        const steps = 96;
        ctx.save();
        ctx.strokeStyle = ring.color;
        ctx.lineWidth = 1.25;
        ctx.globalAlpha = Math.min(0.88, opacity + 0.22);
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        let prev = null;
        let labelPt = null;
        for (let i = 0; i <= steps; i++) {
          const a = (i / steps) * Math.PI * 2;
          const p = proj.project(s * Math.cos(a), s * Math.sin(a), c);
          if (!p || !Number.isFinite(p.u) || !Number.isFinite(p.v)) {
            prev = null;
            continue;
          }
          const sx = cx0 + p.u * scale;
          const sy = cy0 - p.v * scale;
          if (Math.abs(sx - cx0) > width * 2 || Math.abs(sy - cy0) > height * 2) {
            prev = null;
            continue;
          }
          if (i === 12) labelPt = { x: sx, y: sy };
          if (prev && prev.hemi === p.hemi && Math.hypot(sx - prev.x, sy - prev.y) < maxJump) {
            ctx.lineTo(sx, sy);
          } else {
            ctx.moveTo(sx, sy);
          }
          prev = { x: sx, y: sy, hemi: p.hemi };
        }
        ctx.stroke();
        ctx.restore();
        if (labelPt && labelPt.x > 36 && labelPt.x < width - 36 && labelPt.y > 24 && labelPt.y < height - 24) {
          drawPillLabel(ctx, labelPt.x, labelPt.y, `视场 ${ring.deg}°`, ring.color);
        }
      });
    }

    if (showVpMarkers) {
      const vps = [
        { dir: [1, 0, 0], label: '+X', color: GUIDE_COLORS.x },
        { dir: [-1, 0, 0], label: '-X', color: GUIDE_COLORS.x },
        { dir: [0, 1, 0], label: '+Y 天顶', color: GUIDE_COLORS.y },
        { dir: [0, -1, 0], label: '-Y 天底', color: GUIDE_COLORS.y },
        { dir: [0, 0, 1], label: '+Z', color: GUIDE_COLORS.z },
        { dir: [0, 0, -1], label: '-Z', color: GUIDE_COLORS.z },
      ];
      vps.forEach((vp) => {
        const pt = projectWorldDir(vp.dir[0], vp.dir[1], vp.dir[2]);
        if (!pt || pt.x < 16 || pt.x > width - 16 || pt.y < 16 || pt.y > height - 16) return;
        ctx.save();
        ctx.fillStyle = vp.color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(15, 18, 24, 0.9)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.font = '600 10.5px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif';
        ctx.fillStyle = vp.color;
        ctx.fillText(vp.label, pt.x + 7, pt.y + 3.5);
        ctx.restore();
      });
    }
  }
}

export function clearPerspectiveGuideOverlay(canvas) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
}

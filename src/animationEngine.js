/* ============================================================
 * 动画时间轴核心引擎（src/animationEngine.js）
 * - 纯数据与数学插值模块（无 DOM 依赖，可独立进行 Node 单元测试）
 * - 提供：缓动曲线、物体/人物与相机关键帧插值、分镜运镜确定性采样、
 *   围绕选中/锁定目标的运镜与运动关键帧编排、localStorage 持久化工具
 * ==========================================================*/

import { isStaticCameraMove, normalizeCameraMove } from './cameraMoves.js';

export const TIMELINE_STORAGE_PREFIX = 'glb_studio_timeline_v1:';
export const TIMELINE_COLLAPSED_KEY = 'glb_studio_timeline_collapsed_v1';

export const TIMELINE_SPEED_OPTIONS = [0.25, 0.5, 1, 1.5, 2, 3];

export const EASING_OPTIONS = [
  { key: 'easeInOut', label: '缓入缓出' },
  { key: 'linear',    label: '线性' },
  { key: 'easeOut',   label: '缓出' },
  { key: 'easeIn',    label: '缓入' },
  { key: 'hold',      label: '定格跳切' },
];

export const CAMERA_CHOREO_PRESETS = [
  { key: 'orbit_push',  label: '环绕推进', desc: '围绕目标平滑环绕并逐步拉近' },
  { key: 'dolly_in',    label: '平滑推近', desc: '从当前角度稳步推向目标特写' },
  { key: 'pull_reveal', label: '拉远揭示', desc: '从近景后拉展现目标与周边环境' },
  { key: 'low_rise',    label: '低角仰升', desc: '从低位仰拍平滑升起至平视视角' },
  { key: 'side_track',  label: '横移跟拍', desc: '与目标平行横向滑行建立纵深' },
];

export const OBJECT_CHOREO_PRESETS = [
  { key: 'forward_back', label: '前进往返', desc: '沿朝向平滑前行后缓停并折返' },
  { key: 'slide_lr',     label: '水平滑移', desc: '左右横向平滑移动' },
  { key: 'turntable',    label: '原地转身', desc: '原地旋转 360° 展示全方位形态' },
  { key: 'arc_patrol',   label: '弧线巡游', desc: '沿前侧小弧线巡游并转向回位' },
  { key: 'hover_bob',    label: '起伏悬浮', desc: '轻柔上下浮动并带微幅旋转' },
];

export function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function applyEasing(t, easing = 'easeInOut') {
  const u = clamp(Number(t) || 0, 0, 1);
  switch (easing) {
    case 'linear':
      return u;
    case 'easeIn':
      return u * u * u;
    case 'easeOut':
      return 1 - Math.pow(1 - u, 3);
    case 'hold':
      return u >= 1 ? 1 : 0;
    case 'easeInOut':
    default:
      return (1 - Math.cos(Math.PI * u)) / 2;
  }
}

export function normalizeQuatArray(q) {
  const x = Number(q?.[0]) || 0;
  const y = Number(q?.[1]) || 0;
  const z = Number(q?.[2]) || 0;
  const w = Number.isFinite(Number(q?.[3])) ? Number(q[3]) : 1;
  const len = Math.hypot(x, y, z, w);
  if (len < 1e-8) return [0, 0, 0, 1];
  return [x / len, y / len, z / len, w / len];
}

export function slerpQuatArray(qa, qb, t) {
  const a = normalizeQuatArray(qa);
  let b = normalizeQuatArray(qb);
  let dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  if (dot < 0) {
    dot = -dot;
    b = [-b[0], -b[1], -b[2], -b[3]];
  }
  const u = clamp(t, 0, 1);
  if (dot > 0.9995) {
    return normalizeQuatArray([
      lerp(a[0], b[0], u),
      lerp(a[1], b[1], u),
      lerp(a[2], b[2], u),
      lerp(a[3], b[3], u),
    ]);
  }
  const theta0 = Math.acos(clamp(dot, -1, 1));
  const theta = theta0 * u;
  const sinTheta = Math.sin(theta);
  const sinTheta0 = Math.sin(theta0);
  const s0 = Math.cos(theta) - dot * sinTheta / sinTheta0;
  const s1 = sinTheta / sinTheta0;
  return normalizeQuatArray([
    s0 * a[0] + s1 * b[0],
    s0 * a[1] + s1 * b[1],
    s0 * a[2] + s1 * b[2],
    s0 * a[3] + s1 * b[3],
  ]);
}

function catmullRom1D(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (
    (2 * p1)
    + (-p0 + p2) * t
    + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2
    + (-p0 + 3 * p1 - 3 * p2 + p3) * t3
  );
}

function interpVec3(keyframes, idx0, idx1, u, field, useSpline = true) {
  const v1 = keyframes[idx0][field];
  const v2 = keyframes[idx1][field];
  if (!useSpline || keyframes.length < 3) {
    return [lerp(v1[0], v2[0], u), lerp(v1[1], v2[1], u), lerp(v1[2], v2[2], u)];
  }
  const v0 = keyframes[Math.max(0, idx0 - 1)][field];
  const v3 = keyframes[Math.min(keyframes.length - 1, idx1 + 1)][field];
  return [
    catmullRom1D(v0[0], v1[0], v2[0], v3[0], u),
    catmullRom1D(v0[1], v1[1], v2[1], v3[1], u),
    catmullRom1D(v0[2], v1[2], v2[2], v3[2], u),
  ];
}

export function sortKeyframes(list) {
  if (!Array.isArray(list)) return [];
  return [...list].sort((a, b) => (Number(a.time) || 0) - (Number(b.time) || 0));
}

export function normalizeVec3(v, fallback = [0, 0, 0]) {
  return [
    Number.isFinite(Number(v?.[0])) ? Number(v[0]) : fallback[0],
    Number.isFinite(Number(v?.[1])) ? Number(v[1]) : fallback[1],
    Number.isFinite(Number(v?.[2])) ? Number(v[2]) : fallback[2],
  ];
}

export function makeKeyframeId(prefix = 'kf') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function formatTimecode(sec) {
  const s = Math.max(0, Number(sec) || 0);
  const mins = Math.floor(s / 60);
  const rem = s - mins * 60;
  const whole = Math.floor(rem);
  const cs = Math.floor((rem - whole) * 100 + 1e-6);
  return `${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${String(Math.min(99, cs)).padStart(2, '0')}`;
}

export function formatShortSec(sec) {
  const s = Math.max(0, Number(sec) || 0);
  return Number.isInteger(s) ? `${s}s` : `${s.toFixed(1)}s`;
}

/**
 * 归一化物体/人物变换关键帧
 */
export function normalizeObjectKeyframe(kf) {
  if (!kf) return null;
  return {
    id: String(kf.id || makeKeyframeId('okf')),
    time: Math.max(0, Number(kf.time) || 0),
    pos: normalizeVec3(kf.pos, [0, 0, 0]),
    quat: normalizeQuatArray(kf.quat),
    scale: normalizeVec3(kf.scale, [1, 1, 1]),
    easing: EASING_OPTIONS.some((e) => e.key === kf.easing) ? kf.easing : 'easeInOut',
  };
}

/**
 * 归一化相机关键帧
 */
export function normalizeCameraKeyframe(kf) {
  if (!kf) return null;
  return {
    id: String(kf.id || makeKeyframeId('ckf')),
    time: Math.max(0, Number(kf.time) || 0),
    pos: normalizeVec3(kf.pos, [0, 2, 5]),
    target: normalizeVec3(kf.target, [0, 0, 0]),
    fov: clamp(Number(kf.fov) || 53, 8, 150),
    roll: clamp(Number(kf.roll) || 0, -180, 180),
    easing: EASING_OPTIONS.some((e) => e.key === kf.easing) ? kf.easing : 'easeInOut',
  };
}

/**
 * 对物体/人物关键帧轨进行任意时间点采样（支持前跳、倒放与精准拖拽）
 */
export function sampleObjectTrack(rawList, timeSec) {
  const list = sortKeyframes(rawList);
  if (!list.length) return null;
  const t = Math.max(0, Number(timeSec) || 0);
  if (list.length === 1 || t <= list[0].time) {
    const k = list[0];
    return { pos: [...k.pos], quat: [...k.quat], scale: [...k.scale] };
  }
  const last = list[list.length - 1];
  if (t >= last.time) {
    return { pos: [...last.pos], quat: [...last.quat], scale: [...last.scale] };
  }
  let idx0 = 0;
  for (let i = 0; i < list.length - 1; i++) {
    if (t >= list[i].time && t <= list[i + 1].time) {
      idx0 = i;
      break;
    }
  }
  const k0 = list[idx0];
  const k1 = list[idx0 + 1];
  const span = Math.max(1e-6, k1.time - k0.time);
  const rawU = clamp((t - k0.time) / span, 0, 1);
  const easing = k0.easing || 'easeInOut';
  const u = applyEasing(rawU, easing);
  const useSpline = easing !== 'linear' && easing !== 'hold' && list.length >= 3;

  return {
    pos: easing === 'hold' ? [...k0.pos] : interpVec3(list, idx0, idx0 + 1, u, 'pos', useSpline),
    quat: easing === 'hold' ? [...k0.quat] : slerpQuatArray(k0.quat, k1.quat, u),
    scale: easing === 'hold' ? [...k0.scale] : interpVec3(list, idx0, idx0 + 1, u, 'scale', false),
  };
}

/**
 * 对相机关键帧轨进行任意时间点采样
 */
export function sampleCameraTrack(rawList, timeSec) {
  const list = sortKeyframes(rawList);
  if (!list.length) return null;
  const t = Math.max(0, Number(timeSec) || 0);
  if (list.length === 1 || t <= list[0].time) {
    const k = list[0];
    return { pos: [...k.pos], target: [...k.target], fov: k.fov, roll: k.roll };
  }
  const last = list[list.length - 1];
  if (t >= last.time) {
    return { pos: [...last.pos], target: [...last.target], fov: last.fov, roll: last.roll };
  }
  let idx0 = 0;
  for (let i = 0; i < list.length - 1; i++) {
    if (t >= list[i].time && t <= list[i + 1].time) {
      idx0 = i;
      break;
    }
  }
  const k0 = list[idx0];
  const k1 = list[idx0 + 1];
  const span = Math.max(1e-6, k1.time - k0.time);
  const rawU = clamp((t - k0.time) / span, 0, 1);
  const easing = k0.easing || 'easeInOut';
  const u = applyEasing(rawU, easing);
  const useSpline = easing !== 'linear' && easing !== 'hold' && list.length >= 3;

  // roll 取最短角差插值
  let dRoll = (k1.roll - k0.roll) % 360;
  if (dRoll > 180) dRoll -= 360;
  if (dRoll < -180) dRoll += 360;

  return {
    pos: easing === 'hold' ? [...k0.pos] : interpVec3(list, idx0, idx0 + 1, u, 'pos', useSpline),
    target: easing === 'hold' ? [...k0.target] : interpVec3(list, idx0, idx0 + 1, u, 'target', useSpline),
    fov: easing === 'hold' ? k0.fov : lerp(k0.fov, k1.fov, u),
    roll: easing === 'hold' ? k0.roll : k0.roll + dRoll * u,
  };
}

/**
 * 向量基础运算（无 Three.js 依赖，用于确定性分镜运镜采样与预设编排）
 */
function vSub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function vAdd(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
function vScale(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; }
function vLen(a) { return Math.hypot(a[0], a[1], a[2]); }
function vNorm(a, fb = [0, 0, 1]) {
  const l = vLen(a);
  return l > 1e-6 ? [a[0] / l, a[1] / l, a[2] / l] : [...fb];
}
function vCross(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}
function vRotAxis(v, axis, rad) {
  const k = vNorm(axis, [0, 1, 0]);
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const dot = k[0] * v[0] + k[1] * v[1] + k[2] * v[2];
  const cr = vCross(k, v);
  return [
    v[0] * c + cr[0] * s + k[0] * dot * (1 - c),
    v[1] * c + cr[1] * s + k[1] * dot * (1 - c),
    v[2] * c + cr[2] * s + k[2] * dot * (1 - c),
  ];
}
function vLerp(a, b, t) {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}
function quatFromAxisAngleY(rad) {
  const h = rad * 0.5;
  return [0, Math.sin(h), 0, Math.cos(h)];
}
function mulQuat(a, b) {
  const [ax, ay, az, aw] = a;
  const [bx, by, bz, bw] = b;
  return normalizeQuatArray([
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ]);
}
function rotateVecByQuat(v, q) {
  const [qx, qy, qz, qw] = normalizeQuatArray(q);
  const ix = qw * v[0] + qy * v[2] - qz * v[1];
  const iy = qw * v[1] + qz * v[0] - qx * v[2];
  const iz = qw * v[2] + qx * v[1] - qy * v[0];
  const iw = -qx * v[0] - qy * v[1] - qz * v[2];
  return [
    ix * qw + iw * -qx + iy * -qz - iz * -qy,
    iy * qw + iw * -qy + iz * -qx - ix * -qz,
    iz * qw + iw * -qz + ix * -qy - iy * -qx,
  ];
}

const WORLD_UP = [0, 1, 0];

/**
 * 分镜运镜确定性采样：给定 shot 与归一化进度 rawT ∈ [0,1] 返回精确机位姿态
 * 支持正向播放、倒放与时间轴任意位置拖拽预览
 */
export function evaluateStoryboardCameraPose(shot, rawT, { fallbackPose = null, loop = false, elapsedSec = 0 } = {}) {
  const moveType = normalizeCameraMove(shot?.cameraMove);
  const basePos = Array.isArray(shot?.camera?.position)
    ? normalizeVec3(shot.camera.position, [0, 2, 5])
    : normalizeVec3(fallbackPose?.pos, [0, 2, 5]);
  const baseTarget = Array.isArray(shot?.camera?.target)
    ? normalizeVec3(shot.camera.target, [0, 0, 0])
    : normalizeVec3(fallbackPose?.target, [0, 0, 0]);
  const baseRoll = Number.isFinite(shot?.camera?.roll)
    ? Number(shot.camera.roll)
    : (Number(fallbackPose?.roll) || 0);
  const baseFov = Number.isFinite(shot?.camera?.fov) && shot.camera.fov > 0
    ? Number(shot.camera.fov)
    : (Number(fallbackPose?.fov) || 53);

  if (isStaticCameraMove(moveType)) {
    return { pos: basePos, target: baseTarget, fov: baseFov, roll: baseRoll };
  }

  const u = clamp(rawT, 0, 1);
  const eased = loop ? u : applyEasing(u, 'easeInOut');
  const offset = vSub(basePos, baseTarget);
  const baseDist = Math.max(vLen(offset), 0.25);
  const dirToCam = vNorm(offset, [0, 0, 1]);
  const fwd = vNorm(vSub(baseTarget, basePos), [0, 0, -1]);
  let right = vCross(fwd, WORLD_UP);
  right = vLen(right) < 1e-6 ? [1, 0, 0] : vNorm(right, [1, 0, 0]);

  let pos = [...basePos];
  let target = [...baseTarget];
  let roll = baseRoll;
  let fov = baseFov;
  const deg = Math.PI / 180;

  switch (moveType) {
    case '向上俯仰': {
      const pitchDeg = lerp(-14, 10, eased);
      const rotFwd = vRotAxis(fwd, right, pitchDeg * deg);
      target = vAdd(basePos, vScale(rotFwd, baseDist));
      break;
    }
    case '向右摇镜': {
      const yawDeg = lerp(16, 0, eased);
      const rotFwd = vRotAxis(fwd, WORLD_UP, yawDeg * deg);
      target = vAdd(basePos, vScale(rotFwd, baseDist));
      break;
    }
    case '推轨/前推': {
      const dist = lerp(baseDist, Math.max(0.18, baseDist * 0.64), eased);
      pos = vAdd(baseTarget, vScale(dirToCam, dist));
      break;
    }
    case '拉轨/后拉': {
      const dist = lerp(baseDist, baseDist * 1.44, eased);
      pos = vAdd(baseTarget, vScale(dirToCam, dist));
      break;
    }
    case '向左横移': {
      const slide = -baseDist * 0.30 * eased;
      pos = vAdd(pos, vScale(right, slide));
      target = vAdd(target, vScale(right, slide));
      break;
    }
    case '斜向跟进': {
      const startOff = vRotAxis(vScale(dirToCam, baseDist * 1.25), WORLD_UP, -22 * deg);
      const endOff = vScale(dirToCam, Math.max(0.2, baseDist * 0.78));
      pos = vAdd(baseTarget, vLerp(startOff, endOff, eased));
      break;
    }
    case '平行跟随': {
      const travel = baseDist * 0.32 * (eased - 0.5);
      pos = vAdd(pos, vScale(right, travel));
      target = vAdd(target, vScale(right, travel));
      break;
    }
    case '水平侧滑': {
      const glide = baseDist * 0.28 * eased;
      pos = vAdd(pos, vScale(right, glide));
      target = vAdd(target, vScale(right, glide));
      break;
    }
    case '手持摄影': {
      const t = elapsedSec || (u * 4);
      const sx = Math.sin(t * 2.7) * 0.012 + Math.sin(t * 6.1) * 0.004;
      const sy = Math.cos(t * 2.1) * 0.010 + Math.sin(t * 5.3) * 0.003;
      const sway = Math.sin(eased * Math.PI * 2) * 0.028;
      pos = vAdd(pos, vScale(right, (sx + sway) * baseDist * 0.35));
      pos = vAdd(pos, vScale(WORLD_UP, sy * baseDist * 0.35));
      target = vAdd(target, vScale(right, sx * baseDist * 0.22));
      target = vAdd(target, vScale(WORLD_UP, sy * baseDist * 0.22));
      roll = baseRoll + Math.sin(t * 1.9) * 0.9;
      break;
    }
    case '升降臂上升': {
      const rise = baseDist * 0.28 * eased;
      pos[1] += rise;
      target[1] += rise * 0.86;
      break;
    }
    case '弧线环绕': {
      const angle = (loop ? u * 36 : eased * 25) * deg;
      pos = vAdd(baseTarget, vRotAxis(vScale(dirToCam, baseDist), WORLD_UP, angle));
      break;
    }
    case '无人机俯冲逼近': {
      const startPos = vAdd(vAdd(baseTarget, vScale(dirToCam, baseDist * 1.55)), vScale(right, baseDist * 0.28));
      startPos[1] += baseDist * 0.65;
      const endPos = vAdd(baseTarget, vScale(dirToCam, Math.max(0.25, baseDist * 0.85)));
      endPos[1] += baseDist * 0.16;
      pos = vLerp(startPos, endPos, eased);
      break;
    }
    case '摇臂升降俯拍': {
      const rise = baseDist * 0.56 * eased;
      const forward = baseDist * 0.28 * eased;
      pos = vAdd(pos, vScale(fwd, forward));
      pos[1] += rise;
      target[1] -= baseDist * 0.08 * eased;
      break;
    }
    case '极速甩镜': {
      const p = Math.min(1, u / 0.52);
      const snap = p < 1
        ? (1 - Math.pow(1 - p, 3)) + Math.sin(p * Math.PI) * 0.08
        : lerp(1.03, 1.0, Math.min(1, (u - 0.52) / 0.18));
      const yawDeg = lerp(42, 0, Math.min(1.06, snap));
      const rotFwd = vRotAxis(fwd, WORLD_UP, yawDeg * deg);
      target = vAdd(basePos, vScale(rotFwd, baseDist));
      break;
    }
    case '轴向横滚': {
      roll = baseRoll + 20 * eased;
      break;
    }
    case '低角度仰拍': {
      const startPos = vAdd(basePos, vScale(fwd, -baseDist * 0.18));
      startPos[1] = baseTarget[1] - baseDist * 0.34;
      const endPos = [...basePos];
      endPos[1] = baseTarget[1] - baseDist * 0.16;
      pos = vLerp(startPos, endPos, eased);
      target[1] = baseTarget[1] + baseDist * 0.14 * eased;
      break;
    }
    case '高角度俯拍': {
      const startPos = vAdd(baseTarget, vScale(dirToCam, baseDist * 1.15));
      startPos[1] = baseTarget[1] + baseDist * 0.92;
      const endPos = vAdd(baseTarget, vScale(dirToCam, baseDist * 0.72));
      endPos[1] = baseTarget[1] + baseDist * 0.78;
      pos = vLerp(startPos, endPos, eased);
      break;
    }
    case '荷兰角/倾斜构图': {
      const dist = lerp(baseDist, Math.max(0.2, baseDist * 0.80), eased);
      pos = vAdd(baseTarget, vScale(dirToCam, dist));
      roll = Math.abs(baseRoll) >= 3 ? baseRoll : 15;
      break;
    }
    case '鸟瞰俯视': {
      const h = lerp(baseDist * 1.18, baseDist * 1.06, eased);
      pos = [baseTarget[0] + 0.0001, baseTarget[1] + h, baseTarget[2] + 0.0001];
      roll = 0;
      break;
    }
    case '虫视仰拍': {
      pos = vAdd(baseTarget, vScale(dirToCam, baseDist * 0.72));
      pos[1] = baseTarget[1] - baseDist * 0.42;
      target[1] = baseTarget[1] + baseDist * 0.28;
      fov = Math.min(95, Math.max(baseFov, 74));
      break;
    }
    case '光学变焦推近': {
      fov = lerp(baseFov, Math.max(12, baseFov * 0.52), eased);
      break;
    }
    case '光学变焦拉远':
    case '基于锁定首帧的变焦拉远': {
      fov = lerp(baseFov, Math.min(92, baseFov * 1.68), eased);
      break;
    }
    case '悬浮机位': {
      const sway = Math.sin(eased * Math.PI * 2) * baseDist * 0.08;
      const bob = Math.sin(eased * Math.PI * 2 + Math.PI * 0.5) * baseDist * 0.04;
      pos = vAdd(pos, vScale(right, sway));
      pos[1] += bob;
      target = vAdd(target, vScale(right, sway * 0.55));
      target[1] += bob * 0.5;
      break;
    }
    case '复合运镜': {
      const angle = lerp(36, 0, eased) * deg;
      const dist = lerp(baseDist * 1.28, Math.max(0.22, baseDist * 0.84), eased);
      const orbOff = vRotAxis(vScale(dirToCam, dist), WORLD_UP, angle);
      pos = vAdd(baseTarget, orbOff);
      pos[1] = baseTarget[1] + lerp(baseDist * 0.34, baseDist * 0.05, eased);
      break;
    }
    case '单镜往返推拉': {
      const pingPong = u < 0.5
        ? applyEasing(u * 2, 'easeInOut')
        : applyEasing(1 - (u - 0.5) * 2, 'easeInOut');
      const dist = lerp(baseDist, Math.max(0.2, baseDist * 0.65), pingPong);
      pos = vAdd(baseTarget, vScale(dirToCam, dist));
      break;
    }
    case '过肩镜头':
    case '大特写': {
      const dist = lerp(baseDist, Math.max(0.18, baseDist * 0.86), eased);
      pos = vAdd(baseTarget, vScale(dirToCam, dist));
      break;
    }
    case '道具第一视角': {
      pos[1] += Math.sin(eased * Math.PI * 2) * 0.014 * baseDist;
      break;
    }
    default: {
      const dist = lerp(baseDist, Math.max(0.2, baseDist * 0.82), eased);
      pos = vAdd(baseTarget, vScale(dirToCam, dist));
      break;
    }
  }

  return { pos, target, fov, roll };
}

/**
 * 为当前选中/锁定的目标生成平滑运镜关键帧预设（基于真实包围盒与当前机位视角）
 */
export function buildCameraChoreography(presetKey, {
  center = [0, 1, 0],
  radius = 1.5,
  currentCamPos = [0, 2, 5],
  currentFov = 53,
  currentRoll = 0,
  duration = 6,
} = {}) {
  const dur = clamp(Number(duration) || 6, 1, 120);
  const tgt = normalizeVec3(center, [0, 1, 0]);
  const r = Math.max(0.35, Number(radius) || 1.5);
  const camOffset = vSub(normalizeVec3(currentCamPos, [0, 2, 5]), tgt);
  const flatOff = [camOffset[0], 0, camOffset[2]];
  const horizDir = vLen(flatOff) > 0.08 ? vNorm(flatOff, [0, 0, 1]) : [0.6, 0, 0.8];
  const baseDist = Math.max(r * 2.2, Math.min(r * 7, vLen(camOffset) || r * 3.0));
  const right = vNorm(vCross(WORLD_UP, horizDir), [1, 0, 0]);
  const deg = Math.PI / 180;

  const mk = (frac, pos, target = tgt, fov = currentFov, roll = currentRoll, easing = 'easeInOut') =>
    normalizeCameraKeyframe({
      time: Number((dur * frac).toFixed(3)),
      pos,
      target,
      fov,
      roll,
      easing,
    });

  switch (presetKey) {
    case 'dolly_in': {
      const start = vAdd(tgt, vScale(horizDir, baseDist * 1.35));
      start[1] = tgt[1] + r * 0.42;
      const mid = vAdd(tgt, vScale(horizDir, baseDist * 0.95));
      mid[1] = tgt[1] + r * 0.25;
      const end = vAdd(tgt, vScale(horizDir, Math.max(r * 1.15, baseDist * 0.62)));
      end[1] = tgt[1] + r * 0.14;
      return [mk(0, start), mk(0.5, mid), mk(1, end)];
    }
    case 'pull_reveal': {
      const start = vAdd(tgt, vScale(horizDir, Math.max(r * 1.1, baseDist * 0.6)));
      start[1] = tgt[1] + r * 0.15;
      const end = vAdd(tgt, vScale(horizDir, baseDist * 1.75));
      end[1] = tgt[1] + r * 0.95;
      return [mk(0, start), mk(1, end)];
    }
    case 'low_rise': {
      const p0 = vAdd(tgt, vScale(horizDir, baseDist * 1.05));
      p0[1] = Math.max(0.15, tgt[1] - r * 0.65);
      const p1 = vAdd(tgt, vScale(vRotAxis(horizDir, WORLD_UP, 18 * deg), baseDist * 0.95));
      p1[1] = tgt[1] + r * 0.22;
      const p2 = vAdd(tgt, vScale(vRotAxis(horizDir, WORLD_UP, 32 * deg), baseDist * 1.15));
      p2[1] = tgt[1] + r * 0.85;
      return [mk(0, p0), mk(0.5, p1), mk(1, p2)];
    }
    case 'side_track': {
      const p0 = vAdd(vAdd(tgt, vScale(horizDir, baseDist * 0.95)), vScale(right, -r * 1.8));
      p0[1] = tgt[1] + r * 0.28;
      const t0 = vAdd(tgt, vScale(right, -r * 0.7));
      const p1 = vAdd(tgt, vScale(horizDir, baseDist * 0.88));
      p1[1] = tgt[1] + r * 0.25;
      const p2 = vAdd(vAdd(tgt, vScale(horizDir, baseDist * 0.95)), vScale(right, r * 1.8));
      p2[1] = tgt[1] + r * 0.28;
      const t2 = vAdd(tgt, vScale(right, r * 0.7));
      return [mk(0, p0, t0), mk(0.5, p1, tgt), mk(1, p2, t2)];
    }
    case 'orbit_push':
    default: {
      const p0 = vAdd(tgt, vScale(vRotAxis(horizDir, WORLD_UP, -38 * deg), baseDist * 1.25));
      p0[1] = tgt[1] + r * 0.58;
      const p1 = vAdd(tgt, vScale(horizDir, baseDist * 0.98));
      p1[1] = tgt[1] + r * 0.34;
      const p2 = vAdd(tgt, vScale(vRotAxis(horizDir, WORLD_UP, 38 * deg), Math.max(r * 1.25, baseDist * 0.78)));
      p2[1] = tgt[1] + r * 0.20;
      return [mk(0, p0), mk(0.5, p1), mk(1, p2)];
    }
  }
}

/**
 * 为当前选中/锁定的物体或人物生成平滑运动关键帧预设
 */
export function buildObjectChoreography(presetKey, {
  basePos = [0, 0, 0],
  baseQuat = [0, 0, 0, 1],
  baseScale = [1, 1, 1],
  stepDist = 1.6,
  bobHeight = 0.28,
  duration = 6,
} = {}) {
  const dur = clamp(Number(duration) || 6, 1, 120);
  const p = normalizeVec3(basePos, [0, 0, 0]);
  const q = normalizeQuatArray(baseQuat);
  const s = normalizeVec3(baseScale, [1, 1, 1]);
  const d = Math.max(0.25, Number(stepDist) || 1.6);
  const h = Math.max(0.08, Number(bobHeight) || 0.28);

  const fwd = vNorm(rotateVecByQuat([0, 0, 1], q), [0, 0, 1]);
  const right = vNorm(rotateVecByQuat([1, 0, 0], q), [1, 0, 0]);

  const mk = (frac, pos, quat = q, scale = s, easing = 'easeInOut') =>
    normalizeObjectKeyframe({
      time: Number((dur * frac).toFixed(3)),
      pos,
      quat,
      scale,
      easing,
    });

  switch (presetKey) {
    case 'slide_lr': {
      const leftPos = vAdd(p, vScale(right, -d * 0.65));
      const rightPos = vAdd(p, vScale(right, d * 0.65));
      return [mk(0, leftPos), mk(0.5, rightPos), mk(1, [...p])];
    }
    case 'turntable': {
      return [
        mk(0, [...p], q, s, 'linear'),
        mk(0.333, [...p], mulQuat(quatFromAxisAngleY(Math.PI * 2 / 3), q), s, 'linear'),
        mk(0.666, [...p], mulQuat(quatFromAxisAngleY(Math.PI * 4 / 3), q), s, 'linear'),
        mk(1, [...p], mulQuat(quatFromAxisAngleY(Math.PI * 2 - 0.001), q), s, 'linear'),
      ];
    }
    case 'arc_patrol': {
      const p1 = vAdd(vAdd(p, vScale(fwd, d * 0.72)), vScale(right, d * 0.48));
      const p2 = vAdd(vAdd(p, vScale(fwd, d * 1.15)), vScale(right, -d * 0.35));
      const q1 = mulQuat(quatFromAxisAngleY(0.55), q);
      const q2 = mulQuat(quatFromAxisAngleY(-0.65), q);
      return [mk(0, [...p], q), mk(0.38, p1, q1), mk(0.72, p2, q2), mk(1, [...p], q)];
    }
    case 'hover_bob': {
      const upPos = [p[0], p[1] + h, p[2]];
      const downPos = [p[0], p[1] + h * 0.15, p[2]];
      const qL = mulQuat(quatFromAxisAngleY(-0.18), q);
      const qR = mulQuat(quatFromAxisAngleY(0.18), q);
      return [mk(0, [...p], q), mk(0.25, upPos, qR), mk(0.5, downPos, q), mk(0.75, upPos, qL), mk(1, [...p], q)];
    }
    case 'forward_back':
    default: {
      const farPos = vAdd(p, vScale(fwd, d));
      const turnQ = mulQuat(quatFromAxisAngleY(Math.PI), q);
      return [
        mk(0, [...p], q),
        mk(0.45, farPos, q),
        mk(0.55, farPos, turnQ),
        mk(0.95, [...p], turnQ),
        mk(1, [...p], q),
      ];
    }
  }
}

/**
 * 为场景对象生成稳定的持久化键
 */
export function resolveTimelineTargetKey(obj) {
  if (!obj) return '';
  const ud = obj.userData || {};
  if (ud.isPolyforkAsset && ud.polyforkInstanceId) {
    return `pf:${ud.polyforkInstanceId}`;
  }
  if (ud.isStandaloneProp && obj.name) {
    return `prop:${obj.name}`;
  }
  if (ud.isWalkingAgent && obj.name) {
    return `agent:${obj.name}`;
  }
  if (obj.name) {
    return `node:${obj.name}`;
  }
  return `uuid:${obj.uuid}`;
}

/**
 * 解析分镜时长字符串（如 '3.0s' / '2s' / 3）为秒数
 */
export function parseShotDurationSec(durVal, fallback = 3.0) {
  if (typeof durVal === 'number' && Number.isFinite(durVal)) {
    return clamp(durVal, 0.5, 30);
  }
  const sec = parseFloat(String(durVal || fallback));
  if (!Number.isFinite(sec) || sec <= 0) return fallback;
  return clamp(sec, 0.5, 30);
}

/**
 * 将所有分镜排成连续的时间轴序列段
 */
export function buildStoryboardSequence(shots = []) {
  const arr = Array.isArray(shots) ? shots : [];
  const segments = [];
  let cursor = 0;
  arr.forEach((shot, index) => {
    if (!shot) return;
    const duration = parseShotDurationSec(shot.duration, 3.0);
    const start = cursor;
    const end = cursor + duration;
    segments.push({
      shot,
      id: String(shot.id || `shot_${index}`),
      index,
      start: Number(start.toFixed(3)),
      end: Number(end.toFixed(3)),
      duration: Number(duration.toFixed(3)),
      move: normalizeCameraMove(shot.cameraMove),
      shotSize: shot.shotSize || '全景',
      label: `镜${String(index + 1).padStart(2, '0')}`,
    });
    cursor = end;
  });
  return {
    segments,
    totalDuration: Number(Math.max(0, cursor).toFixed(3)),
  };
}

/**
 * 对整条连续分镜序列在任意时间点采样（默认与右侧「预演」一致的硬切转场）
 */
export function evaluateStoryboardSequencePose(
  segments,
  timeSec,
  { fallbackPose = null, easing = 'easeInOut', blendSec = 0, loop = false } = {},
) {
  if (!Array.isArray(segments) || !segments.length) return null;
  const totalDur = segments[segments.length - 1].end;
  const t = clamp(Number(timeSec) || 0, 0, Math.max(0.01, totalDur));

  let segIdx = segments.length - 1;
  for (let i = 0; i < segments.length; i++) {
    if (t < segments[i].end || i === segments.length - 1) {
      segIdx = i;
      break;
    }
  }
  const seg = segments[segIdx];
  const localT = clamp((t - seg.start) / Math.max(0.05, seg.duration), 0, 1);
  const curPose = evaluateStoryboardCameraPose(seg.shot, localT, {
    fallbackPose,
    loop: false,
    elapsedSec: t,
  });

  // 如显式传入 blendSec > 0 则做融合；默认 0 与预演保持一致的硬切
  const safeBlend = Math.max(0, Number(blendSec) || 0);
  const maxWin = Math.min(safeBlend, seg.duration * 0.45);
  const prevSeg = segIdx > 0
    ? segments[segIdx - 1]
    : (loop && segments.length > 1 ? segments[segments.length - 1] : null);
  if (prevSeg && maxWin > 0.02 && easing !== 'hold' && (t - seg.start) < maxWin) {
    const blendRaw = clamp((t - seg.start) / maxWin, 0, 1);
    const blendU = applyEasing(blendRaw, easing);
    const prevEndPose = evaluateStoryboardCameraPose(prevSeg.shot, 1, {
      fallbackPose,
      loop: false,
      elapsedSec: prevSeg.end,
    });
    let dRoll = (curPose.roll - prevEndPose.roll) % 360;
    if (dRoll > 180) dRoll -= 360;
    if (dRoll < -180) dRoll += 360;
    return {
      pose: {
        pos: vLerp(prevEndPose.pos, curPose.pos, blendU),
        target: vLerp(prevEndPose.target, curPose.target, blendU),
        fov: clamp(lerp(prevEndPose.fov, curPose.fov, blendU), 8, 150),
        roll: prevEndPose.roll + dRoll * blendU,
      },
      segment: seg,
      prevSegment: prevSeg,
      isBlending: true,
      blendU,
      localT,
    };
  }

  return {
    pose: curPose,
    segment: seg,
    prevSegment: null,
    isBlending: false,
    blendU: 1,
    localT,
  };
}

/**
 * 收集关键帧拖动吸附候选时间点：
 * - 整数刻度点 / 标尺主刻度 / 总时长端点
 * - 相邻关键帧（含同轨未拖动帧与跨轨关键帧）
 * - 分镜起止边界与当前播放头时间
 */
export function collectSnapCandidates({
  duration = 6,
  majorStep = 1,
  otherTimes = [],
  shotBoundaries = [],
  playheadTime = null,
} = {}) {
  const dur = clamp(Number(duration) || 6, 0.5, 120);
  const candidates = [];
  const seen = new Set();

  const pushUnique = (rawTime, kind, priority, label) => {
    const t = Number(clamp(Number(rawTime) || 0, 0, dur).toFixed(3));
    const bucket = `${kind}:${t.toFixed(3)}`;
    if (seen.has(bucket)) return;
    seen.add(bucket);
    candidates.push({ time: t, kind, priority, label });
  };

  // 1) 相邻关键帧（最高优先级）
  if (Array.isArray(otherTimes)) {
    otherTimes.forEach((ot) => {
      if (!Number.isFinite(Number(ot))) return;
      const t = Number(ot);
      pushUnique(t, 'keyframe', 3, `对齐帧 ${t.toFixed(2)}s`);
    });
  }

  // 2) 分镜节点边界
  if (Array.isArray(shotBoundaries)) {
    shotBoundaries.forEach((sb) => {
      if (!Number.isFinite(Number(sb))) return;
      const t = Number(sb);
      pushUnique(t, 'shot', 2, `分镜边界 ${t.toFixed(2)}s`);
    });
  }

  // 3) 播放头位置
  if (Number.isFinite(Number(playheadTime))) {
    const t = Number(playheadTime);
    pushUnique(t, 'playhead', 2, `播放头 ${t.toFixed(2)}s`);
  }

  // 4) 时间刻度整数点（每秒）及标尺主刻度
  for (let sec = 0; sec <= Math.floor(dur) + 1e-6; sec += 1) {
    pushUnique(sec, 'tick', 1, `刻度 ${sec}s`);
  }
  const step = Math.max(0.25, Number(majorStep) || 1);
  if (step < 1) {
    const count = Math.round(dur / step);
    for (let i = 0; i <= count; i++) {
      const t = Number((i * step).toFixed(3));
      if (t <= dur + 1e-4) {
        pushUnique(t, 'tick', 0, `刻度 ${t.toFixed(2)}s`);
      }
    }
  }
  pushUnique(dur, 'tick', 1, `终点 ${formatShortSec(dur)}`);

  return candidates;
}

/**
 * 根据阈值将原始拖拽时间吸附到最近候选点
 */
export function snapTimelineTime(
  rawTime,
  candidates = [],
  thresholdSec = 0.14,
  { min = 0, max = 120 } = {},
) {
  const clamped = clamp(Number(rawTime) || 0, min, max);
  const thr = Math.max(0.01, Number(thresholdSec) || 0.14);
  let best = null;
  let bestScore = Infinity;

  for (const cand of candidates) {
    if (!cand || cand.time < min - 1e-4 || cand.time > max + 1e-4) continue;
    const dist = Math.abs(cand.time - clamped);
    if (dist > thr) continue;
    // 距离极其接近时，优先吸附关键帧 / 分镜 / 播放头
    const score = dist - (cand.priority || 0) * 0.004;
    if (score < bestScore) {
      bestScore = score;
      best = cand;
    }
  }

  if (!best) {
    return { time: Number(clamped.toFixed(2)), snapped: false, kind: '', label: '' };
  }
  return {
    time: Number(clamp(best.time, min, max).toFixed(2)),
    snapped: true,
    kind: best.kind,
    label: best.label,
  };
}

/**
 * 计算多选关键帧整体平移的合法时间偏移范围，防止局部越界破坏相对间距
 */
export function computeSelectionDeltaBounds(times = [], duration = 6) {
  const dur = Math.max(0.1, Number(duration) || 6);
  const valid = times.filter((t) => Number.isFinite(Number(t))).map(Number);
  if (!valid.length) return { minDelta: 0, maxDelta: 0, minTime: 0, maxTime: 0 };
  const minTime = Math.min(...valid);
  const maxTime = Math.max(...valid);
  return {
    minDelta: -minTime,
    maxDelta: dur - maxTime,
    minTime,
    maxTime,
  };
}

/**
 * 将剪贴板中的关键帧序列克隆并整体放置到指定起始时间
 */
export function cloneKeyframesForPaste(
  clipboardItems = [],
  pasteStartSec = 0,
  duration = 6,
  { makeId = makeKeyframeId } = {},
) {
  if (!Array.isArray(clipboardItems) || !clipboardItems.length) return [];
  const dur = Math.max(0.1, Number(duration) || 6);
  const relOffsets = clipboardItems.map((it) => Math.max(0, Number(it?.relTime) || 0));
  const maxSpan = Math.max(...relOffsets, 0);
  const start = clamp(Number(pasteStartSec) || 0, 0, Math.max(0, dur - maxSpan));

  return clipboardItems.map((item) => {
    const nextTime = Number(clamp(start + (Number(item?.relTime) || 0), 0, dur).toFixed(2));
    if (item.trackType === 'camera') {
      return {
        trackType: 'camera',
        keyframe: normalizeCameraKeyframe({
          ...item.data,
          id: makeId('ckf'),
          time: nextTime,
        }),
      };
    }
    return {
      trackType: 'object',
      targetKey: item.targetKey || '',
      targetLabel: item.targetLabel || '',
      keyframe: normalizeObjectKeyframe({
        ...item.data,
        id: makeId('okf'),
        time: nextTime,
      }),
    };
  });
}

/**
 * 读取/保存时间轴状态到 localStorage
 */
export function loadTimelineData(modelKey = 'default') {
  try {
    const raw = localStorage.getItem(`${TIMELINE_STORAGE_PREFIX}${modelKey || 'default'}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const objectTracks = {};
    if (parsed.objectTracks && typeof parsed.objectTracks === 'object') {
      for (const [k, track] of Object.entries(parsed.objectTracks)) {
        if (!track || !Array.isArray(track.keyframes)) continue;
        const kfs = sortKeyframes(track.keyframes.map(normalizeObjectKeyframe).filter(Boolean));
        if (!kfs.length) continue;
        objectTracks[k] = {
          key: k,
          label: String(track.label || k),
          enabled: track.enabled !== false,
          keyframes: kfs,
        };
      }
    }
    const cameraKeyframes = Array.isArray(parsed.cameraKeyframes)
      ? sortKeyframes(parsed.cameraKeyframes.map(normalizeCameraKeyframe).filter(Boolean))
      : [];
    return {
      duration: clamp(Number(parsed.duration) || 6, 1, 120),
      loop: parsed.loop !== false,
      speed: TIMELINE_SPEED_OPTIONS.includes(Number(parsed.speed)) ? Number(parsed.speed) : 1,
      cameraTrackEnabled: parsed.cameraTrackEnabled !== false,
      cameraKeyframes,
      objectTracks,
      storyboardLinkEnabled: Boolean(parsed.storyboardLinkEnabled),
      storyboardBlendSec: 0,
      linkedShotId: parsed.linkedShotId || '',
    };
  } catch {
    return null;
  }
}

export function saveTimelineData(modelKey = 'default', data) {
  try {
    localStorage.setItem(`${TIMELINE_STORAGE_PREFIX}${modelKey || 'default'}`, JSON.stringify({
      duration: clamp(Number(data?.duration) || 6, 1, 120),
      loop: data?.loop !== false,
      speed: Number(data?.speed) || 1,
      cameraTrackEnabled: data?.cameraTrackEnabled !== false,
      cameraKeyframes: sortKeyframes(data?.cameraKeyframes || []),
      objectTracks: data?.objectTracks || {},
      storyboardLinkEnabled: Boolean(data?.storyboardLinkEnabled),
      storyboardBlendSec: 0,
      linkedShotId: data?.linkedShotId || '',
    }));
  } catch {
    // 忽略存储配额限制
  }
}

export function loadTimelineCollapsedPref() {
  try {
    const val = localStorage.getItem(TIMELINE_COLLAPSED_KEY);
    // 默认展开以直观呈现时间轴面板，用户收起后记忆
    return val === '1';
  } catch {
    return false;
  }
}

export function saveTimelineCollapsedPref(collapsed) {
  try {
    localStorage.setItem(TIMELINE_COLLAPSED_KEY, collapsed ? '1' : '0');
  } catch {
    // 忽略存储限制
  }
}

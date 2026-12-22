/* ============================================================
 * 单人模型四肢关节级步态骨骼循环引擎（src/gaitCycle.js）
 * - 纯数学无 DOM 依赖，支持 Node 单元测试与确定性时间轴采样
 * - 同时兼容 robot 与 doll 单人模型骨骼层级
 * - 生成自然交替抬腿、双峰屈膝、踝部着地/蹬离、对侧摆臂与腰胸反扭
 * ==========================================================*/

export const GAIT_MODES = [
  { key: 'off', label: '静止', baseHz: 0, strideDeg: 0, armDeg: 0, leanDeg: 0 },
  { key: 'walk', label: '行走', baseHz: 0.92, strideDeg: 28, armDeg: 24, leanDeg: 4 },
  { key: 'stroll', label: '漫步', baseHz: 0.62, strideDeg: 19, armDeg: 14, leanDeg: 2 },
  { key: 'run', label: '奔跑', baseHz: 1.55, strideDeg: 52, armDeg: 48, leanDeg: 14 },
  { key: 'march', label: '踏步', baseHz: 1.05, strideDeg: 54, armDeg: 36, leanDeg: 1 },
  { key: 'idle_breath', label: '呼吸', baseHz: 0.28, strideDeg: 0, armDeg: 4, leanDeg: 0 },
];

export const GAIT_MODE_MAP = Object.fromEntries(GAIT_MODES.map((m) => [m.key, m]));

export const DEFAULT_GAIT_CONFIG = Object.freeze({
  mode: 'off',
  speed: 1.0,
  amplitude: 1.0,
  phaseOffset: 0,
  syncTimeline: false,
  pausedPhase: 0,
  isPlaying: true,
});

function clamp(v, lo, hi) {
  const n = Number(v);
  if (!Number.isFinite(n)) return lo;
  return n < lo ? lo : (n > hi ? hi : n);
}

/**
 * 归一化并约束步态循环配置，确保序列化安全
 */
export function normalizeGaitConfig(raw) {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_GAIT_CONFIG };
  const mode = GAIT_MODE_MAP[raw.mode] ? raw.mode : 'off';
  return {
    mode,
    speed: Number(clamp(raw.speed ?? 1.0, 0.3, 2.4).toFixed(2)),
    amplitude: Number(clamp(raw.amplitude ?? 1.0, 0.3, 1.5).toFixed(2)),
    phaseOffset: Number(clamp(raw.phaseOffset ?? 0, 0, 1).toFixed(3)),
    syncTimeline: Boolean(raw.syncTimeline),
    pausedPhase: Number(clamp(raw.pausedPhase ?? 0, 0, 1000).toFixed(4)),
    isPlaying: raw.isPlaying !== false,
  };
}

export function isGaitActive(cfg) {
  return Boolean(cfg && cfg.mode && cfg.mode !== 'off');
}

function posSinPow(x, p = 1) {
  const s = Math.sin(x);
  return s > 0 ? Math.pow(s, p) : 0;
}

/**
 * 计算单侧腿部在指定步态相位 rad 下的关节角度（单位：度）
 * 符号约定与 src/main.js applyRobotJointPose 完全一致：
 * - hip.x > 0：大腿前抬；hip.x < 0：大腿后伸
 * - knee.x > 0：小腿向后屈曲（≥ 0°）
 * - ankle.x < 0：勾脚（脚跟着地）；ankle.x > 0：踮脚蹬离
 */
function sampleLeg(mode, p, amp) {
  if (mode === 'idle_breath') {
    return {
      hipX: 1.2 * amp * Math.sin(p),
      hipZ: 2.5,
      kneeX: Math.max(0, 2.0 + 1.5 * amp * Math.sin(p + 0.4)),
      ankleX: -1.0 * amp * Math.sin(p),
    };
  }

  if (mode === 'march') {
    const lift = posSinPow(p, 0.85);
    const hipX = (lift * 64 - posSinPow(p + Math.PI, 1.1) * 10) * amp;
    const kneeX = Math.max(0, (lift * 84 + 6 * posSinPow(p - 0.6, 1.5)) * amp);
    const ankleX = (14 * posSinPow(p + 0.35, 1.2) - 8 * posSinPow(p - 0.4, 1.2)) * amp;
    return { hipX, hipZ: 1.5, kneeX, ankleX };
  }

  if (mode === 'run') {
    // 跑步：更大髋幅 + 明显折叠小腿摆动 + 积极蹬地踝伸
    const hipX = (Math.sin(p) * 52 + 8 * Math.sin(2 * p - 0.4)) * amp;
    const swingKnee = posSinPow(p + 0.65, 1.15) * 92;
    const stanceKnee = posSinPow(p - 2.35, 1.4) * 32;
    const kneeX = Math.max(4, Math.min(132, (swingKnee + stanceKnee) * amp + 8));
    const pushOff = posSinPow(p - 2.6, 1.2) * 28;
    const dorsiflex = posSinPow(p - 0.55, 1.1) * 16;
    const ankleX = (pushOff - dorsiflex) * amp;
    return { hipX, hipZ: 1.5, kneeX, ankleX };
  }

  // walk / stroll：自然人类步态双峰屈膝曲线
  const isStroll = mode === 'stroll';
  const hipBase = isStroll ? 19 : 28;
  const kneeSwingPeak = isStroll ? 38 : 54;
  const kneeStancePeak = isStroll ? 8 : 13;
  const anklePeak = isStroll ? 12 : 18;

  const hipX = (Math.sin(p) * hipBase + 2.2 * Math.sin(2 * p - 0.3)) * amp;
  // 摆动相膝部大幅屈曲确保脚尖抬离地面；支撑相轻屈缓冲冲击
  const swingKnee = posSinPow(p + 0.72, 1.25) * kneeSwingPeak;
  const stanceKnee = posSinPow(p - 2.15, 1.6) * kneeStancePeak;
  const kneeX = Math.max(0, Math.min(120, (swingKnee + stanceKnee) * amp + 2));

  // 脚跟着地轻勾(-)，蹬地阶段自然踮脚(+)
  const heelStrike = posSinPow(p - 0.85, 1.2) * (anklePeak * 0.65);
  const toeOff = posSinPow(p + 2.45, 1.3) * anklePeak;
  const ankleX = (toeOff - heelStrike) * amp;

  return { hipX, hipZ: 1.2, kneeX, ankleX };
}

/**
 * 计算单侧手臂在指定相位下的关节角度
 * 与对应侧腿相位相差 π（自然对侧摆臂）
 */
function sampleArm(mode, legPhase, amp) {
  const armPhase = legPhase + Math.PI;
  if (mode === 'idle_breath') {
    const breath = Math.sin(legPhase);
    return {
      shoulderX: 2.0 * amp * breath,
      shoulderZ: 4.5 + 1.8 * amp * (0.5 + 0.5 * breath),
      elbowX: Math.max(0, 10 + 3.5 * amp * (0.5 + 0.5 * breath)),
      wristX: -2.0 * amp * breath,
    };
  }

  if (mode === 'run') {
    const swing = Math.sin(armPhase);
    return {
      shoulderX: (swing * 54 + 6) * amp,
      shoulderZ: 8,
      elbowX: Math.max(45, Math.min(125, (86 + 18 * Math.max(0, swing)) * amp)),
      wristX: -8 * amp * swing,
    };
  }

  if (mode === 'march') {
    const swing = Math.sin(armPhase);
    return {
      shoulderX: (swing * 40 + 4) * amp,
      shoulderZ: 6,
      elbowX: Math.max(12, Math.min(115, (52 + 24 * Math.max(0, swing)) * amp)),
      wristX: -6 * amp * swing,
    };
  }

  const isStroll = mode === 'stroll';
  const sAmp = isStroll ? 14 : 25;
  const baseElbow = isStroll ? 12 : 18;
  const elbowSwing = isStroll ? 10 : 20;
  const swing = Math.sin(armPhase);

  return {
    shoulderX: swing * sAmp * amp,
    shoulderZ: isStroll ? 5 : 6,
    elbowX: Math.max(0, (baseElbow + elbowSwing * (0.5 + 0.5 * swing)) * amp),
    wristX: (swing * -7) * amp,
  };
}

/**
 * 根据步态配置与时间（秒）计算完整四肢关节角度表与轻量身体起伏量
 * 返回对象可直接传入 rig 应用函数
 */
export function evaluateGaitPose(rawCfg, timeSec = 0) {
  const cfg = normalizeGaitConfig(rawCfg);
  const spec = GAIT_MODE_MAP[cfg.mode] || GAIT_MODE_MAP.off;
  if (cfg.mode === 'off' || spec.baseHz <= 0) {
    return null;
  }

  const t = Number(timeSec) || 0;
  const cycle = t * spec.baseHz * cfg.speed + cfg.phaseOffset;
  const phi = cycle * Math.PI * 2;
  const amp = cfg.amplitude;

  const lLeg = sampleLeg(cfg.mode, phi, amp);
  const rLeg = sampleLeg(cfg.mode, phi + Math.PI, amp);
  const lArm = sampleArm(cfg.mode, phi, amp);
  const rArm = sampleArm(cfg.mode, phi + Math.PI, amp);

  const isIdle = cfg.mode === 'idle_breath';
  const twistBase = isIdle ? 1.5 : (cfg.mode === 'run' ? 11 : (cfg.mode === 'stroll' ? 4.5 : 7));
  const swayZ = isIdle ? 0.8 : (cfg.mode === 'run' ? 2.5 : 2.2);
  const pelvisTurn = Math.sin(phi) * twistBase * amp;
  const breathWave = Math.sin(phi * 2);

  return {
    cycle,
    pose: {
      head: {
        x: (isIdle ? -2.2 * Math.sin(phi) : -spec.leanDeg * 0.65 + 1.8 * breathWave) * amp,
        y: -pelvisTurn * 0.55,
        z: isIdle ? 1.2 * Math.sin(phi * 0.5) * amp : Math.sin(phi) * -1.4 * amp,
      },
      chest: {
        x: (isIdle ? -2.5 * Math.sin(phi) : spec.leanDeg + 1.6 * breathWave) * amp,
        y: -pelvisTurn * 1.1,
        z: Math.sin(phi) * -swayZ * amp,
      },
      waist: {
        x: (isIdle ? 0.8 * Math.sin(phi) : spec.leanDeg * 0.45) * amp,
        y: pelvisTurn * 0.75,
        z: Math.sin(phi) * swayZ * 0.8 * amp,
      },
      leftShoulder: { x: lArm.shoulderX, z: lArm.shoulderZ, y: 0 },
      leftElbow: { x: lArm.elbowX },
      leftWrist: { x: lArm.wristX },
      rightShoulder: { x: rArm.shoulderX, z: rArm.shoulderZ, y: 0 },
      rightElbow: { x: rArm.elbowX },
      rightWrist: { x: rArm.wristX },
      leftHip: { x: lLeg.hipX, z: lLeg.hipZ, y: 0 },
      leftKnee: { x: lLeg.kneeX },
      leftAnkle: { x: lLeg.ankleX, z: 0 },
      rightHip: { x: rLeg.hipX, z: rLeg.hipZ, y: 0 },
      rightKnee: { x: rLeg.kneeX },
      rightAnkle: { x: rLeg.ankleX, z: 0 },
    },
  };
}

/**
 * 将浮点关节姿态四舍五入为可持久化的整数姿态映射（用于“定格到姿态”按钮）
 */
export function roundGaitPoseForStatic(poseMap) {
  const out = {};
  if (!poseMap || typeof poseMap !== 'object') return out;
  for (const [k, v] of Object.entries(poseMap)) {
    if (!v || typeof v !== 'object') continue;
    const entry = {};
    if (Number.isFinite(v.x)) {
      const rx = Math.round(v.x);
      if (rx !== 0) entry.x = rx;
    }
    if (Number.isFinite(v.y)) {
      const ry = Math.round(v.y);
      if (ry !== 0) entry.y = ry;
    }
    if (Number.isFinite(v.z)) {
      const rz = Math.round(v.z);
      if (rz !== 0) entry.z = rz;
    }
    if (Object.keys(entry).length) out[k] = entry;
  }
  return out;
}

/* ============================================================
 * 机位预设库与包围盒计算（保留现有全部机位并扩展导演视图机位）
 * - 独立模块，便于后续继续增减机位或调整构图参数
 * ==========================================================*/

export const BASE_CAM_PRESETS = {
  overview: { label: '全览', dir: [-0.62, 0.72, -0.78], pad: 0.12, mode: 'orbit' },
  top:      { label: '俯视', dir: [0, 1, 0.0001],       pad: 0.10, mode: 'orbit' },
  front:    { label: '正视', dir: [0, 0.12, -1],        pad: 0.12, mode: 'orbit' },
  side:     { label: '侧视',   dir: [1, 0.12, 0],          pad: 0.12, mode: 'orbit', roll: 0 },
  dutch:    { label: '荷兰角', dir: [-0.46, 0.08, -0.88],  pad: 0.06, mode: 'orbit', roll: 18 },
  iso:      { label: '45°',    dir: [0.72, 0.42, 0.55],    pad: 0.12, mode: 'orbit', roll: 0 },
  inside:   { label: '入内',   dir: null, pad: 0, mode: 'fly', roll: 0 },
};

export const DIRECTOR_CAM_PRESETS = {
  long_shot:       { label: '远景',     dir: [-0.55, 0.35, -0.82], pad: 0.85,  mode: 'orbit' },
  full_shot:       { label: '全景',     dir: [-0.45, 0.25, -0.86], pad: 0.22,  mode: 'orbit' },
  medium_shot:     { label: '中景',     dir: [-0.28, 0.16, -0.94], pad: -0.22, targetYRatio: 0.05, mode: 'orbit' },
  close_shot:      { label: '近景',     dir: [-0.20, 0.12, -0.97], pad: -0.45, targetYRatio: 0.12, mode: 'orbit' },
  closeup:         { label: '特写',     dir: [-0.14, 0.08, -0.98], pad: -0.62, targetYRatio: 0.18, mode: 'orbit' },
  extreme_closeup: { label: '大特写',   dir: [-0.08, 0.05, -0.99], pad: -0.76, targetYRatio: 0.22, mode: 'orbit' },
  high_angle:      { label: '俯拍',     dir: [0.22, 0.78, -0.58],  pad: 0.14,  mode: 'orbit' },
  top_down:        { label: '顶拍',     dir: [0, 1, 0.0001],       pad: 0.06,  mode: 'orbit' },
  side_shot:       { label: '侧拍',     dir: [-1, 0.10, 0.05],     pad: 0.12,  mode: 'orbit' },
  reverse_shot:    { label: '反打',     dir: [0.25, 0.12, 0.96],   pad: 0.05,  mode: 'orbit' },
  front_shot:      { label: '正面',     dir: [0, 0.08, -1],        pad: 0.08,  mode: 'orbit' },
  over_shoulder:   { label: '过肩',     dir: [-0.52, 0.22, 0.82],  pad: -0.18, targetYRatio: 0.10, mode: 'orbit' },
  low_angle:       { label: '低角度',   dir: [0.26, -0.22, -0.94], pad: 0.14,  targetYRatio: 0.12, mode: 'orbit' },
  birds_eye:       { label: '鸟瞰',     dir: [0.58, 0.92, -0.58],  pad: 0.38,  mode: 'orbit' },
  iso45:           { label: '侧俯45°',  dir: [0.72, 0.52, 0.55],   pad: 0.12,  mode: 'orbit' },
  eye_level:       { label: '平视',     dir: [0.18, 0.01, -0.98],  pad: 0.10,  mode: 'orbit' },
  dutch_angle:     { label: '荷兰角',   dir: [-0.46, 0.08, -0.88], pad: 0.06,  mode: 'orbit', roll: 15 },
};

export const ALL_CAM_PRESETS = {
  ...BASE_CAM_PRESETS,
  ...DIRECTOR_CAM_PRESETS,
};

/** 机位选择器弹窗选项顺序：保留当前项目机位 + 常用景别与机位列表 */
export const CAM_PICKER_GROUPS = [
  {
    title: '当前项目机位',
    keys: ['overview', 'top', 'front', 'side', 'dutch', 'iso', 'inside'],
  },
  {
    title: '常用景别与机位',
    keys: [
      'long_shot', 'full_shot',
      'medium_shot', 'close_shot',
      'closeup', 'extreme_closeup',
      'high_angle', 'top_down',
      'side_shot', 'reverse_shot',
      'front_shot', 'over_shoulder',
      'low_angle', 'birds_eye',
      'iso45', 'eye_level',
      'dutch_angle',
    ],
  },
];

export function computeFramingPoseForBounds(THREE, modelBounds, dir, pad = 0.12, aspect = 16 / 9, fovDeg = 53, targetYRatio = 0) {
  if (!modelBounds || modelBounds.isEmpty()) return null;
  const size = modelBounds.getSize(new THREE.Vector3());
  const center = modelBounds.getCenter(new THREE.Vector3());
  if (targetYRatio) center.y += size.y * targetYRatio;

  const d = dir.clone().normalize();
  const up = new THREE.Vector3(0, 1, 0);
  const right = new THREE.Vector3().crossVectors(up, d).normalize();
  if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
  const camUp = new THREE.Vector3().crossVectors(d, right).normalize();

  const vFov = THREE.MathUtils.degToRad(fovDeg);
  const tanV = Math.tan(vFov / 2);
  const tanH = tanV * Math.max(0.2, aspect);

  let dist = 0;
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const rel = new THREE.Vector3(sx * size.x / 2, sy * size.y / 2, sz * size.z / 2);
        const along = rel.dot(d);
        const x = Math.abs(rel.dot(right));
        const y = Math.abs(rel.dot(camUp));
        dist = Math.max(dist, along + x / tanH, along + y / tanV);
      }
    }
  }

  const minFloor = pad < 0
    ? Math.max(size.length() * 0.08, 0.18)
    : Math.max(size.length() * 0.35, 0.5);
  dist = Math.max(dist * (1 + pad), minFloor);

  return {
    position: center.clone().addScaledVector(d, dist),
    target: center,
  };
}

export function computeInsidePoseForBounds(THREE, modelBounds) {
  if (!modelBounds || modelBounds.isEmpty()) return null;
  const size = modelBounds.getSize(new THREE.Vector3());
  const center = modelBounds.getCenter(new THREE.Vector3());
  const eyeY = modelBounds.min.y + Math.max(size.y * 0.45, 0.6);
  const alongX = size.x >= size.z;
  const span = alongX ? size.x : size.z;
  const inset = Math.min(span * 0.32, 2.4);
  const pos = center.clone();
  pos.y = eyeY;
  if (alongX) pos.x -= inset;
  else pos.z -= inset;
  const target = center.clone();
  target.y = eyeY;
  return { position: pos, target };
}

export function computePresetPoseForBounds(THREE, key, modelBounds, aspect = 16 / 9, fovDeg = 53, options = null) {
  const preset = ALL_CAM_PRESETS[key];
  if (!preset) return null;
  const isCharacter = Boolean(options?.isCharacter);
  const facingYaw = Number(options?.facingYaw) || 0;
  const avoidInside = Boolean(options?.avoidInside);
  if (key === 'inside') {
    if (avoidInside) {
      return computePresetPoseForBounds(THREE, 'closeup', modelBounds, aspect, fovDeg, options);
    }
    return computeInsidePoseForBounds(THREE, modelBounds);
  }
  const dir = new THREE.Vector3(...preset.dir);
  if (isCharacter) {
    // 角色模型正面朝向局部 +Z（与场景建筑默认 -Z 相反），先绕 Y 轴旋 180° 再叠加角色朝向
    dir.x = -dir.x;
    dir.z = -dir.z;
    if (facingYaw) {
      dir.applyAxisAngle(new THREE.Vector3(0, 1, 0), facingYaw);
    }
  }
  return computeFramingPoseForBounds(
    THREE,
    modelBounds,
    dir,
    preset.pad,
    aspect,
    fovDeg,
    preset.targetYRatio || 0
  );
}

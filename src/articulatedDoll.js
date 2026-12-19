/* ============================================================
 * 细腻多关节白模（Articulated Artist Doll）
 * - 参照实体素描人偶与光滑瓷土人台（BJD / Body-chan）造型
 * - 一体化柔和哑光白泥色调，关节点以同色系微深阴影自然过渡
 * - 全身采用平滑样条放样与轻度拉普拉斯光顺，告别生硬折面与棱刺
 * - 标准人体比例：手长约占身高 10.8%，自然垂臂指尖落于大腿中上部
 * ==========================================================*/

export const DOLL_DEFAULT_SHELL_HEX = '#eee6e0';

export const DOLL_AUTO_WHITES = [
  '#eee6e0',
  '#e7e3dc',
  '#e4e9ee',
  '#f0e6e2',
  '#e2eae5',
  '#eae4ee',
];

export const DOLL_JOINT_DEFS = [
  {
    key: 'head',
    label: '头部',
    axes: [
      { axis: 'y', label: '左右转头', min: -75, max: 75 },
      { axis: 'x', label: '低头 / 抬头', min: -40, max: 45 },
      { axis: 'z', label: '歪头侧倾', min: -35, max: 35 },
    ],
  },
  {
    key: 'chest',
    label: '胸腔',
    axes: [
      { axis: 'x', label: '前屈 / 后仰', min: -35, max: 35 },
      { axis: 'y', label: '左右扭转', min: -45, max: 45 },
      { axis: 'z', label: '左右侧倾', min: -30, max: 30 },
    ],
  },
  {
    key: 'waist',
    label: '腰部',
    axes: [
      { axis: 'x', label: '弯腰 / 挺腰', min: -40, max: 30 },
      { axis: 'y', label: '扭腰角度', min: -45, max: 45 },
      { axis: 'z', label: '侧腰摆动', min: -32, max: 32 },
    ],
  },
  {
    key: 'rightShoulder',
    label: '右肩',
    axes: [
      { axis: 'x', label: '前后摆臂', min: -75, max: 170 },
      { axis: 'z', label: '向外抬臂', min: -15, max: 155 },
      { axis: 'y', label: '大臂旋转', min: -85, max: 85 },
    ],
  },
  {
    key: 'rightElbow',
    label: '右肘',
    axes: [
      { axis: 'x', label: '屈肘角度', min: 0, max: 150 },
    ],
  },
  {
    key: 'rightWrist',
    label: '右腕',
    axes: [
      { axis: 'x', label: '压腕 / 翘腕', min: -75, max: 75 },
      { axis: 'z', label: '内外偏转', min: -45, max: 45 },
      { axis: 'y', label: '翻掌旋转', min: -90, max: 90 },
    ],
  },
  {
    key: 'leftShoulder',
    label: '左肩',
    axes: [
      { axis: 'x', label: '前后摆臂', min: -75, max: 170 },
      { axis: 'z', label: '向外抬臂', min: -15, max: 155 },
      { axis: 'y', label: '大臂旋转', min: -85, max: 85 },
    ],
  },
  {
    key: 'leftElbow',
    label: '左肘',
    axes: [
      { axis: 'x', label: '屈肘角度', min: 0, max: 150 },
    ],
  },
  {
    key: 'leftWrist',
    label: '左腕',
    axes: [
      { axis: 'x', label: '压腕 / 翘腕', min: -75, max: 75 },
      { axis: 'z', label: '内外偏转', min: -45, max: 45 },
      { axis: 'y', label: '翻掌旋转', min: -90, max: 90 },
    ],
  },
  {
    key: 'rightHip',
    label: '右髋（大腿）',
    axes: [
      { axis: 'x', label: '前抬 / 后伸', min: -55, max: 125 },
      { axis: 'z', label: '向外跨步', min: -20, max: 65 },
      { axis: 'y', label: '大腿外旋', min: -55, max: 55 },
    ],
  },
  {
    key: 'rightKnee',
    label: '右膝（小腿）',
    axes: [
      { axis: 'x', label: '屈膝角度', min: 0, max: 145 },
    ],
  },
  {
    key: 'rightAnkle',
    label: '右踝（足部）',
    axes: [
      { axis: 'x', label: '踮脚 / 勾脚', min: -50, max: 45 },
      { axis: 'z', label: '足踝侧翻', min: -30, max: 30 },
    ],
  },
  {
    key: 'leftHip',
    label: '左髋（大腿）',
    axes: [
      { axis: 'x', label: '前抬 / 后伸', min: -55, max: 125 },
      { axis: 'z', label: '向外跨步', min: -20, max: 65 },
      { axis: 'y', label: '大腿外旋', min: -55, max: 55 },
    ],
  },
  {
    key: 'leftKnee',
    label: '左膝（小腿）',
    axes: [
      { axis: 'x', label: '屈膝角度', min: 0, max: 145 },
    ],
  },
  {
    key: 'leftAnkle',
    label: '左踝（足部）',
    axes: [
      { axis: 'x', label: '踮脚 / 勾脚', min: -50, max: 45 },
      { axis: 'z', label: '足踝侧翻', min: -30, max: 30 },
    ],
  },
];

export const DOLL_POSE_PRESETS = [
  { key: 'stand', label: '站立', pose: {} },
  {
    key: 'walk',
    label: '行走',
    pose: {
      head: { y: 4, x: 0, z: 0 },
      chest: { x: 4, y: -8, z: 0 },
      waist: { x: 2, y: 6, z: 0 },
      leftHip: { x: 28, z: 0 },
      leftKnee: { x: 14 },
      leftAnkle: { x: -10 },
      rightHip: { x: -24, z: 0 },
      rightKnee: { x: 24 },
      rightAnkle: { x: 18 },
      leftShoulder: { x: -22, z: 6 },
      leftElbow: { x: 22 },
      rightShoulder: { x: 28, z: 6 },
      rightElbow: { x: 32 },
    },
  },
  {
    key: 'run',
    label: '奔跑',
    pose: {
      head: { y: 0, x: -12, z: 0 },
      chest: { x: 16, y: -12, z: 0 },
      waist: { x: 10, y: 8, z: 0 },
      leftHip: { x: 64, z: 0 },
      leftKnee: { x: 78 },
      leftAnkle: { x: -12 },
      rightHip: { x: -42, z: 0 },
      rightKnee: { x: 68 },
      rightAnkle: { x: 28 },
      leftShoulder: { x: -48, z: 8 },
      leftElbow: { x: 96 },
      rightShoulder: { x: 62, z: 8 },
      rightElbow: { x: 105 },
    },
  },
  {
    key: 'think',
    label: '思考',
    pose: {
      head: { y: -10, x: 14, z: 8 },
      chest: { x: 6, y: -6, z: -4 },
      waist: { x: 4, y: 4, z: -2 },
      rightShoulder: { x: 64, z: -15, y: 12 },
      rightElbow: { x: 128 },
      rightWrist: { x: -18, z: -10 },
      leftShoulder: { x: 36, z: -18 },
      leftElbow: { x: 86 },
      leftWrist: { x: 10 },
      leftHip: { x: 6, z: 4 },
      rightHip: { x: -6, z: 6 },
      rightKnee: { x: 10 },
    },
  },
  {
    key: 'sit',
    label: '坐姿',
    pose: {
      head: { y: 0, x: 6, z: 0 },
      chest: { x: 6, y: 0, z: 0 },
      waist: { x: 4, y: 0, z: 0 },
      leftHip: { x: 88, z: 6 },
      leftKnee: { x: 88 },
      rightHip: { x: 88, z: 6 },
      rightKnee: { x: 88 },
      leftShoulder: { x: 24, z: 8 },
      leftElbow: { x: 52 },
      rightShoulder: { x: 24, z: 8 },
      rightElbow: { x: 52 },
    },
  },
  {
    key: 'crouch',
    label: '蹲姿',
    pose: {
      head: { y: 0, x: -14, z: 0 },
      chest: { x: 18, y: 0, z: 0 },
      waist: { x: 14, y: 0, z: 0 },
      leftHip: { x: 76, z: 12 },
      leftKnee: { x: 118 },
      leftAnkle: { x: -24 },
      rightHip: { x: 76, z: 12 },
      rightKnee: { x: 118 },
      rightAnkle: { x: -24 },
      leftShoulder: { x: 35, z: 14 },
      leftElbow: { x: 68 },
      rightShoulder: { x: 35, z: 14 },
      rightElbow: { x: 68 },
    },
  },
  {
    key: 'wave',
    label: '挥手',
    pose: {
      head: { y: -12, x: -6, z: 6 },
      chest: { x: -4, y: -8, z: -4 },
      waist: { x: 0, y: 6, z: -4 },
      rightShoulder: { x: 24, z: 132, y: -10 },
      rightElbow: { x: 82 },
      rightWrist: { x: -10, z: 12 },
      leftShoulder: { x: -8, z: 10 },
      leftElbow: { x: 18 },
      leftHip: { x: 0, z: 5 },
      rightHip: { x: 0, z: 5 },
    },
  },
  {
    key: 'akimbo',
    label: '叉腰',
    pose: {
      head: { y: 0, x: -4, z: 0 },
      chest: { x: -6, y: 0, z: 0 },
      leftShoulder: { x: -14, z: 52 },
      leftElbow: { x: 88 },
      leftWrist: { x: 25, z: -15 },
      rightShoulder: { x: -14, z: 52 },
      rightElbow: { x: 88 },
      rightWrist: { x: 25, z: -15 },
      leftHip: { x: 0, z: 7 },
      rightHip: { x: 0, z: 7 },
    },
  },
  {
    key: 'point',
    label: '指引',
    pose: {
      head: { y: -16, x: -4, z: 0 },
      chest: { x: 4, y: -14, z: 0 },
      rightShoulder: { x: 88, z: 8 },
      rightElbow: { x: 10 },
      rightWrist: { x: -6 },
      leftShoulder: { x: -10, z: 12 },
      leftElbow: { x: 22 },
      leftHip: { x: 10, z: 0 },
      rightHip: { x: -10, z: 0 },
    },
  },
  {
    key: 'crossed',
    label: '抱臂',
    pose: {
      head: { y: -8, x: -2, z: 0 },
      chest: { x: -4, y: 8, z: 0 },
      leftShoulder: { x: 38, z: -22, y: -15 },
      leftElbow: { x: 94 },
      leftWrist: { x: 10 },
      rightShoulder: { x: 44, z: -22, y: 15 },
      rightElbow: { x: 96 },
      rightWrist: { x: 10 },
      leftHip: { x: 4, z: 6 },
      rightHip: { x: -4, z: 8 },
    },
  },
  {
    key: 'salute',
    label: '敬礼',
    pose: {
      head: { y: 0, x: -4, z: 0 },
      chest: { x: -3, y: 0, z: 0 },
      rightShoulder: { x: 42, z: 82, y: 24 },
      rightElbow: { x: 124 },
      rightWrist: { x: -8, z: 10 },
      leftShoulder: { x: 0, z: 4 },
      leftElbow: { x: 10 },
      leftHip: { x: 0, z: 3 },
      rightHip: { x: 0, z: 3 },
    },
  },
  {
    key: 'graceful',
    label: '律动',
    pose: {
      head: { y: -12, x: 10, z: 14 },
      chest: { x: -6, y: -14, z: -12 },
      waist: { x: 4, y: 12, z: -14 },
      rightShoulder: { x: 8, z: 54, y: 18 },
      rightElbow: { x: 26 },
      rightWrist: { x: -24, z: 12, y: 20 },
      leftShoulder: { x: 18, z: 96, y: -25 },
      leftElbow: { x: 104 },
      leftWrist: { x: 12, z: -8, y: -25 },
      rightHip: { x: -4, z: 24, y: 10 },
      rightKnee: { x: 6 },
      rightAnkle: { x: 22, z: -14 },
      leftHip: { x: 14, z: -6, y: -12 },
      leftKnee: { x: 16 },
      leftAnkle: { x: -6, z: 6 },
    },
  },
];

/* ------------------ 平滑数学与样条曲面工具 ------------------ */

function clamp01(v) {
  return v <= 0 ? 0 : (v >= 1 ? 1 : v);
}

function smoothstep(e0, e1, x) {
  const t = clamp01((x - e0) / (e1 - e0 || 1e-6));
  return t * t * (3 - 2 * t);
}

function bell(x, center, width) {
  const d = (x - center) / (width || 1e-6);
  if (Math.abs(d) >= 1) return 0;
  const c = 0.5 * (1 + Math.cos(Math.PI * d));
  return c * c;
}

/**
 * C1 连续 Catmull-Rom 样条插值（彻底消除分段余弦插值产生的水平波纹/香肠圈）
 */
function sampleSmoothCurve(t, knots) {
  const n = knots.length;
  const u = clamp01(t);
  if (n === 1 || u <= knots[0][0]) return knots[0][1];
  if (u >= knots[n - 1][0]) return knots[n - 1][1];

  let idx = 0;
  for (let i = 0; i < n - 1; i += 1) {
    if (u <= knots[i + 1][0]) {
      idx = i;
      break;
    }
  }

  const p0 = knots[Math.max(0, idx - 1)];
  const p1 = knots[idx];
  const p2 = knots[idx + 1];
  const p3 = knots[Math.min(n - 1, idx + 2)];

  const span = (p2[0] - p1[0]) || 1e-6;
  const s = (u - p1[0]) / span;
  const s2 = s * s;
  const s3 = s2 * s;

  // 带坡度估计的 Hermite（保持平滑且避免过冲）
  const m1 = idx === 0
    ? (p2[1] - p1[1])
    : 0.5 * ((p2[1] - p1[1]) + (p1[1] - p0[1]) * (span / ((p1[0] - p0[0]) || 1e-6)));
  const m2 = idx + 1 === n - 1
    ? (p2[1] - p1[1])
    : 0.5 * ((p2[1] - p1[1]) + (p3[1] - p2[1]) * (span / ((p3[0] - p2[0]) || 1e-6)));

  const h00 = 2 * s3 - 3 * s2 + 1;
  const h10 = s3 - 2 * s2 + s;
  const h01 = -2 * s3 + 3 * s2;
  const h11 = s3 - s2;
  return h00 * p1[1] + h10 * m1 + h01 * p2[1] + h11 * m2;
}

/**
 * 构建闭合参数化放样几何体（支持轻度网格光顺、无缝法线焊接、可选绕序翻转）
 */
function buildSculptedLoft(THREE, {
  uSegs = 36,
  vSegs = 24,
  samplePoint,
  capBottom = true,
  capTop = true,
  flipWinding = false,
  smoothPasses = 1,
  smoothStrength = 0.28,
}) {
  const stride = uSegs + 1;
  const gridX = new Float32Array((vSegs + 1) * stride);
  const gridY = new Float32Array((vSegs + 1) * stride);
  const gridZ = new Float32Array((vSegs + 1) * stride);

  for (let i = 0; i <= vSegs; i += 1) {
    const t = i / vSegs;
    for (let j = 0; j < uSegs; j += 1) {
      const theta = (j / uSegs) * Math.PI * 2;
      const [x, y, z] = samplePoint(t, theta);
      const k = i * stride + j;
      gridX[k] = x;
      gridY[k] = y;
      gridZ[k] = z;
    }
    // 严格闭合环接缝
    const k0 = i * stride;
    const ke = k0 + uSegs;
    gridX[ke] = gridX[k0];
    gridY[ke] = gridY[k0];
    gridZ[ke] = gridZ[k0];
  }

  // 对内部环做轻度邻域拉普拉斯光顺，令曲面如精抛瓷土般圆润柔和
  if (smoothPasses > 0 && smoothStrength > 0) {
    const tmpX = new Float32Array(gridX.length);
    const tmpY = new Float32Array(gridY.length);
    const tmpZ = new Float32Array(gridZ.length);
    for (let pass = 0; pass < smoothPasses; pass += 1) {
      tmpX.set(gridX);
      tmpY.set(gridY);
      tmpZ.set(gridZ);
      for (let i = 1; i < vSegs; i += 1) {
        for (let j = 0; j < uSegs; j += 1) {
          const jl = (j - 1 + uSegs) % uSegs;
          const jr = (j + 1) % uSegs;
          const k = i * stride + j;
          const kU = (i + 1) * stride + j;
          const kD = (i - 1) * stride + j;
          const kL = i * stride + jl;
          const kR = i * stride + jr;
          const avgX = (tmpX[kU] + tmpX[kD] + tmpX[kL] + tmpX[kR]) * 0.25;
          const avgY = (tmpY[kU] + tmpY[kD] + tmpY[kL] + tmpY[kR]) * 0.25;
          const avgZ = (tmpZ[kU] + tmpZ[kD] + tmpZ[kL] + tmpZ[kR]) * 0.25;
          gridX[k] = tmpX[k] + (avgX - tmpX[k]) * smoothStrength;
          gridY[k] = tmpY[k] + (avgY - tmpY[k]) * smoothStrength;
          gridZ[k] = tmpZ[k] + (avgZ - tmpZ[k]) * smoothStrength;
        }
        const k0 = i * stride;
        const ke = k0 + uSegs;
        gridX[ke] = gridX[k0];
        gridY[ke] = gridY[k0];
        gridZ[ke] = gridZ[k0];
      }
    }
  }

  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i <= vSegs; i += 1) {
    const t = i / vSegs;
    for (let j = 0; j <= uSegs; j += 1) {
      const k = i * stride + j;
      positions.push(gridX[k], gridY[k], gridZ[k]);
      uvs.push(j / uSegs, t);
    }
  }

  for (let i = 0; i < vSegs; i += 1) {
    for (let j = 0; j < uSegs; j += 1) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = i * stride + (j + 1);
      const d = (i + 1) * stride + (j + 1);
      if (flipWinding) {
        indices.push(a, b, c);
        indices.push(c, b, d);
      } else {
        indices.push(a, c, b);
        indices.push(c, d, b);
      }
    }
  }

  if (capBottom) {
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (let j = 0; j < uSegs; j += 1) {
      cx += gridX[j];
      cy += gridY[j];
      cz += gridZ[j];
    }
    const centerIdx = positions.length / 3;
    positions.push(cx / uSegs, cy / uSegs, cz / uSegs);
    uvs.push(0.5, 0);
    for (let j = 0; j < uSegs; j += 1) {
      if (flipWinding) {
        indices.push(centerIdx, j, j + 1);
      } else {
        indices.push(centerIdx, j + 1, j);
      }
    }
  }

  if (capTop) {
    const rowStart = vSegs * stride;
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (let j = 0; j < uSegs; j += 1) {
      cx += gridX[rowStart + j];
      cy += gridY[rowStart + j];
      cz += gridZ[rowStart + j];
    }
    const centerIdx = positions.length / 3;
    positions.push(cx / uSegs, cy / uSegs, cz / uSegs);
    uvs.push(0.5, 1);
    for (let j = 0; j < uSegs; j += 1) {
      if (flipWinding) {
        indices.push(centerIdx, rowStart + j + 1, rowStart + j);
      } else {
        indices.push(centerIdx, rowStart + j, rowStart + j + 1);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  // 焊接接缝法线，保证环面光影连续无竖缝
  const norm = geo.attributes.normal;
  for (let i = 0; i <= vSegs; i += 1) {
    const i0 = i * stride;
    const i1 = i0 + uSegs;
    const nx = norm.getX(i0) + norm.getX(i1);
    const ny = norm.getY(i0) + norm.getY(i1);
    const nz = norm.getZ(i0) + norm.getZ(i1);
    const len = Math.hypot(nx, ny, nz) || 1;
    norm.setXYZ(i0, nx / len, ny / len, nz / len);
    norm.setXYZ(i1, nx / len, ny / len, nz / len);
  }
  norm.needsUpdate = true;
  geo.computeBoundingSphere();
  geo.computeBoundingBox();
  return geo;
}

function tagJoint(obj, jointKey, cast = true, receive = true) {
  obj.userData.robotJointKey = jointKey;
  if (obj.isMesh) {
    obj.castShadow = cast;
    obj.receiveShadow = receive;
  }
  return obj;
}

/** 精确读取最低顶点 Y，让平底足掌严丝合缝贴合局部 y = 0 */
function groundPivotToLocalZero(THREE, root, pivot) {
  pivot.position.y = 0;
  root.updateMatrixWorld(true);
  const invRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const relMat = new THREE.Matrix4();
  const v = new THREE.Vector3();
  let minY = Infinity;
  pivot.traverse((o) => {
    if (!o.isMesh || !o.geometry?.attributes?.position) return;
    relMat.multiplyMatrices(invRoot, o.matrixWorld);
    const pos = o.geometry.attributes.position;
    for (let i = 0; i < pos.count; i += 1) {
      v.fromBufferAttribute(pos, i).applyMatrix4(relMat);
      if (v.y < minY) minY = v.y;
    }
  });
  if (Number.isFinite(minY)) {
    pivot.position.y = -minY;
  }
}

/* ------------------ 各部位圆润雕刻几何体 ------------------ */

/**
 * 圆润椭圆头部：光滑饱满的卵椭球，无凹坑与生硬折面
 */
function buildSmoothHeadGeo(THREE, adjHeadR) {
  const geo = new THREE.SphereGeometry(adjHeadR, 40, 32);
  geo.scale(0.80, 1.08, 0.90);
  geo.translate(0, adjHeadR * 1.06, 0);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  geo.computeBoundingBox();
  return geo;
}

/**
 * 圆润饱满胸腔外壳：柔和弧肩圆盖（绝无尖锐飞碟翼）+ 圆厚心形胸廓下缘
 */
function buildSmoothChestGeo(THREE, h, chestH, widthScale, depthScale, role) {
  const isFemale = role === 'female';
  const isChild = role === 'child';
  const wScale = widthScale * (isFemale ? 0.90 : (isChild ? 0.88 : 1.02));
  const dScale = depthScale * (isFemale ? 0.98 : 1.0);

  return buildSculptedLoft(THREE, {
    uSegs: 44,
    vSegs: 30,
    smoothPasses: 2,
    smoothStrength: 0.32,
    samplePoint(t, theta) {
      const s = Math.sin(theta);
      const c = Math.cos(theta);
      const absS = Math.abs(s);

      // 柔顺心形下缘（幅度适中，圆润自然包裹上腹）
      const frontDip = Math.pow(Math.max(0, c), 1.6);
      const backDip = Math.pow(Math.max(0, -c), 1.8);
      const sideArch = Math.pow(absS, 1.8);
      const yBottom = chestH * (0.04 - 0.06 * frontDip - 0.03 * backDip + 0.16 * sideArch);
      const yTop = chestH * (0.98 - 0.04 * Math.pow(Math.max(0, c), 2.0));

      // 圆头收边参数，底部与顶部都呈圆润椭球弧面
      const sinCap = Math.sin(Math.PI * t);
      const pillEnv = Math.pow(Math.max(0.004, sinCap), 0.44);
      const y = yBottom + (yTop - yBottom) * t;

      const rxCurve = sampleSmoothCurve(t, [
        [0.00, 0.50],
        [0.22, 0.82],
        [0.56, 0.98],
        [0.82, 1.02],
        [1.00, 0.36],
      ]);
      const rzCurve = sampleSmoothCurve(t, [
        [0.00, 0.56],
        [0.24, 0.88],
        [0.58, 1.02],
        [0.84, 0.92],
        [1.00, 0.40],
      ]);

      // 柔和饱满胸肌/胸廓曲线，与躯干自然融合
      const chestFull = bell(absS, 0.40, 0.46) * smoothstep(0.0, 0.72, c) * bell(t, 0.56, 0.38);
      const pecBoost = chestFull * (isFemale ? 0.22 : (isChild ? 0.05 : 0.10));
      const shoulderSoft = Math.pow(absS, 2.2) * bell(t, 0.82, 0.24) * (isChild ? 0.04 : (isFemale ? 0.08 : 0.12));

      const rx = h * 0.106 * wScale * rxCurve * (0.86 + 0.14 * pillEnv) * (1 + shoulderSoft);
      const rz = h * 0.078 * dScale * rzCurve * (0.86 + 0.14 * pillEnv) * (1 + pecBoost);
      return [s * rx, y, c * rz + h * 0.004 * smoothstep(0.2, 0.8, t)];
    },
  });
}

/**
 * 圆润斜切骨盆碗：厚实圆滑的胯缘，无尖锐外翻飞边
 */
function buildSmoothPelvisGeo(THREE, h, pelvisH, widthScale, depthScale, role) {
  const isFemale = role === 'female';
  const wScale = widthScale * (isFemale ? 1.06 : (role === 'child' ? 0.94 : 0.97));
  const dScale = depthScale * (isFemale ? 0.82 : 0.78);

  return buildSculptedLoft(THREE, {
    uSegs: 42,
    vSegs: 26,
    smoothPasses: 2,
    smoothStrength: 0.32,
    samplePoint(t, theta) {
      const s = Math.sin(theta);
      const c = Math.cos(theta);
      const absS = Math.abs(s);

      // 柔和的斜切 V 形胯缘（上沿温和抬高、下沿柔和上拱承接大腿球）
      const yTop = pelvisH * (0.66 + 0.12 * Math.pow(absS, 1.5) - 0.07 * Math.pow(Math.max(0, c), 1.5));
      const yBottom = pelvisH * (-0.34 + 0.28 * Math.pow(absS, 1.6));
      const y = yBottom + (yTop - yBottom) * t;

      const sinCap = Math.sin(Math.PI * t);
      const pillEnv = Math.pow(Math.max(0.006, sinCap), 0.42);
      const env = sampleSmoothCurve(t, [
        [0.00, 0.44],
        [0.24, 0.80],
        [0.58, 1.00],
        [0.84, 0.96],
        [1.00, 0.72],
      ]);

      // 柔和圆润臀部轮廓
      const glute = bell(absS, 0.44, 0.42) * smoothstep(-0.08, -0.82, c) * bell(t, 0.42, 0.40) * (isFemale ? 0.20 : 0.13);

      const rx = h * 0.098 * wScale * env * (0.86 + 0.14 * pillEnv);
      const rz = h * 0.088 * dScale * env * (0.86 + 0.14 * pillEnv) * (1 + glute);
      return [s * rx, y, c * rz - h * 0.004 * bell(t, 0.36, 0.35)];
    },
  });
}

/**
 * 光滑圆润卵形躯干球段（用于上下腹，饱满无扁飞碟感）
 */
function buildSmoothOvoidGeo(THREE, rx, ry, rz, widthScale = 1, biasTop = 1.0, biasBot = 1.0) {
  return buildSculptedLoft(THREE, {
    uSegs: 36,
    vSegs: 22,
    smoothPasses: 1,
    smoothStrength: 0.22,
    samplePoint(t, theta) {
      const s = Math.sin(theta);
      const c = Math.cos(theta);
      const phi = t * Math.PI;
      const sinP = Math.sin(phi);
      const rScale = Math.pow(Math.max(0.004, sinP), 0.82) * (biasBot + (biasTop - biasBot) * t) * widthScale;
      const y = (0.5 - 0.5 * Math.cos(phi)) * ry;
      return [s * rx * rScale, y, c * rz * rScale];
    },
  });
}

/**
 * 光滑连续四肢段（单条平滑曲线，两端圆润收口无缝嵌套球关节）
 */
function buildSmoothLimbGeo(THREE, {
  length,
  radius,
  sx,
  radiusCurve,
  sxScale = 0.96,
  szScale = 1.02,
  bulgeFn = null,
  topOffsetY = 0,
  bottomOffsetY = 0,
  uSegs = 28,
  vSegs = 24,
}) {
  const yTop = -topOffsetY;
  const yBottom = -length + bottomOffsetY;

  return buildSculptedLoft(THREE, {
    uSegs,
    vSegs,
    smoothPasses: 2,
    smoothStrength: 0.30,
    samplePoint(t, theta) {
      const s = Math.sin(theta);
      const c = Math.cos(theta);
      const lat = sx * s;

      // 两端平滑圆拱封口，贴合关节球弧度
      const endRound = 0.68 + 0.32 * Math.pow(Math.max(0.004, Math.sin(Math.PI * t)), 0.38);
      const rBase = radius * sampleSmoothCurve(t, radiusCurve) * endRound;
      let dr = 0;
      let dz = 0;
      if (bulgeFn) {
        const mod = bulgeFn(t, lat, c);
        dr = mod.dr || 0;
        dz = mod.dz || 0;
      }
      const r = Math.max(0.001, rBase * (1 + dr));
      const y = yBottom + (yTop - yBottom) * t;
      return [s * r * sxScale, y, c * r * szScale + dz];
    },
  });
}

/**
 * 光滑圆润手掌（标准人体手掌比例：掌长 ≈ 5.6% 身高，掌宽 ≈ 4.9% 身高）
 */
function buildSmoothPalmGeo(THREE, handW, palmH, handD, sx) {
  return buildSculptedLoft(THREE, {
    uSegs: 28,
    vSegs: 16,
    smoothPasses: 2,
    smoothStrength: 0.28,
    samplePoint(t, theta) {
      const s = Math.sin(theta);
      const c = Math.cos(theta);
      const y = -palmH * (1 - t); // t=1 腕部，t=0 指根

      const endCap = 0.72 + 0.28 * Math.pow(Math.max(0.004, Math.sin(Math.PI * t)), 0.40);
      const dEnv = sampleSmoothCurve(t, [
        [0.00, 0.88],
        [0.24, 1.04],
        [0.64, 0.96],
        [1.00, 0.56],
      ]);
      const wEnv = sampleSmoothCurve(t, [
        [0.00, 0.66],
        [0.32, 0.94],
        [0.72, 1.00],
        [1.00, 0.72],
      ]);
      // 柔和饱满大鱼际
      const thenar = bell(t, 0.60, 0.36) * smoothstep(0.1, 0.9, c) * smoothstep(-0.2, -0.9, sx * s) * 0.18;
      // 手掌略微自然内弯
      const gentleCurl = -sx * handW * 0.16 * (1 - t) * (1 - t);

      const rx = handW * 0.54 * wEnv * endCap * (1 + thenar * 0.6);
      const rz = handD * 0.52 * dEnv * endCap * (1 + thenar * 0.45);
      const px = Math.sign(s) * Math.pow(Math.abs(s), 0.86) * rx + gentleCurl;
      const pz = Math.sign(c) * Math.pow(Math.abs(c), 0.84) * rz;
      return [px, y, pz];
    },
  });
}

/**
 * 圆润光滑渐细指节
 */
function buildSmoothFingerGeo(THREE, len, rBase, rTip) {
  return buildSculptedLoft(THREE, {
    uSegs: 16,
    vSegs: 10,
    smoothPasses: 1,
    smoothStrength: 0.20,
    samplePoint(t, theta) {
      const s = Math.sin(theta);
      const c = Math.cos(theta);
      const y = -len * (1 - t);
      const tipCap = Math.sqrt(Math.max(0.03, 1 - Math.pow(Math.max(0, (0.18 - t) / 0.18), 2)));
      const baseCap = Math.sqrt(Math.max(0.12, 1 - Math.pow(Math.max(0, (t - 0.88) / 0.12), 2)));
      const r = (rTip + (rBase - rTip) * smoothstep(0.06, 0.96, t)) * tipCap * baseCap;
      return [s * r * 0.92, y, c * r];
    },
  });
}

/**
 * 圆润饱满后跟与高足弓（稳落平底 y = -footH * 0.88）
 */
function buildSmoothFootRearGeo(THREE, footW, footH, footLen, sx) {
  const rearLen = footLen * 0.72;
  const soleY = -footH * 0.88;
  return buildSculptedLoft(THREE, {
    uSegs: 32,
    vSegs: 18,
    flipWinding: true,
    smoothPasses: 1,
    smoothStrength: 0.24,
    samplePoint(t, theta) {
      const s = Math.sin(theta);
      const c = Math.cos(theta);
      const lat = sx * s;

      const z = -footLen * 0.24 + t * rearLen;
      const wScale = sampleSmoothCurve(t, [
        [0.00, 0.36],
        [0.20, 0.80],
        [0.52, 0.86],
        [0.82, 0.98],
        [1.00, 0.88],
      ]);
      const hTop = footH * sampleSmoothCurve(t, [
        [0.00, 0.32],
        [0.20, 0.86],
        [0.48, 0.96],
        [0.78, 0.62],
        [1.00, 0.38],
      ]);
      const archLift = footH * 0.05 * bell(t, 0.48, 0.24) * smoothstep(0.1, -0.8, lat);
      const yBot = soleY + archLift;
      const yTop = soleY + Math.max(footH * 0.20, hTop);

      const cy = c >= 0
        ? yBot + (yTop - yBot) * (0.48 + 0.52 * Math.pow(c, 0.80))
        : yBot + (yTop - yBot) * (0.48 * (1 - Math.pow(-c, 0.42)));

      const xOffset = sx * footW * 0.03 * (t - 0.35);
      return [s * footW * 0.50 * wScale + xOffset, cy, z];
    },
  });
}

/**
 * 圆润饱满前掌脚趾块（自然微弧偏大趾，底部平稳贴地）
 */
function buildSmoothFootToeGeo(THREE, footW, footH, footLen, sx) {
  const toeLen = footLen * 0.36;
  const zStart = footLen * 0.44;
  const soleY = -footH * 0.88;
  return buildSculptedLoft(THREE, {
    uSegs: 28,
    vSegs: 14,
    flipWinding: true,
    smoothPasses: 1,
    smoothStrength: 0.22,
    samplePoint(t, theta) {
      const s = Math.sin(theta);
      const c = Math.cos(theta);
      const lat = sx * s;

      const zLocal = t * toeLen;
      const wScale = sampleSmoothCurve(t, [
        [0.00, 0.88],
        [0.30, 1.00],
        [0.72, 0.82],
        [1.00, 0.16],
      ]);
      const hScale = sampleSmoothCurve(t, [
        [0.00, 0.44],
        [0.34, 0.46],
        [0.78, 0.28],
        [1.00, 0.10],
      ]);
      const yBot = soleY + footH * 0.035 * smoothstep(0.76, 1.0, t);
      const yTop = soleY + footH * hScale;
      const cy = c >= 0
        ? yBot + (yTop - yBot) * (0.46 + 0.54 * Math.pow(c, 0.78))
        : yBot + (yTop - yBot) * (0.46 * (1 - Math.pow(-c, 0.40)));

      const asymZ = -sx * footLen * 0.036 * lat * smoothstep(0.15, 0.9, t);
      const xBias = -sx * footW * 0.05 * smoothstep(0.25, 1.0, t);
      return [s * footW * 0.50 * wScale + xBias, cy, zStart + zLocal + asymZ];
    },
  });
}

/* ------------------ 主构建入口 ------------------ */

/**
 * 构建圆润细腻多关节白模三维网格与全身层级骨骼
 */
export function createArticulatedDollMesh(THREE, totalH, traits, options = {}) {
  const { role, widthScale, depthScale, headScale } = traits;
  const h = totalH;
  const baseColor = options.colorHex || DOLL_DEFAULT_SHELL_HEX;

  // 柔和哑光白泥材质：关节点使用同色系微深色调，过渡温润和谐
  const shellCol = new THREE.Color(baseColor);
  const jointCol = shellCol.clone().multiplyScalar(0.86);
  const socketCol = shellCol.clone().multiplyScalar(0.79);

  const shellMat = new THREE.MeshStandardMaterial({
    color: shellCol,
    roughness: 0.54,
    metalness: 0.02,
  });
  const jointMat = new THREE.MeshStandardMaterial({
    color: jointCol,
    roughness: 0.62,
    metalness: 0.02,
  });
  const socketMat = new THREE.MeshStandardMaterial({
    color: socketCol,
    roughness: 0.68,
    metalness: 0.02,
  });

  const g = new THREE.Group();
  const posePivot = new THREE.Group();
  posePivot.name = 'doll_pose_pivot';
  g.add(posePivot);

  const limbScale = Math.max(0.76, (widthScale + depthScale) * 0.5);
  const isFemale = role === 'female';
  const legRatio = role === 'child' ? 0.425 : 0.495;
  const hipY = h * legRatio;
  const footH = h * 0.048;
  const ankleY = footH * 0.88;
  const legSpan = hipY - ankleY;
  const thighL = legSpan * 0.515;
  const shinL = legSpan - thighL;

  const hipWidth = h * 0.058 * (isFemale ? 1.06 : widthScale * 0.96);
  const thighR = h * 0.046 * limbScale * (isFemale ? 1.04 : 1.0);
  const calfR = h * 0.036 * limbScale;

  // 1. 骨盆模块（圆润斜切盆骨碗 + 饱满下腹卵球）
  const pelvisGroup = new THREE.Group();
  pelvisGroup.position.set(0, hipY, 0);
  posePivot.add(pelvisGroup);

  const pelvisH = h * 0.096;
  const pelvisGeo = buildSmoothPelvisGeo(THREE, h, pelvisH, widthScale, depthScale, role);
  pelvisGroup.add(tagJoint(new THREE.Mesh(pelvisGeo, shellMat), 'waist'));

  for (const sx of [-1, 1]) {
    const hipSocket = tagJoint(
      new THREE.Mesh(new THREE.SphereGeometry(thighR * 0.84, 22, 16), socketMat),
      sx < 0 ? 'leftHip' : 'rightHip'
    );
    hipSocket.scale.set(0.96, 0.90, 0.96);
    hipSocket.position.set(sx * hipWidth * 0.86, -pelvisH * 0.05, 0);
    pelvisGroup.add(hipSocket);
  }

  // 光滑下腹卵穹，自然从盆骨碗升起衔接细腰
  const lowerBellyH = h * 0.068;
  const lowerBellyGeo = buildSmoothOvoidGeo(
    THREE,
    h * 0.072 * widthScale * (isFemale ? 0.96 : 0.98),
    lowerBellyH,
    h * 0.058 * depthScale,
    1.0,
    0.72,
    1.06
  );
  const lowerBelly = tagJoint(new THREE.Mesh(lowerBellyGeo, shellMat), 'waist');
  lowerBelly.position.set(0, pelvisH * 0.28, 0);
  pelvisGroup.add(lowerBelly);

  // 2. 腰部圆润球节 + 饱满上腹卵球
  const waistPivotY = pelvisH * 0.28 + lowerBellyH * 0.90;
  const waistGroup = new THREE.Group();
  waistGroup.position.set(0, waistPivotY, 0);
  pelvisGroup.add(waistGroup);

  const waistBall = tagJoint(
    new THREE.Mesh(new THREE.SphereGeometry(h * 0.036 * limbScale, 20, 16), jointMat),
    'waist'
  );
  waistBall.scale.set(1.12, 0.78, 0.92);
  waistGroup.add(waistBall);

  const waistH = h * 0.074;
  const upperBellyGeo = buildSmoothOvoidGeo(
    THREE,
    h * 0.070 * widthScale * (isFemale ? 0.92 : 0.98),
    waistH,
    h * 0.056 * depthScale,
    1.0,
    1.04,
    0.80
  );
  const upperBelly = tagJoint(new THREE.Mesh(upperBellyGeo, shellMat), 'waist');
  upperBelly.position.set(0, -h * 0.008, 0);
  waistGroup.add(upperBelly);

  // 3. 胸腔（圆润饱满弧肩 + 柔滑心形下缘）
  const chestGroup = new THREE.Group();
  chestGroup.position.set(0, waistH * 0.62, 0);
  waistGroup.add(chestGroup);

  const chestCore = tagJoint(
    new THREE.Mesh(new THREE.SphereGeometry(h * 0.056 * limbScale, 20, 16), socketMat),
    'chest'
  );
  chestCore.scale.set(1.04, 0.86, 0.82);
  chestCore.position.set(0, h * 0.010, 0);
  chestGroup.add(chestCore);

  const chestH = h * 0.160;
  const chestGeo = buildSmoothChestGeo(THREE, h, chestH, widthScale, depthScale, role);
  chestGroup.add(tagJoint(new THREE.Mesh(chestGeo, shellMat), 'chest'));

  // 4. 颈部（饱满圆卵颈节 + 上下微缩衔接球）+ 圆润头部
  const neckBaseY = chestH * 0.92;
  const neckR = h * 0.026 * limbScale;
  const neckLowerBall = tagJoint(new THREE.Mesh(new THREE.SphereGeometry(neckR * 0.88, 18, 14), socketMat), 'head');
  neckLowerBall.scale.set(1.0, 0.78, 1.0);
  neckLowerBall.position.set(0, neckBaseY + neckR * 0.10, 0);
  chestGroup.add(neckLowerBall);

  const neckPillGeo = buildSmoothOvoidGeo(THREE, neckR * 1.06, h * 0.036, neckR * 0.94, 1.0, 0.98, 1.02);
  const neckPill = tagJoint(new THREE.Mesh(neckPillGeo, shellMat), 'head');
  neckPill.position.set(0, neckBaseY + h * 0.002, 0);
  chestGroup.add(neckPill);

  const headGroup = new THREE.Group();
  headGroup.position.set(0, neckBaseY + h * 0.036, 0);
  chestGroup.add(headGroup);

  const headNeckBall = tagJoint(new THREE.Mesh(new THREE.SphereGeometry(neckR * 0.82, 18, 14), jointMat), 'head');
  headNeckBall.scale.set(0.96, 0.88, 0.96);
  headGroup.add(headNeckBall);

  const adjHeadR = h * 0.074 * headScale;
  const headGeo = buildSmoothHeadGeo(THREE, adjHeadR);
  headGroup.add(tagJoint(new THREE.Mesh(headGeo, shellMat), 'head'));

  // 5. 双臂（标准比例：自然下垂时指尖位于大腿中上部）
  const chestShoulderFactor = isFemale ? 0.90 : (role === 'child' ? 0.88 : 1.02);
  const upperArmL = h * 0.158;
  const forearmL = h * 0.146;
  const shoulderX = h * 0.114 * widthScale * chestShoulderFactor;
  const shoulderY = chestH * 0.80;
  const armR = h * 0.029 * limbScale;

  // 标准人体手部尺寸（总长约身高 10.8%：手掌 5.6% + 中指 5.2%）
  const handTotalH = h * 0.108;
  const palmH = handTotalH * 0.52;
  const handW = h * 0.0175 * limbScale;
  const handD = h * 0.049 * limbScale;

  const makeArm = (sx) => {
    const side = sx < 0 ? 'left' : 'right';
    const shoulder = new THREE.Group();
    shoulder.position.set(sx * shoulderX, shoulderY, 0);
    chestGroup.add(shoulder);

    // 肩关节圆球无缝嵌套进圆润胸廓肩部
    const shBall = tagJoint(new THREE.Mesh(new THREE.SphereGeometry(armR * 0.92, 22, 16), jointMat), `${side}Shoulder`);
    shoulder.add(shBall);

    // 光滑大臂（单一优雅肌理曲线，零波纹）
    const upperGeo = buildSmoothLimbGeo(THREE, {
      length: upperArmL,
      radius: armR,
      sx,
      sxScale: 0.95,
      szScale: 1.02,
      topOffsetY: armR * 0.18,
      bottomOffsetY: armR * 0.14,
      radiusCurve: [
        [0.00, 0.72],
        [0.24, 0.78],
        [0.58, 0.98],
        [0.86, 0.96],
        [1.00, 0.76],
      ],
      bulgeFn(t, lat, c) {
        const bicep = bell(t, 0.54, 0.36) * smoothstep(0.0, 0.9, c) * 0.08;
        const deltoid = bell(t, 0.84, 0.24) * smoothstep(0.0, 0.9, lat) * 0.08;
        return { dr: bicep + deltoid };
      },
    });
    shoulder.add(tagJoint(new THREE.Mesh(upperGeo, shellMat), `${side}Shoulder`));

    // 肘关节
    const elbow = new THREE.Group();
    elbow.position.set(0, -upperArmL, 0);
    shoulder.add(elbow);

    const elbowBall = tagJoint(new THREE.Mesh(new THREE.SphereGeometry(armR * 0.70, 20, 16), jointMat), `${side}Elbow`);
    elbow.add(elbowBall);

    // 光滑前臂（上段圆润丰满，顺滑收束至纤细手腕）
    const foreGeo = buildSmoothLimbGeo(THREE, {
      length: forearmL,
      radius: armR,
      sx,
      sxScale: 0.92,
      szScale: 1.00,
      topOffsetY: armR * 0.10,
      bottomOffsetY: armR * 0.08,
      radiusCurve: [
        [0.00, 0.50],
        [0.24, 0.58],
        [0.58, 0.76],
        [0.84, 0.86],
        [1.00, 0.66],
      ],
      bulgeFn(t, lat, c) {
        const brachio = bell(t, 0.76, 0.30) * smoothstep(-0.1, 0.9, lat) * 0.08;
        const flexor = bell(t, 0.70, 0.30) * smoothstep(0.1, 0.9, c) * 0.06;
        return { dr: brachio + flexor };
      },
    });
    elbow.add(tagJoint(new THREE.Mesh(foreGeo, shellMat), `${side}Elbow`));

    // 腕关节与标准比例手掌
    const wrist = new THREE.Group();
    wrist.position.set(0, -forearmL, 0);
    elbow.add(wrist);

    const wristBall = tagJoint(new THREE.Mesh(new THREE.SphereGeometry(armR * 0.46, 18, 14), jointMat), `${side}Wrist`);
    wrist.add(wristBall);

    const palmGeo = buildSmoothPalmGeo(THREE, handW, palmH, handD, sx);
    const palm = tagJoint(new THREE.Mesh(palmGeo, shellMat), `${side}Wrist`);
    palm.position.set(0, -armR * 0.10, 0);
    wrist.add(palm);

    // 四根标准比例圆润双节手指（中指 5.2% + 手掌 5.6% = 总手长 10.8%）
    const fingerSpecs = [
      { zMul: 0.35, lenMul: 0.425, rMul: 0.36, spread: 0.045, curl: 0.08 }, // 食指
      { zMul: 0.12, lenMul: 0.480, rMul: 0.37, spread: 0.010, curl: 0.10 }, // 中指
      { zMul: -0.11, lenMul: 0.445, rMul: 0.35, spread: -0.020, curl: 0.12 }, // 无名指
      { zMul: -0.34, lenMul: 0.360, rMul: 0.31, spread: -0.055, curl: 0.14 }, // 小指
    ];
    for (let fi = 0; fi < fingerSpecs.length; fi += 1) {
      const spec = fingerSpecs[fi];
      const fTotalL = handTotalH * spec.lenMul;
      const seg1L = fTotalL * 0.54;
      const seg2L = fTotalL * 0.50;
      const fBaseR = handW * spec.rMul;

      const fRoot = new THREE.Group();
      fRoot.position.set(-sx * handW * 0.12, -armR * 0.10 - palmH * 0.90, spec.zMul * handD);
      fRoot.rotation.x = -spec.spread;
      // 掌心朝向身体内侧 (-sx)，绕 Z 轴屈曲时 -Y 向 -sx 偏转需取 -sx * curl
      fRoot.rotation.z = -sx * spec.curl;
      wrist.add(fRoot);

      const knuckleBase = tagJoint(new THREE.Mesh(new THREE.SphereGeometry(fBaseR * 0.96, 12, 10), shellMat), `${side}Wrist`);
      fRoot.add(knuckleBase);

      fRoot.add(tagJoint(new THREE.Mesh(buildSmoothFingerGeo(THREE, seg1L, fBaseR, fBaseR * 0.84), shellMat), `${side}Wrist`));

      const knuckleMid = tagJoint(new THREE.Mesh(new THREE.SphereGeometry(fBaseR * 0.78, 12, 10), jointMat), `${side}Wrist`);
      knuckleMid.position.set(0, -seg1L * 0.94, 0);
      fRoot.add(knuckleMid);

      const seg2 = tagJoint(new THREE.Mesh(buildSmoothFingerGeo(THREE, seg2L, fBaseR * 0.82, fBaseR * 0.54), shellMat), `${side}Wrist`);
      seg2.position.set(0, -seg1L * 0.92, 0);
      seg2.rotation.z = -sx * 0.16;
      fRoot.add(seg2);
    }

    // 标准比例双节拇指（朝前 +Z 微展、掌心朝内 -sx，左右手自然对应）
    const thumbRoot = new THREE.Group();
    thumbRoot.position.set(-sx * handW * 0.16, -armR * 0.10 - palmH * 0.40, handD * 0.44);
    thumbRoot.rotation.x = -0.46;
    thumbRoot.rotation.z = -sx * 0.22;
    wrist.add(thumbRoot);

    const thL1 = handTotalH * 0.22;
    const thL2 = handTotalH * 0.20;
    const thR = handW * 0.40;
    thumbRoot.add(tagJoint(new THREE.Mesh(buildSmoothFingerGeo(THREE, thL1, thR, thR * 0.86), shellMat), `${side}Wrist`));

    const thMid = tagJoint(new THREE.Mesh(new THREE.SphereGeometry(thR * 0.78, 12, 10), jointMat), `${side}Wrist`);
    thMid.position.set(0, -thL1 * 0.92, 0);
    thumbRoot.add(thMid);

    const thSeg2 = tagJoint(new THREE.Mesh(buildSmoothFingerGeo(THREE, thL2, thR * 0.82, thR * 0.56), shellMat), `${side}Wrist`);
    thSeg2.position.set(0, -thL1 * 0.90, 0);
    thSeg2.rotation.x = 0.16;
    thumbRoot.add(thSeg2);

    return { shoulder, elbow, wrist };
  };

  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);

  // 6. 双腿（圆润水滴大腿 + 柔和髌骨膝球 + 饱满小腿肚 + 扎实圆润双节足）
  const makeLeg = (sx) => {
    const side = sx < 0 ? 'left' : 'right';
    const hip = new THREE.Group();
    hip.position.set(sx * hipWidth, -pelvisH * 0.10, 0);
    pelvisGroup.add(hip);

    const hipBall = tagJoint(new THREE.Mesh(new THREE.SphereGeometry(thighR * 0.88, 22, 18), jointMat), `${side}Hip`);
    hip.add(hipBall);

    // 圆润饱满大腿（柔和外侧弧线，绝无棱角尖凸）
    const thighGeo = buildSmoothLimbGeo(THREE, {
      length: thighL,
      radius: thighR,
      sx,
      sxScale: 0.95,
      szScale: 1.03,
      topOffsetY: thighR * 0.10,
      bottomOffsetY: thighR * 0.14,
      radiusCurve: [
        [0.00, 0.68],
        [0.24, 0.74],
        [0.54, 0.92],
        [0.82, 1.02],
        [1.00, 0.84],
      ],
      bulgeFn(t, lat, c) {
        const quad = bell(t, 0.58, 0.38) * smoothstep(-0.1, 0.95, c) * 0.08;
        const outerSweep = bell(t, 0.76, 0.36) * smoothstep(-0.1, 0.95, lat) * (isFemale ? 0.10 : 0.06);
        return { dr: quad + outerSweep };
      },
    });
    hip.add(tagJoint(new THREE.Mesh(thighGeo, shellMat), `${side}Hip`));

    // 膝关节
    const knee = new THREE.Group();
    knee.position.set(0, -thighL, 0);
    hip.add(knee);

    const kneeBall = tagJoint(new THREE.Mesh(new THREE.SphereGeometry(calfR * 0.80, 22, 16), jointMat), `${side}Knee`);
    knee.add(kneeBall);

    const patellaGeo = new THREE.SphereGeometry(calfR * 0.58, 18, 14);
    patellaGeo.scale(0.86, 0.96, 0.54);
    const patella = tagJoint(new THREE.Mesh(patellaGeo, shellMat), `${side}Knee`);
    patella.position.set(0, calfR * 0.05, calfR * 0.44);
    knee.add(patella);

    // 圆润小腿（上段圆杯顺滑衔接饱满小腿肚，下端纤细柔和收口）
    const shinGeo = buildSmoothLimbGeo(THREE, {
      length: shinL,
      radius: calfR,
      sx,
      sxScale: 0.92,
      szScale: 1.04,
      topOffsetY: calfR * 0.12,
      bottomOffsetY: calfR * 0.10,
      radiusCurve: [
        [0.00, 0.52],
        [0.20, 0.52],
        [0.48, 0.74],
        [0.72, 0.94],
        [0.92, 0.82],
        [1.00, 0.66],
      ],
      bulgeFn(t, lat, c) {
        const calfBack = bell(t, 0.66, 0.32) * smoothstep(0.0, -0.95, c) * 0.14;
        const calfOuter = bell(t, 0.68, 0.30) * smoothstep(-0.1, 0.95, lat) * 0.06;
        return {
          dr: calfBack + calfOuter,
          dz: -calfR * 0.06 * bell(t, 0.64, 0.32),
        };
      },
    });
    knee.add(tagJoint(new THREE.Mesh(shinGeo, shellMat), `${side}Knee`));

    // 踝关节与圆润饱满双段足部
    const ankle = new THREE.Group();
    ankle.position.set(0, -shinL, 0);
    knee.add(ankle);

    const ankleBall = tagJoint(new THREE.Mesh(new THREE.SphereGeometry(calfR * 0.48, 18, 14), jointMat), `${side}Ankle`);
    ankle.add(ankleBall);

    const footLen = h * 0.136;
    const footW = h * 0.048 * limbScale;

    ankle.add(tagJoint(new THREE.Mesh(buildSmoothFootRearGeo(THREE, footW, footH, footLen, sx), shellMat), `${side}Ankle`));

    const midJoint = tagJoint(new THREE.Mesh(new THREE.CylinderGeometry(footH * 0.16, footH * 0.16, footW * 0.74, 14), jointMat), `${side}Ankle`);
    midJoint.rotation.z = Math.PI / 2;
    midJoint.position.set(0, -footH * 0.70, footLen * 0.46);
    ankle.add(midJoint);

    ankle.add(tagJoint(new THREE.Mesh(buildSmoothFootToeGeo(THREE, footW, footH, footLen, sx), shellMat), `${side}Ankle`));

    return { hip, knee, ankle };
  };

  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);

  // 精确按最低顶点把双脚掌平底吸附到局部 y = 0.0000
  groundPivotToLocalZero(THREE, g, posePivot);

  g.userData.posePivot = posePivot;
  g.userData.jointPose = {};
  g.userData.rig = {
    head: headGroup,
    chest: chestGroup,
    waist: waistGroup,
    leftShoulder: leftArm.shoulder,
    rightShoulder: rightArm.shoulder,
    leftElbow: leftArm.elbow,
    rightElbow: rightArm.elbow,
    leftWrist: leftArm.wrist,
    rightWrist: rightArm.wrist,
    leftHip: leftLeg.hip,
    rightHip: rightLeg.hip,
    leftKnee: leftLeg.knee,
    rightKnee: rightLeg.knee,
    leftAnkle: leftLeg.ankle,
    rightAnkle: rightLeg.ankle,
  };
  return g;
}

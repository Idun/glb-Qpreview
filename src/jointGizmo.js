/**
 * 细腻多关节白模 & 关节机器人 —— 选中关节 3D 旋转环 Gizmo
 * - 仅显示当前关节允许旋转的轴向（X 红 / Y 绿 / Z 蓝）
 * - 支持直接拖拽旋转环实时调整角度，并回写姿势数据与滑块 UI
 * - 屏幕恒定视觉尺寸、不参与截屏/缩略图、与 Object 级 TransformControls 互斥
 */

const AXIS_COLORS = {
  x: 0xff5252,
  y: 0x2dd475,
  z: 0x4594ff,
};

const AXIS_VECS = {
  x: [1, 0, 0],
  y: [0, 1, 0],
  z: [0, 0, 1],
};

// 与 src/main.js 中 applyRobotJointPose 的符号约定保持完全一致
const JOINT_AXIS_SIGNS = {
  head:          { x: 1,  y: 1,  z: 1 },
  chest:         { x: 1,  y: 1,  z: 1 },
  waist:         { x: 1,  y: 1,  z: 1 },
  leftShoulder:  { x: -1, y: -1, z: -1 },
  rightShoulder: { x: -1, y: 1,  z: 1 },
  leftElbow:     { x: -1, y: 1,  z: 1 },
  rightElbow:    { x: -1, y: 1,  z: 1 },
  leftWrist:     { x: -1, y: -1, z: -1 },
  rightWrist:    { x: -1, y: 1,  z: 1 },
  leftHip:       { x: -1, y: -1, z: -1 },
  rightHip:      { x: -1, y: 1,  z: 1 },
  leftKnee:      { x: 1,  y: 1,  z: 1 },
  rightKnee:     { x: 1,  y: 1,  z: 1 },
  leftAnkle:     { x: 1,  y: 1,  z: -1 },
  rightAnkle:    { x: 1,  y: 1,  z: 1 },
};

const BASE_RING_ORDER = ['x', 'y', 'z'];

export function createJointRotationGizmo({
  THREE,
  scene,
  camera,
  canvas,
  getJointDefsForStyle,
  getTargetState,
  onChangeAngle,
  onDragStateChange,
}) {
  const group = new THREE.Group();
  group.name = '__jointRotationGizmo';
  group.visible = false;
  group.renderOrder = 998;
  scene.add(group);

  // 中心枢轴亮点（橙色强调）
  const pivotGeo = new THREE.SphereGeometry(0.065, 16, 12);
  const pivotMat = new THREE.MeshBasicMaterial({
    color: 0xff8326,
    depthTest: false,
    depthWrite: false,
    transparent: true,
    opacity: 0.96,
    toneMapped: false,
  });
  const pivotDot = new THREE.Mesh(pivotGeo, pivotMat);
  pivotDot.renderOrder = 1002;
  group.add(pivotDot);

  // 朝向相机的外圈参考细环
  const haloGeo = new THREE.TorusGeometry(1.18, 0.011, 8, 72);
  const haloMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    depthTest: false,
    depthWrite: false,
    transparent: true,
    opacity: 0.22,
    toneMapped: false,
  });
  const haloRing = new THREE.Mesh(haloGeo, haloMat);
  haloRing.renderOrder = 997;
  group.add(haloRing);

  // 拖拽时用于显示角度变化的扇形弧面
  const arcGroup = new THREE.Group();
  arcGroup.renderOrder = 996;
  group.add(arcGroup);
  let arcMesh = null;
  let arcMat = null;

  // 创建三个轴向环（可视细环 + 宽点击热区）
  const rings = {};
  const hitTargets = [];

  for (let i = 0; i < BASE_RING_ORDER.length; i += 1) {
    const axis = BASE_RING_ORDER[i];
    const radius = 0.94 + i * 0.075;
    const holder = new THREE.Group();
    holder.name = `__jointRing_${axis}`;

    // TorusGeometry 默认法线朝 +Z，旋转到对应轴向
    if (axis === 'x') holder.rotation.y = Math.PI / 2;
    else if (axis === 'y') holder.rotation.x = Math.PI / 2;

    const visGeo = new THREE.TorusGeometry(radius, 0.022, 12, 84);
    const visMat = new THREE.MeshBasicMaterial({
      color: AXIS_COLORS[axis],
      depthTest: false,
      depthWrite: false,
      transparent: true,
      opacity: 0.86,
      toneMapped: false,
    });
    const visMesh = new THREE.Mesh(visGeo, visMat);
    visMesh.renderOrder = 1000;
    holder.add(visMesh);

    // 稍宽的透明命中区，便于鼠标顺畅抓取
    const hitGeo = new THREE.TorusGeometry(radius, 0.125, 8, 48);
    const hitMat = new THREE.MeshBasicMaterial({
      color: AXIS_COLORS[axis],
      transparent: true,
      opacity: 0,
      depthTest: false,
      depthWrite: false,
    });
    const hitMesh = new THREE.Mesh(hitGeo, hitMat);
    hitMesh.userData.__jointGizmoAxis = axis;
    hitMesh.renderOrder = 1001;
    holder.add(hitMesh);
    hitTargets.push(hitMesh);

    group.add(holder);
    rings[axis] = {
      axis,
      radius,
      holder,
      visMesh,
      visMat,
      hitMesh,
      visGeo,
      hitGeo,
      hitMat,
      active: false,
      def: null,
    };
  }

  // 浮动角度提示徽章
  const badgeEl = document.createElement('div');
  badgeEl.className = 'joint-gizmo-badge hidden';
  document.body.appendChild(badgeEl);

  // 复用临时变量
  const _ray = new THREE.Raycaster();
  const _ndc = new THREE.Vector2();
  const _worldPos = new THREE.Vector3();
  const _parentQuat = new THREE.Quaternion();
  const _axisWorld = new THREE.Vector3();
  const _plane = new THREE.Plane();
  const _hitPt = new THREE.Vector3();
  const _startVec = new THREE.Vector3();
  const _curVec = new THREE.Vector3();
  const _cross = new THREE.Vector3();
  const _camDir = new THREE.Vector3();
  const _fallbackRef = new THREE.Vector3();

  let hoveredAxis = null;
  let activeDrag = null;
  let lastDragEndAt = 0;
  let suppressed = false;

  function setBadge(text, clientX, clientY, visible) {
    if (!visible) {
      badgeEl.classList.add('hidden');
      return;
    }
    badgeEl.textContent = text;
    badgeEl.style.left = `${Math.round(clientX + 16)}px`;
    badgeEl.style.top = `${Math.round(clientY - 12)}px`;
    badgeEl.classList.remove('hidden');
  }

  function clearArcMesh() {
    if (arcMesh) {
      arcGroup.remove(arcMesh);
      arcMesh.geometry?.dispose();
      arcMesh = null;
    }
    if (arcMat) {
      arcMat.dispose();
      arcMat = null;
    }
  }

  function updateArcVisual(axis, radius, startAngleRad, deltaRad) {
    clearArcMesh();
    const absDelta = Math.abs(deltaRad);
    if (absDelta < 0.01) return;
    const clamped = Math.min(absDelta, Math.PI * 1.95);
    const thetaStart = deltaRad >= 0 ? startAngleRad : startAngleRad - clamped;
    const geo = new THREE.CircleGeometry(radius * 0.96, Math.max(8, Math.ceil(clamped * 16)), thetaStart, clamped);
    arcMat = new THREE.MeshBasicMaterial({
      color: AXIS_COLORS[axis],
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    });
    arcMesh = new THREE.Mesh(geo, arcMat);
    arcGroup.rotation.set(0, 0, 0);
    if (axis === 'x') arcGroup.rotation.y = Math.PI / 2;
    else if (axis === 'y') arcGroup.rotation.x = Math.PI / 2;
    arcGroup.add(arcMesh);
  }

  function refreshRingStyles() {
    const draggingAxis = activeDrag?.axis || null;
    for (const axis of BASE_RING_ORDER) {
      const r = rings[axis];
      r.holder.visible = r.active;
      r.hitMesh.visible = r.active;
      if (!r.active) continue;
      if (draggingAxis) {
        const isCurrent = draggingAxis === axis;
        r.visMat.opacity = isCurrent ? 1.0 : 0.16;
        r.visMat.color.setHex(isCurrent ? 0xffffff : AXIS_COLORS[axis]).lerp(new THREE.Color(AXIS_COLORS[axis]), isCurrent ? 0.45 : 0);
        r.visMesh.scale.setScalar(isCurrent ? 1.02 : 0.99);
      } else if (hoveredAxis === axis) {
        r.visMat.opacity = 1.0;
        r.visMat.color.setHex(0xffffff).lerp(new THREE.Color(AXIS_COLORS[axis]), 0.5);
        r.visMesh.scale.setScalar(1.025);
      } else {
        r.visMat.opacity = 0.82;
        r.visMat.color.setHex(AXIS_COLORS[axis]);
        r.visMesh.scale.setScalar(1.0);
      }
    }
    haloMat.opacity = draggingAxis ? 0.34 : (hoveredAxis ? 0.28 : 0.18);
  }

  function getActiveAxesFor(propStyle, jointKey) {
    const defs = getJointDefsForStyle ? getJointDefsForStyle(propStyle) : [];
    const jointDef = defs.find((j) => j.key === jointKey) || null;
    return jointDef;
  }

  function sync() {
    if (suppressed) {
      group.visible = false;
      if (!activeDrag) setBadge('', 0, 0, false);
      return false;
    }
    const target = getTargetState?.();
    if (!target || !target.active || !target.prop || !target.jointKey) {
      if (activeDrag) endDrag();
      group.visible = false;
      hoveredAxis = null;
      setBadge('', 0, 0, false);
      return false;
    }
    const { prop, jointKey } = target;
    const jointObj = prop.userData?.rig?.[jointKey];
    const jointDef = getActiveAxesFor(prop.userData?.propStyle, jointKey);
    if (!jointObj || !jointDef) {
      if (activeDrag) endDrag();
      group.visible = false;
      hoveredAxis = null;
      setBadge('', 0, 0, false);
      return false;
    }

    prop.updateMatrixWorld(true);
    jointObj.getWorldPosition(_worldPos);
    if (jointObj.parent) {
      jointObj.parent.getWorldQuaternion(_parentQuat);
    } else {
      prop.getWorldQuaternion(_parentQuat);
    }

    group.position.copy(_worldPos);
    group.quaternion.copy(_parentQuat);

    // 随相机距离动态缩放，保证环视觉尺寸稳定、易抓取
    const dist = Math.max(0.25, camera.position.distanceTo(_worldPos));
    const totalH = Math.max(0.6, Number(prop.userData?.propTotalH || 1.65));
    const desiredScale = THREE.MathUtils.clamp(dist * 0.082, totalH * 0.065, totalH * 0.24);
    group.scale.setScalar(desiredScale);

    // 让外圈参考环始终朝向相机
    haloRing.lookAt(camera.position);

    const allowedAxes = new Set(jointDef.axes.map((a) => a.axis));
    for (const axis of BASE_RING_ORDER) {
      rings[axis].active = allowedAxes.has(axis);
      rings[axis].def = jointDef.axes.find((a) => a.axis === axis) || null;
    }
    refreshRingStyles();
    group.visible = true;
    return true;
  }

  function updateNdc(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    _ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    _ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    return true;
  }

  function hitTestAxis(clientX, clientY) {
    if (!group.visible || suppressed) return null;
    if (!updateNdc(clientX, clientY)) return null;
    const activeHits = hitTargets.filter((m) => m.visible);
    if (!activeHits.length) return null;
    _ray.setFromCamera(_ndc, camera);
    const hits = _ray.intersectObjects(activeHits, false);
    if (!hits.length) return null;
    return hits[0].object.userData.__jointGizmoAxis || null;
  }

  function getAxisBasis(axis, parentQuat) {
    const v = AXIS_VECS[axis];
    const axisWorld = new THREE.Vector3(v[0], v[1], v[2]).applyQuaternion(parentQuat).normalize();
    // 本地环平面内的起始基向量（用于计算扇形弧角）
    const refLocal = axis === 'x'
      ? new THREE.Vector3(0, 0, -1)
      : axis === 'y'
        ? new THREE.Vector3(1, 0, 0)
        : new THREE.Vector3(1, 0, 0);
    const refWorld = refLocal.clone().applyQuaternion(parentQuat).normalize();
    return { axisWorld, refWorld };
  }

  function projectPointerOntoDragPlane(clientX, clientY, drag) {
    if (!updateNdc(clientX, clientY)) return null;
    _ray.setFromCamera(_ndc, camera);
    if (_ray.ray.intersectPlane(drag.plane, _hitPt)) {
      const vec = _hitPt.clone().sub(drag.centerWorld);
      // 投影到环平面
      vec.addScaledVector(drag.axisWorld, -vec.dot(drag.axisWorld));
      if (vec.lengthSq() > 1e-8) return vec.normalize();
    }
    return null;
  }

  function onPointerMoveHover(e) {
    if (activeDrag) return;
    const hit = hitTestAxis(e.clientX, e.clientY);
    if (hit !== hoveredAxis) {
      hoveredAxis = hit;
      refreshRingStyles();
      canvas.style.cursor = hoveredAxis ? 'grab' : '';
    }
  }

  function onPointerDown(e) {
    if (e.button !== 0 || !group.visible || suppressed) return false;
    const axis = hitTestAxis(e.clientX, e.clientY);
    if (!axis) return false;

    const target = getTargetState?.();
    if (!target || !target.prop || !target.jointKey) return false;
    const { prop, jointKey } = target;
    const jointObj = prop.userData?.rig?.[jointKey];
    const jointDef = getActiveAxesFor(prop.userData?.propStyle, jointKey);
    const axisDef = jointDef?.axes.find((a) => a.axis === axis);
    if (!jointObj || !axisDef) return false;

    e.stopPropagation();
    e.preventDefault();

    prop.updateMatrixWorld(true);
    const centerWorld = jointObj.getWorldPosition(new THREE.Vector3());
    const parentQuat = jointObj.parent
      ? jointObj.parent.getWorldQuaternion(new THREE.Quaternion())
      : prop.getWorldQuaternion(new THREE.Quaternion());
    const { axisWorld, refWorld } = getAxisBasis(axis, parentQuat);
    camera.getWorldDirection(_camDir);

    // 优先使用垂直于旋转轴的平面；若视线几乎平齐环面，则退回到屏幕平面
    const useAxisPlane = Math.abs(_camDir.dot(axisWorld)) > 0.16;
    const planeNormal = useAxisPlane ? axisWorld.clone() : _camDir.clone().negate();
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(planeNormal, centerWorld);

    const startVal = Number(prop.userData?.jointPose?.[jointKey]?.[axis] || 0);
    const sign = JOINT_AXIS_SIGNS[jointKey]?.[axis] ?? 1;

    activeDrag = {
      pointerId: e.pointerId,
      axis,
      axisDef,
      jointKey,
      jointLabel: jointDef.label || jointKey,
      prop,
      centerWorld,
      parentQuat,
      axisWorld,
      refWorld,
      plane,
      useAxisPlane,
      startX: e.clientX,
      startY: e.clientY,
      startVal,
      currentVal: startVal,
      sign,
      startVec: null,
      startArcAngle: 0,
    };

    const initVec = projectPointerOntoDragPlane(e.clientX, e.clientY, activeDrag);
    if (initVec) {
      activeDrag.startVec = initVec;
      const tan = _fallbackRef.copy(axisWorld).cross(refWorld).normalize();
      activeDrag.startArcAngle = Math.atan2(initVec.dot(tan), initVec.dot(refWorld));
    }

    canvas.style.cursor = 'grabbing';
    try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
    hoveredAxis = axis;
    refreshRingStyles();
    setBadge(`${activeDrag.jointLabel} · ${axis.toUpperCase()} ${Math.round(startVal)}°`, e.clientX, e.clientY, true);
    onDragStateChange?.(true);
    return true;
  }

  function onPointerMoveDrag(e) {
    if (!activeDrag || e.pointerId !== activeDrag.pointerId) return;
    e.stopPropagation();

    let deltaRad = 0;
    if (activeDrag.useAxisPlane && activeDrag.startVec) {
      const curVec = projectPointerOntoDragPlane(e.clientX, e.clientY, activeDrag);
      if (curVec) {
        _cross.copy(activeDrag.startVec).cross(curVec);
        const sinA = _cross.dot(activeDrag.axisWorld);
        const cosA = activeDrag.startVec.dot(curVec);
        deltaRad = Math.atan2(sinA, cosA);
        updateArcVisual(activeDrag.axis, rings[activeDrag.axis].radius, activeDrag.startArcAngle, deltaRad);
      }
    } else {
      // 环面几乎侧对相机时，使用屏幕像素切向位移做顺滑兜底
      const dx = e.clientX - activeDrag.startX;
      const dy = e.clientY - activeDrag.startY;
      deltaRad = (dx - dy) * 0.014;
    }

    const deltaDeg = THREE.MathUtils.radToDeg(deltaRad) * activeDrag.sign;
    const rawNext = activeDrag.startVal + deltaDeg;
    const nextVal = Math.round(THREE.MathUtils.clamp(rawNext, activeDrag.axisDef.min, activeDrag.axisDef.max));
    if (nextVal !== activeDrag.currentVal) {
      activeDrag.currentVal = nextVal;
      onChangeAngle?.(activeDrag.prop, activeDrag.jointKey, activeDrag.axis, nextVal);
    }
    setBadge(
      `${activeDrag.jointLabel} · ${activeDrag.axis.toUpperCase()} ${activeDrag.currentVal}°`,
      e.clientX,
      e.clientY,
      true
    );
  }

  function endDrag(e) {
    if (!activeDrag) return;
    const pid = activeDrag.pointerId;
    activeDrag = null;
    lastDragEndAt = performance.now();
    clearArcMesh();
    setBadge('', 0, 0, false);
    canvas.style.cursor = hoveredAxis ? 'grab' : '';
    try {
      if (e?.pointerId !== undefined) canvas.releasePointerCapture(e.pointerId);
      else canvas.releasePointerCapture(pid);
    } catch (_) {}
    refreshRingStyles();
    onDragStateChange?.(false);
  }

  canvas.addEventListener('pointerdown', onPointerDown, true);
  canvas.addEventListener('pointermove', onPointerMoveHover);
  window.addEventListener('pointermove', onPointerMoveDrag, true);
  window.addEventListener('pointerup', endDrag, true);
  window.addEventListener('pointercancel', endDrag, true);

  return {
    group,
    sync,
    isDragging: () => Boolean(activeDrag),
    justFinishedDrag: (ms = 80) => (performance.now() - lastDragEndAt) < ms,
    isHovered: () => Boolean(hoveredAxis),
    setSuppressed(val) {
      suppressed = Boolean(val);
      if (suppressed && activeDrag) endDrag();
      sync();
    },
    dispose() {
      canvas.removeEventListener('pointerdown', onPointerDown, true);
      canvas.removeEventListener('pointermove', onPointerMoveHover);
      window.removeEventListener('pointermove', onPointerMoveDrag, true);
      window.removeEventListener('pointerup', endDrag, true);
      window.removeEventListener('pointercancel', endDrag, true);
      clearArcMesh();
      pivotGeo.dispose();
      pivotMat.dispose();
      haloGeo.dispose();
      haloMat.dispose();
      for (const axis of BASE_RING_ORDER) {
        const r = rings[axis];
        r.visGeo.dispose();
        r.visMat.dispose();
        r.hitGeo.dispose();
        r.hitMat.dispose();
      }
      badgeEl.remove();
      scene.remove(group);
    },
  };
}

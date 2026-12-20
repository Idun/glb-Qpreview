/* ============================================================
 * 多机位预览图与导演机位面板（独立模块，便于后续扩展）
 * - 右下角 2×2 实时机位预览图（#camPreviewDock）
 * - 左侧边栏「机位」项下的 机位 1~4 折叠配置卡片（#directorSlotList）
 * - 机位 1~4 点击弹出双列全量机位选择浮层（保留原机位并含景别/角度机位）
 * - 显隐偏好永久保存至 localStorage，支持快捷键切换
 * ==========================================================*/
import { ALL_CAM_PRESETS, CAM_PICKER_GROUPS } from './cameraPresets.js';
import { qingIconSvg } from './qingicon.js';

const STORAGE_KEY = 'glb_studio_cam_preview_enabled';
const COLLAPSED_STORAGE_KEY = 'glb_studio_cam_preview_collapsed';

export const DIRECTOR_TARGET_MODES = [
  { key: 'scene', label: '场景', icon: 'scene' },
  { key: 'object', label: '物体', icon: 'box' },
  { key: 'character', label: '人物', icon: 'user' },
];

export const DEFAULT_PREVIEW_SLOTS = [
  { id: 1, label: '全览', camKey: 'overview' },
  { id: 2, label: '俯视', camKey: 'top' },
  { id: 3, label: '正视', camKey: 'front' },
  { id: 4, label: '侧视', camKey: 'side' },
];

export function readCamPreviewEnabled() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw === null ? true : raw === '1';
  } catch {
    return true;
  }
}

export function writeCamPreviewEnabled(enabled) {
  try {
    localStorage.setItem(STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // 忽略存储受限场景
  }
}

export function readCamPreviewCollapsed() {
  try {
    return localStorage.getItem(COLLAPSED_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function writeCamPreviewCollapsed(collapsed) {
  try {
    localStorage.setItem(COLLAPSED_STORAGE_KEY, collapsed ? '1' : '0');
  } catch {
    // 忽略存储受限场景
  }
}

export function createCameraPreviewGrid(options) {
  const {
    THREE,
    container = document.getElementById('app') || document.body,
    toggleEl = document.getElementById('chkCamPreview'),
    sidebarListEl = document.getElementById('directorSlotList'),
    getSceneState,
    computePresetPose,
    getSelectedTargetInfo,
    getTargetFramingInfo,
    listDirectorTargets,
    onPickTarget,
    onTargetModeChange,
    onSelectPreset,
    onApplyCustomPose,
    onCaptureCurrentPose,
    onLocateSlot,
    onResetView,
    onSwapChange,
    getMainCameraState,
    renderMainSnapshot,
    renderSwappedFrameNow,
    updateDepthRangeForCamera,
  } = options;

  let enabled = readCamPreviewEnabled();
  let collapsed = readCamPreviewCollapsed();
  let swapped = false;
  let activeSlotId = 1;
  let lastSelectedSlotId = 1;
  let lastRefreshTime = 0;
  let lastMiniMainRefreshTime = 0;
  let roundRobinIndex = 0;
  let pickerTargetSlotId = null;
  let targetMode = 'scene'; // 'scene' | 'object' | 'character'
  let menuTabMode = 'scene'; // 当前下拉面板展示的标签
  let targetSearchQuery = '';
  let targetMenuFocusIdx = -1;
  let activeFlipCleanup = null;
  const lockedTargets = { object: null, character: null };
  const lockedLabels = { object: '', character: '' };
  const dirtySlotIds = new Set([1, 2, 3, 4]);

  const previewCam = new THREE.PerspectiveCamera(45, 16 / 9, 0.02, 2000);
  const previewRollAxis = new THREE.Vector3(0, 0, 1);
  const previewRollQuat = new THREE.Quaternion();
  const tmpCenter = new THREE.Vector3();

  const slots = DEFAULT_PREVIEW_SLOTS.map((item) => ({
    ...item,
    defaultLabel: item.label,
    defaultCamKey: item.camKey,
    roll: ALL_CAM_PRESETS[item.camKey]?.roll ?? 0,
    enabled: true,
    expanded: item.id !== 4,
    customPoses: { scene: null, object: null, character: null },
    get customPose() {
      return this.customPoses[targetMode] || null;
    },
    set customPose(val) {
      this.customPoses[targetMode] = val || null;
    },
    // 预览图 DOM 引用
    cardEl: null,
    canvas: null,
    ctx: null,
    emptyEl: null,
    emptyTextEl: null,
    labelEl: null,
    // 侧边栏卡片 DOM 引用
    sideCardEl: null,
    sideChevronEl: null,
    sideBodyEl: null,
    sideEnableChk: null,
    sidePresetBtn: null,
    sidePresetLabelEl: null,
    sideCamNameEl: null,
  }));

  /* ---------- 1. 右下角 2×2 导演视图预览网格 ---------- */
  const dock = document.createElement('section');
  dock.id = 'camPreviewDock';
  dock.className = 'cam-preview-dock';
  dock.setAttribute('aria-label', '多机位实时预览图');
  dock.innerHTML = `
    <div class="cam-preview-bar">
      <div class="cam-preview-bar-left">
        <span class="cam-preview-title">导演视图</span>
        <button type="button" class="cam-preview-action" data-action="activate" title="将当前选中的机位设为视窗活动机位">设为活动</button>
        <button type="button" class="cam-preview-action" data-action="capture" title="把当前主视窗视角保存到选中机位">取视窗</button>
        <button type="button" class="cam-preview-target-btn" id="btnCamPreviewTarget" aria-haspopup="dialog" aria-expanded="false" title="选择导演视图的拍摄锁定对象">
          <span class="cam-preview-target-icon" data-target-icon>${qingIconSvg('scene')}</span>
          <span class="cam-preview-target-label" data-target-label>场景</span>
          <span class="cam-preview-target-chevron">${qingIconSvg('chevron-down-s')}</span>
        </button>
        <button type="button" class="cam-preview-action cam-preview-icon-action" id="btnCamPreviewSwap" data-action="swap" aria-pressed="false" title="将四个机位与当前主视窗互换 (X)">
          <span class="cam-preview-btn-icon">${qingIconSvg('swap')}</span><span>互换</span>
        </button>
        <button type="button" class="cam-preview-action cam-preview-icon-action" id="btnCamPreviewCollapse" data-action="collapse" title="将导演视图收起到边缘 (H)">
          <span class="cam-preview-btn-icon">${qingIconSvg('fold-corner')}</span><span>收起</span>
        </button>
      </div>
      <button type="button" class="cam-preview-action cam-preview-reset" data-action="reset" title="恢复当前选中机位的默认机位与预览图">复位</button>
    </div>
    <div class="cam-preview-lock-bar hidden" id="camPreviewLockBar">
      <button type="button" class="cam-preview-lock-info" id="btnCamLockListOpen" title="点击搜索并切换锁定对象">
        <span class="cam-preview-lock-icon">${qingIconSvg('lock')}</span>
        <span class="cam-preview-lock-text" id="camPreviewLockText"></span>
      </button>
      <div class="cam-preview-lock-actions">
        <button type="button" class="cam-preview-lock-mini hidden" id="btnCamLockCurrent" title="切换锁定到当前选中的对象">锁定当前</button>
        <button type="button" class="cam-preview-lock-clear" id="btnCamLockClear" title="解除锁定并恢复场景视图">${qingIconSvg('close')}</button>
      </div>
    </div>
    <div class="cam-preview-grid"></div>
    <div class="cam-preview-main-slot hidden" id="camPreviewMainSlot">
      <button type="button" class="cam-preview-main-card" id="btnCamPreviewMainCard" title="点击切回主视窗（再次与四机位互换）">
        <div class="cam-preview-main-stage">
          <canvas class="cam-preview-main-canvas" id="camPreviewMainCanvas" width="420" height="236"></canvas>
          <div class="cam-preview-main-corner">
            <span class="cam-preview-main-tag">主视窗</span>
          </div>
        </div>
        <div class="cam-preview-footer cam-preview-main-footer" id="camPreviewMainFooter">主视窗</div>
      </button>
    </div>
  `;

  const gridEl = dock.querySelector('.cam-preview-grid');
  const mainSlotEl = dock.querySelector('#camPreviewMainSlot');
  const mainCardEl = dock.querySelector('#btnCamPreviewMainCard');
  const mainCanvasEl = dock.querySelector('#camPreviewMainCanvas');
  const mainCanvasCtx = mainCanvasEl ? mainCanvasEl.getContext('2d') : null;
  const mainFooterEl = dock.querySelector('#camPreviewMainFooter');
  const targetBtn = dock.querySelector('#btnCamPreviewTarget');
  const swapBtn = dock.querySelector('#btnCamPreviewSwap');
  const collapseBtn = dock.querySelector('#btnCamPreviewCollapse');
  const targetIconEl = dock.querySelector('[data-target-icon]');
  const targetLabelEl = dock.querySelector('[data-target-label]');
  const lockBarEl = dock.querySelector('#camPreviewLockBar');
  const lockListOpenBtn = dock.querySelector('#btnCamLockListOpen');
  const lockTextEl = dock.querySelector('#camPreviewLockText');
  const btnLockCurrent = dock.querySelector('#btnCamLockCurrent');
  const btnLockClear = dock.querySelector('#btnCamLockClear');

  // 收起后的边缘图标按钮
  const collapsedBtn = document.createElement('button');
  collapsedBtn.type = 'button';
  collapsedBtn.id = 'camPreviewCollapsedBtn';
  collapsedBtn.className = 'cam-preview-collapsed-btn hidden';
  collapsedBtn.setAttribute('aria-label', '展开导演视图 (H)');
  collapsedBtn.title = '展开导演视图 (H)';
  collapsedBtn.innerHTML = `<span class="cam-preview-collapsed-icon">${qingIconSvg('layout-grid')}</span>`;
  container.appendChild(collapsedBtn);

  // 互换后主视窗位置的 2x2 四机位独立视窗网格容器
  const mainGridStage = document.createElement('div');
  mainGridStage.id = 'camMainGridStage';
  mainGridStage.className = 'cam-main-grid-stage hidden';
  mainGridStage.setAttribute('aria-label', '四机位主视窗网格');
  mainGridStage.addEventListener('contextmenu', (e) => e.preventDefault());

  const cellDragScratchPos = new THREE.Vector3();
  const cellDragScratchTarget = new THREE.Vector3();
  const cellDragScratchOffset = new THREE.Vector3();
  const cellDragScratchFwd = new THREE.Vector3();
  const cellDragScratchRight = new THREE.Vector3();
  const cellDragScratchUp = new THREE.Vector3();
  const cellDragScratchWorldUp = new THREE.Vector3(0, 1, 0);
  const cellDragScratchDelta = new THREE.Vector3();
  const cellDragScratchLookMat = new THREE.Matrix4();
  const cellDragScratchQuat = new THREE.Quaternion();
  const cellDragScratchRollQ = new THREE.Quaternion();
  const cellDragScratchAxisZ = new THREE.Vector3(0, 0, 1);
  let activeCellDrag = null;

  function persistSlotInteractivePose(slot, pos, target, fovDeg, rollDeg, focalMm, framing) {
    const cleanRoll = Math.abs(rollDeg) < 0.05 ? 0 : Math.max(-180, Math.min(180, Math.round(rollDeg)));
    const safePos = pos.clone();
    const safeTarget = target.clone();
    if (safePos.distanceToSquared(safeTarget) < 1e-6) {
      safePos.z += 1;
    }
    cellDragScratchLookMat.lookAt(safePos, safeTarget, cellDragScratchWorldUp);
    const quat = new THREE.Quaternion().setFromRotationMatrix(cellDragScratchLookMat);
    if (Math.abs(cleanRoll) > 1e-4) {
      cellDragScratchRollQ.setFromAxisAngle(cellDragScratchAxisZ, THREE.MathUtils.degToRad(cleanRoll));
      quat.multiply(cellDragScratchRollQ);
    }
    const existing = slot.customPose;
    const resolvedFocal = Number.isFinite(focalMm) && focalMm > 0
      ? focalMm
      : (existing?.focal ?? Math.round((36 / (2 * Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2) * (16 / 9))) * 10) / 10);
    const poseObj = {
      position: safePos,
      target: safeTarget,
      quaternion: quat,
      fov: fovDeg,
      focal: resolvedFocal,
      roll: cleanRoll,
      camMode: 'orbit',
      perspProjId: existing?.perspProjId || 'none',
      perspProjName: existing?.perspProjName || '',
      perspFovOverride: Number.isFinite(existing?.perspFovOverride) ? existing.perspFovOverride : null,
    };
    if (targetMode !== 'scene' && framing?.valid && framing.bounds) {
      framing.bounds.getCenter(tmpCenter);
      poseObj.relPosOffset = safePos.clone().sub(tmpCenter);
      poseObj.relTargetOffset = safeTarget.clone().sub(tmpCenter);
    }
    slot.customPose = poseObj;
    slot.roll = cleanRoll;
    const perspSuffix = poseObj.perspProjId && poseObj.perspProjId !== 'none' && poseObj.perspProjName
      ? ` · ${poseObj.perspProjName}`
      : '';
    slot.label = resolvedFocal ? `自定义(${Math.round(resolvedFocal)}mm)${perspSuffix}` : `自定义${perspSuffix}`;
    markDirty(slot.id);
    if (slot.sidePresetLabelEl) {
      slot.sidePresetLabelEl.textContent = slot.label;
    }
    if (slot.sideCamNameEl) {
      const rDeg = Math.round(cleanRoll);
      const rollSuffix = Math.abs(rDeg) >= 1 ? ` · ${rDeg > 0 ? '+' : ''}${rDeg}°` : '';
      slot.sideCamNameEl.textContent = `视窗·${Math.round(resolvedFocal || 24)}mm${rollSuffix}${perspSuffix}`;
    }
    if (slot.labelEl) {
      slot.labelEl.textContent = `机位${slot.id} ${slot.label}`;
    }
    const mc = mainGridCells[slot.id - 1];
    if (mc?.nameEl) {
      mc.nameEl.textContent = `机位${slot.id} ${slot.label}`;
    }
  }

  function resolveCellCurrentPose(slot, cellEl) {
    const stateInfo = getSceneState?.();
    const fovBase = stateInfo?.fov ?? 53;
    const r = cellEl.getBoundingClientRect();
    const aspect = r.width > 4 && r.height > 4 ? r.width / r.height : 16 / 9;
    const activeFov = slot.customPose ? slot.customPose.fov : fovBase;
    const framing = resolveActiveFraming();
    if (!framing.valid || !framing.bounds || framing.bounds.isEmpty()) return null;
    const pose = computeSlotPose(slot, aspect, activeFov);
    if (!pose) return null;
    const mainFocal = getMainCameraState?.()?.focal;
    const focalMm = slot.customPose?.focal ?? (Number.isFinite(mainFocal) ? mainFocal : undefined);
    return {
      position: pose.position.clone(),
      target: pose.target.clone(),
      fov: activeFov,
      roll: pose.roll ?? slot.roll ?? 0,
      focal: focalMm,
      framing,
      modelBounds: stateInfo?.modelBounds || framing.bounds,
    };
  }

  const mainGridCells = [];
  slots.forEach((slot) => {
    const cell = document.createElement('div');
    cell.setAttribute('role', 'button');
    cell.tabIndex = 0;
    cell.className = 'cam-main-cell';
    cell.dataset.slotId = String(slot.id);
    cell.title = `机位${slot.id} · 左键旋转 · 右键/Shift平移 · 滚轮缩放 · 双击切回主视窗`;

    const empty = document.createElement('div');
    empty.className = 'cam-main-cell-empty hidden';
    empty.innerHTML = '<span class="cam-preview-cube" aria-hidden="true"></span><span class="cam-main-cell-empty-txt"></span>';

    const labelBar = document.createElement('div');
    labelBar.className = 'cam-main-cell-label';
    const liveBadge = document.createElement('span');
    liveBadge.className = 'cam-main-cell-live';
    liveBadge.textContent = 'LIVE';
    const nameTxt = document.createElement('span');
    nameTxt.className = 'cam-main-cell-name';
    nameTxt.textContent = `机位${slot.id} ${slot.label}`;
    labelBar.append(liveBadge, nameTxt);

    const numCorner = document.createElement('span');
    numCorner.className = 'cam-main-cell-num';
    numCorner.textContent = String(slot.id);

    cell.append(empty, labelBar, numCorner);
    mainGridStage.appendChild(cell);

    cell.addEventListener('pointerdown', (e) => {
      if (!swapped || !slot.enabled) return;
      if (e.button !== 0 && e.button !== 1 && e.button !== 2) return;
      const cur = resolveCellCurrentPose(slot, cell);
      if (!cur) return;
      e.preventDefault();
      e.stopPropagation();
      const isPan = e.button === 1 || e.button === 2 || e.shiftKey;
      activeCellDrag = {
        slot,
        cellEl: cell,
        pointerId: e.pointerId,
        button: e.button,
        isPan,
        startX: e.clientX,
        startY: e.clientY,
        lastX: e.clientX,
        lastY: e.clientY,
        moved: false,
        posePos: cur.position,
        poseTarget: cur.target,
        fov: cur.fov,
        roll: cur.roll,
        focal: cur.focal,
        framing: cur.framing,
      };
      cell.classList.add('is-dragging');
      try { cell.setPointerCapture(e.pointerId); } catch (_) {}
    });

    cell.addEventListener('pointermove', (e) => {
      if (!activeCellDrag || activeCellDrag.pointerId !== e.pointerId || activeCellDrag.slot !== slot) return;
      const d = activeCellDrag;
      const dx = e.clientX - d.lastX;
      const dy = e.clientY - d.lastY;
      d.lastX = e.clientX;
      d.lastY = e.clientY;
      if (!d.moved && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) > 4) {
        d.moved = true;
        if (activeSlotId !== slot.id) {
          activeSlotId = slot.id;
          lastSelectedSlotId = slot.id;
          syncActiveUI();
        }
      }
      if (!d.moved || (dx === 0 && dy === 0)) return;

      const isPanNow = d.isPan || (d.button === 0 && e.shiftKey);
      if (isPanNow) {
        cellDragScratchFwd.copy(d.poseTarget).sub(d.posePos);
        const dist = Math.max(cellDragScratchFwd.length(), 0.05);
        cellDragScratchFwd.divideScalar(dist);
        cellDragScratchRight.crossVectors(cellDragScratchFwd, cellDragScratchWorldUp);
        if (cellDragScratchRight.lengthSq() < 1e-6) {
          cellDragScratchRight.set(1, 0, 0);
        } else {
          cellDragScratchRight.normalize();
        }
        cellDragScratchUp.crossVectors(cellDragScratchRight, cellDragScratchFwd).normalize();
        if (Math.abs(d.roll) > 0.05) {
          cellDragScratchQuat.setFromAxisAngle(cellDragScratchFwd, THREE.MathUtils.degToRad(d.roll));
          cellDragScratchRight.applyQuaternion(cellDragScratchQuat);
          cellDragScratchUp.applyQuaternion(cellDragScratchQuat);
        }
        const rect = cell.getBoundingClientRect();
        const vh = 2 * dist * Math.tan(THREE.MathUtils.degToRad(d.fov) / 2);
        const k = vh / Math.max(80, rect.height);
        cellDragScratchDelta.copy(cellDragScratchRight).multiplyScalar(-dx * k)
          .addScaledVector(cellDragScratchUp, dy * k);
        d.posePos.add(cellDragScratchDelta);
        d.poseTarget.add(cellDragScratchDelta);
      } else {
        cellDragScratchOffset.copy(d.posePos).sub(d.poseTarget);
        const dist = Math.max(cellDragScratchOffset.length(), 0.05);
        let theta = Math.atan2(cellDragScratchOffset.x, cellDragScratchOffset.z);
        let phi = Math.acos(THREE.MathUtils.clamp(cellDragScratchOffset.y / dist, -1, 1));
        theta -= dx * 0.0075;
        phi = THREE.MathUtils.clamp(phi - dy * 0.0075, 0.025, Math.PI - 0.025);
        const sinPhi = Math.sin(phi);
        cellDragScratchOffset.set(
          dist * sinPhi * Math.sin(theta),
          dist * Math.cos(phi),
          dist * sinPhi * Math.cos(theta)
        );
        d.posePos.copy(d.poseTarget).add(cellDragScratchOffset);
      }

      persistSlotInteractivePose(slot, d.posePos, d.poseTarget, d.fov, d.roll, d.focal, d.framing);
    });

    const finishCellDrag = (e) => {
      if (!activeCellDrag || activeCellDrag.pointerId !== e.pointerId || activeCellDrag.slot !== slot) return;
      const d = activeCellDrag;
      activeCellDrag = null;
      cell.classList.remove('is-dragging');
      try { cell.releasePointerCapture(e.pointerId); } catch (_) {}
      if (d.moved) {
        syncActiveUI();
      } else if (d.button === 0) {
        // 单击仅选中当前机位作为活动槽位，不覆盖主视窗缩略画面
        activeSlotId = slot.id;
        lastSelectedSlotId = slot.id;
        syncActiveUI();
      }
    };
    cell.addEventListener('pointerup', finishCellDrag);
    cell.addEventListener('pointercancel', finishCellDrag);

    cell.addEventListener('wheel', (e) => {
      if (!swapped || !slot.enabled) return;
      e.preventDefault();
      e.stopPropagation();
      const cur = resolveCellCurrentPose(slot, cell);
      if (!cur) return;
      const scale = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? Math.max(240, window.innerHeight * 0.5) : 1;
      const rawDelta = e.deltaY * scale;
      if (!rawDelta || !Number.isFinite(rawDelta)) return;
      const unit = THREE.MathUtils.clamp(Math.abs(rawDelta) / 100, 0.2, 4);
      const sign = Math.sign(rawDelta);

      cellDragScratchPos.copy(cur.position);
      cellDragScratchTarget.copy(cur.target);
      cellDragScratchOffset.copy(cellDragScratchPos).sub(cellDragScratchTarget);
      const dist = Math.max(cellDragScratchOffset.length(), 1e-4);
      cellDragScratchOffset.divideScalar(dist);
      const refBounds = cur.framing?.bounds || cur.modelBounds;
      const refSize = refBounds && !refBounds.isEmpty()
        ? Math.max(0.5, refBounds.getSize(new THREE.Vector3()).length())
        : 2;
      const step = Math.max(0.06, dist * 0.1) * unit;
      const nextDist = THREE.MathUtils.clamp(dist + sign * step, Math.max(0.12, refSize * 0.01), 1000);
      cellDragScratchPos.copy(cellDragScratchTarget).addScaledVector(cellDragScratchOffset, nextDist);

      activeSlotId = slot.id;
      lastSelectedSlotId = slot.id;
      persistSlotInteractivePose(slot, cellDragScratchPos, cellDragScratchTarget, cur.fov, cur.roll, cur.focal, cur.framing);
      syncActiveUI();
    }, { passive: false });

    cell.addEventListener('dblclick', (e) => {
      if (!swapped || !slot.enabled) return;
      e.preventDefault();
      e.stopPropagation();
      activateSlot(slot.id, true);
      if (swapped) setSwapped(false, { animate: true, announce: true });
    });

    cell.addEventListener('keydown', (e) => {
      if (!swapped || !slot.enabled) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        activeSlotId = slot.id;
        lastSelectedSlotId = slot.id;
        syncActiveUI();
      }
    });

    mainGridCells.push({
      slot,
      el: cell,
      emptyEl: empty,
      emptyTxtEl: empty.querySelector('.cam-main-cell-empty-txt'),
      nameEl: nameTxt,
    });
  });
  container.appendChild(mainGridStage);

  function syncMainGridStageBounds() {
    const isClean = document.body.classList.contains('clean-preview');
    const leftOpen = !isClean && !document.body.classList.contains('panel-hidden');
    const rightOpen = !isClean && !document.body.classList.contains('storyboard-hidden');
    const leftEl = document.getElementById('panel');
    const rightEl = document.getElementById('storyboardPanel');
    const topEl = document.getElementById('topbar');
    const leftInset = leftOpen ? (leftEl?.offsetWidth || 296) : 0;
    const rightInset = rightOpen ? (rightEl?.offsetWidth || 320) : 0;
    const topInset = isClean ? 0 : (topEl?.offsetHeight || 46);
    mainGridStage.style.left = `${leftInset}px`;
    mainGridStage.style.right = `${rightInset}px`;
    mainGridStage.style.top = `${topInset}px`;
    mainGridStage.style.bottom = '0px';
  }

  let _layoutClassKey = '';
  const layoutObserver = new MutationObserver(() => {
    const nextKey = `${document.body.classList.contains('panel-hidden')}|${document.body.classList.contains('storyboard-hidden')}|${document.body.classList.contains('clean-preview')}`;
    if (nextKey !== _layoutClassKey) {
      _layoutClassKey = nextKey;
      syncMainGridStageBounds();
    }
  });
  layoutObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] });
  const handleStageResize = () => {
    syncMainGridStageBounds();
    if (!targetMenu.classList.contains('hidden')) positionTargetMenu();
  };
  window.addEventListener('resize', handleStageResize);
  syncMainGridStageBounds();

  // 拍摄对象精简下拉面板（顶部模式切换 + 搜索过滤 + 紧凑对象列表）
  const targetMenu = document.createElement('div');
  targetMenu.id = 'camPreviewTargetMenu';
  targetMenu.className = 'cam-preview-target-menu hidden';
  targetMenu.setAttribute('role', 'dialog');
  targetMenu.setAttribute('aria-label', '选择并锁定拍摄对象');
  targetMenu.innerHTML = `
    <div class="cptm-tabs" role="tablist" aria-label="拍摄对象类型"></div>
    <div class="cptm-search-wrap hidden" id="cptmSearchWrap">
      <span class="cptm-search-icon">${qingIconSvg('search')}</span>
      <input type="text" class="cptm-search-input" id="cptmSearchInput" placeholder="搜索名称…" autocomplete="off" spellcheck="false" />
      <button type="button" class="cptm-search-clear hidden" id="cptmSearchClear" title="清空搜索" aria-label="清空搜索">${qingIconSvg('close')}</button>
    </div>
    <div class="cptm-meta hidden" id="cptmMeta">
      <span id="cptmMetaCount">0 项</span>
      <button type="button" class="cptm-meta-action hidden" id="cptmLockCurrentBtn">锁定视窗选中</button>
    </div>
    <div class="cptm-list hidden" id="cptmList" role="listbox"></div>
    <div class="cptm-scene-note" id="cptmSceneNote">全局场景构图 · 切换物体或人物可搜索锁定</div>
  `;

  const tabsEl = targetMenu.querySelector('.cptm-tabs');
  const searchWrapEl = targetMenu.querySelector('#cptmSearchWrap');
  const searchInputEl = targetMenu.querySelector('#cptmSearchInput');
  const searchClearEl = targetMenu.querySelector('#cptmSearchClear');
  const metaEl = targetMenu.querySelector('#cptmMeta');
  const metaCountEl = targetMenu.querySelector('#cptmMetaCount');
  const metaLockCurrentBtn = targetMenu.querySelector('#cptmLockCurrentBtn');
  const listEl = targetMenu.querySelector('#cptmList');
  const sceneNoteEl = targetMenu.querySelector('#cptmSceneNote');

  DIRECTOR_TARGET_MODES.forEach((item) => {
    const tab = document.createElement('button');
    tab.type = 'button';
    tab.className = 'cptm-tab';
    tab.dataset.targetMode = item.key;
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-selected', String(item.key === targetMode));
    tab.innerHTML = `<span class="cptm-tab-icon">${qingIconSvg(item.icon)}</span><span>${item.label}</span>`;
    tab.addEventListener('click', () => {
      if (item.key === 'scene') {
        menuTabMode = 'scene';
        targetSearchQuery = '';
        if (searchInputEl) searchInputEl.value = '';
        closeTargetMenu();
        setTargetMode('scene', { announce: true });
        return;
      }
      menuTabMode = item.key;
      targetMenuFocusIdx = -1;
      targetSearchQuery = '';
      if (searchInputEl) searchInputEl.value = '';
      setTargetMode(item.key, { announce: false });
      renderTargetMenuContent({ focusSearch: true });
    });
    tabsEl.appendChild(tab);
  });
  container.appendChild(targetMenu);

  let currentFilteredItems = [];

  function positionTargetMenu() {
    if (!targetBtn || targetMenu.classList.contains('hidden')) return;
    const rect = targetBtn.getBoundingClientRect();
    const menuW = targetMenu.offsetWidth || 248;
    let left = rect.left;
    if (left + menuW > window.innerWidth - 8) {
      left = Math.max(8, window.innerWidth - menuW - 8);
    }
    targetMenu.style.left = `${left}px`;
    const spaceAbove = rect.top - 52;
    const menuH = targetMenu.offsetHeight || 180;
    if (spaceAbove >= Math.min(menuH, 160) || rect.bottom + menuH > window.innerHeight - 8) {
      targetMenu.style.top = 'auto';
      targetMenu.style.bottom = `${Math.max(8, window.innerHeight - rect.top + 6)}px`;
    } else {
      targetMenu.style.bottom = 'auto';
      targetMenu.style.top = `${Math.min(window.innerHeight - menuH - 8, rect.bottom + 6)}px`;
    }
  }

  function syncMenuFocusHighlight() {
    if (!listEl) return;
    const rows = listEl.querySelectorAll('.cptm-item');
    rows.forEach((row, idx) => {
      const focused = idx === targetMenuFocusIdx;
      row.classList.toggle('is-focused', focused);
      if (focused) row.scrollIntoView({ block: 'nearest' });
    });
  }

  function renderTargetMenuContent({ focusSearch = false } = {}) {
    tabsEl.querySelectorAll('.cptm-tab').forEach((tab) => {
      const on = tab.dataset.targetMode === menuTabMode;
      tab.classList.toggle('on', on);
      tab.setAttribute('aria-selected', String(on));
    });

    if (menuTabMode === 'scene') {
      searchWrapEl?.classList.add('hidden');
      metaEl?.classList.add('hidden');
      listEl?.classList.add('hidden');
      sceneNoteEl?.classList.remove('hidden');
      currentFilteredItems = [];
      positionTargetMenu();
      return;
    }

    sceneNoteEl?.classList.add('hidden');
    searchWrapEl?.classList.remove('hidden');
    metaEl?.classList.remove('hidden');
    listEl?.classList.remove('hidden');

    if (searchInputEl) {
      searchInputEl.placeholder = menuTabMode === 'character' ? '搜索人物名称…' : '搜索物体名称或分类…';
    }
    const q = targetSearchQuery.trim().toLowerCase();
    searchClearEl?.classList.toggle('hidden', !targetSearchQuery.length);

    const allItems = listDirectorTargets?.(menuTabMode) || [];
    const filtered = q
      ? allItems.filter((item) => {
          const hay = `${item.label || ''} ${item.rawName || ''} ${item.category || ''}`.toLowerCase();
          return hay.includes(q);
        })
      : allItems;
    currentFilteredItems = filtered;

    if (metaCountEl) {
      metaCountEl.textContent = q ? `${filtered.length} / ${allItems.length} 项` : `${allItems.length} 项`;
    }

    const sel = getSelectedTargetInfo?.();
    const canLockSel = Boolean(
      sel && sel.object && sel.kind === menuTabMode && sel.object !== lockedTargets[menuTabMode]
    );
    metaLockCurrentBtn?.classList.toggle('hidden', !canLockSel);

    listEl.innerHTML = '';
    if (!filtered.length) {
      const empty = document.createElement('div');
      empty.className = 'cptm-empty';
      empty.textContent = allItems.length
        ? '未找到匹配对象'
        : (menuTabMode === 'character' ? '当前场景暂无可选人物' : '当前场景暂无可选物体');
      listEl.appendChild(empty);
      targetMenuFocusIdx = -1;
      positionTargetMenu();
      return;
    }

    const lockedObj = lockedTargets[menuTabMode];
    filtered.forEach((item, idx) => {
      const isLockedItem = Boolean(lockedObj && item.object === lockedObj);
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'cptm-item' + (isLockedItem ? ' on' : '') + (idx === targetMenuFocusIdx ? ' is-focused' : '');
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', String(isLockedItem));
      row.title = item.category ? `${item.label} · ${item.category}` : item.label;

      const nameSpan = document.createElement('span');
      nameSpan.className = 'cptm-item-name';
      nameSpan.textContent = item.label || '(未命名)';
      row.appendChild(nameSpan);

      if (item.category) {
        const catSpan = document.createElement('span');
        catSpan.className = 'cptm-item-cat';
        catSpan.textContent = item.category;
        row.appendChild(catSpan);
      }

      if (isLockedItem) {
        const chk = document.createElement('span');
        chk.className = 'cptm-item-check';
        chk.innerHTML = qingIconSvg('check');
        row.appendChild(chk);
      }

      row.addEventListener('click', () => {
        lockTargetObject(menuTabMode, item.object, item.label, { announce: true, selectInViewport: true });
        closeTargetMenu();
      });
      listEl.appendChild(row);
    });

    positionTargetMenu();
    if (focusSearch && searchInputEl) {
      requestAnimationFrame(() => searchInputEl.focus());
    }
  }

  searchInputEl?.addEventListener('input', () => {
    targetSearchQuery = searchInputEl.value;
    targetMenuFocusIdx = -1;
    renderTargetMenuContent();
  });

  searchInputEl?.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      if (targetSearchQuery) {
        targetSearchQuery = '';
        searchInputEl.value = '';
        targetMenuFocusIdx = -1;
        renderTargetMenuContent();
      } else {
        closeTargetMenu();
      }
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!currentFilteredItems.length) return;
      targetMenuFocusIdx = (targetMenuFocusIdx + 1) % currentFilteredItems.length;
      syncMenuFocusHighlight();
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!currentFilteredItems.length) return;
      targetMenuFocusIdx = targetMenuFocusIdx <= 0 ? currentFilteredItems.length - 1 : targetMenuFocusIdx - 1;
      syncMenuFocusHighlight();
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      const pick = currentFilteredItems[targetMenuFocusIdx >= 0 ? targetMenuFocusIdx : 0];
      if (pick) {
        lockTargetObject(menuTabMode, pick.object, pick.label, { announce: true, selectInViewport: true });
        closeTargetMenu();
      }
    }
  });

  searchClearEl?.addEventListener('click', () => {
    targetSearchQuery = '';
    if (searchInputEl) {
      searchInputEl.value = '';
      searchInputEl.focus();
    }
    targetMenuFocusIdx = -1;
    renderTargetMenuContent();
  });

  metaLockCurrentBtn?.addEventListener('click', () => {
    if (menuTabMode === 'scene') return;
    lockCurrentSelection(menuTabMode, { announce: true });
    closeTargetMenu();
  });

  function closeTargetMenu() {
    targetMenu.classList.add('hidden');
    targetBtn?.setAttribute('aria-expanded', 'false');
    targetMenuFocusIdx = -1;
  }

  function openTargetMenu(preferredMode = targetMode) {
    if (!targetBtn) return;
    const isOpen = !targetMenu.classList.contains('hidden');
    if (isOpen && preferredMode === menuTabMode) {
      closeTargetMenu();
      return;
    }
    menuTabMode = preferredMode === 'object' || preferredMode === 'character' ? preferredMode : 'scene';
    targetSearchQuery = '';
    targetMenuFocusIdx = -1;
    if (searchInputEl) searchInputEl.value = '';
    targetMenu.classList.remove('hidden');
    targetBtn.setAttribute('aria-expanded', 'true');
    renderTargetMenuContent({ focusSearch: menuTabMode !== 'scene' });
  }

  targetBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    openTargetMenu(targetMode);
  });

  lockListOpenBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (targetMode === 'scene') return;
    openTargetMenu(targetMode);
  });

  btnLockCurrent?.addEventListener('click', () => {
    if (targetMode === 'scene') return;
    lockCurrentSelection(targetMode, { announce: true });
  });

  btnLockClear?.addEventListener('click', () => {
    setTargetMode('scene', { announce: true });
  });

  collapsedBtn.addEventListener('click', () => {
    setCollapsed(false, { persist: true });
  });

  mainCardEl?.addEventListener('click', () => {
    if (swapped) setSwapped(false, { animate: true, announce: true });
  });

  document.addEventListener('pointerdown', (e) => {
    if (targetMenu.classList.contains('hidden')) return;
    if (targetMenu.contains(e.target)) return;
    if (targetBtn?.contains(e.target)) return;
    if (lockListOpenBtn?.contains(e.target)) return;
    closeTargetMenu();
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !targetMenu.classList.contains('hidden')) {
      closeTargetMenu();
    }
  });

  slots.forEach((slot) => {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'cam-preview-card';
    card.dataset.slotId = String(slot.id);
    card.title = `切换到 机位${slot.id} ${slot.label}`;

    const stage = document.createElement('div');
    stage.className = 'cam-preview-stage';

    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 144;
    canvas.className = 'cam-preview-canvas';

    const empty = document.createElement('div');
    empty.className = 'cam-preview-empty';
    empty.innerHTML = '<span class="cam-preview-cube" aria-hidden="true"></span><span class="cam-preview-empty-txt"></span>';

    const corner = document.createElement('div');
    corner.className = 'cam-preview-corner';
    const badge = document.createElement('span');
    badge.className = 'cam-preview-rec';
    badge.textContent = 'LIVE';
    const num = document.createElement('span');
    num.className = 'cam-preview-num';
    num.textContent = String(slot.id);
    corner.append(badge, num);

    stage.append(canvas, empty, corner);

    const footer = document.createElement('div');
    footer.className = 'cam-preview-footer';
    footer.textContent = `机位${slot.id} ${slot.label}`;

    card.append(stage, footer);
    gridEl.appendChild(card);

    slot.cardEl = card;
    slot.canvas = canvas;
    slot.ctx = canvas.getContext('2d');
    slot.emptyEl = empty;
    slot.emptyTextEl = empty.querySelector('.cam-preview-empty-txt');
    slot.labelEl = footer;

    card.addEventListener('click', () => {
      if (!slot.enabled) return;
      activateSlot(slot.id, true);
    });
  });

  container.appendChild(dock);

  /* ---------- 2. 机位双列选择弹出层（截图2） ---------- */
  const popover = document.createElement('div');
  popover.id = 'camPresetPopover';
  popover.className = 'cam-picker-popover hidden';
  popover.setAttribute('role', 'dialog');
  popover.setAttribute('aria-label', '选择机位预设');

  const popoverInner = document.createElement('div');
  popoverInner.className = 'cam-picker-inner';
  CAM_PICKER_GROUPS.forEach((group, gIdx) => {
    if (gIdx > 0) {
      const div = document.createElement('div');
      div.className = 'cam-picker-divider';
      popoverInner.appendChild(div);
    }
    const title = document.createElement('div');
    title.className = 'cam-picker-group-title';
    title.textContent = group.title;
    popoverInner.appendChild(title);

    const grid = document.createElement('div');
    grid.className = 'cam-picker-grid';
    group.keys.forEach((key) => {
      const info = ALL_CAM_PRESETS[key];
      if (!info) return;
      const optBtn = document.createElement('button');
      optBtn.type = 'button';
      optBtn.className = 'cam-picker-opt';
      optBtn.dataset.camKey = key;
      optBtn.textContent = info.label;
      optBtn.addEventListener('click', () => {
        if (pickerTargetSlotId != null) {
          assignPresetToSlot(pickerTargetSlotId, key, true);
        }
        closePopover();
      });
      grid.appendChild(optBtn);
    });
    popoverInner.appendChild(grid);
  });
  popover.appendChild(popoverInner);
  container.appendChild(popover);

  function closePopover() {
    popover.classList.add('hidden');
    pickerTargetSlotId = null;
  }

  function openPopoverForSlot(slotId, anchorEl) {
    if (pickerTargetSlotId === slotId && !popover.classList.contains('hidden')) {
      closePopover();
      return;
    }
    const slot = slots.find((s) => s.id === slotId);
    if (!slot || !anchorEl) return;
    pickerTargetSlotId = slotId;

    popover.querySelectorAll('.cam-picker-opt').forEach((btn) => {
      btn.classList.toggle('on', !slot.customPose && btn.dataset.camKey === slot.camKey);
    });
    popover.classList.remove('hidden');

    const rect = anchorEl.getBoundingClientRect();
    const popW = popover.offsetWidth || 268;
    const popH = popover.offsetHeight || 340;
    let left = rect.right + 8;
    if (left + popW > window.innerWidth - 10) {
      left = Math.max(8, rect.left);
    }
    let top = rect.top - 12;
    if (top + popH > window.innerHeight - 10) {
      top = Math.max(52, window.innerHeight - popH - 10);
    }
    popover.style.left = `${left}px`;
    popover.style.top = `${top}px`;
  }

  document.addEventListener('pointerdown', (e) => {
    if (popover.classList.contains('hidden')) return;
    if (popover.contains(e.target)) return;
    if (e.target.closest?.('.dir-slot-preset-btn')) return;
    closePopover();
  });

  /* ---------- 3. 左侧边栏「机位 1~4」配置卡片（截图1） ---------- */
  function buildSidebarSlotCards() {
    if (!sidebarListEl) return;
    sidebarListEl.innerHTML = '';

    slots.forEach((slot) => {
      const card = document.createElement('div');
      card.className = 'dir-slot-card';
      card.dataset.slotId = String(slot.id);

      const header = document.createElement('div');
      header.className = 'dir-slot-header';

      const collapseBtn = document.createElement('button');
      collapseBtn.type = 'button';
      collapseBtn.className = 'dir-slot-collapse';
      collapseBtn.innerHTML = qingIconSvg(slot.expanded ? 'chevron-down-s' : 'chevron-right-s');
      collapseBtn.title = '展开/收起机位配置';

      const camIcon = document.createElement('span');
      camIcon.className = 'dir-slot-cam-icon';
      camIcon.innerHTML = qingIconSvg('camera');

      const title = document.createElement('span');
      title.className = 'dir-slot-title';
      title.textContent = `机位 ${slot.id}`;

      const enableLabel = document.createElement('label');
      enableLabel.className = 'dir-slot-check dir-slot-enable';
      const enableChk = document.createElement('input');
      enableChk.type = 'checkbox';
      enableChk.checked = slot.enabled;
      const enableText = document.createElement('span');
      enableText.textContent = '启用';
      enableLabel.append(enableChk, enableText);

      header.append(collapseBtn, camIcon, title, enableLabel);

      const body = document.createElement('div');
      body.className = 'dir-slot-body' + (slot.expanded ? '' : ' hidden');

      // 第1行：机位下拉按钮（弹出截图2双列机位选择）
      const presetBtn = document.createElement('button');
      presetBtn.type = 'button';
      presetBtn.className = 'dir-slot-preset-btn';
      presetBtn.title = '点击选择机位视角';
      presetBtn.innerHTML = `
        <span class="dir-slot-preset-arrow">${qingIconSvg('chevron-down-s')}</span>
        <span class="dir-slot-preset-text">机位${slot.id} ${slot.label}</span>
      `;

      // 第2行：摄像机：导演机位N [×]
      const camRow = document.createElement('div');
      camRow.className = 'dir-slot-cam-row';
      const camLabel = document.createElement('span');
      camLabel.className = 'dir-slot-cam-label';
      camLabel.textContent = '摄像机:';
      const camBox = document.createElement('div');
      camBox.className = 'dir-slot-cam-box';
      const camBoxIcon = document.createElement('span');
      camBoxIcon.className = 'dir-slot-cam-box-icon';
      camBoxIcon.innerHTML = qingIconSvg('selection');
      const camName = document.createElement('span');
      camName.className = 'dir-slot-cam-name';
      camName.textContent = `导演机位${slot.id}`;
      const clearBtn = document.createElement('button');
      clearBtn.type = 'button';
      clearBtn.className = 'dir-slot-cam-clear';
      clearBtn.title = '重置为默认机位';
      clearBtn.innerHTML = qingIconSvg('close');
      camBox.append(camBoxIcon, camName, clearBtn);
      camRow.append(camLabel, camBox);

      // 第3行：设为活动
      const row3 = document.createElement('div');
      row3.className = 'dir-slot-actions-single';
      const btnActivate = document.createElement('button');
      btnActivate.type = 'button';
      btnActivate.className = 'btn dir-slot-btn';
      btnActivate.textContent = '设为活动';
      row3.append(btnActivate);

      // 第4行：取视窗 + 定位
      const row4 = document.createElement('div');
      row4.className = 'dir-slot-actions-row';
      const btnCapture = document.createElement('button');
      btnCapture.type = 'button';
      btnCapture.className = 'btn dir-slot-btn';
      btnCapture.textContent = '取视窗';
      const btnLocate = document.createElement('button');
      btnLocate.type = 'button';
      btnLocate.className = 'btn dir-slot-btn';
      btnLocate.textContent = '定位';
      row4.append(btnCapture, btnLocate);

      body.append(presetBtn, camRow, row3, row4);
      card.append(header, body);
      sidebarListEl.appendChild(card);

      slot.sideCardEl = card;
      slot.sideChevronEl = collapseBtn;
      slot.sideBodyEl = body;
      slot.sideEnableChk = enableChk;
      slot.sidePresetBtn = presetBtn;
      slot.sidePresetLabelEl = presetBtn.querySelector('.dir-slot-preset-text');
      slot.sideCamNameEl = camName;

      collapseBtn.addEventListener('click', () => {
        slot.expanded = !slot.expanded;
        body.classList.toggle('hidden', !slot.expanded);
        collapseBtn.innerHTML = qingIconSvg(slot.expanded ? 'chevron-down-s' : 'chevron-right-s');
      });

      enableChk.addEventListener('change', () => {
        slot.enabled = enableChk.checked;
        if (slot.enabled) {
          markDirty(slot.id);
        } else if (activeSlotId === slot.id) {
          const fallback = slots.find((s) => s.enabled);
          activeSlotId = fallback ? fallback.id : -1;
        }
        syncActiveUI();
      });

      presetBtn.addEventListener('click', () => {
        openPopoverForSlot(slot.id, presetBtn);
      });

      clearBtn.addEventListener('click', () => {
        slot.customPose = null;
        slot.camKey = slot.defaultCamKey;
        slot.label = slot.defaultLabel;
        slot.roll = ALL_CAM_PRESETS[slot.defaultCamKey]?.roll ?? 0;
        syncActiveUI();
        markDirty(slot.id);
        if (activeSlotId === slot.id && slot.enabled) {
          applySlotToViewport(slot);
        }
      });

      btnActivate.addEventListener('click', () => {
        if (!slot.enabled) {
          slot.enabled = true;
          enableChk.checked = true;
        }
        activateSlot(slot.id, true);
      });

      btnCapture.addEventListener('click', () => {
        captureViewportToSlot(slot.id);
      });

      btnLocate.addEventListener('click', () => {
        if (!slot.enabled) {
          slot.enabled = true;
          enableChk.checked = true;
        }
        activeSlotId = slot.id;
        syncActiveUI();
        if (onLocateSlot) {
          onLocateSlot(slot);
        } else {
          activateSlot(slot.id, true);
        }
      });
    });
  }

  buildSidebarSlotCards();

  const dockResetBtn = dock.querySelector('[data-action="reset"]');

  /* ---------- 状态同步与核心操作 ---------- */
  function getModeMeta(mode = targetMode) {
    return DIRECTOR_TARGET_MODES.find((m) => m.key === mode) || DIRECTOR_TARGET_MODES[0];
  }

  function resolveActiveFraming() {
    if (targetMode === 'scene') {
      const stateInfo = getSceneState?.();
      const bounds = stateInfo?.modelBounds || null;
      return {
        mode: 'scene',
        valid: Boolean(bounds && !bounds.isEmpty()),
        bounds,
        isCharacter: false,
        facingYaw: 0,
        avoidInside: false,
        label: '场景',
        object: null,
      };
    }
    const locked = lockedTargets[targetMode];
    if (!locked) {
      return { mode: targetMode, valid: false, bounds: null, isCharacter: targetMode === 'character', facingYaw: 0, avoidInside: true, label: '', object: null };
    }
    const info = getTargetFramingInfo?.(targetMode, locked);
    if (!info || !info.valid || !info.bounds || info.bounds.isEmpty()) {
      lockedTargets[targetMode] = null;
      lockedLabels[targetMode] = '';
      return { mode: targetMode, valid: false, bounds: null, isCharacter: targetMode === 'character', facingYaw: 0, avoidInside: true, label: '', object: null };
    }
    if (info.label) lockedLabels[targetMode] = info.label;
    return {
      mode: targetMode,
      valid: true,
      bounds: info.bounds,
      isCharacter: Boolean(info.isCharacter),
      facingYaw: Number(info.facingYaw) || 0,
      avoidInside: true,
      label: info.label || lockedLabels[targetMode] || (targetMode === 'character' ? '人物' : '物体'),
      object: locked,
    };
  }

  function computeSlotPose(slot, aspect = 16 / 9, fovDeg = 53) {
    if (!slot) return null;
    const framing = resolveActiveFraming();
    if (!framing.valid) return null;
    const custom = slot.customPose;
    if (custom) {
      if (targetMode !== 'scene' && custom.relPosOffset && custom.relTargetOffset && framing.bounds) {
        framing.bounds.getCenter(tmpCenter);
        const pos = tmpCenter.clone().add(custom.relPosOffset);
        const target = tmpCenter.clone().add(custom.relTargetOffset);
        return {
          isCustom: true,
          position: pos,
          target,
          quaternion: custom.quaternion ? custom.quaternion.clone() : null,
          fov: custom.fov,
          focal: custom.focal,
          roll: custom.roll ?? slot.roll ?? 0,
          camMode: custom.camMode || 'orbit',
          framing,
        };
      }
      return {
        isCustom: true,
        position: custom.position.clone(),
        target: custom.target.clone(),
        quaternion: custom.quaternion ? custom.quaternion.clone() : null,
        fov: custom.fov,
        focal: custom.focal,
        roll: custom.roll ?? slot.roll ?? 0,
        camMode: custom.camMode || 'orbit',
        framing,
      };
    }

    if (targetMode === 'scene') {
      const pose = computePresetPose?.(slot.camKey, aspect, fovDeg);
      if (!pose) return null;
      return {
        isCustom: false,
        position: pose.position,
        target: pose.target,
        roll: slot.roll ?? 0,
        framing,
      };
    }

    const pose = computePresetPose?.(slot.camKey, aspect, fovDeg, {
      bounds: framing.bounds,
      isCharacter: framing.isCharacter,
      facingYaw: framing.facingYaw,
      avoidInside: true,
    });
    if (!pose) return null;
    return {
      isCustom: false,
      position: pose.position,
      target: pose.target,
      roll: slot.roll ?? 0,
      framing,
    };
  }

  function syncTargetUI() {
    const meta = getModeMeta(targetMode);
    const framing = resolveActiveFraming();
    const isLocked = targetMode !== 'scene' && framing.valid;
    const isPending = targetMode !== 'scene' && !framing.valid;

    if (targetIconEl) targetIconEl.innerHTML = qingIconSvg(meta.icon);
    if (targetLabelEl) targetLabelEl.textContent = meta.label;
    if (targetBtn) {
      targetBtn.classList.toggle('is-locked', isLocked);
      targetBtn.classList.toggle('is-pending', isPending);
      targetBtn.title = targetMode === 'scene'
        ? '当前拍摄对象：场景（点击切换）'
        : isLocked
          ? `当前锁定${meta.label}：${framing.label}（点击切换）`
          : `未锁定${meta.label}，请在视窗点击选中（点击切换）`;
    }

    // 更新旧逻辑中已替换的标签页选中状态（保留兼容）
    tabsEl.querySelectorAll('.cptm-tab').forEach((tab) => {
      const on = tab.dataset.targetMode === menuTabMode;
      tab.classList.toggle('on', on);
      tab.setAttribute('aria-selected', String(on));
    });

    if (lockBarEl) {
      if (targetMode === 'scene') {
        lockBarEl.classList.add('hidden');
      } else {
        lockBarEl.classList.remove('hidden');
        lockBarEl.classList.toggle('is-pending', isPending);
        if (lockTextEl) {
          if (isLocked) {
            lockTextEl.textContent = '';
            const prefix = document.createTextNode(`锁定${meta.label}：`);
            const strong = document.createElement('strong');
            strong.textContent = framing.label;
            lockTextEl.append(prefix, strong);
          } else {
            lockTextEl.textContent = `未锁定${meta.label}，点此搜索选择`;
          }
        }
        const sel = getSelectedTargetInfo?.() || null;
        const canSwitchToCurrent = Boolean(
          sel && sel.object && sel.kind === targetMode && sel.object !== lockedTargets[targetMode]
        );
        if (btnLockCurrent) {
          btnLockCurrent.classList.toggle('hidden', !canSwitchToCurrent);
          if (canSwitchToCurrent) {
            btnLockCurrent.title = `切换到当前选中的${meta.label}：${sel.label || ''}`;
          }
        }
      }
    }

    syncCollapsedBtnUI();
    if (!targetMenu.classList.contains('hidden')) {
      renderTargetMenuContent();
    }
  }

  function lockTargetObject(mode, obj, label = '', { announce = false, selectInViewport = false } = {}) {
    if ((mode !== 'object' && mode !== 'character') || !obj) return false;
    const info = getTargetFramingInfo?.(mode, obj);
    if (!info || !info.valid) {
      if (announce) {
        onTargetModeChange?.({
          mode,
          locked: false,
          label: '',
          message: '该对象当前不可见或已移除，无法锁定',
        });
      }
      return false;
    }
    const resolvedLabel = info.label || label || (mode === 'character' ? '人物' : '物体');
    lockedTargets[mode] = obj;
    lockedLabels[mode] = resolvedLabel;
    targetMode = mode;
    if (selectInViewport) {
      onPickTarget?.(mode, obj, resolvedLabel);
    }
    syncActiveUI();
    markDirty();
    if (announce) {
      onTargetModeChange?.({
        mode,
        locked: true,
        label: resolvedLabel,
        message: `导演视图已锁定${mode === 'character' ? '人物' : '物体'}：${resolvedLabel}`,
      });
    }
    return true;
  }

  function lockCurrentSelection(mode = targetMode, { announce = false } = {}) {
    if (mode !== 'object' && mode !== 'character') return false;
    const sel = getSelectedTargetInfo?.();
    if (!sel || !sel.object || sel.kind !== mode) {
      if (announce) {
        onTargetModeChange?.({
          mode,
          locked: false,
          label: '',
          message: mode === 'character' ? '请先在视窗中点击选中一个人物' : '请先在视窗中点击选中一个物体',
        });
      }
      syncTargetUI();
      return false;
    }
    return lockTargetObject(mode, sel.object, sel.label, { announce, selectInViewport: false });
  }

  function setTargetMode(nextMode, { announce = false } = {}) {
    const mode = nextMode === 'object' || nextMode === 'character' ? nextMode : 'scene';
    const prevMode = targetMode;
    targetMode = mode;

    if (mode === 'scene') {
      syncActiveUI();
      markDirty();
      if (announce && prevMode !== 'scene') {
        onTargetModeChange?.({ mode: 'scene', locked: false, label: '场景', message: '导演视图已切换回场景构图' });
      }
      return;
    }

    const sel = getSelectedTargetInfo?.();
    const existingInfo = lockedTargets[mode] ? getTargetFramingInfo?.(mode, lockedTargets[mode]) : null;
    const hasValidExisting = Boolean(existingInfo && existingInfo.valid);

    // 切换模式时：若当前视窗正选中匹配类型的对象且尚未锁定，则直接自动锁定
    if (!hasValidExisting) {
      lockedTargets[mode] = null;
      lockedLabels[mode] = '';
      if (sel && sel.object && sel.kind === mode) {
        lockedTargets[mode] = sel.object;
        lockedLabels[mode] = sel.label || (mode === 'character' ? '人物' : '物体');
      }
    }

    syncActiveUI();
    markDirty();

    if (announce) {
      const meta = getModeMeta(mode);
      if (lockedTargets[mode]) {
        onTargetModeChange?.({
          mode,
          locked: true,
          label: lockedLabels[mode],
          message: `导演视图已锁定${meta.label}：${lockedLabels[mode]}`,
        });
      } else {
        onTargetModeChange?.({
          mode,
          locked: false,
          label: '',
          message: `请先在视窗中点击选中一个${meta.label}以锁定构图`,
        });
      }
    }
  }

  function onSelectionChanged(sel) {
    if (targetMode === 'scene') return;
    // 在“等待锁定”状态下，用户点击匹配类型的对象即自动锁定
    if (!lockedTargets[targetMode] && sel && sel.object && sel.kind === targetMode) {
      lockedTargets[targetMode] = sel.object;
      lockedLabels[targetMode] = sel.label || (targetMode === 'character' ? '人物' : '物体');
      syncActiveUI();
      markDirty();
      onTargetModeChange?.({
        mode: targetMode,
        locked: true,
        label: lockedLabels[targetMode],
        message: `导演视图已锁定${targetMode === 'character' ? '人物' : '物体'}：${lockedLabels[targetMode]}`,
      });
      return;
    }
    syncTargetUI();
  }

  function onTargetRemoved(removedObj = null) {
    let changed = false;
    (['object', 'character']).forEach((mode) => {
      if (!lockedTargets[mode]) return;
      if (!removedObj || lockedTargets[mode] === removedObj) {
        lockedTargets[mode] = null;
        lockedLabels[mode] = '';
        changed = true;
      } else {
        const info = getTargetFramingInfo?.(mode, lockedTargets[mode]);
        if (!info || !info.valid) {
          lockedTargets[mode] = null;
          lockedLabels[mode] = '';
          changed = true;
        }
      }
    });
    if (changed) {
      syncActiveUI();
      markDirty();
    }
  }

  function resetTargetLock() {
    lockedTargets.object = null;
    lockedTargets.character = null;
    lockedLabels.object = '';
    lockedLabels.character = '';
    slots.forEach((slot) => {
      slot.customPoses.object = null;
      slot.customPoses.character = null;
    });
    targetMode = 'scene';
    closeTargetMenu();
    syncActiveUI();
    markDirty();
  }

  function syncActiveUI() {
    if (activeSlotId >= 1) {
      lastSelectedSlotId = activeSlotId;
    }
    if (dockResetBtn) {
      const targetId = activeSlotId >= 1 ? activeSlotId : lastSelectedSlotId;
      dockResetBtn.title = `复位 机位${targetId}（恢复该机位的默认视角与预览图）`;
    }
    syncTargetUI();
    const isPending = targetMode !== 'scene' && !resolveActiveFraming().valid;
    const pendingMsg = targetMode === 'character' ? '请先选中人物' : '请先选中物体';

    slots.forEach((slot) => {
      const isActive = slot.id === activeSlotId && slot.enabled;
      const custom = slot.customPose;
      const perspSuffix = custom?.perspProjId && custom.perspProjId !== 'none' && custom.perspProjName
        ? ` · ${custom.perspProjName}`
        : '';
      const displayLabel = custom
        ? (custom.focal ? `自定义(${Math.round(custom.focal)}mm)${perspSuffix}` : `自定义${perspSuffix}`)
        : (ALL_CAM_PRESETS[slot.camKey]?.label || slot.label);
      const labelText = `机位${slot.id} ${displayLabel}`;

      // 同步预览图卡片
      slot.cardEl.classList.toggle('is-active', isActive);
      slot.cardEl.classList.toggle('is-disabled', !slot.enabled);
      slot.labelEl.textContent = labelText;
      slot.cardEl.title = slot.enabled ? `切换到 ${labelText}` : `${labelText}（已禁用）`;

      if (!slot.enabled) {
        slot.emptyEl.classList.remove('hidden');
        if (slot.emptyTextEl) slot.emptyTextEl.textContent = '已禁用';
      } else if (isPending) {
        slot.emptyEl.classList.remove('hidden');
        if (slot.emptyTextEl) slot.emptyTextEl.textContent = pendingMsg;
      } else if (slot.emptyTextEl) {
        slot.emptyTextEl.textContent = '';
      }

      // 同步互换后主视窗四宫格单元格
      const mainCell = mainGridCells[slot.id - 1];
      if (mainCell) {
        mainCell.el.classList.toggle('is-active', isActive);
        mainCell.el.classList.toggle('is-disabled', !slot.enabled);
        mainCell.nameEl.textContent = labelText;
        mainCell.el.title = slot.enabled
          ? `${labelText} · 左键旋转 · 右键/Shift平移 · 滚轮缩放 · 双击切回主视窗`
          : `${labelText}（已禁用）`;
        if (!slot.enabled) {
          mainCell.emptyEl.classList.remove('hidden');
          if (mainCell.emptyTxtEl) mainCell.emptyTxtEl.textContent = '已禁用';
        } else if (isPending) {
          mainCell.emptyEl.classList.remove('hidden');
          if (mainCell.emptyTxtEl) mainCell.emptyTxtEl.textContent = pendingMsg;
        } else {
          mainCell.emptyEl.classList.add('hidden');
        }
      }

      // 同步左侧边栏机位卡片
      if (slot.sideCardEl) {
        slot.sideCardEl.classList.toggle('is-active', isActive);
        slot.sideCardEl.classList.toggle('is-disabled', !slot.enabled);
        if (slot.sideEnableChk) slot.sideEnableChk.checked = slot.enabled;
        if (slot.sidePresetLabelEl) slot.sidePresetLabelEl.textContent = labelText;
        if (slot.sideCamNameEl) {
          const rDeg = Math.round(custom?.roll ?? slot.roll ?? 0);
          const rollSuffix = Math.abs(rDeg) >= 1 ? ` · ${rDeg > 0 ? '+' : ''}${rDeg}°` : '';
          slot.sideCamNameEl.textContent = (custom
            ? `视窗·${Math.round(custom.focal || 24)}mm`
            : `导演机位${slot.id}`) + rollSuffix;
        }
      }
    });
    syncMainPreviewFooter();
  }

  function syncMainPreviewFooter() {
    if (!mainFooterEl) return;
    const camState = getMainCameraState?.();
    if (camState && Number.isFinite(camState.focal)) {
      const suffix = camState.label ? ` · ${camState.label}` : ` · ${Math.round(camState.focal)}mm`;
      mainFooterEl.textContent = `主视窗${suffix}`;
    } else {
      mainFooterEl.textContent = '主视窗';
    }
  }

  function syncCollapsedBtnUI() {
    const isLocked = targetMode !== 'scene' && resolveActiveFraming().valid;
    collapsedBtn.classList.toggle('is-accent', swapped || isLocked);
    if (swapped) {
      collapsedBtn.title = '展开导演视图（当前已与主视窗互换） (H)';
    } else if (isLocked) {
      collapsedBtn.title = `展开导演视图（已锁定：${lockedLabels[targetMode] || ''}） (H)`;
    } else {
      collapsedBtn.title = '展开导演视图 (H)';
    }
  }

  function syncDockVisibility() {
    dock.classList.toggle('hidden', !enabled);
    dock.classList.toggle('is-collapsed', enabled && collapsed);
    dock.setAttribute('aria-hidden', String(!enabled || collapsed));
    collapsedBtn.classList.toggle('hidden', !enabled);
    collapsedBtn.classList.toggle('is-visible', enabled && collapsed);
    collapsedBtn.setAttribute('aria-hidden', String(!enabled || !collapsed));
    syncCollapsedBtnUI();
  }

  function setCollapsed(nextCollapsed, { persist = true } = {}) {
    collapsed = Boolean(nextCollapsed);
    if (persist) writeCamPreviewCollapsed(collapsed);
    if (collapsed) {
      closeTargetMenu();
      closePopover();
    }
    syncDockVisibility();
    if (!collapsed && enabled) {
      markDirty();
      lastMiniMainRefreshTime = 0;
    }
  }

  function createSnapshotCanvas(srcCanvas, sx, sy, sw, sh, dstW, dstH) {
    const c = document.createElement('canvas');
    c.width = Math.max(16, Math.round(dstW));
    c.height = Math.max(16, Math.round(dstH));
    const ctx = c.getContext('2d');
    if (ctx && srcCanvas && sw > 0 && sh > 0) {
      try {
        ctx.drawImage(srcCanvas, sx, sy, sw, sh, 0, 0, c.width, c.height);
      } catch {
        ctx.fillStyle = '#242426';
        ctx.fillRect(0, 0, c.width, c.height);
      }
    }
    return c;
  }

  function runSwapFlipAnimation(goingToSwapped, firstMainRect, firstSlotRects, mainSnap, slotSnaps) {
    if (activeFlipCleanup) {
      activeFlipCleanup();
      activeFlipCleanup = null;
    }
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) return;

    const mainStageEl = dock.querySelector('.cam-preview-main-stage');
    const lastMainRect = goingToSwapped
      ? (mainStageEl?.getBoundingClientRect() || mainSlotEl?.getBoundingClientRect() || firstMainRect)
      : getMainViewportRect();
    const lastSlotRects = goingToSwapped
      ? mainGridCells.map((c) => c.el.getBoundingClientRect())
      : slots.map((s) => s.cardEl.getBoundingClientRect());

    const layer = document.createElement('div');
    layer.className = 'cam-swap-flip-layer';
    document.body.appendChild(layer);

    const animItems = [];
    const addFlyingCard = (snap, fromRect, toRect, zIdx, radiusFrom, radiusTo, startOpacity = 1, endOpacity = 1) => {
      if (!snap || fromRect.width < 4 || fromRect.height < 4 || toRect.width < 4 || toRect.height < 4) return;
      const wrap = document.createElement('div');
      wrap.className = 'cam-swap-flip-card';
      wrap.style.left = `${fromRect.left}px`;
      wrap.style.top = `${fromRect.top}px`;
      wrap.style.width = `${fromRect.width}px`;
      wrap.style.height = `${fromRect.height}px`;
      wrap.style.zIndex = String(zIdx);
      wrap.style.borderRadius = `${radiusFrom}px`;
      wrap.style.opacity = String(startOpacity);
      wrap.style.transform = 'translate3d(0, 0, 0) scale(1)';
      snap.style.width = '100%';
      snap.style.height = '100%';
      snap.style.display = 'block';
      wrap.appendChild(snap);
      layer.appendChild(wrap);
      animItems.push({ wrap, fromRect, toRect, radiusFrom, radiusTo, endOpacity });
    };

    if (goingToSwapped) {
      addFlyingCard(mainSnap, firstMainRect, lastMainRect, 2, 0, 5, 1, 0.96);
      slotSnaps.forEach((snap, i) => {
        addFlyingCard(snap, firstSlotRects[i], lastSlotRects[i], 3, 4, 6, 0.92, 1);
      });
    } else {
      slotSnaps.forEach((snap, i) => {
        addFlyingCard(snap, firstSlotRects[i], lastSlotRects[i], 2, 6, 4, 1, 0.94);
      });
      addFlyingCard(mainSnap, firstMainRect, lastMainRect, 3, 5, 0, 0.92, 1);
    }

    // 隐藏真实目标层以便与飞入卡片交叉淡入淡出
    mainGridStage.classList.add('is-animating');
    if (mainSlotEl) mainSlotEl.classList.add('is-animating');
    gridEl.classList.add('is-animating');
    void layer.offsetWidth;

    let done = false;
    let rafId = 0;
    let settleTimerId = 0;
    let timerId = 0;
    const cleanup = () => {
      if (done) return;
      done = true;
      if (rafId) cancelAnimationFrame(rafId);
      if (settleTimerId) clearTimeout(settleTimerId);
      if (timerId) clearTimeout(timerId);
      mainGridStage.classList.remove('is-animating');
      if (mainSlotEl) mainSlotEl.classList.remove('is-animating');
      gridEl.classList.remove('is-animating');
      layer.remove();
      if (activeFlipCleanup === cleanup) activeFlipCleanup = null;
    };
    activeFlipCleanup = cleanup;

    rafId = requestAnimationFrame(() => {
      layer.classList.add('is-active');
      animItems.forEach(({ wrap, fromRect, toRect, radiusTo, endOpacity }) => {
        const dx = toRect.left - fromRect.left;
        const dy = toRect.top - fromRect.top;
        const sx = toRect.width / Math.max(1, fromRect.width);
        const sy = toRect.height / Math.max(1, fromRect.height);
        wrap.style.transition = [
          'transform 420ms cubic-bezier(0.22, 1, 0.36, 1)',
          'border-radius 420ms cubic-bezier(0.22, 1, 0.36, 1)',
          'opacity 320ms cubic-bezier(0.22, 1, 0.36, 1)',
        ].join(', ');
        wrap.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})`;
        wrap.style.borderRadius = `${radiusTo / Math.max(0.25, Math.min(sx, sy))}px`;
        wrap.style.opacity = String(endOpacity);
      });
      // 卡片落位前开启平滑交叉渐显与微幅回弹缩放
      settleTimerId = window.setTimeout(() => {
        if (done) return;
        mainGridStage.classList.remove('is-animating');
        if (mainSlotEl) mainSlotEl.classList.remove('is-animating');
        gridEl.classList.remove('is-animating');
        layer.classList.add('is-settling');
      }, 310);
      timerId = window.setTimeout(cleanup, 520);
    });
  }

  function getMainViewportRect() {
    const isClean = document.body.classList.contains('clean-preview');
    const leftOpen = !isClean && !document.body.classList.contains('panel-hidden');
    const rightOpen = !isClean && !document.body.classList.contains('storyboard-hidden');
    const leftEl = document.getElementById('panel');
    const rightEl = document.getElementById('storyboardPanel');
    const topEl = document.getElementById('topbar');
    const left = leftOpen ? (leftEl?.offsetWidth || 296) : 0;
    const right = rightOpen ? (rightEl?.offsetWidth || 320) : 0;
    const top = isClean ? 0 : (topEl?.offsetHeight || 46);
    return {
      left,
      top,
      width: Math.max(64, window.innerWidth - left - right),
      height: Math.max(64, window.innerHeight - top),
      right: window.innerWidth - right,
      bottom: window.innerHeight,
    };
  }

  function clearActiveCellDrag() {
    if (!activeCellDrag) return;
    const prev = activeCellDrag;
    activeCellDrag = null;
    prev.cellEl?.classList.remove('is-dragging');
    try { prev.cellEl?.releasePointerCapture(prev.pointerId); } catch (_) {}
  }

  function setSwapped(nextSwapped, { animate = true, announce = false } = {}) {
    const target = Boolean(nextSwapped);
    if (target === swapped) return;
    clearActiveCellDrag();
    if (target && !enabled) {
      setEnabled(true, true);
    }

    const canAnimate = animate && enabled && !collapsed && !document.body.classList.contains('clean-preview');
    let firstMainRect = null;
    let firstSlotRects = null;
    let mainSnap = null;
    let slotSnaps = null;

    if (canAnimate) {
      syncMainGridStageBounds();
      if (target) {
        // 正常 → 互换
        firstMainRect = getMainViewportRect();
        firstSlotRects = slots.map((s) => s.cardEl.getBoundingClientRect());
        const mainGlCanvas = renderMainSnapshot?.() || null;
        if (mainGlCanvas) {
          const pr = mainGlCanvas.width / Math.max(1, window.innerWidth);
          mainSnap = createSnapshotCanvas(
            mainGlCanvas,
            firstMainRect.left * pr,
            firstMainRect.top * pr,
            firstMainRect.width * pr,
            firstMainRect.height * pr,
            Math.min(640, firstMainRect.width),
            Math.min(360, firstMainRect.height)
          );
        }
        slotSnaps = slots.map((s) => createSnapshotCanvas(s.canvas, 0, 0, s.canvas.width, s.canvas.height, s.canvas.width, s.canvas.height));
      } else {
        // 互换 → 正常
        const mainStageEl = dock.querySelector('.cam-preview-main-stage');
        firstMainRect = mainStageEl?.getBoundingClientRect() || mainSlotEl?.getBoundingClientRect() || null;
        firstSlotRects = mainGridCells.map((c) => c.el.getBoundingClientRect());
        const glCanvas = renderSwappedFrameNow?.() || null;
        if (mainCanvasEl) {
          mainSnap = createSnapshotCanvas(
            mainCanvasEl,
            0,
            0,
            mainCanvasEl.width,
            mainCanvasEl.height,
            mainCanvasEl.width,
            mainCanvasEl.height
          );
        }
        slotSnaps = mainGridCells.map((c, idx) => {
          if (glCanvas && c.slot.enabled) {
            const r = firstSlotRects[idx];
            const glRect = glCanvas.getBoundingClientRect();
            const pr = glCanvas.width / Math.max(1, glRect.width);
            return createSnapshotCanvas(
              glCanvas,
              (r.left - glRect.left) * pr,
              (r.top - glRect.top) * pr,
              r.width * pr,
              r.height * pr,
              Math.min(512, r.width),
              Math.min(288, r.height)
            );
          }
          const src = slots[idx]?.canvas;
          return src ? createSnapshotCanvas(src, 0, 0, src.width, src.height, src.width, src.height) : null;
        });
      }
    }

    swapped = target;
    document.body.classList.toggle('director-swapped', swapped);
    if (swapBtn) {
      swapBtn.classList.toggle('is-active', swapped);
      swapBtn.setAttribute('aria-pressed', String(swapped));
      swapBtn.title = swapped ? '切回主视窗与右下角四机位预览 (X)' : '将四个机位与当前主视窗互换 (X)';
    }
    gridEl.classList.toggle('hidden', swapped);
    mainSlotEl?.classList.toggle('hidden', !swapped);
    mainGridStage.classList.toggle('hidden', !swapped);
    syncMainGridStageBounds();
    syncActiveUI();
    markDirty();
    lastMiniMainRefreshTime = 0;
    if (swapped) {
      renderMiniMainPreview();
    }

    if (canAnimate && firstMainRect && firstSlotRects) {
      runSwapFlipAnimation(swapped, firstMainRect, firstSlotRects, mainSnap, slotSnaps);
    }

    onSwapChange?.(swapped, { announce });
  }

  function applySlotToViewport(slot) {
    if (!slot) return;
    if (targetMode !== 'scene') {
      const framing = resolveActiveFraming();
      if (!framing.valid) {
        onTargetModeChange?.({
          mode: targetMode,
          locked: false,
          label: '',
          message: `请先在视窗中点击选中一个${targetMode === 'character' ? '人物' : '物体'}`,
        });
        return;
      }
      if (slot.customPose) {
        const resolved = computeSlotPose(slot);
        if (resolved) {
          onApplyCustomPose?.({
            ...slot.customPose,
            position: resolved.position,
            target: resolved.target,
          }, slot);
        }
      } else if (slot.camKey) {
        onSelectPreset?.(slot.camKey, slot, framing);
      }
      return;
    }
    if (slot.customPose) {
      onApplyCustomPose?.(slot.customPose, slot);
    } else if (slot.camKey) {
      onSelectPreset?.(slot.camKey, slot, null);
    }
  }

  function activateSlot(slotId, applyCameraToMain = true) {
    const slot = slots.find((s) => s.id === slotId);
    if (!slot || !slot.enabled) return;
    activeSlotId = slot.id;
    syncActiveUI();
    if (applyCameraToMain) {
      applySlotToViewport(slot);
    }
  }

  function assignPresetToSlot(slotId, camKey, applyToMain = true) {
    const slot = slots.find((s) => s.id === slotId);
    const info = ALL_CAM_PRESETS[camKey];
    if (!slot || !info) return;
    slot.camKey = camKey;
    slot.label = info.label;
    slot.roll = info.roll ?? 0;
    slot.customPose = null;
    if (!slot.enabled) slot.enabled = true;
    activeSlotId = slot.id;
    syncActiveUI();
    markDirty(slot.id);
    if (applyToMain) {
      applySlotToViewport(slot);
    }
  }

  function captureViewportToSlot(slotId = activeSlotId) {
    const targetId = slotId >= 1 ? slotId : 1;
    const slot = slots.find((s) => s.id === targetId);
    const pose = onCaptureCurrentPose?.(targetId);
    if (!slot || !pose) return;
    const framing = resolveActiveFraming();
    if (targetMode !== 'scene' && framing.valid && framing.bounds) {
      framing.bounds.getCenter(tmpCenter);
      pose.relPosOffset = pose.position.clone().sub(tmpCenter);
      pose.relTargetOffset = pose.target.clone().sub(tmpCenter);
    }
    slot.customPose = pose;
    slot.roll = Number.isFinite(pose.roll) ? pose.roll : 0;
    const perspSuffix = pose.perspProjId && pose.perspProjId !== 'none' && pose.perspProjName
      ? ` · ${pose.perspProjName}`
      : '';
    slot.label = pose.focal ? `自定义(${Math.round(pose.focal)}mm)${perspSuffix}` : `自定义${perspSuffix}`;
    slot.enabled = true;
    activeSlotId = slot.id;
    syncActiveUI();
    markDirty(slot.id);
  }

  function setSlotRoll(slotId, rollDeg, customQuat = null) {
    const slot = slots.find((s) => s.id === slotId);
    if (!slot) return null;
    const cleanRoll = Math.abs(rollDeg) < 0.05 ? 0 : Math.max(-180, Math.min(180, Math.round(rollDeg)));
    slot.roll = cleanRoll;
    if (slot.customPose) {
      slot.customPose.roll = cleanRoll;
      if (customQuat) {
        slot.customPose.quaternion.copy(customQuat);
      }
    }
    syncActiveUI();
    markDirty(slot.id);
    return slot;
  }

  function getActiveSlotId() {
    return activeSlotId;
  }

  function getSlot(slotId) {
    return slots.find((s) => s.id === slotId) || null;
  }

  function syncActiveFromPreset(camKey) {
    const hit = slots.find((s) => s.enabled && !s.customPose && s.camKey === camKey);
    if (hit) {
      activeSlotId = hit.id;
    } else {
      activeSlotId = -1;
    }
    syncActiveUI();
    return hit || null;
  }

  function markDirty(slotId = null) {
    if (slotId == null) {
      slots.forEach((s) => dirtySlotIds.add(s.id));
    } else {
      dirtySlotIds.add(slotId);
    }
  }

  function setEnabled(nextEnabled, persist = true) {
    enabled = Boolean(nextEnabled);
    if (persist) writeCamPreviewEnabled(enabled);
    if (toggleEl) toggleEl.checked = enabled;
    if (!enabled) {
      closeTargetMenu();
      closePopover();
      if (swapped) {
        setSwapped(false, { animate: false, announce: false });
      }
    }
    syncDockVisibility();
    if (enabled) {
      markDirty();
      lastMiniMainRefreshTime = 0;
    }
  }

  function resetSelectedSlot(slotId = activeSlotId >= 1 ? activeSlotId : lastSelectedSlotId) {
    clearActiveCellDrag();
    closePopover();
    const targetId = slotId >= 1 ? slotId : 1;
    const slot = slots.find((s) => s.id === targetId) || slots[0];
    if (!slot) return;
    slot.label = slot.defaultLabel;
    slot.camKey = slot.defaultCamKey;
    slot.roll = ALL_CAM_PRESETS[slot.defaultCamKey]?.roll ?? 0;
    slot.customPose = null;
    slot.enabled = true;
    activeSlotId = slot.id;
    lastSelectedSlotId = slot.id;
    onResetView?.(slot.defaultCamKey, slot.id);
    syncActiveUI();
    markDirty(slot.id);
  }

  function resetAllSlots() {
    clearActiveCellDrag();
    closePopover();
    slots.forEach((slot) => {
      slot.label = slot.defaultLabel;
      slot.camKey = slot.defaultCamKey;
      slot.roll = ALL_CAM_PRESETS[slot.defaultCamKey]?.roll ?? 0;
      slot.customPose = null;
      slot.enabled = true;
    });
    activeSlotId = 1;
    lastSelectedSlotId = 1;
    syncActiveUI();
    markDirty();
    onResetView?.(slots[0].camKey, slots[0].id);
  }

  // 右下角顶部操作按钮
  dock.querySelector('[data-action="activate"]')?.addEventListener('click', () => {
    if (activeSlotId < 1) activeSlotId = lastSelectedSlotId || 1;
    activateSlot(activeSlotId, true);
  });

  dock.querySelector('[data-action="capture"]')?.addEventListener('click', () => {
    captureViewportToSlot(activeSlotId >= 1 ? activeSlotId : (lastSelectedSlotId || 1));
  });

  swapBtn?.addEventListener('click', () => {
    setSwapped(!swapped, { animate: true, announce: true });
  });

  collapseBtn?.addEventListener('click', () => {
    setCollapsed(true, { persist: true });
  });

  dock.querySelector('[data-action="reset"]')?.addEventListener('click', () => {
    resetSelectedSlot();
  });

  if (toggleEl) {
    toggleEl.checked = enabled;
    toggleEl.addEventListener('change', (e) => {
      setEnabled(e.target.checked, true);
    });
  }

  function renderSlot(slot) {
    if (!slot.enabled) {
      slot.emptyEl.classList.remove('hidden');
      return;
    }
    const stateInfo = getSceneState?.();
    if (!stateInfo) return;
    const { renderer, scene, fov, transformHelper, viewW, viewH } = stateInfo;

    const framing = resolveActiveFraming();
    if (!renderer || !scene || !framing.valid || !framing.bounds || framing.bounds.isEmpty() || viewW < 8 || viewH < 8) {
      slot.emptyEl.classList.remove('hidden');
      if (slot.emptyTextEl && targetMode !== 'scene' && !framing.valid) {
        slot.emptyTextEl.textContent = targetMode === 'character' ? '请先选中人物' : '请先选中物体';
      }
      return;
    }

    const tw = Math.min(256, Math.max(64, Math.floor(viewW)));
    const th = Math.min(144, Math.max(36, Math.floor(viewH)));
    const aspect = tw / th;

    previewCam.fov = slot.customPose ? slot.customPose.fov : fov;
    previewCam.aspect = aspect;
    previewCam.updateProjectionMatrix();

    previewCam.up.set(0, 1, 0);
    const pose = computeSlotPose(slot, aspect, previewCam.fov);
    if (!pose) {
      slot.emptyEl.classList.remove('hidden');
      return;
    }
    if (pose.isCustom) {
      previewCam.position.copy(pose.position);
      if (pose.quaternion && targetMode === 'scene') {
        previewCam.quaternion.copy(pose.quaternion);
      } else {
        previewCam.lookAt(pose.target);
        const rDeg = pose.roll ?? 0;
        if (Math.abs(rDeg) > 1e-4) {
          previewRollQuat.setFromAxisAngle(previewRollAxis, THREE.MathUtils.degToRad(rDeg));
          previewCam.quaternion.multiply(previewRollQuat);
        }
      }
    } else {
      previewCam.position.copy(pose.position);
      previewCam.lookAt(pose.target);
      const rDeg = pose.roll ?? 0;
      if (Math.abs(rDeg) > 1e-4) {
        previewRollQuat.setFromAxisAngle(previewRollAxis, THREE.MathUtils.degToRad(rDeg));
        previewCam.quaternion.multiply(previewRollQuat);
      }
    }
    previewCam.updateMatrixWorld(true);

    const prevHelperVis = transformHelper ? transformHelper.visible : false;
    if (transformHelper) transformHelper.visible = false;
    const extraGizmo = stateInfo.jointGizmoGroup || null;
    const prevExtraVis = extraGizmo ? extraGizmo.visible : false;
    if (extraGizmo) extraGizmo.visible = false;

    const prevScissorTest = renderer.getScissorTest();
    renderer.setViewport(0, 0, tw, th);
    renderer.setScissor(0, 0, tw, th);
    renderer.setScissorTest(true);
    renderer.render(scene, previewCam);

    const pr = renderer.getPixelRatio();
    const pw = Math.max(1, Math.round(tw * pr));
    const ph = Math.max(1, Math.round(th * pr));
    const srcW = Math.min(pw, renderer.domElement.width);
    const srcH = Math.min(ph, renderer.domElement.height);
    const srcY = Math.max(0, renderer.domElement.height - srcH);

    if (slot.ctx && srcW > 0 && srcH > 0) {
      slot.ctx.clearRect(0, 0, slot.canvas.width, slot.canvas.height);
      slot.ctx.drawImage(
        renderer.domElement,
        0,
        srcY,
        srcW,
        srcH,
        0,
        0,
        slot.canvas.width,
        slot.canvas.height
      );
      const lensRatio = Number(stateInfo.lensAspectRatio || 0);
      if (lensRatio > 0.1) {
        const cw = slot.canvas.width;
        const ch = slot.canvas.height;
        const cAspect = cw / Math.max(1, ch);
        let fx = 0, fy = 0, fw = cw, fh = ch;
        if (cAspect > lensRatio) {
          fw = Math.max(1, Math.round(ch * lensRatio));
          fx = Math.round((cw - fw) / 2);
        } else if (cAspect < lensRatio) {
          fh = Math.max(1, Math.round(cw / lensRatio));
          fy = Math.round((ch - fh) / 2);
        }
        if (fx > 0 || fy > 0) {
          slot.ctx.fillStyle = stateInfo.frameBlackout ? '#000000' : 'rgba(10, 10, 12, 0.56)';
          if (fy > 0) {
            slot.ctx.fillRect(0, 0, cw, fy);
            slot.ctx.fillRect(0, fy + fh, cw, ch - fy - fh);
          }
          if (fx > 0) {
            slot.ctx.fillRect(0, fy, fx, fh);
            slot.ctx.fillRect(fx + fw, fy, cw - fx - fw, fh);
          }
          slot.ctx.strokeStyle = 'rgba(255, 131, 38, 0.78)';
          slot.ctx.lineWidth = 1.5;
          slot.ctx.strokeRect(fx + 0.75, fy + 0.75, fw - 1.5, fh - 1.5);
        }
      }
      slot.emptyEl.classList.add('hidden');
    }

    renderer.setScissorTest(prevScissorTest);
    renderer.setViewport(0, 0, viewW, viewH);
    if (transformHelper) transformHelper.visible = prevHelperVis;
    if (extraGizmo) extraGizmo.visible = prevExtraVis;
  }

  function renderMiniMainPreview() {
    if (!mainCanvasEl || !mainCanvasCtx) return;
    const stateInfo = getSceneState?.();
    if (!stateInfo) return;
    const { renderer, scene, mainCamera, transformHelper, viewW, viewH } = stateInfo;
    if (!renderer || !scene || !mainCamera || viewW < 8 || viewH < 8) return;

    const tw = Math.min(420, Math.max(96, Math.floor(viewW)));
    const th = Math.min(236, Math.max(54, Math.floor(viewH)));
    const prevAspect = mainCamera.aspect;
    mainCamera.aspect = tw / th;
    mainCamera.updateProjectionMatrix();

    const prevHelperVis = transformHelper ? transformHelper.visible : false;
    if (transformHelper) transformHelper.visible = false;
    const extraGizmo = stateInfo.jointGizmoGroup || null;
    const prevExtraVis = extraGizmo ? extraGizmo.visible : false;
    if (extraGizmo) extraGizmo.visible = false;

    const prevScissorTest = renderer.getScissorTest();
    renderer.setViewport(0, 0, tw, th);
    renderer.setScissor(0, 0, tw, th);
    renderer.setScissorTest(true);
    if (stateInfo.isDepthMode) {
      updateDepthRangeForCamera?.(mainCamera);
      const prevTM = renderer.toneMapping;
      renderer.toneMapping = THREE.NoToneMapping;
      renderer.render(scene, mainCamera);
      renderer.toneMapping = prevTM;
    } else {
      renderer.render(scene, mainCamera);
    }

    const pr = renderer.getPixelRatio();
    const pw = Math.max(1, Math.round(tw * pr));
    const ph = Math.max(1, Math.round(th * pr));
    const srcW = Math.min(pw, renderer.domElement.width);
    const srcH = Math.min(ph, renderer.domElement.height);
    const srcY = Math.max(0, renderer.domElement.height - srcH);

    if (srcW > 0 && srcH > 0) {
      mainCanvasCtx.clearRect(0, 0, mainCanvasEl.width, mainCanvasEl.height);
      mainCanvasCtx.drawImage(
        renderer.domElement,
        0,
        srcY,
        srcW,
        srcH,
        0,
        0,
        mainCanvasEl.width,
        mainCanvasEl.height
      );
    }

    renderer.setScissorTest(prevScissorTest);
    renderer.setViewport(0, 0, viewW, viewH);
    mainCamera.aspect = prevAspect;
    mainCamera.updateProjectionMatrix();
    if (transformHelper) transformHelper.visible = prevHelperVis;
    if (extraGizmo) extraGizmo.visible = prevExtraVis;
    syncMainPreviewFooter();
  }

  function renderSwappedMainViewports() {
    if (!swapped) return false;
    const stateInfo = getSceneState?.();
    if (!stateInfo) return false;
    const { renderer, scene, fov, transformHelper, jointGizmoGroup, isDepthMode } = stateInfo;
    if (!renderer || !scene) return false;

    const canvasRect = renderer.domElement.getBoundingClientRect();
    if (canvasRect.width < 8 || canvasRect.height < 8) return false;

    const prevHelperVis = transformHelper ? transformHelper.visible : false;
    if (transformHelper) transformHelper.visible = false;
    const prevExtraVis = jointGizmoGroup ? jointGizmoGroup.visible : false;
    if (jointGizmoGroup) jointGizmoGroup.visible = false;

    const prevScissorTest = renderer.getScissorTest();
    const prevClearColor = new THREE.Color();
    renderer.getClearColor(prevClearColor);
    const prevClearAlpha = renderer.getClearAlpha();
    const prevTM = renderer.toneMapping;

    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, canvasRect.width, canvasRect.height);
    renderer.setClearColor(0x181819, 1);
    renderer.clear(true, true, true);

    const framing = resolveActiveFraming();
    if (isDepthMode) renderer.toneMapping = THREE.NoToneMapping;

    renderer.setScissorTest(true);
    mainGridCells.forEach(({ slot, el }) => {
      if (!slot.enabled || !framing.valid || !framing.bounds || framing.bounds.isEmpty()) return;
      const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4) return;
      const x = Math.round(r.left - canvasRect.left);
      const w = Math.max(1, Math.round(r.width));
      const h = Math.max(1, Math.round(r.height));
      const y = Math.round(canvasRect.bottom - r.bottom);
      const aspect = w / h;

      previewCam.fov = slot.customPose ? slot.customPose.fov : fov;
      previewCam.aspect = aspect;
      previewCam.updateProjectionMatrix();
      previewCam.up.set(0, 1, 0);

      const pose = computeSlotPose(slot, aspect, previewCam.fov);
      if (!pose) return;
      if (pose.isCustom) {
        previewCam.position.copy(pose.position);
        if (pose.quaternion && targetMode === 'scene') {
          previewCam.quaternion.copy(pose.quaternion);
        } else {
          previewCam.lookAt(pose.target);
          const rDeg = pose.roll ?? 0;
          if (Math.abs(rDeg) > 1e-4) {
            previewRollQuat.setFromAxisAngle(previewRollAxis, THREE.MathUtils.degToRad(rDeg));
            previewCam.quaternion.multiply(previewRollQuat);
          }
        }
      } else {
        previewCam.position.copy(pose.position);
        previewCam.lookAt(pose.target);
        const rDeg = pose.roll ?? 0;
        if (Math.abs(rDeg) > 1e-4) {
          previewRollQuat.setFromAxisAngle(previewRollAxis, THREE.MathUtils.degToRad(rDeg));
          previewCam.quaternion.multiply(previewRollQuat);
        }
      }
      previewCam.updateMatrixWorld(true);

      renderer.setViewport(x, y, w, h);
      renderer.setScissor(x, y, w, h);
      if (isDepthMode) updateDepthRangeForCamera?.(previewCam);
      renderer.render(scene, previewCam);
    });

    if (isDepthMode) renderer.toneMapping = prevTM;
    renderer.setClearColor(prevClearColor, prevClearAlpha);
    renderer.setScissorTest(prevScissorTest);
    renderer.setViewport(0, 0, canvasRect.width, canvasRect.height);
    if (transformHelper) transformHelper.visible = prevHelperVis;
    if (jointGizmoGroup) jointGizmoGroup.visible = prevExtraVis;
    return true;
  }

  function update(now = performance.now()) {
    if (!enabled) return;
    if (document.body.classList.contains('clean-preview') || document.body.classList.contains('shot-mode')) {
      return;
    }

    if (swapped) {
      if (!collapsed && now - lastMiniMainRefreshTime >= 110) {
        lastMiniMainRefreshTime = now;
        renderMiniMainPreview();
      }
      return;
    }

    if (collapsed) return;

    if (dirtySlotIds.size > 0) {
      const nextId = dirtySlotIds.values().next().value;
      dirtySlotIds.delete(nextId);
      const slot = slots.find((s) => s.id === nextId);
      if (slot) renderSlot(slot);
      return;
    }

    if (now - lastRefreshTime >= 220) {
      lastRefreshTime = now;
      const slot = slots[roundRobinIndex % slots.length];
      roundRobinIndex = (roundRobinIndex + 1) % slots.length;
      if (slot) renderSlot(slot);
    }
  }

  syncActiveUI();
  setEnabled(enabled, false);

  return {
    dock,
    collapsedBtn,
    mainGridStage,
    popover,
    targetMenu,
    slots,
    isEnabled: () => enabled,
    setEnabled,
    isCollapsed: () => collapsed,
    setCollapsed,
    isSwapped: () => swapped,
    setSwapped,
    renderSwappedMainViewports,
    getTargetMode: () => targetMode,
    setTargetMode,
    lockTargetObject,
    lockCurrentSelection,
    getLockedTarget: () => (targetMode === 'scene' ? null : lockedTargets[targetMode]),
    getActiveFraming: resolveActiveFraming,
    onSelectionChanged,
    onTargetRemoved,
    resetTargetLock,
    activateSlot,
    assignPresetToSlot,
    captureViewportToSlot,
    getActiveSlotId,
    getSlot,
    setSlotRoll,
    syncActiveFromPreset,
    markDirty,
    resetSelectedSlot,
    resetAllSlots,
    update,
    dispose: () => {
      activeFlipCleanup?.();
      layoutObserver.disconnect();
      window.removeEventListener('resize', handleStageResize);
      dock.remove();
      collapsedBtn.remove();
      mainGridStage.remove();
      popover.remove();
      targetMenu.remove();
    },
  };
}

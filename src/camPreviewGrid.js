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

export const DIRECTOR_TARGET_MODES = [
  { key: 'scene', label: '场景', desc: '全局场景构图', icon: 'scene' },
  { key: 'object', label: '物体', desc: '锁定选中物体', icon: 'box' },
  { key: 'character', label: '人物', desc: '锁定选中人物', icon: 'user' },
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
    onTargetModeChange,
    onSelectPreset,
    onApplyCustomPose,
    onCaptureCurrentPose,
    onLocateSlot,
    onResetView,
  } = options;

  let enabled = readCamPreviewEnabled();
  let activeSlotId = 1;
  let lastSelectedSlotId = 1;
  let lastRefreshTime = 0;
  let roundRobinIndex = 0;
  let pickerTargetSlotId = null;
  let targetMode = 'scene'; // 'scene' | 'object' | 'character'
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
        <button type="button" class="cam-preview-target-btn" id="btnCamPreviewTarget" aria-haspopup="listbox" aria-expanded="false" title="选择导演视图的拍摄锁定对象">
          <span class="cam-preview-target-icon" data-target-icon>${qingIconSvg('scene')}</span>
          <span class="cam-preview-target-label" data-target-label>场景</span>
          <span class="cam-preview-target-chevron">${qingIconSvg('chevron-down-s')}</span>
        </button>
      </div>
      <button type="button" class="cam-preview-action cam-preview-reset" data-action="reset" title="恢复当前选中机位的默认机位与预览图">复位</button>
    </div>
    <div class="cam-preview-lock-bar hidden" id="camPreviewLockBar">
      <div class="cam-preview-lock-info">
        <span class="cam-preview-lock-icon">${qingIconSvg('lock')}</span>
        <span class="cam-preview-lock-text" id="camPreviewLockText"></span>
      </div>
      <div class="cam-preview-lock-actions">
        <button type="button" class="cam-preview-lock-mini hidden" id="btnCamLockCurrent" title="切换锁定到当前选中的对象">锁定当前</button>
        <button type="button" class="cam-preview-lock-clear" id="btnCamLockClear" title="解除锁定并恢复场景视图">${qingIconSvg('close')}</button>
      </div>
    </div>
    <div class="cam-preview-grid"></div>
  `;

  const gridEl = dock.querySelector('.cam-preview-grid');
  const targetBtn = dock.querySelector('#btnCamPreviewTarget');
  const targetIconEl = dock.querySelector('[data-target-icon]');
  const targetLabelEl = dock.querySelector('[data-target-label]');
  const lockBarEl = dock.querySelector('#camPreviewLockBar');
  const lockTextEl = dock.querySelector('#camPreviewLockText');
  const btnLockCurrent = dock.querySelector('#btnCamLockCurrent');
  const btnLockClear = dock.querySelector('#btnCamLockClear');

  // 拍摄对象下拉菜单（场景 / 物体 / 人物）
  const targetMenu = document.createElement('div');
  targetMenu.id = 'camPreviewTargetMenu';
  targetMenu.className = 'cam-preview-target-menu hidden';
  targetMenu.setAttribute('role', 'listbox');
  targetMenu.setAttribute('aria-label', '选择拍摄对象');

  DIRECTOR_TARGET_MODES.forEach((item) => {
    const opt = document.createElement('button');
    opt.type = 'button';
    opt.className = 'cam-preview-target-opt';
    opt.dataset.targetMode = item.key;
    opt.setAttribute('role', 'option');
    opt.setAttribute('aria-selected', String(item.key === targetMode));
    opt.innerHTML = `
      <span class="cam-preview-target-opt-icon">${qingIconSvg(item.icon)}</span>
      <span class="cam-preview-target-opt-body">
        <span class="cam-preview-target-opt-title">${item.label}</span>
        <span class="cam-preview-target-opt-desc">${item.desc}</span>
      </span>
      <span class="cam-preview-target-opt-check">${qingIconSvg('check')}</span>
    `;
    opt.addEventListener('click', () => {
      closeTargetMenu();
      setTargetMode(item.key, { announce: true });
    });
    targetMenu.appendChild(opt);
  });
  container.appendChild(targetMenu);

  function closeTargetMenu() {
    targetMenu.classList.add('hidden');
    targetBtn?.setAttribute('aria-expanded', 'false');
  }

  function openTargetMenu() {
    if (!targetBtn) return;
    const isOpen = !targetMenu.classList.contains('hidden');
    if (isOpen) {
      closeTargetMenu();
      return;
    }
    targetMenu.querySelectorAll('.cam-preview-target-opt').forEach((btn) => {
      const on = btn.dataset.targetMode === targetMode;
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-selected', String(on));
    });
    targetMenu.classList.remove('hidden');
    targetBtn.setAttribute('aria-expanded', 'true');

    const rect = targetBtn.getBoundingClientRect();
    const menuW = targetMenu.offsetWidth || 168;
    const menuH = targetMenu.offsetHeight || 132;
    let left = rect.left;
    if (left + menuW > window.innerWidth - 8) {
      left = Math.max(8, window.innerWidth - menuW - 8);
    }
    // 导演视图在右下角，默认向上弹出菜单以免超出视口底部
    let top = rect.top - menuH - 6;
    if (top < 52) {
      top = Math.min(window.innerHeight - menuH - 8, rect.bottom + 6);
    }
    targetMenu.style.left = `${left}px`;
    targetMenu.style.top = `${top}px`;
  }

  targetBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    openTargetMenu();
  });

  btnLockCurrent?.addEventListener('click', () => {
    if (targetMode === 'scene') return;
    lockCurrentSelection(targetMode, { announce: true });
  });

  btnLockClear?.addEventListener('click', () => {
    setTargetMode('scene', { announce: true });
  });

  document.addEventListener('pointerdown', (e) => {
    if (targetMenu.classList.contains('hidden')) return;
    if (targetMenu.contains(e.target)) return;
    if (targetBtn?.contains(e.target)) return;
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

    targetMenu.querySelectorAll('.cam-preview-target-opt').forEach((btn) => {
      const on = btn.dataset.targetMode === targetMode;
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-selected', String(on));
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
            lockTextEl.textContent = `未锁定${meta.label}，请在视窗点击选中`;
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
    lockedTargets[mode] = sel.object;
    lockedLabels[mode] = sel.label || (mode === 'character' ? '人物' : '物体');
    if (targetMode !== mode) {
      targetMode = mode;
    }
    syncActiveUI();
    markDirty();
    if (announce) {
      onTargetModeChange?.({
        mode,
        locked: true,
        label: lockedLabels[mode],
        message: `导演视图已锁定${mode === 'character' ? '人物' : '物体'}：${lockedLabels[mode]}`,
      });
    }
    return true;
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
      const displayLabel = custom
        ? (custom.focal ? `自定义(${Math.round(custom.focal)}mm)` : '自定义')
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
    slot.label = pose.focal ? `自定义(${Math.round(pose.focal)}mm)` : '自定义';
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
    dock.classList.toggle('hidden', !enabled);
    if (enabled) {
      markDirty();
    }
  }

  function resetSelectedSlot(slotId = activeSlotId >= 1 ? activeSlotId : lastSelectedSlotId) {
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

  function update(now = performance.now()) {
    if (!enabled) return;
    if (document.body.classList.contains('clean-preview') || document.body.classList.contains('shot-mode')) {
      return;
    }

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
    popover,
    targetMenu,
    slots,
    isEnabled: () => enabled,
    setEnabled,
    getTargetMode: () => targetMode,
    setTargetMode,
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
      dock.remove();
      popover.remove();
      targetMenu.remove();
    },
  };
}

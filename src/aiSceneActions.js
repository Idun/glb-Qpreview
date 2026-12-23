/* ============================================================
 * AI 分镜 -> GLB Studio 场景指令执行器（src/aiSceneActions.js）
 * - 解析并校验后端 AI 返回的 `glb-action` JSON 指令块
 * - 将分镜、景别、运镜、动画时间轴、相机、图层与环境指令真实应用到 3D 视窗
 * ==========================================================*/
import { ALL_CAM_PRESETS } from './cameraPresets.js';
import { normalizeCameraMove } from './cameraMoves.js';
import { GAIT_MODE_MAP } from './gaitCycle.js';

const SHOT_SIZE_TO_PRESET = {
  '远景': 'long_shot',
  '全景': 'full_shot',
  '中景': 'medium_shot',
  '近景': 'close_shot',
  '特写': 'closeup',
  '大特写': 'extreme_closeup',
  '俯拍': 'high_angle',
  '顶拍': 'top_down',
  '侧拍': 'side_shot',
  '反打': 'reverse_shot',
  '正面': 'front_shot',
  '过肩': 'over_shoulder',
  '低角度': 'low_angle',
  '鸟瞰': 'birds_eye',
  '侧俯45°': 'iso45',
  '平视': 'eye_level',
  '荷兰角': 'dutch_angle',
};

const VALID_TIMELINE_ACTIONS = new Set([
  'open', 'collapse', 'fit_storyboard', 'play', 'pause', 'stop', 'seek',
]);

const VALID_CHOREO_PRESETS = new Set([
  'forward_back', 'slide_lr', 'turntable', 'arc_patrol', 'hover_bob',
]);

const VALID_LAYER_PRESETS = new Set([
  'all', 'noCeiling', 'noWalls', 'interior', 'furniture',
]);

const VALID_SKY_PRESETS = new Set([
  'clear', 'golden', 'overcast', 'rain', 'snow',
]);

const VALID_LIGHT_PRESETS = new Set([
  'daylight', 'golden', 'night', 'studio',
]);

const VALID_POST_PRESETS = new Set([
  'default', 'archviz', 'cinematic', 'product', 'dreamy', 'off',
]);

const VALID_AGENT_STYLES = new Set([
  'default', 'mannequin', 'robot', 'doll',
]);

const TIMELINE_ACTION_LABELS = {
  open: '展开时间轴',
  collapse: '收起时间轴',
  fit_storyboard: '对齐分镜时长',
  play: '播放动画',
  pause: '暂停动画',
  stop: '停止复位',
  seek: '跳转时间点',
};

const CHOREO_LABELS = {
  forward_back: '前进往返',
  slide_lr: '水平滑移',
  turntable: '原地转身',
  arc_patrol: '弧线巡游',
  hover_bob: '起伏悬浮',
};

export function parseGlbActionPayload(rawText) {
  const cleaned = String(rawText || '').trim();
  if (!cleaned) return null;
  let parsed;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;
  const actions = Array.isArray(parsed.actions)
    ? parsed.actions.filter((a) => a && typeof a === 'object' && typeof a.type === 'string')
    : (typeof parsed.type === 'string' ? [parsed] : []);
  if (!actions.length) return null;
  return {
    summary: typeof parsed.summary === 'string' ? parsed.summary.trim() : '',
    actions,
  };
}

export function summarizeGlbAction(action) {
  if (!action || typeof action !== 'object') return '未知指令';
  switch (action.type) {
    case 'create_storyboard': {
      const count = Array.isArray(action.shots) ? action.shots.length : 0;
      return `${action.clearExisting ? '重建' : '构建'} ${count} 个分镜${action.fitTimeline ? '并对齐时间轴' : ''}`;
    }
    case 'add_shot':
      return `新增分镜：${action.title || action.shotSize || '新镜头'}`;
    case 'update_shot':
      return `修改镜${String(action.index || '?').padStart(2, '0')}`;
    case 'delete_shot':
      return `删除镜${String(action.index || '?').padStart(2, '0')}`;
    case 'clear_shots':
      return '清空当前分镜稿';
    case 'select_shot':
      return `定位到镜${String(action.index || 1).padStart(2, '0')}`;
    case 'set_camera': {
      const parts = [];
      if (action.preset) parts.push(ALL_CAM_PRESETS[action.preset]?.label || action.preset);
      if (Number.isFinite(Number(action.focal))) parts.push(`${Math.round(Number(action.focal))}mm`);
      if (Number.isFinite(Number(action.roll))) parts.push(`倾斜${Math.round(Number(action.roll))}°`);
      if (action.lensAspect) parts.push(action.lensAspect);
      return `调整机位：${parts.join(' · ') || '默认参数'}`;
    }
    case 'set_layers': {
      const parts = [];
      if (action.preset) parts.push(action.preset);
      if (typeof action.clipEnabled === 'boolean') parts.push(action.clipEnabled ? '开启剖切' : '关闭剖切');
      if (Number.isFinite(Number(action.clipHeight))) parts.push(`高度${Math.round(Number(action.clipHeight))}%`);
      return `图层/剖切：${parts.join(' · ') || '更新'}`;
    }
    case 'set_environment': {
      const parts = [];
      if (action.sky) parts.push(`天气:${action.sky}`);
      if (action.light) parts.push(`光源:${action.light}`);
      if (action.post) parts.push(`后期:${action.post}`);
      if (typeof action.showGrid === 'boolean') parts.push(action.showGrid ? '显示网格' : '隐藏网格');
      return `环境光影：${parts.join(' · ') || '更新'}`;
    }
    case 'set_agents': {
      const parts = [];
      if (typeof action.enabled === 'boolean') parts.push(action.enabled ? '开启' : '关闭');
      if (Number.isFinite(Number(action.count))) parts.push(`${action.count}人`);
      if (action.style) parts.push(action.style);
      return `场景人物：${parts.join(' · ') || '更新'}`;
    }
    case 'timeline_control':
      return `时间轴：${TIMELINE_ACTION_LABELS[action.action] || action.action || '操作'}`;
    case 'add_object_choreo':
      return `运动编排：${CHOREO_LABELS[action.preset] || action.preset || '预设'}`;
    case 'set_prop_gait': {
      if (action.bake) return '定格步态为静态姿态';
      const parts = [];
      if (action.mode) parts.push(GAIT_MODE_MAP[action.mode]?.label || action.mode);
      if (Number.isFinite(Number(action.speed))) parts.push(`倍速${Number(action.speed).toFixed(1)}x`);
      if (Number.isFinite(Number(action.amplitude))) parts.push(`幅度${Number(action.amplitude).toFixed(2)}`);
      if (Number.isFinite(Number(action.phaseOffset))) parts.push(`相位${Math.round(Number(action.phaseOffset) * 100)}%`);
      if (typeof action.syncTimeline === 'boolean') parts.push(action.syncTimeline ? '同步时间轴' : '独立播放');
      if (typeof action.isPlaying === 'boolean') parts.push(action.isPlaying ? '继续播放' : '暂停');
      return `步态循环：${parts.join(' · ') || '更新'}`;
    }
    case 'set_prop_pose': {
      if (action.reset) return '重置单人模型关节姿势';
      const parts = [];
      if (action.preset) parts.push(`预设:${action.preset}`);
      if (action.joints && typeof action.joints === 'object') {
        parts.push(`微调${Object.keys(action.joints).length}个关节`);
      }
      return `人物姿势：${parts.join(' · ') || '更新'}`;
    }
    default:
      return `指令：${action.type}`;
  }
}

function normalizeDurationLabel(raw) {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return `${Math.max(0.5, Math.min(30, raw)).toFixed(1)}s`;
  }
  const str = String(raw || '').trim();
  const num = parseFloat(str);
  if (Number.isFinite(num) && num > 0) {
    return `${Math.max(0.5, Math.min(30, num)).toFixed(1)}s`;
  }
  return '3.0s';
}

function waitFrames(count = 2) {
  return new Promise((resolve) => {
    let left = Math.max(1, count);
    const step = () => {
      left -= 1;
      if (left <= 0) resolve();
      else requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}

function applyCameraSettings(studio, cfg = {}) {
  if (!studio) return false;
  let changed = false;
  if (cfg.camMode === 'fly' || cfg.camMode === 'orbit') {
    studio.setCamMode?.(cfg.camMode);
    changed = true;
  }
  if (cfg.lensAspect && typeof cfg.lensAspect === 'string') {
    const opt = document.querySelector(`#lensAspectMenu [data-aspect="${cfg.lensAspect}"]`);
    if (opt) {
      opt.click();
      changed = true;
    }
  }
  if (Number.isFinite(Number(cfg.focal))) {
    const mm = Math.max(18, Math.min(120, Math.round(Number(cfg.focal))));
    studio.setFocal?.(mm, true, { persist: false });
    changed = true;
  }
  if (cfg.preset && ALL_CAM_PRESETS[cfg.preset]) {
    // 关闭过渡动画以实现精准机位截图
    studio.cancelCameraTransition?.();
    studio.applyCamera?.(cfg.preset, true);
    changed = true;
  }
  if (Number.isFinite(Number(cfg.roll))) {
    const deg = Math.max(-180, Math.min(180, Math.round(Number(cfg.roll))));
    studio.setCameraRoll?.(deg);
    changed = true;
  }
  if (typeof cfg.autoOrbit === 'boolean') {
    studio.setAutoOrbit?.(cfg.autoOrbit);
    changed = true;
  }
  return changed;
}

async function captureAndBuildShot(studio, getContext, item, indexHint) {
  const shotSize = String(item.shotSize || '').trim()
    || (item.cameraPreset && ALL_CAM_PRESETS[item.cameraPreset]?.label)
    || '全景';
  const presetKey = (item.cameraPreset && ALL_CAM_PRESETS[item.cameraPreset])
    ? item.cameraPreset
    : (SHOT_SIZE_TO_PRESET[shotSize] || '');

  applyCameraSettings(studio, {
    preset: presetKey || undefined,
    focal: item.focal,
    roll: item.roll,
    camMode: item.camMode,
  });

  // 取消可能的平滑过渡，确保缩略图与最终机位完全一致
  studio.cancelCameraTransition?.();
  await waitFrames(2);

  const ctx = getContext?.() || {};
  const camera = ctx.captureCameraPose ? ctx.captureCameraPose() : {};
  const sceneState = ctx.captureSceneState ? ctx.captureSceneState() : {};
  const thumbnail = ctx.captureThumbnail ? ctx.captureThumbnail(320, 180) : '';
  const cameraMove = normalizeCameraMove(item.cameraMove || '固定机位');
  const duration = normalizeDurationLabel(item.duration || '3.0s');
  const title = String(item.title || '').trim()
    || `镜${String(indexHint).padStart(2, '0')} · ${shotSize}`;
  const notes = String(item.notes || item.description || '').trim();

  return {
    id: `sb_ai_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    title,
    shotSize,
    cameraMove,
    duration,
    notes,
    subjectLabel: ctx.selectedObjectLabel || '',
    subjectRawName: ctx.selectedObjectRawName || '',
    subjectKind: ctx.selectedObjectKind || '',
    subjectMeshIndex: typeof ctx.selectedObjectMeshIndex === 'number' ? ctx.selectedObjectMeshIndex : -1,
    thumbnail,
    camera,
    sceneState,
    createdAt: Date.now(),
  };
}

function resolvePoseablePropTarget(studio, targetName = '') {
  if (!studio?.propSystem || !studio?.isPoseablePropStyle) return null;
  const items = Array.isArray(studio.propSystem.items) ? studio.propSystem.items : [];
  const poseables = items.filter((p) => p?.userData?.isStandaloneProp && studio.isPoseablePropStyle(p.userData?.propStyle));
  if (!poseables.length) return null;
  const rawName = String(targetName || '').trim().toLowerCase();
  if (rawName) {
    const matched = poseables.find((p) => {
      const nm = String(p.name || '').toLowerCase();
      const lbl = String(p.userData?.label || '').toLowerCase();
      const style = String(p.userData?.propStyle || '').toLowerCase();
      return nm === rawName || lbl === rawName || nm.includes(rawName) || lbl.includes(rawName) || style === rawName;
    });
    if (matched) return matched;
  }
  const sel = studio.getSelectedObject?.();
  if (sel?.userData?.isStandaloneProp && studio.isPoseablePropStyle(sel.userData?.propStyle)) {
    return sel;
  }
  return poseables[poseables.length - 1];
}

/**
 * 执行 AI 生成的 `glb-action` 载荷
 */
export async function executeGlbActions(payload, { getContext, storyboardApi } = {}) {
  const studio = typeof window !== 'undefined' ? window.__studio : null;
  const parsed = typeof payload === 'string' ? parseGlbActionPayload(payload) : payload;
  if (!parsed || !Array.isArray(parsed.actions) || !parsed.actions.length) {
    return { ok: false, executed: 0, logs: ['指令格式无效或为空'] };
  }

  const logs = [];
  let executed = 0;

  const sb = storyboardApi || studio?.storyboardPanel;
  const tl = studio?.animationTimeline;

  for (const action of parsed.actions) {
    try {
      switch (action.type) {
        case 'create_storyboard': {
          const list = Array.isArray(action.shots) ? action.shots : [];
          if (!list.length || !sb?.addShotFromSnapshot) {
            logs.push('跳过空的分镜列表');
            break;
          }
          if (action.clearExisting && sb.clearAllShotsDirect) {
            sb.clearAllShotsDirect();
          }
          const baseCount = sb.getShots ? sb.getShots().length : 0;
          for (let i = 0; i < list.length; i += 1) {
            const shotObj = await captureAndBuildShot(studio, getContext, list[i] || {}, baseCount + i + 1);
            sb.addShotFromSnapshot(shotObj, { silent: true });
          }
          if (action.openTimeline && tl?.setCollapsed) {
            tl.setCollapsed(false);
          }
          if (action.fitTimeline && tl?.fitDurationToStoryboard) {
            tl.fitDurationToStoryboard();
          }
          if (action.playTimeline && tl?.play) {
            tl.play();
          }
          executed += 1;
          logs.push(`已构建 ${list.length} 个分镜`);
          break;
        }
        case 'add_shot': {
          if (!sb?.addShotFromSnapshot) {
            logs.push('分镜面板接口未就绪');
            break;
          }
          const baseCount = sb.getShots ? sb.getShots().length : 0;
          const shotObj = await captureAndBuildShot(studio, getContext, action, baseCount + 1);
          sb.addShotFromSnapshot(shotObj, { silent: false });
          executed += 1;
          logs.push(`已新增分镜「${shotObj.title}」`);
          break;
        }
        case 'update_shot': {
          if (!sb?.updateShotByRef) {
            logs.push('分镜更新接口未就绪');
            break;
          }
          const ref = action.id || action.index;
          const patch = {};
          if (typeof action.title === 'string') patch.title = action.title;
          if (typeof action.shotSize === 'string') patch.shotSize = action.shotSize;
          if (typeof action.cameraMove === 'string') patch.cameraMove = normalizeCameraMove(action.cameraMove);
          if (action.duration != null) patch.duration = normalizeDurationLabel(action.duration);
          if (typeof action.notes === 'string') patch.notes = action.notes;
          else if (typeof action.description === 'string') patch.notes = action.description;

          if (action.applyCamera || Number.isFinite(Number(action.focal)) || action.cameraPreset) {
            applyCameraSettings(studio, {
              preset: action.cameraPreset || SHOT_SIZE_TO_PRESET[action.shotSize] || undefined,
              focal: action.focal,
              roll: action.roll,
            });
            await waitFrames(2);
            const ctx = getContext?.() || {};
            if (ctx.captureCameraPose) patch.camera = ctx.captureCameraPose();
            if (ctx.captureThumbnail) patch.thumbnail = ctx.captureThumbnail(320, 180);
          }

          const updated = sb.updateShotByRef(ref, patch);
          if (updated) {
            executed += 1;
            logs.push(`已更新镜${String(action.index || '').padStart(2, '0') || ''}`);
          } else {
            logs.push(`未找到指定分镜（${ref}）`);
          }
          break;
        }
        case 'delete_shot': {
          const ref = action.id || action.index;
          if (sb?.deleteShotByRef?.(ref)) {
            executed += 1;
            logs.push(`已删除分镜（${ref}）`);
          } else {
            logs.push(`未找到待删除分镜（${ref}）`);
          }
          break;
        }
        case 'clear_shots': {
          sb?.clearAllShotsDirect?.();
          executed += 1;
          logs.push('已清空当前分镜稿');
          break;
        }
        case 'select_shot': {
          const list = sb?.getShots ? sb.getShots() : [];
          const target = action.id
            ? list.find((s) => s.id === action.id)
            : list[Math.max(0, Number(action.index || 1) - 1)];
          if (target && sb?.activateShot) {
            sb.activateShot(target.id);
            executed += 1;
            logs.push(`已定位到「${target.title}」`);
          } else {
            logs.push('未找到对应分镜');
          }
          break;
        }
        case 'set_camera': {
          if (applyCameraSettings(studio, action)) {
            executed += 1;
            logs.push(summarizeGlbAction(action));
          }
          break;
        }
        case 'set_layers': {
          let hit = false;
          if (action.preset && VALID_LAYER_PRESETS.has(action.preset) && studio?.setLayerPreset) {
            studio.setLayerPreset(action.preset);
            hit = true;
          }
          if (typeof action.clipEnabled === 'boolean') {
            const chk = document.getElementById('chkClip');
            if (chk) {
              chk.checked = action.clipEnabled;
              chk.dispatchEvent(new Event('change', { bubbles: true }));
              hit = true;
            }
          }
          if (Number.isFinite(Number(action.clipHeight))) {
            const slider = document.getElementById('clipHeight');
            if (slider) {
              slider.value = String(Math.max(5, Math.min(95, Math.round(Number(action.clipHeight)))));
              slider.dispatchEvent(new Event('input', { bubbles: true }));
              hit = true;
            }
          }
          if (hit) {
            executed += 1;
            logs.push(summarizeGlbAction(action));
          }
          break;
        }
        case 'set_environment': {
          let hit = false;
          if (action.sky && VALID_SKY_PRESETS.has(action.sky)) {
            const sel = document.getElementById('skyPreset');
            if (sel) {
              sel.value = action.sky;
              sel.dispatchEvent(new Event('change', { bubbles: true }));
              hit = true;
            } else if (studio?.state) {
              studio.state.skyPreset = action.sky;
              studio.applySky?.();
              hit = true;
            }
          }
          if (action.light && VALID_LIGHT_PRESETS.has(action.light)) {
            const btn = document.querySelector(`#segLightPreset button[data-lp="${action.light}"]`);
            if (btn) {
              btn.click();
              hit = true;
            }
          }
          if (action.post && VALID_POST_PRESETS.has(action.post) && studio?.applyPostPreset) {
            studio.applyPostPreset(action.post);
            hit = true;
          }
          if (typeof action.showGrid === 'boolean' && studio?.syncGridUI) {
            studio.syncGridUI(action.showGrid);
            hit = true;
          }
          if (hit) {
            executed += 1;
            logs.push(summarizeGlbAction(action));
          }
          break;
        }
        case 'set_agents': {
          let hit = false;
          if (action.style && VALID_AGENT_STYLES.has(action.style)) {
            const sel = document.getElementById('agentStyle');
            if (sel) {
              sel.value = action.style;
              sel.dispatchEvent(new Event('change', { bubbles: true }));
              hit = true;
            }
          }
          if (Number.isFinite(Number(action.count))) {
            const n = Math.max(0, Math.min(24, Math.round(Number(action.count))));
            const slider = document.getElementById('agentN');
            if (slider) {
              slider.value = String(n);
              slider.dispatchEvent(new Event('input', { bubbles: true }));
              slider.dispatchEvent(new Event('change', { bubbles: true }));
              hit = true;
            } else if (studio?.buildAgents) {
              studio.buildAgents(n);
              hit = true;
            }
          }
          if (typeof action.enabled === 'boolean') {
            const chk = document.getElementById('chkAgents');
            if (chk) {
              chk.checked = action.enabled;
              chk.dispatchEvent(new Event('change', { bubbles: true }));
              hit = true;
            }
          }
          if (hit) {
            executed += 1;
            logs.push(summarizeGlbAction(action));
          }
          break;
        }
        case 'timeline_control': {
          if (!tl || !VALID_TIMELINE_ACTIONS.has(action.action)) {
            logs.push('时间轴接口未就绪或动作不支持');
            break;
          }
          if (action.action === 'open') tl.setCollapsed?.(false);
          else if (action.action === 'collapse') tl.setCollapsed?.(true);
          else if (action.action === 'fit_storyboard') tl.fitDurationToStoryboard?.();
          else if (action.action === 'play') {
            tl.setCollapsed?.(false);
            tl.play?.();
          } else if (action.action === 'pause') tl.pause?.();
          else if (action.action === 'stop') tl.stop?.();
          else if (action.action === 'seek') tl.seekTo?.(Math.max(0, Number(action.timeSec) || 0));
          executed += 1;
          logs.push(summarizeGlbAction(action));
          break;
        }
        case 'add_object_choreo': {
          if (!tl?.applyObjectChoreoPreset || !VALID_CHOREO_PRESETS.has(action.preset)) {
            logs.push('运动编排预设不支持');
            break;
          }
          tl.setCollapsed?.(false);
          tl.applyObjectChoreoPreset(action.preset);
          executed += 1;
          logs.push(summarizeGlbAction(action));
          break;
        }
        case 'set_prop_gait': {
          const target = resolvePoseablePropTarget(studio, action.targetName);
          if (!target) {
            logs.push('场景中没有可调姿势的单人模型（doll / robot）');
            break;
          }
          studio.selectTarget?.(target);
          if (action.bake) {
            if (studio.bakePropGaitPose?.(target)) {
              executed += 1;
              logs.push('已定格步态为静态姿态');
            } else {
              logs.push('定格步态失败');
            }
            break;
          }
          const patch = {};
          if (typeof action.mode === 'string' && GAIT_MODE_MAP[action.mode]) patch.mode = action.mode;
          if (Number.isFinite(Number(action.speed))) patch.speed = Number(action.speed);
          if (Number.isFinite(Number(action.amplitude))) patch.amplitude = Number(action.amplitude);
          if (Number.isFinite(Number(action.phaseOffset))) patch.phaseOffset = Number(action.phaseOffset);
          if (typeof action.syncTimeline === 'boolean') patch.syncTimeline = action.syncTimeline;
          if (typeof action.isPlaying === 'boolean') patch.isPlaying = action.isPlaying;
          if (Number.isFinite(Number(action.pausedPhase))) patch.pausedPhase = Number(action.pausedPhase);
          if (!Object.keys(patch).length) {
            logs.push('缺少有效的步态参数');
            break;
          }
          if (studio.setPropGaitConfig?.(target, patch, { recordHistory: true })) {
            executed += 1;
            logs.push(summarizeGlbAction(action));
          } else {
            logs.push('应用步态循环失败');
          }
          break;
        }
        case 'set_prop_pose': {
          const target = resolvePoseablePropTarget(studio, action.targetName);
          if (!target) {
            logs.push('场景中没有可调姿势的单人模型（doll / robot）');
            break;
          }
          studio.selectTarget?.(target);
          const ok = studio.applyPropPosePreset?.(target, action.preset || '', {
            reset: Boolean(action.reset),
            joints: action.joints && typeof action.joints === 'object' ? action.joints : null,
          });
          if (ok) {
            executed += 1;
            logs.push(summarizeGlbAction(action));
          } else {
            logs.push(`未识别的姿势预设或关节参数（${action.preset || '自定义'}）`);
          }
          break;
        }
        default:
          logs.push(`暂不支持指令类型：${action.type}`);
      }
    } catch (err) {
      logs.push(`执行 ${action.type} 失败：${err?.message || err}`);
    }
  }

  return {
    ok: executed > 0,
    executed,
    total: parsed.actions.length,
    logs,
  };
}

/* ============================================================
 * GLB Studio —— 通用 GLB 截图工作台
 * 设计原则：零模型适配。模型自动发现，机位按包围盒计算，相机无碰撞穿透。
 * ==========================================================*/
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { Sky } from 'three/addons/objects/Sky.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { ENV_PRESETS, buildGradientEnv } from './envPresets.js';
import { kelvinToColor, sunDirection } from './lightUtils.js';
import { mountQingIcons, qingIconSvg, setQingIcon } from './qingicon.js';
import { createCameraPreviewGrid } from './camPreviewGrid.js';
import { createModelSettingsModal } from './modelSettingsModal.js';
import { createLeftPanelNav } from './leftPanelNav.js';
import { createStoryboardPanel, PROP_COLOR_PALETTE, ROBOT_POSE_PRESETS, ROBOT_JOINT_DEFS } from './storyboardPanel.js';
import { createPolyforkSceneManager } from './polyforkScene.js';
import { createHistoryManager } from './historyManager.js';
import { createAnimationTimeline } from './animationTimeline.js';
import { Muxer, ArrayBufferTarget } from 'mp4-muxer';
import {
  loadAgentPrefs,
  saveAgentPrefs,
  normalizeAgentPrefs,
  applyAgentPreset,
  buildCompanionGroupSizes,
  getEffectiveGroupMode,
  formatAgentPlanSummary,
  planAgentRoster,
  roleLabelZh,
} from './agentRandom.js';
import { createArticulatedDollMesh, DOLL_POSE_PRESETS, DOLL_JOINT_DEFS } from './articulatedDoll.js';
import {
  DEFAULT_GAIT_CONFIG,
  GAIT_MODE_MAP,
  normalizeGaitConfig,
  isGaitActive,
  evaluateGaitPose,
  roundGaitPoseForStatic,
} from './gaitCycle.js';
import { createJointRotationGizmo } from './jointGizmo.js';
import { createSelectionOutline } from './selectionOutline.js';
import { ALL_CAM_PRESETS, computeFramingPoseForBounds, computeInsidePoseForBounds, computePresetPoseForBounds } from './cameraPresets.js';
import { isStaticCameraMove, normalizeCameraMove } from './cameraMoves.js';
import {
  PERSPECTIVE_GROUPS,
  PERSPECTIVE_MAP,
  renderPerspectiveGuideOverlay,
  clearPerspectiveGuideOverlay,
} from './perspectiveLibrary.js';
import { openCustomSelectMenu, closeCustomSelectMenu } from './customSelect.js';
import { SKY_PRESETS, createWeatherSystem } from './weatherSystem.js';
import {
  createSceneCollisionWorld,
  estimateCharacterRadius,
  getCharacterFootprint,
  isBlockedByCharacters,
  resolveCharacterPlacement,
  verticalBandsOverlap,
} from './collisionSystem.js';

const $ = (id) => document.getElementById(id);
const Q = new URLSearchParams(location.search);

/* ---------- URL 驱动参数（自动化截图用） ---------- */
const FIXED_W = +Q.get('w') || 0;
const FIXED_H = +Q.get('h') || 0;
const LOW_FX = Q.get('fx') === 'low';
const AUTO_SHOT = Q.get('shot') === '1';
const VIEW_W = FIXED_W || window.innerWidth;
const VIEW_H = FIXED_H || window.innerHeight;

/* ---------- 自动发现模型：丢进 src/models/*.glb 即出现，零代码 ---------- */
const MODEL_FILES = import.meta.glob('./models/*.glb', { eager: true, query: '?url', import: 'default' });
const MODEL_LIST = Object.entries(MODEL_FILES)
  .map(([path, url]) => ({ url, name: path.split('/').pop() }))
  .sort((a, b) => a.name.localeCompare(b.name));

/* ---------- 状态 ---------- */
const state = {
  camMode: 'fly',                 // fly = 穿透漫游（默认）| orbit
  sensorFrame: 'fullframe',       // 画幅：默认全画幅 36×24mm
  lensAspect: '16:9',             // 镜头尺寸（取景框比例与导出裁剪）
  showFrameGuide: false,          // 显示取景框（默认不勾选）
  showRuleOfThirds: false,        // 井字参考（默认不勾选）
  frameBlackout: false,           // 框外全黑
  fov: 55,                        // 由 focal 与画幅换算得到，保留给旧 URL 参数
  focal: 24,                      // 焦段 mm：18~120
  camRoll: 0,                     // 水平倾斜（地平线滚转）度：-180~180
  moveSpeed: 3.2,
  lookSpeed: 1,
  env: 'studio',
  skyOn: true,
  skyPreset: 'clear',
  skyEnv: false,
  envIntensity: 1.0,
  envRotation: 0,
  bgBlur: 0,
  envAsBg: true,
  showBg: true,
  sunAz: 135, sunEl: 42, sunInt: 2.6, sunTemp: 5600,
  shadowRadius: 2,
  fill: 0.45,
  shadow: true,
  exposure: 1.0,
  tone: 'aces',
  pixelRatio: 1.0,
  shotMode: 'single',
  showGrid: false,
  transformMode: 'select',
  transformSpace: 'world',
  showAxes: false,
  showBbox: false,
  showSkeleton: false,
  showWireframe: false,
  matViewMode: 'original',
  matScopeScene: true,
  matScopeCharacter: false,
  autoOrbit: false,
  cleanPreview: false,
  agentStyle: 'default',
  bloomOn: true,
  bloomStrength: 0.16,
  bloomRadius: 0.40,
  bloomThreshold: 0.90,
  dofOn: false,
  dofFocus: 8.0,
  dofAperture: 0.0020,
  dofMaxBlur: 0.012,
  aoOn: false,
  aoIntensity: 1.00,
  aoRadius: 0.35,
};

let camPreviewGrid = null;
let storyboardPanel = null;
let animationTimeline = null;
let modelAnimations = [];
let jointGizmo = null;

const LIGHT_PRESETS = {
  daylight: { az: 135, el: 42, intensity: 2.6, temp: 5600, fill: 0.45, env: 'studio', envInt: 1.0 },
  golden:   { az: 250, el: 14, intensity: 3.0, temp: 3400, fill: 0.32, env: 'city',   envInt: 0.85 },
  night:    { az: 200, el: -12, intensity: 0.25, temp: 8200, fill: 0.12, env: 'night', envInt: 0.55 },
  studio:   { az: 300, el: 55, intensity: 1.8, temp: 6000, fill: 0.9,  env: 'studio', envInt: 1.25 },
};

/* ============================================================
 * 渲染器 / 场景 / 相机
 * ==========================================================*/
const canvas = $('viewport');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !LOW_FX, preserveDrawingBuffer: true });
renderer.setPixelRatio(LOW_FX ? 1 : Math.min(window.devicePixelRatio, 2) * state.pixelRatio);
renderer.setSize(VIEW_W, VIEW_H, false);
canvas.style.width = VIEW_W + 'px';
canvas.style.height = VIEW_H + 'px';
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = LOW_FX ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
renderer.localClippingEnabled = true;   // 通用剖切平面：截图时无需另建 cut 模型
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = state.exposure;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.background = new THREE.Color('#282828');

const camera = new THREE.PerspectiveCamera(state.fov, VIEW_W / VIEW_H, 0.02, 2000);
camera.position.set(-8, 8, -12);

const orbit = new OrbitControls(camera, canvas);
orbit.enableDamping = true;
orbit.dampingFactor = 0.08;
orbit.enabled = false;             // 默认穿透漫游
orbit.enableZoom = false;          // 滚轮统一由 dollyBy 接管，两种模式行为一致
orbit.autoRotate = false;
orbit.autoRotateSpeed = 2.0;
orbit.target.set(0, 1, 0);
orbit.addEventListener('start', () => interruptCameraTransitionByUser());

const transformControls = new TransformControls(camera, canvas);
transformControls.setSpace(state.transformSpace);
const transformHelper = transformControls.getHelper();
transformHelper.visible = false;
scene.add(transformHelper);

// 代理枢轴：让移动 / 旋转 / 缩放三轴始终位于物体包围盒中心（与橘色原点一致），避免被固定在地面
const transformPivot = new THREE.Group();
transformPivot.name = '__studio_transform_pivot';
scene.add(transformPivot);
let transformPivotTarget = null;
const transformPivotLocalCenter = new THREE.Vector3();
let transformPivotHasLocalCenter = false;
const _tpBox = new THREE.Box3();
const _tpVecA = new THREE.Vector3();
const _tpVecB = new THREE.Vector3();
const _tpQuat = new THREE.Quaternion();
const _tpMatA = new THREE.Matrix4();
const _tpMatB = new THREE.Matrix4();
const _tpParentInv = new THREE.Matrix4();
const _tpDragStartPivotInv = new THREE.Matrix4();
const _tpDragStartTargetWorld = new THREE.Matrix4();
const _tpDragRelMat = new THREE.Matrix4();
let transformDragActive = false;

/* ============================================================
 * 天空穹顶层 —— three.js 官方 Sky（Preetham 大气散射）
 * 最外层独立一层，与模型无关；太阳方位/高度直接跟光照同步。
 * ==========================================================*/
/** 官方示例整体曝光 0.5；这里模型曝光默认 1.0，单独把天空 HDR 输出减半，避免天空过曝成白色 */
function toneSkyDown(s) {
  const needle = 'vec3 retColor = pow( texColor, vec3( 1.0 / ( 1.2 + ( 1.2 * vSunfade ) ) ) );';
  s.material.fragmentShader = s.material.fragmentShader.replace(
    needle,
    'vec3 retColor = pow( texColor, vec3( 1.0 / ( 1.2 + ( 1.2 * vSunfade ) ) ) ) * 0.5;'
  );
}

const sky = new Sky();
sky.name = 'sky_dome';
sky.scale.setScalar(Math.min(450000, camera.far * 0.9));
toneSkyDown(sky);
scene.add(sky);

const weatherSystem = createWeatherSystem({ THREE, scene });

function applySky() {
  const p = SKY_PRESETS[state.skyPreset] || SKY_PRESETS.clear;
  const u = sky.material.uniforms;
  u.turbidity.value = p.turbidity;
  u.rayleigh.value = p.rayleigh;
  u.mieCoefficient.value = p.mieCoefficient;
  u.mieDirectionalG.value = p.mieDirectionalG;
  u.sunPosition.value.copy(sunDirection(state.sunAz, state.sunEl, 1));
  sky.visible = state.skyOn && state.showBg;
  weatherSystem.applyPreset(state.skyPreset, state.skyOn, state.showBg);
  if (state.skyEnv) bakeSkyEnv();
  else if (envRT) scene.environment = envRT.texture;
  camPreviewGrid?.markDirty();
}

/** 可选：把当前天空烘焙成 PBR 环境光。拖动太阳时防抖，避免每帧重烘焙。 */
let skyEnvRT = null, skyBakeTimer = 0;
function bakeSkyEnv() {
  clearTimeout(skyBakeTimer);
  skyBakeTimer = setTimeout(() => {
    const tmp = new THREE.Scene();
    const s = new Sky();
    toneSkyDown(s);
    s.scale.copy(sky.scale);
    for (const k of ['turbidity', 'rayleigh', 'mieCoefficient', 'mieDirectionalG']) {
      s.material.uniforms[k].value = sky.material.uniforms[k].value;
    }
    s.material.uniforms.sunPosition.value.copy(sky.material.uniforms.sunPosition.value);
    tmp.add(s);
    const rt = pmrem.fromScene(tmp, 0, 0.1, Math.max(5000, camera.far * 3));
    if (skyEnvRT) skyEnvRT.dispose();
    skyEnvRT = rt;
    scene.environment = rt.texture;
    disposeScene(s);
  }, 120);
}

/* ---------- 焦段 ↔ 视场角（默认全画幅 36×24mm，支持切换画幅与常用焦段预设并永久记忆） ----------
 * 焦段改的是透视压缩，滚轮改的是相机站位，两者独立。
 * 保留 fov URL 参数做兼容：old fov=40 会反推出等效焦段。
 */
const FOCAL_STORAGE_KEY = 'glb_studio_focal_settings';
const SENSOR_FRAMES = {
  fullframe: { label: '全画幅', height: 24.0 },
  medium:    { label: '中画幅', height: 32.9 },
  apsc:      { label: 'APS-C',  height: 15.6 },
  super35:   { label: 'Super35', height: 14.0 },
  mft:       { label: 'M4/3',   height: 13.0 },
  oneinch:   { label: '1 英寸', height: 8.8 },
};
const FOCAL_PRESET_VALUES = [18, 24, 28, 35, 50, 85, 120];

function getSensorHeight(frameKey = state.sensorFrame) {
  return (SENSOR_FRAMES[frameKey] || SENSOR_FRAMES.fullframe).height;
}

function readSavedFocalSettings() {
  try {
    const raw = localStorage.getItem(FOCAL_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const sensorFrame = SENSOR_FRAMES[parsed.sensorFrame] ? parsed.sensorFrame : 'fullframe';
    const focal = THREE.MathUtils.clamp(Number(parsed.focal) || 24, 18, 120);
    return { sensorFrame, focal };
  } catch {
    return null;
  }
}

function writeSavedFocalSettings() {
  try {
    localStorage.setItem(FOCAL_STORAGE_KEY, JSON.stringify({
      sensorFrame: state.sensorFrame,
      focal: Math.round(state.focal),
    }));
  } catch {
    // 忽略存储受限场景
  }
}

function focalToFov(mm, frameKey = state.sensorFrame) {
  const sensorH = getSensorHeight(frameKey);
  return THREE.MathUtils.radToDeg(2 * Math.atan(sensorH / (2 * Math.max(1, mm))));
}
function fovToFocal(deg, frameKey = state.sensorFrame) {
  const sensorH = getSensorHeight(frameKey);
  const d = THREE.MathUtils.clamp(deg, 1, 170);
  return sensorH / (2 * Math.tan(THREE.MathUtils.degToRad(d) / 2));
}
function syncFocalPresetUI(mm) {
  const sel = $('focalPreset');
  if (!sel) return;
  const rounded = Math.round(mm);
  sel.value = FOCAL_PRESET_VALUES.includes(rounded) ? String(rounded) : 'custom';
}
function setSensorFrame(frameKey, { persist = true, skipCameraUpdate = false } = {}) {
  const key = SENSOR_FRAMES[frameKey] ? frameKey : 'fullframe';
  state.sensorFrame = key;
  if ($('sensorFrame')) $('sensorFrame').value = key;
  if ($('focalLabel')) $('focalLabel').textContent = `焦段（${SENSOR_FRAMES[key].label}）`;
  setFocal(state.focal, true, { persist, skipCameraUpdate });
}
function setFocal(mm, syncSlider = true, { persist = false, skipCameraUpdate = false } = {}) {
  const f = THREE.MathUtils.clamp(Number(mm) || state.focal, 18, 120);
  state.focal = f;
  const targetFov = focalToFov(f, state.sensorFrame);
  state.fov = targetFov;
  if (!skipCameraUpdate) {
    camera.fov = targetFov;
    camera.updateProjectionMatrix();
  }
  if (syncSlider) {
    if ($('focal')) $('focal').value = String(Math.round(f));
    if ($('focalOut')) $('focalOut').textContent = `${Math.round(f)}mm · ${targetFov.toFixed(0)}°`;
    syncFocalPresetUI(f);
  }
  if (persist) writeSavedFocalSettings();
  storyboardPanel?.refreshContextStrip();
}

const savedFocalSettings = readSavedFocalSettings();
if (savedFocalSettings) {
  state.sensorFrame = savedFocalSettings.sensorFrame;
  state.focal = savedFocalSettings.focal;
}
if ($('sensorFrame')) $('sensorFrame').value = state.sensorFrame;
if ($('focalLabel')) {
  $('focalLabel').textContent = `焦段（${(SENSOR_FRAMES[state.sensorFrame] || SENSOR_FRAMES.fullframe).label}）`;
}
setFocal(state.focal, true, { persist: false });

/* ---------- 镜头尺寸 / 取景框（与导出裁剪、多宫格、分镜、机位预览联动并永久记忆） ---------- */
const LENS_FRAME_STORAGE_KEY = 'glb_studio_lens_frame_v2';
const LENS_ASPECT_MAP = {
  '16:9':   { label: '16:9',   ratio: 16 / 9,  group: '横屏', iw: 16, ih: 9 },
  '4:3':    { label: '4:3',    ratio: 4 / 3,   group: '横屏', iw: 15, ih: 11 },
  '3:2':    { label: '3:2',    ratio: 3 / 2,   group: '横屏', iw: 15, ih: 10 },
  '7:4':    { label: '7:4',    ratio: 7 / 4,   group: '横屏', iw: 16, ih: 9 },
  '2:1':    { label: '2:1',    ratio: 2,       group: '横屏', iw: 16, ih: 8 },
  '21:9':   { label: '21:9',   ratio: 21 / 9,  group: '横屏', iw: 18, ih: 8 },
  '2.39:1': { label: '2.39:1', ratio: 2.39,    group: '横屏', iw: 20, ih: 8 },
  '9:16':   { label: '9:16',   ratio: 9 / 16,  group: '竖屏', iw: 9,  ih: 15 },
  '3:4':    { label: '3:4',    ratio: 3 / 4,   group: '竖屏', iw: 11, ih: 15 },
  '2:3':    { label: '2:3',    ratio: 2 / 3,   group: '竖屏', iw: 10, ih: 15 },
  '1:1':    { label: '1:1',    ratio: 1,       group: '方形', iw: 13, ih: 13 },
};

function readSavedLensFrameSettings() {
  try {
    const raw = localStorage.getItem(LENS_FRAME_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const lensAspect = LENS_ASPECT_MAP[parsed.lensAspect] ? parsed.lensAspect : '16:9';
    const showFrameGuide = Boolean(parsed.showFrameGuide);
    const showRuleOfThirds = Boolean(parsed.showRuleOfThirds);
    const frameBlackout = Boolean(parsed.frameBlackout);
    return { lensAspect, showFrameGuide, showRuleOfThirds, frameBlackout };
  } catch {
    return null;
  }
}

function writeSavedLensFrameSettings() {
  try {
    localStorage.setItem(LENS_FRAME_STORAGE_KEY, JSON.stringify({
      lensAspect: state.lensAspect,
      showFrameGuide: Boolean(state.showFrameGuide),
      showRuleOfThirds: Boolean(state.showRuleOfThirds),
      frameBlackout: Boolean(state.frameBlackout),
    }));
  } catch {
    // 忽略存储受限场景
  }
}

function getLensAspectValue(key = state.lensAspect) {
  return (LENS_ASPECT_MAP[key] || LENS_ASPECT_MAP['16:9']).ratio;
}

function computeCropRect(srcW, srcH, targetAspect) {
  const safeW = Math.max(1, srcW);
  const safeH = Math.max(1, srcH);
  const aspect = Math.max(0.1, targetAspect || (16 / 9));
  const srcAspect = safeW / safeH;
  let sw = safeW;
  let sh = safeH;
  if (srcAspect > aspect) {
    sw = Math.max(1, Math.round(safeH * aspect));
    sh = Math.round(safeH);
  } else if (srcAspect < aspect) {
    sw = Math.round(safeW);
    sh = Math.max(1, Math.round(safeW / aspect));
  }
  const sx = Math.max(0, Math.round((safeW - sw) / 2));
  const sy = Math.max(0, Math.round((safeH - sh) / 2));
  return { sx, sy, sw, sh };
}

function getFramingProjectionParams(baseAspect = camera.aspect, baseFovDeg = camera.fov) {
  if (!state.showFrameGuide) {
    return { aspect: baseAspect, fovDeg: baseFovDeg };
  }
  const targetAspect = getLensAspectValue();
  if (targetAspect > baseAspect) {
    const scale = baseAspect / targetAspect;
    const halfTan = Math.tan(THREE.MathUtils.degToRad(baseFovDeg) / 2) * scale;
    const effectiveFov = THREE.MathUtils.radToDeg(2 * Math.atan(halfTan));
    return { aspect: targetAspect, fovDeg: THREE.MathUtils.clamp(effectiveFov, 5, 160) };
  }
  return { aspect: targetAspect, fovDeg: baseFovDeg };
}

function updateShotModeHint() {
  const el = $('shotModeHint');
  if (!el) return;
  if (state.showFrameGuide) {
    const label = (LENS_ASPECT_MAP[state.lensAspect] || LENS_ASPECT_MAP['16:9']).label;
    el.textContent = `单张截图按镜头尺寸中央 ${label} 区域导出；多宫格同样按 ${label} 比例生成四视角对比图。`;
  } else {
    el.textContent = '单张截图尺寸 = 浏览器窗口尺寸；多宫格支持生成全览、俯视、正视、侧视 4 视角对比图预览与下载。';
  }
}

function updateFrameGuideOverlay() {
  const overlay = $('frameGuideOverlay');
  if (!overlay) return;
  const visible = Boolean(state.showFrameGuide);
  overlay.classList.toggle('hidden', !visible);
  overlay.classList.toggle('is-blackout', Boolean(state.frameBlackout));

  const gridEl = $('fgGrid');
  if (gridEl) gridEl.classList.toggle('hidden', !(visible && state.showRuleOfThirds));

  const thirdsWrap = $('ruleOfThirdsWrap');
  const thirdsChk = $('chkRuleOfThirds');
  if (thirdsWrap) thirdsWrap.classList.toggle('is-disabled', !visible);
  if (thirdsChk) thirdsChk.disabled = !visible;

  const blackoutWrap = $('frameBlackoutWrap');
  const blackoutChk = $('chkFrameBlackout');
  if (blackoutWrap) blackoutWrap.classList.toggle('is-disabled', !visible);
  if (blackoutChk) blackoutChk.disabled = !visible;

  if (!visible) return;

  const vw = Math.max(1, window.innerWidth || VIEW_W);
  const vh = Math.max(1, window.innerHeight || VIEW_H);

  // 计算未被左右侧边栏与顶栏遮挡的可视工作区，确保取景框完整可见
  const isClean = document.body.classList.contains('clean-preview');
  const leftBarOpen = !isClean && !document.body.classList.contains('panel-hidden');
  const rightBarOpen = !isClean && !document.body.classList.contains('storyboard-hidden');
  const panelWidth = vw <= 820 ? 250 : 296;
  const leftInset = leftBarOpen ? panelWidth : 0;
  const rightInset = rightBarOpen ? panelWidth : 0;
  const topInset = isClean ? 0 : 46;

  const rawAvailW = vw - leftInset - rightInset;
  const rawAvailH = vh - topInset;
  const padX = isClean ? 28 : Math.min(28, Math.max(12, Math.round(rawAvailW * 0.04)));
  const padY = isClean ? 24 : Math.min(28, Math.max(12, Math.round(rawAvailH * 0.04)));
  const safeW = Math.max(80, rawAvailW - padX * 2);
  const safeH = Math.max(80, rawAvailH - padY * 2);

  const targetAspect = getLensAspectValue();
  const rect = computeCropRect(safeW, safeH, targetAspect);

  const left = Math.round(leftInset + (rawAvailW - rect.sw) / 2);
  const top = Math.round(topInset + (rawAvailH - rect.sh) / 2);
  const width = Math.round(rect.sw);
  const height = Math.round(rect.sh);
  const right = Math.max(0, vw - left - width);
  const bottom = Math.max(0, vh - top - height);

  const setBox = (id, l, t, w, h) => {
    const el = $(id);
    if (!el) return;
    el.style.left = `${l}px`;
    el.style.top = `${t}px`;
    el.style.width = `${w}px`;
    el.style.height = `${h}px`;
  };
  setBox('fgMaskTop', 0, 0, vw, top);
  setBox('fgMaskBottom', 0, top + height, vw, bottom);
  setBox('fgMaskLeft', 0, top, left, height);
  setBox('fgMaskRight', left + width, top, right, height);
  setBox('fgBox', left, top, width, height);
}

function positionLensAspectMenu() {
  const trigger = $('lensAspectTrigger');
  const menu = $('lensAspectMenu');
  if (!trigger || !menu || menu.classList.contains('hidden')) return;
  const rect = trigger.getBoundingClientRect();
  const mw = menu.offsetWidth || 264;
  const mh = menu.offsetHeight || 280;
  let left = rect.left;
  let top = rect.bottom + 6;
  if (left + mw > window.innerWidth - 8) left = window.innerWidth - mw - 8;
  if (left < 8) left = 8;
  if (top + mh > window.innerHeight - 8) {
    top = Math.max(8, rect.top - mh - 6);
  }
  menu.style.left = `${Math.round(left)}px`;
  menu.style.top = `${Math.round(top)}px`;
}

function toggleLensAspectMenu(force) {
  const trigger = $('lensAspectTrigger');
  const menu = $('lensAspectMenu');
  if (!trigger || !menu) return;
  const open = typeof force === 'boolean' ? force : menu.classList.contains('hidden');
  menu.classList.toggle('hidden', !open);
  trigger.setAttribute('aria-expanded', open ? 'true' : 'false');
  if (open) positionLensAspectMenu();
}

function syncLensFrameUI() {
  const meta = LENS_ASPECT_MAP[state.lensAspect] || LENS_ASPECT_MAP['16:9'];
  const trigText = $('lensTriggerText');
  if (trigText) trigText.textContent = meta.label;
  const trigGroup = $('lensTriggerGroup');
  if (trigGroup) trigGroup.textContent = meta.group;
  const trigIcon = $('lensTriggerIcon');
  if (trigIcon) {
    trigIcon.style.width = `${meta.iw}px`;
    trigIcon.style.height = `${meta.ih}px`;
  }
  document.querySelectorAll('#lensAspectMenu .lens-menu-opt').forEach((btn) => {
    const active = btn.dataset.aspect === state.lensAspect;
    btn.classList.toggle('on', active);
    btn.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  const chkShow = $('chkShowFrameGuide');
  if (chkShow) chkShow.checked = Boolean(state.showFrameGuide);
  const chkThirds = $('chkRuleOfThirds');
  if (chkThirds) chkThirds.checked = Boolean(state.showRuleOfThirds);
  const chkBlk = $('chkFrameBlackout');
  if (chkBlk) chkBlk.checked = Boolean(state.frameBlackout);
  const hint = $('frameGuideHint');
  if (hint) {
    hint.textContent = state.showFrameGuide
      ? `按中央 ${meta.label} 区域导出`
      : '导出完整窗口画面';
  }
  updateShotModeHint();
  updateFrameGuideOverlay();
}

function setLensAspect(aspectKey, { persist = true } = {}) {
  const key = LENS_ASPECT_MAP[aspectKey] ? aspectKey : '16:9';
  state.lensAspect = key;
  syncLensFrameUI();
  if (persist) writeSavedLensFrameSettings();
  camPreviewGrid?.markDirty();
  storyboardPanel?.refreshContextStrip();
}

function setShowFrameGuide(val, { persist = true } = {}) {
  state.showFrameGuide = Boolean(val);
  syncLensFrameUI();
  if (persist) writeSavedLensFrameSettings();
  camPreviewGrid?.markDirty();
  storyboardPanel?.refreshContextStrip();
}

function setShowRuleOfThirds(val, { persist = true } = {}) {
  state.showRuleOfThirds = Boolean(val);
  syncLensFrameUI();
  if (persist) writeSavedLensFrameSettings();
}

function setFrameBlackout(val, { persist = true } = {}) {
  state.frameBlackout = Boolean(val);
  syncLensFrameUI();
  if (persist) writeSavedLensFrameSettings();
  camPreviewGrid?.markDirty();
}

const savedLensFrame = readSavedLensFrameSettings();
if (savedLensFrame) {
  state.lensAspect = savedLensFrame.lensAspect;
  state.showFrameGuide = savedLensFrame.showFrameGuide;
  state.showRuleOfThirds = savedLensFrame.showRuleOfThirds;
  state.frameBlackout = savedLensFrame.frameBlackout;
}
syncLensFrameUI();

// 监听左右侧边栏折叠与纯净预览切换，实时更新取景框安全可视区域
if (typeof MutationObserver !== 'undefined' && document.body) {
  let _fgClassKey = `${document.body.classList.contains('panel-hidden')}|${document.body.classList.contains('storyboard-hidden')}|${document.body.classList.contains('clean-preview')}`;
  const fgBodyObserver = new MutationObserver(() => {
    const nextKey = `${document.body.classList.contains('panel-hidden')}|${document.body.classList.contains('storyboard-hidden')}|${document.body.classList.contains('clean-preview')}`;
    if (nextKey !== _fgClassKey) {
      _fgClassKey = nextKey;
      updateFrameGuideOverlay();
    }
  });
  fgBodyObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] });
}

/* ---------- 光照 ---------- */
const hemi = new THREE.HemisphereLight(0xbfd4ff, 0x4a3f33, 0);
scene.add(hemi);

const sun = new THREE.DirectionalLight(0xffffff, state.sunInt);
sun.castShadow = true;
sun.shadow.mapSize.set(LOW_FX ? 1024 : 2048, LOW_FX ? 1024 : 2048);
sun.shadow.bias = -0.0004;
scene.add(sun);
const sunTarget = new THREE.Object3D();
scene.add(sunTarget);
sun.target = sunTarget;

const gridGroup = new THREE.Group();
gridGroup.name = 'horizon_grid';
gridGroup.visible = false;
scene.add(gridGroup);

function clearGridGroup() {
  while (gridGroup.children.length) {
    const child = gridGroup.children.pop();
    child.geometry?.dispose?.();
    if (Array.isArray(child.material)) child.material.forEach((m) => m?.dispose?.());
    else child.material?.dispose?.();
  }
}

function makeGridLineMaterial(colorHex, opacity) {
  return new THREE.LineBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity,
    depthWrite: false,
    toneMapped: false,
  });
}

function updateGridHelper() {
  clearGridGroup();
  gridGroup.visible = Boolean(state.showGrid);
  if (!state.showGrid) return;

  const hasModel = typeof modelBounds !== 'undefined' && modelBounds && !modelBounds.isEmpty();
  const center = hasModel ? modelBounds.getCenter(new THREE.Vector3()) : new THREE.Vector3(0, 0, 0);
  const size = hasModel ? modelBounds.getSize(new THREE.Vector3()) : new THREE.Vector3(20, 4, 20);
  const span = Math.max(size.x, size.z, 12);

  // 地平线网格高度：若模型落在 y=0 附近（地面/地坪），抬高极小偏移避免被地面遮挡
  let gridY = 0.005;
  if (hasModel) {
    if (modelBounds.min.y <= 0.08 && modelBounds.max.y >= -0.05) {
      gridY = 0.006;
    } else {
      gridY = modelBounds.min.y + 0.006;
    }
  }

  const cx = Math.round(center.x);
  const cz = Math.round(center.z);
  const horizonSpan = Math.min(3200, Math.max(1600, Math.ceil(span * 16 / 100) * 100));
  const detailSpan = Math.min(480, Math.max(80, Math.ceil(span * 3 / 20) * 20));
  const rawStep = Math.max(1, Math.round(span / 24));
  const detailStep = rawStep >= 5 ? Math.ceil(rawStep / 5) * 5 : rawStep >= 2 ? 2 : 1;
  const detailDivisions = THREE.MathUtils.clamp(Math.round(detailSpan / detailStep), 24, 120);
  const horizonDivisions = THREE.MathUtils.clamp(Math.round(horizonSpan / Math.max(10, detailStep * 10)), 40, 120);

  // 1. 延伸至地平线的大尺度外圈网格
  const outerGrid = new THREE.GridHelper(horizonSpan, horizonDivisions, 0x94a0ad, 0x697480);
  outerGrid.material.transparent = true;
  outerGrid.material.opacity = 0.44;
  outerGrid.material.depthWrite = false;
  outerGrid.material.toneMapped = false;
  outerGrid.position.set(cx, gridY, cz);
  outerGrid.frustumCulled = false;
  outerGrid.renderOrder = 1;
  gridGroup.add(outerGrid);

  // 2. 围绕场景主体的精细网格
  const innerGrid = new THREE.GridHelper(detailSpan, detailDivisions, 0xb8c2ce, 0x828d99);
  innerGrid.material.transparent = true;
  innerGrid.material.opacity = 0.56;
  innerGrid.material.depthWrite = false;
  innerGrid.material.toneMapped = false;
  innerGrid.position.set(cx, gridY + 0.001, cz);
  innerGrid.frustumCulled = false;
  innerGrid.renderOrder = 2;
  gridGroup.add(innerGrid);

  // 3. 地平线 X / Z 基准轴线（贯穿至远处地平线，增强空间定位感）
  const half = horizonSpan * 0.5;
  const xGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(cx - half, gridY + 0.002, cz),
    new THREE.Vector3(cx + half, gridY + 0.002, cz),
  ]);
  const xLine = new THREE.Line(xGeo, makeGridLineMaterial(0xd96666, 0.68));
  xLine.frustumCulled = false;
  xLine.renderOrder = 3;
  gridGroup.add(xLine);

  const zGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(cx, gridY + 0.002, cz - half),
    new THREE.Vector3(cx, gridY + 0.002, cz + half),
  ]);
  const zLine = new THREE.Line(zGeo, makeGridLineMaterial(0x5ea0e6, 0.68));
  zLine.frustumCulled = false;
  zLine.renderOrder = 3;
  gridGroup.add(zLine);
}

/* ---------- 后期 ---------- */
const POST_PRESETS = {
  default: {
    bloomOn: true, bloomStrength: 0.16, bloomRadius: 0.40, bloomThreshold: 0.90,
    dofOn: false, dofFocus: 8.0, dofAperture: 0.0020, dofMaxBlur: 0.012,
    aoOn: false, aoIntensity: 1.00, aoRadius: 0.35,
  },
  archviz: {
    bloomOn: true, bloomStrength: 0.18, bloomRadius: 0.36, bloomThreshold: 0.88,
    dofOn: false, dofFocus: 10.0, dofAperture: 0.0014, dofMaxBlur: 0.010,
    aoOn: true, aoIntensity: 0.95, aoRadius: 0.45,
  },
  cinematic: {
    bloomOn: true, bloomStrength: 0.38, bloomRadius: 0.65, bloomThreshold: 0.72,
    dofOn: true, dofFocus: 8.0, dofAperture: 0.0024, dofMaxBlur: 0.014,
    aoOn: true, aoIntensity: 1.10, aoRadius: 0.40,
  },
  product: {
    bloomOn: true, bloomStrength: 0.12, bloomRadius: 0.30, bloomThreshold: 0.95,
    dofOn: true, dofFocus: 4.5, dofAperture: 0.0032, dofMaxBlur: 0.016,
    aoOn: true, aoIntensity: 1.15, aoRadius: 0.30,
  },
  dreamy: {
    bloomOn: true, bloomStrength: 0.65, bloomRadius: 0.85, bloomThreshold: 0.55,
    dofOn: true, dofFocus: 7.0, dofAperture: 0.0018, dofMaxBlur: 0.012,
    aoOn: false, aoIntensity: 0.80, aoRadius: 0.35,
  },
  off: {
    bloomOn: false, bloomStrength: 0.16, bloomRadius: 0.40, bloomThreshold: 0.90,
    dofOn: false, dofFocus: 8.0, dofAperture: 0.0020, dofMaxBlur: 0.012,
    aoOn: false, aoIntensity: 1.00, aoRadius: 0.35,
  },
};

let composer = null;
let bloom = null;
let bokehPass = null;
let gtaoPass = null;

function syncPostPresetSelector() {
  const sel = $('postPreset');
  if (!sel) return;
  const matched = Object.entries(POST_PRESETS).find(([, p]) => {
    if (Boolean(state.bloomOn) !== p.bloomOn || Boolean(state.dofOn) !== p.dofOn || Boolean(state.aoOn) !== p.aoOn) {
      return false;
    }
    const checkNum = (k) => Math.abs(Number(state[k]) - p[k]) <= 1e-4;
    if (p.bloomOn && (!checkNum('bloomStrength') || !checkNum('bloomRadius') || !checkNum('bloomThreshold'))) {
      return false;
    }
    if (p.dofOn && (!checkNum('dofFocus') || !checkNum('dofAperture') || !checkNum('dofMaxBlur'))) {
      return false;
    }
    if (p.aoOn && (!checkNum('aoIntensity') || !checkNum('aoRadius'))) {
      return false;
    }
    return true;
  });
  sel.value = matched ? matched[0] : 'custom';
}

function applyPostPreset(name) {
  const p = POST_PRESETS[name];
  if (!p) return;
  Object.assign(state, p);

  if ($('chkBloom')) $('chkBloom').checked = p.bloomOn;
  if ($('bloomStrength')) $('bloomStrength').value = String(p.bloomStrength);
  if ($('bloomStrengthOut')) $('bloomStrengthOut').textContent = p.bloomStrength.toFixed(2);
  if ($('bloomRadius')) $('bloomRadius').value = String(p.bloomRadius);
  if ($('bloomRadiusOut')) $('bloomRadiusOut').textContent = p.bloomRadius.toFixed(2);
  if ($('bloomThreshold')) $('bloomThreshold').value = String(p.bloomThreshold);
  if ($('bloomThresholdOut')) $('bloomThresholdOut').textContent = p.bloomThreshold.toFixed(2);

  if ($('chkDof')) $('chkDof').checked = p.dofOn;
  if ($('dofFocus')) $('dofFocus').value = String(p.dofFocus);
  if ($('dofFocusOut')) $('dofFocusOut').textContent = p.dofFocus.toFixed(1) + 'm';
  if ($('dofAperture')) $('dofAperture').value = String(p.dofAperture);
  if ($('dofApertureOut')) $('dofApertureOut').textContent = p.dofAperture.toFixed(4);
  if ($('dofMaxBlur')) $('dofMaxBlur').value = String(p.dofMaxBlur);
  if ($('dofMaxBlurOut')) $('dofMaxBlurOut').textContent = p.dofMaxBlur.toFixed(3);

  if ($('chkAo')) $('chkAo').checked = p.aoOn;
  if ($('aoIntensity')) $('aoIntensity').value = String(p.aoIntensity);
  if ($('aoIntensityOut')) $('aoIntensityOut').textContent = p.aoIntensity.toFixed(2);
  if ($('aoRadius')) $('aoRadius').value = String(p.aoRadius);
  if ($('aoRadiusOut')) $('aoRadiusOut').textContent = p.aoRadius.toFixed(2);

  syncPostProcessing();
  if ($('postPreset')) $('postPreset').value = name;
}

function syncPostProcessing() {
  if (gtaoPass) {
    gtaoPass.enabled = state.aoOn;
    gtaoPass.blendIntensity = state.aoIntensity;
    gtaoPass.updateGtaoMaterial({ radius: state.aoRadius });
  }
  if (bloom) {
    bloom.enabled = state.bloomOn;
    bloom.strength = state.bloomStrength;
    bloom.radius = state.bloomRadius;
    bloom.threshold = state.bloomThreshold;
  }
  if (bokehPass) {
    bokehPass.enabled = state.dofOn;
    bokehPass.uniforms['focus'].value = state.dofFocus;
    bokehPass.uniforms['aperture'].value = state.dofAperture;
    bokehPass.uniforms['maxblur'].value = state.dofMaxBlur;
  }
  $('bloomParams')?.classList.toggle('is-off', !state.bloomOn);
  $('dofParams')?.classList.toggle('is-off', !state.dofOn);
  $('aoParams')?.classList.toggle('is-off', !state.aoOn);
  syncPostPresetSelector();
}

function rebuildComposer() {
  if (composer) { composer.dispose(); composer = null; bloom = null; bokehPass = null; gtaoPass = null; }
  if (LOW_FX) return;
  const w = FIXED_W || window.innerWidth;
  const h = FIXED_H || window.innerHeight;
  composer = new EffectComposer(renderer);
  composer.setSize(w, h);
  composer.addPass(new RenderPass(scene, camera));

  gtaoPass = new GTAOPass(scene, camera, w, h);
  gtaoPass.output = GTAOPass.OUTPUT.Default;
  composer.addPass(gtaoPass);

  bloom = new UnrealBloomPass(new THREE.Vector2(w, h), state.bloomStrength, state.bloomRadius, state.bloomThreshold);
  composer.addPass(bloom);

  bokehPass = new BokehPass(scene, camera, {
    focus: state.dofFocus,
    aperture: state.dofAperture,
    maxblur: state.dofMaxBlur,
  });
  composer.addPass(bokehPass);

  composer.addPass(new OutputPass());
  syncPostProcessing();
}
rebuildComposer();
const selectionOutline = createSelectionOutline({ THREE, renderer, scene, camera });

/* ---------- 环境贴图（程序化，零外部依赖） ---------- */
const pmrem = new THREE.PMREMGenerator(renderer);
pmrem.compileEquirectangularShader();
let envRT = null;
let envSceneCustom = null;

function setEnv(name) {
  let envScene;
  if (name === 'gradient') {
    envScene = buildGradientEnv($('gradTop').value, $('gradMid').value, $('gradBot').value);
  } else if (name === 'file') {
    return; // 文件模式由 applyHDRI 处理
  } else {
    const preset = ENV_PRESETS[name] || ENV_PRESETS.studio;
    envScene = preset.build();
  }
  if (envSceneCustom) disposeScene(envSceneCustom);
  envSceneCustom = envScene;
  if (envRT) envRT.dispose();
  envRT = pmrem.fromScene(envScene, 0.04);
  scene.environment = envRT.texture;
  applyBackground();
}

function applyBackground() {
  if (sky) sky.visible = state.skyOn && state.showBg;
  weatherSystem.applyPreset(state.skyPreset, state.skyOn, state.showBg);
  if (!state.showBg) { scene.background = new THREE.Color('#282828'); return; }
  if (state.envAsBg && envRT) {
    scene.background = envRT.texture;
    scene.backgroundBlurriness = state.bgBlur;
    scene.backgroundIntensity = 1.0;
    scene.backgroundRotation?.set(0, THREE.MathUtils.degToRad(state.envRotation), 0);
  } else {
    scene.background = new THREE.Color('#282828');
  }
  if (envRT) {
    scene.environmentRotation?.set(0, THREE.MathUtils.degToRad(state.envRotation), 0);
  }
}

function disposeScene(root) {
  root.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) {
      (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
    }
  });
}

function applyHDRI(arrayBuffer) {
  new RGBELoader().load(
    URL.createObjectURL(new Blob([arrayBuffer])),
    (tex) => {
      tex.mapping = THREE.EquirectangularReflectionMapping;
      if (envRT) envRT.dispose();
      envRT = pmrem.fromEquirectangular(tex);
      tex.dispose();
      scene.environment = envRT.texture;
      applyBackground();
    },
    undefined,
    () => flash('HDRI 加载失败')
  );
}

/* ---------- 光照应用 ---------- */
function applySun() {
  const dir = sunDirection(state.sunAz, state.sunEl, 1);
  const c = kelvinToColor(state.sunTemp);
  sun.color.setRGB(c[0], c[1], c[2], THREE.LinearSRGBColorSpace);
  sun.intensity = state.sunInt;
  sun.castShadow = state.shadow;
  hemi.intensity = state.fill;
  sun.shadow.radius = state.shadowRadius;

  if (modelBounds.isEmpty()) { sun.position.set(10, 15, 10); applySky(); return; }
  const center = modelBounds.getCenter(new THREE.Vector3());
  const size = modelBounds.getSize(new THREE.Vector3());
  const radius = Math.max(size.x, size.y, size.z) * 0.85 + 2;
  sun.position.copy(center).addScaledVector(dir, radius * 2);
  sunTarget.position.copy(center);
  sunTarget.updateMatrixWorld();
  const cam = sun.shadow.camera;
  cam.left = -radius; cam.right = radius; cam.top = radius; cam.bottom = -radius;
  cam.near = 0.5; cam.far = radius * 5;
  cam.updateProjectionMatrix();
  applySky();
}

/* ============================================================
 * 模型加载
 * ==========================================================*/
let modelRoot = null;
let modelBounds = new THREE.Box3();
let currentUrl = '';
let currentName = 'model';

/* ============================================================
 * 通用图层系统 —— 按 GLB 节点名自动分组，可显隐 / 剖切
 * 不写死模型坐标，也不需要为截图另存一份 cut 模型
 * ==========================================================*/
const layerSystem = {
  groups: [],
  preset: 'all',
  clipOn: false,
  clipPlane: new THREE.Plane(new THREE.Vector3(0, -1, 0), 0),
};

const LAYER_RULES = [
  [/^(ceiling|roof|top)/i,            'ceiling',   '天花 / 顶'],
  [/^(floor|ground)/i,                'floor',     '地面'],
  [/^(wall|partition)/i,              'wall',      '墙体'],
  [/^(win|window|glass|sill)/i,       'window',    '窗 / 玻璃'],
  [/^(door)/i,                        'door',      '门'],
  [/^(board|blackboard|chalk|clock|screen|tv)/i, 'board', '黑板 / 屏幕'],
  [/^(lamp|light|fan)/i,              'light',     '灯具 / 风扇'],
  [/^(desk|chair|table|seat|bookshelf|shelf|book|podium|cabinet|sofa|bed)/i, 'furniture', '家具'],
  [/^(road|street|plaza|path)/i,                         'road',     '道路 / 广场'],
  [/^(tree|bush|plant)/i,                               'tree',     '植被'],
  [/^(water|river|canal|lake|pond|stream)/i,            'water',    '水面'],
  [/^(fountain|bench|well|prop|stall|awning|banner|crate|basket|dock|sign|cart|pier|quay)/i, 'prop', '场景设施 / 道具'],
  [/^(house|home|shop|store|cafe|bakery|hall|church|market|tower|gate|pavilion)/i, 'building', '建筑'],
];
const LAYER_LABELS = {
  ceiling: '天花 / 顶', floor: '地面', wall: '墙体', window: '窗 / 玻璃',
  door: '门', board: '黑板 / 屏幕', light: '灯具 / 风扇',
  furniture: '家具', road: '道路 / 广场', tree: '植被',
  water: '水面', prop: '场景设施 / 道具', building: '建筑', other: '其他',
};
const LAYER_HIDE = {
  all: [],
  noCeiling: ['ceiling'],
  noWalls: ['ceiling', 'wall', 'window', 'door'],
  interior: ['ceiling', 'wall', 'window', 'door', 'light'],
  furniture: ['ceiling', 'wall', 'window', 'door', 'board', 'light'],
};

function layerKeyOf(name) {
  for (const [re, key] of LAYER_RULES) if (re.test(name)) return key;
  return 'other';
}

/* 节点名只做通用美化：下划线 → 空格、方位词中文化；不按某个模型硬编码 */
function prettyNodeName(name, dupIndex, dupTotal) {
  const dir = { east: '东', west: '西', north: '北', south: '南', front: '前', back: '后', left: '左', right: '右' };
  let s = String(name).replace(/_/g, ' ').trim();
  const wallDir = s.match(/^wall\s+(east|west|north|south|front|back|left|right)\b/i);
  if (wallDir) {
    s = `${dir[wallDir[1].toLowerCase()]}墙`;
  } else {
    s = s.replace(/\b(east|west|north|south|front|back|left|right)\b/gi, (m) => dir[m.toLowerCase()] || m);
  }
  if (dupTotal > 1) s += ` #${dupIndex + 1}`;
  return s;
}

function markLayersCustom() {
  layerSystem.preset = 'custom';
  document.querySelectorAll('#layerPresets button').forEach((b) => b.classList.remove('on'));
}

/** 一级勾选框：全显=checked，全隐=unchecked，部分显=indeterminate */
function syncGroupCheckbox(g) {
  const shown = g.nodes.reduce((n, node) => n + (node.visible ? 1 : 0), 0);
  g.visible = g.nodes.length > 0 && shown === g.nodes.length;
  if (!g.checkbox) return;
  g.checkbox.checked = g.visible;
  g.checkbox.indeterminate = shown > 0 && shown < g.nodes.length;
}

function buildLayers() {
  layerSystem.groups.length = 0;
  if (!modelRoot) { renderLayerList(); return; }
  const map = new Map();
  modelRoot.traverse((o) => {
    if (!o.isMesh) return;
    const name = o.name || '(未命名)';
    const key = layerKeyOf(name);
    if (!map.has(key)) {
      map.set(key, {
        key, label: LAYER_LABELS[key] || key, nodes: [], visible: true,
        expanded: key === 'wall',   // 墙体默认展开，其余分组按需展开
        checkbox: null, nodeChecks: [],
      });
    }
    map.get(key).nodes.push(o);
  });
  layerSystem.groups = [...map.values()].sort((a, b) => a.label.localeCompare(b.label, 'zh'));
  if ($('layerCount')) $('layerCount').textContent = String(layerSystem.groups.length);
  renderLayerList();
}

function renderLayerList() {
  const list = $('layerList');
  if (!list) return;
  list.innerHTML = '';
  for (const g of layerSystem.groups) {
    const wrap = document.createElement('div');
    wrap.className = 'layer-group';

    const row = document.createElement('div');
    row.className = 'layer-row';
    const toggle = document.createElement('button');
    toggle.className = 'layer-toggle' + (g.expanded ? ' open' : '');
    toggle.type = 'button';
    toggle.innerHTML = qingIconSvg(g.expanded ? 'chevron-down-s' : 'chevron-right-s');
    toggle.title = g.expanded ? '收起逐项控制' : '展开逐项控制';
    toggle.setAttribute('aria-label', toggle.title);
    toggle.addEventListener('click', () => { g.expanded = !g.expanded; renderLayerList(); });
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.addEventListener('change', () => {
      g.visible = cb.checked;
      g.nodes.forEach((n) => { n.visible = g.visible; });
      cb.indeterminate = false;
      g.nodeChecks.forEach((c) => { c.checked = g.visible; c.indeterminate = false; });
      markLayersCustom();
      updateBoxHelper();
      onSceneVisibilityChanged();
    });
    const name = document.createElement('span');
    name.className = 'layer-name';
    name.textContent = g.label;
    const count = document.createElement('span');
    count.className = 'layer-count';
    count.textContent = String(g.nodes.length);
    row.append(toggle, cb, name, count);
    wrap.appendChild(row);
    g.checkbox = cb;

    if (g.expanded) {
      g.nodeChecks = [];
      const dup = new Map(), seen = new Map();
      g.nodes.forEach((n) => {
        const raw = n.name || '(未命名)';
        dup.set(raw, (dup.get(raw) || 0) + 1);
      });
      for (const node of g.nodes) {
        const raw = node.name || '(未命名)';
        const idx = seen.get(raw) || 0;
        seen.set(raw, idx + 1);
        const nr = document.createElement('label');
        nr.className = 'layer-row layer-node';
        const nc = document.createElement('input');
        nc.type = 'checkbox';
        nc.checked = node.visible;
        nc.addEventListener('change', () => {
          node.visible = nc.checked;
          syncGroupCheckbox(g);
          markLayersCustom();
          updateBoxHelper();
          onSceneVisibilityChanged();
        });
        const nm = document.createElement('span');
        nm.className = 'layer-name';
        nm.textContent = prettyNodeName(raw, idx, dup.get(raw));
        nr.append(nc, nm);
        wrap.appendChild(nr);
        g.nodeChecks.push(nc);
      }
    } else {
      g.nodeChecks = [];
    }
    list.appendChild(wrap);
  }
  layerSystem.groups.forEach(syncGroupCheckbox);
}

function setLayerPreset(key) {
  const hide = LAYER_HIDE[key] || LAYER_HIDE.all;
  layerSystem.preset = LAYER_HIDE[key] ? key : 'all';
  for (const g of layerSystem.groups) {
    g.visible = !hide.includes(g.key);
    g.nodes.forEach((n) => { n.visible = g.visible; });
    if (g.checkbox) { g.checkbox.checked = g.visible; g.checkbox.indeterminate = false; }
    g.nodeChecks.forEach((c) => { c.checked = g.visible; c.indeterminate = false; });
  }
  document.querySelectorAll('#layerPresets button').forEach((b) => {
    b.classList.toggle('on', b.dataset.layer === layerSystem.preset);
  });
  updateBoxHelper();
  onSceneVisibilityChanged();
}

/** URL 逐节点隐藏：&hide=wall_east,win2_glass（精确匹配 GLB 节点名，大小写不敏感） */
function hideNodesByNames(raw) {
  const names = new Set(String(raw || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean));
  if (!names.size) return;
  for (const g of layerSystem.groups) {
    g.nodes.forEach((n) => {
      if (n.name && names.has(n.name.toLowerCase())) n.visible = false;
    });
    syncGroupCheckbox(g);
    g.nodeChecks.forEach((c, i) => { c.checked = g.nodes[i].visible; c.indeterminate = false; });
  }
  markLayersCustom();
  updateBoxHelper();
  onSceneVisibilityChanged();
}

function updateClipPlane() {
  const pct = THREE.MathUtils.clamp((+$('clipHeight')?.value || 45) / 100, 0.05, 0.95);
  if ($('clipHeightOut')) $('clipHeightOut').textContent = Math.round(pct * 100) + '%';
  const h = modelBounds.isEmpty()
    ? pct * 3
    : modelBounds.min.y + (modelBounds.max.y - modelBounds.min.y) * pct;
  layerSystem.clipPlane.constant = h;
}

function applyClip() {
  updateClipPlane();
  if (!modelRoot) return;
  const seen = new Set();
  modelRoot.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) {
      if (seen.has(m)) continue;
      seen.add(m);
      m.clippingPlanes = layerSystem.clipOn ? [layerSystem.clipPlane] : null;
      m.clipShadows = layerSystem.clipOn;
      m.needsUpdate = true;
    }
  });
}

/* ============================================================
 * 通用走动人物层 —— 与任何模型解耦
 * 运行时从模型几何自动采样可行走网格；每人独立状态机：
 * 坐着/站着 → 走到随机目的地 → 停顿 → 再走。没有环形路径。
 * 不是教室专用代码：任何 GLB 都能叠加，数量由滑块或 ?agents=N 控制。
 * ==========================================================*/
const agentSystem = {
  root: new THREE.Group(),
  items: [],
  grid: null,
  gridModelRoot: null,
  gridDirty: true,
  baseSpeed: 0.75,
  t: 0,
};
let lastAgentCount = 6;   // 取消勾选后再打开时恢复上次人数
let agentSliderDebounceTimer = null;
scene.add(agentSystem.root);
const AGENT_COLORS = [0x4a6fa5, 0xa5544a, 0x4a8a6f, 0x8a6f4a, 0x6f4a8a, 0x4a8a8a];
let agentPrefs = loadAgentPrefs();
state.agentStyle = agentPrefs.style;

function getCurrentAgentTargetCount() {
  const toggle = $('chkAgents');
  if (toggle && !toggle.checked) return 0;
  return $('agentN') ? Math.max(0, Math.min(24, +$('agentN').value || 0)) : lastAgentCount;
}

function syncAgentPrefsUI(countOverride = null) {
  const n = countOverride !== null ? Math.max(0, countOverride | 0) : getCurrentAgentTargetCount();
  const active = n > 0;
  if ($('agentStyle')) $('agentStyle').value = agentPrefs.style;
  if ($('agentRandomPreset')) {
    $('agentRandomPreset').value = agentPrefs.preset;
    $('agentRandomPreset').disabled = !active;
  }
  const groupSel = $('agentGroupMode');
  if (groupSel) {
    groupSel.value = agentPrefs.groupMode;
    groupSel.disabled = !active;
    const labelMap = {
      none: '各自独行',
      pair: n >= 2 ? '两人结伴' : '两人结伴（需≥2人）',
      trio: n >= 3 ? '三人同行' : '三人同行（需≥3人）',
      quad: n >= 4 ? '四人小队' : '四人小队（需≥4人）',
      random: n >= 2 ? `随机结伴（1–${Math.min(4, n)}人）` : '随机结伴（需≥2人）',
    };
    Array.from(groupSel.options).forEach((opt) => {
      const k = opt.value;
      if (labelMap[k]) opt.textContent = labelMap[k];
      if (k === 'pair' || k === 'random') opt.disabled = n < 2;
      else if (k === 'trio') opt.disabled = n < 3;
      else if (k === 'quad') opt.disabled = n < 4;
      else opt.disabled = false;
    });
  }
  const randGrid = $('agentRandGrid');
  if (randGrid) randGrid.classList.toggle('is-disabled', !active);
  [
    ['chkAgentRandHeight', 'randHeight'],
    ['chkAgentRandBuild', 'randBuild'],
    ['chkAgentRandGender', 'randGender'],
    ['chkAgentRandAge', 'randAge'],
  ].forEach(([id, key]) => {
    const el = $(id);
    if (!el) return;
    el.checked = Boolean(agentPrefs[key]);
    el.disabled = !active;
  });
  const summaryEl = $('agentPlanSummary');
  if (summaryEl) {
    summaryEl.textContent = formatAgentPlanSummary(n, agentPrefs);
  }
}

function regroupExistingAgents() {
  const items = agentSystem.items;
  const grid = agentSystem.grid;
  if (!items.length || !grid) return false;
  const effMode = getEffectiveGroupMode(agentPrefs.groupMode, items.length);
  const sizes = buildCompanionGroupSizes(items.length, effMode);
  const leaders = [];
  let cursor = 0;

  sizes.forEach((groupSize, groupIdx) => {
    const isGrouped = groupSize > 1;
    const gid = isGrouped ? groupIdx : -1;
    let groupSpeed = Infinity;
    const groupWalk = Math.random() < 0.62;
    for (let m = 0; m < groupSize; m++) {
      const g = items[cursor + m];
      if (!g?.userData?.ai) continue;
      if (g.userData.ai.speed < groupSpeed) groupSpeed = g.userData.ai.speed;
    }
    if (!Number.isFinite(groupSpeed)) groupSpeed = agentSystem.baseSpeed;

    let leaderObj = null;
    for (let m = 0; m < groupSize; m++) {
      const g = items[cursor + m];
      if (!g?.userData?.ai) continue;
      const ai = g.userData.ai;
      ai.groupId = gid;
      ai.isLeader = m === 0;
      ai.speed = groupSpeed;
      ai.mode = groupWalk ? 'walk' : 'idle';
      ai.timer = groupWalk ? 0 : THREE.MathUtils.randFloat(2, 9);
      ai.path = [];
      ai.idx = 0;
      ai.target = null;

      if (m === 0) {
        leaderObj = g;
        leaders.push(g);
      } else if (leaderObj) {
        const fp = getCharacterFootprint(g);
        const angle = ((m - 0.5) * 1.45) + (groupIdx * 0.7);
        const offsetDist = Math.max(0.55, fp.radius * 2.5) + Math.floor(m / 2) * 0.35;
        const sx = leaderObj.position.x + Math.cos(angle) * offsetDist;
        const sz = leaderObj.position.z + Math.sin(angle) * offsetDist;
        const near = nearestNode(grid, sx, sz, fp.radius, fp.totalH);
        if (near) {
          g.position.x = near.x;
          g.position.z = near.z;
          ai.baseY = near.groundY ?? grid.floorY;
          g.position.y = ai.baseY;
          resolveCharacterPlacement(g.position, fp.radius, fp.totalH, {
            sceneCollider,
            otherCharacters: [...items, ...propSystem.items],
            excludeObj: g,
            pad: 0.06,
            iterations: 3,
          });
        }
      }
      const traitTag = `${roleLabelZh(ai.role)}${gid >= 0 ? ` · 结伴${gid + 1}` : ''}`;
      g.userData.agentLabel = `走动人物 ${cursor + m + 1}（${traitTag}）`;
    }
    cursor += groupSize;
  });

  for (const leader of leaders) {
    if (leader.userData.ai?.mode === 'walk') {
      assignWalk(leader);
    }
  }
  camPreviewGrid?.markDirty();
  return true;
}

function commitAgentPrefs(nextRaw, { rebuild = true } = {}) {
  const prev = agentPrefs;
  agentPrefs = normalizeAgentPrefs(nextRaw);
  state.agentStyle = agentPrefs.style;
  saveAgentPrefs(agentPrefs);
  const count = getCurrentAgentTargetCount();
  syncAgentPrefsUI(count);

  if (!rebuild || count <= 0) return;
  const onlyGroupChanged = (
    prev.style === agentPrefs.style
    && prev.randHeight === agentPrefs.randHeight
    && prev.randBuild === agentPrefs.randBuild
    && prev.randGender === agentPrefs.randGender
    && prev.randAge === agentPrefs.randAge
    && prev.groupMode !== agentPrefs.groupMode
  );
  if (
    onlyGroupChanged
    && agentSystem.items.length === count
    && agentSystem.grid
    && !agentSystem.gridDirty
    && agentSystem.gridModelRoot === modelRoot
  ) {
    regroupExistingAgents();
    return;
  }
  buildAgents(count);
  camPreviewGrid?.markDirty();
}

const PROP_STYLE_LABELS = {
  mannequin: '简约雕塑人偶',
  robot: '关节机器人',
  doll: '细腻多关节白模',
  default: '默认方块人',
};
const PROP_ROLE_LABELS = {
  male: '男性',
  female: '女性',
  child: '儿童',
};
const PROP_HEIGHT_LABELS = {
  standard: '标准',
  tall: '偏高',
  short: '偏矮',
};
const PROP_BUILD_LABELS = {
  standard: '标准',
  heavy: '偏胖',
  slim: '偏瘦',
};
const PROP_AUTO_COLORS = [
  ...PROP_COLOR_PALETTE.map((c) => c.hex.toLowerCase()),
  '#5d8a4b',
  '#9c6b4e',
];
const PLACED_PROPS_STORAGE_PREFIX = 'glb_studio_placed_props_v1:';
const STORYBOARD_STORAGE_PREFIX = 'glb_studio_storyboard_v1:';
const propSystem = {
  root: new THREE.Group(),
  items: [],
  nextId: 1,
  autoColorCursor: 0,
  lastPlacedColorHex: '',
};
propSystem.root.name = 'custom_props_root';
scene.add(propSystem.root);
let historyManager = null;
let pendingGizmoBeforeSnap = null;
let pendingPfSliderBeforeSnap = null;
let pendingPfSliderLabel = '';
let pendingMatBeforeSnap = null;
const baselineNodeTransforms = new Map();
const _nodeTrsEps = 1e-5;

function getObjectPathInModel(obj) {
  if (!obj || !modelRoot) return null;
  if (obj === modelRoot) return '';
  const parts = [];
  let cur = obj;
  while (cur && cur !== modelRoot) {
    const parent = cur.parent;
    if (!parent) return null;
    const idx = parent.children.indexOf(cur);
    if (idx < 0) return null;
    parts.push(idx);
    cur = parent;
  }
  return cur === modelRoot ? parts.reverse().join('/') : null;
}

function getObjectByPathInModel(path) {
  if (!modelRoot) return null;
  if (path === '' || path == null) return modelRoot;
  const parts = String(path).split('/');
  let cur = modelRoot;
  for (let i = 0; i < parts.length; i += 1) {
    const idx = Number(parts[i]);
    if (!Number.isInteger(idx) || idx < 0 || idx >= cur.children.length) return null;
    cur = cur.children[idx];
  }
  return cur;
}

function captureBaselineNodeTransforms(rootObj) {
  baselineNodeTransforms.clear();
  if (!rootObj) return;
  const walk = (node, path) => {
    if (path) {
      baselineNodeTransforms.set(path, {
        position: node.position.toArray(),
        quaternion: node.quaternion.toArray(),
        scale: node.scale.toArray(),
      });
    }
    const children = node.children || [];
    for (let i = 0; i < children.length; i += 1) {
      walk(children[i], path ? `${path}/${i}` : `${i}`);
    }
  };
  walk(rootObj, '');
}

function vecArrDiff(a, b) {
  if (!a || !b || a.length !== b.length) return true;
  for (let i = 0; i < a.length; i += 1) {
    if (Math.abs((a[i] || 0) - (b[i] || 0)) > _nodeTrsEps) return true;
  }
  return false;
}

function captureModifiedNodeTransforms() {
  if (!modelRoot || !baselineNodeTransforms.size) return {};
  const modified = {};
  const walk = (node, path) => {
    if (path) {
      const base = baselineNodeTransforms.get(path);
      if (base) {
        const p = node.position.toArray();
        const q = node.quaternion.toArray();
        const s = node.scale.toArray();
        if (vecArrDiff(p, base.position) || vecArrDiff(q, base.quaternion) || vecArrDiff(s, base.scale)) {
          modified[path] = { position: p, quaternion: q, scale: s };
        }
      }
    }
    const children = node.children || [];
    for (let i = 0; i < children.length; i += 1) {
      walk(children[i], path ? `${path}/${i}` : `${i}`);
    }
  };
  walk(modelRoot, '');
  return modified;
}

function applyModifiedNodeTransforms(modifiedMap) {
  if (!modelRoot || !baselineNodeTransforms.size) return false;
  const next = modifiedMap && typeof modifiedMap === 'object' ? modifiedMap : {};
  let changed = false;
  baselineNodeTransforms.forEach((base, path) => {
    const node = getObjectByPathInModel(path);
    if (!node) return;
    const target = next[path] || base;
    if (
      vecArrDiff(node.position.toArray(), target.position)
      || vecArrDiff(node.quaternion.toArray(), target.quaternion)
      || vecArrDiff(node.scale.toArray(), target.scale)
    ) {
      node.position.fromArray(target.position);
      node.quaternion.fromArray(target.quaternion);
      node.scale.fromArray(target.scale);
      changed = true;
    }
  });
  return changed;
}

function captureEditedMaterials() {
  if (!modelRoot) return [];
  const edits = [];
  const walk = (node, path) => {
    if (node.isMesh && node.material) {
      const list = Array.isArray(node.material) ? node.material : [node.material];
      list.forEach((mat, slot) => {
        const orig = mat?.userData?._origMat;
        if (!mat || !orig) return;
        const cur = {
          color: mat.color ? mat.color.getHex() : null,
          metalness: typeof mat.metalness === 'number' ? mat.metalness : null,
          roughness: typeof mat.roughness === 'number' ? mat.roughness : null,
          opacity: typeof mat.opacity === 'number' ? mat.opacity : 1,
          transparent: Boolean(mat.transparent),
          depthWrite: mat.depthWrite !== undefined ? Boolean(mat.depthWrite) : true,
        };
        const differs = cur.color !== orig.color
          || (cur.metalness !== null && Math.abs(cur.metalness - (orig.metalness ?? cur.metalness)) > 1e-4)
          || (cur.roughness !== null && Math.abs(cur.roughness - (orig.roughness ?? cur.roughness)) > 1e-4)
          || Math.abs(cur.opacity - orig.opacity) > 1e-4
          || cur.transparent !== orig.transparent
          || cur.depthWrite !== orig.depthWrite;
        if (differs) {
          edits.push({ path, slot, ...cur });
        }
      });
    }
    const children = node.children || [];
    for (let i = 0; i < children.length; i += 1) {
      walk(children[i], path ? `${path}/${i}` : `${i}`);
    }
  };
  walk(modelRoot, '');
  return edits;
}

function applyEditedMaterials(edits) {
  if (!modelRoot) return;
  const editMap = new Map();
  if (Array.isArray(edits)) {
    edits.forEach((e) => {
      if (e && typeof e.path === 'string') {
        editMap.set(`${e.path}:${Number(e.slot) || 0}`, e);
      }
    });
  }
  const walk = (node, path) => {
    if (node.isMesh && node.material) {
      const list = Array.isArray(node.material) ? node.material : [node.material];
      list.forEach((mat, slot) => {
        const orig = mat?.userData?._origMat;
        if (!mat || !orig) return;
        const target = editMap.get(`${path}:${slot}`) || orig;
        if (mat.color && target.color !== null) mat.color.setHex(target.color);
        if (typeof mat.metalness === 'number' && target.metalness !== null) mat.metalness = target.metalness;
        if (typeof mat.roughness === 'number' && target.roughness !== null) mat.roughness = target.roughness;
        mat.opacity = target.opacity;
        mat.transparent = target.transparent;
        mat.depthWrite = target.depthWrite;
        mat.needsUpdate = true;
      });
    }
    const children = node.children || [];
    for (let i = 0; i < children.length; i += 1) {
      walk(children[i], path ? `${path}/${i}` : `${i}`);
    }
  };
  walk(modelRoot, '');
}

function captureSceneHistorySnapshot() {
  const pfSel = polyforkManager?.findPolyforkRoot?.(selectedObject);
  let selectedHint = null;
  if (pfSel) {
    selectedHint = { kind: 'polyfork', key: `${pfSel.userData.polyforkAssetId}:${pfSel.userData.polyforkSeq}` };
  } else if (selectedObject?.userData?.isStandaloneProp) {
    selectedHint = { kind: 'prop', key: selectedObject.name };
  } else if (selectedObject && modelRoot) {
    const nodePath = getObjectPathInModel(selectedObject);
    if (nodePath !== null && nodePath !== '') {
      selectedHint = { kind: 'node', key: nodePath };
    }
  }
  return {
    modelTransform: modelRoot ? {
      position: modelRoot.position.toArray(),
      quaternion: modelRoot.quaternion.toArray(),
      scale: modelRoot.scale.toArray(),
    } : null,
    nodeTransforms: captureModifiedNodeTransforms(),
    materialEdits: captureEditedMaterials(),
    props: serializePlacedProps(),
    polyfork: polyforkManager.serialize(),
    selectedHint,
  };
}

function applySceneHistorySnapshot(snap) {
  if (!snap) return;
  let modelDirty = false;
  if (modelRoot && snap.modelTransform) {
    if (Array.isArray(snap.modelTransform.position)) modelRoot.position.fromArray(snap.modelTransform.position);
    if (Array.isArray(snap.modelTransform.quaternion)) modelRoot.quaternion.fromArray(snap.modelTransform.quaternion);
    if (Array.isArray(snap.modelTransform.scale)) modelRoot.scale.fromArray(snap.modelTransform.scale);
    modelDirty = true;
  }
  if (snap.nodeTransforms !== undefined && applyModifiedNodeTransforms(snap.nodeTransforms)) {
    modelDirty = true;
  }
  if (modelRoot && modelDirty) {
    modelRoot.updateMatrixWorld(true);
    modelBounds.setFromObject(modelRoot);
    rebuildSceneCollider();
    refreshAgentWalkGrid();
  }
  if (snap.materialEdits !== undefined) {
    applyEditedMaterials(snap.materialEdits);
  }
  restorePlacedProps(snap.props || [], { silent: true, skipSave: false });
  polyforkManager.restore(snap.polyfork || [], { silent: true, skipSave: false });

  let restoredTarget = null;
  if (snap.selectedHint?.kind === 'polyfork') {
    restoredTarget = polyforkManager.items.find(
      (g) => `${g.userData.polyforkAssetId}:${g.userData.polyforkSeq}` === snap.selectedHint.key
    ) || null;
  } else if (snap.selectedHint?.kind === 'prop') {
    restoredTarget = propSystem.items.find((p) => p.name === snap.selectedHint.key) || null;
  } else if (snap.selectedHint?.kind === 'node') {
    restoredTarget = getObjectByPathInModel(snap.selectedHint.key);
  }
  selectTarget(restoredTarget);
  syncMaterialInspector();
  updateBoxHelper();
  syncTransformPivotPose({ recomputeBounds: true });
  camPreviewGrid?.markDirty();
  storyboardPanel?.refreshPolyforkPlacedList?.();
  storyboardPanel?.refreshContextStrip?.();
}

function syncUndoRedoUI(histState = historyManager?.getState?.()) {
  const s = histState || { canUndo: false, canRedo: false, undoLabel: '', redoLabel: '' };
  const btnUndo = $('btnUndo');
  const btnRedo = $('btnRedo');
  if (btnUndo) {
    btnUndo.disabled = !s.canUndo;
    btnUndo.title = s.canUndo ? `撤销：${s.undoLabel} (Ctrl+Z)` : '撤销 (Ctrl+Z)';
  }
  if (btnRedo) {
    btnRedo.disabled = !s.canRedo;
    btnRedo.title = s.canRedo ? `重做：${s.redoLabel} (Ctrl+Y / Ctrl+Shift+Z)` : '重做 (Ctrl+Y / Ctrl+Shift+Z)';
  }
  const btnHistoryMenu = $('btnHistoryMenu');
  if (btnHistoryMenu) {
    btnHistoryMenu.classList.toggle('on', Boolean(s.canUndo || s.canRedo));
  }
}

async function performUndo() {
  if (!historyManager) return;
  try {
    const entry = await historyManager.undo();
    if (entry) {
      flash(`已撤销：${entry.label}`);
    } else {
      flash('当前没有可撤销的操作');
    }
  } catch (err) {
    console.error('[history] undo failed:', err);
    flash('撤销失败，请重试');
  }
}

async function performRedo() {
  if (!historyManager) return;
  try {
    const entry = await historyManager.redo();
    if (entry) {
      flash(`已重做：${entry.label}`);
    } else {
      flash('当前没有可重做的操作');
    }
  } catch (err) {
    console.error('[history] redo failed:', err);
    flash('重做失败，请重试');
  }
}

const polyforkManager = createPolyforkSceneManager({
  THREE,
  scene,
  camera,
  orbit,
  getModelRoot: () => modelRoot,
  getModelBounds: () => modelBounds,
  getHorizonGroundY: () => getHorizonGroundY(),
  findSupportGroundY: (x, z, refY, baseH) => findSupportGroundY(x, z, refY, baseH),
  isPointOverViewport: (x, y) => isPointOverViewport(x, y),
  raycastSceneDropPoint: (x, y) => raycastSceneDropPoint(x, y),
  selectTarget: (obj) => selectTarget(obj),
  getSelectedObject: () => selectedObject,
  getTransformMode: () => state.transformMode,
  setTransformMode: (m) => setTransformMode(m),
  updateBoxHelper: () => updateBoxHelper(),
  markPreviewDirty: () => camPreviewGrid?.markDirty(),
  onTargetRemoved: (obj) => {
    camPreviewGrid?.onTargetRemoved?.(obj);
    animationTimeline?.onPolyforkRemoved?.(obj);
  },
  flash: (msg) => flash(msg),
  onStateChange: () => {
    storyboardPanel?.refreshPolyforkPlacedList?.();
    animationTimeline?.refreshSources?.();
  },
  onBeforeMutate: () => historyManager?.capture?.() || null,
  onAfterMutate: (label, beforeSnap) => historyManager?.record?.(label, beforeSnap),
});
historyManager = createHistoryManager({
  maxEntries: 50,
  captureSnapshot: captureSceneHistorySnapshot,
  applySnapshot: applySceneHistorySnapshot,
  onChange: syncUndoRedoUI,
});
syncUndoRedoUI();
let propDragPreview = null;
let sceneCollider = null;

function rebuildSceneCollider() {
  sceneCollider = createSceneCollisionWorld(THREE, modelRoot, modelBounds, {
    isNodeVisible,
  });
  return sceneCollider;
}

function invalidateAgentWalkGrid() {
  agentSystem.gridDirty = true;
  agentSystem.grid = null;
  agentSystem.gridModelRoot = null;
  _yrCache.clear();
}

function refreshAgentWalkGrid() {
  invalidateAgentWalkGrid();
  if (!agentSystem.items.length || !modelBounds || modelBounds.isEmpty() || !modelRoot) return;
  const firstFp = getCharacterFootprint(agentSystem.items[0]);
  const totalH = firstFp.totalH || getCharacterScaleHeight();
  agentSystem.grid = buildWalkGrid(modelBounds, totalH);
  agentSystem.gridModelRoot = modelRoot;
  agentSystem.gridDirty = false;
  for (const g of agentSystem.items) {
    const fp = getCharacterFootprint(g);
    if (sceneCollider) {
      sceneCollider.resolveCircleXZ(g.position, fp.radius, g.position.y, fp.totalH, { iterations: 3 });
    }
    const ai = g.userData.ai;
    if (ai && ai.mode === 'walk') {
      assignWalk(g);
    }
  }
}

function onSceneVisibilityChanged() {
  if (!sceneCollider) return;
  sceneCollider.refreshVisibility();
  refreshAgentWalkGrid();
}

function disposePropGroup(g) {
  if (!g) return;
  g.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) {
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      mats.forEach((m) => m.dispose());
    }
  });
}

function clearAgents({ keepGrid = false } = {}) {
  while (agentSystem.root.children.length) {
    const g = agentSystem.root.children.pop();
    disposePropGroup(g);
  }
  agentSystem.items.length = 0;
  if (!keepGrid) {
    agentSystem.grid = null;
    agentSystem.gridModelRoot = null;
    agentSystem.gridDirty = true;
  }
  agentSystem.t = 0;
}

const _ray = new THREE.Raycaster();
const _down = new THREE.Vector3(0, -1, 0);

/**
 * 行走采样范围：只用“地面/行走面”命名部件的包围盒，而不是整个模型的包围盒。
 * 远山、天空装饰把模型包围盒撑得很大时，固定格数的采样会被稀释到空地上，
 * 街道上反而采不到几个点，行人就没地方走。
 * 没有这类命名部件时（纯室内模型）退回模型包围盒。
 */
const WALK_SURFACE_RE = /^(ground|floor|street|road|plaza|path|sidewalk|lawn|grass|yard|quay|deck|platform|bridge|dock|pier|walkway|terrace|courtyard)/i;

function computeWalkBounds() {
  const b = new THREE.Box3();
  if (!modelRoot) return b;
  modelRoot.updateMatrixWorld(true);
  modelRoot.traverse((o) => {
    if (!o.isMesh) return;
    if (!WALK_SURFACE_RE.test(o.name || '')) return;
    if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    b.union(o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld));
  });
  return b;
}

/** 模型里是否存在命名行走面部件：有就按命名判定地面，没有才用纯几何判定 */
function hasNamedWalkSurfaces() {
  if (!modelRoot) return false;
  let found = false;
  modelRoot.traverse((o) => {
    if (found || !o.isMesh) return;
    if (WALK_SURFACE_RE.test(o.name || '')) found = true;
  });
  return found;
}

/**
 * 网格在世界坐标下的 Y 高度区间（three.js 是 Y-up，sculta 是 Z-up）。
 * 用于“头部空间”判定：斜屋面、栏杆这类薄而高的东西，用命中点高度判断会漏。
 */
const _yrCache = new Map();
function worldYRange(obj) {
  let r = _yrCache.get(obj.uuid);
  if (r) return r;
  if (!obj.geometry.boundingBox) obj.geometry.computeBoundingBox();
  const bb = obj.geometry.boundingBox.clone().applyMatrix4(obj.matrixWorld);
  r = [bb.min.y, bb.max.y];
  _yrCache.set(obj.uuid, r);
  return r;
}

/**
 * 判断某个水平位置能否站人：两段射线，室内户外通用。
 * ① 从头顶往下找脚下地表：优先取“命名行走面”网格（ground/floor/street/road/plaza/
 *    quay/deck/bridge/dock/pier…）。若模型完全没用这套命名约定，则退回“最近命中且
 *    高度在容差内”的几何判定。
 *    ——不能用“最近命中”直接当地面：房屋石基、岸顶压顶石这类高于街面的小构件
 *    会被误判成地面，人就站进了墙里。
 * ② 从模型顶上往下查该立柱是否被建筑/家具占据，天花与屋顶不算障碍。
 * 户外模型的最低点是地坪底面、行走面在其上方，单段射线会误判，故必须两段。
 */
function pointClear(x, z, grid) {
  if (grid.forceOpen) return true;
  const key = x.toFixed(2) + ',' + z.toFixed(2);
  const cached = grid.clearCache.get(key);
  if (cached !== undefined) return cached;

  _ray.ray.direction.copy(_down);
  _ray.near = 0;
  _ray.far = grid.height * 0.9 + 0.6;
  _ray.ray.origin.set(x, grid.floorY + grid.height * 0.9, z);
  const targets = grid.raycastMeshes || null;
  const low = targets
    ? (targets.length ? _ray.intersectObjects(targets, false) : [])
    : (modelRoot ? _ray.intersectObject(modelRoot, true) : []);
  if (!low.length) {
    grid.clearCache.set(key, false);
    return false;
  }
  const lowName = low[0].object.name || '';
  // 水面不可站：河/湖/渠即使低于地面也必须是障碍（桥面从上方命中时不算水）
  if (/^(water|river|canal|lake|pond|stream)/i.test(lowName)) {
    grid.clearCache.set(key, false);
    return false;
  }
  // 脚下地面：优先取“命名行走面”网格。模型完全没用这套命名约定时，
  // 退回“最近命中且高度在容差内”的几何判定。
  let groundHit = low[0];
  if (grid.namedSurfaces) {
    groundHit = low.find((h) => WALK_SURFACE_RE.test(h.object.name || '')) || null;
    if (!groundHit) {
      grid.clearCache.set(key, false);
      return false;
    }
  }
  const gy = groundHit.point.y;
  const groundName = groundHit.object.name || '';
  if (grid.namedSurfaces && gy > grid.floorY + grid.groundTol) {
    grid.clearCache.set(key, false);
    return false;   // 高于街面太多的“行走面”其实是屋顶/桥顶，不是落脚点
  }

  // 头部空间：地面之上、躯干高度范围内有实体就站不下。
  // 用该网格的世界包围盒高度区间判断，不用命中点高度——
  // 否则斜屋面、栏杆这类薄而高的东西会漏判成“没东西”。
  const stepTop = gy + 0.18;    // 齐脚高的台阶/路缘：能踩上去
  const bodyLo = gy + 0.18, bodyHi = gy + 1.75;
  let standY = gy;
  let blocked = false;
  for (const h of low) {
    if (h === groundHit) break;                 // 只看地面之上的东西
    const name = h.object.name || '';
    if (/^(ceiling|roof|top)/i.test(name)) continue;   // 天花/屋顶不算障碍
    const r = worldYRange(h.object);
    if (!r) continue;
    if (r[1] <= stepTop) {                     // 齐脚高：踩上去，不挡路
      if (r[1] > standY) standY = r[1];
      continue;
    }
    if (r[0] < bodyHi && r[1] > bodyLo) {       // 躯干高度有实体 → 站不下
      blocked = true;
      break;
    }
  }
  let ok = !blocked;
  // 额外做人物肩宽半径级水平碰撞检查：避免路点贴墙太近导致走路擦墙穿模
  if (ok && sceneCollider) {
    const checkR = grid.agentRadius || estimateCharacterRadius(grid.height);
    if (!sceneCollider.isCircleClear(x, z, checkR, standY, grid.height)) {
      ok = false;
    }
  }
  grid.clearCache.set(key, ok);
  if (ok) {
    grid.groundY.set(key, standY);
    grid.surface.set(key, groundName);
  }
  return ok;
}

/**
 * 街道连通性剪枝：如果模型里存在 street/road/plaza/path 命名的行走面，
 * 只保留与这些街道相连的可行走节点。这样建筑背后的封闭小院、山后空地
 * 不会成为与街道隔绝的“孤岛”，人被随机投进去会走不出去。
 * 没有街道命名的模型（室内）不做任何删减。
 */
function pruneWalkComponents(grid) {
  const N = grid.nodes.length;
  const seen = new Uint8Array(N);
  const comps = [];
  for (let s = 0; s < N; s++) {
    if (!grid.nodes[s].walkable || seen[s]) continue;
    const q = [s];
    seen[s] = 1;
    const comp = [];
    while (q.length) {
      const id = q.pop();
      comp.push(id);
      const n = grid.nodes[id];
      const neigh = [];
      if (n.ix > 0) neigh.push(id - grid.nz);
      if (n.ix < grid.nx - 1) neigh.push(id + grid.nz);
      if (n.iz > 0) neigh.push(id - 1);
      if (n.iz < grid.nz - 1) neigh.push(id + 1);
      for (const ni of neigh) {
        if (ni < 0 || ni >= N || seen[ni] || !grid.nodes[ni].walkable) continue;
        seen[ni] = 1;
        q.push(ni);
      }
    }
    comps.push(comp);
  }
  const anchorRe = /^(street|road|plaza|path|sidewalk)/i;
  const walkRe = /^(street|road|plaza|path|sidewalk|bridge|dock|pier|quay|deck|platform)/i;
  const anchored = comps.filter((comp) => comp.some((id) => {
    const n = grid.nodes[id];
    return anchorRe.test(grid.surface.get(n.x.toFixed(2) + ',' + n.z.toFixed(2)) || '');
  }));
  if (!anchored.length) return;
  // 只保留与街道同属一个连通片的节点：其中命名行走面（街/路/桥/码头）全留，
  // 再向外放宽两格，收编街口、桥头坡道这类“未命名但属于街道过渡”的地面节点；
  // 建筑背后的封闭小院与远处基座空地既不在锚定连通片里、也离街道超过两格，全部不参与随机投点。
  const keep = new Uint8Array(N);
  const surfOf = (n) => grid.surface.get(n.x.toFixed(2) + ',' + n.z.toFixed(2)) || '';
  for (const comp of anchored) {
    for (const id of comp) if (walkRe.test(surfOf(grid.nodes[id]))) keep[id] = 1;
  }
  // 外扩按“米数”而不是“格数”：格距随模型尺寸变化，两格在大小镇上含义完全不同
  const dilate = Math.max(1, Math.round(2.5 / Math.max(0.2, grid.cell)));
  for (let pass = 0; pass < dilate; pass++) {
    const add = [];
    for (let id = 0; id < N; id++) {
      if (keep[id] || !grid.nodes[id].walkable) continue;
      const n = grid.nodes[id];
      const nb = [];
      if (n.ix > 0) nb.push(id - grid.nz);
      if (n.ix < grid.nx - 1) nb.push(id + grid.nz);
      if (n.iz > 0) nb.push(id - 1);
      if (n.iz < grid.nz - 1) nb.push(id + 1);
      if (nb.some((ni) => keep[ni])) add.push(id);
    }
    if (!add.length) break;
    add.forEach((id) => { keep[id] = 1; });
  }
  grid.nodes.forEach((n, id) => {
    if (n.walkable && !keep[id]) n.walkable = false;
  });
}

/** 按模型包围盒自动铺网格；不读任何模型专用坐标 */
function buildWalkGrid(bounds, height) {
  const size = new THREE.Vector3();
  bounds.getSize(size);
  // 采样框：优先用“行走面”命名部件的包围盒，远山、天空等撑大的空白区域不参与采样；
  // 没有这类部件时（纯室内模型）退回模型包围盒。
  const wb = computeWalkBounds();
  const sb = wb.isEmpty() ? bounds : wb;
  const sSize = new THREE.Vector3();
  sb.getSize(sSize);
  const minSpan = Math.max(0.01, Math.min(sSize.x, sSize.z));
  const inset = Math.min(Math.max(height * 0.3, minSpan * 0.06), minSpan * 0.25);
  const cell = THREE.MathUtils.clamp(Math.max(sSize.x, sSize.z) / 30, 0.28, 0.65);
  const innerX = Math.max(0.1, sSize.x - 2 * inset);
  const innerZ = Math.max(0.1, sSize.z - 2 * inset);
  const nx = Math.round(THREE.MathUtils.clamp(innerX / cell, 6, 36));
  const nz = Math.round(THREE.MathUtils.clamp(innerZ / cell, 6, 36));
  const raycastMeshes = [];
  if (modelRoot) {
    modelRoot.updateMatrixWorld(true);
    modelRoot.traverse((o) => {
      if (o.isMesh && isNodeVisible(o)) raycastMeshes.push(o);
    });
  }
  const grid = {
    nx, nz, cell,
    floorY: bounds.min.y + 0.02,
    topY: bounds.max.y,
    groundTol: Math.max(0.12, height * 0.2),
    height,
    agentRadius: estimateCharacterRadius(height),
    stepX: innerX / (nx - 1),
    stepZ: innerZ / (nz - 1),
    idealDist: THREE.MathUtils.clamp(Math.max(size.x, size.z) * 0.35, 1.4, 4.2),
    clearCache: new Map(),
    edgeCache: new Map(),
    groundY: new Map(),
    surface: new Map(),
    raycastMeshes,
    walkableNodes: [],
    namedSurfaces: hasNamedWalkSurfaces(),
    forceOpen: false,
    nodes: [],
  };
  const originX = sb.min.x + inset;
  const originZ = sb.min.z + inset;
  // 先用命名约定标定行走面高度：只看 ground/floor/street/road/plaza 等地面层，
  // 忽略屋顶/建筑/树/山，避免河床、地下基座或远山把 floorY 拉偏。
  const groundRe = /^(ground|floor|street|road|plaza|path|lawn|grass|yard|sidewalk|quay|deck|platform)/i;
  const cand = [];
  if (raycastMeshes.length && grid.namedSurfaces) {
    const rayTop = grid.topY + 1;
    // 隔点采样标定主地面高度，将首轮射线量降为 1/4，同时保证统计精度
    const step = nx * nz > 400 ? 2 : 1;
    for (let ix = 0; ix < nx; ix += step) {
      for (let iz = 0; iz < nz; iz += step) {
        const x = originX + ix * grid.stepX;
        const z = originZ + iz * grid.stepZ;
        _ray.ray.origin.set(x, rayTop, z);
        _ray.ray.direction.copy(_down);
        _ray.near = 0;
        _ray.far = rayTop - bounds.min.y + 2;
        const hits = _ray.intersectObjects(raycastMeshes, false);
        const gh = hits.find((h) => groundRe.test(h.object.name || ''));
        if (gh) cand.push(gh.point.y);
      }
    }
    if (cand.length >= 3) {
      // 同高地面成片出现才算“行走面”：取出现次数够多的最高一档（如街道 0.10 高于基座 0.0）
      const bins = new Map();
      for (const h of cand) {
        const k = Math.round(h * 50) / 50;
        bins.set(k, (bins.get(k) || 0) + 1);
      }
      const need = Math.max(3, Math.floor(nx * nz * 0.03));
      const frequent = [...bins.entries()].filter(([, n]) => n >= need).sort((a, b) => b[0] - a[0]);
      if (frequent.length) grid.floorY = frequent[0][0];
    }
  }
  for (let ix = 0; ix < nx; ix++) {
    for (let iz = 0; iz < nz; iz++) {
      const x = originX + ix * grid.stepX;
      const z = originZ + iz * grid.stepZ;
      const node = { id: ix * nz + iz, ix, iz, x, z, walkable: pointClear(x, z, grid) };
      // 记录该点实际地面高度：街面 0.10 与地坪 0.0 有落差，
      // 行人贴着各自脚下的面走，不会整体悬空或陷进地里
      node.groundY = grid.groundY.get(x.toFixed(2) + ',' + z.toFixed(2)) ?? grid.floorY;
      grid.nodes.push(node);
    }
  }
  // 模型没有地面层命名时保留兜底：用采样到的地表高度中位数校正一次
  if (!cand.length) {
    const groundHeights = [...grid.groundY.values()].sort((a, b) => a - b);
    if (groundHeights.length > 3) {
      const median = groundHeights[Math.floor(groundHeights.length / 2)];
      if (Math.abs(median - grid.floorY) > 0.02) {
        grid.floorY = median;
        grid.clearCache.clear();
        grid.groundY.clear();
        grid.nodes.forEach((n) => {
          n.walkable = pointClear(n.x, n.z, grid);
          n.groundY = grid.groundY.get(n.x.toFixed(2) + ',' + n.z.toFixed(2)) ?? grid.floorY;
        });
      }
    }
  }
  if (!grid.forceOpen) pruneWalkComponents(grid);
  // 模型没有地板或过于拥挤时退化为全开网格，但仍受实时场景三角形碰撞体约束
  if (grid.nodes.filter((n) => n.walkable).length < 3) {
    grid.forceOpen = true;
    grid.clearCache.clear();
    grid.nodes.forEach((n) => { n.walkable = true; });
  }
  grid.walkableNodes = grid.nodes.filter((n) => n.walkable);
  grid.isClear = (a, b, radius = grid.agentRadius, footY = grid.floorY) => {
    const steps = Math.max(3, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / (grid.cell * 0.25)));
    const edgeKey = `${a.x.toFixed(1)},${a.z.toFixed(1)}>${b.x.toFixed(1)},${b.z.toFixed(1)}`;
    let sceneClear = grid.edgeCache.get(edgeKey);
    if (sceneClear === undefined) {
      sceneClear = true;
      for (let s = 1; s < steps; s++) {
        const u = s / steps;
        const px = a.x + (b.x - a.x) * u;
        const pz = a.z + (b.z - a.z) * u;
        if (!pointClear(px, pz, grid)) {
          sceneClear = false;
          break;
        }
      }
      grid.edgeCache.set(edgeKey, sceneClear);
    }
    if (!sceneClear) return false;
    if (propSystem.items.length) {
      for (let s = 1; s < steps; s++) {
        const u = s / steps;
        const px = a.x + (b.x - a.x) * u;
        const pz = a.z + (b.z - a.z) * u;
        if (isBlockedByCharacters(px, pz, radius, footY, footY + grid.height, propSystem.items, null, 0.05)) {
          return false;
        }
      }
    }
    return true;
  };
  return grid;
}

function isNodeClearOfProps(node, radius, charH) {
  if (!propSystem.items.length) return true;
  const footY = node.groundY ?? 0;
  return !isBlockedByCharacters(node.x, node.z, radius, footY, footY + charH, propSystem.items, null, 0.06);
}

function nearestNode(grid, x, z, radius = grid.agentRadius, charH = grid.height) {
  let best = null, bd = Infinity;
  let fallback = null, fbd = Infinity;
  for (const n of grid.nodes) {
    if (!n.walkable) continue;
    const d = (n.x - x) ** 2 + (n.z - z) ** 2;
    if (d < fbd) { fbd = d; fallback = n; }
    if (d < bd && isNodeClearOfProps(n, radius, charH)) { bd = d; best = n; }
  }
  return best || fallback;
}

/** 四邻域 A*，返回从当前节点到目标节点的折线（动态绕行单人模型） */
function findPath(grid, start, goal, radius = grid.agentRadius, charH = grid.height) {
  if (!start || !goal || start.id === goal.id) return null;
  const N = grid.nodes.length;
  const gScore = new Float64Array(N).fill(Infinity);
  const fScore = new Float64Array(N).fill(Infinity);
  const came = new Int32Array(N).fill(-1);
  const closed = new Uint8Array(N);
  const inOpen = new Uint8Array(N);
  const open = [start.id];
  inOpen[start.id] = 1;
  gScore[start.id] = 0;
  fScore[start.id] = Math.hypot(start.x - goal.x, start.z - goal.z);
  const maxExpansions = Math.max(200, Math.min(800, N));
  let expansions = 0;
  while (open.length && expansions < maxExpansions) {
    expansions++;
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (fScore[open[i]] < fScore[open[bi]]) bi = i;
    const cur = open.splice(bi, 1)[0];
    inOpen[cur] = 0;
    if (cur === goal.id) {
      const path = [];
      let k = cur;
      while (k !== -1) {
        const n = grid.nodes[k];
        path.push({ x: n.x, z: n.z, groundY: n.groundY });
        k = came[k];
      }
      return path.reverse();
    }
    closed[cur] = 1;
    const n = grid.nodes[cur];
    const neigh = [];
    if (n.ix > 0) neigh.push(n.id - grid.nz);
    if (n.ix < grid.nx - 1) neigh.push(n.id + grid.nz);
    if (n.iz > 0) neigh.push(n.id - 1);
    if (n.iz < grid.nz - 1) neigh.push(n.id + 1);
    for (const ni of neigh) {
      if (ni < 0 || ni >= N || closed[ni] || !grid.nodes[ni].walkable) continue;
      const m = grid.nodes[ni];
      if (ni !== goal.id && !isNodeClearOfProps(m, radius, charH)) continue;
      // 连线检测：优先命中 edgeCache，动态绕行已放置的单人模型
      if (!grid.isClear(n, m, radius, m.groundY ?? grid.floorY)) continue;
      const tentative = gScore[cur] + Math.hypot(m.x - n.x, m.z - n.z);
      if (tentative >= gScore[ni]) continue;
      came[ni] = cur;
      gScore[ni] = tentative;
      fScore[ni] = tentative + Math.hypot(m.x - goal.x, m.z - goal.z);
      if (!inOpen[ni]) {
        inOpen[ni] = 1;
        open.push(ni);
      }
    }
  }
  return null;
}

/** 视线可达就合并中间格点，避免走出机械的锯齿 */
function simplifyPath(grid, path, radius = grid.agentRadius) {
  if (path.length <= 2) return path;
  const out = [];
  let i = 0;
  while (i < path.length - 1) {
    let j = path.length - 1;
    while (j > i + 1 && !grid.isClear(path[i], path[j], radius, path[i].groundY ?? grid.floorY)) j--;
    out.push(path[i]);
    i = j;
  }
  out.push(path[path.length - 1]);
  return out;
}

/** 目的地偏好：中远距离，避开已有的人、独立单人模型和其他人的目的地 */
function pickDestination(grid, self, items) {
  const selfFp = getCharacterFootprint(self);
  const pool = grid.walkableNodes?.length ? grid.walkableNodes : grid.nodes;
  let best = null, bestScore = -Infinity;
  for (let k = 0; k < 28; k++) {
    const n = pool[(Math.random() * pool.length) | 0];
    if (!n || !n.walkable) continue;
    if (!isNodeClearOfProps(n, selfFp.radius, selfFp.totalH)) continue;
    const d = Math.hypot(n.x - self.position.x, n.z - self.position.z);
    if (d < grid.cell * 1.6) continue;
    let score = -Math.abs(d - grid.idealDist);
    for (const o of items) {
      if (o === self) continue;
      const oFp = getCharacterFootprint(o);
      const minSep = selfFp.radius + oFp.radius + 0.25;
      const od = Math.hypot(n.x - o.position.x, n.z - o.position.z);
      if (od < minSep) score -= (minSep - od) * 8;
      const otherAi = o.userData.ai;
      if (otherAi?.target) {
        const td = Math.hypot(n.x - otherAi.target.x, n.z - otherAi.target.z);
        if (td < minSep) score -= (minSep - td) * 4;
      }
    }
    if (score > bestScore) { bestScore = score; best = n; }
  }
  return best;
}

function pickStartNode(grid, placed, selfRadius = 0.26, selfH = 1.6) {
  let best = null, bestScore = -Infinity;
  for (let k = 0; k < 36; k++) {
    const n = grid.nodes[(Math.random() * grid.nodes.length) | 0];
    if (!n.walkable) continue;
    const ny = n.groundY ?? grid.floorY;
    if (propSystem.items.length && isBlockedByCharacters(n.x, n.z, selfRadius, ny, ny + selfH, propSystem.items, null, 0.14)) {
      continue;
    }
    if (sceneCollider && !sceneCollider.isCircleClear(n.x, n.z, selfRadius, ny, selfH)) {
      continue;
    }
    let score = Math.random() * 0.4;
    for (const o of placed) {
      const oFp = getCharacterFootprint(o);
      const minSep = selfRadius + oFp.radius + 0.25;
      const d = Math.hypot(n.x - o.position.x, n.z - o.position.z);
      if (d < minSep) score -= (minSep - d) * 6;
    }
    if (score > bestScore) { bestScore = score; best = n; }
  }
  return best || grid.nodes.find((n) => n.walkable && isNodeClearOfProps(n, selfRadius, selfH)) || grid.nodes.find((n) => n.walkable) || grid.nodes[0];
}

function assignWalk(g, forcedDest = null, { syncGroup = true } = {}) {
  const ai = g.userData.ai;
  const grid = agentSystem.grid;
  if (!grid) return false;
  const fp = getCharacterFootprint(g);
  const dest = forcedDest || pickDestination(grid, g, agentSystem.items);
  if (!dest) { ai.mode = 'idle'; ai.timer = 0.8; return false; }
  const start = nearestNode(grid, g.position.x, g.position.z, fp.radius, fp.totalH);
  const raw = findPath(grid, start, dest, fp.radius, fp.totalH);
  if (!raw || raw.length < 2) { ai.mode = 'idle'; ai.timer = 1; return false; }
  const path = simplifyPath(grid, raw, fp.radius);
  if (path.length < 2) { ai.mode = 'idle'; ai.timer = 1; return false; }
  ai.path = path;
  ai.idx = 1;
  ai.target = { x: dest.x, z: dest.z };
  ai.mode = 'walk';
  ai.stuckTimer = 0;
  ai.stuckStrikes = 0;
  ai.anchorX = g.position.x;
  ai.anchorZ = g.position.z;

  // 若是结伴领队，引导同伴结队走向同一目标附近
  if (syncGroup && ai.isLeader && ai.groupId >= 0) {
    const members = agentSystem.items.filter((m) => m !== g && m.userData?.ai?.groupId === ai.groupId);
    const dirX = dest.x - g.position.x;
    const dirZ = dest.z - g.position.z;
    const len = Math.hypot(dirX, dirZ) || 1;
    const rightX = -dirZ / len;
    const rightZ = dirX / len;
    members.forEach((m, idx) => {
      const side = idx % 2 === 0 ? 1 : -1;
      const rank = Math.floor(idx / 2) + 1;
      const tx = dest.x + rightX * side * (0.58 + rank * 0.14) - (dirX / len) * (rank * 0.42);
      const tz = dest.z + rightZ * side * (0.58 + rank * 0.14) - (dirZ / len) * (rank * 0.42);
      const mFp = getCharacterFootprint(m);
      const mDest = nearestNode(grid, tx, tz, mFp.radius, mFp.totalH);
      if (mDest) {
        m.userData.ai.speed = ai.speed * THREE.MathUtils.randFloat(0.95, 1.04);
        assignWalk(m, mDest, { syncGroup: false });
      }
    });
  }
  return true;
}

function computeCharacterTraits(role = 'male', height = 'standard', build = 'standard') {
  const r = (role === 'female' || role === 'child' || role === 'elder') ? role : 'male';
  const h = (height === 'tall' || height === 'short') ? height : 'standard';
  const b = (build === 'heavy' || build === 'slim') ? build : 'standard';

  const roleHeightScale = r === 'child' ? 0.66 : (r === 'female' ? 0.93 : (r === 'elder' ? 0.91 : 1.0));
  const heightScale = h === 'tall' ? 1.12 : (h === 'short' ? 0.88 : 1.0);

  const roleWidthScale = r === 'child' ? 0.80 : (r === 'female' ? 0.86 : (r === 'elder' ? 0.95 : 1.02));
  const roleDepthScale = r === 'child' ? 0.84 : (r === 'female' ? 0.90 : (r === 'elder' ? 1.04 : 1.0));
  const buildWidthScale = b === 'heavy' ? 1.34 : (b === 'slim' ? 0.78 : 1.0);
  const buildDepthScale = b === 'heavy' ? 1.38 : (b === 'slim' ? 0.76 : 1.0);

  const widthScale = roleWidthScale * buildWidthScale;
  const depthScale = roleDepthScale * buildDepthScale;

  let headScale = r === 'child' ? 1.24 : (r === 'female' ? 0.95 : (r === 'elder' ? 1.03 : 1.0));
  if (h === 'tall') headScale *= 0.95;
  if (h === 'short') headScale *= 1.05;
  if (b === 'heavy') headScale *= 1.05;
  if (b === 'slim') headScale *= 0.97;

  return {
    role: r,
    height: h,
    build: b,
    totalHeightScale: roleHeightScale * heightScale,
    widthScale,
    depthScale,
    headScale,
  };
}

function createAgentMesh(style, totalH, bodyH, headR, colorIndex, options = {}) {
  const baseColor = options.colorHex || AGENT_COLORS[colorIndex % AGENT_COLORS.length];
  const traits = computeCharacterTraits(options.role, options.height, options.build);
  const { role, build, widthScale, depthScale, headScale } = traits;

  const attachTraitsMeta = (group) => {
    group.userData.agentTotalH = totalH;
    group.userData.traitWidthScale = widthScale;
    group.userData.traitDepthScale = depthScale;
    return group;
  };

  if (style === 'doll') {
    return attachTraitsMeta(createArticulatedDollMesh(THREE, totalH, traits, {
      colorHex: baseColor,
    }));
  }

  const g = new THREE.Group();

  if (style === 'mannequin') {
    // 样式 1：简约雕塑人偶（支持男/女/儿童轮廓及胖瘦比例）
    const clayMat = new THREE.MeshStandardMaterial({ color: baseColor, roughness: 0.56, metalness: 0.04 });
    const eyeMat = new THREE.MeshStandardMaterial({ color: 0x2b313a, roughness: 0.35, metalness: 0.1 });

    const adjHeadR = totalH * 0.088 * headScale;
    const headHeight = adjHeadR * 2 * 1.15;
    const neckGap = totalH * 0.018;
    const torsoTopY = Math.max(totalH * 0.52, totalH - headHeight - neckGap);

    let ptsRaw;
    if (role === 'female') {
      // 女性轮廓：较窄肩线、明显收腰、柔和臀部线条
      ptsRaw = [
        [0.000, 0.000],
        [0.086, 0.005],
        [0.118, 0.040],
        [0.132, 0.180],
        [0.150, 0.350],
        [0.104, 0.550],
        [0.098, 0.650],
        [0.120, 0.760],
        [0.162, 0.875],
        [0.164, 0.935],
        [0.120, 0.985],
        [0.000, 1.000],
      ];
    } else if (role === 'child') {
      // 儿童轮廓：圆润直筒躯干，肩胯平缓
      ptsRaw = [
        [0.000, 0.000],
        [0.092, 0.005],
        [0.122, 0.045],
        [0.136, 0.220],
        [0.142, 0.420],
        [0.138, 0.600],
        [0.140, 0.760],
        [0.160, 0.880],
        [0.158, 0.940],
        [0.118, 0.985],
        [0.000, 1.000],
      ];
    } else {
      // 男性轮廓：宽阔肩背，稳重腰胯
      ptsRaw = [
        [0.000, 0.000],
        [0.095, 0.005],
        [0.128, 0.040],
        [0.138, 0.180],
        [0.145, 0.360],
        [0.128, 0.540],
        [0.116, 0.650],
        [0.135, 0.760],
        [0.195, 0.880],
        [0.198, 0.940],
        [0.145, 0.985],
        [0.000, 1.000],
      ];
    }

    const pts = ptsRaw.map(([r, y]) => {
      let rMul = 1.0;
      if (build === 'heavy' && y >= 0.28 && y <= 0.78) {
        // 偏胖在中段腹部更圆润饱满
        rMul = 1.12;
      } else if (build === 'slim' && y >= 0.25 && y <= 0.82) {
        rMul = 0.92;
      }
      return new THREE.Vector2(r * totalH * 0.85 * rMul, y * torsoTopY);
    });

    const bodyGeo = new THREE.LatheGeometry(pts, 24);
    bodyGeo.scale(widthScale, 1.0, 0.62 * depthScale);
    bodyGeo.computeVertexNormals();
    const body = new THREE.Mesh(bodyGeo, clayMat);
    body.castShadow = true;
    g.add(body);

    const headGroup = new THREE.Group();
    headGroup.position.set(0, torsoTopY + neckGap + headHeight * 0.5, 0);
    const headGeo = new THREE.SphereGeometry(adjHeadR, 18, 14);
    const headWScale = build === 'heavy' ? 0.92 : 0.86;
    headGeo.scale(headWScale, 1.15, 0.92);
    const head = new THREE.Mesh(headGeo, clayMat);
    head.castShadow = true;
    headGroup.add(head);

    const eyeGeo = new THREE.SphereGeometry(adjHeadR * 0.12, 8, 8);
    for (const sx of [-1, 1]) {
      const eye = new THREE.Mesh(eyeGeo, eyeMat);
      eye.position.set(sx * adjHeadR * 0.32, -adjHeadR * 0.05, adjHeadR * 0.86);
      headGroup.add(eye);
    }
    g.add(headGroup);
    return attachTraitsMeta(g);
  }

  if (style === 'robot') {
    // 样式 2：关节机器人（支持四肢/头部关节摆姿，外层 posePivot 自动贴地补偿）
    const h = totalH;
    const primaryColor = new THREE.Color(baseColor);
    const secondaryColor = primaryColor.clone().lerp(new THREE.Color(0xf2f3f8), 0.52);
    const visorColor = primaryColor.clone().multiplyScalar(0.38);
    const matPrimary = new THREE.MeshStandardMaterial({ color: primaryColor, roughness: 0.28, metalness: 0.08 });
    const matSecondary = new THREE.MeshStandardMaterial({ color: secondaryColor, roughness: 0.28, metalness: 0.06 });
    const matHead = new THREE.MeshStandardMaterial({ color: 0xf2f3f8, roughness: 0.22, metalness: 0.05 });
    const matVisor = new THREE.MeshStandardMaterial({ color: visorColor, roughness: 0.2, metalness: 0.15, side: THREE.DoubleSide });

    const posePivot = new THREE.Group();
    posePivot.name = 'robot_pose_pivot';
    g.add(posePivot);

    const robotHeadR = h * 0.095 * headScale;
    const headGap = h * 0.015;
    const legRatio = role === 'child' ? 0.39 : 0.45;
    const hipY = h * legRatio;
    const thighL = hipY * 0.51;
    const shinL = hipY - thighL;
    const limbThickness = Math.max(0.75, (widthScale + depthScale) * 0.5);
    const legW = h * 0.074 * limbThickness;
    const legD = h * 0.074 * limbThickness;
    const legX = h * 0.068 * (role === 'female' ? 0.92 : widthScale * 0.92);
    const rad = h * 0.012;

    const makeLeg = (sx) => {
      const side = sx < 0 ? 'left' : 'right';
      const hip = new THREE.Group();
      hip.position.set(sx * legX, hipY, 0);
      const thigh = new THREE.Mesh(new RoundedBoxGeometry(legW, thighL, legD, 2, rad), matPrimary);
      thigh.position.y = -thighL / 2;
      thigh.castShadow = true;
      thigh.userData.robotJointKey = `${side}Hip`;
      hip.add(thigh);

      const knee = new THREE.Group();
      knee.position.set(0, -thighL, 0);
      const shin = new THREE.Mesh(new RoundedBoxGeometry(legW * 0.96, shinL, legD * 0.96, 2, rad), matSecondary);
      shin.position.y = -shinL / 2;
      shin.castShadow = true;
      shin.userData.robotJointKey = `${side}Knee`;
      knee.add(shin);
      hip.add(knee);
      posePivot.add(hip);
      return { hip, knee };
    };
    const leftLeg = makeLeg(-1);
    const rightLeg = makeLeg(1);

    const torsoH = Math.max(h * 0.22, h - hipY - robotHeadR * 2 - headGap);
    const torsoW = h * 0.215 * widthScale;
    const torsoD = h * 0.125 * depthScale;
    const torso = new THREE.Mesh(new RoundedBoxGeometry(torsoW, torsoH, torsoD, 2, h * 0.016), matPrimary);
    torso.position.set(0, hipY + torsoH / 2, 0);
    torso.castShadow = true;
    posePivot.add(torso);

    const chestPlate = new THREE.Mesh(new THREE.BoxGeometry(torsoW * 0.56, torsoH * 0.22, h * 0.01), matVisor);
    chestPlate.position.set(0, hipY + torsoH * 0.65, torsoD / 2 + h * 0.001);
    posePivot.add(chestPlate);

    const armW = h * 0.058 * limbThickness;
    const upperArmL = torsoH * 0.51;
    const forearmL = torsoH * 0.48;
    const shoulderX = torsoW / 2 + armW * 0.6;
    const shoulderY = hipY + torsoH - h * 0.035;

    const makeArm = (sx) => {
      const side = sx < 0 ? 'left' : 'right';
      const shoulder = new THREE.Group();
      shoulder.position.set(sx * shoulderX, shoulderY, 0);
      const upper = new THREE.Mesh(new RoundedBoxGeometry(armW, upperArmL, armW, 2, rad), matSecondary);
      upper.position.y = -upperArmL / 2;
      upper.castShadow = true;
      upper.userData.robotJointKey = `${side}Shoulder`;
      shoulder.add(upper);

      const elbow = new THREE.Group();
      elbow.position.set(0, -upperArmL, 0);
      const fore = new THREE.Mesh(new RoundedBoxGeometry(armW * 0.94, forearmL, armW * 0.94, 2, rad), matSecondary);
      fore.position.y = -forearmL / 2;
      fore.castShadow = true;
      fore.userData.robotJointKey = `${side}Elbow`;
      elbow.add(fore);
      shoulder.add(elbow);
      posePivot.add(shoulder);
      return { shoulder, elbow };
    };
    const leftArm = makeArm(-1);
    const rightArm = makeArm(1);

    const headGroup = new THREE.Group();
    headGroup.position.set(0, hipY + torsoH + robotHeadR + headGap, 0);
    const head = new THREE.Mesh(new THREE.SphereGeometry(robotHeadR, 18, 14), matHead);
    head.castShadow = true;
    head.userData.robotJointKey = 'head';
    headGroup.add(head);

    const visor = new THREE.Mesh(
      new THREE.CylinderGeometry(robotHeadR * 1.015, robotHeadR * 1.015, robotHeadR * 0.36, 18, 1, true, -Math.PI * 0.30, Math.PI * 0.60),
      matVisor
    );
    visor.position.y = -robotHeadR * 0.05;
    visor.userData.robotJointKey = 'head';
    headGroup.add(visor);
    posePivot.add(headGroup);

    g.userData.posePivot = posePivot;
    g.userData.jointPose = {};
    g.userData.rig = {
      head: headGroup,
      leftHip: leftLeg.hip, rightHip: rightLeg.hip,
      leftKnee: leftLeg.knee, rightKnee: rightLeg.knee,
      leftShoulder: leftArm.shoulder, rightShoulder: rightArm.shoulder,
      leftElbow: leftArm.elbow, rightElbow: rightArm.elbow,
    };
    return attachTraitsMeta(g);
  }

  // 默认样式：长方体身体 + 球头，跟随男/女/儿童及高矮胖瘦调整
  const adjHeadR = headR * headScale;
  const adjBodyH = Math.max(totalH * 0.55, totalH - 2 * adjHeadR);
  const bodyW = totalH * 0.17 * widthScale;
  const bodyD = totalH * 0.12 * depthScale;
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(bodyW, adjBodyH, bodyD),
    new THREE.MeshStandardMaterial({ color: baseColor, roughness: 0.75 })
  );
  body.position.y = adjBodyH / 2;
  body.castShadow = true;
  g.add(body);
  const head = new THREE.Mesh(
    new THREE.SphereGeometry(adjHeadR, 14, 10),
    new THREE.MeshStandardMaterial({ color: 0xe8c9a8, roughness: 0.8 })
  );
  head.position.y = adjBodyH + adjHeadR;
  head.castShadow = true;
  g.add(head);
  return attachTraitsMeta(g);
}

function relaxAgentRig(rig, dt) {
  if (!rig) return;
  const k = Math.min(1, dt * 8);
  rig.leftHip.rotation.x += (0 - rig.leftHip.rotation.x) * k;
  rig.rightHip.rotation.x += (0 - rig.rightHip.rotation.x) * k;
  rig.leftKnee.rotation.x += (0 - rig.leftKnee.rotation.x) * k;
  rig.rightKnee.rotation.x += (0 - rig.rightKnee.rotation.x) * k;
  rig.leftShoulder.rotation.x += (0 - rig.leftShoulder.rotation.x) * k;
  rig.rightShoulder.rotation.x += (0 - rig.rightShoulder.rotation.x) * k;
  rig.leftElbow.rotation.x += (-0.12 - rig.leftElbow.rotation.x) * k;
  rig.rightElbow.rotation.x += (-0.12 - rig.rightElbow.rotation.x) * k;
  if (rig.chest) {
    rig.chest.rotation.x += (0 - rig.chest.rotation.x) * k;
    rig.chest.rotation.y += (0 - rig.chest.rotation.y) * k;
    rig.chest.rotation.z += (0 - rig.chest.rotation.z) * k;
  }
  if (rig.waist) {
    rig.waist.rotation.x += (0 - rig.waist.rotation.x) * k;
    rig.waist.rotation.y += (0 - rig.waist.rotation.y) * k;
    rig.waist.rotation.z += (0 - rig.waist.rotation.z) * k;
  }
  if (rig.leftAnkle) rig.leftAnkle.rotation.x += (0 - rig.leftAnkle.rotation.x) * k;
  if (rig.rightAnkle) rig.rightAnkle.rotation.x += (0 - rig.rightAnkle.rotation.x) * k;
}

function separateAgentsFromAllProps() {
  if (!agentSystem.items.length || !propSystem.items.length) return;
  for (const g of agentSystem.items) {
    const fp = getCharacterFootprint(g);
    const adj = resolveCharacterPlacement(g.position, fp.radius, fp.totalH, {
      sceneCollider,
      otherCharacters: propSystem.items,
      pad: 0.06,
      iterations: 3,
    });
    if (adj && g.userData.ai?.mode === 'walk') {
      assignWalk(g);
    }
  }
}

function separateAgentsFromProp(prop) {
  if (!prop || !agentSystem.items.length) return;
  const pFp = getCharacterFootprint(prop);
  for (const g of agentSystem.items) {
    const aFp = getCharacterFootprint(g);
    if (!verticalBandsOverlap(aFp.minY, aFp.maxY, pFp.minY, pFp.maxY)) continue;
    const minDist = aFp.radius + pFp.radius + 0.07;
    const dx = g.position.x - pFp.x;
    const dz = g.position.z - pFp.z;
    if (dx * dx + dz * dz < minDist * minDist) {
      resolveCharacterPlacement(g.position, aFp.radius, aFp.totalH, {
        sceneCollider,
        otherCharacters: propSystem.items,
        pad: 0.07,
        iterations: 3,
      });
      if (g.userData.ai?.mode === 'walk') {
        assignWalk(g);
      }
    }
  }
}

function resolvePropPlacementCollision(prop) {
  if (!prop) return false;
  const fp = getCharacterFootprint(prop);
  return resolveCharacterPlacement(prop.position, fp.radius, fp.totalH, {
    sceneCollider,
    otherCharacters: propSystem.items,
    excludeObj: prop,
    pad: 0.04,
    iterations: 4,
  });
}

function buildAgents(n, { forceGridRebuild = false } = {}) {
  if (selectedObject?.userData?.isWalkingAgent) {
    selectTarget(null);
  }
  const canReuseGrid = Boolean(
    !forceGridRebuild
    && !agentSystem.gridDirty
    && agentSystem.grid
    && agentSystem.gridModelRoot === modelRoot
  );
  clearAgents({ keepGrid: canReuseGrid });
  camPreviewGrid?.onTargetRemoved?.();
  const toggle = $('chkAgents');
  const enabled = !toggle || toggle.checked;
  n = enabled ? Math.max(0, Math.min(24, n | 0)) : 0;
  if (enabled && n > 0) lastAgentCount = n;
  if ($('agentN')) { $('agentN').value = n; $('agentNOut').textContent = n; }
  if ($('agentCount')) $('agentCount').textContent = n;
  syncAgentPrefsUI(n);
  if (!n || !modelBounds || modelBounds.isEmpty() || !modelRoot) return;

  if (!sceneCollider) rebuildSceneCollider();

  const s = new THREE.Vector3();
  modelBounds.getSize(s);
  const baseTotalH = Math.max(0.5, Math.min(s.y * 0.5, 1.8));
  let grid = canReuseGrid ? agentSystem.grid : null;
  if (!grid) {
    grid = buildWalkGrid(modelBounds, baseTotalH);
    agentSystem.grid = grid;
    agentSystem.gridModelRoot = modelRoot;
    agentSystem.gridDirty = false;
  }
  agentSystem.baseSpeed = THREE.MathUtils.clamp(Math.max(s.x, s.z) * 0.085, 0.35, 0.95);
  const cx = (modelBounds.min.x + modelBounds.max.x) / 2;
  const cz = (modelBounds.min.z + modelBounds.max.z) / 2;
  const style = $('agentStyle')?.value || agentPrefs.style || state.agentStyle || 'default';
  state.agentStyle = style;
  agentPrefs.style = style;

  const roster = planAgentRoster(n, agentPrefs);
  const groupLeaderMap = new Map();
  const groupSpeedMap = new Map();
  const groupWalkingMap = new Map();
  const groupColorMap = new Map();

  // 先为每组确定领队速度（由组内偏慢成员如儿童/长者决定）与步行状态
  for (const r of roster) {
    const gKey = r.groupId >= 0 ? r.groupId : `solo_${r.index}`;
    const roleSpeedMul = r.role === 'elder' ? 0.68 : (r.role === 'child' ? 0.86 : 1.0);
    const individualSpeed = agentSystem.baseSpeed * roleSpeedMul * THREE.MathUtils.randFloat(0.84, 1.18);
    if (!groupSpeedMap.has(gKey) || individualSpeed < groupSpeedMap.get(gKey)) {
      groupSpeedMap.set(gKey, individualSpeed);
    }
    if (!groupWalkingMap.has(gKey)) {
      groupWalkingMap.set(gKey, Math.random() < 0.62);
    }
    if (!groupColorMap.has(gKey)) {
      groupColorMap.set(gKey, AGENT_COLORS[r.index % AGENT_COLORS.length]);
    }
  }

  for (let i = 0; i < roster.length; i++) {
    const spec = roster[i];
    const traits = computeCharacterTraits(spec.role, spec.height, spec.build);
    const agentH = THREE.MathUtils.clamp(baseTotalH * traits.totalHeightScale * spec.heightJitter, 0.36, Math.max(1.2, s.y * 0.72));
    const headR = agentH * 0.085;
    const bodyH = agentH - 2 * headR;
    const spawnRadius = estimateCharacterRadius(agentH, traits);

    const gKey = spec.groupId >= 0 ? spec.groupId : `solo_${spec.index}`;
    const groupColor = groupColorMap.get(gKey);
    const baseHex = spec.role === 'elder'
      ? new THREE.Color(groupColor).lerp(new THREE.Color(0x9a9aa2), 0.38).getHex()
      : AGENT_COLORS[i % AGENT_COLORS.length];

    const g = createAgentMesh(style, agentH, bodyH, headR, i, {
      role: spec.role,
      height: spec.height,
      build: spec.build,
      colorHex: baseHex,
    });

    // 领队挑选新起点；同伴紧挨领队左右/后方生成并自动防重叠分离
    let startNode;
    const leaderObj = spec.groupId >= 0 ? groupLeaderMap.get(spec.groupId) : null;
    if (leaderObj) {
      const angle = ((spec.memberIdx - 0.5) * 1.45) + (spec.groupId * 0.7);
      const offsetDist = Math.max(0.55, spawnRadius * 2.5) + Math.floor(spec.memberIdx / 2) * 0.35;
      const sx = leaderObj.position.x + Math.cos(angle) * offsetDist;
      const sz = leaderObj.position.z + Math.sin(angle) * offsetDist;
      startNode = nearestNode(grid, sx, sz, spawnRadius, agentH) || pickStartNode(grid, agentSystem.items, spawnRadius, agentH);
    } else {
      startNode = pickStartNode(grid, agentSystem.items, spawnRadius, agentH);
    }

    const walking = Boolean(groupWalkingMap.get(gKey));
    const speed = groupSpeedMap.get(gKey) || agentSystem.baseSpeed;
    const ai = {
      mode: walking ? 'walk' : 'idle',
      timer: walking ? 0 : THREE.MathUtils.randFloat(2, 9),
      speed,
      path: [], idx: 0, target: null,
      walkPhase: Math.random() * Math.PI * 2,
      stuckTimer: 0,
      stuckStrikes: 0,
      anchorX: startNode.x,
      anchorZ: startNode.z,
      groupId: spec.groupId,
      isLeader: spec.isLeader,
      role: spec.role,
      isElder: spec.role === 'elder',
    };
    g.userData.ai = ai;
    g.userData.phase = Math.random() * Math.PI * 2;
    ai.baseY = startNode.groundY ?? grid.floorY;
    g.position.set(startNode.x, ai.baseY, startNode.z);
    resolveCharacterPlacement(g.position, spawnRadius, agentH, {
      sceneCollider,
      otherCharacters: [...agentSystem.items, ...propSystem.items],
      pad: 0.06,
      iterations: 4,
    });
    ai.anchorX = g.position.x;
    ai.anchorZ = g.position.z;
    g.rotation.y = leaderObj ? leaderObj.rotation.y : Math.atan2(cx - g.position.x, cz - g.position.z);

    if (spec.groupId >= 0 && spec.isLeader) {
      groupLeaderMap.set(spec.groupId, g);
    }

    const traitTag = `${roleLabelZh(spec.role)}${spec.groupId >= 0 ? ` · 结伴${spec.groupId + 1}` : ''}`;
    g.name = `agent_character_${i + 1}`;
    g.userData.isWalkingAgent = true;
    g.userData.agentLabel = `走动人物 ${i + 1}（${traitTag}）`;
    g.traverse((o) => {
      if (o.isMesh) o.userData.walkingAgentRoot = g;
    });
    agentSystem.root.add(g);
    agentSystem.items.push(g);
  }

  // 所有成员就位后再由各组领队统一下发路径，保证同伴同步同行
  for (const g of agentSystem.items) {
    const ai = g.userData.ai;
    if (ai.mode === 'walk' && (ai.groupId < 0 || ai.isLeader)) {
      assignWalk(g);
    }
  }
  updateBoxHelper();
}

function getCharacterScaleHeight() {
  if (modelBounds && !modelBounds.isEmpty()) {
    const s = modelBounds.getSize(new THREE.Vector3());
    return Math.max(0.5, Math.min(s.y * 0.5, 1.8));
  }
  return 1.72;
}

function normalizePropConfig(styleOrConfig) {
  if (typeof styleOrConfig === 'string') {
    return {
      style: styleOrConfig || 'mannequin',
      role: 'male',
      height: 'standard',
      build: 'standard',
      color: null,
    };
  }
  const cfg = styleOrConfig && typeof styleOrConfig === 'object' ? styleOrConfig : {};
  return {
    style: cfg.style || 'mannequin',
    role: cfg.role || 'male',
    height: cfg.height || 'standard',
    build: cfg.build || 'standard',
    color: cfg.color ? String(cfg.color).toLowerCase() : null,
  };
}

function formatPropTraitLabel(cfg) {
  const roleText = PROP_ROLE_LABELS[cfg.role] || '男性';
  if (cfg.height === 'standard' && cfg.build === 'standard') {
    return `标准${roleText}`;
  }
  const hText = cfg.height === 'standard' ? '' : (PROP_HEIGHT_LABELS[cfg.height] || '');
  const bText = cfg.build === 'standard' ? '' : (PROP_BUILD_LABELS[cfg.build] || '');
  return `${hText}${bText}${roleText}`;
}

function pickNextAutoPropColor({ commit = false } = {}) {
  const palette = PROP_AUTO_COLORS;
  const lastPropHex = (
    propSystem.items[propSystem.items.length - 1]?.userData?.propColorHex
    || propSystem.lastPlacedColorHex
    || ''
  ).toLowerCase();
  const usedSet = new Set(
    propSystem.items
      .map((item) => String(item.userData?.propColorHex || '').toLowerCase())
      .filter(Boolean)
  );

  let chosenIdx = propSystem.autoColorCursor % palette.length;
  let foundUnused = false;
  for (let step = 0; step < palette.length; step += 1) {
    const idx = (propSystem.autoColorCursor + step) % palette.length;
    const hex = palette[idx];
    if (hex !== lastPropHex && !usedSet.has(hex)) {
      chosenIdx = idx;
      foundUnused = true;
      break;
    }
  }
  if (!foundUnused) {
    for (let step = 0; step < palette.length; step += 1) {
      const idx = (propSystem.autoColorCursor + step) % palette.length;
      if (palette[idx] !== lastPropHex) {
        chosenIdx = idx;
        break;
      }
    }
  }

  const chosenHex = palette[chosenIdx];
  if (commit) {
    propSystem.autoColorCursor = (chosenIdx + 1) % palette.length;
    propSystem.lastPlacedColorHex = chosenHex;
  }
  return chosenHex;
}

function getHorizonGroundY() {
  if (modelBounds && !modelBounds.isEmpty()) {
    if (modelBounds.min.y <= 0.08 && modelBounds.max.y >= -0.05) {
      return 0;
    }
    return modelBounds.min.y;
  }
  return 0;
}

const _supportRay = new THREE.Raycaster();
const _supportNormalMat = new THREE.Matrix3();
const _supportWorldNormal = new THREE.Vector3();

/** 沿竖直方向探测 (x, z) 下方的真实朝上承托地面高度（避免把脚掌强行拉到 y=0 穿入地台） */
function findSupportGroundY(x, z, referenceY, baseH = 1.7) {
  const horizonY = getHorizonGroundY();
  if (!modelRoot) return horizonY;

  const castUp = Math.max(0.6, baseH * 0.55);
  const castDown = Math.max(0.8, baseH * 0.65);
  _supportRay.set(new THREE.Vector3(x, referenceY + castUp, z), new THREE.Vector3(0, -1, 0));
  _supportRay.near = 0;
  _supportRay.far = castUp + castDown;

  const hits = _supportRay.intersectObject(modelRoot, true);
  let bestY = null;
  let bestDist = Infinity;

  for (let i = 0; i < hits.length; i += 1) {
    const h = hits[i];
    if (!h.object?.isMesh || !isNodeVisible(h.object)) continue;
    if (h.face?.normal) {
      _supportNormalMat.getNormalMatrix(h.object.matrixWorld);
      _supportWorldNormal.copy(h.face.normal).applyMatrix3(_supportNormalMat).normalize();
      if (_supportWorldNormal.y < 0.55) continue;
    }
    const dist = Math.abs(h.point.y - referenceY);
    if (dist < bestDist) {
      bestDist = dist;
      bestY = h.point.y;
    }
  }

  return bestY !== null ? bestY : horizonY;
}

const SOLE_EPS = 0.002;

function snapPropToHorizonGround(prop, { force = false, silent = false } = {}) {
  if (!prop) return false;
  const baseH = prop.userData?.propTotalH || getCharacterScaleHeight();
  const supportY = findSupportGroundY(prop.position.x, prop.position.z, prop.position.y, baseH);
  const targetY = supportY + SOLE_EPS;
  const snapUp = Math.max(0.18, baseH * 0.14);
  const snapDown = Math.max(0.28, baseH * 0.24);
  if (force || (prop.position.y >= targetY - snapDown && prop.position.y <= targetY + snapUp)) {
    const changed = Math.abs(prop.position.y - targetY) > 1e-4;
    prop.position.y = targetY;
    if (force && changed && !silent) {
      flash('已将人物模型吸附到地面');
    }
    return true;
  }
  return false;
}

function cloneJointPoseMap(pose) {
  const out = {};
  if (!pose || typeof pose !== 'object') return out;
  for (const [k, v] of Object.entries(pose)) {
    if (!v || typeof v !== 'object') continue;
    const entry = {};
    if (Number.isFinite(v.x) && v.x !== 0) entry.x = Math.round(v.x);
    if (Number.isFinite(v.y) && v.y !== 0) entry.y = Math.round(v.y);
    if (Number.isFinite(v.z) && v.z !== 0) entry.z = Math.round(v.z);
    if (Object.keys(entry).length) out[k] = entry;
  }
  return out;
}

function isPoseablePropStyle(style) {
  return style === 'robot' || style === 'doll';
}

function resolveStandalonePropColor(cfg, { commit = false } = {}) {
  if (cfg.color) return cfg.color;
  return pickNextAutoPropColor({ commit });
}

function writeRigAngles(rig, poseObj) {
  if (!rig || !poseObj) return;
  const deg = (key, axis) => THREE.MathUtils.degToRad(Number(poseObj[key]?.[axis] || 0));
  if (rig.head) {
    rig.head.rotation.set(deg('head', 'x'), deg('head', 'y'), deg('head', 'z'), 'YXZ');
  }
  if (rig.chest) {
    rig.chest.rotation.set(deg('chest', 'x'), deg('chest', 'y'), deg('chest', 'z'), 'YXZ');
  }
  if (rig.waist) {
    rig.waist.rotation.set(deg('waist', 'x'), deg('waist', 'y'), deg('waist', 'z'), 'YXZ');
  }
  if (rig.leftShoulder) {
    rig.leftShoulder.rotation.set(-deg('leftShoulder', 'x'), -deg('leftShoulder', 'y'), -deg('leftShoulder', 'z'), 'XZY');
  }
  if (rig.rightShoulder) {
    rig.rightShoulder.rotation.set(-deg('rightShoulder', 'x'), deg('rightShoulder', 'y'), deg('rightShoulder', 'z'), 'XZY');
  }
  if (rig.leftElbow) {
    rig.leftElbow.rotation.set(-deg('leftElbow', 'x'), 0, 0);
  }
  if (rig.rightElbow) {
    rig.rightElbow.rotation.set(-deg('rightElbow', 'x'), 0, 0);
  }
  if (rig.leftWrist) {
    rig.leftWrist.rotation.set(-deg('leftWrist', 'x'), -deg('leftWrist', 'y'), -deg('leftWrist', 'z'), 'XZY');
  }
  if (rig.rightWrist) {
    rig.rightWrist.rotation.set(-deg('rightWrist', 'x'), deg('rightWrist', 'y'), deg('rightWrist', 'z'), 'XZY');
  }
  if (rig.leftHip) {
    rig.leftHip.rotation.set(-deg('leftHip', 'x'), -deg('leftHip', 'y'), -deg('leftHip', 'z'), 'XZY');
  }
  if (rig.rightHip) {
    rig.rightHip.rotation.set(-deg('rightHip', 'x'), deg('rightHip', 'y'), deg('rightHip', 'z'), 'XZY');
  }
  if (rig.leftKnee) {
    rig.leftKnee.rotation.set(deg('leftKnee', 'x'), 0, 0);
  }
  if (rig.rightKnee) {
    rig.rightKnee.rotation.set(deg('rightKnee', 'x'), 0, 0);
  }
  if (rig.leftAnkle) {
    rig.leftAnkle.rotation.set(deg('leftAnkle', 'x'), 0, -deg('leftAnkle', 'z'), 'XZY');
  }
  if (rig.rightAnkle) {
    rig.rightAnkle.rotation.set(deg('rightAnkle', 'x'), 0, deg('rightAnkle', 'z'), 'XZY');
  }
}

const _gaitFootInv = new THREE.Matrix4();
const _gaitFootPos = new THREE.Vector3();

/** 极速解析脚底贴地补偿（用于 60fps 步态循环，避免逐帧遍历全部顶点） */
function groundPropPivotFast(prop) {
  const posePivot = prop?.userData?.posePivot;
  const rig = prop?.userData?.rig;
  if (!posePivot || !rig) return;
  if (prop.userData._gaitBasePivotY === undefined) {
    prop.userData._gaitBasePivotY = posePivot.position.y;
  }
  // 估算站立脚踝/脚底到 pivot 原点的偏移，仅取左右最低脚踝点贴地
  const lAnk = rig.leftAnkle || rig.leftKnee;
  const rAnk = rig.rightAnkle || rig.rightKnee;
  if (!lAnk || !rAnk) return;
  posePivot.position.y = prop.userData._gaitBasePivotY || 0;
  prop.updateMatrixWorld(true);
  _gaitFootInv.copy(prop.matrixWorld).invert();
  const footClear = rig.leftAnkle
    ? (prop.userData.propTotalH || 1.72) * 0.042
    : Math.max(0.05, (prop.userData.propTotalH || 1.72) * 0.22);
  let minY = Infinity;
  lAnk.getWorldPosition(_gaitFootPos).applyMatrix4(_gaitFootInv);
  if (_gaitFootPos.y - footClear < minY) minY = _gaitFootPos.y - footClear;
  rAnk.getWorldPosition(_gaitFootPos).applyMatrix4(_gaitFootInv);
  if (_gaitFootPos.y - footClear < minY) minY = _gaitFootPos.y - footClear;
  if (Number.isFinite(minY)) {
    posePivot.position.y = (prop.userData._gaitBasePivotY || 0) - minY;
  }
}

function updatePropGaits(dt) {
  if (!propSystem?.items?.length) return;
  const tlState = animationTimeline?.getState?.() || null;
  let dirtyAny = false;
  for (let i = 0; i < propSystem.items.length; i += 1) {
    const prop = propSystem.items[i];
    if (!prop?.userData?.rig || !isPoseablePropStyle(prop.userData?.propStyle)) continue;
    const gait = prop.userData.gait;
    if (!isGaitActive(gait)) continue;
    let sampleTime = 0;
    if (gait.syncTimeline && tlState) {
      sampleTime = Number(tlState.currentTime) || 0;
    } else if (gait.isPlaying !== false) {
      prop.userData.gaitClock = (Number(prop.userData.gaitClock) || 0) + dt;
      sampleTime = prop.userData.gaitClock;
    } else {
      sampleTime = Number(gait.pausedPhase) || 0;
    }
    const evaluated = evaluateGaitPose(gait, sampleTime);
    if (!evaluated) continue;
    writeRigAngles(prop.userData.rig, evaluated.pose);
    prop.userData._lastGaitPose = evaluated.pose;
    groundPropPivotFast(prop);
    dirtyAny = true;
  }
  if (dirtyAny) {
    camPreviewGrid?.markDirty();
  }
}

function setPropGaitConfig(prop, patch = {}, { skipSave = false, recordHistory = false } = {}) {
  if (!prop || !prop.userData?.rig || !isPoseablePropStyle(prop.userData?.propStyle)) return false;
  const beforeSnap = recordHistory ? (historyManager?.capture?.() || null) : null;
  const prev = normalizeGaitConfig(prop.userData.gait);
  const next = normalizeGaitConfig({ ...prev, ...patch });
  if (next.mode === 'off') {
    prop.userData.gait = next;
    prop.userData._lastGaitPose = null;
    applyRobotJointPose(prop, prop.userData.jointPose || {}, { skipSave: true });
  } else {
    if (prev.mode !== next.mode) {
      next.isPlaying = true;
      if (prop.userData._gaitBasePivotY === undefined && prop.userData.posePivot) {
        prop.userData._gaitBasePivotY = prop.userData.posePivot.position.y;
      }
    }
    prop.userData.gait = next;
    const sampleTime = next.syncTimeline
      ? (Number(animationTimeline?.getState?.()?.currentTime) || 0)
      : (next.isPlaying ? (Number(prop.userData.gaitClock) || 0) : (Number(next.pausedPhase) || 0));
    const evaluated = evaluateGaitPose(next, sampleTime);
    if (evaluated) {
      writeRigAngles(prop.userData.rig, evaluated.pose);
      prop.userData._lastGaitPose = evaluated.pose;
      groundPropPivotFast(prop);
    }
  }
  updateBoxHelper();
  camPreviewGrid?.markDirty();
  if (!skipSave) saveScenePlacedProps();
  if (beforeSnap) {
    const modeLabel = GAIT_MODE_MAP[next.mode]?.label || '静止';
    historyManager.record(`切换步态循环「${modeLabel}」`, beforeSnap);
  }
  storyboardPanel?.refreshContextStrip();
  return true;
}

function applyRobotJointPose(prop, pose = {}, { skipSave = false } = {}) {
  if (!prop || !prop.userData?.rig) return false;
  const rig = prop.userData.rig;
  const cleanPose = cloneJointPoseMap(pose);
  prop.userData.jointPose = cleanPose;

  writeRigAngles(rig, cleanPose);

  // 自动脚底贴地补偿：按真实顶点最低点计算，确保倾斜/屈膝/坐姿/站姿均严丝合缝贴地不穿模
  const posePivot = prop.userData.posePivot;
  if (posePivot) {
    posePivot.position.y = 0;
    prop.updateMatrixWorld(true);
    const invProp = new THREE.Matrix4().copy(prop.matrixWorld).invert();
    const relMat = new THREE.Matrix4();
    const vTmp = new THREE.Vector3();
    let minY = Infinity;
    posePivot.traverse((o) => {
      if (!o.isMesh || !o.geometry?.attributes?.position) return;
      relMat.multiplyMatrices(invProp, o.matrixWorld);
      const pos = o.geometry.attributes.position;
      for (let i = 0; i < pos.count; i += 1) {
        vTmp.fromBufferAttribute(pos, i).applyMatrix4(relMat);
        if (vTmp.y < minY) minY = vTmp.y;
      }
    });
    if (Number.isFinite(minY)) {
      posePivot.position.y = -minY;
      if (!Object.keys(cleanPose).length) {
        prop.userData._gaitBasePivotY = -minY;
      }
    }
  }

  updateBoxHelper();
  camPreviewGrid?.markDirty();
  if (!skipSave) saveScenePlacedProps();
  storyboardPanel?.refreshContextStrip();
  return true;
}

function setRobotJointAngle(prop, jointKey, axis, degVal) {
  if (!prop || !prop.userData?.rig) return false;
  if (isGaitActive(prop.userData.gait)) {
    const baked = roundGaitPoseForStatic(prop.userData._lastGaitPose || prop.userData.jointPose);
    prop.userData.gait = { ...DEFAULT_GAIT_CONFIG };
    prop.userData.jointPose = baked;
  }
  const nextPose = cloneJointPoseMap(prop.userData.jointPose);
  const cur = { ...(nextPose[jointKey] || {}) };
  cur[axis] = Math.round(Number(degVal) || 0);
  nextPose[jointKey] = cur;
  return applyRobotJointPose(prop, nextPose);
}

function buildStandalonePropMesh(styleOrConfig = 'mannequin', colorIndex = 0, { preview = false, resolvedColorHex = '' } = {}) {
  const cfg = normalizePropConfig(styleOrConfig);
  const traits = computeCharacterTraits(cfg.role, cfg.height, cfg.build);
  const totalH = getCharacterScaleHeight() * traits.totalHeightScale;
  const headR = totalH * 0.085;
  const bodyH = totalH - 2 * headR;
  const colorHex = resolvedColorHex
    || cfg.color
    || PROP_AUTO_COLORS[colorIndex % PROP_AUTO_COLORS.length];
  const g = createAgentMesh(cfg.style, totalH, bodyH, headR, colorIndex, {
    colorHex,
    role: cfg.role,
    height: cfg.height,
    build: cfg.build,
  });
  g.userData.propTotalH = totalH;
  g.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = !preview;
    o.receiveShadow = !preview;
    if (preview && o.material) {
      const mat = o.material.clone();
      mat.transparent = true;
      mat.opacity = 0.62;
      mat.depthWrite = false;
      if (mat.emissive) {
        mat.emissive.set('#ff8326');
        mat.emissiveIntensity = 0.28;
      }
      o.material = mat;
    }
  });
  if (preview) {
    const ringRadius = Math.max(0.14, totalH * 0.17 * Math.max(traits.widthScale, traits.depthScale));
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(ringRadius * 0.85, ringRadius * 1.12, 32),
      new THREE.MeshBasicMaterial({
        color: 0xff8326,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      })
    );
    ring.name = 'prop_preview_ring';
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.005;
    g.add(ring);
  }
  return g;
}

function isPointOverViewport(clientX, clientY) {
  if (clientX == null || clientY == null) return false;
  const rect = canvas.getBoundingClientRect();
  if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) {
    return false;
  }
  const el = document.elementFromPoint(clientX, clientY);
  if (!el) return false;
  return !el.closest('#panel, #storyboardPanel, #topbar, #camPreviewDock, #animationTimeline, .overlay, .panel-toggle-btn, .storyboard-toggle-btn, .cam-preset-popover, .mat-popover');
}

const _dropRay = new THREE.Raycaster();
const _dropNdc = new THREE.Vector2();
const _groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

function raycastSceneDropPoint(clientX, clientY) {
  const horizonY = getHorizonGroundY();
  const snapTol = Math.max(0.24, getCharacterScaleHeight() * 0.22);

  if (clientX == null || clientY == null) {
    const base = orbit.target.clone();
    if (modelRoot) {
      const headRoom = getCharacterScaleHeight() * 1.15;
      _dropRay.set(new THREE.Vector3(base.x, base.y + headRoom, base.z), new THREE.Vector3(0, -1, 0));
      _dropRay.near = 0;
      _dropRay.far = headRoom + (modelBounds && !modelBounds.isEmpty() ? modelBounds.getSize(new THREE.Vector3()).y + 2 : 10);
      const hits = _dropRay.intersectObject(modelRoot, true).filter((h) => h.object.isMesh && isNodeVisible(h.object));
      if (hits.length) {
        const pt = hits[0].point.clone();
        // 严格保留真实承托表面高度，防止把高于 y=0 的地台表面强行拉低造成脚掌穿模
        pt.y += SOLE_EPS;
        return pt;
      }
    }
    base.y = horizonY + SOLE_EPS;
    return base;
  }

  const rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  _dropNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
  _dropNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
  _dropRay.setFromCamera(_dropNdc, camera);
  _dropRay.near = 0;
  _dropRay.far = Infinity;

  if (modelRoot) {
    const hits = _dropRay.intersectObject(modelRoot, true).filter((h) => h.object.isMesh && isNodeVisible(h.object));
    if (hits.length) {
      const hit = hits[0];
      const pt = hit.point.clone();
      let isUpwardFace = true;
      if (hit.face?.normal) {
        _supportNormalMat.getNormalMatrix(hit.object.matrixWorld);
        _supportWorldNormal.copy(hit.face.normal).applyMatrix3(_supportNormalMat).normalize();
        isUpwardFace = _supportWorldNormal.y >= 0.55;
      }
      if (isUpwardFace) {
        // 直接贴合真实地面/台面上表面，避免被 horizonY=0 向下吸附导致脚掌穿模
        pt.y += SOLE_EPS;
      } else if (Math.abs(pt.y - horizonY) <= snapTol) {
        pt.y = findSupportGroundY(pt.x, pt.z, pt.y, getCharacterScaleHeight()) + SOLE_EPS;
      }
      return pt;
    }
  }

  _groundPlane.constant = -horizonY;
  const hitPt = new THREE.Vector3();
  if (_dropRay.ray.intersectPlane(_groundPlane, hitPt)) {
    const dist = camera.position.distanceTo(hitPt);
    const maxReach = modelBounds && !modelBounds.isEmpty()
      ? Math.max(40, modelBounds.getSize(new THREE.Vector3()).length() * 6)
      : 60;
    if (dist <= maxReach) {
      hitPt.y = horizonY;
      return hitPt;
    }
  }

  const dir = _dropRay.ray.direction.clone();
  const fallbackDist = modelBounds && !modelBounds.isEmpty()
    ? Math.max(2, camera.position.distanceTo(orbit.target) * 0.7)
    : 6;
  const pt = camera.position.clone().addScaledVector(dir, fallbackDist);
  pt.y = horizonY;
  return pt;
}

function clearPropDragPreview() {
  if (!propDragPreview) return;
  scene.remove(propDragPreview.group);
  disposePropGroup(propDragPreview.group);
  propDragPreview = null;
}

function previewPropDragAt(styleOrConfig, clientX, clientY) {
  if (!isPointOverViewport(clientX, clientY)) {
    if (propDragPreview) propDragPreview.group.visible = false;
    return false;
  }
  const cfg = normalizePropConfig(styleOrConfig);
  const resolvedColorHex = resolveStandalonePropColor(cfg, { commit: false });
  const previewKey = `${cfg.style}|${cfg.role}|${cfg.height}|${cfg.build}|${resolvedColorHex}`;
  if (!propDragPreview || propDragPreview.key !== previewKey) {
    clearPropDragPreview();
    const group = buildStandalonePropMesh(cfg, propSystem.nextId - 1, {
      preview: true,
      resolvedColorHex,
    });
    group.name = 'prop_drag_preview';
    scene.add(group);
    propDragPreview = { key: previewKey, group };
  }
  const pt = raycastSceneDropPoint(clientX, clientY);
  if (!pt) {
    propDragPreview.group.visible = false;
    return false;
  }
  const previewTraits = computeCharacterTraits(cfg.role, cfg.height, cfg.build);
  const previewH = getCharacterScaleHeight() * previewTraits.totalHeightScale;
  const previewR = estimateCharacterRadius(previewH, previewTraits);
  const adjusted = resolveCharacterPlacement(pt, previewR, previewH, {
    sceneCollider,
    otherCharacters: propSystem.items,
    pad: 0.04,
    iterations: 4,
  });
  const snappedGround = Math.abs(pt.y - getHorizonGroundY()) <= 0.005;
  const ring = propDragPreview.group.getObjectByName('prop_preview_ring');
  if (ring?.material?.color) {
    ring.material.color.setHex(!adjusted && snappedGround ? 0x3ee8a8 : 0xff8326);
  }
  propDragPreview.group.position.copy(pt);
  propDragPreview.group.rotation.y = Math.atan2(camera.position.x - pt.x, camera.position.z - pt.z);
  propDragPreview.group.visible = true;
  return true;
}

function serializePlacedProps() {
  return propSystem.items.map((prop) => {
    const cfg = prop.userData?.propConfig || {};
    return {
      propId: prop.userData?.propId || 1,
      name: prop.name,
      label: prop.userData?.propLabel || prop.name,
      style: cfg.style || prop.userData?.propStyle || 'mannequin',
      role: cfg.role || 'male',
      height: cfg.height || 'standard',
      build: cfg.build || 'standard',
      colorHex: prop.userData?.propColorHex || cfg.color || '#4a6fa5',
      position: prop.position.toArray(),
      quaternion: prop.quaternion.toArray(),
      scale: prop.scale.toArray(),
      jointPose: prop.userData?.jointPose ? cloneJointPoseMap(prop.userData.jointPose) : null,
      gait: prop.userData?.gait ? normalizeGaitConfig(prop.userData.gait) : null,
    };
  });
}

function saveScenePlacedProps(key = currentName || 'default') {
  try {
    const storageKey = `${PLACED_PROPS_STORAGE_PREFIX}${key || 'default'}`;
    const list = serializePlacedProps();
    if (list.length) {
      localStorage.setItem(storageKey, JSON.stringify(list));
    } else {
      localStorage.removeItem(storageKey);
    }
  } catch {
    // 忽略存储受限场景
  }
}

function restorePlacedProps(list, { silent = true, skipSave = false } = {}) {
  const prevSelectedName = selectedObject?.userData?.isStandaloneProp ? selectedObject.name : '';
  const incoming = Array.isArray(list) ? list.filter((it) => it && Array.isArray(it.position)) : [];
  if (!incoming.length) {
    clearPlacedProps({ silent: true, skipSave: true });
    if (!skipSave) saveScenePlacedProps();
    return 0;
  }

  const propSig = (cfg, colorHex) => `${cfg.style}|${cfg.role}|${cfg.height}|${cfg.build}|${colorHex}`;
  const incomingNames = new Set(incoming.map((item, idx) => item.name || `prop_character_${Number(item.propId) || (idx + 1)}`));

  // 原地移除不再存在于快照中的人物模型，保留匹配项以免闪烁及丢失预览锁定
  for (let i = propSystem.items.length - 1; i >= 0; i -= 1) {
    const existing = propSystem.items[i];
    if (!incomingNames.has(existing.name)) {
      propSystem.items.splice(i, 1);
      propSystem.root.remove(existing);
      disposePropGroup(existing);
      if (selectedObject === existing) selectedObject = null;
      camPreviewGrid?.onTargetRemoved?.(existing);
    }
  }

  const existingByName = new Map();
  propSystem.items.forEach((p) => existingByName.set(p.name, p));

  let maxId = 0;
  let restoredSelected = null;

  incoming.forEach((item, idx) => {
    const cfg = normalizePropConfig({
      style: item.style || 'mannequin',
      role: item.role || 'male',
      height: item.height || 'standard',
      build: item.build || 'standard',
      color: item.colorHex || item.color || null,
    });
    const parsedId = Number(item.propId) || (idx + 1);
    if (parsedId > maxId) maxId = parsedId;
    const itemName = item.name || `prop_character_${parsedId}`;
    const resolvedColorHex = cfg.color || PROP_AUTO_COLORS[idx % PROP_AUTO_COLORS.length];
    const wantSig = propSig(cfg, resolvedColorHex);

    let prop = existingByName.get(itemName) || null;
    if (prop) {
      const curCfg = prop.userData?.propConfig || {};
      const curSig = propSig(curCfg, prop.userData?.propColorHex || curCfg.color || '');
      if (curSig !== wantSig) {
        const rmIdx = propSystem.items.indexOf(prop);
        if (rmIdx >= 0) propSystem.items.splice(rmIdx, 1);
        propSystem.root.remove(prop);
        disposePropGroup(prop);
        prop = null;
      }
    }

    if (!prop) {
      const styleName = PROP_STYLE_LABELS[cfg.style] || '人物模型';
      const traitDesc = formatPropTraitLabel(cfg);
      prop = buildStandalonePropMesh(cfg, parsedId - 1, {
        preview: false,
        resolvedColorHex,
      });
      prop.name = itemName;
      prop.userData.isStandaloneProp = true;
      prop.userData.propId = parsedId;
      prop.userData.propStyle = cfg.style;
      prop.userData.propConfig = { ...cfg, color: resolvedColorHex };
      prop.userData.propColorHex = resolvedColorHex;
      prop.userData.propLabel = item.label || `${styleName} #${parsedId} · ${traitDesc}`;
      prop.traverse((o) => {
        if (o.isMesh) {
          o.userData.standalonePropRoot = prop;
        }
      });
      propSystem.root.add(prop);
      propSystem.items.push(prop);
    } else if (item.label) {
      prop.userData.propLabel = item.label;
    }

    prop.position.fromArray(item.position);
    if (Array.isArray(item.quaternion) && item.quaternion.length === 4) {
      prop.quaternion.fromArray(item.quaternion);
    } else if (Array.isArray(item.rotation) && item.rotation.length >= 3) {
      prop.rotation.set(item.rotation[0] || 0, item.rotation[1] || 0, item.rotation[2] || 0);
    }
    if (Array.isArray(item.scale) && item.scale.length === 3) {
      prop.scale.fromArray(item.scale);
    }
    prop.updateMatrixWorld(true);

    if (isPoseablePropStyle(cfg.style)) {
      applyRobotJointPose(prop, item.jointPose || {}, { skipSave: true });
      const nextGait = normalizeGaitConfig(item.gait);
      prop.userData.gait = nextGait;
      if (isGaitActive(nextGait)) {
        const evalTime = nextGait.syncTimeline
          ? (Number(animationTimeline?.getState?.()?.currentTime) || 0)
          : (nextGait.isPlaying ? (Number(prop.userData.gaitClock) || 0) : (Number(nextGait.pausedPhase) || 0));
        const evaluated = evaluateGaitPose(nextGait, evalTime);
        if (evaluated) {
          writeRigAngles(prop.userData.rig, evaluated.pose);
          prop.userData._lastGaitPose = evaluated.pose;
          groundPropPivotFast(prop);
        }
      }
    }

    propSystem.lastPlacedColorHex = resolvedColorHex;
    if (prevSelectedName && prop.name === prevSelectedName) {
      restoredSelected = prop;
    }
  });

  propSystem.nextId = Math.max(propSystem.nextId, maxId + 1);
  separateAgentsFromAllProps();
  if (restoredSelected) {
    selectTarget(restoredSelected);
  } else {
    updateBoxHelper();
    storyboardPanel?.refreshContextStrip();
  }
  camPreviewGrid?.markDirty();
  if (state.matScopeCharacter && state.matViewMode !== 'original') {
    applyMaterialViewMode(state.matViewMode, { silent: true });
  }
  if (!skipSave) saveScenePlacedProps();
  if (!silent && propSystem.items.length) {
    flash(`已同步恢复 ${propSystem.items.length} 个人物模型`);
  }
  return propSystem.items.length;
}

function loadScenePlacedProps(key = currentName || 'default') {
  const modelId = key || 'default';
  try {
    const raw = localStorage.getItem(`${PLACED_PROPS_STORAGE_PREFIX}${modelId}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return restorePlacedProps(parsed, { silent: true, skipSave: true });
      }
    }
    // 兼容旧版：若尚无独立的 scene props 记录，尝试从分镜记录中恢复最近一份人物布局
    const sbRaw = localStorage.getItem(`${STORYBOARD_STORAGE_PREFIX}${modelId}`);
    if (sbRaw) {
      const sbList = JSON.parse(sbRaw);
      if (Array.isArray(sbList)) {
        const hit = [...sbList].reverse().find((s) => Array.isArray(s?.sceneState?.placedProps) && s.sceneState.placedProps.length);
        if (hit) {
          return restorePlacedProps(hit.sceneState.placedProps, { silent: true, skipSave: false });
        }
      }
    }
  } catch {
    // 忽略读取异常
  }
  clearPlacedProps({ silent: true, skipSave: true });
  return 0;
}

function dropPropAt(styleOrConfig, clientX, clientY) {
  const fromDrag = clientX != null && clientY != null;
  clearPropDragPreview();
  if (fromDrag && !isPointOverViewport(clientX, clientY)) {
    return null;
  }
  const pt = raycastSceneDropPoint(clientX, clientY);
  if (!pt) return null;

  const cfg = normalizePropConfig(styleOrConfig);
  const dropTraits = computeCharacterTraits(cfg.role, cfg.height, cfg.build);
  const dropH = getCharacterScaleHeight() * dropTraits.totalHeightScale;
  const dropR = estimateCharacterRadius(dropH, dropTraits);
  const collisionAdjusted = resolveCharacterPlacement(pt, dropR, dropH, {
    sceneCollider,
    otherCharacters: propSystem.items,
    pad: 0.04,
    iterations: 4,
  });

  const resolvedColorHex = resolveStandalonePropColor(cfg, { commit: true });
  if (cfg.color) {
    propSystem.lastPlacedColorHex = resolvedColorHex;
  }

  const propId = propSystem.nextId++;
  const styleName = PROP_STYLE_LABELS[cfg.style] || '人物模型';
  const traitDesc = formatPropTraitLabel(cfg);
  const prop = buildStandalonePropMesh(cfg, propId - 1, {
    preview: false,
    resolvedColorHex,
  });
  prop.name = `prop_character_${propId}`;
  prop.userData.isStandaloneProp = true;
  prop.userData.propId = propId;
  prop.userData.propStyle = cfg.style;
  prop.userData.propConfig = { ...cfg, color: resolvedColorHex };
  prop.userData.propColorHex = resolvedColorHex;
  prop.userData.propLabel = `${styleName} #${propId} · ${traitDesc}`;
  prop.traverse((o) => {
    if (o.isMesh) {
      o.userData.standalonePropRoot = prop;
    }
  });

  const beforeSnap = historyManager?.capture?.() || null;
  prop.position.copy(pt);
  prop.rotation.y = Math.atan2(camera.position.x - pt.x, camera.position.z - pt.z);
  propSystem.root.add(prop);
  propSystem.items.push(prop);
  separateAgentsFromProp(prop);

  selectTarget(prop);
  if (state.transformMode === 'select') {
    setTransformMode('translate');
  } else {
    storyboardPanel?.refreshContextStrip();
  }
  updateBoxHelper();
  if (state.matScopeCharacter && state.matViewMode !== 'original') {
    applyMaterialViewMode(state.matViewMode, { silent: true });
  }
  camPreviewGrid?.markDirty();
  saveScenePlacedProps();
  if (beforeSnap) historyManager.record(`添加「${prop.userData.propLabel}」`, beforeSnap);
  const snappedMsg = Math.abs(pt.y - getHorizonGroundY()) <= 0.005 ? '，已吸附地平线地面' : '';
  const avoidMsg = collisionAdjusted ? '，已自动避开碰撞重叠' : '';
  flash(`已放入 ${prop.userData.propLabel}${snappedMsg}${avoidMsg}（G移动 / R旋转 / S缩放）`);
  return prop;
}

function removePlacedProp(prop, { silent = false } = {}) {
  if (!prop) return false;
  const idx = propSystem.items.indexOf(prop);
  if (idx < 0) return false;
  const label = prop.userData?.propLabel || prop.name;
  const beforeSnap = silent ? null : (historyManager?.capture?.() || null);
  propSystem.items.splice(idx, 1);
  propSystem.root.remove(prop);
  disposePropGroup(prop);
  if (selectedObject === prop) {
    selectTarget(null);
  } else {
    updateBoxHelper();
    storyboardPanel?.refreshContextStrip();
  }
  camPreviewGrid?.onTargetRemoved?.(prop);
  camPreviewGrid?.markDirty();
  saveScenePlacedProps();
  if (beforeSnap) historyManager.record(`删除「${label}」`, beforeSnap);
  if (!silent) flash(`已删除 ${label}`);
  return true;
}

function clearPlacedProps({ silent = false, skipSave = false } = {}) {
  clearPropDragPreview();
  if (!propSystem.items.length) {
    if (!skipSave) saveScenePlacedProps();
    return;
  }
  const beforeSnap = silent ? null : (historyManager?.capture?.() || null);
  const selectedWasProp = Boolean(selectedObject?.userData?.isStandaloneProp);
  while (propSystem.items.length) {
    const g = propSystem.items.pop();
    propSystem.root.remove(g);
    disposePropGroup(g);
  }
  propSystem.lastPlacedColorHex = '';
  if (selectedWasProp) {
    selectTarget(null);
  } else {
    updateBoxHelper();
    storyboardPanel?.refreshContextStrip();
  }
  camPreviewGrid?.onTargetRemoved?.();
  camPreviewGrid?.markDirty();
  if (!skipSave) saveScenePlacedProps();
  if (beforeSnap) historyManager.record('清空人物模型', beforeSnap);
  if (!silent) flash('已清空全部手动摆放的人物模型');
}

function updateAgents(dt) {
  const grid = agentSystem.grid;
  if (!grid || !agentSystem.items.length) return;
  agentSystem.t += dt;
  const items = agentSystem.items;
  const props = propSystem.items;

  // 第一阶段：每名走动人物进行前瞻避让转向 + 场景碰撞滑移推进
  for (let i = 0; i < items.length; i++) {
    const g = items[i];
    const ai = g.userData.ai;
    if (ai?._timelineControlled) continue;
    const rig = g.userData.rig;
    const fp = getCharacterFootprint(g);

    const isFollower = ai.groupId >= 0 && !ai.isLeader;
    if (ai.mode === 'idle') {
      ai.baseY = ai.baseY ?? grid.floorY;
      g.position.y = ai.baseY;
      relaxAgentRig(rig, dt);
      ai.timer -= dt;
      if (ai.timer <= 0) {
        if (isFollower) ai.timer = 1.2;
        else assignWalk(g);
      }
      continue;
    }

    if (ai.mode === 'pause') {
      ai.baseY = ai.baseY ?? grid.floorY;
      g.position.y = ai.baseY;
      relaxAgentRig(rig, dt);
      ai.timer -= dt;
      if (ai.timer <= 0) {
        if (isFollower) { ai.mode = 'idle'; ai.timer = 1.2; }
        else if (Math.random() < 0.8) assignWalk(g);
        else { ai.mode = 'idle'; ai.timer = THREE.MathUtils.randFloat(2, 7); }
      }
      continue;
    }

    if (ai.idx >= ai.path.length) {
      ai.mode = 'pause';
      ai.timer = THREE.MathUtils.randFloat(0.5, 2.2);
      ai.target = null;
      ai.baseY = ai.baseY ?? grid.floorY;
      g.position.y = ai.baseY;
      relaxAgentRig(rig, dt);
      continue;
    }

    const wp = ai.path[ai.idx];
    const dx = wp.x - g.position.x;
    const dz = wp.z - g.position.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.08) {
      g.position.x = wp.x;
      g.position.z = wp.z;
      ai.idx++;
      continue;
    }

    const dirX = dx / dist;
    const dirZ = dz / dist;
    let steerX = dirX;
    let steerZ = dirZ;
    let slow = 1;

    // 主动侧向避让：检查前方的其他走动人物和独立摆放的单人模型
    const checkAvoid = (other) => {
      if (!other || other === g || !other.visible) return;
      const oFp = getCharacterFootprint(other);
      if (!verticalBandsOverlap(fp.minY, fp.maxY, oFp.minY, oFp.maxY)) return;
      const ox = oFp.x - g.position.x;
      const oz = oFp.z - g.position.z;
      const minSep = fp.radius + oFp.radius + 0.08;
      const avoidRange = minSep * 2.6;
      const dSq = ox * ox + oz * oz;
      if (dSq > avoidRange * avoidRange) return;

      const fwd = ox * dirX + oz * dirZ;
      if (fwd < -minSep * 0.35 || fwd > avoidRange) return;

      // 右侧法向 (-dirZ, dirX) 上的有符号偏移
      const lat = ox * (-dirZ) + oz * dirX;
      const latClear = minSep + 0.14;
      if (Math.abs(lat) < latClear) {
        const urgency = 1 - Math.max(0, fwd) / avoidRange;
        // 若正面对冲（|lat| 很小），统一往右侧绕行，避免对称死锁震荡
        const side = Math.abs(lat) < 0.04 ? 1 : (lat >= 0 ? -1 : 1);
        const weight = urgency * 1.45;
        steerX += (-dirZ) * side * weight;
        steerZ += dirX * side * weight;
        if (fwd > 0 && fwd < minSep + 0.18) {
          slow = Math.min(slow, THREE.MathUtils.clamp(fwd / (minSep + 0.18), 0.35, 1));
        }
      }
    };

    for (let j = 0; j < items.length; j++) checkAvoid(items[j]);
    for (let j = 0; j < props.length; j++) checkAvoid(props[j]);

    const steerLen = Math.hypot(steerX, steerZ) || 1;
    const moveDirX = steerX / steerLen;
    const moveDirZ = steerZ / steerLen;
    const step = Math.min(dist, ai.speed * dt * slow);

    const prevX = g.position.x;
    const prevZ = g.position.z;
    g.position.x += moveDirX * step;
    g.position.z += moveDirZ * step;

    if (sceneCollider) {
      sceneCollider.resolveCircleXZ(g.position, fp.radius, ai.baseY ?? grid.floorY, fp.totalH, { iterations: 2 });
    }

    const actDx = g.position.x - prevX;
    const actDz = g.position.z - prevZ;
    const actLen = Math.hypot(actDx, actDz);
    if (actLen > 1e-4) {
      const targetYaw = Math.atan2(actDx, actDz);
      let diff = targetYaw - g.rotation.y;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      g.rotation.y += diff * Math.min(1, dt * 10);
    }

    ai.walkPhase += dt * ai.speed * 7 * (0.45 + 0.55 * slow);
    if (rig) {
      const s = Math.sin(ai.walkPhase);
      rig.leftHip.rotation.x = s * 0.55;
      rig.rightHip.rotation.x = -s * 0.55;
      rig.leftKnee.rotation.x = Math.max(0, -s) * 0.65;
      rig.rightKnee.rotation.x = Math.max(0, s) * 0.65;
      rig.leftShoulder.rotation.x = -s * 0.45;
      rig.rightShoulder.rotation.x = s * 0.45;
      rig.leftElbow.rotation.x = -0.35 - Math.max(0, s) * 0.35;
      rig.rightElbow.rotation.x = -0.35 - Math.max(0, -s) * 0.35;
      if (rig.waist) rig.waist.rotation.y = s * 0.08;
      if (rig.chest) rig.chest.rotation.y = -s * 0.12;
      if (rig.leftAnkle) rig.leftAnkle.rotation.x = -s * 0.22;
      if (rig.rightAnkle) rig.rightAnkle.rotation.x = s * 0.22;
    }

    const targetY = wp.groundY ?? grid.floorY;
    ai.baseY = (ai.baseY ?? grid.floorY) + (targetY - (ai.baseY ?? grid.floorY)) * Math.min(1, dt * 8);
    g.position.y = ai.baseY + Math.abs(Math.sin(ai.walkPhase)) * 0.014;
  }

  // 第二阶段：硬碰撞分离（人物 <-> 独立单人模型、人物 <-> 人物、人物 <-> 场景障碍物）
  for (let pass = 0; pass < 2; pass++) {
    // 1) 人物 vs 独立单人模型（单人模型静止不动，100% 推离走动人物）
    if (props.length) {
      for (let i = 0; i < items.length; i++) {
        const g = items[i];
        const aFp = getCharacterFootprint(g);
        for (let j = 0; j < props.length; j++) {
          const p = props[j];
          if (!p || !p.visible) continue;
          const pFp = getCharacterFootprint(p);
          if (!verticalBandsOverlap(aFp.minY, aFp.maxY, pFp.minY, pFp.maxY)) continue;
          const minDist = aFp.radius + pFp.radius + 0.05;
          const dx = g.position.x - pFp.x;
          const dz = g.position.z - pFp.z;
          const dSq = dx * dx + dz * dz;
          if (dSq < minDist * minDist) {
            const d = Math.sqrt(dSq);
            let nx = 1;
            let nz = 0;
            if (d > 1e-5) {
              nx = dx / d;
              nz = dz / d;
            } else {
              const ang = ((i + j) * 2.399963) % (Math.PI * 2);
              nx = Math.cos(ang);
              nz = Math.sin(ang);
            }
            const push = minDist - d + 0.002;
            g.position.x += nx * push;
            g.position.z += nz * push;
            aFp.x = g.position.x;
            aFp.z = g.position.z;
          }
        }
      }
    }

    // 2) 人物 vs 人物成对分离
    for (let i = 0; i < items.length; i++) {
      const a = items[i];
      if (a.userData.ai?._timelineControlled) continue;
      const aFp = getCharacterFootprint(a);
      const aMoving = a.userData.ai?.mode === 'walk';
      for (let j = i + 1; j < items.length; j++) {
        const b = items[j];
        if (b.userData.ai?._timelineControlled) continue;
        const bFp = getCharacterFootprint(b);
        if (!verticalBandsOverlap(aFp.minY, aFp.maxY, bFp.minY, bFp.maxY)) continue;
        const minDist = aFp.radius + bFp.radius + 0.04;
        const dx = b.position.x - a.position.x;
        const dz = b.position.z - a.position.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < minDist * minDist) {
          const d = Math.sqrt(dSq);
          let nx = 1;
          let nz = 0;
          if (d > 1e-5) {
            nx = dx / d;
            nz = dz / d;
          } else {
            const ang = ((i + j + 1) * 2.399963) % (Math.PI * 2);
            nx = Math.cos(ang);
            nz = Math.sin(ang);
          }
          const overlap = minDist - d + 0.002;
          const bMoving = b.userData.ai?.mode === 'walk';
          let wA = 0.5;
          let wB = 0.5;
          if (aMoving && !bMoving) { wA = 0.88; wB = 0.12; }
          else if (!aMoving && bMoving) { wA = 0.12; wB = 0.88; }
          a.position.x -= nx * overlap * wA;
          a.position.z -= nz * overlap * wA;
          b.position.x += nx * overlap * wB;
          b.position.z += nz * overlap * wB;
          aFp.x = a.position.x;
          aFp.z = a.position.z;
        }
      }
    }

    // 3) 再次投影回场景障碍物外，防止互挤时把人物推进墙体或家具内
    if (sceneCollider) {
      for (let i = 0; i < items.length; i++) {
        const g = items[i];
        if (g.userData.ai?._timelineControlled) continue;
        const fp = getCharacterFootprint(g);
        const footY = g.userData.ai?.baseY ?? g.position.y;
        sceneCollider.resolveCircleXZ(g.position, fp.radius, footY, fp.totalH, { iterations: 2 });
      }
    }
  }

  // 第三阶段：卡滞脱困检测（若某人被路障/人群持续挡住超过 0.9s，自动重新规划路径）
  for (let i = 0; i < items.length; i++) {
    const g = items[i];
    const ai = g.userData.ai;
    if (!ai || ai._timelineControlled || ai.mode !== 'walk') continue;
    ai.stuckTimer = (ai.stuckTimer || 0) + dt;
    if (ai.stuckTimer >= 0.9) {
      const moved = Math.hypot(g.position.x - (ai.anchorX ?? g.position.x), g.position.z - (ai.anchorZ ?? g.position.z));
      ai.anchorX = g.position.x;
      ai.anchorZ = g.position.z;
      ai.stuckTimer = 0;
      if (moved < 0.08) {
        ai.stuckStrikes = (ai.stuckStrikes || 0) + 1;
        if (ai.stuckStrikes >= 2) {
          ai.mode = 'pause';
          ai.timer = THREE.MathUtils.randFloat(0.6, 1.3);
          ai.stuckStrikes = 0;
        } else {
          assignWalk(g);
        }
      } else {
        ai.stuckStrikes = 0;
      }
    }
  }
}

function setLoading(on, text) {
  $('loading').style.display = on ? 'flex' : 'none';
  if (text) $('loadingText').textContent = text;
}

function loadModel(url, name) {
  setLoading(true, '加载 ' + name + ' …');
  new GLTFLoader().load(url, (gltf) => {
    if (modelRoot) { scene.remove(modelRoot); disposeScene(modelRoot); }
    modelRoot = gltf.scene;
    modelAnimations = Array.isArray(gltf.animations) ? gltf.animations : [];
    modelRoot.updateMatrixWorld(true);
    scene.add(modelRoot);

    modelBounds = new THREE.Box3().setFromObject(modelRoot);
    captureBaselineNodeTransforms(modelRoot);
    _yrCache.clear();
    currentUrl = url;
    currentName = name;
    $('modelName').textContent = name;
    setLoading(false);

    let tri = 0;
    modelRoot.traverse((o) => {
      if (!o.isMesh) return;
      tri += o.geometry.index ? o.geometry.index.count / 3 : o.geometry.attributes.position.count / 3;
      o.castShadow = true;
      o.receiveShadow = true;
    });
    $('statTri').textContent = tri ? (tri / 1000).toFixed(1) + 'k tri' : '--';

    buildLayers();
    setLayerPreset(Q.get('layers') || 'all');
    hideNodesByNames(Q.get('hide'));
    if (Q.get('clip') === '1' && $('chkClip')) {
      $('chkClip').checked = true;
      layerSystem.clipOn = true;
    }
    if (Q.get('clipH') && $('clipHeight')) $('clipHeight').value = Q.get('clipH');
    applyClip();

    rebuildSceneCollider();
    invalidateAgentWalkGrid();
    buildAgents(Q.has('agents') ? (+Q.get('agents') || 0) : (+$('agentN').value || 0), { forceGridRebuild: true });
    weatherSystem.syncBounds(modelBounds);
    applySun();
    selectedObject = null;
    activeMatSlot = 0;
    loadScenePlacedProps(name);
    polyforkManager.load(name);
    historyManager?.reset?.();
    syncMaterialInspector();
    refreshViewportHelpers();
    setTransformMode(state.transformMode);
    const cam = Q.get('cam');
    if (cam && CAM_PRESETS[cam]) applyCamera(cam);
    else {
      frameModel(new THREE.Vector3(-0.62, 0.62, -0.78), 0.12);
      camPreviewGrid?.syncActiveFromPreset('overview');
    }
    camPreviewGrid?.resetTargetLock?.();
    camPreviewGrid?.markDirty();
    storyboardPanel?.setModelKey(name);
    animationTimeline?.setModelScene(modelRoot, modelAnimations, name);

    if (AUTO_SHOT) {
      // 等环境/阴影烘焙完成后自动下载一帧，便于批量截图
      requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(downloadShot, 250)));
    }
  }, undefined, (err) => {
    console.error(err);
    setLoading(false);
    flash('模型加载失败：' + name);
  });
}

/* ============================================================
 * 通用机位：全部基于包围盒计算，不含任何模型专用坐标
 * ==========================================================*/
const CAM_PRESETS = ALL_CAM_PRESETS;

function computeFramingPose(dir, pad = 0.12, aspect = camera.aspect, fovDeg = camera.fov, targetYRatio = 0) {
  const params = (aspect === camera.aspect && fovDeg === camera.fov)
    ? getFramingProjectionParams(aspect, fovDeg)
    : { aspect, fovDeg };
  return computeFramingPoseForBounds(THREE, modelBounds, dir, pad, params.aspect, params.fovDeg, targetYRatio);
}

function computeInsidePose() {
  return computeInsidePoseForBounds(THREE, modelBounds);
}

function isObjectAttachedToScene(obj) {
  let cur = obj;
  while (cur) {
    if (cur === scene) return true;
    cur = cur.parent;
  }
  return false;
}

function classifyDirectorTarget(obj) {
  if (!obj) return null;
  if (obj.userData?.isStandaloneProp || obj.userData?.isWalkingAgent) {
    return 'character';
  }
  return 'object';
}

function getDirectorTargetLabel(obj) {
  if (!obj) return '';
  if (obj.userData?.propLabel) return obj.userData.propLabel;
  if (obj.userData?.polyforkLabel) return obj.userData.polyforkLabel;
  if (obj.userData?.agentLabel) return obj.userData.agentLabel;
  return prettyNodeName(obj.name || '(未命名)', 0, 1);
}

const _dirTmpQuat = new THREE.Quaternion();
const _dirTmpFwd = new THREE.Vector3();

function getDirectorTargetFramingInfo(mode, obj) {
  if (!obj || !isObjectAttachedToScene(obj) || !isNodeVisible(obj)) {
    return { valid: false };
  }
  if (classifyDirectorTarget(obj) !== mode) {
    return { valid: false };
  }
  obj.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(obj);
  if (bounds.isEmpty()) return { valid: false };
  let facingYaw = 0;
  if (mode === 'character') {
    obj.getWorldQuaternion(_dirTmpQuat);
    _dirTmpFwd.set(0, 0, 1).applyQuaternion(_dirTmpQuat);
    if (_dirTmpFwd.x * _dirTmpFwd.x + _dirTmpFwd.z * _dirTmpFwd.z > 1e-6) {
      facingYaw = Math.atan2(_dirTmpFwd.x, _dirTmpFwd.z);
    }
  }
  return {
    valid: true,
    bounds,
    isCharacter: mode === 'character',
    facingYaw,
    label: getDirectorTargetLabel(obj),
  };
}

function listDirectorTargets(mode) {
  const results = [];
  if (mode === 'character') {
    for (const prop of propSystem.items) {
      if (!isObjectAttachedToScene(prop) || !isNodeVisible(prop)) continue;
      const label = prop.userData?.propLabel || prop.name || '人物模型';
      results.push({
        object: prop,
        label,
        rawName: prop.name || '',
        category: '人物模型',
      });
    }
    for (const agent of agentSystem.items) {
      if (!isObjectAttachedToScene(agent) || !isNodeVisible(agent)) continue;
      const label = agent.userData?.agentLabel || '走动人物';
      results.push({
        object: agent,
        label,
        rawName: agent.name || '',
        category: '走动人物',
      });
    }
    return results;
  }

  if (mode === 'object' && modelRoot) {
    const meshes = [];
    const nameCounts = new Map();
    modelRoot.traverse((o) => {
      if (!o.isMesh || !isNodeVisible(o)) return;
      const raw = o.name || '(未命名)';
      meshes.push({ obj: o, raw });
      nameCounts.set(raw, (nameCounts.get(raw) || 0) + 1);
    });
    const seenCounts = new Map();
    for (const { obj, raw } of meshes) {
      const total = nameCounts.get(raw) || 1;
      const dupIdx = seenCounts.get(raw) || 0;
      seenCounts.set(raw, dupIdx + 1);
      const key = layerKeyOf(raw);
      results.push({
        object: obj,
        label: prettyNodeName(raw, dupIdx, total),
        rawName: raw,
        category: LAYER_LABELS[key] || '其他',
      });
    }
    results.sort((a, b) => {
      const catCmp = a.category.localeCompare(b.category, 'zh');
      if (catCmp !== 0) return catCmp;
      return a.label.localeCompare(b.label, 'zh', { numeric: true });
    });
  }
  return results;
}

function computePresetPose(key, aspect = camera.aspect, fovDeg = camera.fov, options = null) {
  const params = (aspect === camera.aspect && fovDeg === camera.fov)
    ? getFramingProjectionParams(aspect, fovDeg)
    : { aspect, fovDeg };
  const targetBounds = options?.bounds || modelBounds;
  return computePresetPoseForBounds(THREE, key, targetBounds, params.aspect, params.fovDeg, options);
}

const _rollAxisZ = new THREE.Vector3(0, 0, 1);
const _rollQ = new THREE.Quaternion();
const _worldUp = new THREE.Vector3(0, 1, 0);
const _tmpCamFwd = new THREE.Vector3();
const _tmpCamUp = new THREE.Vector3();
const _tmpCamRight = new THREE.Vector3();
const _tmpLevelUp = new THREE.Vector3();
const _tmpCross = new THREE.Vector3();
const _tmpLookMat = new THREE.Matrix4();
let tiltTargetKind = 'slot'; // 'slot' | 'shot' | 'free'

function normalizeRollDeg(deg) {
  let d = Number(deg);
  if (!Number.isFinite(d)) return 0;
  d = ((d + 180) % 360 + 360) % 360 - 180;
  if (d === -180 && Number(deg) > 0) d = 180;
  if (Math.abs(d) < 0.05) return 0;
  return THREE.MathUtils.clamp(Math.round(d), -180, 180);
}

function formatRollDeg(deg) {
  const n = normalizeRollDeg(deg);
  if (n === 0) return '0°';
  return `${n > 0 ? '+' : ''}${n}°`;
}

function computeLevelQuaternion(pos, target) {
  _tmpLookMat.lookAt(pos, target, _worldUp);
  return new THREE.Quaternion().setFromRotationMatrix(_tmpLookMat);
}

function applyRollToQuaternion(levelQuat, rollDeg) {
  const q = levelQuat.clone().normalize();
  const norm = normalizeRollDeg(rollDeg);
  if (norm !== 0) {
    _rollQ.setFromAxisAngle(_rollAxisZ, THREE.MathUtils.degToRad(norm));
    q.multiply(_rollQ);
  }
  return q;
}

function extractRollDegFromQuaternion(quat) {
  _tmpCamFwd.set(0, 0, -1).applyQuaternion(quat).normalize();
  _tmpCamRight.crossVectors(_tmpCamFwd, _worldUp);
  if (_tmpCamRight.lengthSq() < 1e-6) return 0;
  _tmpCamRight.normalize();
  _tmpLevelUp.crossVectors(_tmpCamRight, _tmpCamFwd).normalize();
  _tmpCamUp.set(0, 1, 0).applyQuaternion(quat).normalize();
  _tmpCross.crossVectors(_tmpCamUp, _tmpLevelUp);
  const sinA = _tmpCross.dot(_tmpCamFwd);
  const cosA = _tmpLevelUp.dot(_tmpCamUp);
  return normalizeRollDeg(THREE.MathUtils.radToDeg(Math.atan2(sinA, cosA)));
}

function getRollTargetLabel() {
  if (tiltTargetKind === 'shot') {
    const label = storyboardPanel?.getActiveShotLabel?.();
    if (label) return label;
  }
  const slotId = camPreviewGrid?.getActiveSlotId?.() ?? -1;
  if (slotId >= 1) return `机位${slotId}`;
  return '当前视角';
}

function syncCamRollUI() {
  const slider = $('camRoll');
  const out = $('camRollOut');
  const resetBtn = $('btnResetCamRoll');
  const targetEl = $('camRollTarget');
  const r = normalizeRollDeg(state.camRoll);
  if (slider && document.activeElement !== slider) {
    slider.value = String(r);
  }
  if (out) {
    out.textContent = formatRollDeg(r);
    out.classList.toggle('is-tilted', r !== 0);
  }
  if (resetBtn) {
    resetBtn.disabled = r === 0;
  }
  if (targetEl) {
    targetEl.textContent = getRollTargetLabel();
  }
}

function applyCurrentRollToCamera() {
  if (state.camMode === 'fly') {
    camera.quaternion.setFromEuler(
      new THREE.Euler(pitch, yaw, THREE.MathUtils.degToRad(state.camRoll), 'YXZ')
    );
    return;
  }
  camera.up.copy(_worldUp);
  camera.lookAt(orbit.target);
  if (Math.abs(state.camRoll) > 1e-4) {
    _rollQ.setFromAxisAngle(_rollAxisZ, THREE.MathUtils.degToRad(state.camRoll));
    camera.quaternion.multiply(_rollQ);
  }
}

function setCameraRoll(deg, { persistTarget = true, updateThumbnail = false, silent = false } = {}) {
  const next = normalizeRollDeg(deg);
  state.camRoll = next;
  applyCurrentRollToCamera();

  if (persistTarget) {
    if (tiltTargetKind === 'shot' && storyboardPanel?.getActiveShotId?.()) {
      const shot = storyboardPanel.getActiveShot();
      let rolledQuatArr = null;
      if (shot?.camera && Array.isArray(shot.camera.position) && Array.isArray(shot.camera.target)) {
        const sPos = new THREE.Vector3().fromArray(shot.camera.position);
        const sTgt = new THREE.Vector3().fromArray(shot.camera.target);
        const lvlQ = computeLevelQuaternion(sPos, sTgt);
        rolledQuatArr = applyRollToQuaternion(lvlQ, next).toArray();
      } else {
        rolledQuatArr = camera.quaternion.toArray();
      }
      const thumb = updateThumbnail ? captureCleanThumbnail(320, 180) : '';
      storyboardPanel.setActiveShotRoll(next, rolledQuatArr, thumb);
    } else {
      const activeSlotId = camPreviewGrid?.getActiveSlotId?.() ?? -1;
      if (activeSlotId >= 1) {
        const slot = camPreviewGrid.getSlot(activeSlotId);
        let rolledQuat = null;
        if (slot?.customPose) {
          const lvlQ = computeLevelQuaternion(slot.customPose.position, slot.customPose.target);
          rolledQuat = applyRollToQuaternion(lvlQ, next);
        }
        camPreviewGrid.setSlotRoll(activeSlotId, next, rolledQuat);
      }
    }
  }

  syncCamRollUI();
  if (!silent) {
    flash(`水平倾斜：${formatRollDeg(next)}（仅影响${getRollTargetLabel()}）`);
  }
}

/**
 * 精确框取：把包围盒 8 角投影到相机基，解出刚好装下所有角的距离。
 * 对任意尺寸/任意朝向模型都适用。
 */
function frameModel(dir, pad = 0.12, rollDeg = 0) {
  const pose = computeFramingPose(dir, pad, camera.aspect, camera.fov);
  if (!pose) return;
  state.camRoll = normalizeRollDeg(rollDeg);
  camera.up.copy(_worldUp);
  camera.position.copy(pose.position);
  orbit.target.copy(pose.target);
  camera.lookAt(pose.target);
  if (state.camRoll !== 0) {
    _rollQ.setFromAxisAngle(_rollAxisZ, THREE.MathUtils.degToRad(state.camRoll));
    camera.quaternion.multiply(_rollQ);
  }
  syncFlyFromCamera();
  syncCamRollUI();
}

/** 站进模型内部：高度取包围盒 30%，朝最长水平轴方向看向中心。 */
function frameInside(rollDeg = 0) {
  const pose = computeInsidePose();
  if (!pose) return;
  state.camRoll = normalizeRollDeg(rollDeg);
  camera.up.copy(_worldUp);
  camera.position.copy(pose.position);
  orbit.target.copy(pose.target);
  camera.lookAt(orbit.target);
  if (state.camRoll !== 0) {
    _rollQ.setFromAxisAngle(_rollAxisZ, THREE.MathUtils.degToRad(state.camRoll));
    camera.quaternion.multiply(_rollQ);
  }
  syncFlyFromCamera();
  syncCamRollUI();
}

function getMeshIndexOf(target) {
  if (!modelRoot || !target) return -1;
  let idx = 0;
  let found = -1;
  modelRoot.traverse((o) => {
    if (!o.isMesh || found !== -1) return;
    if (o === target) found = idx;
    idx += 1;
  });
  return found;
}

function findMeshByNameOrIndex(rawName, meshIndex = -1, options = null) {
  const hintLabel = typeof options?.label === 'string' ? options.label.trim() : '';
  const hintKind = options?.kind || '';

  // 1. 优先匹配手动摆放的人物模型
  if ((rawName && rawName.startsWith('prop_character_')) || hintKind === 'character') {
    if (rawName) {
      const byName = propSystem.items.find((p) => p.name === rawName);
      if (byName) return byName;
    }
    if (hintLabel) {
      const byLabel = propSystem.items.find((p) => (p.userData?.propLabel || '') === hintLabel);
      if (byLabel) return byLabel;
    }
  }

  // 2. 匹配场景中的走动人物
  if ((rawName && rawName.startsWith('agent_character_')) || hintKind === 'character') {
    if (rawName) {
      const agentByName = agentSystem.items.find((a) => a.name === rawName);
      if (agentByName) return agentByName;
    }
    if (hintLabel) {
      const agentByLabel = agentSystem.items.find((a) => (a.userData?.agentLabel || '') === hintLabel);
      if (agentByLabel) return agentByLabel;
    }
  }

  if (!modelRoot) return null;
  let idx = 0;
  let byIndex = null;
  let byName = null;
  modelRoot.traverse((o) => {
    if (!o.isMesh) return;
    if (meshIndex >= 0 && idx === meshIndex) byIndex = o;
    if (rawName && !byName && o.name === rawName) byName = o;
    idx += 1;
  });
  if (byIndex && (!rawName || byIndex.name === rawName)) return byIndex;
  return byName || byIndex;
}

function captureSceneStateSnapshot() {
  const hiddenMeshIndices = [];
  if (modelRoot) {
    let idx = 0;
    modelRoot.traverse((o) => {
      if (!o.isMesh) return;
      if (!o.visible) hiddenMeshIndices.push(idx);
      idx += 1;
    });
  }
  return {
    layerPreset: layerSystem.preset || 'all',
    hiddenMeshIndices,
    clipOn: Boolean(layerSystem.clipOn),
    clipHeight: +($('clipHeight')?.value || 45),
    lensAspect: state.lensAspect,
    showFrameGuide: Boolean(state.showFrameGuide),
    frameBlackout: Boolean(state.frameBlackout),
    placedProps: serializePlacedProps(),
  };
}

function restoreSceneStateSnapshot(sceneState, { includeLayers = true, includeProps = true } = {}) {
  if (!sceneState) return;
  if (includeProps && Array.isArray(sceneState.placedProps)) {
    restorePlacedProps(sceneState.placedProps, { silent: true });
  }
  if (!includeLayers || !modelRoot) return;
  if (Array.isArray(sceneState.hiddenMeshIndices)) {
    const hiddenSet = new Set(sceneState.hiddenMeshIndices);
    let idx = 0;
    modelRoot.traverse((o) => {
      if (!o.isMesh) return;
      o.visible = !hiddenSet.has(idx);
      idx += 1;
    });
    layerSystem.preset = sceneState.layerPreset || 'custom';
    layerSystem.groups.forEach((g) => {
      syncGroupCheckbox(g);
      g.nodeChecks.forEach((c, i) => {
        if (g.nodes[i]) {
          c.checked = g.nodes[i].visible;
          c.indeterminate = false;
        }
      });
    });
    document.querySelectorAll('#layerPresets button').forEach((b) => {
      b.classList.toggle('on', b.dataset.layer === layerSystem.preset);
    });
    updateBoxHelper();
  }
  layerSystem.clipOn = Boolean(sceneState.clipOn);
  if ($('chkClip')) $('chkClip').checked = layerSystem.clipOn;
  if ($('clipHeight') && sceneState.clipHeight != null) {
    $('clipHeight').value = String(sceneState.clipHeight);
  }
  applyClip();
}

function captureCleanThumbnail(thumbW = 320, thumbH = 180) {
  const savedTransformVis = transformHelper.visible;
  transformHelper.visible = false;
  jointGizmo?.setSuppressed(true);
  selectionOutline.setSuppressed(true);
  renderFrame();
  let dataUrl = '';
  try {
    const out = document.createElement('canvas');
    out.width = thumbW;
    out.height = thumbH;
    const ctx = out.getContext('2d');
    const srcW = canvas.width || VIEW_W;
    const srcH = canvas.height || VIEW_H;
    const targetAspect = state.showFrameGuide ? getLensAspectValue() : (thumbW / thumbH);
    const { sx, sy, sw, sh } = computeCropRect(srcW, srcH, targetAspect);
    ctx.fillStyle = '#141415';
    ctx.fillRect(0, 0, thumbW, thumbH);
    const boxAspect = thumbW / thumbH;
    const cropAspect = sw / Math.max(1, sh);
    let dw = thumbW, dh = thumbH, dx = 0, dy = 0;
    if (cropAspect > boxAspect) {
      dh = Math.max(1, Math.round(thumbW / cropAspect));
      dy = Math.round((thumbH - dh) / 2);
    } else if (cropAspect < boxAspect) {
      dw = Math.max(1, Math.round(thumbH * cropAspect));
      dx = Math.round((thumbW - dw) / 2);
    }
    ctx.drawImage(canvas, sx, sy, sw, sh, dx, dy, dw, dh);
    dataUrl = out.toDataURL('image/jpeg', 0.84);
  } catch {
    dataUrl = '';
  } finally {
    transformHelper.visible = savedTransformVis;
    jointGizmo?.setSuppressed(false);
    selectionOutline.setSuppressed(Boolean(state.cleanPreview || camPreviewGrid?.isSwapped?.()));
    renderFrame();
  }
  return dataUrl;
}

async function pickSupportedVideoEncoderConfig(width, height, fps) {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') return null;
  const candidates = ['avc1.4d0028', 'avc1.640028', 'avc1.42001f'];
  const bitrate = Math.min(8_000_000, Math.max(2_000_000, Math.round(width * height * fps * 0.16)));
  for (const codec of candidates) {
    try {
      const support = await VideoEncoder.isConfigSupported({
        codec,
        width,
        height,
        bitrate,
        framerate: fps,
      });
      if (support?.supported) {
        return {
          codec,
          width,
          height,
          bitrate,
          framerate: fps,
          latencyMode: 'quality',
        };
      }
    } catch {
      // 忽略当前 codec 不支持
    }
  }
  return null;
}

async function exportTimelineAnimationVideo({ onProgress, signal } = {}) {
  if (!animationTimeline) {
    throw new Error('动画时间轴尚未就绪');
  }
  const tlState = animationTimeline.getState?.() || {};
  const fps = 24;
  const duration = Math.max(0.5, Number(tlState.duration) || 6);
  const totalFrames = Math.max(2, Math.round(duration * fps));

  const srcW = Math.max(2, canvas.width || VIEW_W || 1280);
  const srcH = Math.max(2, canvas.height || VIEW_H || 720);
  const targetAspect = state.showFrameGuide ? getLensAspectValue() : (srcW / srcH);
  const { sx, sy, sw, sh } = computeCropRect(srcW, srcH, targetAspect);

  const cropAspect = sw / Math.max(1, sh);
  const maxW = 1280;
  const maxH = 720;
  let outW = sw;
  let outH = sh;
  if (outW > maxW) {
    outW = maxW;
    outH = Math.round(outW / cropAspect);
  }
  if (outH > maxH) {
    outH = maxH;
    outW = Math.round(outH * cropAspect);
  }
  outW = Math.max(2, Math.floor(outW / 2) * 2);
  outH = Math.max(2, Math.floor(outH / 2) * 2);

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const outCtx = outCanvas.getContext('2d', { alpha: false });
  if (!outCtx) throw new Error('无法创建离屏导出画布');

  const wasPlaying = Boolean(tlState.isPlaying);
  const savedTime = Number(tlState.currentTime) || 0;
  const savedCamPos = camera.position.clone();
  const savedCamQuat = camera.quaternion.clone();
  const savedTarget = orbit.target.clone();
  const savedFov = camera.fov;
  const savedRoll = state.camRoll;
  const savedTransformVis = transformHelper.visible;
  const savedAutoOrbit = orbit.autoRotate;

  const throwIfAborted = () => {
    if (signal?.aborted) {
      const abortErr = new Error('导出已取消');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
  };

  const renderFrameToOutCanvas = (frameIdx) => {
    const t = totalFrames > 1 ? Math.min(duration, (frameIdx / (totalFrames - 1)) * duration) : 0;
    animationTimeline.seekTo(t, { apply: true, notifyShot: false });
    if (state.matViewMode === 'hologram' && hologramOverrideMat) {
      hologramOverrideMat.uniforms.uTime.value = t;
    }
    renderSingleMainFrame();
    outCtx.fillStyle = '#0d0d0e';
    outCtx.fillRect(0, 0, outW, outH);
    outCtx.drawImage(canvas, sx, sy, sw, sh, 0, 0, outW, outH);
  };

  try {
    if (wasPlaying) animationTimeline.pause?.();
    orbit.autoRotate = false;
    transformHelper.visible = false;
    jointGizmo?.setSuppressed(true);
    selectionOutline.setSuppressed(true);

    const encConfig = await pickSupportedVideoEncoderConfig(outW, outH, fps);
    if (encConfig) {
      const target = new ArrayBufferTarget();
      const muxer = new Muxer({
        target,
        video: {
          codec: 'avc',
          width: outW,
          height: outH,
        },
        fastStart: 'in-memory',
      });
      let encodeError = null;
      const encoder = new VideoEncoder({
        output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
        error: (err) => {
          encodeError = err || new Error('视频编码器错误');
        },
      });
      encoder.configure(encConfig);
      const frameDurationUs = Math.round(1_000_000 / fps);

      try {
        for (let i = 0; i < totalFrames; i += 1) {
          throwIfAborted();
          if (encodeError) throw encodeError;
          renderFrameToOutCanvas(i);
          const timestampUs = i * frameDurationUs;
          const vFrame = new VideoFrame(outCanvas, {
            timestamp: timestampUs,
            duration: frameDurationUs,
          });
          encoder.encode(vFrame, { keyFrame: i % (fps * 2) === 0 });
          vFrame.close();

          onProgress?.({
            phase: 'render',
            current: i + 1,
            total: totalFrames,
            ratio: ((i + 1) / totalFrames) * 0.92,
          });
          // 让出主线程以保持进度条刷新与取消按钮响应
          while (encoder.encodeQueueSize > 8 && !encodeError && !signal?.aborted) {
            await new Promise((r) => setTimeout(r, 8));
          }
          await new Promise((r) => setTimeout(r, 0));
        }

        throwIfAborted();
        if (encodeError) throw encodeError;
        onProgress?.({ phase: 'mux', current: totalFrames, total: totalFrames, ratio: 0.96 });
        await encoder.flush();
        if (encodeError) throw encodeError;
        muxer.finalize();
      } finally {
        try {
          if (encoder.state !== 'closed') encoder.close();
        } catch {
          // 忽略关闭异常
        }
      }

      const blob = new Blob([target.buffer], { type: 'video/mp4' });
      onProgress?.({ phase: 'mux', current: totalFrames, total: totalFrames, ratio: 1 });
      return { blob, ext: 'mp4', width: outW, height: outH, fps, duration, frames: totalFrames };
    }

    // 回退方案：浏览器不支持 WebCodecs H.264 时使用 MediaRecorder
    if (typeof MediaRecorder === 'undefined' || typeof outCanvas.captureStream !== 'function') {
      throw new Error('当前浏览器不支持视频编码导出，请使用新版 Chrome 或 Edge');
    }
    const mimeCandidates = [
      { mime: 'video/mp4;codecs=avc1', ext: 'mp4' },
      { mime: 'video/mp4', ext: 'mp4' },
      { mime: 'video/webm;codecs=vp9', ext: 'webm' },
      { mime: 'video/webm;codecs=vp8', ext: 'webm' },
      { mime: 'video/webm', ext: 'webm' },
    ];
    const picked = mimeCandidates.find((c) => MediaRecorder.isTypeSupported(c.mime)) || { mime: '', ext: 'webm' };
    const stream = outCanvas.captureStream(0);
    const track = stream.getVideoTracks()[0];
    const chunks = [];
    const recorder = new MediaRecorder(
      stream,
      picked.mime ? { mimeType: picked.mime, videoBitsPerSecond: 4_000_000 } : { videoBitsPerSecond: 4_000_000 }
    );
    const stopPromise = new Promise((resolve, reject) => {
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };
      recorder.onerror = (e) => reject(e.error || new Error('录制视频失败'));
      recorder.onstop = () => resolve();
    });
    recorder.start();
    const frameIntervalMs = Math.round(1000 / fps);
    try {
      for (let i = 0; i < totalFrames; i += 1) {
        throwIfAborted();
        renderFrameToOutCanvas(i);
        if (typeof track?.requestFrame === 'function') track.requestFrame();
        onProgress?.({
          phase: 'render',
          current: i + 1,
          total: totalFrames,
          ratio: ((i + 1) / totalFrames) * 0.95,
        });
        await new Promise((r) => setTimeout(r, frameIntervalMs));
      }
      throwIfAborted();
      onProgress?.({ phase: 'mux', current: totalFrames, total: totalFrames, ratio: 0.98 });
    } finally {
      if (recorder.state !== 'inactive') recorder.stop();
      await stopPromise;
      stream.getTracks().forEach((t) => t.stop());
    }
    const finalMime = picked.mime || 'video/webm';
    const blob = new Blob(chunks, { type: finalMime });
    onProgress?.({ phase: 'mux', current: totalFrames, total: totalFrames, ratio: 1 });
    return { blob, ext: picked.ext, width: outW, height: outH, fps, duration, frames: totalFrames };
  } finally {
    transformHelper.visible = savedTransformVis;
    orbit.autoRotate = savedAutoOrbit;
    jointGizmo?.setSuppressed(false);
    selectionOutline.setSuppressed(Boolean(state.cleanPreview || camPreviewGrid?.isSwapped?.()));
    animationTimeline.seekTo(savedTime, { apply: true, notifyShot: false });
    camera.position.copy(savedCamPos);
    camera.quaternion.copy(savedCamQuat);
    orbit.target.copy(savedTarget);
    camera.fov = savedFov;
    camera.updateProjectionMatrix();
    state.camRoll = savedRoll;
    if (wasPlaying) animationTimeline.play?.();
    renderFrame();
  }
}

function inferCurrentShotSize() {
  if (!modelBounds.isEmpty() && state.camMode === 'fly' && modelBounds.containsPoint(camera.position) && !selectedObject) {
    return '入内';
  }
  const targetBounds = selectedObject
    ? (() => {
        selectedObject.updateMatrixWorld(true);
        const b = new THREE.Box3().setFromObject(selectedObject);
        return b.isEmpty() ? modelBounds : b;
      })()
    : modelBounds;
  if (!targetBounds || targetBounds.isEmpty()) return '全景';

  if (Math.abs(state.camRoll) >= 8) return '荷兰角';

  const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
  if (fwd.y < -0.88) return '顶拍';
  if (fwd.y < -0.68) return '鸟瞰';

  const center = targetBounds.getCenter(new THREE.Vector3());
  const size = targetBounds.getSize(new THREE.Vector3());
  const dist = Math.max(camera.position.distanceTo(center), 0.05);
  const vH = 2 * dist * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
  const span = Math.max(size.y, size.length() * 0.55);
  const ratio = span / Math.max(vH, 1e-4);

  if (ratio < 0.58) return '远景';
  if (ratio < 0.92) return '全景';
  if (ratio < 1.38) return '中景';
  if (ratio < 2.15) return '近景';
  if (ratio < 3.10) return '特写';
  return '大特写';
}

function frameTargetWithShotSize(shotKey) {
  cancelCameraTransition();
  cancelStoryboardMove();
  clearScopedPerspectiveIfActive();
  const preset = ALL_CAM_PRESETS[shotKey];
  if (!preset) return;
  let targetBounds = modelBounds;
  let label = '整场景';
  if (selectedObject) {
    selectedObject.updateMatrixWorld(true);
    const objBox = new THREE.Box3().setFromObject(selectedObject);
    if (!objBox.isEmpty()) {
      targetBounds = objBox;
      label = getDirectorTargetLabel(selectedObject) || '(未命名)';
    }
  }
  if (!targetBounds || targetBounds.isEmpty()) {
    flash('请先载入 GLB 模型');
    return;
  }
  const center = targetBounds.getCenter(new THREE.Vector3());
  const dir = camera.position.clone().sub(center);
  if (dir.lengthSq() < 1e-6) {
    dir.set(...(preset.dir || [-0.45, 0.25, -0.86]));
  }
  const frameParams = getFramingProjectionParams(camera.aspect, camera.fov);
  const pose = computeFramingPoseForBounds(
    THREE,
    targetBounds,
    dir,
    preset.pad ?? 0.12,
    frameParams.aspect,
    frameParams.fovDeg,
    preset.targetYRatio || 0
  );
  if (!pose) return;
  camera.up.copy(_worldUp);
  camera.position.copy(pose.position);
  orbit.target.copy(pose.target);
  camera.lookAt(pose.target);
  setCamMode('orbit');
  applyCurrentRollToCamera();
  syncFlyFromCamera();
  orbit.update();
  applyCurrentRollToCamera();
  document.querySelectorAll('#camPresets button').forEach((b) => b.classList.remove('on'));
  flash(`已定景别：${label} · ${preset.label}`);
}

function applyCamera(key, { rollOverride = null, preserveSlotId = null, fromStoryboard = false, framingOverride = null } = {}) {
  cancelCameraTransition();
  cancelStoryboardMove();
  const p = CAM_PRESETS[key];
  if (!p) return;
  const targetRoll = rollOverride != null ? normalizeRollDeg(rollOverride) : normalizeRollDeg(p.roll ?? 0);
  if (!fromStoryboard) {
    storyboardPanel?.clearActiveShot?.();
    if (preserveSlotId == null) {
      clearScopedPerspectiveIfActive();
    }
  }
  state.camRoll = targetRoll;
  if (framingOverride && framingOverride.valid && framingOverride.bounds) {
    const pose = computePresetPose(key, camera.aspect, camera.fov, {
      bounds: framingOverride.bounds,
      isCharacter: framingOverride.isCharacter,
      facingYaw: framingOverride.facingYaw,
      avoidInside: true,
    });
    if (pose) {
      camera.up.copy(_worldUp);
      camera.position.copy(pose.position);
      orbit.target.copy(pose.target);
      camera.lookAt(pose.target);
      if (targetRoll !== 0) {
        _rollQ.setFromAxisAngle(_rollAxisZ, THREE.MathUtils.degToRad(targetRoll));
        camera.quaternion.multiply(_rollQ);
      }
      syncFlyFromCamera();
    }
    setCamMode('orbit');
  } else if (key === 'inside') {
    frameInside(targetRoll);
    setCamMode(p.mode);
  } else {
    const pose = computePresetPose(key, camera.aspect, camera.fov);
    if (pose) {
      camera.up.copy(_worldUp);
      camera.position.copy(pose.position);
      orbit.target.copy(pose.target);
      camera.lookAt(pose.target);
      if (targetRoll !== 0) {
        _rollQ.setFromAxisAngle(_rollAxisZ, THREE.MathUtils.degToRad(targetRoll));
        camera.quaternion.multiply(_rollQ);
      }
      syncFlyFromCamera();
    }
    setCamMode(p.mode);
  }
  if (state.camMode === 'orbit') {
    const prevDamp = orbit.enableDamping;
    orbit.enableDamping = false;
    orbit.update();
    orbit.enableDamping = prevDamp;
    applyCurrentRollToCamera();
  }
  document.querySelectorAll('#camPresets button').forEach((b) => b.classList.toggle('on', b.dataset.cam === key));
  if (preserveSlotId == null) {
    const matchedSlot = camPreviewGrid?.syncActiveFromPreset(key);
    tiltTargetKind = matchedSlot ? 'slot' : 'free';
  } else {
    tiltTargetKind = 'slot';
  }
  syncCamRollUI();
}

/* ============================================================
 * 相机模式：穿透漫游（无碰撞） / 轨道
 * ==========================================================*/
let yaw = 0, pitch = 0;
const keys = new Set();

function syncFlyFromCamera({ syncRoll = false } = {}) {
  const e = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ');
  yaw = e.y;
  pitch = e.x;
  if (syncRoll) {
    state.camRoll = extractRollDegFromQuaternion(camera.quaternion);
    syncCamRollUI();
  }
}

function syncRoHint() {
  const el = $('roHint');
  if (!el) return;
  if (state.camMode === 'orbit') {
    el.textContent = state.autoOrbit
      ? '自动环绕展示中 · 左键拖拽调整角度 · 右键平移 · 滚轮缩放'
      : '左键旋转 · 右键平移 · 滚轮前后移动';
  } else {
    el.textContent = '左键转向 · 右键位移 · WASD 移动 · Q/E 升降';
  }
}

function syncAutoOrbitUI() {
  const btn = $('btnToggleAutoOrbit');
  if (!btn) return;
  btn.classList.toggle('on', state.autoOrbit);
  btn.setAttribute('aria-pressed', String(state.autoOrbit));
}

function setAutoOrbit(on, { silent = false } = {}) {
  const next = Boolean(on);
  state.autoOrbit = next;
  orbit.autoRotate = next;
  syncAutoOrbitUI();

  if (next) {
    cancelStoryboardMove();
    if (state.camMode !== 'orbit') {
      const center = modelBounds && !modelBounds.isEmpty()
        ? modelBounds.getCenter(new THREE.Vector3())
        : new THREE.Vector3(0, 0, 0);
      const forwardDir = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
      const toCenter = center.clone().sub(camera.position);
      const dist = toCenter.length();
      const dot = dist > 1e-4 ? forwardDir.dot(toCenter.clone().divideScalar(dist)) : -1;
      const sizeLen = modelBounds && !modelBounds.isEmpty()
        ? modelBounds.getSize(new THREE.Vector3()).length()
        : 4;
      const insideBounds = modelBounds && !modelBounds.isEmpty() && modelBounds.containsPoint(camera.position);

      setCamMode('orbit');
      if (!insideBounds && dot > 0.45 && dist > Math.max(0.4, sizeLen * 0.15)) {
        orbit.target.copy(center);
        camera.lookAt(center);
        orbit.update();
        syncFlyFromCamera();
      } else {
        frameModel(new THREE.Vector3(-0.62, 0.62, -0.78), 0.12);
        camPreviewGrid?.syncActiveFromPreset('overview');
      }
    } else {
      if (orbit.target.distanceToSquared(camera.position) < 1e-4 && modelBounds && !modelBounds.isEmpty()) {
        orbit.target.copy(modelBounds.getCenter(new THREE.Vector3()));
      }
      orbit.update();
    }
    if (!silent) flash('已开启自动环绕旋转 (O)');
  } else {
    if (!silent) flash('已关闭自动环绕旋转 (O)');
  }
  syncRoHint();
  storyboardPanel?.refreshContextStrip();
}

function setCamMode(mode) {
  const prev = state.camMode;
  state.camMode = mode;
  orbit.enabled = mode === 'orbit';
  if (mode === 'fly') {
    if (prev !== 'fly') syncFlyFromCamera();
    if (state.autoOrbit) {
      state.autoOrbit = false;
      orbit.autoRotate = false;
      syncAutoOrbitUI();
    }
  }
  document.querySelectorAll('#segCameraMode button').forEach((b) => b.classList.toggle('on', b.dataset.mode === mode));
  $('modeHint').textContent = mode === 'fly'
    ? '穿透漫游：滚轮前后移动相机 · 左键拖拽转向 · 右键拖拽位移 · WASD 移动 · Q/E 升降 · Shift 加速。无碰撞。'
    : '轨道模式：滚轮前后移动相机 · 左键旋转 · 右键平移。相机绕模型外部运动。';
  syncRoHint();
  storyboardPanel?.refreshContextStrip();
}

/* ---------- 分镜机位平滑过渡（Lerp）与运镜控制器 ---------- */
let cameraTransition = null;
let storyboardMoveAnim = null;

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function easeInOutSine(t) {
  return -(Math.cos(Math.PI * t) - 1) / 2;
}

const SHOT_SIZE_CONFIG = {
  // 与左侧「常用景别与机位」一一对应（含荷兰角）
  '远景':     { key: 'long_shot',       pad: 0.85,  targetYRatio: 0,    mode: 'orbit' },
  '全景':     { key: 'full_shot',       pad: 0.22,  targetYRatio: 0,    mode: 'orbit' },
  '中景':     { key: 'medium_shot',     pad: -0.22, targetYRatio: 0.05, mode: 'orbit' },
  '近景':     { key: 'close_shot',      pad: -0.45, targetYRatio: 0.12, mode: 'orbit' },
  '特写':     { key: 'closeup',         pad: -0.62, targetYRatio: 0.18, mode: 'orbit' },
  '大特写':   { key: 'extreme_closeup', pad: -0.76, targetYRatio: 0.22, mode: 'orbit' },
  '俯拍':     { key: 'high_angle',      fixedDir: [0.22, 0.78, -0.58],  pad: 0.14,  targetYRatio: 0,    mode: 'orbit' },
  '顶拍':     { key: 'top_down',        fixedDir: [0, 1, 0.0001],       pad: 0.06,  targetYRatio: 0,    mode: 'orbit', roll: 0 },
  '侧拍':     { key: 'side_shot',       fixedDir: [-1, 0.10, 0.05],     pad: 0.12,  targetYRatio: 0,    mode: 'orbit' },
  '反打':     { key: 'reverse_shot',    fixedDir: [0.25, 0.12, 0.96],   pad: 0.05,  targetYRatio: 0,    mode: 'orbit' },
  '正面':     { key: 'front_shot',      fixedDir: [0, 0.08, -1],        pad: 0.08,  targetYRatio: 0,    mode: 'orbit' },
  '过肩':     { key: 'over_shoulder',   fixedDir: [-0.52, 0.22, 0.82],  pad: -0.18, targetYRatio: 0.10, mode: 'orbit' },
  '低角度':   { key: 'low_angle',       fixedDir: [0.26, -0.22, -0.94], pad: 0.14,  targetYRatio: 0.12, mode: 'orbit' },
  '鸟瞰':     { key: 'birds_eye',       fixedDir: [0.58, 0.92, -0.58],  pad: 0.38,  targetYRatio: 0,    mode: 'orbit', roll: 0 },
  '侧俯45°':  { key: 'iso45',           fixedDir: [0.72, 0.52, 0.55],   pad: 0.12,  targetYRatio: 0,    mode: 'orbit' },
  '平视':     { key: 'eye_level',       fixedDir: [0.18, 0.01, -0.98],  pad: 0.10,  targetYRatio: 0,    mode: 'orbit', roll: 0 },
  '荷兰角':   { key: 'dutch_angle',     fixedDir: [-0.46, 0.08, -0.88], pad: 0.06,  targetYRatio: 0,    mode: 'orbit', roll: 15 },
  // 兼容旧版存档名称
  '大远景':   { key: 'long_shot',       pad: 1.55,  targetYRatio: 0,    mode: 'orbit' },
  '中近景':   { key: 'close_shot',      pad: -0.34, targetYRatio: 0.09, mode: 'orbit' },
  '俯视':     { key: 'top',             fixedDir: [0, 1, 0.0001],       pad: 0.10,  targetYRatio: 0,    mode: 'orbit', roll: 0 },
  '入内':     { key: 'inside',          mode: 'fly' },
};

function parseShotDurationMs(durStr) {
  const n = parseFloat(String(durStr || '3.0s'));
  return Number.isFinite(n) && n > 0 ? Math.max(1200, Math.round(n * 1000)) : 3000;
}

function resolveShotTargetBounds(shot) {
  let obj = null;
  if (
    shot?.subjectRawName
    || shot?.subjectLabel
    || (typeof shot?.subjectMeshIndex === 'number' && shot.subjectMeshIndex >= 0)
  ) {
    obj = findMeshByNameOrIndex(shot.subjectRawName, shot.subjectMeshIndex, {
      label: shot.subjectLabel,
      kind: shot.subjectKind,
    });
  }
  if (!obj && selectedObject) {
    obj = selectedObject;
  }
  if (obj) {
    obj.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(obj);
    if (!box.isEmpty()) {
      return {
        bounds: box,
        object: obj,
        isTargetObject: true,
        kind: classifyDirectorTarget(obj) || 'object',
        label: getDirectorTargetLabel(obj) || '(未命名)',
      };
    }
  }
  if (modelBounds && !modelBounds.isEmpty()) {
    return {
      bounds: modelBounds.clone(),
      object: null,
      isTargetObject: false,
      kind: '',
      label: '整场景',
    };
  }
  return null;
}

function computeShotSizeFramingPose(shot) {
  const cfg = SHOT_SIZE_CONFIG[shot?.shotSize] || SHOT_SIZE_CONFIG['全景'];
  const targetInfo = resolveShotTargetBounds(shot);
  if (!targetInfo) return null;

  const { bounds, object, isTargetObject, label } = targetInfo;
  const sensorFrameKey = shot?.camera?.sensorFrame && SENSOR_FRAMES[shot.camera.sensorFrame]
    ? shot.camera.sensorFrame
    : state.sensorFrame;
  const lensAspectKey = shot?.camera?.lensAspect && LENS_ASPECT_MAP[shot.camera.lensAspect]
    ? shot.camera.lensAspect
    : state.lensAspect;
  const focalMm = Number.isFinite(shot?.camera?.focal) && shot.camera.focal > 0
    ? shot.camera.focal
    : state.focal;
  const targetFov = Number.isFinite(shot?.camera?.fov) && shot.camera.fov > 0
    ? shot.camera.fov
    : focalToFov(focalMm, sensorFrameKey);
  const keepRoll = typeof cfg.roll === 'number'
    ? normalizeRollDeg(cfg.roll)
    : (Number.isFinite(shot?.camera?.roll) ? normalizeRollDeg(shot.camera.roll) : normalizeRollDeg(state.camRoll));

  let pose = null;
  let camMode = cfg.mode || 'orbit';

  if (cfg.key === 'inside') {
    if (isTargetObject && object && classifyDirectorTarget(object) === 'character') {
      const fInfo = getDirectorTargetFramingInfo('character', object);
      pose = computePresetPoseForBounds(THREE, 'closeup', bounds, camera.aspect, targetFov, {
        isCharacter: true,
        facingYaw: fInfo?.facingYaw || 0,
        avoidInside: true,
      });
      camMode = 'orbit';
    } else if (isTargetObject) {
      pose = computePresetPoseForBounds(THREE, 'closeup', bounds, camera.aspect, targetFov, { avoidInside: true });
      camMode = 'orbit';
    } else {
      pose = computeInsidePoseForBounds(THREE, bounds);
      camMode = 'fly';
    }
  } else {
    const center = bounds.getCenter(new THREE.Vector3());
    let dir;
    if (cfg.fixedDir) {
      dir = new THREE.Vector3(...cfg.fixedDir);
      if (isTargetObject && object && classifyDirectorTarget(object) === 'character') {
        const fInfo = getDirectorTargetFramingInfo('character', object);
        dir.x = -dir.x;
        dir.z = -dir.z;
        if (fInfo?.facingYaw) {
          dir.applyAxisAngle(_worldUp, fInfo.facingYaw);
        }
      }
    } else if (
      shot?.camera
      && Array.isArray(shot.camera.position) && shot.camera.position.length === 3
      && Array.isArray(shot.camera.target) && shot.camera.target.length === 3
    ) {
      const prevPos = new THREE.Vector3().fromArray(shot.camera.position);
      const prevTgt = new THREE.Vector3().fromArray(shot.camera.target);
      dir = prevPos.sub(prevTgt);
      if (dir.lengthSq() < 1e-6) {
        dir = camera.position.clone().sub(center);
      }
    } else {
      dir = camera.position.clone().sub(center);
    }
    if (dir.lengthSq() < 1e-6) {
      const fallbackPreset = ALL_CAM_PRESETS[cfg.key] || ALL_CAM_PRESETS.full_shot;
      dir.set(...(fallbackPreset.dir || [-0.45, 0.25, -0.86]));
    }
    const frameParams = getFramingProjectionParams(camera.aspect, targetFov);
    pose = computeFramingPoseForBounds(
      THREE,
      bounds,
      dir,
      cfg.pad ?? 0.12,
      frameParams.aspect,
      frameParams.fovDeg,
      cfg.targetYRatio || 0
    );
  }

  if (!pose) return null;
  const levelQ = computeLevelQuaternion(pose.position, pose.target);
  const rolledQ = applyRollToQuaternion(levelQ, keepRoll);
  return {
    position: pose.position,
    target: pose.target,
    quaternion: rolledQ,
    fov: targetFov,
    focal: focalMm,
    roll: keepRoll,
    sensorFrame: sensorFrameKey,
    sensorFrameLabel: (SENSOR_FRAMES[sensorFrameKey] || SENSOR_FRAMES.fullframe).label,
    lensAspect: lensAspectKey,
    camMode,
    subjectObject: object,
    subjectLabel: isTargetObject ? label : '',
    subjectKind: isTargetObject ? targetInfo.kind : '',
    label,
  };
}

function cancelStoryboardMove() {
  if (!storyboardMoveAnim) return;
  storyboardMoveAnim = null;
}

function startStoryboardCameraMove(shot, { durationMs = 2400, fromDropdown = false, loop = false, onComplete = null } = {}) {
  cancelStoryboardMove();
  const moveType = normalizeCameraMove(shot?.cameraMove);
  if (isStaticCameraMove(moveType)) {
    onComplete?.();
    return;
  }
  const basePos = shot?.camera && Array.isArray(shot.camera.position)
    ? new THREE.Vector3().fromArray(shot.camera.position)
    : camera.position.clone();
  const baseTarget = shot?.camera && Array.isArray(shot.camera.target)
    ? new THREE.Vector3().fromArray(shot.camera.target)
    : orbit.target.clone();
  const baseRoll = Number.isFinite(shot?.camera?.roll)
    ? normalizeRollDeg(shot.camera.roll)
    : normalizeRollDeg(state.camRoll);
  const baseFov = Number.isFinite(shot?.camera?.fov) && shot.camera.fov > 0
    ? shot.camera.fov
    : camera.fov;
  const baseMode = shot?.camera?.camMode === 'fly' ? 'fly' : 'orbit';

  const offset = basePos.clone().sub(baseTarget);
  const baseDist = Math.max(offset.length(), 0.25);
  const dirToCam = offset.lengthSq() > 1e-6
    ? offset.clone().normalize()
    : new THREE.Vector3(0, 0, 1);
  const fwd = baseTarget.clone().sub(basePos);
  if (fwd.lengthSq() < 1e-6) {
    fwd.set(0, 0, -1).applyQuaternion(camera.quaternion);
  }
  fwd.normalize();
  const right = new THREE.Vector3().crossVectors(fwd, _worldUp);
  if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
  else right.normalize();

  if (moveType === '无人机俯冲逼近' || moveType === '道具第一视角') {
    setCamMode('fly');
  } else if (baseMode === 'orbit') {
    setCamMode('orbit');
  }

  storyboardMoveAnim = {
    moveType,
    basePos,
    baseTarget,
    baseDist,
    dirToCam,
    fwd,
    right,
    baseRoll,
    baseFov,
    elapsed: 0,
    durationSec: Math.max(0.8, durationMs / 1000),
    loop: Boolean(loop),
    fromDropdown: Boolean(fromDropdown),
    onComplete,
  };
}

function updateStoryboardMove(dt) {
  if (!storyboardMoveAnim) return false;
  const mv = storyboardMoveAnim;
  mv.elapsed += dt;
  const rawT = mv.loop
    ? (mv.elapsed / mv.durationSec)
    : Math.min(1, mv.elapsed / mv.durationSec);
  const eased = mv.loop ? rawT : easeInOutSine(rawT);

  const nextPos = mv.basePos.clone();
  const nextTarget = mv.baseTarget.clone();
  let nextRoll = mv.baseRoll;
  let nextFov = mv.baseFov;

  switch (mv.moveType) {
    case '向上俯仰': {
      // 三脚架固定：从主体偏下平滑向上俯仰到偏上三分之一
      const pitchDeg = THREE.MathUtils.lerp(-14, 10, eased);
      const rotFwd = mv.fwd.clone().applyAxisAngle(mv.right, THREE.MathUtils.degToRad(pitchDeg));
      nextTarget.copy(mv.basePos).addScaledVector(rotFwd, mv.baseDist);
      break;
    }
    case '向右摇镜': {
      // 三脚架固定：自左向右平滑水平摇镜至主体居中
      const yawDeg = THREE.MathUtils.lerp(16, 0, eased);
      const rotFwd = mv.fwd.clone().applyAxisAngle(_worldUp, THREE.MathUtils.degToRad(yawDeg));
      nextTarget.copy(mv.basePos).addScaledVector(rotFwd, mv.baseDist);
      break;
    }
    case '推轨/前推': {
      const dist = THREE.MathUtils.lerp(mv.baseDist, Math.max(0.18, mv.baseDist * 0.64), eased);
      nextPos.copy(mv.baseTarget).addScaledVector(mv.dirToCam, dist);
      break;
    }
    case '拉轨/后拉': {
      const dist = THREE.MathUtils.lerp(mv.baseDist, mv.baseDist * 1.44, eased);
      nextPos.copy(mv.baseTarget).addScaledVector(mv.dirToCam, dist);
      break;
    }
    case '向左横移': {
      const slide = -mv.baseDist * 0.30 * eased;
      nextPos.addScaledVector(mv.right, slide);
      nextTarget.addScaledVector(mv.right, slide);
      break;
    }
    case '斜向跟进': {
      const startOff = mv.dirToCam.clone().multiplyScalar(mv.baseDist * 1.25)
        .applyAxisAngle(_worldUp, THREE.MathUtils.degToRad(-22));
      const endOff = mv.dirToCam.clone().multiplyScalar(Math.max(0.2, mv.baseDist * 0.78));
      nextPos.copy(mv.baseTarget).add(startOff.lerp(endOff, eased));
      break;
    }
    case '平行跟随': {
      const travel = mv.baseDist * 0.32 * (eased - 0.5);
      nextPos.addScaledVector(mv.right, travel);
      nextTarget.addScaledVector(mv.right, travel);
      break;
    }
    case '水平侧滑': {
      const glide = mv.baseDist * 0.28 * eased;
      nextPos.addScaledVector(mv.right, glide);
      nextTarget.addScaledVector(mv.right, glide);
      break;
    }
    case '手持摄影': {
      const t = mv.elapsed;
      const sx = Math.sin(t * 2.7) * 0.012 + Math.sin(t * 6.1) * 0.004;
      const sy = Math.cos(t * 2.1) * 0.010 + Math.sin(t * 5.3) * 0.003;
      const sway = Math.sin(eased * Math.PI * 2) * 0.028;
      nextPos.addScaledVector(mv.right, (sx + sway) * mv.baseDist * 0.35);
      nextPos.addScaledVector(_worldUp, sy * mv.baseDist * 0.35);
      nextTarget.addScaledVector(mv.right, sx * mv.baseDist * 0.22);
      nextTarget.addScaledVector(_worldUp, sy * mv.baseDist * 0.22);
      nextRoll = mv.baseRoll + Math.sin(t * 1.9) * 0.9;
      break;
    }
    case '升降臂上升': {
      const rise = mv.baseDist * 0.28 * eased;
      nextPos.y += rise;
      nextTarget.y += rise * 0.86;
      break;
    }
    case '弧线环绕': {
      const angle = mv.loop
        ? rawT * THREE.MathUtils.degToRad(36)
        : eased * THREE.MathUtils.degToRad(25);
      const orbOffset = mv.dirToCam.clone().multiplyScalar(mv.baseDist).applyAxisAngle(_worldUp, angle);
      nextPos.copy(mv.baseTarget).add(orbOffset);
      break;
    }
    case '无人机俯冲逼近': {
      const startPos = mv.baseTarget.clone()
        .addScaledVector(mv.dirToCam, mv.baseDist * 1.55)
        .addScaledVector(mv.right, mv.baseDist * 0.28);
      startPos.y += mv.baseDist * 0.65;
      const endPos = mv.baseTarget.clone()
        .addScaledVector(mv.dirToCam, Math.max(0.25, mv.baseDist * 0.85));
      endPos.y += mv.baseDist * 0.16;
      nextPos.lerpVectors(startPos, endPos, eased);
      break;
    }
    case '摇臂升降俯拍': {
      const rise = mv.baseDist * 0.56 * eased;
      const forward = mv.baseDist * 0.28 * eased;
      nextPos.addScaledVector(mv.fwd, forward);
      nextPos.y += rise;
      nextTarget.y -= mv.baseDist * 0.08 * eased;
      break;
    }
    case '极速甩镜': {
      // 约前 45% 快速甩动带轻微过冲并迅速稳住
      const p = Math.min(1, rawT / 0.52);
      const snap = p < 1
        ? (1 - Math.pow(1 - p, 3)) + Math.sin(p * Math.PI) * 0.08
        : THREE.MathUtils.lerp(1.03, 1.0, Math.min(1, (rawT - 0.52) / 0.18));
      const yawDeg = THREE.MathUtils.lerp(42, 0, Math.min(1.06, snap));
      const rotFwd = mv.fwd.clone().applyAxisAngle(_worldUp, THREE.MathUtils.degToRad(yawDeg));
      nextTarget.copy(mv.basePos).addScaledVector(rotFwd, mv.baseDist);
      break;
    }
    case '轴向横滚': {
      nextRoll = mv.baseRoll + 20 * eased;
      break;
    }
    case '低角度仰拍': {
      const startPos = mv.basePos.clone().addScaledVector(mv.fwd, -mv.baseDist * 0.18);
      startPos.y = mv.baseTarget.y - mv.baseDist * 0.34;
      const endPos = mv.basePos.clone();
      endPos.y = mv.baseTarget.y - mv.baseDist * 0.16;
      nextPos.lerpVectors(startPos, endPos, eased);
      nextTarget.y = mv.baseTarget.y + mv.baseDist * 0.14 * eased;
      break;
    }
    case '高角度俯拍': {
      const startPos = mv.baseTarget.clone()
        .addScaledVector(mv.dirToCam, mv.baseDist * 1.15);
      startPos.y = mv.baseTarget.y + mv.baseDist * 0.92;
      const endPos = mv.baseTarget.clone()
        .addScaledVector(mv.dirToCam, mv.baseDist * 0.72);
      endPos.y = mv.baseTarget.y + mv.baseDist * 0.78;
      nextPos.lerpVectors(startPos, endPos, eased);
      break;
    }
    case '荷兰角/倾斜构图': {
      const dist = THREE.MathUtils.lerp(mv.baseDist, Math.max(0.2, mv.baseDist * 0.80), eased);
      nextPos.copy(mv.baseTarget).addScaledVector(mv.dirToCam, dist);
      nextRoll = Math.abs(mv.baseRoll) >= 3 ? mv.baseRoll : 15;
      break;
    }
    case '鸟瞰俯视': {
      const h = THREE.MathUtils.lerp(mv.baseDist * 1.18, mv.baseDist * 1.06, eased);
      nextPos.copy(mv.baseTarget).add(new THREE.Vector3(0.0001, h, 0.0001));
      nextRoll = 0;
      break;
    }
    case '虫视仰拍': {
      nextPos.copy(mv.baseTarget).addScaledVector(mv.dirToCam, mv.baseDist * 0.72);
      nextPos.y = mv.baseTarget.y - mv.baseDist * 0.42;
      nextTarget.y = mv.baseTarget.y + mv.baseDist * 0.28;
      nextFov = Math.min(95, Math.max(mv.baseFov, 74));
      break;
    }
    case '光学变焦推近': {
      // 固定机位无视差，仅收窄视角（约放大一倍）
      nextFov = THREE.MathUtils.lerp(mv.baseFov, Math.max(12, mv.baseFov * 0.52), eased);
      break;
    }
    case '光学变焦拉远':
    case '基于锁定首帧的变焦拉远': {
      // 固定机位无视差，仅放宽视角
      nextFov = THREE.MathUtils.lerp(mv.baseFov, Math.min(92, mv.baseFov * 1.68), eased);
      break;
    }
    case '悬浮机位': {
      const sway = Math.sin(eased * Math.PI * 2) * mv.baseDist * 0.08;
      const bob = Math.sin(eased * Math.PI * 2 + Math.PI * 0.5) * mv.baseDist * 0.04;
      nextPos.addScaledVector(mv.right, sway);
      nextPos.y += bob;
      nextTarget.addScaledVector(mv.right, sway * 0.55);
      nextTarget.y += bob * 0.5;
      break;
    }
    case '复合运镜': {
      // 同步弧线环绕 + 前推 + 降至平视
      const angle = THREE.MathUtils.lerp(THREE.MathUtils.degToRad(36), 0, eased);
      const dist = THREE.MathUtils.lerp(mv.baseDist * 1.28, Math.max(0.22, mv.baseDist * 0.84), eased);
      const orbOff = mv.dirToCam.clone().multiplyScalar(dist).applyAxisAngle(_worldUp, angle);
      nextPos.copy(mv.baseTarget).add(orbOff);
      nextPos.y = mv.baseTarget.y + THREE.MathUtils.lerp(mv.baseDist * 0.34, mv.baseDist * 0.05, eased);
      break;
    }
    case '单镜往返推拉': {
      const pingPong = rawT < 0.5
        ? easeInOutSine(rawT * 2)
        : easeInOutSine(1 - (rawT - 0.5) * 2);
      const dist = THREE.MathUtils.lerp(mv.baseDist, Math.max(0.2, mv.baseDist * 0.65), pingPong);
      nextPos.copy(mv.baseTarget).addScaledVector(mv.dirToCam, dist);
      break;
    }
    case '过肩镜头':
    case '大特写': {
      const dist = THREE.MathUtils.lerp(mv.baseDist, Math.max(0.18, mv.baseDist * 0.86), eased);
      nextPos.copy(mv.baseTarget).addScaledVector(mv.dirToCam, dist);
      break;
    }
    case '道具第一视角': {
      const breath = Math.sin(eased * Math.PI * 2) * 0.014 * mv.baseDist;
      nextPos.addScaledVector(_worldUp, breath);
      break;
    }
    default: {
      const dist = THREE.MathUtils.lerp(mv.baseDist, Math.max(0.2, mv.baseDist * 0.82), eased);
      nextPos.copy(mv.baseTarget).addScaledVector(mv.dirToCam, dist);
      break;
    }
  }

  state.camRoll = normalizeRollDeg(nextRoll);
  if (Math.abs(camera.fov - nextFov) > 0.02) {
    camera.fov = nextFov;
    camera.updateProjectionMatrix();
  }
  camera.up.copy(_worldUp);
  camera.position.copy(nextPos);
  orbit.target.copy(nextTarget);
  camera.lookAt(nextTarget);
  if (Math.abs(state.camRoll) > 1e-4) {
    _rollQ.setFromAxisAngle(_rollAxisZ, THREE.MathUtils.degToRad(state.camRoll));
    camera.quaternion.multiply(_rollQ);
  }
  syncFlyFromCamera();

  if (!mv.loop && rawT >= 1) {
    const cb = mv.onComplete;
    storyboardMoveAnim = null;
    syncCamRollUI();
    if (cb) cb();
  }
  return true;
}

function cancelCameraTransition({ complete = false } = {}) {
  if (!cameraTransition) return;
  const cb = complete ? cameraTransition.onComplete : null;
  cameraTransition = null;
  if (cb) cb();
}

function interruptCameraTransitionByUser() {
  if (cameraTransition) {
    cancelCameraTransition();
  }
  if (storyboardMoveAnim) {
    cancelStoryboardMove();
  }
  if (storyboardPanel?.isPlaying()) {
    storyboardPanel.stopPlayback();
  }
  if (animationTimeline?.isDrivingCamera?.()) {
    animationTimeline.pause();
  }
}

function startCameraTransition(targetPose, { durationMs = 720, onComplete = null } = {}) {
  cancelCameraTransition();
  if (!targetPose) {
    onComplete?.();
    return;
  }

  const toPos = Array.isArray(targetPose.position)
    ? new THREE.Vector3().fromArray(targetPose.position)
    : (targetPose.position?.isVector3 ? targetPose.position.clone() : camera.position.clone());
  const toTarget = Array.isArray(targetPose.target)
    ? new THREE.Vector3().fromArray(targetPose.target)
    : (targetPose.target?.isVector3 ? targetPose.target.clone() : orbit.target.clone());

  let toQuat;
  let toRoll;
  if (Array.isArray(targetPose.quaternion) && targetPose.quaternion.length === 4) {
    toQuat = new THREE.Quaternion().fromArray(targetPose.quaternion).normalize();
    toRoll = Number.isFinite(targetPose.roll)
      ? normalizeRollDeg(targetPose.roll)
      : extractRollDegFromQuaternion(toQuat);
  } else if (targetPose.quaternion?.isQuaternion) {
    toQuat = targetPose.quaternion.clone().normalize();
    toRoll = Number.isFinite(targetPose.roll)
      ? normalizeRollDeg(targetPose.roll)
      : extractRollDegFromQuaternion(toQuat);
  } else {
    toRoll = Number.isFinite(targetPose.roll) ? normalizeRollDeg(targetPose.roll) : 0;
    const lvlQ = computeLevelQuaternion(toPos, toTarget);
    toQuat = applyRollToQuaternion(lvlQ, toRoll);
  }

  const toFov = Number.isFinite(targetPose.fov)
    ? THREE.MathUtils.clamp(targetPose.fov, 10, 120)
    : camera.fov;
  const targetMode = targetPose.camMode === 'fly' ? 'fly' : 'orbit';

  const fromPos = camera.position.clone();
  const fromQuat = camera.quaternion.clone().normalize();
  const fromTarget = orbit.target.clone();
  const fromFov = camera.fov;
  const fromRoll = normalizeRollDeg(state.camRoll);

  const posDist = fromPos.distanceTo(toPos);
  const tgtDist = fromTarget.distanceTo(toTarget);
  const angleDiff = fromQuat.angleTo(toQuat);
  const fovDiff = Math.abs(fromFov - toFov);
  const rollDiff = Math.abs(fromRoll - toRoll);

  if (posDist < 1e-4 && tgtDist < 1e-4 && angleDiff < 1e-4 && fovDiff < 0.05 && rollDiff < 0.05) {
    state.camRoll = toRoll;
    camera.position.copy(toPos);
    camera.quaternion.copy(toQuat);
    orbit.target.copy(toTarget);
    if (fovDiff > 1e-4) {
      camera.fov = toFov;
      camera.updateProjectionMatrix();
    }
    setCamMode(targetMode);
    syncFlyFromCamera();
    if (orbit.enabled) {
      const prevDamp = orbit.enableDamping;
      orbit.enableDamping = false;
      orbit.update();
      orbit.enableDamping = prevDamp;
      applyCurrentRollToCamera();
    }
    syncCamRollUI();
    onComplete?.();
    return;
  }

  setCamMode(targetMode);
  cameraTransition = {
    fromPos,
    toPos,
    fromQuat,
    toQuat,
    fromTarget,
    toTarget,
    fromFov,
    toFov,
    fromRoll,
    toRoll,
    targetMode,
    elapsed: 0,
    durationSec: Math.max(0.18, durationMs / 1000),
    onComplete,
  };
}

function updateCameraTransition(dt) {
  if (!cameraTransition) return false;
  const tr = cameraTransition;
  tr.elapsed += dt;
  const rawT = Math.min(1, tr.elapsed / tr.durationSec);
  const t = easeInOutCubic(rawT);

  camera.position.lerpVectors(tr.fromPos, tr.toPos, t);
  camera.quaternion.slerpQuaternions(tr.fromQuat, tr.toQuat, t);
  orbit.target.lerpVectors(tr.fromTarget, tr.toTarget, t);
  state.camRoll = normalizeRollDeg(THREE.MathUtils.lerp(tr.fromRoll, tr.toRoll, t));

  if (Math.abs(tr.toFov - tr.fromFov) > 0.01) {
    camera.fov = THREE.MathUtils.lerp(tr.fromFov, tr.toFov, t);
    camera.updateProjectionMatrix();
  }
  syncFlyFromCamera();
  syncCamRollUI();

  if (rawT >= 1) {
    state.camRoll = tr.toRoll;
    camera.position.copy(tr.toPos);
    camera.quaternion.copy(tr.toQuat);
    orbit.target.copy(tr.toTarget);
    camera.fov = tr.toFov;
    camera.updateProjectionMatrix();
    syncFlyFromCamera();
    if (tr.targetMode === 'orbit') {
      const prevDamp = orbit.enableDamping;
      orbit.enableDamping = false;
      orbit.update();
      orbit.enableDamping = prevDamp;
      applyCurrentRollToCamera();
    }
    syncCamRollUI();
    const cb = tr.onComplete;
    cameraTransition = null;
    cb?.();
    return false;
  }
  return true;
}

/* ============================================================
 * 顶部工具栏：选择 / 变换 gizmo / 辅助显示 / 纯净预览
 * ==========================================================*/
let selectedObject = null;
let isGizmoDragging = false;
let axesHelper = null;
let boxHelperGroup = null;
const skeletonGroup = new THREE.Group();
skeletonGroup.name = 'skeleton_helpers';
scene.add(skeletonGroup);

function updateAxesHelper() {
  if (axesHelper) {
    scene.remove(axesHelper);
    axesHelper.dispose();
    axesHelper = null;
  }
  if (!state.showAxes) return;
  const span = modelBounds.isEmpty() ? 2 : modelBounds.getSize(new THREE.Vector3()).length();
  const size = Math.max(1.2, span * 0.35);
  axesHelper = new THREE.AxesHelper(size);
  axesHelper.setColors(
    new THREE.Color('#ff3352'),
    new THREE.Color('#8bdc00'),
    new THREE.Color('#2890ff')
  );
  axesHelper.position.set(0, 0.002, 0);
  scene.add(axesHelper);
}

function computeWholeSceneBounds() {
  const box = new THREE.Box3();
  const addSubtree = (root, visibleOnly = true) => {
    if (!root) return;
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      if (!o.isMesh || !o.geometry) return;
      if (visibleOnly && !isNodeVisible(o)) return;
      if (o.isSkinnedMesh || o.isInstancedMesh) {
        box.expandByObject(o, true);
        return;
      }
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      if (o.geometry.boundingBox && !o.geometry.boundingBox.isEmpty()) {
        box.union(o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld));
      }
    });
  };
  addSubtree(modelRoot, true);
  if (box.isEmpty() && modelRoot) addSubtree(modelRoot, false);
  addSubtree(agentSystem.root, true);
  addSubtree(propSystem.root, true);
  addSubtree(polyforkManager?.root, true);
  if (box.isEmpty() && modelBounds && !modelBounds.isEmpty()) {
    box.copy(modelBounds);
  }
  return box;
}

function clearBoxHelper() {
  if (!boxHelperGroup) return;
  scene.remove(boxHelperGroup);
  boxHelperGroup.traverse((o) => {
    if (o !== boxHelperGroup) o.dispose?.();
  });
  boxHelperGroup = null;
}

function updateBoxHelper() {
  clearBoxHelper();
  if (!state.showBbox) return;
  const box = computeWholeSceneBounds();
  if (box.isEmpty()) return;

  // 轻微外扩，避免与外墙、地面完全共面导致深度冲突被遮挡
  const diag = box.getSize(new THREE.Vector3()).length();
  box.expandByScalar(Math.max(0.025, diag * 0.004));

  boxHelperGroup = new THREE.Group();
  boxHelperGroup.name = 'scene_bounding_box';
  boxHelperGroup.frustumCulled = false;

  const solidHelper = new THREE.Box3Helper(box, 0xff8326);
  solidHelper.frustumCulled = false;
  solidHelper.renderOrder = 20;
  solidHelper.material.depthWrite = false;

  const xrayHelper = new THREE.Box3Helper(box.clone(), 0xffa458);
  xrayHelper.frustumCulled = false;
  xrayHelper.renderOrder = 21;
  xrayHelper.material.transparent = true;
  xrayHelper.material.opacity = 0.36;
  xrayHelper.material.depthTest = false;
  xrayHelper.material.depthWrite = false;

  boxHelperGroup.add(solidHelper, xrayHelper);
  scene.add(boxHelperGroup);
}

function updateSkeletonHelper() {
  while (skeletonGroup.children.length) {
    const h = skeletonGroup.children.pop();
    h.dispose?.();
  }
  if (!state.showSkeleton || !modelRoot) return 0;
  const roots = new Set();
  modelRoot.traverse((o) => {
    if (o.isSkinnedMesh && o.skeleton?.bones?.length) {
      let root = o.skeleton.bones[0];
      while (root.parent && root.parent.isBone) root = root.parent;
      roots.add(root);
    } else if (o.isBone && !(o.parent && o.parent.isBone)) {
      roots.add(o);
    }
  });
  for (const root of roots) {
    const helper = new THREE.SkeletonHelper(root);
    skeletonGroup.add(helper);
  }
  return roots.size;
}

function applyWireframe() {
  if (!modelRoot) return;
  modelRoot.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    if (isInsideCharacterSystem(o)) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) {
      if (m.userData._origWireframe === undefined) {
        m.userData._origWireframe = Boolean(m.wireframe);
      }
      m.wireframe = state.showWireframe ? true : m.userData._origWireframe;
    }
  });
}

/* ---------- 场景材质显示模式（仅作用于场景模型，排除人物样式与摆放人物） ---------- */
const origMaterialMap = new WeakMap();
let idOverrideMats = [];
let idColorSeed = 0.17;
let depthOverrideMat = null;
let hologramOverrideMat = null;
let glassOverrideMat = null;
let brushedOverrideMat = null;
let brushedMetalTex = null;
const _depthFwd = new THREE.Vector3();
const _depthCorner = new THREE.Vector3();
const _depthVec = new THREE.Vector3();

function isInsideCharacterSystem(obj) {
  let cur = obj;
  while (cur) {
    if (cur === propSystem?.root || cur === agentSystem?.root || cur === polyforkManager?.root) return true;
    if (cur.userData?.isStandaloneProp || cur.userData?.isPolyforkAsset) return true;
    cur = cur.parent;
  }
  return false;
}

function getDepthOverrideMaterial() {
  if (!depthOverrideMat) {
    depthOverrideMat = new THREE.ShaderMaterial({
      uniforms: {
        uNear: { value: 0.5 },
        uFar: { value: 20.0 },
      },
      vertexShader: /* glsl */`
        varying float vViewZ;
        void main() {
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vViewZ = -mvPos.z;
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */`
        varying float vViewZ;
        uniform float uNear;
        uniform float uFar;
        void main() {
          float span = max(0.001, uFar - uNear);
          float d = clamp((vViewZ - uNear) / span, 0.0, 1.0);
          float v = 1.0 - d;
          gl_FragColor = vec4(vec3(v), 1.0);
        }
      `,
      side: THREE.DoubleSide,
      wireframe: Boolean(state.showWireframe),
    });
  }
  depthOverrideMat.wireframe = Boolean(state.showWireframe);
  return depthOverrideMat;
}

function getHologramOverrideMaterial() {
  if (!hologramOverrideMat) {
    hologramOverrideMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new THREE.Color('#2ad6ff') },
        uAccent: { value: new THREE.Color('#80f4ff') },
      },
      vertexShader: /* glsl */`
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vWorldNormal = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */`
        uniform float uTime;
        uniform vec3 uColor;
        uniform vec3 uAccent;
        varying vec3 vWorldPos;
        varying vec3 vWorldNormal;
        void main() {
          vec3 N = normalize(vWorldNormal);
          vec3 V = normalize(cameraPosition - vWorldPos);
          float fresnel = pow(1.0 - abs(dot(N, V)), 2.2);

          // 世界空间细密全息网格线
          vec3 gridCoord = abs(fract(vWorldPos * 2.2 - 0.5) - 0.5);
          float lineX = 1.0 - smoothstep(0.0, 0.055, gridCoord.x);
          float lineY = 1.0 - smoothstep(0.0, 0.055, gridCoord.y);
          float lineZ = 1.0 - smoothstep(0.0, 0.055, gridCoord.z);
          float grid = max(max(lineX, lineY), lineZ);

          // 上下流动扫描波
          float scan = 0.5 + 0.5 * sin(vWorldPos.y * 8.0 - uTime * 3.0);
          float pulse = pow(scan, 6.0) * 0.45;

          float alpha = clamp(0.14 + fresnel * 0.58 + grid * 0.42 + pulse * 0.35, 0.12, 0.92);
          vec3 col = mix(uColor, uAccent, clamp(fresnel * 0.65 + grid * 0.45 + pulse, 0.0, 1.0));
          gl_FragColor = vec4(col * (0.85 + grid * 0.45 + fresnel * 0.55), alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      wireframe: Boolean(state.showWireframe),
    });
  }
  hologramOverrideMat.wireframe = Boolean(state.showWireframe);
  return hologramOverrideMat;
}

function getGlassOverrideMaterial() {
  if (!glassOverrideMat) {
    glassOverrideMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#cfeaf5'),
      roughness: 0.08,
      metalness: 0.04,
      transparent: true,
      opacity: 0.34,
      ior: 1.5,
      reflectivity: 0.92,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      envMapIntensity: 1.45,
      depthWrite: false,
      side: THREE.DoubleSide,
      wireframe: Boolean(state.showWireframe),
    });
  }
  glassOverrideMat.wireframe = Boolean(state.showWireframe);
  return glassOverrideMat;
}

function createBrushedMetalTexture() {
  if (brushedMetalTex) return brushedMetalTex;
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, size, size);

  // 生成均匀细密的横向拉丝肌理（用于凹凸与粗糙度变化）
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let y = 0; y < size; y += 1) {
    const base = 112 + Math.floor(rand() * 34);
    ctx.fillStyle = `rgb(${base},${base},${base})`;
    ctx.fillRect(0, y, size, 1);
  }
  for (let i = 0; i < 1600; i += 1) {
    const y = Math.floor(rand() * size);
    const x = Math.floor(rand() * size);
    const w = 60 + Math.floor(rand() * 260);
    const shade = 80 + Math.floor(rand() * 115);
    ctx.fillStyle = `rgba(${shade},${shade},${shade},${(0.18 + rand() * 0.25).toFixed(2)})`;
    ctx.fillRect(x, y, w, 1);
    if (x + w > size) {
      ctx.fillRect(0, y, x + w - size, 1);
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.anisotropy = 4;
  brushedMetalTex = tex;
  return tex;
}

function getBrushedOverrideMaterial() {
  if (!brushedOverrideMat) {
    const tex = createBrushedMetalTexture();
    brushedOverrideMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#cfd4da'),
      metalness: 0.92,
      roughness: 0.34,
      bumpMap: tex,
      bumpScale: 0.015,
      roughnessMap: tex,
      envMapIntensity: 1.3,
      side: THREE.DoubleSide,
      wireframe: Boolean(state.showWireframe),
    });
  }
  brushedOverrideMat.wireframe = Boolean(state.showWireframe);
  return brushedOverrideMat;
}

function updateDepthRangeForCamera(cam) {
  if (!depthOverrideMat || !cam) return;
  const b = (modelBounds && !modelBounds.isEmpty()) ? modelBounds : computeWholeSceneBounds();
  if (!b || b.isEmpty()) {
    depthOverrideMat.uniforms.uNear.value = Math.max(cam.near, 0.5);
    depthOverrideMat.uniforms.uFar.value = Math.max(cam.near + 2, 16.0);
    return;
  }
  cam.getWorldDirection(_depthFwd);
  const corners = [
    [b.min.x, b.min.y, b.min.z], [b.min.x, b.min.y, b.max.z],
    [b.min.x, b.max.y, b.min.z], [b.min.x, b.max.y, b.max.z],
    [b.max.x, b.min.y, b.min.z], [b.max.x, b.min.y, b.max.z],
    [b.max.x, b.max.y, b.min.z], [b.max.x, b.max.y, b.max.z],
  ];
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < 8; i += 1) {
    _depthCorner.set(corners[i][0], corners[i][1], corners[i][2]);
    const proj = _depthVec.subVectors(_depthCorner, cam.position).dot(_depthFwd);
    if (proj < minZ) minZ = proj;
    if (proj > maxZ) maxZ = proj;
  }
  const nearVal = Math.max(cam.near + 0.01, minZ);
  const farVal = Math.max(nearVal + 0.25, maxZ);
  depthOverrideMat.uniforms.uNear.value = nearVal;
  depthOverrideMat.uniforms.uFar.value = farVal;
}

function clearIdOverrideMats() {
  for (const m of idOverrideMats) m.dispose();
  idOverrideMats = [];
}

function restoreOriginalMaterials(root) {
  if (!root) return;
  root.traverse((o) => {
    if (!o.isMesh) return;
    if (origMaterialMap.has(o)) {
      o.material = origMaterialMap.get(o);
    }
  });
}

function makeIdColorMaterial(index, origMat) {
  const hue = ((index * 0.61803398875) + idColorSeed) % 1;
  const sat = 0.66 + ((index * 0.23) % 0.14);
  const lit = 0.50 + ((index * 0.19) % 0.14);
  const refMat = Array.isArray(origMat) ? origMat[0] : origMat;
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color().setHSL(hue, sat, lit),
    roughness: 0.72,
    metalness: 0.02,
    side: refMat?.side ?? THREE.FrontSide,
    wireframe: Boolean(state.showWireframe),
  });
  idOverrideMats.push(mat);
  return mat;
}

let _idMeshSeq = 0;
function isInsidePolyforkSystem(obj) {
  let cur = obj;
  while (cur) {
    if (cur === polyforkManager?.root || cur.userData?.isPolyforkAsset) return true;
    cur = cur.parent;
  }
  return false;
}

function applyMaterialViewModeToRoot(root, { includeCharacters = false } = {}) {
  if (!root) return;
  const mode = state.matViewMode;
  if (mode === 'original') {
    restoreOriginalMaterials(root);
    return;
  }
  const singleMat = mode === 'depth'
    ? getDepthOverrideMaterial()
    : mode === 'hologram'
      ? getHologramOverrideMaterial()
      : mode === 'glass'
        ? getGlassOverrideMaterial()
        : mode === 'brushed'
          ? getBrushedOverrideMaterial()
          : null;

  root.traverse((o) => {
    if (!o.isMesh || isInsidePolyforkSystem(o)) return;
    if (!includeCharacters && isInsideCharacterSystem(o)) return;
    if (!origMaterialMap.has(o)) origMaterialMap.set(o, o.material);
    if (singleMat) {
      o.material = singleMat;
    } else {
      const orig = origMaterialMap.get(o);
      o.material = makeIdColorMaterial(_idMeshSeq++, orig);
    }
  });
}

function syncMaterialModeUI() {
  const mode = state.matViewMode || 'original';
  const hasScope = Boolean(state.matScopeScene || state.matScopeCharacter);
  const trigger = $('btnToggleMaterial');
  if (trigger) {
    trigger.classList.toggle('on', mode !== 'original' && hasScope);
  }
  document.querySelectorAll('#materialPopover .mat-mode-btn').forEach((btn) => {
    const active = btn.dataset.matmode === mode;
    btn.classList.toggle('on', active);
    btn.setAttribute('aria-checked', String(active));
  });
  const chkScene = $('chkMatScopeScene');
  if (chkScene) chkScene.checked = Boolean(state.matScopeScene);
  const chkChar = $('chkMatScopeCharacter');
  if (chkChar) chkChar.checked = Boolean(state.matScopeCharacter);
}

function positionAnchoredPopover(popId, triggerId, fallbackWidth = 160) {
  const pop = $(popId);
  const trigger = $(triggerId);
  if (!pop || !trigger || pop.classList.contains('hidden')) return;
  const r = trigger.getBoundingClientRect();
  const popW = pop.offsetWidth || fallbackWidth;
  const cx = r.left + r.width / 2;
  const minCenter = popW / 2 + 8;
  const maxCenter = window.innerWidth - popW / 2 - 8;
  const clampedCenter = Math.max(minCenter, Math.min(maxCenter, cx));
  pop.style.left = `${Math.round(clampedCenter)}px`;
  pop.style.top = `${Math.round(r.bottom + 8)}px`;
}

function positionMaterialPopover() {
  positionAnchoredPopover('materialPopover', 'btnToggleMaterial', 320);
}

function positionAllTopbarPopovers() {
  positionAnchoredPopover('materialPopover', 'btnToggleMaterial', 320);
  positionAnchoredPopover('historyPopover', 'btnHistoryMenu', 164);
  positionAnchoredPopover('displayPopover', 'btnDisplayMenu', 156);
}

function closeTopbarPopovers(exceptPopId = '') {
  const defs = [
    ['materialPopover', 'btnToggleMaterial'],
    ['historyPopover', 'btnHistoryMenu'],
    ['displayPopover', 'btnDisplayMenu'],
  ];
  for (const [popId, trigId] of defs) {
    if (popId === exceptPopId) continue;
    const pop = $(popId);
    const trigger = $(trigId);
    if (pop && !pop.classList.contains('hidden')) {
      pop.classList.add('hidden');
    }
    trigger?.setAttribute('aria-expanded', 'false');
  }
}

function toggleAnchoredPopover(popId, triggerId, fallbackWidth = 160, forceOpen = null) {
  const pop = $(popId);
  const trigger = $(triggerId);
  if (!pop || !trigger) return;
  const open = forceOpen === null ? pop.classList.contains('hidden') : Boolean(forceOpen);
  if (open) closeTopbarPopovers(popId);
  pop.classList.toggle('hidden', !open);
  trigger.setAttribute('aria-expanded', String(open));
  if (open) positionAnchoredPopover(popId, triggerId, fallbackWidth);
}

function toggleMaterialPopover(forceOpen = null) {
  toggleAnchoredPopover('materialPopover', 'btnToggleMaterial', 320, forceOpen);
}

function toggleHistoryPopover(forceOpen = null) {
  toggleAnchoredPopover('historyPopover', 'btnHistoryMenu', 164, forceOpen);
}

function toggleDisplayPopover(forceOpen = null) {
  toggleAnchoredPopover('displayPopover', 'btnDisplayMenu', 156, forceOpen);
}

function syncDisplayMenuBadge() {
  const items = [
    ['btnToggleGrid', Boolean(state.showGrid)],
    ['btnToggleAxes', Boolean(state.showAxes)],
    ['btnToggleBbox', Boolean(state.showBbox)],
    ['btnToggleSkeleton', Boolean(state.showSkeleton)],
    ['btnToggleWireframe', Boolean(state.showWireframe)],
  ];
  let count = 0;
  for (const [id, on] of items) {
    if (on) count += 1;
    const el = $(id);
    if (el) {
      el.classList.toggle('on', on);
      el.setAttribute('aria-checked', String(on));
    }
  }
  const badge = $('displayMenuBadge');
  if (badge) {
    badge.textContent = String(count);
    badge.classList.toggle('hidden', count === 0);
  }
  $('btnDisplayMenu')?.classList.toggle('on', count > 0);
}

const VALID_MAT_MODES = new Set(['original', 'idcolor', 'depth', 'hologram', 'glass', 'brushed']);

const MAT_TRANSITION_DURATION_MS = 560;
const MAT_TRANSITION_SHEEN_COLORS = {
  original: 'rgba(255, 244, 232, 0.22)',
  idcolor: 'rgba(255, 131, 38, 0.34)',
  depth: 'rgba(226, 232, 240, 0.28)',
  hologram: 'rgba(42, 214, 255, 0.42)',
  glass: 'rgba(147, 215, 255, 0.36)',
  brushed: 'rgba(218, 224, 232, 0.32)',
};

let matTransOverlay = null;
let matTransCanvas = null;
let matTransCtx = null;
let matTransSheen = null;
let matTransRaf = 0;

function ensureMatTransitionElements() {
  if (matTransOverlay) return true;
  if (!document.body) return false;
  matTransOverlay = document.createElement('div');
  matTransOverlay.id = 'matTransitionOverlay';
  matTransOverlay.className = 'mat-transition-overlay hidden';
  matTransOverlay.setAttribute('aria-hidden', 'true');

  matTransCanvas = document.createElement('canvas');
  matTransCanvas.className = 'mat-transition-canvas';
  matTransCtx = matTransCanvas.getContext('2d');

  matTransSheen = document.createElement('div');
  matTransSheen.className = 'mat-transition-sheen';

  matTransOverlay.appendChild(matTransCanvas);
  matTransOverlay.appendChild(matTransSheen);
  document.body.appendChild(matTransOverlay);
  return Boolean(matTransCtx);
}

function cancelMaterialTransition() {
  if (matTransRaf) {
    cancelAnimationFrame(matTransRaf);
    matTransRaf = 0;
  }
  if (matTransOverlay) matTransOverlay.classList.add('hidden');
  if (matTransCanvas) {
    matTransCanvas.style.maskImage = '';
    matTransCanvas.style.webkitMaskImage = '';
    matTransCanvas.style.opacity = '';
  }
  if (matTransSheen) {
    matTransSheen.style.opacity = '0';
    matTransSheen.style.transform = '';
  }
}

function startMaterialTransition(targetMode) {
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) {
    cancelMaterialTransition();
    return;
  }
  if (document.body.classList.contains('shot-mode') || !canvas.width || !canvas.height) {
    cancelMaterialTransition();
    return;
  }
  if (!ensureMatTransitionElements()) return;

  cancelMaterialTransition();

  const rect = canvas.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;

  matTransOverlay.style.left = `${rect.left}px`;
  matTransOverlay.style.top = `${rect.top}px`;
  matTransOverlay.style.width = `${rect.width}px`;
  matTransOverlay.style.height = `${rect.height}px`;

  if (matTransCanvas.width !== canvas.width || matTransCanvas.height !== canvas.height) {
    matTransCanvas.width = canvas.width;
    matTransCanvas.height = canvas.height;
  }

  try {
    matTransCtx.clearRect(0, 0, matTransCanvas.width, matTransCanvas.height);
    matTransCtx.drawImage(canvas, 0, 0, matTransCanvas.width, matTransCanvas.height);
  } catch (_) {
    cancelMaterialTransition();
    return;
  }

  const sheenColor = MAT_TRANSITION_SHEEN_COLORS[targetMode] || MAT_TRANSITION_SHEEN_COLORS.original;
  matTransSheen.style.background = `linear-gradient(112deg, transparent 40%, ${sheenColor} 50%, transparent 60%)`;
  matTransSheen.style.opacity = '0';
  matTransSheen.style.transform = 'translate3d(-68%, 0, 0)';

  matTransCanvas.style.maskImage = 'none';
  matTransCanvas.style.webkitMaskImage = 'none';
  matTransCanvas.style.opacity = '1';
  matTransOverlay.classList.remove('hidden');

  const startTs = performance.now();
  const step = (now) => {
    const rawT = Math.min(1, (now - startTs) / MAT_TRANSITION_DURATION_MS);
    const p = 1 - Math.pow(1 - rawT, 3);
    const front = -26 + p * 152;
    const stop0 = (front - 24).toFixed(2);
    const stop1 = (front - 2).toFixed(2);
    const stop2 = (front + 22).toFixed(2);
    const mask = `linear-gradient(112deg, rgba(0,0,0,0) ${stop0}%, rgba(0,0,0,0.45) ${stop1}%, #000 ${stop2}%)`;
    const fadeAlpha = rawT < 0.45 ? 1 : 1 - Math.pow((rawT - 0.45) / 0.55, 1.4);

    matTransCanvas.style.maskImage = mask;
    matTransCanvas.style.webkitMaskImage = mask;
    matTransCanvas.style.opacity = fadeAlpha.toFixed(3);

    const sheenAlpha = Math.sin(rawT * Math.PI) * 0.85;
    const tx = -68 + p * 136;
    matTransSheen.style.transform = `translate3d(${tx.toFixed(2)}%, 0, 0)`;
    matTransSheen.style.opacity = sheenAlpha.toFixed(3);

    if (rawT >= 1) {
      cancelMaterialTransition();
      return;
    }
    matTransRaf = requestAnimationFrame(step);
  };
  matTransRaf = requestAnimationFrame(step);
}

function applyMaterialViewMode(mode = 'original', { reshuffleId = false, silent = false } = {}) {
  const next = VALID_MAT_MODES.has(mode) ? mode : 'original';
  const prevMode = state.matViewMode;
  const hasScope = Boolean(state.matScopeScene || state.matScopeCharacter);
  const shouldAnimate = !silent
    && (Boolean(modelRoot) || propSystem.items.length > 0 || agentSystem.items.length > 0)
    && hasScope
    && (prevMode !== next || (next === 'idcolor' && reshuffleId));
  if (shouldAnimate) {
    startMaterialTransition(next);
  }
  if (next === 'idcolor' && reshuffleId) {
    idColorSeed = Math.random();
  }
  state.matViewMode = next;
  clearIdOverrideMats();
  _idMeshSeq = 0;

  if (modelRoot) {
    if (next === 'original' || !state.matScopeScene) {
      restoreOriginalMaterials(modelRoot);
    } else {
      applyMaterialViewModeToRoot(modelRoot, { includeCharacters: false });
    }
  }
  if (next === 'original' || !state.matScopeCharacter) {
    restoreOriginalMaterials(propSystem?.root);
    restoreOriginalMaterials(agentSystem?.root);
  } else {
    applyMaterialViewModeToRoot(propSystem?.root, { includeCharacters: true });
    applyMaterialViewModeToRoot(agentSystem?.root, { includeCharacters: true });
  }
  // Polyfork 资产始终保持各自原始材质
  restoreOriginalMaterials(polyforkManager?.root);

  if (next === 'depth' && hasScope) {
    if (sky) sky.visible = false;
    scene.background = new THREE.Color('#000000');
    updateDepthRangeForCamera(camera);
  } else if (next === 'hologram' && hasScope) {
    if (sky) sky.visible = false;
    scene.background = new THREE.Color('#071018');
  } else {
    applyBackground();
  }

  applyWireframe();
  syncMaterialModeUI();
  camPreviewGrid?.markDirty();

  if (!silent) {
    const scopeLabel = state.matScopeScene && state.matScopeCharacter
      ? '场景与人物材质'
      : state.matScopeScene
        ? '场景材质'
        : state.matScopeCharacter
          ? '人物材质'
          : '材质（未勾选作用对象）';
    const labels = {
      original: `${scopeLabel}：原始材质`,
      idcolor: reshuffleId ? `${scopeLabel}：已刷新随机分色` : `${scopeLabel}：随机分色`,
      depth: `${scopeLabel}：深度图（近白远黑）`,
      hologram: `${scopeLabel}：全息网格`,
      glass: `${scopeLabel}：半透明玻璃`,
      brushed: `${scopeLabel}：金属拉丝`,
    };
    flash(labels[next]);
  }
}

function refreshViewportHelpers() {
  updateGridHelper();
  updateAxesHelper();
  updateBoxHelper();
  updateSkeletonHelper();
  applyMaterialViewMode(state.matViewMode, { silent: true });
  applyWireframe();
}

function computeTargetWorldCenter(target, outCenter, { useCachedModelBounds = true } = {}) {
  if (!target) {
    outCenter.set(0, 0, 0);
    return outCenter;
  }
  if (useCachedModelBounds && target === modelRoot && !modelBounds.isEmpty()) {
    return modelBounds.getCenter(outCenter);
  }
  target.updateMatrixWorld(true);
  _tpBox.setFromObject(target);
  if (_tpBox.isEmpty()) {
    return target.getWorldPosition(outCenter);
  }
  return _tpBox.getCenter(outCenter);
}

function cacheTransformPivotLocalCenter(target) {
  if (!target) {
    transformPivotHasLocalCenter = false;
    transformPivotLocalCenter.set(0, 0, 0);
    return;
  }
  target.updateMatrixWorld(true);
  computeTargetWorldCenter(target, _tpVecA, { useCachedModelBounds: target === modelRoot });
  _tpMatA.copy(target.matrixWorld).invert();
  transformPivotLocalCenter.copy(_tpVecA).applyMatrix4(_tpMatA);
  transformPivotHasLocalCenter = true;
}

function syncTransformPivotPose({ recomputeBounds = false } = {}) {
  if (transformDragActive || isGizmoDragging) return;
  const target = transformPivotTarget;
  if (!target || !isObjectAttachedToScene(target)) return;
  target.updateMatrixWorld(true);
  if (recomputeBounds || !transformPivotHasLocalCenter) {
    cacheTransformPivotLocalCenter(target);
  }
  if (target === modelRoot && !modelBounds.isEmpty()) {
    modelBounds.getCenter(_tpVecA);
  } else if (transformPivotHasLocalCenter) {
    _tpVecA.copy(transformPivotLocalCenter).applyMatrix4(target.matrixWorld);
  } else {
    computeTargetWorldCenter(target, _tpVecA);
  }
  target.getWorldQuaternion(_tpQuat);
  transformPivot.position.copy(_tpVecA);
  transformPivot.quaternion.copy(_tpQuat);
  transformPivot.scale.set(1, 1, 1);
  transformPivot.updateMatrixWorld(true);
}

function syncObjectTransformHelper() {
  const poseActive = Boolean(
    selectedObject?.userData?.isStandaloneProp
    && isPoseablePropStyle(selectedObject.userData?.propStyle)
    && storyboardPanel?.isPoseEditorOpen?.()
  );
  const isWalkingAgent = Boolean(selectedObject?.userData?.isWalkingAgent);
  const target = selectedObject || modelRoot;
  const attached = Boolean(target && isObjectAttachedToScene(target));
  if (poseActive || isWalkingAgent || state.transformMode === 'select' || !attached) {
    transformControls.detach();
    transformPivotTarget = null;
    transformPivotHasLocalCenter = false;
    transformHelper.visible = false;
  } else {
    const targetChanged = transformPivotTarget !== target;
    transformPivotTarget = target;
    if (targetChanged || !transformPivotHasLocalCenter) {
      cacheTransformPivotLocalCenter(target);
    }
    syncTransformPivotPose({ recomputeBounds: targetChanged });
    transformControls.enabled = true;
    transformControls.setMode(state.transformMode);
    if (transformControls.object !== transformPivot) {
      transformControls.attach(transformPivot);
    }
    transformHelper.visible = true;
    transformHelper.updateMatrixWorld(true);
  }
  jointGizmo?.sync();
}

function setTransformMode(mode) {
  state.transformMode = mode;
  document.querySelectorAll('#segTransformMode button').forEach((b) => {
    b.classList.toggle('on', b.dataset.tmode === mode);
  });
  syncObjectTransformHelper();
  storyboardPanel?.refreshContextStrip();
  storyboardPanel?.refreshPolyforkPlacedList?.();
}

function toggleTransformSpace() {
  state.transformSpace = state.transformSpace === 'world' ? 'local' : 'world';
  transformControls.setSpace(state.transformSpace);
  const btn = $('btnTransformSpace');
  if (btn) {
    btn.textContent = state.transformSpace === 'world' ? '世界坐标' : '局部坐标';
    btn.classList.toggle('on', state.transformSpace === 'local');
  }
}

let activeMatSlot = 0;

function ensureOrigMatSnapshot(mat) {
  if (!mat || mat.userData._origMat) return;
  mat.userData._origMat = {
    color: mat.color ? mat.color.getHex() : null,
    metalness: typeof mat.metalness === 'number' ? mat.metalness : null,
    roughness: typeof mat.roughness === 'number' ? mat.roughness : null,
    opacity: typeof mat.opacity === 'number' ? mat.opacity : 1,
    transparent: Boolean(mat.transparent),
    depthWrite: mat.depthWrite !== undefined ? Boolean(mat.depthWrite) : true,
  };
}

function getSelectedMaterialList() {
  if (!selectedObject || !selectedObject.isMesh || !selectedObject.material) return [];
  return Array.isArray(selectedObject.material) ? selectedObject.material : [selectedObject.material];
}

function getEditableMaterial() {
  if (!selectedObject || !selectedObject.isMesh || !selectedObject.material) return null;
  const isArr = Array.isArray(selectedObject.material);
  const slot = isArr ? Math.min(activeMatSlot, selectedObject.material.length - 1) : 0;
  let mat = isArr ? selectedObject.material[slot] : selectedObject.material;
  if (!mat) return null;
  if (!mat.userData._studioCloned && modelRoot) {
    let shared = false;
    modelRoot.traverse((o) => {
      if (shared || !o.isMesh || o === selectedObject || !o.material) return;
      const list = Array.isArray(o.material) ? o.material : [o.material];
      if (list.includes(mat)) shared = true;
    });
    if (shared) {
      ensureOrigMatSnapshot(mat);
      const cloned = mat.clone();
      cloned.userData = { ...mat.userData, _studioCloned: true };
      if (isArr) selectedObject.material[slot] = cloned;
      else selectedObject.material = cloned;
      mat = cloned;
    } else {
      ensureOrigMatSnapshot(mat);
      mat.userData._studioCloned = true;
    }
  } else {
    ensureOrigMatSnapshot(mat);
  }
  return mat;
}

function syncMaterialInspector() {
  const tag = $('matTargetTag');
  const empty = $('matEmptyHint');
  const ctrls = $('matControls');
  if (!tag || !empty || !ctrls) return;

  const mats = getSelectedMaterialList();
  if (!mats.length) {
    tag.textContent = '未选中';
    empty.classList.remove('hidden');
    ctrls.classList.add('hidden');
    return;
  }

  activeMatSlot = Math.min(activeMatSlot, mats.length - 1);
  const mat = mats[activeMatSlot];
  ensureOrigMatSnapshot(mat);

  tag.textContent = '已选中';
  empty.classList.add('hidden');
  ctrls.classList.remove('hidden');
  $('matNodeName').textContent = prettyNodeName(selectedObject.name || '(未命名)', 0, 1);

  const slotRow = $('matSlotRow');
  const slotSel = $('matSlotSelect');
  if (mats.length > 1) {
    slotRow.classList.remove('hidden');
    slotSel.innerHTML = '';
    mats.forEach((m, i) => {
      const opt = document.createElement('option');
      opt.value = String(i);
      opt.textContent = `槽 #${i + 1}${m?.name ? ' · ' + m.name : ''}`;
      slotSel.appendChild(opt);
    });
    slotSel.value = String(activeMatSlot);
  } else {
    slotRow.classList.add('hidden');
  }

  const colorEl = $('matColor');
  const colorOut = $('matColorOut');
  if (mat?.color) {
    const hex = '#' + mat.color.getHexString();
    colorEl.disabled = false;
    colorEl.value = hex;
    colorOut.textContent = hex;
  } else {
    colorEl.disabled = true;
    colorEl.value = '#ffffff';
    colorOut.textContent = '--';
  }

  const metalEl = $('matMetalness');
  const metalOut = $('matMetalnessOut');
  if (typeof mat?.metalness === 'number') {
    metalEl.disabled = false;
    metalEl.value = String(mat.metalness);
    metalOut.textContent = mat.metalness.toFixed(2);
  } else {
    metalEl.disabled = true;
    metalEl.value = '0';
    metalOut.textContent = '--';
  }

  const roughEl = $('matRoughness');
  const roughOut = $('matRoughnessOut');
  if (typeof mat?.roughness === 'number') {
    roughEl.disabled = false;
    roughEl.value = String(mat.roughness);
    roughOut.textContent = mat.roughness.toFixed(2);
  } else {
    roughEl.disabled = true;
    roughEl.value = '0.5';
    roughOut.textContent = '--';
  }

  const opEl = $('matOpacity');
  const opOut = $('matOpacityOut');
  const op = typeof mat?.opacity === 'number' ? mat.opacity : 1;
  opEl.disabled = !mat;
  opEl.value = String(op);
  opOut.textContent = op.toFixed(2);
}

function selectTarget(obj) {
  const normalized = obj ? (polyforkManager?.findPolyforkRoot?.(obj) || obj) : null;
  selectedObject = normalized;
  activeMatSlot = 0;
  updateBoxHelper();
  syncMaterialInspector();
  storyboardPanel?.refreshContextStrip();
  storyboardPanel?.refreshPolyforkPlacedList?.();
  storyboardPanel?.getAiPanel?.()?.syncSelectedObject?.();
  syncObjectTransformHelper();
  camPreviewGrid?.onSelectionChanged?.(
    normalized
      ? {
          object: normalized,
          kind: classifyDirectorTarget(normalized),
          label: getDirectorTargetLabel(normalized),
        }
      : null
  );
  animationTimeline?.refreshTarget?.();
}

function getObjectDetails(obj) {
  if (!obj || !isObjectAttachedToScene(obj)) return null;
  obj.updateMatrixWorld(true);
  const pfRoot = polyforkManager?.findPolyforkRoot?.(obj);
  const box = new THREE.Box3().setFromObject(obj);
  const center = new THREE.Vector3();
  const size = new THREE.Vector3();
  if (!box.isEmpty()) {
    box.getCenter(center);
    box.getSize(size);
  } else {
    obj.getWorldPosition(center);
  }
  const worldPos = new THREE.Vector3();
  obj.getWorldPosition(worldPos);
  const round3 = (n) => Math.round((Number(n) || 0) * 1000) / 1000;
  return {
    label: getDirectorTargetLabel(obj),
    rawName: obj.name || '',
    kind: classifyDirectorTarget(obj) || 'object',
    meshIndex: getMeshIndexOf(obj),
    isProp: Boolean(obj.userData?.isStandaloneProp),
    isPolyfork: Boolean(pfRoot),
    isAgent: Boolean(obj.userData?.isWalkingAgent),
    polyforkId: pfRoot?.userData?.polyforkAssetId || '',
    polyforkSeq: pfRoot?.userData?.polyforkSeq ?? null,
    position: [round3(worldPos.x), round3(worldPos.y), round3(worldPos.z)],
    center: [round3(center.x), round3(center.y), round3(center.z)],
    size: [round3(size.x), round3(size.y), round3(size.z)],
  };
}

function getSelectedObjectDetails() {
  return getObjectDetails(selectedObject);
}

function getReferenceableObjects(query = '') {
  const q = String(query || '').trim().toLowerCase();
  const seen = new Set();
  const results = [];
  const pushObj = (obj, isSelected = false) => {
    if (!obj || seen.has(obj) || !isObjectAttachedToScene(obj) || !isNodeVisible(obj)) return;
    const d = getObjectDetails(obj);
    if (!d || !d.label) return;
    if (q) {
      const hay = `${d.label} ${d.rawName}`.toLowerCase();
      if (!hay.includes(q)) return;
    }
    seen.add(obj);
    results.push({ ...d, selected: Boolean(isSelected) });
  };

  if (selectedObject) pushObj(selectedObject, true);
  propSystem.items.forEach((p) => pushObj(p, selectedObject === p));
  polyforkManager.items.forEach((g) => pushObj(g, selectedObject === g));
  agentSystem.items.forEach((a) => pushObj(a, selectedObject === a));

  if (modelRoot) {
    const meshes = [];
    modelRoot.traverse((o) => {
      if (o.isMesh && isNodeVisible(o)) meshes.push(o);
    });
    for (let i = 0; i < meshes.length && results.length < 80; i += 1) {
      pushObj(meshes[i], selectedObject === meshes[i]);
    }
  }
  return results.slice(0, 60);
}

function selectObjectByReference(ref) {
  if (!ref) return false;
  let target = null;
  if (ref.isProp && ref.rawName) {
    target = propSystem.items.find((p) => p.name === ref.rawName) || null;
  }
  if (!target && ref.isPolyfork) {
    target = polyforkManager.items.find((g) => (
      (ref.polyforkId && g.userData?.polyforkAssetId === ref.polyforkId && (ref.polyforkSeq == null || g.userData?.polyforkSeq === ref.polyforkSeq))
      || (ref.rawName && g.name === ref.rawName)
      || (ref.label && (g.userData?.polyforkLabel === ref.label || g.userData?.polyforkTitle === ref.label))
    )) || null;
  }
  if (!target && ref.isAgent && ref.rawName) {
    target = agentSystem.items.find((a) => a.name === ref.rawName) || null;
  }
  if (!target && typeof ref.meshIndex === 'number' && ref.meshIndex >= 0 && modelRoot) {
    let idx = 0;
    modelRoot.traverse((o) => {
      if (!target && o.isMesh) {
        if (idx === ref.meshIndex) target = o;
        idx += 1;
      }
    });
  }
  if (!target && ref.rawName && modelRoot) {
    target = modelRoot.getObjectByName(ref.rawName) || null;
  }
  if (!target && ref.label) {
    const pool = [...propSystem.items, ...polyforkManager.items, ...agentSystem.items];
    target = pool.find((o) => getDirectorTargetLabel(o) === ref.label) || null;
  }
  if (!target) return false;
  selectTarget(target);
  flash(`已选中：${getDirectorTargetLabel(target)}`);
  return true;
}

function setCleanPreview(on, { announce = false } = {}) {
  state.cleanPreview = Boolean(on);
  document.body.classList.toggle('clean-preview', state.cleanPreview);
  $('btnCleanPreview')?.classList.toggle('on', state.cleanPreview);
  selectionOutline.setSuppressed(Boolean(state.cleanPreview || camPreviewGrid?.isSwapped?.()));
  if (state.cleanPreview) {
    toggleLensAspectMenu(false);
    closeTopbarPopovers();
  }
  if (announce) {
    flash(state.cleanPreview ? '已进入纯净预览 (C · Esc 退出)' : '已退出纯净预览 (C)');
  }
}

transformControls.addEventListener('dragging-changed', (e) => {
  isGizmoDragging = e.value;
  transformDragActive = Boolean(e.value);
  const target = transformPivotTarget;
  if (e.value) {
    dragging = false;
    dragButton = -1;
    clickStart = null;
    if (target && isObjectAttachedToScene(target)) {
      transformPivot.updateMatrixWorld(true);
      target.updateMatrixWorld(true);
      _tpDragStartPivotInv.copy(transformPivot.matrixWorld).invert();
      _tpDragStartTargetWorld.copy(target.matrixWorld);
      _tpDragRelMat.multiplyMatrices(_tpDragStartPivotInv, _tpDragStartTargetWorld);
    }
    pendingGizmoBeforeSnap = historyManager?.capture?.() || null;
  }
  if (state.camMode === 'orbit') orbit.enabled = !e.value;
  const selPf = polyforkManager?.findPolyforkRoot?.(selectedObject);
  if (!e.value) {
    const modeLabel = state.transformMode === 'rotate' ? '旋转' : state.transformMode === 'scale' ? '缩放' : '移动';
    if (selectedObject?.userData?.isStandaloneProp) {
      separateAgentsFromProp(selectedObject);
      saveScenePlacedProps();
      if (pendingGizmoBeforeSnap) historyManager.record(`${modeLabel}「${selectedObject.userData?.propLabel || '人物模型'}」`, pendingGizmoBeforeSnap);
    } else if (selPf) {
      polyforkManager.save();
      storyboardPanel?.refreshPolyforkPlacedList?.();
      if (pendingGizmoBeforeSnap) historyManager.record(`${modeLabel}「${selPf.userData?.polyforkLabel || selPf.userData?.polyforkTitle || '模型'}」`, pendingGizmoBeforeSnap);
    } else if (selectedObject && modelRoot && getObjectPathInModel(selectedObject)) {
      modelBounds.setFromObject(modelRoot);
      rebuildSceneCollider();
      refreshAgentWalkGrid();
      if (pendingGizmoBeforeSnap) historyManager.record(`${modeLabel}「${prettyNodeName(selectedObject.name || '场景物体', 0, 1)}」`, pendingGizmoBeforeSnap);
    } else if (!selectedObject && modelRoot) {
      modelBounds.setFromObject(modelRoot);
      rebuildSceneCollider();
      refreshAgentWalkGrid();
      if (pendingGizmoBeforeSnap) historyManager.record(`${modeLabel}主场景模型`, pendingGizmoBeforeSnap);
    }
    pendingGizmoBeforeSnap = null;
    syncTransformPivotPose({ recomputeBounds: true });
    storyboardPanel?.getAiPanel?.()?.syncSelectedObject?.();
  }
});
transformControls.addEventListener('objectChange', () => {
  const target = transformPivotTarget;
  if (!target || !isObjectAttachedToScene(target)) return;

  // 将代理枢轴的世界变换矩阵 delta 应用回真实物体，确保三轴始终围绕物体中心操作
  transformPivot.updateMatrixWorld(true);
  _tpMatA.multiplyMatrices(transformPivot.matrixWorld, _tpDragRelMat);
  if (target.parent) {
    target.parent.updateMatrixWorld(true);
    _tpParentInv.copy(target.parent.matrixWorld).invert();
    _tpMatB.multiplyMatrices(_tpParentInv, _tpMatA);
  } else {
    _tpMatB.copy(_tpMatA);
  }
  _tpMatB.decompose(target.position, target.quaternion, target.scale);
  target.updateMatrixWorld(true);

  const selPf = polyforkManager?.findPolyforkRoot?.(selectedObject);
  const activeAxis = transformControls.axis;
  if (selectedObject?.userData?.isStandaloneProp && target === selectedObject) {
    if (state.transformMode === 'translate') {
      selectedObject.getWorldPosition(_tpVecA);
      if (activeAxis !== 'Y' && activeAxis !== 'XY' && activeAxis !== 'YZ') {
        snapPropToHorizonGround(selectedObject, { force: false, silent: true });
      }
      if (activeAxis !== 'Y') {
        resolvePropPlacementCollision(selectedObject);
      }
      selectedObject.updateMatrixWorld(true);
      selectedObject.getWorldPosition(_tpVecB);
      _tpVecB.sub(_tpVecA);
      if (_tpVecB.lengthSq() > 1e-8) {
        transformPivot.position.add(_tpVecB);
        transformPivot.updateMatrixWorld(true);
      }
      separateAgentsFromProp(selectedObject);
    } else if (state.transformMode === 'scale') {
      selectedObject.scale.x = Math.max(0.25, Number.isFinite(selectedObject.scale.x) ? selectedObject.scale.x : 0.25);
      selectedObject.scale.y = Math.max(0.25, Number.isFinite(selectedObject.scale.y) ? selectedObject.scale.y : 0.25);
      selectedObject.scale.z = Math.max(0.25, Number.isFinite(selectedObject.scale.z) ? selectedObject.scale.z : 0.25);
      resolvePropPlacementCollision(selectedObject);
      separateAgentsFromProp(selectedObject);
    }
  } else if (selPf && target === selPf) {
    if (state.transformMode === 'translate') {
      selPf.getWorldPosition(_tpVecA);
      // 仅在纯水平拖拽时贴合地面，避免拖拽 Y/XY/YZ 时被吸附锁死
      if (activeAxis === 'X' || activeAxis === 'Z' || activeAxis === 'XZ') {
        polyforkManager.snapToGround(selPf, { force: false, silent: true });
      }
      selPf.updateMatrixWorld(true);
      selPf.getWorldPosition(_tpVecB);
      _tpVecB.sub(_tpVecA);
      if (_tpVecB.lengthSq() > 1e-8) {
        transformPivot.position.add(_tpVecB);
        transformPivot.updateMatrixWorld(true);
      }
    } else if (state.transformMode === 'scale') {
      selPf.scale.x = Math.max(0.02, Number.isFinite(selPf.scale.x) ? selPf.scale.x : 0.02);
      selPf.scale.y = Math.max(0.02, Number.isFinite(selPf.scale.y) ? selPf.scale.y : 0.02);
      selPf.scale.z = Math.max(0.02, Number.isFinite(selPf.scale.z) ? selPf.scale.z : 0.02);
    }
    polyforkManager.syncAssetSkeletons?.(selPf);
    storyboardPanel?.syncPolyforkTransformUI?.();
  } else if (target === modelRoot && modelRoot) {
    modelBounds.setFromObject(modelRoot);
  }
  updateBoxHelper();
  camPreviewGrid?.markDirty();
});

/* 鼠标拖拽（fly 模式）：左键转向，右键平移；不用 pointer lock，避免挡住面板点击 */
let dragging = false, dragButton = -1, lastX = 0, lastY = 0;
let clickStart = null;
const pickRay = new THREE.Raycaster();
const pickNdc = new THREE.Vector2();

function isNodeVisible(obj) {
  let cur = obj;
  while (cur) {
    if (!cur.visible) return false;
    cur = cur.parent;
  }
  return true;
}

/** 右键平移：按相机到模型中心的距离把像素换算成世界位移，让画面跟着鼠标走（Blender 式手感） */
function panByPixels(dx, dy) {
  const focus = modelBounds.isEmpty()
    ? new THREE.Vector3()
    : modelBounds.getCenter(new THREE.Vector3());
  const dist = Math.max(camera.position.distanceTo(focus), 0.5);
  const h = canvas.clientHeight || VIEW_H;
  const k = 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * dist / h;
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
  camera.position.addScaledVector(right, -dx * k);
  camera.position.addScaledVector(up, dy * k);
}

/** 滚轮 = 相机前后移动（dolly），不是改视场角。焦段由面板滑块独立控制。 */
function dollyBy(rawDelta) {
  if (!rawDelta || !Number.isFinite(rawDelta)) return;
  const unit = THREE.MathUtils.clamp(Math.abs(rawDelta) / 100, 0.2, 4);
  const sign = Math.sign(rawDelta);
  if (state.camMode === 'fly') {
    // 拖拽刚改过的 yaw/pitch 要到下一帧才写入 quaternion，先同步，避免滚轮吞掉转向
    camera.quaternion.setFromEuler(new THREE.Euler(pitch, yaw, THREE.MathUtils.degToRad(state.camRoll), 'YXZ'));
  }
  const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
  const size = modelBounds.isEmpty()
    ? 2
    : Math.max(0.5, modelBounds.getSize(new THREE.Vector3()).length());

  if (state.camMode === 'orbit') {
    const dir = camera.position.clone().sub(orbit.target);
    const dist = Math.max(dir.length(), 1e-4);
    dir.divideScalar(dist);
    const step = Math.max(0.08, dist * 0.1) * unit;
    const next = THREE.MathUtils.clamp(dist + sign * step, Math.max(0.12, size * 0.01), 1000);
    camera.position.copy(orbit.target).addScaledVector(dir, next);
  } else {
    const step = Math.max(0.12, size * 0.015) * unit * (keys.has('shift') ? 3 : 1);
    camera.position.addScaledVector(forward, -sign * step);
    orbit.target.copy(camera.position).addScaledVector(forward, 1);
  }
}

canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  interruptCameraTransitionByUser();
  const scale = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? VIEW_H : 1;
  dollyBy(e.deltaY * scale);
}, { passive: false });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', (e) => {
  interruptCameraTransitionByUser();
  const gizmoBusy = Boolean(
    isGizmoDragging
    || jointGizmo?.isDragging()
    || transformControls.dragging
    || (transformHelper.visible && transformControls.axis !== null)
  );
  if (gizmoBusy) return;
  if (e.button === 0) {
    clickStart = { x: e.clientX, y: e.clientY, btn: e.button };
  }
  if (state.camMode !== 'fly') return;
  if (e.button !== 0 && e.button !== 2) return;
  dragging = true; dragButton = e.button;
  lastX = e.clientX; lastY = e.clientY;
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  const dx = e.clientX - lastX, dy = e.clientY - lastY;
  lastX = e.clientX; lastY = e.clientY;
  if (dragButton === 0) {
    yaw -= dx * 0.003 * state.lookSpeed;
    pitch -= dy * 0.003 * state.lookSpeed;
    pitch = THREE.MathUtils.clamp(pitch, -Math.PI / 2 + 0.01, Math.PI / 2 - 0.01);
  } else if (dragButton === 2) {
    panByPixels(dx, dy);
  }
});
canvas.addEventListener('pointerup', (e) => {
  const start = clickStart;
  clickStart = null;
  dragging = false; dragButton = -1;
  try { canvas.releasePointerCapture(e.pointerId); } catch (_) {}

  if (
    start && start.btn === 0 && e.button === 0 &&
    !isGizmoDragging && !transformControls.dragging && !jointGizmo?.isDragging() && !jointGizmo?.justFinishedDrag() && transformControls.axis === null &&
    Math.hypot(e.clientX - start.x, e.clientY - start.y) < 5 &&
    (modelRoot || propSystem.root.children.length || agentSystem.root.children.length || polyforkManager.root.children.length)
  ) {
    const rect = canvas.getBoundingClientRect();
    pickNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    pickNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    pickRay.setFromCamera(pickNdc, camera);
    const pickTargets = [];
    if (modelRoot) pickTargets.push(modelRoot);
    if (propSystem.root.children.length) pickTargets.push(propSystem.root);
    if (agentSystem.root.children.length) pickTargets.push(agentSystem.root);
    if (polyforkManager.root.children.length) pickTargets.push(polyforkManager.root);
    const hits = pickRay.intersectObjects(pickTargets, true).filter((h) => h.object.isMesh && isNodeVisible(h.object));
    if (hits.length) {
      const rawHit = hits[0].object;
      const propTarget = rawHit.userData?.standalonePropRoot || null;
      const polyforkTarget = polyforkManager.findPolyforkRoot(rawHit);
      const agentTarget = rawHit.userData?.walkingAgentRoot || null;
      if (propTarget) {
        const wasSamePoseable = selectedObject === propTarget && isPoseablePropStyle(propTarget.userData?.propStyle);
        selectTarget(propTarget);
        if (wasSamePoseable && storyboardPanel?.isPoseEditorOpen() && rawHit.userData?.robotJointKey) {
          storyboardPanel.selectPoseJoint(rawHit.userData.robotJointKey);
        }
        flash('已选中人物：' + (propTarget.userData?.propLabel || propTarget.name));
      } else if (polyforkTarget) {
        selectTarget(polyforkTarget);
        flash('已选中模型：' + (polyforkTarget.userData?.polyforkLabel || polyforkTarget.userData?.polyforkTitle || polyforkTarget.name));
      } else if (agentTarget) {
        selectTarget(agentTarget);
        flash('已选中：' + (agentTarget.userData?.agentLabel || '走动人物'));
      } else {
        selectTarget(rawHit);
        flash('已选中：' + prettyNodeName(rawHit.name || '(未命名)', 0, 1));
      }
    } else if (selectedObject) {
      selectTarget(null);
      flash('已取消单节点选中');
    }
  }
});
canvas.addEventListener('pointercancel', (e) => {
  clickStart = null;
  dragging = false; dragButton = -1;
  try { canvas.releasePointerCapture(e.pointerId); } catch (_) {}
});

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && modelSettingsModal?.isOpen?.()) {
    modelSettingsModal.close();
    e.preventDefault();
    return;
  }
  const activeEl = document.activeElement;
  const isTextField = activeEl && (
    activeEl.tagName === 'TEXTAREA'
    || activeEl.tagName === 'SELECT'
    || activeEl.isContentEditable
    || (activeEl.tagName === 'INPUT' && activeEl.type !== 'range')
  );
  // 撤销 / 重做 / 时间轴关键帧复制粘贴全选快捷键放在 modifier 早退之前
  if (!isTextField && !e.altKey && (e.ctrlKey || e.metaKey)) {
    const lk = (e.key || '').toLowerCase();
    const code = e.code || '';
    const isZ = lk === 'z' || code === 'KeyZ';
    const isY = lk === 'y' || code === 'KeyY';
    if (isZ && !e.shiftKey) {
      e.preventDefault();
      performUndo();
      return;
    }
    if ((isZ && e.shiftKey) || (isY && !e.shiftKey)) {
      e.preventDefault();
      performRedo();
      return;
    }
    if (animationTimeline && !animationTimeline.isCollapsed?.()) {
      if (lk === 'c' && !e.shiftKey && (animationTimeline.hasSelectedKeyframes?.() || animationTimeline.isInteractingOrFocused?.())) {
        e.preventDefault();
        animationTimeline.copySelectedKeyframes?.();
        return;
      }
      if (lk === 'v' && !e.shiftKey && animationTimeline.hasClipboard?.()) {
        e.preventDefault();
        animationTimeline.pasteKeyframesAtCurrent?.();
        return;
      }
      if (lk === 'a' && !e.shiftKey && (animationTimeline.hasSelectedKeyframes?.() || animationTimeline.isInteractingOrFocused?.())) {
        e.preventDefault();
        animationTimeline.selectAllKeyframes?.();
        return;
      }
    }
  }
  if (/^(INPUT|SELECT|TEXTAREA)$/.test(activeEl?.tagName) || activeEl?.isContentEditable) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'Escape') {
    if (storyboardPanel?.isExportOpen()) {
      storyboardPanel.closeExportOverlay();
      e.preventDefault();
      return;
    }
    if (!$('lensAspectMenu')?.classList.contains('hidden')) {
      toggleLensAspectMenu(false);
      e.preventDefault();
      return;
    }
    if (!$('shotGridOverlay')?.classList.contains('hidden')) {
      closeShotGridOverlay();
      e.preventDefault();
      return;
    }
    if (!$('camPresetPopover')?.classList.contains('hidden')) {
      $('camPresetPopover').classList.add('hidden');
      e.preventDefault();
      return;
    }
    if (!$('materialPopover')?.classList.contains('hidden')
      || !$('historyPopover')?.classList.contains('hidden')
      || !$('displayPopover')?.classList.contains('hidden')) {
      closeTopbarPopovers();
      e.preventDefault();
      return;
    }
    if (!$('helpOverlay').classList.contains('hidden')) {
      $('helpOverlay').classList.add('hidden');
      e.preventDefault();
      return;
    }
    if (state.cleanPreview) {
      setCleanPreview(false);
      e.preventDefault();
      return;
    }
    if (state.transformMode !== 'select') {
      setTransformMode('select');
      e.preventDefault();
      return;
    }
  }
  const k = e.key.toLowerCase();
  if (e.code === 'Space' && !e.repeat && animationTimeline) {
    animationTimeline.togglePlay();
    e.preventDefault();
    return;
  }
  keys.add(k);
  if (state.camMode === 'fly' && (k === 'w' || k === 'a' || k === 's' || k === 'd' || k === 'q' || k === 'e')) {
    interruptCameraTransitionByUser();
  }
  if (k === 'p') { triggerShot(); e.preventDefault(); return; }
  if (k === 'z' && !e.repeat) { toggleLeftPanel({ announce: true }); e.preventDefault(); return; }
  if (k === 'y' && !e.repeat && storyboardPanel) {
    const next = !storyboardPanel.isCollapsed();
    storyboardPanel.setCollapsed(next);
    flash(next ? '已收起右侧面板 (Y)' : '已展开右侧面板 (Y)');
    e.preventDefault();
    return;
  }
  if ((k === 't' || e.code === 'KeyT') && !e.repeat && animationTimeline) {
    const next = !animationTimeline.isCollapsed();
    animationTimeline.setCollapsed(next);
    flash(next ? '已收起动画时间轴 (T)' : '已展开动画时间轴 (T)');
    e.preventDefault();
    return;
  }
  if ((e.key === '.' || e.key === '。' || e.code === 'Period' || e.code === 'NumpadDecimal') && !e.repeat) {
    interruptCameraTransitionByUser();
    if (!focusSelectedObject()) {
      flash('请先点击选中一个物体');
    }
    e.preventDefault();
    return;
  }
  if ((k === 'f' || e.code === 'KeyF') && !e.repeat) {
    interruptCameraTransitionByUser();
    if (selectedObject) focusSelectedObject();
    else frameModel(new THREE.Vector3(-0.62, 0.62, -0.78), 0.12);
    e.preventDefault();
    return;
  }
  if (k === 'r' && e.shiftKey) { interruptCameraTransitionByUser(); applyCamera('overview'); e.preventDefault(); return; }
  if (k === 'v' && !e.repeat && camPreviewGrid) {
    const next = !camPreviewGrid.isEnabled();
    camPreviewGrid.setEnabled(next, true);
    flash(next ? '已开启机位预览图 (V)' : '已关闭机位预览图 (V)');
    e.preventDefault();
    return;
  }
  if (k === 'x' && !e.repeat && camPreviewGrid) {
    const nextSwap = !camPreviewGrid.isSwapped();
    if (nextSwap) cancelStoryboardMove();
    camPreviewGrid.setSwapped(nextSwap, { animate: true, announce: true });
    e.preventDefault();
    return;
  }
  if (k === 'h' && !e.repeat && camPreviewGrid) {
    if (!camPreviewGrid.isEnabled()) {
      camPreviewGrid.setEnabled(true, true);
      camPreviewGrid.setCollapsed(false, { persist: true });
      flash('已展开导演视图 (H)');
    } else {
      const next = !camPreviewGrid.isCollapsed();
      camPreviewGrid.setCollapsed(next, { persist: true });
      flash(next ? '已收起导演视图 (H)' : '已展开导演视图 (H)');
    }
    e.preventDefault();
    return;
  }
  if (k === 'o' && !e.repeat) {
    cancelCameraTransition();
    setAutoOrbit(!state.autoOrbit);
    e.preventDefault();
    return;
  }
  if ((k === 'c' || e.code === 'KeyC') && !e.repeat) {
    setCleanPreview(!state.cleanPreview, { announce: true });
    e.preventDefault();
    return;
  }

  if ((e.key === 'Delete' || e.key === 'Backspace') && animationTimeline?.hasSelectedKeyframes?.() && animationTimeline?.isInteractingOrFocused?.()) {
    animationTimeline.deleteSelectedKeyframes?.();
    e.preventDefault();
    return;
  }
  if ((e.key === 'Delete' || e.key === 'Backspace') && selectedObject?.userData?.isStandaloneProp) {
    removePlacedProp(selectedObject);
    e.preventDefault();
    return;
  }
  if ((e.key === 'Delete' || e.key === 'Backspace') && polyforkManager.findPolyforkRoot(selectedObject)) {
    polyforkManager.removeAsset(selectedObject);
    e.preventDefault();
    return;
  }

  // 与 Blender 界面一致的变换快捷键：G 移动 · R 旋转 · （轨道模式下）W 选择 · S 缩放
  // 穿透漫游模式下保留 W/S 给前后移动，避免移动视角时误切回选择隐藏操作手柄
  if (!e.repeat) {
    if (k === 'g') { setTransformMode('translate'); e.preventDefault(); return; }
    if (k === 'r') { setTransformMode('rotate'); e.preventDefault(); return; }
    if (k === 'w' && state.camMode === 'orbit') { setTransformMode('select'); e.preventDefault(); return; }
    if (k === 's' && state.camMode === 'orbit') { setTransformMode('scale'); e.preventDefault(); return; }
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
window.addEventListener('blur', () => {
  keys.clear();
  dragging = false;
  dragButton = -1;
  clickStart = null;
});

const forward = new THREE.Vector3();
const rightV = new THREE.Vector3();
const move = new THREE.Vector3();

function updateFly(dt) {
  camera.quaternion.setFromEuler(new THREE.Euler(pitch, yaw, THREE.MathUtils.degToRad(state.camRoll), 'YXZ'));

  const speed = state.moveSpeed * dt * (keys.has('shift') ? 3 : 1);
  forward.set(0, 0, -1).applyQuaternion(camera.quaternion);
  rightV.set(1, 0, 0).applyQuaternion(camera.quaternion);
  move.set(0, 0, 0);

  if (keys.has('w')) move.add(forward);
  if (keys.has('s')) move.sub(forward);
  if (keys.has('d')) move.add(rightV);
  if (keys.has('a')) move.sub(rightV);
  if (keys.has('e')) move.y += 1;
  if (keys.has('q')) move.y -= 1;

  if (move.lengthSq() > 0) camera.position.addScaledVector(move.normalize(), speed);
  orbit.target.copy(camera.position).addScaledVector(forward, 1);
}

/* ============================================================
 * 渲染循环
 * ==========================================================*/
const clock = new THREE.Clock();
let frames = 0, fpsTimer = 0, lastHud = performance.now();

function renderSingleMainFrame() {
  if (state.matViewMode === 'depth') {
    updateDepthRangeForCamera(camera);
    const prevTM = renderer.toneMapping;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.render(scene, camera);
    renderer.toneMapping = prevTM;
    selectionOutline.render(selectedObject);
    return;
  }
  if (composer) composer.render();
  else renderer.render(scene, camera);
  selectionOutline.render(selectedObject);
}

function renderFrame() {
  if (camPreviewGrid?.isSwapped?.() && !document.body.classList.contains('shot-mode')) {
    if (camPreviewGrid.renderSwappedMainViewports()) return;
  }
  renderSingleMainFrame();
}

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);

  const isTransitioning = updateCameraTransition(dt);
  const isStoryboardMoving = !isTransitioning && updateStoryboardMove(dt);
  const tlState = animationTimeline ? animationTimeline.update(dt) : { drivingCamera: false };
  const isTimelineDrivingCam = Boolean(tlState?.drivingCamera);
  if (!isTransitioning && !isStoryboardMoving && !isTimelineDrivingCam) {
    if (state.camMode === 'orbit') {
      orbit.autoRotate = state.autoOrbit && !isGizmoDragging;
      orbit.update(dt);
      if (Math.abs(state.camRoll) > 1e-4) {
        _rollQ.setFromAxisAngle(_rollAxisZ, THREE.MathUtils.degToRad(state.camRoll));
        camera.quaternion.multiply(_rollQ);
      }
    } else {
      updateFly(dt);
    }
  }
  updateAgents(dt);
  updatePropGaits(dt);
  weatherSystem.update(dt);
  if (state.matViewMode === 'hologram' && hologramOverrideMat) {
    hologramOverrideMat.uniforms.uTime.value += dt;
  }

  if (!camPreviewGrid?.isSwapped?.()) {
    jointGizmo?.sync();
    if (!transformDragActive && !isGizmoDragging && transformHelper.visible && transformPivotTarget) {
      syncTransformPivotPose({ recomputeBounds: false });
    }
  }
  if (typeof clampCameraAboveGroundIfEnabled === 'function') {
    clampCameraAboveGroundIfEnabled();
  }
  camPreviewGrid?.update(performance.now());
  renderFrame();
  if (typeof updatePerspectiveGuideOverlay === 'function') {
    updatePerspectiveGuideOverlay();
  }

  frames++; fpsTimer += dt;
  const now = performance.now();
  if (now - lastHud > 400) {
    $('statFps').textContent = fpsTimer > 0 ? Math.round(frames / fpsTimer) + ' fps' : '-- fps';
    frames = 0; fpsTimer = 0; lastHud = now;
    const p = camera.position;
    $('roPos').textContent = `x ${p.x.toFixed(2)} · y ${p.y.toFixed(2)} · z ${p.z.toFixed(2)}`;
    if (typeof syncCamExtraUI === 'function') syncCamExtraUI();
    storyboardPanel?.refreshContextStrip();
    animationTimeline?.refreshStoryboardShots?.();
  }
}

/* ---------- 截图 ---------- */
const MULTI_SHOT_VIEWS = [
  { key: 'overview', label: '全览' },
  { key: 'top',      label: '俯视' },
  { key: 'front',    label: '正视' },
  { key: 'side',     label: '侧视' },
];
let shotGridFrames = null;
let shotGridBlob = null;
let shotGridUrl = '';

function revokeShotGridUrl() {
  if (shotGridUrl) {
    URL.revokeObjectURL(shotGridUrl);
    shotGridUrl = '';
  }
}

function closeShotGridOverlay() {
  $('shotGridOverlay')?.classList.add('hidden');
}

function downloadShot() {
  // 截屏瞬间隐藏全部 UI —— 导出的是纯 3D 画面，不带面板/HUD/取景框/关节环/选中边框
  cancelMaterialTransition();
  document.body.classList.add('shot-mode');
  jointGizmo?.setSuppressed(true);
  selectionOutline.setSuppressed(true);
  renderFrame();
  const base = (currentName.replace(/\.(glb|gltf)$/i, '') || 'model').replace(/[\\/:*?"<>|]/g, '_');
  const finishDownload = (blob, msg) => {
    document.body.classList.remove('shot-mode');
    jointGizmo?.setSuppressed(false);
    selectionOutline.setSuppressed(Boolean(state.cleanPreview || camPreviewGrid?.isSwapped?.()));
    if (!blob) { flash('截图失败'); return; }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${base}-${Date.now()}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    flash(msg);
  };

  if (state.showFrameGuide) {
    const srcW = canvas.width || VIEW_W;
    const srcH = canvas.height || VIEW_H;
    const targetAspect = getLensAspectValue();
    const { sx, sy, sw, sh } = computeCropRect(srcW, srcH, targetAspect);
    const out = document.createElement('canvas');
    out.width = sw;
    out.height = sh;
    const ctx = out.getContext('2d');
    ctx.drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);
    const ratioLabel = (LENS_ASPECT_MAP[state.lensAspect] || LENS_ASPECT_MAP['16:9']).label;
    out.toBlob((blob) => finishDownload(blob, `已保存 ${ratioLabel} PNG（${sw}×${sh}）`), 'image/png');
    return;
  }

  canvas.toBlob((blob) => finishDownload(blob, '已保存 PNG（纯画面，无 UI）'), 'image/png');
}

function resolveMultiShotSlots() {
  const slots = camPreviewGrid?.slots;
  if (!slots || slots.length < 4) {
    return MULTI_SHOT_VIEWS.map((v, idx) => ({
      slotId: idx + 1,
      camKey: v.key,
      label: v.label,
      defaultLabel: v.label,
      customPose: null,
      changed: false,
      enabled: true,
      badgeText: v.label,
      noteText: '',
      metaLabel: v.label,
    }));
  }
  return slots.slice(0, 4).map((slot, idx) => {
    const fallback = MULTI_SHOT_VIEWS[idx] || { key: 'overview', label: '全览' };
    const defaultLabel = slot.defaultLabel || fallback.label;
    const defaultCamKey = slot.defaultCamKey || fallback.key;
    const isCustomPose = Boolean(slot.customPose);
    const isPresetChanged = !isCustomPose && slot.camKey !== defaultCamKey;
    const isDisabled = slot.enabled === false;
    const changed = isCustomPose || isPresetChanged || isDisabled;

    let badgeText = defaultLabel;
    let noteText = '';
    let metaLabel = defaultLabel;
    if (changed) {
      badgeText = `机位${slot.id} · ${slot.label}`;
      if (isCustomPose || isPresetChanged) noteText = `已更改 · 原:${defaultLabel}`;
      if (isDisabled) noteText = noteText ? `${noteText} · 已禁用` : '已禁用';
      metaLabel = `机位${slot.id}:${slot.label}(已改)`;
    }

    return {
      slotId: slot.id,
      camKey: slot.camKey || defaultCamKey,
      label: slot.label || defaultLabel,
      defaultLabel,
      customPose: slot.customPose || null,
      roll: slot.customPose?.roll ?? slot.roll ?? 0,
      changed,
      enabled: !isDisabled,
      badgeText,
      noteText,
      metaLabel,
    };
  });
}

function captureMultiViewFrames() {
  let targetBounds = !modelBounds.isEmpty() ? modelBounds.clone() : computeWholeSceneBounds();
  if (targetBounds.isEmpty()) {
    targetBounds = new THREE.Box3(new THREE.Vector3(-6, 0, -6), new THREE.Vector3(6, 4, 6));
  }

  const savedPos = camera.position.clone();
  const savedQuat = camera.quaternion.clone();
  const savedTarget = orbit.target.clone();
  const savedFov = camera.fov;
  const savedTransformVis = transformHelper.visible;

  const useCrop = Boolean(state.showFrameGuide);
  const targetAspect = useCrop ? getLensAspectValue() : Math.max(0.2, camera.aspect);
  const frameParams = useCrop
    ? getFramingProjectionParams(camera.aspect, savedFov)
    : { aspect: Math.max(0.2, camera.aspect), fovDeg: savedFov };
  const cropRect = useCrop
    ? computeCropRect(canvas.width || VIEW_W, canvas.height || VIEW_H, targetAspect)
    : { sx: 0, sy: 0, sw: canvas.width || VIEW_W, sh: canvas.height || VIEW_H };

  const cellLong = Math.min(1280, Math.max(640, cropRect.sw));
  const cellW = targetAspect >= 1 ? cellLong : Math.max(360, Math.round(cellLong * targetAspect));
  const cellH = Math.max(360, Math.round(cellW / Math.max(0.2, targetAspect)));
  const slotViews = resolveMultiShotSlots();
  const frames = [];

  transformHelper.visible = false;
  jointGizmo?.setSuppressed(true);
  selectionOutline.setSuppressed(true);
  document.body.classList.add('shot-mode');

  try {
    for (const view of slotViews) {
      if (view.customPose) {
        const poseFov = view.customPose.fov ?? focalToFov(view.customPose.focal ?? state.focal);
        camera.fov = poseFov;
        camera.updateProjectionMatrix();
        camera.position.copy(view.customPose.position);
        camera.quaternion.copy(view.customPose.quaternion);
        camera.updateMatrixWorld(true);
      } else {
        camera.fov = savedFov;
        camera.updateProjectionMatrix();
        const pose = computePresetPoseForBounds(THREE, view.camKey, targetBounds, frameParams.aspect, frameParams.fovDeg);
        if (pose) {
          camera.position.copy(pose.position);
          camera.lookAt(pose.target);
          if (Math.abs(view.roll || 0) > 1e-4) {
            _rollQ.setFromAxisAngle(_rollAxisZ, THREE.MathUtils.degToRad(view.roll));
            camera.quaternion.multiply(_rollQ);
          }
          camera.updateMatrixWorld(true);
        }
      }
      renderFrame();

      const tile = document.createElement('canvas');
      tile.width = cellW;
      tile.height = cellH;
      const tctx = tile.getContext('2d');
      tctx.drawImage(canvas, cropRect.sx, cropRect.sy, cropRect.sw, cropRect.sh, 0, 0, cellW, cellH);
      frames.push({ ...view, canvas: tile });
    }
  } finally {
    camera.fov = savedFov;
    camera.updateProjectionMatrix();
    camera.position.copy(savedPos);
    camera.quaternion.copy(savedQuat);
    orbit.target.copy(savedTarget);
    camera.updateMatrixWorld(true);
    transformHelper.visible = savedTransformVis;
    jointGizmo?.setSuppressed(false);
    selectionOutline.setSuppressed(Boolean(state.cleanPreview || camPreviewGrid?.isSwapped?.()));
    document.body.classList.remove('shot-mode');
    renderFrame();
  }

  return { cellW, cellH, frames };
}

function compositeShotGrid(showLabels = true) {
  if (!shotGridFrames?.frames?.length) return;
  const { cellW, cellH, frames } = shotGridFrames;
  const pad = 12;
  const gap = 8;
  const totalW = cellW * 2 + gap + pad * 2;
  const totalH = cellH * 2 + gap + pad * 2;

  const out = document.createElement('canvas');
  out.width = totalW;
  out.height = totalH;
  const ctx = out.getContext('2d');

  ctx.fillStyle = '#141415';
  ctx.fillRect(0, 0, totalW, totalH);

  frames.forEach((item, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const x = pad + col * (cellW + gap);
    const y = pad + row * (cellH + gap);

    ctx.drawImage(item.canvas, x, y, cellW, cellH);
    ctx.strokeStyle = item.changed ? 'rgba(255, 131, 38, 0.72)' : '#343438';
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 1, y + 1, cellW - 2, cellH - 2);

    if (showLabels) {
      const fontSize = Math.max(18, Math.round(cellH * 0.042));
      const noteSize = Math.max(13, Math.round(fontSize * 0.76));
      ctx.font = `600 ${fontSize}px "Segoe UI", system-ui, -apple-system, sans-serif`;
      const mainText = item.badgeText || item.label;
      const mainW = ctx.measureText(mainText).width;
      let noteW = 0;
      if (item.noteText) {
        ctx.font = `500 ${noteSize}px "Segoe UI", system-ui, -apple-system, sans-serif`;
        noteW = ctx.measureText(item.noteText).width + fontSize * 0.65;
      }

      const boxH = Math.round(fontSize * 1.68);
      const boxW = Math.round(mainW + noteW + fontSize * 1.45);
      const lx = x + 14;
      const ly = y + 14;

      ctx.fillStyle = 'rgba(20, 20, 22, 0.86)';
      ctx.fillRect(lx, ly, boxW, boxH);
      ctx.fillStyle = item.changed ? '#ff9f4d' : '#ff8326';
      ctx.fillRect(lx, ly, 4, boxH);
      ctx.strokeStyle = item.changed ? 'rgba(255, 131, 38, 0.45)' : 'rgba(255, 255, 255, 0.16)';
      ctx.lineWidth = 1;
      ctx.strokeRect(lx, ly, boxW, boxH);

      ctx.font = `600 ${fontSize}px "Segoe UI", system-ui, -apple-system, sans-serif`;
      ctx.fillStyle = '#f2f2f2';
      ctx.textBaseline = 'middle';
      const textX = lx + Math.round(fontSize * 0.58);
      ctx.fillText(mainText, textX, ly + boxH / 2 + 1);

      if (item.noteText) {
        ctx.font = `500 ${noteSize}px "Segoe UI", system-ui, -apple-system, sans-serif`;
        ctx.fillStyle = '#ffb375';
        ctx.fillText(item.noteText, textX + mainW + Math.round(fontSize * 0.48), ly + boxH / 2 + 1);
      }
    }
  });

  if ($('shotGridMeta')) {
    const summary = frames.map((f) => f.metaLabel || f.label).join(' / ');
    const ratioTag = state.showFrameGuide ? ` · ${(LENS_ASPECT_MAP[state.lensAspect] || LENS_ASPECT_MAP['16:9']).label}` : '';
    $('shotGridMeta').textContent = `${totalW} × ${totalH} px${ratioTag} · ${summary}`;
  }

  out.toBlob((blob) => {
    if (!blob) { flash('生成多宫格对比图失败'); return; }
    shotGridBlob = blob;
    revokeShotGridUrl();
    shotGridUrl = URL.createObjectURL(blob);
    const img = $('shotGridPreviewImg');
    if (img) img.src = shotGridUrl;
    $('shotGridOverlay')?.classList.remove('hidden');
  }, 'image/png');
}

function openMultiViewShotPreview() {
  cancelMaterialTransition();
  shotGridFrames = captureMultiViewFrames();
  const showLabels = $('chkShotGridLabels') ? $('chkShotGridLabels').checked : true;
  compositeShotGrid(showLabels);
}

function downloadMultiViewShot() {
  if (!shotGridBlob) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(shotGridBlob);
  const base = (currentName.replace(/\.(glb|gltf)$/i, '') || 'model').replace(/[\\/:*?"<>|]/g, '_');
  a.download = `${base}-4views-${Date.now()}.png`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  flash('已保存四视角对比 PNG');
}

function triggerShot() {
  if (state.shotMode === 'grid') openMultiViewShotPreview();
  else downloadShot();
}

let toastTimer = null;
function flash(msg) {
  let el = $('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    el.style.cssText = 'position:fixed;left:50%;bottom:28px;transform:translateX(-50%);background:#1f1f1f;color:#f2f2f2;border:1px solid #383838;padding:8px 16px;border-radius:7px;font:13px system-ui;z-index:99;opacity:0;transition:opacity .2s;pointer-events:none;box-shadow:0 6px 20px rgba(0,0,0,0.45)';
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.style.opacity = '1';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.style.opacity = '0'; }, 1600);
}

/* ============================================================
 * UI 绑定
 * ==========================================================*/
function bindRange(id, key, fmt, after) {
  const el = $(id), out = $(id + 'Out');
  if (!el) return;
  const apply = () => {
    const v = parseFloat(el.value);
    state[key] = v;
    if (out) out.textContent = fmt(v);
    if (after) after(v);
  };
  el.addEventListener('input', apply);
  apply();
}
function bindCheck(id, key, after) {
  const el = $(id);
  if (!el) return;
  const apply = () => { state[key] = el.checked; if (after) after(el.checked); };
  el.addEventListener('change', apply);
  apply();
}

/* 模型下拉：由自动发现列表填充 */
function populateModels() {
  const sel = $('modelSelect');
  sel.innerHTML = '';
  MODEL_LIST.forEach((m) => {
    const opt = document.createElement('option');
    opt.value = m.url;
    opt.textContent = m.name;
    sel.appendChild(opt);
  });
  $('modelCount').textContent = String(MODEL_LIST.length);

  const wanted = Q.get('model');
  let initial = MODEL_LIST[0];
  if (wanted) {
    const hit = MODEL_LIST.find((m) => m.name === wanted || m.name === wanted + '.glb' || m.url.endsWith(wanted));
    if (hit) initial = hit;
    else if (/^https?:/.test(wanted)) initial = { url: wanted, name: decodeURIComponent(wanted.split('/').pop()) };
  }
  if (initial) {
    sel.value = initial.url;
    loadModel(initial.url, initial.name);
  } else {
    setLoading(false);
    loadScenePlacedProps('default');
    polyforkManager.load('default');
    flash('src/models 下没有 GLB');
  }
}
populateModels();
$('modelSelect').addEventListener('change', (e) => {
  const opt = e.target.selectedOptions[0];
  loadModel(e.target.value, opt ? opt.textContent : 'model');
});

/* 机位 */
document.querySelectorAll('#camPresets button').forEach((btn) => {
  btn.addEventListener('click', () => applyCamera(btn.dataset.cam));
});
document.querySelectorAll('#segCameraMode button').forEach((btn) => {
  btn.addEventListener('click', () => setCamMode(btn.dataset.mode));
});
$('btnReset').addEventListener('click', () => applyCamera('overview'));
$('btnFrame').addEventListener('click', () => {
  storyboardPanel?.clearActiveShot?.();
  clearScopedPerspectiveIfActive();
  tiltTargetKind = 'slot';
  frameModel(new THREE.Vector3(-0.62, 0.62, -0.78), 0.12, 0);
  const activeSlotId = camPreviewGrid?.getActiveSlotId?.() ?? -1;
  if (activeSlotId >= 1) {
    camPreviewGrid.setSlotRoll(activeSlotId, 0);
  }
});
$('camRoll')?.addEventListener('input', (e) => {
  cancelCameraTransition();
  setCameraRoll(+e.target.value, { persistTarget: true, updateThumbnail: false, silent: true });
});
$('camRoll')?.addEventListener('change', (e) => {
  if (tiltTargetKind === 'shot' && storyboardPanel?.getActiveShotId?.()) {
    setCameraRoll(+e.target.value, { persistTarget: true, updateThumbnail: true, silent: true });
  }
});
$('btnResetCamRoll')?.addEventListener('click', () => {
  cancelCameraTransition();
  setCameraRoll(0, { persistTarget: true, updateThumbnail: true, silent: false });
});
$('btnShot').addEventListener('click', triggerShot);
$('btnShotGrid')?.addEventListener('click', openMultiViewShotPreview);
$('shotMode')?.addEventListener('change', (e) => {
  state.shotMode = e.target.value === 'grid' ? 'grid' : 'single';
});
$('chkShotGridLabels')?.addEventListener('change', (e) => {
  compositeShotGrid(e.target.checked);
});
$('btnRegenShotGrid')?.addEventListener('click', openMultiViewShotPreview);
$('btnDownloadShotGrid')?.addEventListener('click', downloadMultiViewShot);
$('btnCloseShotGrid')?.addEventListener('click', closeShotGridOverlay);
$('btnCloseShotGridTop')?.addEventListener('click', closeShotGridOverlay);
$('shotGridOverlay')?.addEventListener('click', (e) => {
  if (e.target === $('shotGridOverlay')) closeShotGridOverlay();
});

$('sensorFrame')?.addEventListener('change', (e) => {
  setSensorFrame(e.target.value, { persist: true });
  camPreviewGrid?.markDirty();
});
/* 镜头设置表单 */
$('lensAspectTrigger')?.addEventListener('click', (e) => {
  e.stopPropagation();
  toggleLensAspectMenu();
});
document.querySelectorAll('#lensAspectMenu .lens-menu-opt').forEach((btn) => {
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const key = btn.dataset.aspect || '16:9';
    setLensAspect(key, { persist: true });
    toggleLensAspectMenu(false);
  });
});
document.addEventListener('click', (e) => {
  const trigger = $('lensAspectTrigger');
  const menu = $('lensAspectMenu');
  if (menu && !menu.classList.contains('hidden') && !menu.contains(e.target) && !trigger?.contains(e.target)) {
    toggleLensAspectMenu(false);
  }
});
window.addEventListener('resize', positionLensAspectMenu);
($('panelScroll') || $('panel'))?.addEventListener('scroll', positionLensAspectMenu);
$('chkShowFrameGuide')?.addEventListener('change', (e) => {
  setShowFrameGuide(e.target.checked, { persist: true });
});
$('chkRuleOfThirds')?.addEventListener('change', (e) => {
  setShowRuleOfThirds(e.target.checked, { persist: true });
});
$('chkFrameBlackout')?.addEventListener('change', (e) => {
  setFrameBlackout(e.target.checked, { persist: true });
});
$('btnLensFrameShot')?.addEventListener('click', triggerShot);
$('focalPreset')?.addEventListener('change', (e) => {
  if (e.target.value === 'custom') return;
  if (typeof clearExtendedFovOverride === 'function') clearExtendedFovOverride();
  setFocal(+e.target.value, true, { persist: true });
  camPreviewGrid?.markDirty();
});
$('focal')?.addEventListener('input', (e) => {
  if (typeof clearExtendedFovOverride === 'function') clearExtendedFovOverride();
  setFocal(+e.target.value, true, { persist: true });
  camPreviewGrid?.markDirty();
});
bindRange('moveSpeed', 'moveSpeed', (v) => v.toFixed(1));
bindRange('lookSpeed', 'lookSpeed', (v) => v.toFixed(2));

/* ============================================================
 * 标准透视库与视角扩展参数（默认不启用，永久记忆，支持重置）
 * ==========================================================*/
const PERSP_PREFS_STORAGE_KEY = 'glb_studio_perspective_prefs_v1';
const DEFAULT_PERSP_PREFS = {
  projId: 'none',
  showOverlay: true,
  gridOpacity: 0.48,
  showFovRings: true,
  showVpMarkers: true,
  fovOverride: null,
  clampAboveGround: false,
  extraDirty: false,
};

function loadPerspPrefs() {
  try {
    const raw = localStorage.getItem(PERSP_PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PERSP_PREFS };
    const parsed = JSON.parse(raw);
    const projId = parsed?.projId && PERSPECTIVE_MAP[parsed.projId] ? parsed.projId : 'none';
    const fovOverride = Number.isFinite(Number(parsed?.fovOverride)) && parsed.fovOverride !== null
      ? THREE.MathUtils.clamp(Math.round(Number(parsed.fovOverride)), 15, 360)
      : null;
    const gridOpacity = Number.isFinite(Number(parsed?.gridOpacity))
      ? THREE.MathUtils.clamp(Number(parsed.gridOpacity), 0.15, 0.95)
      : DEFAULT_PERSP_PREFS.gridOpacity;
    return {
      projId,
      showOverlay: typeof parsed?.showOverlay === 'boolean' ? parsed.showOverlay : true,
      gridOpacity,
      showFovRings: typeof parsed?.showFovRings === 'boolean' ? parsed.showFovRings : true,
      showVpMarkers: typeof parsed?.showVpMarkers === 'boolean' ? parsed.showVpMarkers : true,
      fovOverride,
      clampAboveGround: !!parsed?.clampAboveGround,
      extraDirty: !!parsed?.extraDirty || projId !== 'none' || fovOverride !== null || !!parsed?.clampAboveGround,
    };
  } catch {
    return { ...DEFAULT_PERSP_PREFS };
  }
}

function savePerspPrefs() {
  try {
    localStorage.setItem(PERSP_PREFS_STORAGE_KEY, JSON.stringify(perspPrefs));
  } catch {
    // 忽略存储受限场景
  }
}

const perspPrefs = loadPerspPrefs();
let perspectiveSource = perspPrefs.projId && perspPrefs.projId !== 'none' ? 'manual' : 'none';
let prePerspCameraSnapshot = null;
const perspCanvas = $('perspectiveGuideCanvas');
const _perspRight = new THREE.Vector3();
const _perspUp = new THREE.Vector3();
const _perspFwd = new THREE.Vector3();
const _perspTmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');
const _perspOffset = new THREE.Vector3();
let activeExtraControl = null;

function getPerspectiveGroundY() {
  if (modelBounds && !modelBounds.isEmpty()) return modelBounds.min.y;
  return 0;
}

function clampCameraAboveGroundIfEnabled() {
  if (!perspPrefs.clampAboveGround) return;
  const minY = getPerspectiveGroundY() + 0.08;
  if (camera.position.y < minY) {
    camera.position.y = minY;
  }
}

function getCameraWorldBasis() {
  _perspRight.set(1, 0, 0).applyQuaternion(camera.quaternion).normalize();
  _perspUp.set(0, 1, 0).applyQuaternion(camera.quaternion).normalize();
  _perspFwd.set(0, 0, -1).applyQuaternion(camera.quaternion).normalize();
  return {
    right: { x: _perspRight.x, y: _perspRight.y, z: _perspRight.z },
    up: { x: _perspUp.x, y: _perspUp.y, z: _perspUp.z },
    fwd: { x: _perspFwd.x, y: _perspFwd.y, z: _perspFwd.z },
  };
}

function updatePerspectiveGuideOverlay() {
  if (!perspCanvas) return;
  const active = perspPrefs.projId !== 'none'
    && perspPrefs.showOverlay
    && !camPreviewGrid?.isSwapped?.()
    && !document.body.classList.contains('shot-mode');
  if (!active) {
    if (!perspCanvas.classList.contains('hidden')) {
      perspCanvas.classList.add('hidden');
      clearPerspectiveGuideOverlay(perspCanvas);
    }
    return;
  }
  if (perspCanvas.classList.contains('hidden')) {
    perspCanvas.classList.remove('hidden');
  }
  renderPerspectiveGuideOverlay(perspCanvas, {
    projId: perspPrefs.projId,
    basis: getCameraWorldBasis(),
    fovDeg: perspPrefs.fovOverride ?? camera.fov,
    opacity: perspPrefs.gridOpacity,
    showFovRings: perspPrefs.showFovRings,
    showVpMarkers: perspPrefs.showVpMarkers,
    showHorizon: true,
    gridDensity: 12,
  });
}

function applyExtendedFovValue(fovDeg, { persist = true, renderFovOverride = null } = {}) {
  const clamped = THREE.MathUtils.clamp(Math.round(Number(fovDeg) || camera.fov), 15, 360);
  perspPrefs.fovOverride = clamped;
  perspPrefs.extraDirty = true;
  const renderFov = Number.isFinite(renderFovOverride)
    ? THREE.MathUtils.clamp(renderFovOverride, 15, 145)
    : THREE.MathUtils.clamp(clamped, 15, 145);
  state.fov = renderFov;
  camera.fov = renderFov;
  camera.updateProjectionMatrix();
  if ($('camExtraFov')) $('camExtraFov').value = String(clamped);
  if ($('camExtraFovOut')) $('camExtraFovOut').textContent = `${clamped}°`;
  camPreviewGrid?.markDirty();
  if (persist) savePerspPrefs();
  syncPerspAndExtraStatus();
}

function capturePrePerspSnapshot() {
  if (prePerspCameraSnapshot) return;
  prePerspCameraSnapshot = {
    position: camera.position.clone(),
    target: orbit.target.clone(),
    quaternion: camera.quaternion.clone(),
    roll: state.camRoll,
    camMode: state.camMode,
    focal: state.focal,
  };
}

function restorePrePerspSnapshot() {
  if (!prePerspCameraSnapshot) return false;
  const snap = prePerspCameraSnapshot;
  prePerspCameraSnapshot = null;
  camera.position.copy(snap.position);
  orbit.target.copy(snap.target);
  camera.quaternion.copy(snap.quaternion);
  state.camRoll = normalizeRollDeg(snap.roll || 0);
  syncFlyFromCamera();
  if (state.camMode === 'orbit') {
    const prevDamp = orbit.enableDamping;
    orbit.enableDamping = false;
    orbit.update();
    orbit.enableDamping = prevDamp;
    applyCurrentRollToCamera();
  }
  syncCamRollUI();
  return true;
}

function resetPerspAndExtraToDefault(message = '已重置透视库与视角扩展参数为默认') {
  closeCustomSelectMenu();
  perspPrefs.projId = 'none';
  perspPrefs.showOverlay = true;
  perspPrefs.gridOpacity = DEFAULT_PERSP_PREFS.gridOpacity;
  perspPrefs.showFovRings = true;
  perspPrefs.showVpMarkers = true;
  perspPrefs.fovOverride = null;
  perspPrefs.clampAboveGround = false;
  perspPrefs.extraDirty = false;
  perspectiveSource = 'none';
  savePerspPrefs();
  setFocal(state.focal, true, { persist: false });
  restorePrePerspSnapshot();
  syncPerspUI();
  syncCamExtraUI();
  updatePerspectiveGuideOverlay();
  camPreviewGrid?.markDirty();
  if (message) flash(message);
}

function getCurrentPerspectiveSnapshot() {
  const projId = perspPrefs.projId && PERSPECTIVE_MAP[perspPrefs.projId] ? perspPrefs.projId : 'none';
  return {
    perspProjId: projId,
    perspProjName: projId !== 'none' ? PERSPECTIVE_MAP[projId].name : '',
    perspFovOverride: projId !== 'none' && perspPrefs.fovOverride !== null ? perspPrefs.fovOverride : null,
  };
}

function applyRecordedPerspective(rec, { source = 'shot', restoreBaseFov = false } = {}) {
  const nextId = rec?.perspProjId && PERSPECTIVE_MAP[rec.perspProjId] ? rec.perspProjId : 'none';
  const nextFov = nextId !== 'none' && Number.isFinite(Number(rec?.perspFovOverride)) && rec.perspFovOverride !== null
    ? THREE.MathUtils.clamp(Math.round(Number(rec.perspFovOverride)), 15, 360)
    : null;
  perspPrefs.projId = nextId;
  perspPrefs.fovOverride = nextFov;
  perspPrefs.extraDirty = nextId !== 'none' || nextFov !== null || perspPrefs.clampAboveGround;
  perspectiveSource = nextId !== 'none' ? source : 'none';
  if (nextFov !== null) {
    const savedProj = PERSPECTIVE_MAP[nextId];
    const renderFov = savedProj && Number.isFinite(savedProj.renderFov)
      ? THREE.MathUtils.clamp(savedProj.renderFov, 15, 145)
      : THREE.MathUtils.clamp(nextFov, 15, 145);
    state.fov = renderFov;
    camera.fov = renderFov;
    camera.updateProjectionMatrix();
  } else if (restoreBaseFov) {
    const baseFov = focalToFov(state.focal, state.sensorFrame);
    state.fov = baseFov;
    camera.fov = baseFov;
    camera.updateProjectionMatrix();
  }
  savePerspPrefs();
  syncPerspUI();
  syncCamExtraUI();
  updatePerspectiveGuideOverlay();
}

function clearScopedPerspectiveIfActive() {
  if (perspectiveSource === 'shot' || perspectiveSource === 'slot') {
    applyRecordedPerspective(null, { source: 'none', restoreBaseFov: true });
  }
}

function clearExtendedFovOverride() {
  if (perspPrefs.fovOverride === null) return;
  perspPrefs.fovOverride = null;
  perspPrefs.extraDirty = perspPrefs.clampAboveGround;
  savePerspPrefs();
  syncPerspAndExtraStatus();
  syncCamExtraUI();
}

function getCameraAnglesAndDistance() {
  _perspTmpEuler.setFromQuaternion(camera.quaternion, 'YXZ');
  const yawDeg = THREE.MathUtils.radToDeg(_perspTmpEuler.y);
  const pitchDeg = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(_perspTmpEuler.x), -89, 89);
  const dist = Math.max(0.25, camera.position.distanceTo(orbit.target));
  return { yawDeg, pitchDeg, dist };
}

function applyExtendedCameraPose({ yawDeg, pitchDeg, dist } = {}) {
  cancelCameraTransition();
  cancelStoryboardMove();
  const cur = getCameraAnglesAndDistance();
  const nextYaw = Number.isFinite(yawDeg) ? yawDeg : cur.yawDeg;
  const nextPitch = THREE.MathUtils.clamp(Number.isFinite(pitchDeg) ? pitchDeg : cur.pitchDeg, -89, 89);
  const nextDist = THREE.MathUtils.clamp(Number.isFinite(dist) ? dist : cur.dist, 0.25, 50);

  if (state.camMode === 'orbit') {
    const q = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(THREE.MathUtils.degToRad(nextPitch), THREE.MathUtils.degToRad(nextYaw), THREE.MathUtils.degToRad(state.camRoll), 'YXZ')
    );
    _perspOffset.set(0, 0, nextDist).applyQuaternion(q);
    camera.position.copy(orbit.target).add(_perspOffset);
    camera.quaternion.copy(q);
    const prevDamp = orbit.enableDamping;
    orbit.enableDamping = false;
    orbit.update();
    orbit.enableDamping = prevDamp;
    applyCurrentRollToCamera();
    syncFlyFromCamera();
  } else {
    const q = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(THREE.MathUtils.degToRad(nextPitch), THREE.MathUtils.degToRad(nextYaw), THREE.MathUtils.degToRad(state.camRoll), 'YXZ')
    );
    camera.quaternion.copy(q);
    yaw = THREE.MathUtils.degToRad(nextYaw);
    pitch = THREE.MathUtils.degToRad(nextPitch);
    _perspFwd.set(0, 0, -1).applyQuaternion(q);
    if (Number.isFinite(dist)) {
      orbit.target.copy(camera.position).addScaledVector(_perspFwd, nextDist);
    } else {
      orbit.target.copy(camera.position).addScaledVector(_perspFwd, cur.dist);
    }
  }
  clampCameraAboveGroundIfEnabled();
  perspPrefs.extraDirty = true;
  savePerspPrefs();
  syncPerspAndExtraStatus();
  syncCamExtraUI();
}

function syncPerspAndExtraStatus() {
  const perspActive = perspPrefs.projId !== 'none';
  const pTag = $('perspStatusTag');
  if (pTag) {
    pTag.textContent = perspActive ? '已启用' : '未启用';
    pTag.classList.toggle('is-active', perspActive);
  }
  const extraActive = perspActive || perspPrefs.extraDirty || perspPrefs.fovOverride !== null || perspPrefs.clampAboveGround;
  if ($('btnResetPersp')) $('btnResetPersp').disabled = !extraActive;
  if ($('perspOptions')) $('perspOptions').classList.toggle('hidden', !perspActive);

  const eTag = $('camExtraStatusTag');
  if (eTag) {
    eTag.textContent = extraActive ? '已联动' : '默认';
    eTag.classList.toggle('is-active', extraActive);
  }
  if ($('btnResetCamExtra')) $('btnResetCamExtra').disabled = !extraActive;
}

function syncPerspUI() {
  const trigText = $('perspProjTriggerText');
  if (trigText) {
    const activeProj = PERSPECTIVE_MAP[perspPrefs.projId];
    trigText.textContent = activeProj ? activeProj.name : '未启用（项目默认）';
  }
  if ($('chkPerspOverlay')) $('chkPerspOverlay').checked = perspPrefs.showOverlay;
  if ($('perspOpacity')) $('perspOpacity').value = String(perspPrefs.gridOpacity);
  if ($('perspOpacityOut')) $('perspOpacityOut').textContent = `${Math.round(perspPrefs.gridOpacity * 100)}%`;
  if ($('chkPerspFovRings')) $('chkPerspFovRings').checked = perspPrefs.showFovRings;
  if ($('chkPerspVp')) $('chkPerspVp').checked = perspPrefs.showVpMarkers;
  if ($('chkClampGround')) $('chkClampGround').checked = perspPrefs.clampAboveGround;
  syncPerspAndExtraStatus();
}

function syncCamExtraUI() {
  const fovVal = perspPrefs.fovOverride !== null ? perspPrefs.fovOverride : Math.round(camera.fov);
  if (activeExtraControl !== 'fov') {
    if ($('camExtraFov')) $('camExtraFov').value = String(THREE.MathUtils.clamp(fovVal, 15, 360));
    if ($('camExtraFovOut')) $('camExtraFovOut').textContent = `${fovVal}°`;
  }
  const { yawDeg, pitchDeg, dist } = getCameraAnglesAndDistance();
  if (activeExtraControl !== 'dist') {
    const dClamped = THREE.MathUtils.clamp(dist, 0.25, 50);
    if ($('camExtraDist')) $('camExtraDist').value = dClamped.toFixed(2);
    if ($('camExtraDistOut')) $('camExtraDistOut').textContent = `${dClamped.toFixed(1)}m`;
  }
  if (activeExtraControl !== 'yaw') {
    const yRound = Math.round(THREE.MathUtils.clamp(yawDeg, -180, 180));
    if ($('camExtraYaw')) $('camExtraYaw').value = String(yRound);
    if ($('camExtraYawOut')) $('camExtraYawOut').textContent = `${yRound}°`;
  }
  if (activeExtraControl !== 'pitch') {
    const pRound = Math.round(THREE.MathUtils.clamp(pitchDeg, -89, 89));
    if ($('camExtraPitch')) $('camExtraPitch').value = String(pRound);
    if ($('camExtraPitchOut')) $('camExtraPitchOut').textContent = `${pRound}°`;
  }
}

// 标准透视库自定义下拉列表（滚动条与项目一致，选中联动视角扩展参数与视窗透视）
const perspTriggerEl = $('perspProjTrigger');
function selectPerspectiveProjection(nextId) {
  const validId = nextId && PERSPECTIVE_MAP[nextId] ? nextId : 'none';
  if (validId === 'none') {
    resetPerspAndExtraToDefault('已停用标准透视库，恢复项目默认');
    return;
  }
  if (perspPrefs.projId === 'none') {
    capturePrePerspSnapshot();
  }
  const proj = PERSPECTIVE_MAP[validId];
  perspPrefs.projId = validId;
  perspPrefs.extraDirty = true;
  perspectiveSource = 'manual';

  // 联动视角扩展参数与 3D 视窗透视效果
  applyExtendedFovValue(proj.defaultFov, {
    persist: false,
    renderFovOverride: Number.isFinite(proj.renderFov) ? proj.renderFov : null,
  });
  const posePatch = {};
  if (Number.isFinite(proj.presetYaw)) posePatch.yawDeg = proj.presetYaw;
  if (Number.isFinite(proj.presetPitch)) posePatch.pitchDeg = proj.presetPitch;
  if (Object.keys(posePatch).length > 0) {
    applyExtendedCameraPose(posePatch);
  }
  savePerspPrefs();
  syncPerspUI();
  syncCamExtraUI();
  updatePerspectiveGuideOverlay();
  camPreviewGrid?.markDirty();
  flash(`已切换至「${proj.name}」（视场 ${proj.defaultFov}°）`);
}

if (perspTriggerEl) {
  const perspTopItems = [{ value: 'none', label: '未启用（项目默认）', title: '停用透视参考并恢复默认参数' }];
  const perspMenuGroups = PERSPECTIVE_GROUPS.map((grp) => ({
    label: grp.cat,
    items: grp.items.map((item) => ({
      value: item.id,
      label: item.name,
      title: `${item.name} · 默认视场 ${item.defaultFov}°`,
    })),
  }));
  perspTriggerEl.addEventListener('click', (e) => {
    e.stopPropagation();
    openCustomSelectMenu(perspTriggerEl, {
      topItems: perspTopItems,
      groups: perspMenuGroups,
      value: perspPrefs.projId,
      minWidth: 230,
      onSelect: (val) => selectPerspectiveProjection(val),
    });
  });
}

$('chkPerspOverlay')?.addEventListener('change', (e) => {
  perspPrefs.showOverlay = e.target.checked;
  savePerspPrefs();
  updatePerspectiveGuideOverlay();
});
$('perspOpacity')?.addEventListener('input', (e) => {
  perspPrefs.gridOpacity = THREE.MathUtils.clamp(+e.target.value, 0.15, 0.95);
  if ($('perspOpacityOut')) $('perspOpacityOut').textContent = `${Math.round(perspPrefs.gridOpacity * 100)}%`;
  savePerspPrefs();
  updatePerspectiveGuideOverlay();
});
$('chkPerspFovRings')?.addEventListener('change', (e) => {
  perspPrefs.showFovRings = e.target.checked;
  savePerspPrefs();
  updatePerspectiveGuideOverlay();
});
$('chkPerspVp')?.addEventListener('change', (e) => {
  perspPrefs.showVpMarkers = e.target.checked;
  savePerspPrefs();
  updatePerspectiveGuideOverlay();
});
$('btnResetPersp')?.addEventListener('click', () => {
  resetPerspAndExtraToDefault('已重置标准透视库与视角扩展参数');
});

const bindExtraDragGuard = (id, key) => {
  const el = $(id);
  if (!el) return;
  el.addEventListener('pointerdown', () => { activeExtraControl = key; });
  el.addEventListener('pointerup', () => { if (activeExtraControl === key) activeExtraControl = null; });
  el.addEventListener('change', () => { if (activeExtraControl === key) activeExtraControl = null; });
  el.addEventListener('blur', () => { if (activeExtraControl === key) activeExtraControl = null; });
};
bindExtraDragGuard('camExtraFov', 'fov');
bindExtraDragGuard('camExtraDist', 'dist');
bindExtraDragGuard('camExtraYaw', 'yaw');
bindExtraDragGuard('camExtraPitch', 'pitch');

$('camExtraFov')?.addEventListener('input', (e) => {
  applyExtendedFovValue(+e.target.value, { persist: true });
});
$('camExtraDist')?.addEventListener('input', (e) => {
  const d = THREE.MathUtils.clamp(+e.target.value, 0.25, 50);
  if ($('camExtraDistOut')) $('camExtraDistOut').textContent = `${d.toFixed(1)}m`;
  applyExtendedCameraPose({ dist: d });
});
$('camExtraYaw')?.addEventListener('input', (e) => {
  const y = THREE.MathUtils.clamp(+e.target.value, -180, 180);
  if ($('camExtraYawOut')) $('camExtraYawOut').textContent = `${Math.round(y)}°`;
  applyExtendedCameraPose({ yawDeg: y });
});
$('camExtraPitch')?.addEventListener('input', (e) => {
  const p = THREE.MathUtils.clamp(+e.target.value, -89, 89);
  if ($('camExtraPitchOut')) $('camExtraPitchOut').textContent = `${Math.round(p)}°`;
  applyExtendedCameraPose({ pitchDeg: p });
});
document.querySelectorAll('#camExtraAngles button').forEach((btn) => {
  btn.addEventListener('click', () => {
    const mode = btn.dataset.extraAngle;
    if (mode === 'eye') applyExtendedCameraPose({ pitchDeg: 0 });
    else if (mode === 'worm') applyExtendedCameraPose({ pitchDeg: 32 });
    else if (mode === 'bird') applyExtendedCameraPose({ pitchDeg: -48 });
  });
});
$('chkClampGround')?.addEventListener('change', (e) => {
  perspPrefs.clampAboveGround = e.target.checked;
  perspPrefs.extraDirty = perspPrefs.projId !== 'none' || perspPrefs.clampAboveGround || perspPrefs.fovOverride !== null;
  if (perspPrefs.clampAboveGround) clampCameraAboveGroundIfEnabled();
  savePerspPrefs();
  syncPerspAndExtraStatus();
});
$('btnResetCamExtra')?.addEventListener('click', () => {
  resetPerspAndExtraToDefault('已重置标准透视库与视角扩展参数');
});

// 初始化（仅当用户曾主动修改过扩展 FOV 或透视库时才恢复对应值，默认保持项目原有数值）
syncPerspUI();
if (perspPrefs.fovOverride !== null) {
  const savedProj = PERSPECTIVE_MAP[perspPrefs.projId];
  applyExtendedFovValue(perspPrefs.fovOverride, {
    persist: false,
    renderFovOverride: savedProj && Number.isFinite(savedProj.renderFov) ? savedProj.renderFov : null,
  });
}
syncCamExtraUI();

/* 环境 */
$('envPreset').addEventListener('change', (e) => {
  state.env = e.target.value;
  $('gradEditor').style.display = state.env === 'gradient' ? 'block' : 'none';
  if (state.env === 'file') { $('hdrInput').click(); return; }
  setEnv(state.env);
});
$('chkSky')?.addEventListener('change', (e) => { state.skyOn = e.target.checked; applySky(); });
$('skyPreset')?.addEventListener('change', (e) => { state.skyPreset = e.target.value; applySky(); });
$('chkSkyEnv')?.addEventListener('change', (e) => {
  state.skyEnv = e.target.checked;
  if (!state.skyEnv && envRT) scene.environment = envRT.texture;
  applySky();
});
$('gradEditor').style.display = 'none';
['gradTop', 'gradMid', 'gradBot'].forEach((id) => $(id).addEventListener('input', () => {
  if (state.env === 'gradient') setEnv('gradient');
}));
bindRange('envIntensity', 'envIntensity', (v) => v.toFixed(2), (v) => { scene.environmentIntensity = v; });
bindRange('envRotation', 'envRotation', (v) => v.toFixed(0) + '°', () => applyBackground());
bindRange('bgBlur', 'bgBlur', (v) => v.toFixed(2), () => applyBackground());
bindCheck('chkEnvAsBg', 'envAsBg', () => applyBackground());
bindCheck('chkShowBg', 'showBg', () => applyBackground());
$('hdrInput').addEventListener('change', async (e) => {
  const f = e.target.files?.[0];
  if (f) applyHDRI(await f.arrayBuffer());
});

/* 光源 */
document.querySelectorAll('#segLightPreset button').forEach((btn) => {
  btn.addEventListener('click', () => {
    const p = LIGHT_PRESETS[btn.dataset.lp];
    if (!p) return;
    Object.assign(state, {
      sunAz: p.az, sunEl: p.el, sunInt: p.intensity, sunTemp: p.temp, fill: p.fill, envInt: p.envInt,
    });
    $('sunAzimuth').value = p.az; $('sunAzimuthOut').textContent = p.az + '°';
    $('sunElevation').value = p.el; $('sunElevationOut').textContent = p.el + '°';
    $('sunIntensity').value = p.intensity; $('sunIntensityOut').textContent = p.intensity.toFixed(2);
    $('sunTemp').value = p.temp; $('sunTempOut').textContent = p.temp + 'K';
    $('fillIntensity').value = p.fill; $('fillIntensityOut').textContent = p.fill.toFixed(2);
    $('envIntensity').value = p.envInt; $('envIntensityOut').textContent = p.envInt.toFixed(2);
    scene.environmentIntensity = p.envInt;
    setEnv(p.env);
    state.skyPreset = btn.dataset.lp === 'golden' ? 'golden' : 'clear';
    if ($('skyPreset')) $('skyPreset').value = state.skyPreset;
    applySun();
    document.querySelectorAll('#segLightPreset button').forEach((b) => b.classList.toggle('on', b === btn));
  });
});
bindRange('sunAzimuth', 'sunAz', (v) => v.toFixed(0) + '°', applySun);
bindRange('sunElevation', 'sunEl', (v) => v.toFixed(0) + '°', applySun);
bindRange('sunIntensity', 'sunInt', (v) => v.toFixed(2), applySun);
bindRange('sunTemp', 'sunTemp', (v) => v.toFixed(0) + 'K', applySun);
bindRange('shadowRadius', 'shadowRadius', (v) => v.toFixed(1), applySun);
bindRange('fillIntensity', 'fill', (v) => v.toFixed(2), applySun);
bindCheck('chkShadow', 'shadow', applySun);

/* 画面 */
$('toneMapping').addEventListener('change', (e) => {
  const map = {
    aces: THREE.ACESFilmicToneMapping, agx: THREE.AgXToneMapping,
    neutral: THREE.NeutralToneMapping, reinhard: THREE.ReinhardToneMapping,
    linear: THREE.LinearToneMapping,
  };
  renderer.toneMapping = map[e.target.value] ?? THREE.ACESFilmicToneMapping;
  state.tone = e.target.value;
});
bindRange('exposure', 'exposure', (v) => v.toFixed(2), (v) => { renderer.toneMappingExposure = v; });
bindRange('pixelRatio', 'pixelRatio', (v) => v.toFixed(1), () => {
  const w = FIXED_W || window.innerWidth;
  const h = FIXED_H || window.innerHeight;
  renderer.setPixelRatio(LOW_FX ? 1 : Math.min(window.devicePixelRatio, 2) * state.pixelRatio);
  renderer.setSize(w, h, false);
  rebuildComposer();
});
function syncGridUI(v) {
  state.showGrid = Boolean(v);
  updateGridHelper();
  if ($('chkGrid')) $('chkGrid').checked = state.showGrid;
  syncDisplayMenuBadge();
  camPreviewGrid?.markDirty();
}
bindCheck('chkGrid', 'showGrid', (v) => syncGridUI(v));

/* 后期处理 */
$('postPreset')?.addEventListener('change', (e) => {
  if (e.target.value !== 'custom') applyPostPreset(e.target.value);
});
bindCheck('chkBloom', 'bloomOn', syncPostProcessing);
bindRange('bloomStrength', 'bloomStrength', (v) => v.toFixed(2), syncPostProcessing);
bindRange('bloomRadius', 'bloomRadius', (v) => v.toFixed(2), syncPostProcessing);
bindRange('bloomThreshold', 'bloomThreshold', (v) => v.toFixed(2), syncPostProcessing);

bindCheck('chkDof', 'dofOn', syncPostProcessing);
bindRange('dofFocus', 'dofFocus', (v) => v.toFixed(1) + 'm', syncPostProcessing);
bindRange('dofAperture', 'dofAperture', (v) => v.toFixed(4), syncPostProcessing);
bindRange('dofMaxBlur', 'dofMaxBlur', (v) => v.toFixed(3), syncPostProcessing);

bindCheck('chkAo', 'aoOn', syncPostProcessing);
bindRange('aoIntensity', 'aoIntensity', (v) => v.toFixed(2), syncPostProcessing);
bindRange('aoRadius', 'aoRadius', (v) => v.toFixed(2), syncPostProcessing);
syncPostPresetSelector();

/* 顶部工具栏（截图1 & 截图2） */
document.querySelectorAll('#segTransformMode button').forEach((btn) => {
  btn.addEventListener('click', () => setTransformMode(btn.dataset.tmode));
});
$('btnTransformSpace')?.addEventListener('click', toggleTransformSpace);
$('btnHistoryMenu')?.addEventListener('click', (e) => {
  e.stopPropagation();
  toggleHistoryPopover();
});
$('btnDisplayMenu')?.addEventListener('click', (e) => {
  e.stopPropagation();
  toggleDisplayPopover();
});
$('btnUndo')?.addEventListener('click', () => {
  performUndo();
  toggleHistoryPopover(false);
});
$('btnRedo')?.addEventListener('click', () => {
  performRedo();
  toggleHistoryPopover(false);
});
$('btnToggleGrid')?.addEventListener('click', (e) => {
  e.stopPropagation();
  syncGridUI(!state.showGrid);
});
$('btnToggleAxes')?.addEventListener('click', (e) => {
  e.stopPropagation();
  state.showAxes = !state.showAxes;
  syncDisplayMenuBadge();
  updateAxesHelper();
  camPreviewGrid?.markDirty();
});
$('btnToggleBbox')?.addEventListener('click', (e) => {
  e.stopPropagation();
  state.showBbox = !state.showBbox;
  syncDisplayMenuBadge();
  updateBoxHelper();
  if (state.showBbox && computeWholeSceneBounds().isEmpty()) {
    flash('已开启包围盒，载入 GLB 模型后将自动显示全场景包围盒');
  }
  camPreviewGrid?.markDirty();
});
$('btnToggleSkeleton')?.addEventListener('click', (e) => {
  e.stopPropagation();
  state.showSkeleton = !state.showSkeleton;
  syncDisplayMenuBadge();
  const count = updateSkeletonHelper();
  if (state.showSkeleton && modelRoot && count === 0) flash('当前模型不包含骨骼');
});
$('btnToggleWireframe')?.addEventListener('click', (e) => {
  e.stopPropagation();
  state.showWireframe = !state.showWireframe;
  syncDisplayMenuBadge();
  applyWireframe();
});
$('btnToggleMaterial')?.addEventListener('click', (e) => {
  e.stopPropagation();
  toggleMaterialPopover();
});
document.querySelectorAll('#materialPopover .mat-mode-btn').forEach((btn) => {
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const targetMode = btn.dataset.matmode || 'original';
    const reshuffle = targetMode === 'idcolor' && state.matViewMode === 'idcolor';
    applyMaterialViewMode(targetMode, { reshuffleId: reshuffle });
  });
});
$('materialPopover')?.addEventListener('click', (e) => {
  e.stopPropagation();
});
$('chkMatScopeScene')?.addEventListener('change', (e) => {
  state.matScopeScene = Boolean(e.target.checked);
  applyMaterialViewMode(state.matViewMode, { silent: false });
});
$('chkMatScopeCharacter')?.addEventListener('change', (e) => {
  state.matScopeCharacter = Boolean(e.target.checked);
  applyMaterialViewMode(state.matViewMode, { silent: false });
});
document.addEventListener('click', (e) => {
  const menuPairs = [
    ['materialPopover', 'btnToggleMaterial', toggleMaterialPopover],
    ['historyPopover', 'btnHistoryMenu', toggleHistoryPopover],
    ['displayPopover', 'btnDisplayMenu', toggleDisplayPopover],
  ];
  for (const [popId, trigId, toggler] of menuPairs) {
    const pop = $(popId);
    const trigger = $(trigId);
    if (pop && !pop.classList.contains('hidden') && !pop.contains(e.target) && !trigger?.contains(e.target)) {
      toggler(false);
    }
  }
});
window.addEventListener('resize', positionAllTopbarPopovers);
document.querySelector('.topbar-center')?.addEventListener('scroll', positionAllTopbarPopovers);
syncDisplayMenuBadge();
$('btnToggleAutoOrbit')?.addEventListener('click', () => setAutoOrbit(!state.autoOrbit));
$('btnCleanPreview')?.addEventListener('click', () => setCleanPreview(!state.cleanPreview));
$('btnExitCleanPreview')?.addEventListener('click', () => setCleanPreview(false));

/* 悬浮快捷键提示 */
(function initShortcutTooltips() {
  const tipEl = $('uiTooltip');
  if (!tipEl) return;
  const hideTip = () => tipEl.classList.add('hidden');
  document.querySelectorAll('[data-tip]').forEach((btn) => {
    btn.addEventListener('mouseenter', () => {
      const label = btn.dataset.tip || '';
      const key = btn.dataset.key || '';
      tipEl.innerHTML = key ? `<span>${label}</span><kbd>${key}</kbd>` : `<span>${label}</span>`;
      tipEl.classList.remove('hidden');
      const r = btn.getBoundingClientRect();
      const tw = tipEl.offsetWidth;
      const left = Math.max(8, Math.min(window.innerWidth - tw - 8, r.left + r.width / 2 - tw / 2));
      tipEl.style.left = `${left}px`;
      tipEl.style.top = `${r.bottom + 6}px`;
    });
    btn.addEventListener('mouseleave', hideTip);
    btn.addEventListener('blur', hideTip);
    btn.addEventListener('click', hideTip);
  });
  document.querySelector('.topbar-center')?.addEventListener('scroll', hideTip);
})();

/* 材质编辑绑定 */
$('matSlotSelect')?.addEventListener('change', (e) => {
  activeMatSlot = +e.target.value || 0;
  syncMaterialInspector();
});
const beginMatHistory = () => {
  if (!pendingMatBeforeSnap) {
    getEditableMaterial();
    pendingMatBeforeSnap = historyManager?.capture?.() || null;
  }
};
const commitMatHistory = (label) => {
  if (pendingMatBeforeSnap) {
    historyManager?.record?.(label, pendingMatBeforeSnap);
    pendingMatBeforeSnap = null;
  }
};
$('matColor')?.addEventListener('pointerdown', beginMatHistory);
$('matColor')?.addEventListener('focus', beginMatHistory);
$('matColor')?.addEventListener('input', (e) => {
  beginMatHistory();
  const mat = getEditableMaterial();
  if (!mat?.color) return;
  mat.color.set(e.target.value);
  mat.needsUpdate = true;
  $('matColorOut').textContent = e.target.value;
});
$('matColor')?.addEventListener('change', () => commitMatHistory('修改材质颜色'));

$('matMetalness')?.addEventListener('pointerdown', beginMatHistory);
$('matMetalness')?.addEventListener('input', (e) => {
  beginMatHistory();
  const mat = getEditableMaterial();
  if (!mat || typeof mat.metalness !== 'number') return;
  const v = parseFloat(e.target.value);
  mat.metalness = v;
  $('matMetalnessOut').textContent = v.toFixed(2);
});
$('matMetalness')?.addEventListener('change', () => commitMatHistory('修改材质金属度'));

$('matRoughness')?.addEventListener('pointerdown', beginMatHistory);
$('matRoughness')?.addEventListener('input', (e) => {
  beginMatHistory();
  const mat = getEditableMaterial();
  if (!mat || typeof mat.roughness !== 'number') return;
  const v = parseFloat(e.target.value);
  mat.roughness = v;
  $('matRoughnessOut').textContent = v.toFixed(2);
});
$('matRoughness')?.addEventListener('change', () => commitMatHistory('修改材质粗糙度'));

$('matOpacity')?.addEventListener('pointerdown', beginMatHistory);
$('matOpacity')?.addEventListener('input', (e) => {
  beginMatHistory();
  const mat = getEditableMaterial();
  if (!mat) return;
  const v = parseFloat(e.target.value);
  const orig = mat.userData._origMat;
  mat.opacity = v;
  const needTrans = v < 1 || Boolean(orig?.transparent);
  if (mat.transparent !== needTrans) {
    mat.transparent = needTrans;
    mat.needsUpdate = true;
  }
  mat.depthWrite = v < 0.99 ? false : (orig ? orig.depthWrite : true);
  $('matOpacityOut').textContent = v.toFixed(2);
});
$('matOpacity')?.addEventListener('change', () => commitMatHistory('修改材质不透明度'));

$('btnResetMat')?.addEventListener('click', () => {
  const mat = getEditableMaterial();
  const orig = mat?.userData?._origMat;
  if (!mat || !orig) return;
  const beforeSnap = historyManager?.capture?.() || null;
  if (mat.color && orig.color !== null) mat.color.setHex(orig.color);
  if (typeof mat.metalness === 'number' && orig.metalness !== null) mat.metalness = orig.metalness;
  if (typeof mat.roughness === 'number' && orig.roughness !== null) mat.roughness = orig.roughness;
  mat.opacity = orig.opacity;
  mat.transparent = orig.transparent;
  mat.depthWrite = orig.depthWrite;
  mat.needsUpdate = true;
  syncMaterialInspector();
  if (beforeSnap) historyManager?.record?.('还原材质属性', beforeSnap);
  flash('已还原材质初始属性');
});

/* 本地任意 GLB：文件选择 / 拖拽共用一条入口，纳入下拉列表，可随时切回来 */
function loadLocalFile(f) {
  if (!f) return;
  if (!/\.glb$/i.test(f.name)) { flash('请选择 .glb 文件'); return; }
  const sel = $('modelSelect');
  const label = '本地 · ' + f.name;
  let opt = [...sel.options].find((o) => o.dataset.local === '1' && o.textContent === label);
  if (opt && opt.value.startsWith('blob:')) URL.revokeObjectURL(opt.value);
  const url = URL.createObjectURL(f);
  if (opt) {
    opt.value = url;
  } else {
    opt = document.createElement('option');
    opt.dataset.local = '1';
    opt.value = url;
    opt.textContent = label;
    sel.insertBefore(opt, sel.firstChild);   // 本地文件排最前，一眼可见
  }
  sel.value = url;
  loadModel(url, f.name);
}

$('btnOpenLocal').addEventListener('click', () => $('fileInput').click());

/* 拖入 GLB */
let dragOver = false;
window.addEventListener('dragover', (e) => {
  e.preventDefault();
  if (!dragOver) { dragOver = true; $('dropHint').style.display = 'flex'; }
});
window.addEventListener('dragleave', (e) => {
  if (e.clientX <= 0 || e.clientY <= 0 || e.clientX >= innerWidth || e.clientY >= innerHeight) {
    dragOver = false; $('dropHint').style.display = 'none';
  }
});
window.addEventListener('drop', (e) => {
  e.preventDefault();
  dragOver = false; $('dropHint').style.display = 'none';
  const f = [...(e.dataTransfer?.files || [])].find((x) => /\.glb$/i.test(x.name));
  if (f) loadLocalFile(f);
  else if ((e.dataTransfer?.files || []).length) flash('请选择 .glb 文件');
});
$('fileInput').addEventListener('change', (e) => {
  const f = e.target.files?.[0];
  if (f) loadLocalFile(f);
  e.target.value = '';   // 允许重复选同一个文件
});

/* 面板 / 帮助 */
function toggleLeftPanel({ announce = false } = {}) {
  const hidden = document.body.classList.toggle('panel-hidden');
  const leftPanel = $('panel');
  if (leftPanel) leftPanel.inert = hidden;
  setQingIcon($('iconTogglePanel'), hidden ? 'sidebar-left-open' : 'sidebar-left-close');
  if (announce) flash(hidden ? '已收起左侧面板 (Z)' : '已展开左侧面板 (Z)');
}

function focusSelectedObject() {
  if (!selectedObject) return false;
  selectedObject.updateMatrixWorld(true);
  const objBounds = new THREE.Box3().setFromObject(selectedObject);
  const center = new THREE.Vector3();
  if (!objBounds.isEmpty()) objBounds.getCenter(center);
  else selectedObject.getWorldPosition(center);

  // 保留当前观察方向，仅平滑拉近并把相机中心对齐物体原点
  let dir = camera.position.clone().sub(center);
  if (dir.lengthSq() < 1e-6) {
    camera.getWorldDirection(dir).negate();
    if (dir.lengthSq() < 1e-6) dir.set(-0.62, 0.48, -0.78);
  }
  dir.normalize();

  const frameParams = getFramingProjectionParams(camera.aspect, camera.fov);
  let pose = null;
  if (!objBounds.isEmpty()) {
    pose = computeFramingPoseForBounds(
      THREE,
      objBounds,
      dir,
      0.32,
      frameParams.aspect,
      frameParams.fovDeg,
      0
    );
  }
  const targetPos = pose
    ? pose.position
    : center.clone().addScaledVector(dir, 2.2);
  const targetTarget = pose ? pose.target : center;

  const curRoll = normalizeRollDeg(state.camRoll);
  const lvlQ = computeLevelQuaternion(targetPos, targetTarget);
  const lookQuat = applyRollToQuaternion(lvlQ, curRoll);

  startCameraTransition(
    {
      position: targetPos.toArray(),
      quaternion: lookQuat.toArray(),
      target: targetTarget.toArray(),
      fov: camera.fov,
      roll: curRoll,
      camMode: state.camMode,
    },
    { durationMs: 420 }
  );

  const label = selectedObject.userData?.propLabel
    || selectedObject.userData?.agentLabel
    || prettyNodeName(selectedObject.name || '(未命名)', 0, 1);
  flash(`已聚焦定位：${label}`);
  return true;
}

$('btnTogglePanel').addEventListener('click', () => toggleLeftPanel());
$('btnHelp').addEventListener('click', () => $('helpOverlay').classList.remove('hidden'));
$('btnCloseHelp').addEventListener('click', () => $('helpOverlay').classList.add('hidden'));
const leftPanelNav = createLeftPanelNav();
const modelSettingsModal = createModelSettingsModal({
  triggerBtn: $('btnModelSettings'),
  onToast: (msg) => flash(msg),
});

/* 窗口尺寸：固定尺寸模式不跟随窗口（保证截图分辨率稳定） */
if (!FIXED_W || !FIXED_H) {
  window.addEventListener('resize', () => {
    cancelMaterialTransition();
    const w = window.innerWidth, h = window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h, false);
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    if (composer) { composer.setSize(w, h); bloom?.setSize(w, h); }
    updateFrameGuideOverlay();
  });
}

/* URL 参数覆盖初始环境/光照 */
function applyUrlOverrides() {
  // 新参数 focal=mm；旧参数 fov=度 反推等效焦段，两条都保留
  if (Q.has('focal')) setFocal(+Q.get('focal'));
  else if (Q.has('fov')) setFocal(fovToFocal(+Q.get('fov')));
  const env = Q.get('env');
  if (env && (ENV_PRESETS[env] || env === 'gradient')) {
    state.env = env;
    $('envPreset').value = env;
    $('gradEditor').style.display = env === 'gradient' ? 'block' : 'none';
    setEnv(env);
  }
  const light = Q.get('light');
  if (light && LIGHT_PRESETS[light]) {
    document.querySelector(`#segLightPreset button[data-lp="${light}"]`)?.click();
  }
  const skyQ = Q.get('sky');
  if (skyQ === '0') { state.skyOn = false; if ($('chkSky')) $('chkSky').checked = false; }
  else if (SKY_PRESETS[skyQ]) {
    state.skyPreset = skyQ;
    if ($('skyPreset')) $('skyPreset').value = skyQ;
  }
  if (Q.get('skyEnv') === '1') {
    state.skyEnv = true;
    if ($('chkSkyEnv')) $('chkSkyEnv').checked = true;
  }
  applySky();
  const tone = Q.get('tone');
  if (tone) { $('toneMapping').value = tone; $('toneMapping').dispatchEvent(new Event('change')); }
  const exp = Q.get('exposure');
  if (exp) { $('exposure').value = exp; $('exposure').dispatchEvent(new Event('input')); }
  if (Q.get('shadow') === '0') { $('chkShadow').checked = false; $('chkShadow').dispatchEvent(new Event('change')); }
  const styleQ = Q.get('agentStyle');
  if (styleQ && ['default', 'mannequin', 'robot', 'doll'].includes(styleQ)) {
    state.agentStyle = styleQ;
    agentPrefs.style = styleQ;
    if ($('agentStyle')) $('agentStyle').value = styleQ;
  }
  if (Q.get('orbit') === '1' || Q.get('autoOrbit') === '1') {
    setAutoOrbit(true, { silent: true });
  }
  const aspectQ = Q.get('aspect');
  if (aspectQ && LENS_ASPECT_MAP[aspectQ]) {
    setLensAspect(aspectQ, { persist: false });
  }
  if (Q.get('frame') === '0') {
    setShowFrameGuide(false, { persist: false });
  } else if (Q.get('frame') === '1') {
    setShowFrameGuide(true, { persist: false });
  }
  if (Q.get('blackout') === '1') {
    setFrameBlackout(true, { persist: false });
  } else if (Q.get('blackout') === '0') {
    setFrameBlackout(false, { persist: false });
  }
}

/* ============================================================
 * 启动
 * ==========================================================*/
(async function init() {
  mountQingIcons();
  setEnv('studio');
  applySky();
  applyUrlOverrides();
  document.querySelectorAll('#layerPresets button').forEach((btn) => {
    btn.addEventListener('click', () => setLayerPreset(btn.dataset.layer));
  });
  $('chkClip')?.addEventListener('change', (e) => {
    layerSystem.clipOn = e.target.checked;
    applyClip();
  });
  $('clipHeight')?.addEventListener('input', updateClipPlane);
  syncAgentPrefsUI();
  $('agentN').addEventListener('input', (e) => {
    const val = Math.max(0, Math.min(24, +e.target.value || 0));
    if ($('agentNOut')) $('agentNOut').textContent = val;
    if ($('agentCount')) $('agentCount').textContent = val;
    syncAgentPrefsUI(val);
    if (agentSliderDebounceTimer) clearTimeout(agentSliderDebounceTimer);
    agentSliderDebounceTimer = setTimeout(() => {
      agentSliderDebounceTimer = null;
      buildAgents(val);
      camPreviewGrid?.markDirty();
    }, 80);
  });
  $('agentN').addEventListener('change', (e) => {
    if (agentSliderDebounceTimer) {
      clearTimeout(agentSliderDebounceTimer);
      agentSliderDebounceTimer = null;
    }
    buildAgents(+e.target.value);
    camPreviewGrid?.markDirty();
  });
  $('chkAgents')?.addEventListener('change', (e) => {
    const targetCount = e.target.checked ? (lastAgentCount || +$('agentN').value || 6) : 0;
    buildAgents(targetCount);
    camPreviewGrid?.markDirty();
  });
  $('agentStyle')?.addEventListener('change', (e) => {
    commitAgentPrefs({ ...agentPrefs, style: e.target.value });
  });
  $('agentRandomPreset')?.addEventListener('change', (e) => {
    const val = e.target.value;
    if (val === 'custom') return;
    commitAgentPrefs(applyAgentPreset(val, agentPrefs));
  });
  $('agentGroupMode')?.addEventListener('change', (e) => {
    commitAgentPrefs({ ...agentPrefs, groupMode: e.target.value });
  });
  [
    ['chkAgentRandHeight', 'randHeight'],
    ['chkAgentRandBuild', 'randBuild'],
    ['chkAgentRandGender', 'randGender'],
    ['chkAgentRandAge', 'randAge'],
  ].forEach(([id, key]) => {
    $(id)?.addEventListener('change', (e) => {
      commitAgentPrefs({ ...agentPrefs, [key]: Boolean(e.target.checked) });
    });
  });
  $('btnRerollAgents')?.addEventListener('click', () => {
    const count = $('agentN') ? +$('agentN').value : lastAgentCount;
    buildAgents(count);
    camPreviewGrid?.markDirty();
  });

  camPreviewGrid = createCameraPreviewGrid({
    THREE,
    container: $('app'),
    toggleEl: $('chkCamPreview'),
    sidebarListEl: $('directorSlotList'),
    getSceneState: () => ({
      renderer,
      scene,
      mainCamera: camera,
      fov: camera.fov,
      modelBounds,
      transformHelper,
      jointGizmoGroup: jointGizmo?.group || null,
      viewW: FIXED_W || window.innerWidth,
      viewH: FIXED_H || window.innerHeight,
      lensAspectRatio: state.showFrameGuide ? getLensAspectValue() : 0,
      frameBlackout: Boolean(state.frameBlackout),
      isDepthMode: state.matViewMode === 'depth',
    }),
    computePresetPose,
    getSelectedTargetInfo: () => (
      selectedObject
        ? {
            object: selectedObject,
            kind: classifyDirectorTarget(selectedObject),
            label: getDirectorTargetLabel(selectedObject),
          }
        : null
    ),
    getTargetFramingInfo: getDirectorTargetFramingInfo,
    listDirectorTargets,
    onPickTarget: (mode, obj) => {
      if (obj) selectTarget(obj);
      void mode;
    },
    onTargetModeChange: (info) => {
      if (info?.message) flash(info.message);
    },
    onSwapChange: (isSwapped, { announce } = {}) => {
      if (isSwapped) cancelStoryboardMove();
      selectionOutline.setSuppressed(Boolean(isSwapped || state.cleanPreview));
      jointGizmo?.setSuppressed(Boolean(isSwapped));
      if (announce) {
        flash(isSwapped ? '已互换：当前视窗展示四机位视图（可独立拖拽调整）' : '已切回主视窗与导演视图');
      }
    },
    getMainCameraState: () => ({
      focal: state.focal,
      label: document.querySelector('#camPresets button.on')?.textContent?.trim() || '',
    }),
    renderMainSnapshot: () => {
      renderSingleMainFrame();
      return renderer.domElement;
    },
    renderSwappedFrameNow: () => {
      camPreviewGrid?.renderSwappedMainViewports?.();
      return renderer.domElement;
    },
    updateDepthRangeForCamera,
    onSelectPreset: (camKey, slot, framing) => {
      cancelStoryboardMove();
      applyRecordedPerspective(null, { source: 'slot', restoreBaseFov: true });
      applyCamera(camKey, {
        rollOverride: slot ? (slot.roll ?? 0) : null,
        preserveSlotId: slot ? slot.id : null,
        framingOverride: framing || null,
      });
    },
    onApplyCustomPose: (pose, slot) => {
      cancelCameraTransition();
      cancelStoryboardMove();
      storyboardPanel?.clearActiveShot?.();
      tiltTargetKind = slot ? 'slot' : 'free';
      const nextRoll = Number.isFinite(pose.roll) ? normalizeRollDeg(pose.roll) : extractRollDegFromQuaternion(pose.quaternion);
      state.camRoll = nextRoll;
      setFocal(pose.focal ?? fovToFocal(pose.fov));
      camera.position.copy(pose.position);
      orbit.target.copy(pose.target);
      if (pose.quaternion && camPreviewGrid?.getTargetMode?.() === 'scene') {
        camera.quaternion.copy(pose.quaternion);
      } else {
        camera.up.copy(_worldUp);
        camera.lookAt(pose.target);
        applyCurrentRollToCamera();
      }
      setCamMode(pose.camMode || 'orbit');
      syncFlyFromCamera();
      if (orbit.enabled) {
        const prevDamp = orbit.enableDamping;
        orbit.enableDamping = false;
        orbit.update();
        orbit.enableDamping = prevDamp;
        applyCurrentRollToCamera();
      }
      document.querySelectorAll('#camPresets button').forEach((b) => b.classList.remove('on'));
      applyRecordedPerspective(pose, { source: 'slot', restoreBaseFov: false });
      syncCamRollUI();
    },
    onCaptureCurrentPose: (slotId) => {
      const perspSnap = getCurrentPerspectiveSnapshot();
      const captured = {
        position: camera.position.clone(),
        quaternion: camera.quaternion.clone(),
        target: orbit.target.clone(),
        fov: camera.fov,
        focal: state.focal,
        roll: normalizeRollDeg(state.camRoll),
        camMode: state.camMode,
        ...perspSnap,
      };
      tiltTargetKind = 'slot';
      syncCamRollUI();
      const mode = camPreviewGrid?.getTargetMode?.() || 'scene';
      const modeHint = mode === 'character' ? '（已绑定当前锁定人物）' : mode === 'object' ? '（已绑定当前锁定物体）' : '';
      const perspHint = perspSnap.perspProjName ? ` · ${perspSnap.perspProjName}` : '';
      flash(`已抓取当前视窗位置与景别（${Math.round(state.focal)}mm${captured.roll ? ` · ${formatRollDeg(captured.roll)}` : ''}${perspHint}）到机位${slotId}${modeHint}`);
      return captured;
    },
    onLocateSlot: (slot) => {
      cancelCameraTransition();
      storyboardPanel?.clearActiveShot?.();
      tiltTargetKind = 'slot';
      const slotRoll = normalizeRollDeg(slot.customPose?.roll ?? slot.roll ?? 0);
      const lockedFraming = camPreviewGrid?.getActiveFraming?.();
      const hasLockedTarget = Boolean(lockedFraming && lockedFraming.mode !== 'scene' && lockedFraming.valid && lockedFraming.bounds);
      const targetObj = hasLockedTarget ? lockedFraming.object : selectedObject;
      if (targetObj) {
        targetObj.updateMatrixWorld(true);
        const objBounds = hasLockedTarget ? lockedFraming.bounds : new THREE.Box3().setFromObject(targetObj);
        if (!objBounds.isEmpty()) {
          let pose = null;
          if (slot.customPose) {
            setFocal(slot.customPose.focal ?? fovToFocal(slot.customPose.fov));
            applyRecordedPerspective(slot.customPose, { source: 'slot', restoreBaseFov: false });
            const dir = slot.customPose.position.clone().sub(slot.customPose.target);
            if (dir.lengthSq() < 1e-6) camera.getWorldDirection(dir).negate();
            pose = computeFramingPoseForBounds(THREE, objBounds, dir, 0.2, camera.aspect, camera.fov);
          } else {
            applyRecordedPerspective(null, { source: 'slot', restoreBaseFov: true });
            pose = computePresetPoseForBounds(THREE, slot.camKey, objBounds, camera.aspect, camera.fov, {
              isCharacter: hasLockedTarget ? lockedFraming.isCharacter : classifyDirectorTarget(targetObj) === 'character',
              facingYaw: hasLockedTarget ? lockedFraming.facingYaw : 0,
              avoidInside: true,
            });
          }
          if (pose) {
            state.camRoll = slotRoll;
            camera.up.copy(_worldUp);
            camera.position.copy(pose.position);
            orbit.target.copy(pose.target);
            camera.lookAt(pose.target);
            setCamMode('orbit');
            applyCurrentRollToCamera();
            syncFlyFromCamera();
            orbit.update();
            applyCurrentRollToCamera();
            document.querySelectorAll('#camPresets button').forEach((b) => b.classList.remove('on'));
            syncCamRollUI();
            flash('已定位到：' + getDirectorTargetLabel(targetObj));
            return;
          }
        }
      }
      // 未选中物品时沿用当前定位机制
      if (slot.customPose) {
        state.camRoll = slotRoll;
        setFocal(slot.customPose.focal ?? fovToFocal(slot.customPose.fov));
        camera.position.copy(slot.customPose.position);
        camera.quaternion.copy(slot.customPose.quaternion);
        orbit.target.copy(slot.customPose.target);
        setCamMode(slot.customPose.camMode || 'orbit');
        syncFlyFromCamera();
        if (orbit.enabled) {
          orbit.update();
          applyCurrentRollToCamera();
        }
        document.querySelectorAll('#camPresets button').forEach((b) => b.classList.remove('on'));
        applyRecordedPerspective(slot.customPose, { source: 'slot', restoreBaseFov: false });
        syncCamRollUI();
      } else {
        applyRecordedPerspective(null, { source: 'slot', restoreBaseFov: true });
        applyCamera(slot.camKey, { rollOverride: slotRoll, preserveSlotId: slot.id });
      }
    },
    onResetView: (defaultCamKey, slotId) => {
      applyRecordedPerspective(null, { source: 'slot', restoreBaseFov: true });
      const framing = camPreviewGrid?.getActiveFraming?.();
      const framingOverride = framing && framing.mode !== 'scene' && framing.valid ? framing : null;
      applyCamera(defaultCamKey || 'overview', {
        rollOverride: ALL_CAM_PRESETS[defaultCamKey]?.roll ?? 0,
        preserveSlotId: slotId || null,
        framingOverride,
      });
      const label = ALL_CAM_PRESETS[defaultCamKey]?.label || '默认机位';
      if (slotId) {
        const scopeLabel = framingOverride ? ` · ${framingOverride.label}` : '';
        flash(`已复位 机位${slotId} 为默认视角（${label}${scopeLabel}）`);
      }
    },
  });

  storyboardPanel = createStoryboardPanel({
    container: $('app'),
    getContext: () => ({
      modelName: currentName,
      focal: state.focal,
      lensAspect: state.lensAspect,
      showFrameGuide: Boolean(state.showFrameGuide),
      camMode: state.camMode,
      autoOrbit: state.autoOrbit,
      ...getCurrentPerspectiveSnapshot(),
      propCount: propSystem.items.length,
      placedProps: propSystem.items.map((p) => ({
        name: p.name,
        label: p.userData?.propLabel || p.name,
        style: p.userData?.propStyle || 'mannequin',
        colorHex: p.userData?.propColorHex || '#ff8326',
        userData: p.userData,
      })),
      nextAutoPropColor: pickNextAutoPropColor({ commit: false }),
      selectedPropName: selectedObject?.userData?.isStandaloneProp ? (selectedObject.name || '') : '',
      selectedPropLabel: selectedObject?.userData?.isStandaloneProp
        ? (selectedObject.userData.propLabel || selectedObject.name)
        : '',
      selectedPropStyle: selectedObject?.userData?.isStandaloneProp
        ? (selectedObject.userData.propStyle || '')
        : '',
      selectedPropPose: selectedObject?.userData?.isStandaloneProp
        ? (selectedObject.userData.jointPose || null)
        : null,
      selectedPropGait: selectedObject?.userData?.isStandaloneProp
        ? (selectedObject.userData.gait || null)
        : null,
      transformMode: state.transformMode,
      selectedObjectLabel: selectedObject ? getDirectorTargetLabel(selectedObject) : '',
      selectedObjectKind: selectedObject ? (classifyDirectorTarget(selectedObject) || '') : '',
      selectedObjectRawName: selectedObject?.name || '',
      selectedObjectMeshIndex: getMeshIndexOf(selectedObject),
      getSelectedObjectDetails,
      getReferenceableObjects,
      selectObjectByReference,
      inferShotSize: inferCurrentShotSize,
      captureThumbnail: captureCleanThumbnail,
      captureCameraPose: () => ({
        position: camera.position.toArray(),
        quaternion: camera.quaternion.toArray(),
        target: orbit.target.toArray(),
        camMode: state.camMode,
        focal: state.focal,
        roll: normalizeRollDeg(state.camRoll),
        sensorFrame: state.sensorFrame,
        sensorFrameLabel: (SENSOR_FRAMES[state.sensorFrame] || SENSOR_FRAMES.fullframe).label,
        lensAspect: state.lensAspect,
        fov: camera.fov,
        ...getCurrentPerspectiveSnapshot(),
      }),
      captureSceneState: captureSceneStateSnapshot,
    }),
    onFrameShotSize: (shotKey) => frameTargetWithShotSize(shotKey),
    onPreviewPropDrag: (propCfg, clientX, clientY) => previewPropDragAt(propCfg, clientX, clientY),
    onDropProp: (propCfg, clientX, clientY) => dropPropAt(propCfg, clientX, clientY),
    onCancelPropDrag: () => clearPropDragPreview(),
    onClearProps: () => clearPlacedProps(),
    onRemoveSelectedProp: () => {
      if (selectedObject?.userData?.isStandaloneProp) {
        removePlacedProp(selectedObject);
      }
    },
    onSelectPlacedProp: (propName) => {
      if (!propName) return;
      const target = propSystem.items.find((p) => p.name === propName);
      if (target) {
        interruptCameraTransitionByUser();
        selectTarget(target);
        if (state.transformMode === 'select') {
          setTransformMode('translate');
        }
        focusSelectedObject();
      }
    },
    onSnapSelectedPropToGround: () => {
      if (selectedObject?.userData?.isStandaloneProp) {
        const beforeSnap = historyManager?.capture?.() || null;
        snapPropToHorizonGround(selectedObject, { force: true });
        updateBoxHelper();
        camPreviewGrid?.markDirty();
        saveScenePlacedProps();
        if (beforeSnap) historyManager.record(`落地「${selectedObject.userData?.propLabel || '人物模型'}」`, beforeSnap);
      }
    },
    onApplyRobotPosePreset: (presetKey) => {
      const style = selectedObject?.userData?.propStyle;
      if (selectedObject?.userData?.isStandaloneProp && isPoseablePropStyle(style)) {
        const presets = style === 'doll' ? DOLL_POSE_PRESETS : ROBOT_POSE_PRESETS;
        const preset = presets.find((p) => p.key === presetKey);
        if (preset) {
          const beforeSnap = historyManager?.capture?.() || null;
          selectedObject.userData.gait = { ...DEFAULT_GAIT_CONFIG };
          selectedObject.userData._lastGaitPose = null;
          applyRobotJointPose(selectedObject, preset.pose);
          if (beforeSnap) historyManager.record(`应用姿势「${preset.label}」`, beforeSnap);
          flash(`已应用人物造型：${preset.label}`);
        }
      }
    },
    onSetRobotJoint: (jointKey, axis, degVal) => {
      if (selectedObject?.userData?.isStandaloneProp && isPoseablePropStyle(selectedObject.userData?.propStyle)) {
        setRobotJointAngle(selectedObject, jointKey, axis, degVal);
      }
    },
    onResetRobotPose: () => {
      if (selectedObject?.userData?.isStandaloneProp && isPoseablePropStyle(selectedObject.userData?.propStyle)) {
        const beforeSnap = historyManager?.capture?.() || null;
        selectedObject.userData.gait = { ...DEFAULT_GAIT_CONFIG };
        selectedObject.userData._lastGaitPose = null;
        applyRobotJointPose(selectedObject, {});
        if (beforeSnap) historyManager.record('重置模型关节姿势', beforeSnap);
        flash('已重置模型关节姿势');
      }
    },
    onSetPropGait: (patch, opts) => {
      if (selectedObject?.userData?.isStandaloneProp && isPoseablePropStyle(selectedObject.userData?.propStyle)) {
        setPropGaitConfig(selectedObject, patch, opts);
      }
    },
    onTogglePropGaitPlay: () => {
      if (selectedObject?.userData?.isStandaloneProp && isPoseablePropStyle(selectedObject.userData?.propStyle)) {
        const cur = normalizeGaitConfig(selectedObject.userData.gait);
        if (!isGaitActive(cur)) return;
        if (cur.isPlaying) {
          setPropGaitConfig(selectedObject, {
            isPlaying: false,
            pausedPhase: cur.syncTimeline
              ? (Number(animationTimeline?.getState?.()?.currentTime) || 0)
              : (Number(selectedObject.userData.gaitClock) || 0),
          }, { recordHistory: true });
        } else {
          selectedObject.userData.gaitClock = Number(cur.pausedPhase) || Number(selectedObject.userData.gaitClock) || 0;
          setPropGaitConfig(selectedObject, { isPlaying: true }, { recordHistory: true });
        }
      }
    },
    onBakePropGaitPose: () => {
      if (selectedObject?.userData?.isStandaloneProp && isPoseablePropStyle(selectedObject.userData?.propStyle)) {
        const beforeSnap = historyManager?.capture?.() || null;
        const baked = roundGaitPoseForStatic(selectedObject.userData._lastGaitPose || selectedObject.userData.jointPose);
        selectedObject.userData.gait = { ...DEFAULT_GAIT_CONFIG };
        selectedObject.userData._lastGaitPose = null;
        applyRobotJointPose(selectedObject, baked);
        if (beforeSnap) historyManager.record('定格步态为静态姿态', beforeSnap);
        flash('已定格当前步态姿态，可继续微调单关节');
      }
    },
    onPoseEditorStateChange: () => {
      syncObjectTransformHelper();
    },
    onSetTransformMode: (mode) => setTransformMode(mode),
    onChangeShotSize: (shot, { onUpdated } = {}) => {
      if (shot?.id) animationTimeline?.syncActiveShotHighlight?.(shot.id);
      cancelCameraTransition();
      cancelStoryboardMove();
      if (state.autoOrbit) setAutoOrbit(false, { silent: true });
      if (camPreviewGrid?.isSwapped?.()) {
        camPreviewGrid.setSwapped(false, { animate: true, announce: false });
      }
      // 保留该分镜自身的透视配置（未选透视则还原默认，避免前一个分镜的透视串台）
      applyRecordedPerspective(shot?.camera || null, { source: 'shot', restoreBaseFov: true });

      if (
        shot.subjectRawName
        || shot.subjectLabel
        || (typeof shot.subjectMeshIndex === 'number' && shot.subjectMeshIndex >= 0)
      ) {
        const hit = findMeshByNameOrIndex(shot.subjectRawName, shot.subjectMeshIndex, {
          label: shot.subjectLabel,
          kind: shot.subjectKind,
        });
        if (hit && hit !== selectedObject) selectTarget(hit);
      }

      const framingPose = computeShotSizeFramingPose(shot);
      if (!framingPose) {
        flash('请先载入 GLB 模型');
        return;
      }

      tiltTargetKind = 'shot';
      setSensorFrame(framingPose.sensorFrame, { persist: false, skipCameraUpdate: true });
      if (LENS_ASPECT_MAP[framingPose.lensAspect]) {
        setLensAspect(framingPose.lensAspect, { persist: false });
      }
      setFocal(framingPose.focal, true, { persist: false, skipCameraUpdate: true });
      document.querySelectorAll('#camPresets button').forEach((b) => b.classList.remove('on'));

      const nextCam = {
        position: framingPose.position.toArray(),
        quaternion: framingPose.quaternion.toArray(),
        target: framingPose.target.toArray(),
        camMode: framingPose.camMode,
        focal: framingPose.focal,
        roll: framingPose.roll,
        sensorFrame: framingPose.sensorFrame,
        sensorFrameLabel: framingPose.sensorFrameLabel,
        lensAspect: framingPose.lensAspect,
        fov: framingPose.fov,
        ...getCurrentPerspectiveSnapshot(),
      };
      // 先立即持久化新机位数据，确保快速切换分镜时不丢失
      onUpdated?.({
        camera: nextCam,
        subjectLabel: framingPose.subjectLabel || undefined,
        subjectKind: framingPose.subjectKind || undefined,
      });

      startCameraTransition(
        {
          position: framingPose.position,
          quaternion: framingPose.quaternion,
          target: framingPose.target,
          fov: framingPose.fov,
          roll: framingPose.roll,
          camMode: framingPose.camMode,
        },
        {
          durationMs: 420,
          onComplete: () => {
            syncCamRollUI();
            const thumb = captureCleanThumbnail(320, 180);
            onUpdated?.({ camera: nextCam, thumbnail: thumb });
            storyboardPanel?.refreshContextStrip();
            camPreviewGrid?.markDirty();
            flash(`已调整景别：${framingPose.label} · ${shot.shotSize}`);
          },
        }
      );
    },
    onChangeShotMove: (shot) => {
      if (shot?.id) animationTimeline?.syncActiveShotHighlight?.(shot.id);
      cancelCameraTransition();
      cancelStoryboardMove();
      if (state.autoOrbit) setAutoOrbit(false, { silent: true });
      if (camPreviewGrid?.isSwapped?.()) {
        camPreviewGrid.setSwapped(false, { animate: true, announce: false });
      }
      applyRecordedPerspective(shot?.camera || null, { source: 'shot', restoreBaseFov: true });

      tiltTargetKind = 'shot';
      document.querySelectorAll('#camPresets button').forEach((b) => b.classList.remove('on'));

      const moveType = normalizeCameraMove(shot?.cameraMove);
      if (isStaticCameraMove(moveType)) {
        if (shot?.camera) {
          startCameraTransition(
            {
              position: shot.camera.position,
              quaternion: shot.camera.quaternion,
              target: shot.camera.target,
              fov: shot.camera.fov,
              roll: Number.isFinite(shot.camera.roll) ? normalizeRollDeg(shot.camera.roll) : undefined,
              camMode: shot.camera.camMode || 'orbit',
            },
            { durationMs: 320 }
          );
        }
        flash('已设为固定机位');
        return;
      }

      const startMovePreview = () => {
        startStoryboardCameraMove(shot, {
          durationMs: Math.min(2800, parseShotDurationMs(shot?.duration)),
          fromDropdown: true,
          loop: false,
        });
        flash(`正在预览运镜：${moveType}`);
      };

      if (shot?.camera) {
        if (shot.camera.sensorFrame) setSensorFrame(shot.camera.sensorFrame, { persist: false, skipCameraUpdate: true });
        if (shot.camera.lensAspect && LENS_ASPECT_MAP[shot.camera.lensAspect]) {
          setLensAspect(shot.camera.lensAspect, { persist: false });
        }
        if (shot.camera.focal) setFocal(shot.camera.focal, true, { persist: false, skipCameraUpdate: true });
        startCameraTransition(
          {
            position: shot.camera.position,
            quaternion: shot.camera.quaternion,
            target: shot.camera.target,
            fov: Number.isFinite(shot.camera.fov)
              ? shot.camera.fov
              : focalToFov(shot.camera.focal || state.focal, shot.camera.sensorFrame || state.sensorFrame),
            roll: Number.isFinite(shot.camera.roll) ? normalizeRollDeg(shot.camera.roll) : undefined,
            camMode: shot.camera.camMode || 'orbit',
          },
          { durationMs: 320, onComplete: startMovePreview }
        );
      } else {
        startMovePreview();
      }
    },
    onApplyShot: (shot, { syncLayers, fromPlayback, onArrival } = {}) => {
      cancelStoryboardMove();
      if (state.autoOrbit) {
        setAutoOrbit(false, { silent: true });
      }
      if (camPreviewGrid?.isSwapped?.()) {
        camPreviewGrid.setSwapped(false, { animate: false, announce: false });
      }
      if (shot.sceneState) {
        restoreSceneStateSnapshot(shot.sceneState, {
          includeLayers: Boolean(syncLayers),
          includeProps: true,
        });
      }
      if (
        shot.subjectRawName
        || shot.subjectLabel
        || (typeof shot.subjectMeshIndex === 'number' && shot.subjectMeshIndex >= 0)
      ) {
        const hit = findMeshByNameOrIndex(shot.subjectRawName, shot.subjectMeshIndex, {
          label: shot.subjectLabel,
          kind: shot.subjectKind,
        });
        if (hit) selectTarget(hit);
      } else if (selectedObject) {
        selectTarget(null);
      }
      camPreviewGrid?.markDirty();

      const afterArrive = () => {
        if (shot.cameraMove && !isStaticCameraMove(shot.cameraMove)) {
          startStoryboardCameraMove(shot, {
            durationMs: fromPlayback ? parseShotDurationMs(shot.duration) : 2400,
            fromDropdown: false,
            loop: false,
          });
        }
        syncCamRollUI();
        storyboardPanel?.refreshContextStrip();
        camPreviewGrid?.markDirty();
        onArrival?.();
      };

      if (shot.camera) {
        cancelCameraTransition();
        tiltTargetKind = 'shot';
        if (shot.camera.sensorFrame) setSensorFrame(shot.camera.sensorFrame, { persist: false, skipCameraUpdate: true });
        if (shot.camera.lensAspect && LENS_ASPECT_MAP[shot.camera.lensAspect]) {
          setLensAspect(shot.camera.lensAspect, { persist: false });
        }
        if (shot.camera.focal) setFocal(shot.camera.focal, true, { persist: false, skipCameraUpdate: true });
        document.querySelectorAll('#camPresets button').forEach((b) => b.classList.remove('on'));

        const targetFov = Number.isFinite(shot.camera.fov)
          ? shot.camera.fov
          : focalToFov(shot.camera.focal || state.focal, shot.camera.sensorFrame || state.sensorFrame);
        const shotRoll = Number.isFinite(shot.camera.roll) ? normalizeRollDeg(shot.camera.roll) : undefined;
        const shotMode = shot.camera.camMode || 'orbit';

        // 默认硬切（点击卡片与预演播放统一立即切换，无跳转过渡动效）
        if (Array.isArray(shot.camera.position) && shot.camera.position.length === 3) {
          camera.position.fromArray(shot.camera.position);
        }
        if (Array.isArray(shot.camera.target) && shot.camera.target.length === 3) {
          orbit.target.fromArray(shot.camera.target);
        }
        if (Array.isArray(shot.camera.quaternion) && shot.camera.quaternion.length === 4) {
          camera.quaternion.fromArray(shot.camera.quaternion);
        } else {
          camera.up.copy(_worldUp);
          camera.lookAt(orbit.target);
        }
        state.fov = targetFov;
        camera.fov = targetFov;
        camera.updateProjectionMatrix();
        if (shotRoll !== undefined) state.camRoll = shotRoll;
        setCamMode(shotMode);
        if (state.camMode === 'orbit') {
          const prevDamp = orbit.enableDamping;
          orbit.enableDamping = false;
          orbit.update();
          orbit.enableDamping = prevDamp;
          applyCurrentRollToCamera();
        } else {
          syncFlyFromCamera();
        }
        applyRecordedPerspective(shot.camera, { source: 'shot', restoreBaseFov: false });
        afterArrive();
      } else {
        applyRecordedPerspective(null, { source: 'shot', restoreBaseFov: true });
        afterArrive();
      }
    },
    onSelectSubjectByName: (rawName, meshIndex, subjectLabel = '', subjectKind = '') => {
      const hit = findMeshByNameOrIndex(rawName, meshIndex, {
        label: subjectLabel,
        kind: subjectKind,
      });
      if (hit) {
        selectTarget(hit);
        const isChar = classifyDirectorTarget(hit) === 'character';
        const label = getDirectorTargetLabel(hit);
        flash(`已选中分镜关联${isChar ? '人物' : '物体'}：` + label);
      } else {
        flash(subjectKind === 'character' ? '当前场景中未找到该人物' : '当前模型中未找到该物体');
      }
    },
    onStopPlayback: () => {
      cancelCameraTransition();
      cancelStoryboardMove();
      if (state.autoOrbit) setAutoOrbit(false, { silent: true });
    },
    onPolyforkPreviewDrag: (asset, clientX, clientY) => polyforkManager.previewDrag(asset, clientX, clientY),
    onPolyforkDropAsset: (asset, clientX, clientY) => polyforkManager.dropAsset(asset, clientX, clientY),
    onPolyforkCancelDrag: () => polyforkManager.clearDragPreview(),
    getPolyforkPlacedAssets: () => polyforkManager.getPlacedSummary(),
    onPolyforkSelectPlaced: (group) => {
      if (!group) return;
      selectTarget(group);
      if (state.transformMode === 'select') {
        setTransformMode('translate');
      }
      flash('已选中模型：' + (group.userData?.polyforkLabel || group.userData?.polyforkTitle || group.name));
    },
    onPolyforkAdaptPlaced: (group) => polyforkManager.adaptToScene(group),
    onPolyforkSnapPlaced: (group) => {
      const beforeSnap = historyManager?.capture?.() || null;
      if (polyforkManager.snapToGround(group, { force: true })) {
        updateBoxHelper();
        camPreviewGrid?.markDirty();
        polyforkManager.save();
        storyboardPanel?.refreshPolyforkPlacedList?.();
        if (beforeSnap) historyManager.record(`落地「${group.userData?.polyforkTitle || '模型'}」`, beforeSnap);
      }
    },
    onPolyforkRemovePlaced: (group) => polyforkManager.removeAsset(group),
    onPolyforkClearPlaced: () => polyforkManager.clearAll(),
    onPolyforkResetTransform: (group) => polyforkManager.resetAssetTransform(group),
    onPolyforkChangeTransform: (group, partial) => {
      polyforkManager.setAssetTransform(group, partial, { save: false, silent: true });
    },
    onPolyforkTransformStart: (group) => {
      pendingPfSliderBeforeSnap = historyManager?.capture?.() || null;
      pendingPfSliderLabel = `调整「${group?.userData?.polyforkLabel || group?.userData?.polyforkTitle || '模型'}」参数`;
    },
    onPolyforkTransformCommit: () => {
      polyforkManager.save();
      if (pendingPfSliderBeforeSnap) {
        historyManager.record(pendingPfSliderLabel || '调整模型参数', pendingPfSliderBeforeSnap);
        pendingPfSliderBeforeSnap = null;
        pendingPfSliderLabel = '';
      }
    },
    getTransformMode: () => state.transformMode,
    onRequestPreviewToggle: () => {
      animationTimeline?.toggleSequencePreview?.();
    },
    onShotsMutated: () => {
      animationTimeline?.refreshStoryboardShots?.({ force: true });
    },
    onShotSelected: (shotId) => {
      animationTimeline?.syncActiveShotHighlight?.(shotId);
    },
    onExportAnimationMp4: exportTimelineAnimationVideo,
    onToast: flash,
  });
  storyboardPanel.refreshPolyforkPlacedList?.();

  animationTimeline = createAnimationTimeline({
    THREE,
    container: document.getElementById('app') || document.body,
    getCameraPose: () => ({
      pos: [camera.position.x, camera.position.y, camera.position.z],
      target: [orbit.target.x, orbit.target.y, orbit.target.z],
      fov: camera.fov,
      roll: state.camRoll,
    }),
    applyCameraPose: (pose) => {
      if (!pose) return;
      if (Array.isArray(pose.pos)) {
        camera.position.set(pose.pos[0], pose.pos[1], pose.pos[2]);
      }
      if (Array.isArray(pose.target)) {
        orbit.target.set(pose.target[0], pose.target[1], pose.target[2]);
      }
      if (Number.isFinite(pose.fov) && Math.abs(camera.fov - pose.fov) > 0.02) {
        camera.fov = THREE.MathUtils.clamp(pose.fov, 8, 150);
        camera.updateProjectionMatrix();
      }
      state.camRoll = normalizeRollDeg(Number(pose.roll) || 0);
      camera.up.copy(_worldUp);
      camera.lookAt(orbit.target);
      if (Math.abs(state.camRoll) > 1e-4) {
        _rollQ.setFromAxisAngle(_rollAxisZ, THREE.MathUtils.degToRad(state.camRoll));
        camera.quaternion.multiply(_rollQ);
      }
      syncFlyFromCamera();
      syncCamRollUI();
    },
    getActiveTarget: () => {
      if (selectedObject) {
        return {
          object: selectedObject,
          source: 'selected',
          label: getDirectorTargetLabel(selectedObject) || selectedObject.name || '未命名',
        };
      }
      const locked = camPreviewGrid?.getLockedTarget?.();
      if (locked) {
        return {
          object: locked,
          source: 'locked',
          label: getDirectorTargetLabel(locked) || locked.name || '锁定目标',
        };
      }
      return null;
    },
    getTargetLabel: (obj) => getDirectorTargetLabel(obj) || obj?.name || '未命名',
    getTargetBoundsInfo: (obj) => {
      const box = new THREE.Box3();
      if (obj) {
        obj.updateMatrixWorld(true);
        box.setFromObject(obj);
      } else if (modelBounds && !modelBounds.isEmpty()) {
        box.copy(modelBounds);
      }
      if (box.isEmpty()) return null;
      const center = new THREE.Vector3();
      const sphere = new THREE.Sphere();
      box.getCenter(center);
      box.getBoundingSphere(sphere);
      return {
        center: [center.x, center.y, center.z],
        radius: Math.max(0.3, sphere.radius),
      };
    },
    getStoryboardShots: () => storyboardPanel?.shots || [],
    getActiveStoryboardShot: () => storyboardPanel?.getActiveShot?.() || null,
    getPolyforkRoots: () => polyforkManager?.items || [],
    onTargetTransformApplied: (obj, { isSkeletal = false } = {}) => {
      if (!obj) return;
      if (obj.userData?.isPolyforkAsset) {
        polyforkManager?.syncAssetSkeletons?.(obj);
        if (!isSkeletal && obj === selectedObject) {
          storyboardPanel?.syncPolyforkTransformUI?.();
        }
      }
      if (!isSkeletal && obj === selectedObject) {
        updateBoxHelper();
      }
      camPreviewGrid?.markDirty();
    },
    onActiveShotChanged: (shot) => {
      if (!shot) return;
      storyboardPanel?.highlightShotFromTimeline?.(shot.id);
      if (shot.sceneState) {
        const syncChk = document.getElementById('sbSyncLayers');
        restoreSceneStateSnapshot(shot.sceneState, {
          includeLayers: !syncChk || syncChk.checked,
          includeProps: false,
        });
      }
    },
    onSelectStoryboardShot: (shotId) => {
      storyboardPanel?.highlightShotFromTimeline?.(shotId);
    },
    onPlaybackStateChange: (playing) => {
      storyboardPanel?.syncExternalPlaybackState?.(playing);
    },
    onReorderStoryboardShot: (shotId, rawToIdx) => {
      storyboardPanel?.reorderShotById?.(shotId, rawToIdx);
    },
    onApplyShotSizeToShot: (shotId, shotSize) => {
      storyboardPanel?.setShotSize?.(shotId, shotSize, { applyCamera: false });
    },
    onApplyCameraMoveToShot: (shotId, moveName) => {
      storyboardPanel?.setShotCameraMove?.(shotId, moveName, { preview: false });
    },
    onSetShotDuration: (shotId, secVal) => {
      storyboardPanel?.setShotDuration?.(shotId, secVal);
    },
    onBeforePlay: () => {
      cancelCameraTransition();
      cancelStoryboardMove();
      if (state.autoOrbit) setAutoOrbit(false, { silent: true });
    },
    onToast: flash,
  });
  if (modelRoot) {
    animationTimeline.setModelScene(modelRoot, modelAnimations, currentName || 'default');
  }

  if (!MODEL_LIST.length && !Q.get('model')) {
    camera.lookAt(0, 0, 0);
    syncFlyFromCamera();
  }

  jointGizmo = createJointRotationGizmo({
    THREE,
    scene,
    camera,
    canvas,
    getJointDefsForStyle: (style) => (style === 'doll' ? DOLL_JOINT_DEFS : ROBOT_JOINT_DEFS),
    getTargetState: () => {
      const prop = selectedObject;
      const active = Boolean(
        prop?.userData?.isStandaloneProp
        && isPoseablePropStyle(prop.userData?.propStyle)
        && storyboardPanel?.isPoseEditorOpen?.()
      );
      return {
        active,
        prop: active ? prop : null,
        jointKey: active ? storyboardPanel?.getActiveJointKey?.() : null,
      };
    },
    onChangeAngle: (prop, jointKey, axis, nextDeg) => {
      setRobotJointAngle(prop, jointKey, axis, nextDeg);
    },
    onDragStateChange: (isDraggingNow) => {
      if (state.camMode === 'orbit') {
        orbit.enabled = !isDraggingNow;
      }
      if (isDraggingNow) {
        clickStart = null;
        dragging = false;
      }
    },
  });

  syncCamRollUI();
  updateFrameGuideOverlay();
  animate();

  // 暴露给自动化验证
  window.__studio = {
    THREE, camera, scene, renderer, orbit, transformControls, sky, applySky, SKY_PRESETS, bakeSkyEnv, weatherSystem,
    get modelRoot() { return modelRoot; },
    get modelBounds() { return modelBounds; },
    get state() { return state; },
    get modelList() { return MODEL_LIST; },
    applyCamera, frameModel, setCamMode, setAutoOrbit, startCameraTransition, cancelCameraTransition, setTransformMode, toggleTransformSpace, setCleanPreview, selectTarget, syncMaterialInspector, applyMaterialViewMode, downloadShot, openMultiViewShotPreview, downloadMultiViewShot, resolveMultiShotSlots, triggerShot, loadLocalFile,
    setFocal, setSensorFrame, setCameraRoll, normalizeRollDeg, extractRollDegFromQuaternion, SENSOR_FRAMES, readSavedFocalSettings, focalToFov, fovToFocal, dollyBy,
    buildAgents, agentSystem, propSystem, polyforkManager, historyManager, animationTimeline, dropPropAt, removePlacedProp, clearPlacedProps, camPreviewGrid, storyboardPanel, jointGizmo, selectionOutline,
    layerSystem, buildLayers, setLayerPreset, hideNodesByNames, applyClip, syncGroupCheckbox,
    gridGroup, updateGridHelper, syncGridUI, updateBoxHelper, computeWholeSceneBounds, POST_PRESETS, applyPostPreset,
    getSelectedObject: () => selectedObject,
    isPoseablePropStyle,
    setPropGaitConfig,
    bakePropGaitPose: (prop) => {
      const target = prop || selectedObject;
      if (!target?.userData?.isStandaloneProp || !isPoseablePropStyle(target.userData?.propStyle)) return false;
      const beforeSnap = historyManager?.capture?.() || null;
      const baked = roundGaitPoseForStatic(target.userData._lastGaitPose || target.userData.jointPose);
      target.userData.gait = { ...DEFAULT_GAIT_CONFIG };
      target.userData._lastGaitPose = null;
      applyRobotJointPose(target, baked);
      if (beforeSnap) historyManager.record('定格步态为静态姿态', beforeSnap);
      storyboardPanel?.refreshContextStrip?.();
      return true;
    },
    applyPropPosePreset: (prop, presetKey, { reset = false, joints = null } = {}) => {
      const target = prop || selectedObject;
      if (!target?.userData?.isStandaloneProp || !isPoseablePropStyle(target.userData?.propStyle)) return false;
      const style = target.userData.propStyle;
      const presets = style === 'doll' ? DOLL_POSE_PRESETS : ROBOT_POSE_PRESETS;
      const basePose = reset
        ? {}
        : (presetKey
          ? (presets.find((p) => p.key === presetKey || p.label === presetKey)?.pose || null)
          : (target.userData.jointPose || {}));
      if (presetKey && !basePose && !reset) return false;
      const merged = cloneJointPoseMap(basePose || {});
      if (joints && typeof joints === 'object') {
        const defs = style === 'doll' ? DOLL_JOINT_DEFS : ROBOT_JOINT_DEFS;
        const defMap = Object.fromEntries(defs.map((d) => [d.key, d]));
        for (const [jKey, axesVal] of Object.entries(joints)) {
          const def = defMap[jKey];
          if (!def || !axesVal || typeof axesVal !== 'object') continue;
          const entry = { ...(merged[jKey] || {}) };
          for (const axisSpec of def.axes) {
            if (Number.isFinite(Number(axesVal[axisSpec.axis]))) {
              const clamped = Math.max(axisSpec.min, Math.min(axisSpec.max, Math.round(Number(axesVal[axisSpec.axis]))));
              entry[axisSpec.axis] = clamped;
            }
          }
          if (Object.keys(entry).length) merged[jKey] = entry;
        }
      }
      const beforeSnap = historyManager?.capture?.() || null;
      target.userData.gait = { ...DEFAULT_GAIT_CONFIG };
      target.userData._lastGaitPose = null;
      applyRobotJointPose(target, merged);
      if (beforeSnap) {
        const label = reset ? '重置姿势' : (presetKey ? (presets.find((p) => p.key === presetKey || p.label === presetKey)?.label || presetKey) : '微调关节姿势');
        historyManager.record(`AI 调整姿势「${label}」`, beforeSnap);
      }
      storyboardPanel?.refreshContextStrip?.();
      return true;
    },
  };
})();

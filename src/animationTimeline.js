/* ============================================================
 * 底部「动画时间轴」面板组件（src/animationTimeline.js）
 * - 支持 GLB 模型（含主场景与已放置 Polyfork 骨骼模型）内置骨骼动画播放/暂停/循环/变速/拖帧
 * - 所有分镜直接以连续片段排布在「分镜序列」轨道上，支持左右拖动重排并同步右侧分镜层
 * - 播放引擎与右侧分镜「预演」合并为同一连续时间轴，默认硬切转场
 * - 「运镜」按钮与右侧分镜层的「运镜」下拉列表完全同步一致
 * - 支持关键帧多选/框选、复制粘贴、整体平移、吸附对齐高亮线与时间戳悬停预览
 * ==========================================================*/

import {
  EASING_OPTIONS,
  OBJECT_CHOREO_PRESETS,
  TIMELINE_SPEED_OPTIONS,
  buildObjectChoreography,
  buildStoryboardSequence,
  clamp,
  cloneKeyframesForPaste,
  collectSnapCandidates,
  computeSelectionDeltaBounds,
  evaluateStoryboardSequencePose,
  formatShortSec,
  formatTimecode,
  loadTimelineCollapsedPref,
  loadTimelineData,
  makeKeyframeId,
  normalizeObjectKeyframe,
  resolveTimelineTargetKey,
  sampleObjectTrack,
  saveTimelineCollapsedPref,
  saveTimelineData,
  snapTimelineTime,
  sortKeyframes,
} from './animationEngine.js';
import {
  CAMERA_MOVE_GROUPS,
  getCameraMoveInfo,
  isStaticCameraMove,
  normalizeCameraMove,
} from './cameraMoves.js';
import { ALL_CAM_PRESETS, CAM_PICKER_GROUPS } from './cameraPresets.js';

const COMMON_SHOT_GROUP = CAM_PICKER_GROUPS.find((g) => g.title === '常用景别与机位');
const SHOT_SIZE_OPTIONS = COMMON_SHOT_GROUP
  ? COMMON_SHOT_GROUP.keys.map((k) => ALL_CAM_PRESETS[k]?.label).filter(Boolean)
  : [
    '远景',
    '全景',
    '中景',
    '近景',
    '特写',
    '大特写',
    '俯拍',
    '顶拍',
    '侧拍',
    '反打',
    '正面',
    '过肩',
    '低角度',
    '鸟瞰',
    '侧俯45°',
    '平视',
    '荷兰角',
  ];

const EASING_LABEL_MAP = new Map(EASING_OPTIONS.map((o) => [o.key, o.label]));

const SVG_ICON = {
  play: '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M4.2 2.8a.6.6 0 0 1 .9-.5l8.1 5.2a.6.6 0 0 1 0 1l-8.1 5.2a.6.6 0 0 1-.9-.5V2.8z"/></svg>',
  pause: '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><rect x="3.5" y="2.5" width="3.2" height="11" rx="0.8"/><rect x="9.3" y="2.5" width="3.2" height="11" rx="0.8"/></svg>',
  stop: '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><rect x="3.2" y="3.2" width="9.6" height="9.6" rx="1.2"/></svg>',
  start: '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><rect x="2.5" y="3" width="1.8" height="10" rx="0.5"/><path d="M13 3.2v9.6a.5.5 0 0 1-.77.42L5.5 8.42a.5.5 0 0 1 0-.84l6.73-4.8A.5.5 0 0 1 13 3.2z"/></svg>',
  end: '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><rect x="11.7" y="3" width="1.8" height="10" rx="0.5"/><path d="M3 3.2v9.6a.5.5 0 0 0 .77.42l6.73-4.8a.5.5 0 0 0 0-.84L3.77 2.78A.5.5 0 0 0 3 3.2z"/></svg>',
  loop: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12.2 4.8H5.4A2.9 2.9 0 0 0 2.5 7.7v.3"/><path d="M10.4 3l1.9 1.8-1.9 1.8"/><path d="M3.8 11.2h6.8a2.9 2.9 0 0 0 2.9-2.9V8"/><path d="M5.6 13l-1.9-1.8 1.9-1.8"/></svg>',
  keyframe: '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 2.2 13.8 8 8 13.8 2.2 8 8 2.2z"/></svg>',
  copy: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5.5" y="5.5" width="7.5" height="8" rx="1.2"/><path d="M3.5 10.5H3a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1h6.5a1 1 0 0 1 1 1v.5"/></svg>',
  paste: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3.5" width="10" height="10.5" rx="1.2"/><path d="M6 3.5V2.4A.9.9 0 0 1 6.9 1.5h2.2a.9.9 0 0 1 .9.9v1.1"/><path d="M5.5 7.5h5M5.5 10.2h3.5"/></svg>',
  trash: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 4.2h11M6 4.2V2.8h4v1.4M4.2 4.2l.7 9h6.2l.7-9"/></svg>',
  chevDown: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg>',
  chevUp: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 10 4-4 4 4"/></svg>',
  bone: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11.2 6.8c.5-.5 1.1 0 1.6 0a1.5 1.5 0 1 0 0-3 .3.3 0 0 1-.3-.3 1.5 1.5 0 1 0-3 0c0 .5.5 1.1 0 1.6L5.1 9.5c-.5.5-1.1 0-1.6 0a1.5 1.5 0 1 0 0 3 .3.3 0 0 1 .3.3 1.5 1.5 0 1 0 3 0c0-.5-.5-1.1 0-1.6z"/></svg>',
  cam: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="4.2" width="8.8" height="7.6" rx="1.4"/><path d="M10.8 6.8 14 4.8v6.4l-3.2-2z"/></svg>',
  motion: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 11.5c2.2 0 3-7 5.5-7s3.3 7 5.5 7"/><circle cx="2.5" cy="11.5" r="1.2" fill="currentColor"/><circle cx="13.5" cy="11.5" r="1.2" fill="currentColor"/></svg>',
  shot: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="3" width="12" height="10" rx="1.3"/><path d="M5.5 3v10M10.5 3v10"/></svg>',
  check: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.2 8.4 6.5 11.7 12.8 4.8"/></svg>',
};

function escHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const TIMELINE_FPS = 24;

function formatFrameTick(sec) {
  const totalFrames = Math.round(sec * TIMELINE_FPS);
  const wholeSec = Math.floor(totalFrames / TIMELINE_FPS);
  const f = totalFrames % TIMELINE_FPS;
  if (f === 0) return formatShortSec(wholeSec);
  return `${wholeSec}s+${f}f`;
}

function getTickStep(duration, pxPerSec = 0) {
  if (pxPerSec > 0) {
    if (pxPerSec >= 320) return { major: 0.25, minor: 1 / TIMELINE_FPS, frameMode: true };
    if (pxPerSec >= 180) return { major: 0.5, minor: 1 / TIMELINE_FPS, frameMode: true };
    if (pxPerSec >= 110) return { major: 0.5, minor: 0.1, frameMode: false };
    if (pxPerSec >= 55) return { major: 1, minor: 0.25, frameMode: false };
    if (pxPerSec >= 28) return { major: 2, minor: 0.5, frameMode: false };
    if (pxPerSec >= 12) return { major: 5, minor: 1, frameMode: false };
    if (pxPerSec >= 5) return { major: 10, minor: 2, frameMode: false };
    return { major: 20, minor: 5, frameMode: false };
  }
  if (duration <= 4) return { major: 0.5, minor: 0.1, frameMode: false };
  if (duration <= 10) return { major: 1, minor: 0.25, frameMode: false };
  if (duration <= 24) return { major: 2, minor: 0.5, frameMode: false };
  if (duration <= 48) return { major: 5, minor: 1, frameMode: false };
  return { major: 10, minor: 2, frameMode: false };
}

export function createAnimationTimeline({
  THREE,
  container = document.getElementById('app') || document.body,
  getCameraPose,
  applyCameraPose,
  getActiveTarget,
  getTargetLabel,
  getTargetBoundsInfo,
  getStoryboardShots,
  getActiveStoryboardShot,
  getPolyforkRoots,
  onTargetTransformApplied,
  onActiveShotChanged,
  onSelectStoryboardShot,
  onPlaybackStateChange,
  onReorderStoryboardShot,
  onApplyShotSizeToShot,
  onApplyCameraMoveToShot,
  onSetShotDuration,
  onBeforePlay,
  onToast,
} = {}) {
  let modelKey = 'default';
  let modelRoot = null;
  let modelAnimations = [];
  let collapsed = loadTimelineCollapsedPref();

  // 播放状态
  let isPlaying = false;
  let loop = true;
  let speed = 1;
  let duration = 6;
  let currentTime = 0;

  // 轨道开关与数据（分镜序列与右侧预演统一采用硬切转场，相机运镜由分镜层运镜下拉列表驱动）
  let skeletalEnabled = true;
  let selectedClipKey = '';
  let storyboardLinkEnabled = false;
  let linkedShotId = '';
  let activeShotId = '';
  let lastNotifiedShotId = '';
  let objectTracks = {};

  // 多选关键帧 & 剪贴板 & 交互焦点跟踪
  let selectedKfs = []; // [{ trackType: 'object', id, targetKey }]
  let selectionAnchor = null;
  let keyframeClipboard = [];
  let clipboardOriginTime = 0;
  let lastInteracted = false;

  // Three.js AnimationMixer 池
  let mainMixer = null;
  let mainAction = null;
  let mainClipDuration = 0;
  const pfMixers = new Map();

  // 临时记录被时间轴接管的走动人物原始 AI 标记，停止时恢复
  const pausedAgents = new Set();

  // 弹出菜单状态
  let openMenu = null; // 'shotSize' | 'camera' | 'object' | null

  // UI 缓存
  let timelineZoom = 1;
  let lastUiTimeText = '';
  let lastPlayheadPct = -1;
  let lastShotSig = '';
  let lastClipSig = '';
  let lastCollapsedShotHtml = '';
  let suppressShotClickId = '';

  // 拖拽状态
  let draggingPlayhead = false;
  let draggingKf = null; // { anchorKey, anchorStartTime, trackType, laneEl, initialTimes, initialPlayhead, moved, pointerId }
  let marqueeDrag = null; // { startX, startY, curX, curY, pointerId, additive, baseKeys, moved }
  let draggingShot = null; // { shotId, fromIdx, startX, pointerId, moved, insertIdx, el }

  // 生成与分镜层「运镜」下拉列表完全一致的分组 HTML
  const camMoveGroupsHtml = CAMERA_MOVE_GROUPS.map((grp) => `
    <div class="tl-move-group">
      <div class="tl-menu-group-title">${escHtml(grp.title)}</div>
      ${grp.items.map((item) => `
        <button type="button" class="tl-menu-item tl-move-opt" data-cam-move="${escHtml(item.label)}" role="menuitem" title="${escHtml(item.summary || item.prompt || item.label)}">
          <span class="tl-menu-opt-row">
            <span class="tl-menu-name">${escHtml(item.label)}</span>
            <span class="tl-menu-check">${SVG_ICON.check}</span>
          </span>
        </button>
      `).join('')}
    </div>
  `).join('');

  /* ---------- 1. 构建底部面板 DOM ---------- */
  const root = document.createElement('section');
  root.id = 'animationTimeline';
  root.className = 'anim-timeline';
  root.setAttribute('aria-label', '动画时间轴');
  root.innerHTML = `
    <div class="tl-shortcut-bar" id="tlShortcutBar" aria-hidden="true">
      <span class="tl-sc-item"><kbd>Space</kbd><span>播放 / 暂停</span></span>
      <span class="tl-sc-sep"></span>
      <span class="tl-sc-item"><kbd>框选 / Shift</kbd><span>多选关键帧</span></span>
      <span class="tl-sc-sep"></span>
      <span class="tl-sc-item"><kbd>Ctrl+C / V</kbd><span>复制粘贴</span></span>
      <span class="tl-sc-sep"></span>
      <span class="tl-sc-item"><kbd>Alt+拖动</kbd><span>取消吸附</span></span>
      <span class="tl-sc-sep"></span>
      <span class="tl-sc-item"><kbd>双击目标轨</kbd><span>加帧 / 双击帧删</span></span>
      <span class="tl-sc-sep"></span>
      <span class="tl-sc-item"><kbd>拖动分镜</kbd><span>调序</span></span>
      <span class="tl-sc-sep"></span>
      <span class="tl-sc-item"><kbd>滚轮</kbd><span>缩放时间线</span></span>
    </div>

    <div class="tl-shot-kf-bar" id="tlShotKfBar" aria-label="镜头关键帧标记与快速跳转">
      <div class="tl-shot-kf-nav">
        <button type="button" class="tl-kf-jump-btn" id="tlPrevShotKfBtn" title="跳转到上一镜关键帧" disabled>
          ${SVG_ICON.start}<span>上一镜</span>
        </button>
        <button type="button" class="tl-kf-jump-btn" id="tlNextShotKfBtn" title="跳转到下一镜关键帧" disabled>
          <span>下一镜</span>${SVG_ICON.end}
        </button>
      </div>
      <div class="tl-shot-kf-strip" id="tlShotKfStrip" role="tablist" aria-label="镜头关键帧列表">
        <span class="tl-shot-kf-empty">暂无分镜关键帧</span>
      </div>
      <div class="tl-shot-kf-tune hidden" id="tlShotKfTune">
        <div class="tl-kf-tune-group" title="微调当前镜头关键帧起点（通过调整上一镜时长实现）">
          <span>起点</span>
          <button type="button" class="tl-kf-tune-btn" id="tlKfStartMinus" aria-label="起点前移">−</button>
          <span class="tl-kf-tune-val" id="tlKfStartVal">0.0s</span>
          <button type="button" class="tl-kf-tune-btn" id="tlKfStartPlus" aria-label="起点后移">+</button>
        </div>
        <div class="tl-kf-tune-group" title="微调当前镜头持续时长（秒）">
          <span>时长</span>
          <button type="button" class="tl-kf-tune-btn" id="tlKfDurMinus" aria-label="时长减少">−</button>
          <input type="number" class="tl-kf-tune-input" id="tlKfDurInput" min="0.5" max="30" step="0.5" value="3.0" />
          <button type="button" class="tl-kf-tune-btn" id="tlKfDurPlus" aria-label="时长增加">+</button>
        </div>
      </div>
    </div>

    <div class="tl-topbar">
      <div class="tl-left-cluster">
        <button type="button" class="tl-collapse-btn" id="tlCollapseBtn" title="收起/展开动画时间轴 (T)" aria-label="收起/展开动画时间轴 (T)" aria-expanded="${String(!collapsed)}">
          ${collapsed ? SVG_ICON.chevUp : SVG_ICON.chevDown}
        </button>
        <span class="tl-title">动画时间轴</span>
        <select id="tlSpeedSel" class="tl-select tl-speed-sel" title="播放速度">
          ${TIMELINE_SPEED_OPTIONS.map((v) => `<option value="${v}"${v === 1 ? ' selected' : ''}>${v}x</option>`).join('')}
        </select>
        <div class="tl-collapsed-shot" id="tlCollapsedShot" title="当前画面对应的分镜与运镜"></div>
        <div class="tl-timecode" id="tlTimecode" aria-label="当前时间">00:00.00 / 00:06.00</div>
        <label class="tl-dur-wrap" title="时间轴总时长（秒）">
          <span>时长</span>
          <span class="tl-dur-box">
            <input type="number" id="tlDurationInput" min="1" max="120" step="0.5" value="6" />
            <span class="tl-dur-stepper">
              <button type="button" class="tl-step-btn" id="tlDurUpBtn" title="增加时长 (+0.5s)" aria-label="增加时长">${SVG_ICON.chevUp}</button>
              <button type="button" class="tl-step-btn" id="tlDurDownBtn" title="减少时长 (-0.5s)" aria-label="减少时长">${SVG_ICON.chevDown}</button>
            </span>
          </span>
          <span>s</span>
          <span class="tl-dur-frames" id="tlDurFrames" title="按 24fps 计算的总帧数">144帧</span>
        </label>
      </div>

      <div class="tl-right-cluster">
        <div class="tl-target-chip" id="tlTargetChip" title="当前选中的物体或人物（未选中时自动读取导演视图锁定目标）">
          <span class="tl-target-dot"></span>
          <span class="tl-target-txt" id="tlTargetTxt">未选中目标</span>
        </div>
        <div class="tl-pop-anchor">
          <button type="button" class="tl-act-btn tl-size-btn" id="tlShotSizeBtn" title="景别（与右侧分镜层「景别」下拉列表实时同步）" aria-haspopup="menu" aria-expanded="false">
            <span class="tl-size-val" id="tlShotSizeVal">景别</span>
            <span class="tl-btn-chev">${SVG_ICON.chevDown}</span>
          </button>
          <div class="tl-preset-menu tl-size-menu hidden" id="tlShotSizeMenu" role="menu">
            <div class="tl-menu-head" id="tlShotSizeMenuHead">景别（同步分镜层）</div>
            <div class="tl-move-scroll" id="tlShotSizeScroll"></div>
          </div>
        </div>
        <div class="tl-pop-anchor">
          <button type="button" class="tl-act-btn" id="tlCamChoreoBtn" title="运镜（与右侧分镜层「运镜」下拉列表完全同步）">
            ${SVG_ICON.cam}<span id="tlCamMoveBtnText">运镜</span>
            <span class="tl-btn-chev">${SVG_ICON.chevDown}</span>
          </button>
          <div class="tl-preset-menu tl-move-menu hidden" id="tlCamPresetMenu" role="menu">
            <div class="tl-menu-head" id="tlCamMoveMenuHead">运镜（同步分镜层）</div>
            <div class="tl-move-scroll" id="tlCamMoveScroll">
              ${camMoveGroupsHtml}
            </div>
          </div>
        </div>
        <div class="tl-pop-anchor">
          <button type="button" class="tl-act-btn" id="tlObjChoreoBtn" title="为当前选中或锁定的物体/人物生成平滑运动关键帧">
            ${SVG_ICON.motion}<span>编排运动</span>
          </button>
          <div class="tl-preset-menu hidden" id="tlObjPresetMenu" role="menu">
            <div class="tl-menu-head">为目标生成运动动画</div>
            ${OBJECT_CHOREO_PRESETS.map((p) => `
              <button type="button" class="tl-menu-item" data-obj-preset="${p.key}" role="menuitem">
                <span class="tl-menu-name">${escHtml(p.label)}</span>
                <span class="tl-menu-desc">${escHtml(p.desc)}</span>
              </button>
            `).join('')}
          </div>
        </div>
        <button type="button" class="tl-act-btn is-amber" id="tlAddObjKfBtn" title="在当前时间点记录当前目标的位置/旋转/缩放关键帧">
          ${SVG_ICON.keyframe}<span>目标帧</span>
        </button>
      </div>
    </div>

    <div class="tl-body" id="tlBody">
      <div class="tl-workspace">
        <div class="tl-transport tl-transport-rail" role="group" aria-label="播放控制">
          <button type="button" class="tl-ico-btn" id="tlStartBtn" title="回到起点 (Home)">${SVG_ICON.start}</button>
          <button type="button" class="tl-ico-btn tl-play-btn" id="tlPlayBtn" title="播放 / 暂停（与分镜预演联动，Space）">${SVG_ICON.play}</button>
          <button type="button" class="tl-ico-btn" id="tlStopBtn" title="停止并复位">${SVG_ICON.stop}</button>
          <button type="button" class="tl-ico-btn" id="tlEndBtn" title="跳到结尾 (End)">${SVG_ICON.end}</button>
          <button type="button" class="tl-ico-btn is-on" id="tlLoopBtn" title="循环播放" aria-pressed="true">${SVG_ICON.loop}</button>
        </div>

        <div class="tl-headers">
          <div class="tl-ruler-corner">
            <span>轨道控制</span>
            <div class="tl-corner-acts">
              <button type="button" class="tl-mini-btn tl-zoom-btn" id="tlZoomResetBtn" title="滚轮缩放时间线（向上放大至单帧 / 向下缩小总览全部镜头），点击还原 100%">100%</button>
              <button type="button" class="tl-mini-btn" id="tlClearAllBtn" title="清空当前模型的关键帧与分镜联动">清空</button>
            </div>
          </div>
          <div class="tl-track-head" data-track="skeletal">
            <label class="tl-track-chk" title="启用/禁用内置骨骼动画">
              <input type="checkbox" id="tlChkSkeletal" checked />
              <span class="tl-track-ico is-skeletal">${SVG_ICON.bone}</span>
              <span class="tl-track-name">骨骼</span>
            </label>
            <select id="tlClipSel" class="tl-track-sel" title="选择 GLB 内置骨骼动画剪辑">
              <option value="">无内置动画</option>
            </select>
          </div>
          <div class="tl-track-head" data-track="storyboard">
            <label class="tl-track-chk" title="开启后时间轴与右侧「预演」连贯驱动所有分镜运镜">
              <input type="checkbox" id="tlChkStoryboard" />
              <span class="tl-track-ico is-shot">${SVG_ICON.shot}</span>
              <span class="tl-track-name">分镜序列</span>
            </label>
            <button type="button" class="tl-mini-btn tl-fit-btn" id="tlFitShotsBtn" title="将时间轴总时长自动适配为全部保存分镜的总长度">适配</button>
          </div>
          <div class="tl-track-head" data-track="object">
            <label class="tl-track-chk" title="启用/禁用当前目标运动轨">
              <input type="checkbox" id="tlChkObject" checked />
              <span class="tl-track-ico is-object">${SVG_ICON.motion}</span>
              <span class="tl-track-name" id="tlObjTrackName">目标运动</span>
            </label>
            <span class="tl-track-meta" id="tlObjKfCount">0 帧</span>
          </div>
        </div>

        <div class="tl-lanes-scroll" id="tlLanesScroll">
          <div class="tl-lanes-wrap" id="tlLanesWrap">
            <div class="tl-ruler" id="tlRuler" role="slider" aria-label="时间轴进度" aria-valuemin="0" aria-valuemax="6" aria-valuenow="0" tabindex="0"></div>
            <div class="tl-lane" id="tlLaneSkeletal" data-lane="skeletal"></div>
            <div class="tl-lane tl-lane-shots" id="tlLaneStoryboard" data-lane="storyboard" title="点击分镜定位 / 双击连贯预演 / 左右拖动调整分镜顺序 / 滚轮缩放时间线"></div>
            <div class="tl-lane" id="tlLaneObject" data-lane="object" title="拖动空白处框选多帧，双击空白处快速添加目标关键帧，滚轮缩放时间线"></div>
            <div class="tl-hover-guide hidden" id="tlHoverGuide" aria-hidden="true">
              <span class="tl-hover-line"></span>
              <span class="tl-hover-time" id="tlHoverTime">0.00s</span>
            </div>
            <div class="tl-snap-guide hidden" id="tlSnapGuide" aria-hidden="true">
              <span class="tl-snap-cap"></span>
              <span class="tl-snap-line"></span>
              <span class="tl-snap-tag" id="tlSnapTag"></span>
            </div>
            <div class="tl-marquee-box hidden" id="tlMarqueeBox" aria-hidden="true"></div>
            <div class="tl-playhead" id="tlPlayhead" aria-hidden="true">
              <span class="tl-playhead-cap"></span>
              <span class="tl-playhead-line"></span>
            </div>
          </div>
        </div>
      </div>

      <div class="tl-inspector hidden" id="tlInspector">
        <span class="tl-insp-badge" id="tlInspBadge">关键帧</span>
        <label class="tl-insp-field" id="tlInspTimeWrap">
          <span id="tlInspTimeLabel">时间</span>
          <input type="number" id="tlInspTime" min="0" max="120" step="0.05" value="0" />
          <span>s</span>
        </label>
        <label class="tl-insp-field" id="tlInspEasingWrap">
          <span>插值</span>
          <select id="tlInspEasing" class="tl-select">
            ${EASING_OPTIONS.map((e) => `<option value="${e.key}">${e.label}</option>`).join('')}
          </select>
        </label>
        <button type="button" class="tl-insp-btn" id="tlInspJumpBtn">跳至此帧</button>
        <button type="button" class="tl-insp-btn" id="tlInspUpdateBtn">更新为当前</button>
        <button type="button" class="tl-insp-btn" id="tlInspCopyBtn" title="复制所选关键帧 (Ctrl+C)">${SVG_ICON.copy}<span>复制</span></button>
        <button type="button" class="tl-insp-btn" id="tlInspPasteBtn" title="粘贴关键帧到当前播放头位置 (Ctrl+V)">${SVG_ICON.paste}<span>粘贴</span></button>
        <button type="button" class="tl-insp-btn is-danger" id="tlInspDeleteBtn">${SVG_ICON.trash}<span>删除</span></button>
        <span class="tl-insp-tip" id="tlInspTip">拖动菱形自动吸附刻度/相邻帧（按住 Alt 取消），支持框选/Ctrl/Shift 多选平移</span>
      </div>
    </div>
  `;

  container.appendChild(root);

  const elCollapseBtn = root.querySelector('#tlCollapseBtn');
  const elPrevShotKfBtn = root.querySelector('#tlPrevShotKfBtn');
  const elNextShotKfBtn = root.querySelector('#tlNextShotKfBtn');
  const elShotKfStrip = root.querySelector('#tlShotKfStrip');
  const elShotKfTune = root.querySelector('#tlShotKfTune');
  const elKfStartMinus = root.querySelector('#tlKfStartMinus');
  const elKfStartPlus = root.querySelector('#tlKfStartPlus');
  const elKfStartVal = root.querySelector('#tlKfStartVal');
  const elKfDurMinus = root.querySelector('#tlKfDurMinus');
  const elKfDurPlus = root.querySelector('#tlKfDurPlus');
  const elKfDurInput = root.querySelector('#tlKfDurInput');
  const elStartBtn = root.querySelector('#tlStartBtn');
  const elPlayBtn = root.querySelector('#tlPlayBtn');
  const elStopBtn = root.querySelector('#tlStopBtn');
  const elEndBtn = root.querySelector('#tlEndBtn');
  const elLoopBtn = root.querySelector('#tlLoopBtn');
  const elSpeedSel = root.querySelector('#tlSpeedSel');
  const elCollapsedShot = root.querySelector('#tlCollapsedShot');
  const elTimecode = root.querySelector('#tlTimecode');
  const elDurationInput = root.querySelector('#tlDurationInput');
  const elDurUpBtn = root.querySelector('#tlDurUpBtn');
  const elDurDownBtn = root.querySelector('#tlDurDownBtn');
  const elDurFrames = root.querySelector('#tlDurFrames');
  const elZoomResetBtn = root.querySelector('#tlZoomResetBtn');
  const elLanesScroll = root.querySelector('#tlLanesScroll');
  const elTargetChip = root.querySelector('#tlTargetChip');
  const elTargetTxt = root.querySelector('#tlTargetTxt');
  const elShotSizeBtn = root.querySelector('#tlShotSizeBtn');
  const elShotSizeVal = root.querySelector('#tlShotSizeVal');
  const elShotSizeMenu = root.querySelector('#tlShotSizeMenu');
  const elShotSizeMenuHead = root.querySelector('#tlShotSizeMenuHead');
  const elShotSizeScroll = root.querySelector('#tlShotSizeScroll');
  const elCamChoreoBtn = root.querySelector('#tlCamChoreoBtn');
  const elCamMoveBtnText = root.querySelector('#tlCamMoveBtnText');
  const elCamMoveMenuHead = root.querySelector('#tlCamMoveMenuHead');
  const elCamPresetMenu = root.querySelector('#tlCamPresetMenu');
  const elObjChoreoBtn = root.querySelector('#tlObjChoreoBtn');
  const elObjPresetMenu = root.querySelector('#tlObjPresetMenu');
  const elAddObjKfBtn = root.querySelector('#tlAddObjKfBtn');
  const elClearAllBtn = root.querySelector('#tlClearAllBtn');
  const elChkSkeletal = root.querySelector('#tlChkSkeletal');
  const elClipSel = root.querySelector('#tlClipSel');
  const elChkStoryboard = root.querySelector('#tlChkStoryboard');
  const elFitShotsBtn = root.querySelector('#tlFitShotsBtn');
  const elChkObject = root.querySelector('#tlChkObject');
  const elObjTrackName = root.querySelector('#tlObjTrackName');
  const elObjKfCount = root.querySelector('#tlObjKfCount');
  const elLanesWrap = root.querySelector('#tlLanesWrap');
  const elRuler = root.querySelector('#tlRuler');
  const elLaneSkeletal = root.querySelector('#tlLaneSkeletal');
  const elLaneStoryboard = root.querySelector('#tlLaneStoryboard');
  const elLaneObject = root.querySelector('#tlLaneObject');
  const elHoverGuide = root.querySelector('#tlHoverGuide');
  const elHoverTime = root.querySelector('#tlHoverTime');
  const elSnapGuide = root.querySelector('#tlSnapGuide');
  const elSnapTag = root.querySelector('#tlSnapTag');
  const elMarqueeBox = root.querySelector('#tlMarqueeBox');
  const elPlayhead = root.querySelector('#tlPlayhead');
  const elInspector = root.querySelector('#tlInspector');
  const elInspBadge = root.querySelector('#tlInspBadge');
  const elInspTimeWrap = root.querySelector('#tlInspTimeWrap');
  const elInspTimeLabel = root.querySelector('#tlInspTimeLabel');
  const elInspTime = root.querySelector('#tlInspTime');
  const elInspEasingWrap = root.querySelector('#tlInspEasingWrap');
  const elInspEasing = root.querySelector('#tlInspEasing');
  const elInspJumpBtn = root.querySelector('#tlInspJumpBtn');
  const elInspUpdateBtn = root.querySelector('#tlInspUpdateBtn');
  const elInspCopyBtn = root.querySelector('#tlInspCopyBtn');
  const elInspPasteBtn = root.querySelector('#tlInspPasteBtn');
  const elInspDeleteBtn = root.querySelector('#tlInspDeleteBtn');
  const elInspTip = root.querySelector('#tlInspTip');

  /* ---------- 2. 辅助方法 ---------- */
  function syncCollapsedLayout() {
    root.classList.toggle('is-collapsed', collapsed);
    document.body.classList.toggle('timeline-collapsed', collapsed);
    document.body.classList.toggle('timeline-open', !collapsed);
    elCollapseBtn.innerHTML = collapsed ? SVG_ICON.chevUp : SVG_ICON.chevDown;
    elCollapseBtn.setAttribute('aria-expanded', String(!collapsed));
    const h = collapsed ? 40 : 218;
    document.documentElement.style.setProperty('--timeline-h', `${h}px`);
    renderCollapsedShotChip();
  }

  function persist() {
    saveTimelineData(modelKey, {
      duration,
      loop,
      speed,
      cameraTrackEnabled: false,
      cameraKeyframes: [],
      objectTracks,
      storyboardLinkEnabled,
      storyboardBlendSec: 0,
      linkedShotId,
    });
  }

  function closePresetMenus() {
    openMenu = null;
    root.classList.remove('has-open-menu');
    elShotSizeMenu.classList.add('hidden');
    elCamPresetMenu.classList.add('hidden');
    elObjPresetMenu.classList.add('hidden');
    elShotSizeBtn.classList.remove('is-open');
    elShotSizeBtn.setAttribute('aria-expanded', 'false');
    elCamChoreoBtn.classList.remove('is-open');
    elObjChoreoBtn.classList.remove('is-open');
  }

  function getShotList() {
    const arr = getStoryboardShots?.() || [];
    return Array.isArray(arr) ? arr : [];
  }

  function getSequence() {
    return buildStoryboardSequence(getShotList());
  }

  function getShotAxisDuration(seq = getSequence()) {
    if (seq.totalDuration > 0 && storyboardLinkEnabled) {
      return Math.max(duration, seq.totalDuration);
    }
    return Math.max(duration, seq.totalDuration || 0);
  }

  function getCurrentTargetShot() {
    const shots = getShotList();
    if (!shots.length) return null;
    const targetId = activeShotId || linkedShotId || getActiveStoryboardShot?.()?.id || '';
    if (targetId) {
      const hit = shots.find((s) => s.id === targetId);
      if (hit) return hit;
    }
    return shots[0] || null;
  }

  function syncShotSizeButtonUI() {
    const shot = getCurrentTargetShot();
    const shots = getShotList();
    const curSize = shot ? (shot.shotSize || '全景') : '';
    const shotIdx = shot ? shots.findIndex((s) => s.id === shot.id) : -1;
    elShotSizeVal.textContent = curSize || '景别';
    elShotSizeBtn.classList.toggle('has-value', Boolean(curSize));
    elShotSizeBtn.title = shot && shotIdx >= 0
      ? `景别 · 镜${String(shotIdx + 1).padStart(2, '0')}（${curSize}，与右侧分镜层实时同步）`
      : '景别（与右侧分镜层「景别」下拉列表实时同步）';
    syncCamMoveButtonUI();
  }

  function syncShotSizeMenuActiveUI() {
    const shot = getCurrentTargetShot();
    const shots = getShotList();
    const curSize = shot ? (shot.shotSize || '全景') : '';
    const shotIdx = shot ? shots.findIndex((s) => s.id === shot.id) : -1;
    syncShotSizeButtonUI();
    elShotSizeMenuHead.textContent = shot && shotIdx >= 0
      ? `景别 · 镜${String(shotIdx + 1).padStart(2, '0')}（${curSize}）`
      : '景别（同步分镜层）';
    const opts = SHOT_SIZE_OPTIONS.slice();
    if (curSize && !opts.includes(curSize)) opts.push(curSize);
    elShotSizeScroll.innerHTML = opts.map((label) => {
      const isMatch = Boolean(curSize && label === curSize);
      return `
        <button type="button" class="tl-menu-item tl-move-opt${isMatch ? ' is-active' : ''}" data-shot-size="${escHtml(label)}" role="menuitem">
          <span class="tl-menu-opt-row">
            <span class="tl-menu-name">${escHtml(label)}</span>
            <span class="tl-menu-check">${SVG_ICON.check}</span>
          </span>
        </button>
      `;
    }).join('');
  }

  function syncCamMoveButtonUI() {
    if (!elCamMoveBtnText) return;
    const shot = getCurrentTargetShot();
    const shots = getShotList();
    const curMove = shot ? normalizeCameraMove(shot.cameraMove) : '';
    const shotIdx = shot ? shots.findIndex((s) => s.id === shot.id) : -1;
    elCamMoveBtnText.textContent = curMove || '运镜';
    elCamChoreoBtn.classList.toggle('has-value', Boolean(curMove));
    elCamChoreoBtn.title = shot && shotIdx >= 0
      ? `运镜 · 镜${String(shotIdx + 1).padStart(2, '0')}（${curMove}，与右侧分镜层实时同步）`
      : '运镜（与右侧分镜层「运镜」下拉列表完全同步）';
  }

  function syncCamMoveMenuActiveUI() {
    const shot = getCurrentTargetShot();
    const shots = getShotList();
    const curMove = shot ? normalizeCameraMove(shot.cameraMove) : '';
    const shotIdx = shot ? shots.findIndex((s) => s.id === shot.id) : -1;
    syncCamMoveButtonUI();
    elCamMoveMenuHead.textContent = shot && shotIdx >= 0
      ? `运镜 · 镜${String(shotIdx + 1).padStart(2, '0')}（${curMove}）`
      : '运镜（同步分镜层）';
    elCamPresetMenu.querySelectorAll('.tl-move-opt').forEach((btn) => {
      const isMatch = Boolean(curMove && btn.dataset.camMove === curMove);
      btn.classList.toggle('is-active', isMatch);
    });
  }

  function togglePresetMenu(which) {
    if (openMenu === which) {
      closePresetMenus();
      return;
    }
    closePresetMenus();
    openMenu = which;
    root.classList.add('has-open-menu');
    if (which === 'shotSize') {
      syncShotSizeMenuActiveUI();
      elShotSizeMenu.classList.remove('hidden');
      elShotSizeBtn.classList.add('is-open');
      elShotSizeBtn.setAttribute('aria-expanded', 'true');
      const activeOpt = elShotSizeMenu.querySelector('.tl-move-opt.is-active');
      activeOpt?.scrollIntoView?.({ block: 'nearest' });
    } else if (which === 'camera') {
      syncCamMoveMenuActiveUI();
      elCamPresetMenu.classList.remove('hidden');
      elCamChoreoBtn.classList.add('is-open');
      const activeOpt = elCamPresetMenu.querySelector('.tl-move-opt.is-active');
      activeOpt?.scrollIntoView({ block: 'nearest' });
    } else if (which === 'object') {
      elObjPresetMenu.classList.remove('hidden');
      elObjChoreoBtn.classList.add('is-open');
    }
  }

  function getActiveTargetObject() {
    const info = getActiveTarget?.();
    if (!info) return null;
    if (info.object) return info.object;
    return info.isObject3D ? info : null;
  }

  function getActiveTargetMeta() {
    const info = getActiveTarget?.();
    if (!info) return { obj: null, source: 'none', key: '', label: '未选中目标' };
    if (info.object) {
      const obj = info.object;
      return {
        obj,
        source: info.source || 'selected',
        key: resolveTimelineTargetKey(obj),
        label: info.label || getTargetLabel?.(obj) || obj.name || '未命名对象',
      };
    }
    return {
      obj: info,
      source: 'selected',
      key: resolveTimelineTargetKey(info),
      label: getTargetLabel?.(info) || info.name || '未命名对象',
    };
  }

  function findObjectByTimelineKey(key) {
    if (!key) return null;
    if (key.startsWith('pf:')) {
      const instId = key.slice(3);
      const list = getPolyforkRoots?.() || [];
      return list.find((g) => g?.userData?.polyforkInstanceId === instId) || null;
    }
    if (key.startsWith('prop:') || key.startsWith('agent:') || key.startsWith('node:')) {
      const name = key.slice(key.indexOf(':') + 1);
      const active = getActiveTargetObject();
      if (active && active.name === name) return active;
      let found = null;
      const roots = [modelRoot, ...(getPolyforkRoots?.() || [])].filter(Boolean);
      for (const r of roots) {
        r.traverse((o) => {
          if (!found && o.name === name) found = o;
        });
        if (found) break;
      }
      if (!found && active?.parent?.parent) {
        active.parent.parent.traverse((o) => {
          if (!found && o.name === name) found = o;
        });
      }
      return found;
    }
    return null;
  }

  /* ---------- 3. 骨骼动画 Mixer 管理 ---------- */
  function collectAvailableClips() {
    const list = [];
    if (modelRoot && Array.isArray(modelAnimations) && modelAnimations.length) {
      modelAnimations.forEach((clip, idx) => {
        if (!clip) return;
        list.push({
          key: `main:${idx}`,
          source: 'main',
          clipIndex: idx,
          clip,
          root: modelRoot,
          label: `主模型 · ${clip.name || `动作 ${idx + 1}`} (${formatShortSec(clip.duration)})`,
          shortLabel: clip.name || `动作 ${idx + 1}`,
          duration: Math.max(0.05, Number(clip.duration) || 1),
        });
      });
    }
    const pfRoots = getPolyforkRoots?.() || [];
    pfRoots.forEach((g) => {
      const clips = g?.userData?.polyforkAnimations;
      const instId = g?.userData?.polyforkInstanceId;
      if (!instId || !Array.isArray(clips) || !clips.length) return;
      const title = g.userData?.polyforkLabel || g.userData?.polyforkTitle || 'Polyfork';
      clips.forEach((clip, idx) => {
        if (!clip) return;
        list.push({
          key: `pf:${instId}:${idx}`,
          source: 'pf',
          instanceId: instId,
          clipIndex: idx,
          clip,
          root: g,
          label: `${title} · ${clip.name || `动作 ${idx + 1}`} (${formatShortSec(clip.duration)})`,
          shortLabel: `${title}: ${clip.name || `动作 ${idx + 1}`}`,
          duration: Math.max(0.05, Number(clip.duration) || 1),
        });
      });
    });
    return list;
  }

  function disposeMainMixer() {
    if (mainMixer) {
      mainMixer.stopAllAction();
      if (modelRoot) mainMixer.uncacheRoot(modelRoot);
      mainMixer = null;
    }
    mainAction = null;
    mainClipDuration = 0;
  }

  function disposePfMixer(instId) {
    const rec = pfMixers.get(instId);
    if (!rec) return;
    rec.mixer.stopAllAction();
    if (rec.root) rec.mixer.uncacheRoot(rec.root);
    pfMixers.delete(instId);
  }

  function disposeAllPfMixers() {
    for (const id of Array.from(pfMixers.keys())) {
      disposePfMixer(id);
    }
  }

  function syncActiveSkeletalAction() {
    const clips = collectAvailableClips();
    const hit = clips.find((c) => c.key === selectedClipKey) || null;
    if (!hit) {
      disposeMainMixer();
      disposeAllPfMixers();
      return;
    }
    if (hit.source === 'main') {
      disposeAllPfMixers();
      if (!mainMixer && modelRoot && THREE?.AnimationMixer) {
        mainMixer = new THREE.AnimationMixer(modelRoot);
      }
      if (mainMixer) {
        if (mainAction) mainAction.stop();
        mainAction = mainMixer.clipAction(hit.clip);
        mainAction.reset();
        mainAction.clampWhenFinished = !loop;
        mainAction.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
        mainAction.play();
        mainClipDuration = hit.duration;
        mainMixer.setTime(loop ? (currentTime % hit.duration) : Math.min(currentTime, hit.duration));
      }
    } else if (hit.source === 'pf' && THREE?.AnimationMixer) {
      disposeMainMixer();
      for (const id of Array.from(pfMixers.keys())) {
        if (id !== hit.instanceId) disposePfMixer(id);
      }
      let rec = pfMixers.get(hit.instanceId);
      if (!rec || rec.root !== hit.root) {
        if (rec) disposePfMixer(hit.instanceId);
        rec = {
          mixer: new THREE.AnimationMixer(hit.root),
          root: hit.root,
          action: null,
          clipDuration: hit.duration,
          activeClipIdx: -1,
        };
        pfMixers.set(hit.instanceId, rec);
      }
      if (rec.action) rec.action.stop();
      rec.action = rec.mixer.clipAction(hit.clip);
      rec.action.reset();
      rec.action.clampWhenFinished = !loop;
      rec.action.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
      rec.action.play();
      rec.clipDuration = hit.duration;
      rec.activeClipIdx = hit.clipIndex;
      rec.mixer.setTime(loop ? (currentTime % hit.duration) : Math.min(currentTime, hit.duration));
      onTargetTransformApplied?.(hit.root, { isSkeletal: true });
    }
  }

  function applySkeletalAtTime(timeSec) {
    if (!skeletalEnabled) return;
    if (mainMixer && mainAction && mainClipDuration > 0) {
      const t = loop ? (timeSec % mainClipDuration) : Math.min(timeSec, mainClipDuration);
      mainMixer.setTime(Math.max(0, t));
    }
    for (const rec of pfMixers.values()) {
      if (!rec.action || rec.clipDuration <= 0) continue;
      const t = loop ? (timeSec % rec.clipDuration) : Math.min(timeSec, rec.clipDuration);
      rec.mixer.setTime(Math.max(0, t));
      onTargetTransformApplied?.(rec.root, { isSkeletal: true });
    }
  }

  function refreshClipsList() {
    const clips = collectAvailableClips();
    const clipSig = clips.map((c) => `${c.key}:${c.label}`).join('|');
    const prev = selectedClipKey;
    if (!clips.some((c) => c.key === selectedClipKey)) {
      selectedClipKey = clips.length ? clips[0].key : '';
    }
    if (clipSig !== lastClipSig) {
      lastClipSig = clipSig;
      if (!clips.length) {
        elClipSel.innerHTML = '<option value="">无内置骨骼动画</option>';
        elClipSel.disabled = true;
        elChkSkeletal.disabled = true;
      } else {
        elClipSel.disabled = false;
        elChkSkeletal.disabled = false;
        elClipSel.innerHTML = clips
          .map((c) => `<option value="${escHtml(c.key)}"${c.key === selectedClipKey ? ' selected' : ''}>${escHtml(c.label)}</option>`)
          .join('');
      }
    }
    if (prev !== selectedClipKey) {
      syncActiveSkeletalAction();
    }
    renderSkeletalLane();
  }

  /* ---------- 4. 分镜序列管理（全部平铺于时间轴） ---------- */
  function fitDurationToStoryboard({ silent = false } = {}) {
    const seq = getSequence();
    if (!seq.segments.length) {
      if (!silent) onToast?.('暂无分镜可适配');
      return false;
    }
    duration = clamp(Number(seq.totalDuration.toFixed(2)), 1, 120);
    if (currentTime > duration) currentTime = duration;
    storyboardLinkEnabled = true;
    elChkStoryboard.checked = true;
    persist();
    renderAll();
    if (!silent) onToast?.(`时间轴已适配分镜总时长 ${duration.toFixed(1)}s（共 ${seq.segments.length} 镜）`);
    return true;
  }

  function syncActiveShotClipHighlight() {
    elLaneStoryboard.querySelectorAll('.tl-shot-clip').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.shotId === activeShotId);
    });
  }

  function refreshStoryboardShots({ force = false } = {}) {
    const shots = getShotList();
    const sig = shots.map((s) => `${s.id}:${normalizeCameraMove(s.cameraMove)}:${s.shotSize || ''}:${s.duration || ''}`).join('|')
      + `::${activeShotId}::${storyboardLinkEnabled ? 1 : 0}::${duration.toFixed(2)}`;
    if (!force && sig === lastShotSig) return;
    lastShotSig = sig;

    if (!shots.length) {
      elChkStoryboard.disabled = true;
      elFitShotsBtn.disabled = true;
      storyboardLinkEnabled = false;
      elChkStoryboard.checked = false;
      activeShotId = '';
      linkedShotId = '';
    } else {
      elChkStoryboard.disabled = false;
      elFitShotsBtn.disabled = false;
      if (!activeShotId || !shots.some((s) => s.id === activeShotId)) {
        const panelActive = getActiveStoryboardShot?.();
        activeShotId = panelActive?.id || (linkedShotId && shots.some((s) => s.id === linkedShotId) ? linkedShotId : shots[0].id);
      }
      linkedShotId = activeShotId;
      elChkStoryboard.checked = storyboardLinkEnabled;
    }
    renderStoryboardLane();
    syncShotSizeButtonUI();
    if (openMenu === 'shotSize') syncShotSizeMenuActiveUI();
    if (openMenu === 'camera') syncCamMoveMenuActiveUI();
  }

  /* ---------- 5. 渲染标尺与各轨道 ---------- */
  function getInnerTimelineWidthPx() {
    const vw = Math.max(200, elLanesScroll?.clientWidth || 600);
    return Math.max(vw, Math.round(vw * timelineZoom));
  }

  function syncZoomUI() {
    const isZoomed = timelineZoom > 1.005;
    elLanesWrap.style.width = isZoomed ? `${(timelineZoom * 100).toFixed(2)}%` : '100%';
    if (elZoomResetBtn) {
      elZoomResetBtn.textContent = `${Math.round(timelineZoom * 100)}%`;
      elZoomResetBtn.classList.toggle('is-zoomed', isZoomed);
    }
  }

  function setTimelineZoom(nextZoom, { anchorClientX = null } = {}) {
    const vw = Math.max(120, elLanesScroll?.clientWidth || 600);
    const axisDur = Math.max(0.5, getShotAxisDuration(getSequence()));
    const maxZoom = clamp(Math.ceil((axisDur * TIMELINE_FPS * 10) / vw), 10, 80);
    const clampedZoom = clamp(Number(nextZoom.toFixed(3)), 1, maxZoom);
    if (Math.abs(clampedZoom - timelineZoom) < 0.001) return;

    const oldInnerW = Math.max(vw, elLanesWrap.offsetWidth || vw);
    let cursorInViewport = vw * 0.5;
    if (anchorClientX != null && elLanesScroll) {
      const sr = elLanesScroll.getBoundingClientRect();
      cursorInViewport = clamp(anchorClientX - sr.left, 0, vw);
    } else if (duration > 0) {
      const playheadPx = clamp(currentTime / duration, 0, 1) * oldInnerW;
      cursorInViewport = clamp(playheadPx - (elLanesScroll?.scrollLeft || 0), 0, vw);
    }
    const anchorFrac = clamp(((elLanesScroll?.scrollLeft || 0) + cursorInViewport) / oldInnerW, 0, 1);

    timelineZoom = clampedZoom;
    syncZoomUI();

    if (elLanesScroll) {
      const newInnerW = timelineZoom > 1.005 ? Math.max(vw, vw * timelineZoom) : vw;
      elLanesScroll.scrollLeft = timelineZoom > 1.005
        ? Math.max(0, anchorFrac * newInnerW - cursorInViewport)
        : 0;
    }
    renderRuler();
    renderStoryboardLane();
    syncPlayheadUI(true);
  }

  function renderRuler() {
    syncZoomUI();
    const innerW = getInnerTimelineWidthPx();
    const pxPerSec = innerW / Math.max(0.5, duration);
    const { major, minor, frameMode } = getTickStep(duration, pxPerSec);
    const vw = Math.max(200, elLanesScroll?.clientWidth || innerW);
    const sl = elLanesScroll?.scrollLeft || 0;
    const visStartSec = timelineZoom > 1.005 ? clamp(((sl - 80) / innerW) * duration, 0, duration) : 0;
    const visEndSec = timelineZoom > 1.005 ? clamp(((sl + vw + 80) / innerW) * duration, 0, duration) : duration;

    const parts = [];
    const startIdx = Math.max(0, Math.floor(visStartSec / minor));
    const endIdx = Math.min(Math.round(duration / minor), Math.ceil(visEndSec / minor));
    for (let i = startIdx; i <= endIdx; i++) {
      const t = i * minor;
      if (t > duration + 1e-4) break;
      const pct = clamp((t / duration) * 100, 0, 100);
      const tRounded = Number(t.toFixed(3));
      const isMajor = Math.abs(t / major - Math.round(t / major)) < 1e-2;
      if (isMajor) {
        const lbl = frameMode ? formatFrameTick(t) : formatShortSec(Number(t.toFixed(2)));
        parts.push(`<span class="tl-tick is-major" data-tick-time="${tRounded}" style="left:${pct.toFixed(3)}%"><em class="tl-tick-lbl">${lbl}</em></span>`);
      } else {
        parts.push(`<span class="tl-tick${frameMode ? ' is-frame' : ''}" data-tick-time="${tRounded}" style="left:${pct.toFixed(3)}%"></span>`);
      }
    }
    elRuler.innerHTML = parts.join('');
    elRuler.setAttribute('aria-valuemax', String(duration));
  }

  function renderSkeletalLane() {
    const clips = collectAvailableClips();
    const hit = clips.find((c) => c.key === selectedClipKey);
    if (!hit) {
      elLaneSkeletal.innerHTML = '<div class="tl-lane-empty">当前模型无内置骨骼动画（可导入带骨骼动作的 GLB / Polyfork 角色）</div>';
      return;
    }
    const cls = skeletalEnabled ? '' : ' is-muted';
    if (!loop) {
      const wPct = clamp((hit.duration / duration) * 100, 2, 100);
      elLaneSkeletal.innerHTML = `<div class="tl-clip-bar is-skeletal${cls}" style="left:0%;width:${wPct.toFixed(2)}%" title="${escHtml(hit.label)}"><span>${escHtml(hit.shortLabel)} · ${formatShortSec(hit.duration)}</span></div>`;
      return;
    }
    const bars = [];
    let t = 0;
    let rep = 0;
    while (t < duration - 1e-3 && rep < 24) {
      const segLen = Math.min(hit.duration, duration - t);
      const leftPct = (t / duration) * 100;
      const wPct = (segLen / duration) * 100;
      bars.push(`<div class="tl-clip-bar is-skeletal${cls}${rep > 0 ? ' is-repeat' : ''}" style="left:${leftPct.toFixed(2)}%;width:${wPct.toFixed(2)}%" title="${escHtml(hit.label)}"><span>${rep === 0 ? escHtml(hit.shortLabel) : '循环'}</span></div>`);
      t += hit.duration;
      rep += 1;
    }
    elLaneSkeletal.innerHTML = bars.join('');
  }

  function resolveCurrentShotSegment() {
    const seq = getSequence();
    if (!seq.segments.length) return null;
    if (storyboardLinkEnabled) {
      const t = clamp(currentTime, 0, Math.max(0.01, seq.totalDuration));
      for (let i = 0; i < seq.segments.length; i++) {
        if (t < seq.segments[i].end || i === seq.segments.length - 1) {
          return seq.segments[i];
        }
      }
    }
    const targetId = activeShotId || linkedShotId || getActiveStoryboardShot?.()?.id || '';
    if (targetId) {
      const hit = seq.segments.find((s) => s.id === targetId);
      if (hit) return hit;
    }
    return seq.segments[0] || null;
  }

  function renderCollapsedShotChip() {
    if (!elCollapsedShot) return;
    const seg = resolveCurrentShotSegment();
    let nextHtml = '';
    let nextTitle = '';
    if (!seg) {
      nextHtml = '<span class="tl-cs-empty">未设分镜</span>';
      nextTitle = '当前暂无分镜镜头，在右侧「分镜层」添加镜头后可在此查看对应镜头与运镜';
    } else {
      const moveLabel = seg.move || '固定机位';
      nextHtml = `<span class="tl-cs-shot">${escHtml(seg.label)}·${escHtml(seg.shotSize)}</span><span class="tl-cs-sep"></span><span class="tl-cs-move">${escHtml(moveLabel)}</span>`;
      nextTitle = `当前画面镜头：${seg.label}（${seg.shotSize}） · 运镜：${moveLabel}`;
    }
    if (nextHtml !== lastCollapsedShotHtml) {
      lastCollapsedShotHtml = nextHtml;
      elCollapsedShot.innerHTML = nextHtml;
      elCollapsedShot.classList.toggle('is-empty', !seg);
    }
    if (elCollapsedShot.title !== nextTitle) {
      elCollapsedShot.title = nextTitle;
    }
  }

  function renderStoryboardLane() {
    const seq = getSequence();
    if (!seq.segments.length) {
      elLaneStoryboard.innerHTML = '<div class="tl-lane-empty">在右侧「分镜层」记下镜头后，所有分镜将平铺在此轨道并可拖动排序</div>';
      renderCollapsedShotChip();
      renderShotKeyframeBar(seq);
      return;
    }
    const axisDur = Math.max(0.5, getShotAxisDuration(seq));
    const innerW = getInnerTimelineWidthPx();
    const mutedCls = storyboardLinkEnabled ? '' : ' is-muted';
    const parts = [];
    seq.segments.forEach((seg, idx) => {
      const leftPct = clamp((seg.start / axisDur) * 100, 0, 100);
      const rawWPct = (seg.duration / axisDur) * 100;
      const wPct = clamp(rawWPct, 0.25, Math.max(0.25, 100 - leftPct));
      const pxW = (wPct / 100) * innerW;
      const isStatic = isStaticCameraMove(seg.move);
      const isActive = seg.id === activeShotId;
      const info = getCameraMoveInfo(seg.move);
      const tip = `${seg.label} · ${seg.shotSize} · ${seg.move} (${seg.duration.toFixed(1)}s · 硬切)\n${info?.summary || ''}\n单击定位 · 双击从此处连贯预演 · 左右拖动调整分镜顺序`;
      const showDetail = pxW >= 62;
      const showNum = pxW >= 16;
      const content = showDetail
        ? `<span class="tl-shot-idx">${escHtml(seg.label)}</span><span class="tl-shot-move">${escHtml(seg.move)}</span>`
        : (showNum ? `<span class="tl-shot-idx">${String(idx + 1).padStart(2, '0')}</span>` : '');
      parts.push(
        `<button type="button" class="tl-shot-clip${isActive ? ' is-active' : ''}${isStatic ? ' is-static' : ''}${mutedCls}" data-shot-id="${escHtml(seg.id)}" data-shot-idx="${idx}" data-shot-start="${seg.start}" data-shot-end="${seg.end}" data-shot-label="${escHtml(seg.label)}" data-shot-move="${escHtml(seg.move)}" style="left:${leftPct.toFixed(3)}%;width:${wPct.toFixed(3)}%" title="${escHtml(tip)}">${content}</button>`
      );
    });
    elLaneStoryboard.innerHTML = parts.join('');
    renderCollapsedShotChip();
    renderShotKeyframeBar(seq);
  }

  function renderShotKeyframeBar(seq = getSequence()) {
    if (!elShotKfStrip) return;
    const segs = seq?.segments || [];
    if (!segs.length) {
      elShotKfStrip.innerHTML = '<span class="tl-shot-kf-empty">在右侧「分镜层」记下镜头后，可在此快速跳转与微调各镜关键帧时间点</span>';
      if (elPrevShotKfBtn) elPrevShotKfBtn.disabled = true;
      if (elNextShotKfBtn) elNextShotKfBtn.disabled = true;
      elShotKfTune?.classList.add('hidden');
      return;
    }

    let curIdx = segs.findIndex((s) => s.id === activeShotId);
    if (curIdx < 0) curIdx = 0;

    if (elPrevShotKfBtn) elPrevShotKfBtn.disabled = curIdx <= 0;
    if (elNextShotKfBtn) elNextShotKfBtn.disabled = curIdx >= segs.length - 1;

    elShotKfStrip.innerHTML = segs.map((seg, i) => {
      const isAct = i === curIdx;
      const tip = `${seg.label} · 起点 ${seg.start.toFixed(1)}s · 时长 ${seg.duration.toFixed(1)}s · ${seg.shotSize} · ${seg.move}`;
      return `<button type="button" class="tl-shot-kf-marker${isAct ? ' is-active' : ''}" data-kf-shot-id="${escHtml(seg.id)}" role="tab" aria-selected="${String(isAct)}" title="${escHtml(tip)}"><span class="tl-kf-diamond" aria-hidden="true"></span><span>${escHtml(seg.label)}</span><span class="tl-kf-m-time">${seg.start.toFixed(1)}s</span></button>`;
    }).join('');

    const activeBtn = elShotKfStrip.querySelector('.tl-shot-kf-marker.is-active');
    if (activeBtn && typeof activeBtn.scrollIntoView === 'function') {
      activeBtn.scrollIntoView({ behavior: 'auto', block: 'nearest', inline: 'nearest' });
    }

    if (elShotKfTune) {
      const curSeg = segs[curIdx];
      elShotKfTune.classList.remove('hidden');
      if (elKfStartVal) elKfStartVal.textContent = `${curSeg.start.toFixed(1)}s`;
      if (elKfStartMinus) elKfStartMinus.disabled = curIdx <= 0;
      if (elKfStartPlus) elKfStartPlus.disabled = curIdx <= 0;
      if (elKfDurInput && document.activeElement !== elKfDurInput) {
        elKfDurInput.value = curSeg.duration.toFixed(1);
      }
    }
  }

  function makeKfKey(trackType, id, targetKey = '') {
    return `object:${targetKey}:${id}`;
  }

  function isKfSelected(trackType, id, targetKey = '') {
    return selectedKfs.some((s) => s.id === id && s.targetKey === targetKey);
  }

  function getSelectedRecords() {
    const valid = [];
    const seen = new Set();
    const prunedSel = [];
    selectedKfs.forEach((item) => {
      if (!item || !item.targetKey || !objectTracks[item.targetKey]) return;
      const key = makeKfKey('object', item.id, item.targetKey);
      if (seen.has(key)) return;
      const tr = objectTracks[item.targetKey];
      const kf = tr.keyframes.find((k) => k.id === item.id);
      if (kf) {
        seen.add(key);
        prunedSel.push({ trackType: 'object', targetKey: item.targetKey, id: kf.id });
        valid.push({ key, trackType: 'object', targetKey: item.targetKey, kf, label: `${tr.label} 关键帧` });
      }
    });
    if (prunedSel.length !== selectedKfs.length) {
      selectedKfs = prunedSel;
    }
    valid.sort((a, b) => a.kf.time - b.kf.time);
    return valid;
  }

  function setSingleSelection(item) {
    if (!item) {
      selectedKfs = [];
      selectionAnchor = null;
      return;
    }
    const normalized = { trackType: 'object', targetKey: item.targetKey || '', id: item.id };
    selectedKfs = [normalized];
    selectionAnchor = { ...normalized };
  }

  function toggleSelectionItem(item) {
    const idx = selectedKfs.findIndex((s) => s.id === item.id && s.targetKey === (item.targetKey || ''));
    if (idx >= 0) {
      selectedKfs.splice(idx, 1);
    } else {
      const normalized = { trackType: 'object', targetKey: item.targetKey || '', id: item.id };
      selectedKfs.push(normalized);
      selectionAnchor = { ...normalized };
    }
  }

  function renderObjectLane() {
    const meta = getActiveTargetMeta();
    const track = meta.key ? objectTracks[meta.key] : null;
    const kfs = track ? sortKeyframes(track.keyframes) : [];
    const sourceBadge = meta.source === 'locked' ? '（锁定）' : '';
    const displayName = meta.obj ? `${meta.label}${sourceBadge}` : '未选中目标';
    elTargetTxt.textContent = displayName;
    elTargetChip.classList.toggle('is-active', Boolean(meta.obj));
    elTargetChip.classList.toggle('is-locked', meta.source === 'locked');
    elObjTrackName.textContent = meta.obj ? meta.label : '目标运动';
    elObjTrackName.title = displayName;
    elChkObject.disabled = !meta.obj;
    elChkObject.checked = track ? track.enabled !== false : true;
    elObjKfCount.textContent = `${kfs.length} 帧`;

    let html = '';
    if (!meta.obj) {
      html = '<div class="tl-lane-empty">先在视口选中或在导演视图锁定一个物体/人物</div>';
    } else {
      if (kfs.length >= 2) {
        const startPct = clamp((kfs[0].time / duration) * 100, 0, 100);
        const endPct = clamp((kfs[kfs.length - 1].time / duration) * 100, 0, 100);
        html += `<div class="tl-span-line is-object${track?.enabled !== false ? '' : ' is-muted'}" style="left:${startPct.toFixed(3)}%;width:${Math.max(0.2, endPct - startPct).toFixed(3)}%"></div>`;
      } else if (!kfs.length) {
        html += '<div class="tl-lane-empty">点击「目标帧」或「编排运动」创建关键帧（拖动空白处可框选）</div>';
      }
      kfs.forEach((kf) => {
        const pct = clamp((kf.time / duration) * 100, 0, 100);
        const sel = isKfSelected('object', kf.id, meta.key) ? ' is-selected' : '';
        const easing = kf.easing || 'easeInOut';
        html += `<button type="button" class="tl-kf is-object${sel}" data-kf-type="object" data-kf-target="${escHtml(meta.key)}" data-kf-id="${escHtml(kf.id)}" data-kf-time="${Number(kf.time.toFixed(2))}" data-kf-easing="${escHtml(easing)}" style="left:${pct.toFixed(3)}%" title="${escHtml(meta.label)} · ${kf.time.toFixed(2)}s · 拖动调时(自动吸附，Alt解除) / Ctrl多选 / 双击删除"></button>`;
      });
    }
    elLaneObject.innerHTML = html;
  }

  function renderInspector() {
    const records = getSelectedRecords();
    const hasClip = keyframeClipboard.length > 0;
    if (!records.length && !hasClip) {
      elInspector.classList.add('hidden');
      return;
    }
    elInspector.classList.remove('hidden');
    elInspPasteBtn.classList.toggle('hidden', !hasClip);
    if (hasClip) {
      elInspPasteBtn.title = `粘贴已复制的 ${keyframeClipboard.length} 个关键帧到当前时间点 (Ctrl+V)`;
    }

    if (!records.length) {
      elInspBadge.textContent = `剪贴板 ${keyframeClipboard.length} 帧`;
      elInspBadge.classList.remove('is-object', 'is-multi');
      elInspTimeWrap.classList.add('hidden');
      elInspEasingWrap.classList.add('hidden');
      elInspJumpBtn.classList.add('hidden');
      elInspUpdateBtn.classList.add('hidden');
      elInspCopyBtn.classList.add('hidden');
      elInspDeleteBtn.classList.add('hidden');
      elInspTip.textContent = '移动播放头到目标位置，点击「粘贴」或按 Ctrl+V 放入关键帧';
      return;
    }

    elInspTimeWrap.classList.remove('hidden');
    elInspEasingWrap.classList.remove('hidden');
    elInspJumpBtn.classList.remove('hidden');
    elInspCopyBtn.classList.remove('hidden');
    elInspDeleteBtn.classList.remove('hidden');

    if (records.length === 1) {
      const rec = records[0];
      elInspBadge.textContent = rec.label;
      elInspBadge.classList.add('is-object');
      elInspBadge.classList.remove('is-multi');
      elInspTimeLabel.textContent = '时间';
      elInspTime.max = String(duration);
      if (document.activeElement !== elInspTime) {
        elInspTime.value = String(Number(rec.kf.time.toFixed(2)));
      }
      elInspEasing.value = rec.kf.easing || 'easeInOut';
      elInspJumpBtn.textContent = '跳至此帧';
      elInspUpdateBtn.classList.remove('hidden');
      elInspDeleteBtn.querySelector('span').textContent = '删除';
      elInspTip.textContent = '拖动菱形自动吸附刻度/相邻帧（按住 Alt 取消），支持框选/Ctrl/Shift 多选';
    } else {
      const times = records.map((r) => r.kf.time);
      const minTime = Math.min(...times);
      elInspBadge.textContent = `已选 ${records.length} 帧`;
      elInspBadge.classList.add('is-object', 'is-multi');
      elInspTimeLabel.textContent = '起点';
      elInspTime.max = String(duration);
      if (document.activeElement !== elInspTime) {
        elInspTime.value = String(Number(minTime.toFixed(2)));
      }
      const firstEasing = records[0].kf.easing || 'easeInOut';
      const sameEasing = records.every((r) => (r.kf.easing || 'easeInOut') === firstEasing);
      elInspEasing.value = sameEasing ? firstEasing : 'easeInOut';
      elInspJumpBtn.textContent = '跳至首帧';
      elInspUpdateBtn.classList.add('hidden');
      elInspDeleteBtn.querySelector('span').textContent = `删除(${records.length})`;
      elInspTip.textContent = '拖动任意选中菱形可整体平移（自动吸附），Ctrl+C 复制 / Ctrl+V 粘贴';
    }
  }

  function syncPlayheadUI(force = false) {
    const pct = clamp((currentTime / duration) * 100, 0, 100);
    if (force || Math.abs(pct - lastPlayheadPct) > 0.02) {
      elPlayhead.style.left = `${pct.toFixed(3)}%`;
      elRuler.setAttribute('aria-valuenow', currentTime.toFixed(2));
      lastPlayheadPct = pct;
    }
    const txt = `${formatTimecode(currentTime)} / ${formatTimecode(duration)}`;
    if (force || txt !== lastUiTimeText) {
      elTimecode.textContent = txt;
      lastUiTimeText = txt;
    }
    if (collapsed) {
      renderCollapsedShotChip();
    }
  }

  function syncTransportUI() {
    elPlayBtn.innerHTML = isPlaying ? SVG_ICON.pause : SVG_ICON.play;
    elPlayBtn.classList.toggle('is-playing', isPlaying);
    elPlayBtn.title = isPlaying ? '暂停（与分镜预演联动，Space）' : '播放（与分镜预演联动，Space）';
    elLoopBtn.classList.toggle('is-on', loop);
    elLoopBtn.setAttribute('aria-pressed', String(loop));
    elSpeedSel.value = String(speed);
    elDurationInput.value = String(duration);
    if (elDurFrames) elDurFrames.textContent = `${Math.round(duration * TIMELINE_FPS)}帧`;
  }

  function renderAll() {
    renderRuler();
    renderSkeletalLane();
    renderStoryboardLane();
    renderObjectLane();
    renderInspector();
    syncTransportUI();
    syncPlayheadUI(true);
  }

  /* ---------- 6. 采样并应用当前帧到 3D 场景 ---------- */
  function releasePausedAgents() {
    pausedAgents.forEach((g) => {
      if (g?.userData?.ai) {
        g.userData.ai._timelineControlled = false;
      }
    });
    pausedAgents.clear();
  }

  function applyTimelinePoseAt(timeSec, { includeCamera = true, notifyShot = true } = {}) {
    // 1) 骨骼动画
    applySkeletalAtTime(timeSec);

    // 2) 所有已启用的物体/人物关键帧轨
    for (const [key, track] of Object.entries(objectTracks)) {
      if (track.enabled === false || !track.keyframes?.length) continue;
      const obj = findObjectByTimelineKey(key);
      if (!obj) continue;
      const sample = sampleObjectTrack(track.keyframes, timeSec);
      if (!sample) continue;
      if (obj.userData?.isWalkingAgent && obj.userData.ai) {
        obj.userData.ai._timelineControlled = true;
        pausedAgents.add(obj);
      }
      obj.position.set(sample.pos[0], sample.pos[1], sample.pos[2]);
      obj.quaternion.set(sample.quat[0], sample.quat[1], sample.quat[2], sample.quat[3]);
      obj.scale.set(sample.scale[0], sample.scale[1], sample.scale[2]);
      obj.updateMatrixWorld?.(true);
      onTargetTransformApplied?.(obj, { isSkeletal: false });
    }

    // 3) 相机（统一由分镜序列 + 右侧分镜层「运镜」下拉列表硬切驱动）
    if (!includeCamera) return;
    if (storyboardLinkEnabled) {
      const seq = getSequence();
      if (seq.segments.length) {
        const res = evaluateStoryboardSequencePose(seq.segments, timeSec, {
          fallbackPose: getCameraPose?.(),
          easing: 'easeInOut',
          blendSec: 0,
          loop,
        });
        if (res?.pose) {
          applyCameraPose?.(res.pose);
          const nextId = res.segment.id;
          if (nextId !== activeShotId) {
            activeShotId = nextId;
            linkedShotId = nextId;
            syncActiveShotClipHighlight();
            renderCollapsedShotChip();
            syncShotSizeButtonUI();
            if (openMenu === 'shotSize') syncShotSizeMenuActiveUI();
            if (openMenu === 'camera') syncCamMoveMenuActiveUI();
          }
          if (notifyShot && nextId !== lastNotifiedShotId) {
            lastNotifiedShotId = nextId;
            onActiveShotChanged?.(res.segment.shot);
          }
        }
      }
    }
  }

  function seekTo(sec, { apply = true, notifyShot = true } = {}) {
    currentTime = clamp(Number(sec) || 0, 0, duration);
    if (apply) applyTimelinePoseAt(currentTime, { includeCamera: true, notifyShot });
    syncPlayheadUI(true);
    if (selectedKfs.length) renderInspector();
  }

  function setPlaying(next) {
    const targetPlay = Boolean(next);
    if (targetPlay === isPlaying) return;
    if (targetPlay) {
      onBeforePlay?.();
      if (currentTime >= duration - 1e-3) {
        currentTime = 0;
        lastNotifiedShotId = '';
      }
      syncActiveSkeletalAction();
      isPlaying = true;
      applyTimelinePoseAt(currentTime, { includeCamera: true, notifyShot: true });
    } else {
      isPlaying = false;
      releasePausedAgents();
    }
    syncTransportUI();
    onPlaybackStateChange?.(isPlaying);
  }

  function stopAndReset() {
    const wasPlaying = isPlaying;
    isPlaying = false;
    releasePausedAgents();
    currentTime = 0;
    lastNotifiedShotId = '';
    applyTimelinePoseAt(0, { includeCamera: true, notifyShot: true });
    syncTransportUI();
    syncPlayheadUI(true);
    if (wasPlaying) onPlaybackStateChange?.(false);
  }

  /* ---------- 7. 与右侧「预演」合并的统一序列控制 ---------- */
  function seekToShot(shotId, { play = false, notify = true } = {}) {
    const seq = getSequence();
    const seg = seq.segments.find((s) => s.id === shotId);
    if (!seg) return false;
    activeShotId = seg.id;
    linkedShotId = seg.id;
    storyboardLinkEnabled = true;
    elChkStoryboard.checked = true;
    if (seq.totalDuration > duration) {
      duration = clamp(Number(seq.totalDuration.toFixed(2)), 1, 120);
    }
    lastShotSig = '';
    refreshStoryboardShots({ force: true });
    renderRuler();
    lastNotifiedShotId = seg.id;
    seekTo(seg.start, { apply: true, notifyShot: false });
    if (notify) {
      onSelectStoryboardShot?.(seg.id);
    }
    persist();
    if (play) {
      setPlaying(true);
    }
    return true;
  }

  function toggleSequencePreview() {
    if (isPlaying && storyboardLinkEnabled) {
      setPlaying(false);
      onToast?.('已暂停连贯预演');
      return false;
    }
    const seq = getSequence();
    if (!seq.segments.length) {
      onToast?.('请先在右侧「分镜层」记下至少一个分镜');
      return false;
    }
    storyboardLinkEnabled = true;
    elChkStoryboard.checked = true;
    if (seq.totalDuration > duration || duration < 1) {
      duration = clamp(Number(seq.totalDuration.toFixed(2)), 1, 120);
    }
    // 如果当前在结尾附近，从头开始预演；否则从当前选中分镜或播放头位置连贯播放
    if (currentTime >= duration - 0.05 || currentTime >= seq.totalDuration - 0.05) {
      currentTime = 0;
      lastNotifiedShotId = '';
    }
    lastShotSig = '';
    refreshStoryboardShots({ force: true });
    renderAll();
    persist();
    setPlaying(true);
    return true;
  }

  function syncActiveShotHighlight(shotId) {
    if (!shotId) return;
    activeShotId = shotId;
    linkedShotId = shotId;
    syncActiveShotClipHighlight();
    const seq = getSequence();
    const seg = seq.segments.find((s) => s.id === shotId);
    if (seg && !isPlaying) {
      currentTime = clamp(seg.start, 0, Math.max(duration, seg.end));
      if (seq.totalDuration > duration && storyboardLinkEnabled) {
        duration = clamp(Number(seq.totalDuration.toFixed(2)), 1, 120);
        renderRuler();
        renderStoryboardLane();
      }
      lastNotifiedShotId = shotId;
      syncPlayheadUI(true);
    }
    renderCollapsedShotChip();
    renderShotKeyframeBar(seq);
    syncShotSizeButtonUI();
    if (openMenu === 'shotSize') syncShotSizeMenuActiveUI();
    if (openMenu === 'camera') syncCamMoveMenuActiveUI();
  }

  /* ---------- 8. 关键帧增删改、多选复制粘贴与运镜同步 ---------- */
  function addObjectKeyframeAtCurrent() {
    const meta = getActiveTargetMeta();
    if (!meta.obj || !meta.key) {
      onToast?.('请先选中或在导演视图锁定一个物体或人物');
      return null;
    }
    const obj = meta.obj;
    const t = Number(currentTime.toFixed(2));
    const pos = [obj.position.x, obj.position.y, obj.position.z];
    const quat = [obj.quaternion.x, obj.quaternion.y, obj.quaternion.z, obj.quaternion.w];
    const scale = [obj.scale.x, obj.scale.y, obj.scale.z];
    if (!objectTracks[meta.key]) {
      objectTracks[meta.key] = { key: meta.key, label: meta.label, enabled: true, keyframes: [] };
    }
    const track = objectTracks[meta.key];
    track.label = meta.label;
    track.enabled = true;
    const existing = track.keyframes.find((k) => Math.abs(k.time - t) < 0.04);
    if (existing) {
      existing.pos = pos;
      existing.quat = quat;
      existing.scale = scale;
      setSingleSelection({ trackType: 'object', targetKey: meta.key, id: existing.id });
      onToast?.(`已更新「${meta.label}」关键帧（${t.toFixed(2)}s）`);
    } else {
      const kf = normalizeObjectKeyframe({
        id: makeKeyframeId('okf'),
        time: t,
        pos,
        quat,
        scale,
        easing: 'easeInOut',
      });
      track.keyframes = sortKeyframes([...track.keyframes, kf]);
      setSingleSelection({ trackType: 'object', targetKey: meta.key, id: kf.id });
      onToast?.(`已添加「${meta.label}」关键帧（${t.toFixed(2)}s）`);
    }
    persist();
    renderObjectLane();
    renderInspector();
    return selectedKfs[0] || null;
  }

  function deleteKeyframe(trackType, id, targetKey = '') {
    if (targetKey && objectTracks[targetKey]) {
      const tr = objectTracks[targetKey];
      tr.keyframes = tr.keyframes.filter((k) => k.id !== id);
      if (!tr.keyframes.length) delete objectTracks[targetKey];
    }
    selectedKfs = selectedKfs.filter((s) => !(s.id === id && s.targetKey === targetKey));
    persist();
    renderObjectLane();
    renderInspector();
  }

  function deleteSelectedKeyframes() {
    const records = getSelectedRecords();
    if (!records.length) return 0;
    const objDelMap = new Map();
    records.forEach((rec) => {
      if (!objDelMap.has(rec.targetKey)) objDelMap.set(rec.targetKey, new Set());
      objDelMap.get(rec.targetKey).add(rec.kf.id);
    });
    objDelMap.forEach((ids, tKey) => {
      const tr = objectTracks[tKey];
      if (!tr) return;
      tr.keyframes = tr.keyframes.filter((k) => !ids.has(k.id));
      if (!tr.keyframes.length) delete objectTracks[tKey];
    });
    const count = records.length;
    selectedKfs = [];
    selectionAnchor = null;
    persist();
    renderObjectLane();
    renderInspector();
    applyTimelinePoseAt(currentTime, { includeCamera: true, notifyShot: false });
    onToast?.(count > 1 ? `已删除 ${count} 个关键帧` : '已删除关键帧');
    return count;
  }

  function copySelectedKeyframes() {
    const records = getSelectedRecords();
    if (!records.length) {
      onToast?.('请先选中至少一个关键帧再复制');
      return 0;
    }
    const minTime = Math.min(...records.map((r) => r.kf.time));
    clipboardOriginTime = minTime;
    keyframeClipboard = records.map((rec) => {
      const tr = objectTracks[rec.targetKey];
      return {
        trackType: 'object',
        targetKey: rec.targetKey,
        targetLabel: tr?.label || '',
        relTime: Number((rec.kf.time - minTime).toFixed(3)),
        data: {
          pos: [...rec.kf.pos],
          quat: [...rec.kf.quat],
          scale: [...rec.kf.scale],
          easing: rec.kf.easing || 'easeInOut',
        },
      };
    });
    renderInspector();
    onToast?.(`已复制 ${keyframeClipboard.length} 个关键帧（移动播放头后按 Ctrl+V 粘贴）`);
    return keyframeClipboard.length;
  }

  function pasteKeyframesAtCurrent() {
    if (!keyframeClipboard.length) {
      onToast?.('剪贴板暂无关键帧，请先选中关键帧并 Ctrl+C 复制');
      return 0;
    }
    let pasteStart = currentTime;
    if (Math.abs(currentTime - clipboardOriginTime) < 0.025) {
      const span = Math.max(...keyframeClipboard.map((i) => i.relTime || 0), 0);
      const room = Math.max(0, duration - span - clipboardOriginTime);
      if (room >= 0.08) {
        pasteStart = clipboardOriginTime + Math.min(0.5, room);
      }
    }
    const cloned = cloneKeyframesForPaste(keyframeClipboard, pasteStart, duration);
    if (!cloned.length) return 0;

    const activeMeta = getActiveTargetMeta();
    const objTargetKeys = new Set(keyframeClipboard.map((i) => i.targetKey).filter(Boolean));
    const useActiveObjTarget = objTargetKeys.size === 1 && activeMeta.obj && activeMeta.key;

    const newSelection = [];
    let objChanged = false;

    cloned.forEach((entry) => {
      if (entry.trackType !== 'object') return;
      const destKey = useActiveObjTarget ? activeMeta.key : entry.targetKey;
      if (!destKey) return;
      const destLabel = useActiveObjTarget ? activeMeta.label : (entry.targetLabel || destKey);
      if (!objectTracks[destKey]) {
        objectTracks[destKey] = { key: destKey, label: destLabel, enabled: true, keyframes: [] };
      }
      const tr = objectTracks[destKey];
      tr.enabled = true;
      tr.keyframes = tr.keyframes.filter((k) => Math.abs(k.time - entry.keyframe.time) > 0.02);
      tr.keyframes.push(entry.keyframe);
      tr.keyframes = sortKeyframes(tr.keyframes);
      objChanged = true;
      newSelection.push({ trackType: 'object', targetKey: destKey, id: entry.keyframe.id });
    });

    if (!newSelection.length) {
      onToast?.('请先选中目标物体或人物后再粘贴目标关键帧');
      return 0;
    }

    selectedKfs = newSelection;
    selectionAnchor = newSelection[0];
    persist();
    if (objChanged) renderObjectLane();
    renderInspector();
    seekTo(pasteStart, { apply: true, notifyShot: false });
    onToast?.(`已粘贴 ${newSelection.length} 个关键帧到 ${pasteStart.toFixed(2)}s`);
    return newSelection.length;
  }

  function selectAllKeyframes() {
    const next = [];
    const meta = getActiveTargetMeta();
    const tr = meta.key ? objectTracks[meta.key] : null;
    if (tr?.keyframes?.length) {
      sortKeyframes(tr.keyframes).forEach((k) => {
        next.push({ trackType: 'object', targetKey: meta.key, id: k.id });
      });
    }
    if (!next.length) return 0;
    selectedKfs = next;
    selectionAnchor = next[0];
    renderObjectLane();
    renderInspector();
    onToast?.(`已全选当前轨道 ${next.length} 个关键帧`);
    return next.length;
  }

  function clearKeyframeSelection() {
    if (!selectedKfs.length) return;
    selectedKfs = [];
    selectionAnchor = null;
    renderObjectLane();
    renderInspector();
  }

  function applyStoryboardShotSize(shotSize) {
    const nextSize = String(shotSize || '').trim() || '全景';
    const shot = getCurrentTargetShot();
    closePresetMenus();
    if (!shot) {
      onToast?.('请先在右侧「分镜层」记下至少一个分镜以同步景别');
      return;
    }
    activeShotId = shot.id;
    linkedShotId = shot.id;
    storyboardLinkEnabled = true;
    elChkStoryboard.checked = true;
    onApplyShotSizeToShot?.(shot.id, nextSize);
    lastShotSig = '';
    refreshStoryboardShots({ force: true });
    persist();
  }

  function applyStoryboardCameraMove(moveName) {
    const normMove = normalizeCameraMove(moveName);
    const shot = getCurrentTargetShot();
    closePresetMenus();
    if (!shot) {
      onToast?.('请先在右侧「分镜层」记下至少一个分镜以同步运镜');
      return;
    }
    activeShotId = shot.id;
    linkedShotId = shot.id;
    storyboardLinkEnabled = true;
    elChkStoryboard.checked = true;
    onApplyCameraMoveToShot?.(shot.id, normMove);
    lastShotSig = '';
    refreshStoryboardShots({ force: true });
    persist();
  }

  function applyObjectChoreoPreset(presetKey) {
    const meta = getActiveTargetMeta();
    if (!meta.obj || !meta.key) {
      closePresetMenus();
      onToast?.('请先选中或在导演视图锁定一个物体或人物');
      return;
    }
    const obj = meta.obj;
    const boundsInfo = getTargetBoundsInfo?.(obj) || null;
    const span = boundsInfo?.radius ? Math.max(0.8, Math.min(4.2, boundsInfo.radius * 1.45)) : 1.6;
    const bob = boundsInfo?.radius ? Math.max(0.12, Math.min(0.65, boundsInfo.radius * 0.25)) : 0.26;
    const kfs = buildObjectChoreography(presetKey, {
      basePos: [obj.position.x, obj.position.y, obj.position.z],
      baseQuat: [obj.quaternion.x, obj.quaternion.y, obj.quaternion.z, obj.quaternion.w],
      baseScale: [obj.scale.x, obj.scale.y, obj.scale.z],
      stepDist: span,
      bobHeight: bob,
      duration,
    });
    objectTracks[meta.key] = {
      key: meta.key,
      label: meta.label,
      enabled: true,
      keyframes: kfs,
    };
    setSingleSelection(kfs[0] ? { trackType: 'object', targetKey: meta.key, id: kfs[0].id } : null);
    closePresetMenus();
    persist();
    renderObjectLane();
    renderInspector();
    seekTo(0, { apply: true, notifyShot: false });
    setPlaying(true);
    const label = OBJECT_CHOREO_PRESETS.find((p) => p.key === presetKey)?.label || '运动';
    onToast?.(`已为「${meta.label}」生成「${label}」动画（${kfs.length} 帧）`);
  }

  /* ---------- 9. 分镜块左右拖动重排 ---------- */
  const shotDropMarker = document.createElement('span');
  shotDropMarker.className = 'tl-shot-drop-marker hidden';
  elLaneStoryboard.appendChild(shotDropMarker);

  function ensureDropMarkerAttached() {
    if (!elLaneStoryboard.contains(shotDropMarker)) {
      elLaneStoryboard.appendChild(shotDropMarker);
    }
  }

  function updateShotDropPosition(clientX) {
    const clips = [...elLaneStoryboard.querySelectorAll('.tl-shot-clip')];
    if (!clips.length) return 0;
    const laneRect = elLaneStoryboard.getBoundingClientRect();
    let insertIdx = clips.length;
    let markerX = laneRect.width;

    for (let i = 0; i < clips.length; i++) {
      const r = clips[i].getBoundingClientRect();
      const mid = r.left + r.width / 2;
      if (clientX < mid) {
        insertIdx = i;
        markerX = r.left - laneRect.left;
        break;
      }
      markerX = r.right - laneRect.left;
    }

    ensureDropMarkerAttached();
    shotDropMarker.classList.remove('hidden');
    shotDropMarker.style.left = `${clamp(markerX, 1, Math.max(1, laneRect.width - 2)).toFixed(1)}px`;
    return insertIdx;
  }

  function finishShotDrag(commit) {
    if (!draggingShot) return;
    const info = draggingShot;
    draggingShot = null;
    root.classList.remove('is-dragging-timeline');
    shotDropMarker.classList.add('hidden');
    if (info.el) info.el.classList.remove('is-dragging');
    if (!info.moved || !commit) return;

    suppressShotClickId = info.shotId;
    window.setTimeout(() => {
      if (suppressShotClickId === info.shotId) suppressShotClickId = '';
    }, 180);

    const shots = getShotList();
    if (shots.length <= 1) return;
    const fromIdx = shots.findIndex((s) => s.id === info.shotId);
    if (fromIdx < 0) return;
    const clampedTo = clamp(info.insertIdx, 0, shots.length);
    const targetIdx = fromIdx < clampedTo ? clampedTo - 1 : clampedTo;
    if (targetIdx === fromIdx || targetIdx < 0 || targetIdx >= shots.length) return;

    onReorderStoryboardShot?.(info.shotId, clampedTo);
    lastShotSig = '';
    refreshStoryboardShots({ force: true });
    // 重排后若处于连贯分镜模式，同步当前激活镜头的时间点
    const seq = getSequence();
    const movedSeg = seq.segments.find((s) => s.id === info.shotId);
    if (movedSeg && info.shotId === activeShotId && !isPlaying) {
      currentTime = clamp(movedSeg.start, 0, duration);
      syncPlayheadUI(true);
    }
  }

  elLaneStoryboard.addEventListener('pointerdown', (e) => {
    const btn = e.target.closest('.tl-shot-clip');
    if (!btn || e.button !== 0) return;
    const shotId = btn.dataset.shotId;
    if (!shotId) return;
    const shots = getShotList();
    if (shots.length <= 1) return;
    draggingShot = {
      shotId,
      fromIdx: shots.findIndex((s) => s.id === shotId),
      startX: e.clientX,
      pointerId: e.pointerId,
      moved: false,
      insertIdx: shots.findIndex((s) => s.id === shotId),
      el: btn,
    };
  });

  elLaneStoryboard.addEventListener('click', (e) => {
    const btn = e.target.closest('.tl-shot-clip');
    if (!btn) return;
    const shotId = btn.dataset.shotId;
    if (!shotId || shotId === suppressShotClickId) return;
    if (isPlaying) setPlaying(false);
    seekToShot(shotId, { play: false, notify: true });
  });

  elLaneStoryboard.addEventListener('dblclick', (e) => {
    const btn = e.target.closest('.tl-shot-clip');
    if (!btn) return;
    const shotId = btn.dataset.shotId;
    if (!shotId) return;
    seekToShot(shotId, { play: true, notify: true });
  });

  /* ---------- 10. 常规控件事件绑定 ---------- */
  elCollapseBtn.addEventListener('click', () => {
    collapsed = !collapsed;
    saveTimelineCollapsedPref(collapsed);
    syncCollapsedLayout();
  });

  elPlayBtn.addEventListener('click', () => setPlaying(!isPlaying));
  elStopBtn.addEventListener('click', stopAndReset);
  elStartBtn.addEventListener('click', () => seekTo(0, { apply: true }));
  elEndBtn.addEventListener('click', () => seekTo(duration, { apply: true }));
  elLoopBtn.addEventListener('click', () => {
    loop = !loop;
    syncActiveSkeletalAction();
    persist();
    syncTransportUI();
    renderSkeletalLane();
  });

  elSpeedSel.addEventListener('change', () => {
    const val = Number(elSpeedSel.value);
    speed = TIMELINE_SPEED_OPTIONS.includes(val) ? val : 1;
    persist();
  });

  function applyDurationValue(rawVal) {
    const nextDur = clamp(Math.round((Number(rawVal) || 6) * 2) / 2, 1, 120);
    const oldDur = duration;
    duration = nextDur;
    elDurationInput.value = String(nextDur);
    if (elDurFrames) elDurFrames.textContent = `${Math.round(nextDur * TIMELINE_FPS)}帧`;
    if (currentTime > duration) currentTime = duration;
    if (nextDur < oldDur) {
      Object.values(objectTracks).forEach((tr) => {
        tr.keyframes.forEach((k) => { if (k.time > duration) k.time = duration; });
      });
    }
    persist();
    renderAll();
  }

  elDurationInput.addEventListener('change', () => {
    applyDurationValue(elDurationInput.value);
  });
  elDurUpBtn?.addEventListener('click', () => {
    applyDurationValue(duration + 0.5);
  });
  elDurDownBtn?.addEventListener('click', () => {
    applyDurationValue(duration - 0.5);
  });
  elZoomResetBtn?.addEventListener('click', () => {
    setTimelineZoom(1);
  });

  function jumpToRelativeShotKf(delta) {
    const seq = getSequence();
    if (!seq.segments.length) return;
    let curIdx = seq.segments.findIndex((s) => s.id === activeShotId);
    if (curIdx < 0) curIdx = 0;
    const targetIdx = clamp(curIdx + delta, 0, seq.segments.length - 1);
    seekToShot(seq.segments[targetIdx].id, { play: false, notify: true });
  }

  function applyShotDurationFineTune(shotId, nextSec, { keepShotId = '' } = {}) {
    const clamped = clamp(Math.round(Number(nextSec) * 10) / 10, 0.5, 30);
    if (typeof onSetShotDuration !== 'function') return;
    onSetShotDuration(shotId, clamped);
    const seq = getSequence();
    if (storyboardLinkEnabled && seq.totalDuration > duration) {
      duration = clamp(Number(seq.totalDuration.toFixed(2)), 1, 120);
    }
    const targetSeg = seq.segments.find((s) => s.id === (keepShotId || shotId));
    if (targetSeg) {
      activeShotId = targetSeg.id;
      linkedShotId = targetSeg.id;
      currentTime = clamp(targetSeg.start, 0, Math.max(duration, targetSeg.end));
    }
    lastShotSig = '';
    renderAll();
    persist();
  }

  elPrevShotKfBtn?.addEventListener('click', () => jumpToRelativeShotKf(-1));
  elNextShotKfBtn?.addEventListener('click', () => jumpToRelativeShotKf(1));
  elShotKfStrip?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-kf-shot-id]');
    if (!btn) return;
    seekToShot(btn.dataset.kfShotId, { play: false, notify: true });
  });
  elKfStartMinus?.addEventListener('click', () => {
    const seq = getSequence();
    const curIdx = seq.segments.findIndex((s) => s.id === activeShotId);
    if (curIdx <= 0) return;
    const prev = seq.segments[curIdx - 1];
    applyShotDurationFineTune(prev.id, prev.duration - 0.5, { keepShotId: seq.segments[curIdx].id });
  });
  elKfStartPlus?.addEventListener('click', () => {
    const seq = getSequence();
    const curIdx = seq.segments.findIndex((s) => s.id === activeShotId);
    if (curIdx <= 0) return;
    const prev = seq.segments[curIdx - 1];
    applyShotDurationFineTune(prev.id, prev.duration + 0.5, { keepShotId: seq.segments[curIdx].id });
  });
  elKfDurMinus?.addEventListener('click', () => {
    const seq = getSequence();
    const cur = seq.segments.find((s) => s.id === activeShotId) || seq.segments[0];
    if (!cur) return;
    applyShotDurationFineTune(cur.id, cur.duration - 0.5);
  });
  elKfDurPlus?.addEventListener('click', () => {
    const seq = getSequence();
    const cur = seq.segments.find((s) => s.id === activeShotId) || seq.segments[0];
    if (!cur) return;
    applyShotDurationFineTune(cur.id, cur.duration + 0.5);
  });
  elKfDurInput?.addEventListener('change', () => {
    const seq = getSequence();
    const cur = seq.segments.find((s) => s.id === activeShotId) || seq.segments[0];
    if (!cur) return;
    applyShotDurationFineTune(cur.id, elKfDurInput.value);
  });
  if (elLanesScroll) {
    let rulerRaf = 0;
    elLanesScroll.addEventListener('wheel', (e) => {
      if (e.shiftKey) return;
      if (Math.abs(e.deltaY) < 0.01 && Math.abs(e.deltaX) > 0) return;
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.24 : 1 / 1.24;
      setTimelineZoom(timelineZoom * factor, { anchorClientX: e.clientX });
    }, { passive: false });
    elLanesScroll.addEventListener('scroll', () => {
      if (timelineZoom <= 1.005 || rulerRaf) return;
      rulerRaf = requestAnimationFrame(() => {
        rulerRaf = 0;
        renderRuler();
      });
    });
  }

  elChkSkeletal.addEventListener('change', () => {
    skeletalEnabled = elChkSkeletal.checked;
    if (skeletalEnabled) {
      syncActiveSkeletalAction();
      applySkeletalAtTime(currentTime);
    }
    renderSkeletalLane();
  });

  elClipSel.addEventListener('change', () => {
    selectedClipKey = elClipSel.value;
    if (selectedClipKey) {
      skeletalEnabled = true;
      elChkSkeletal.checked = true;
    }
    syncActiveSkeletalAction();
    renderSkeletalLane();
  });

  elChkStoryboard.addEventListener('change', () => {
    storyboardLinkEnabled = elChkStoryboard.checked;
    persist();
    lastShotSig = '';
    refreshStoryboardShots({ force: true });
    if (storyboardLinkEnabled) {
      applyTimelinePoseAt(currentTime, { includeCamera: true, notifyShot: true });
    }
  });

  elFitShotsBtn.addEventListener('click', () => {
    fitDurationToStoryboard({ silent: false });
  });

  elChkObject.addEventListener('change', () => {
    const meta = getActiveTargetMeta();
    if (!meta.key || !objectTracks[meta.key]) return;
    objectTracks[meta.key].enabled = elChkObject.checked;
    persist();
    renderObjectLane();
  });

  elAddObjKfBtn.addEventListener('click', addObjectKeyframeAtCurrent);
  elShotSizeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    togglePresetMenu('shotSize');
  });
  elCamChoreoBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    togglePresetMenu('camera');
  });
  elObjChoreoBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    togglePresetMenu('object');
  });
  elShotSizeMenu.addEventListener('click', (e) => {
    const sizeBtn = e.target.closest('[data-shot-size]');
    if (sizeBtn) {
      applyStoryboardShotSize(sizeBtn.dataset.shotSize);
    }
  });
  elCamPresetMenu.addEventListener('click', (e) => {
    const moveBtn = e.target.closest('[data-cam-move]');
    if (moveBtn) {
      applyStoryboardCameraMove(moveBtn.dataset.camMove);
    }
  });
  elObjPresetMenu.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-obj-preset]');
    if (!btn) return;
    applyObjectChoreoPreset(btn.dataset.objPreset);
  });
  document.addEventListener('click', (e) => {
    if (openMenu && !e.target.closest('.tl-pop-anchor')) {
      closePresetMenus();
    }
  });

  root.addEventListener('pointerdown', () => {
    lastInteracted = true;
  });
  document.addEventListener('pointerdown', (e) => {
    if (!root.contains(e.target)) {
      lastInteracted = false;
    }
  });

  elClearAllBtn.addEventListener('click', () => {
    objectTracks = {};
    storyboardLinkEnabled = false;
    selectedKfs = [];
    selectionAnchor = null;
    releasePausedAgents();
    persist();
    lastShotSig = '';
    renderAll();
    onToast?.('已清空当前模型时间轴关键帧');
  });

  // 关键帧双击新增
  elLaneObject.addEventListener('dblclick', (e) => {
    if (e.target.closest('.tl-kf')) return;
    const rect = elLaneObject.getBoundingClientRect();
    const frac = clamp((e.clientX - rect.left) / Math.max(1, rect.width), 0, 1);
    seekTo(frac * duration, { apply: false });
    addObjectKeyframeAtCurrent();
  });

  // 标尺点击/拖拽播放头
  function scrubFromClientX(clientX) {
    const rect = elLanesWrap.getBoundingClientRect();
    const frac = clamp((clientX - rect.left) / Math.max(1, rect.width), 0, 1);
    if (isPlaying) setPlaying(false);
    seekTo(frac * duration, { apply: true, notifyShot: true });
  }

  elRuler.addEventListener('pointerdown', (e) => {
    hideHoverGuide();
    draggingPlayhead = true;
    root.classList.add('is-dragging-timeline');
    elRuler.setPointerCapture?.(e.pointerId);
    scrubFromClientX(e.clientX);
  });
  elRuler.addEventListener('keydown', (e) => {
    const step = e.shiftKey ? 0.5 : 0.1;
    if (e.key === 'ArrowRight') { seekTo(currentTime + step); e.preventDefault(); }
    if (e.key === 'ArrowLeft') { seekTo(currentTime - step); e.preventDefault(); }
    if (e.key === 'Home') { seekTo(0); e.preventDefault(); }
    if (e.key === 'End') { seekTo(duration); e.preventDefault(); }
  });

  /* ---------- 10.5 时间戳悬停预览与吸附对齐高亮线 ---------- */
  function showHoverGuide(pct, label, { isKf = false } = {}) {
    const clampedPct = clamp(pct, 0, 100);
    elHoverGuide.style.left = `${clampedPct.toFixed(3)}%`;
    elHoverTime.textContent = label;
    const innerW = getInnerTimelineWidthPx();
    const pxPos = (clampedPct / 100) * innerW;
    const sl = elLanesScroll?.scrollLeft || 0;
    const vw = elLanesScroll?.clientWidth || innerW;
    const visFrac = clamp((pxPos - sl) / Math.max(1, vw), 0, 1);
    elHoverTime.classList.toggle('is-left-edge', visFrac < 0.14);
    elHoverTime.classList.toggle('is-right-edge', visFrac > 0.86);
    elHoverGuide.classList.toggle('is-kf-hover', isKf);
    elHoverGuide.classList.remove('hidden');
  }

  function hideHoverGuide() {
    elHoverGuide.classList.add('hidden');
    elHoverGuide.classList.remove('is-kf-hover');
  }

  elLanesWrap.addEventListener('pointermove', (e) => {
    if (draggingPlayhead || draggingKf || draggingShot || marqueeDrag || openMenu) {
      hideHoverGuide();
      return;
    }
    const kfBtn = e.target.closest('.tl-kf');
    if (kfBtn && Number.isFinite(Number(kfBtn.dataset.kfTime))) {
      const kfTime = Number(kfBtn.dataset.kfTime);
      const easingKey = kfBtn.dataset.kfEasing || 'easeInOut';
      const easingLbl = EASING_LABEL_MAP.get(easingKey) || easingKey;
      const pct = clamp((kfTime / duration) * 100, 0, 100);
      showHoverGuide(pct, `关键帧 ${kfTime.toFixed(2)}s · ${easingLbl}`, { isKf: true });
      return;
    }
    const rect = elLanesWrap.getBoundingClientRect();
    const frac = clamp((e.clientX - rect.left) / Math.max(1, rect.width), 0, 1);
    const t = frac * duration;
    const shotBtn = e.target.closest('.tl-shot-clip');
    if (shotBtn) {
      const sLbl = shotBtn.dataset.shotLabel || '';
      const sMove = shotBtn.dataset.shotMove || '';
      const label = sLbl ? `${t.toFixed(2)}s · ${sLbl}${sMove ? `(${sMove})` : ''}` : `${t.toFixed(2)}s`;
      showHoverGuide(frac * 100, label, { isKf: false });
      return;
    }
    showHoverGuide(frac * 100, `${t.toFixed(2)}s`, { isKf: false });
  });

  elLanesWrap.addEventListener('pointerleave', hideHoverGuide);

  function clearSnapHighlights() {
    elLaneObject.querySelectorAll('.tl-kf.is-snap-target').forEach((el) => el.classList.remove('is-snap-target'));
    elRuler.querySelectorAll('.tl-tick.is-snap-tick').forEach((el) => el.classList.remove('is-snap-tick'));
    elLaneStoryboard.querySelectorAll('.tl-shot-clip.is-snap-boundary').forEach((el) => el.classList.remove('is-snap-boundary'));
  }

  function applySnapHighlights(timeSec, kind, excludeKeysSet) {
    clearSnapHighlights();
    const eps = 0.015;
    if (kind === 'keyframe') {
      elLaneObject.querySelectorAll('.tl-kf').forEach((btn) => {
        const key = makeKfKey('object', btn.dataset.kfId, btn.dataset.kfTarget || '');
        if (excludeKeysSet?.has(key)) return;
        const kt = Number(btn.dataset.kfTime);
        if (Number.isFinite(kt) && Math.abs(kt - timeSec) <= eps) {
          btn.classList.add('is-snap-target');
        }
      });
    } else if (kind === 'tick') {
      elRuler.querySelectorAll('.tl-tick').forEach((tick) => {
        const tt = Number(tick.dataset.tickTime);
        if (Number.isFinite(tt) && Math.abs(tt - timeSec) <= eps) {
          tick.classList.add('is-snap-tick');
        }
      });
    } else if (kind === 'shot') {
      elLaneStoryboard.querySelectorAll('.tl-shot-clip').forEach((clip) => {
        const st = Number(clip.dataset.shotStart);
        const en = Number(clip.dataset.shotEnd);
        if ((Number.isFinite(st) && Math.abs(st - timeSec) <= eps) || (Number.isFinite(en) && Math.abs(en - timeSec) <= eps)) {
          clip.classList.add('is-snap-boundary');
        }
      });
    }
  }

  function showSnapGuide(timeSec, label, kind = 'tick', excludeKeysSet = null) {
    const pct = clamp((timeSec / duration) * 100, 0, 100);
    elSnapGuide.style.left = `${pct.toFixed(3)}%`;
    elSnapGuide.classList.remove('is-snap-keyframe', 'is-snap-shot', 'is-snap-playhead', 'is-snap-tick');
    elSnapGuide.classList.add(`is-snap-${kind || 'tick'}`);
    elSnapTag.textContent = label || `${timeSec.toFixed(2)}s`;
    const innerW = getInnerTimelineWidthPx();
    const pxPos = (pct / 100) * innerW;
    const sl = elLanesScroll?.scrollLeft || 0;
    const vw = elLanesScroll?.clientWidth || innerW;
    const visFrac = clamp((pxPos - sl) / Math.max(1, vw), 0, 1);
    elSnapTag.classList.toggle('is-right-edge', visFrac > 0.8);
    elSnapTag.classList.toggle('is-left-edge', visFrac < 0.2);
    elSnapGuide.classList.remove('hidden');
    applySnapHighlights(timeSec, kind, excludeKeysSet);
  }

  function hideSnapGuide() {
    elSnapGuide.classList.add('hidden');
    elSnapGuide.classList.remove('is-snap-keyframe', 'is-snap-shot', 'is-snap-playhead', 'is-snap-tick');
    clearSnapHighlights();
  }

  function collectTrackSnapTimes(excludeKeysSet) {
    const otherTimes = [];
    const activeMeta = getActiveTargetMeta();
    const activeTrack = activeMeta.key ? objectTracks[activeMeta.key] : null;
    if (activeTrack?.keyframes?.length) {
      activeTrack.keyframes.forEach((k) => {
        if (!excludeKeysSet.has(makeKfKey('object', k.id, activeMeta.key))) {
          otherTimes.push(k.time);
        }
      });
    }
    const seq = getSequence();
    const shotBoundaries = [];
    seq.segments.forEach((seg) => {
      shotBoundaries.push(seg.start, seg.end);
    });
    return { otherTimes, shotBoundaries };
  }

  // 关键帧点击/多选/整体平移拖动/自动吸附
  function handleKfPointerDown(e) {
    const btn = e.target.closest('.tl-kf');
    if (!btn || e.button !== 0) return;
    e.stopPropagation();
    hideHoverGuide();
    lastInteracted = true;
    const id = btn.dataset.kfId;
    const targetKey = btn.dataset.kfTarget || '';
    const clickedItem = { trackType: 'object', targetKey, id };

    const wasAlreadySelected = isKfSelected('object', id, targetKey);
    const hadMultiple = selectedKfs.length > 1;
    let collapseOnSimpleClick = false;

    if (e.ctrlKey || e.metaKey) {
      toggleSelectionItem(clickedItem);
    } else if (e.shiftKey && selectionAnchor && selectionAnchor.targetKey === targetKey) {
      const list = sortKeyframes(objectTracks[targetKey]?.keyframes || []);
      const idxA = list.findIndex((k) => k.id === selectionAnchor.id);
      const idxB = list.findIndex((k) => k.id === id);
      if (idxA >= 0 && idxB >= 0) {
        const lo = Math.min(idxA, idxB);
        const hi = Math.max(idxA, idxB);
        const rangeItems = list.slice(lo, hi + 1).map((k) => ({ trackType: 'object', targetKey, id: k.id }));
        const merged = new Map();
        selectedKfs.forEach((s) => merged.set(makeKfKey('object', s.id, s.targetKey || ''), s));
        rangeItems.forEach((s) => merged.set(makeKfKey('object', s.id, s.targetKey || ''), s));
        selectedKfs = Array.from(merged.values());
      } else {
        setSingleSelection(clickedItem);
      }
    } else if (!wasAlreadySelected) {
      setSingleSelection(clickedItem);
    } else if (hadMultiple) {
      collapseOnSimpleClick = true;
    }

    const records = getSelectedRecords();
    const clickedKey = makeKfKey('object', id, targetKey);
    const anchorRec = records.find((r) => r.key === clickedKey);

    if (anchorRec && !(e.ctrlKey || e.metaKey)) {
      const initialTimes = new Map();
      records.forEach((r) => {
        initialTimes.set(r.key, r.kf.time);
      });
      draggingKf = {
        anchorKey: clickedKey,
        anchorItem: clickedItem,
        anchorStartTime: anchorRec.kf.time,
        trackType: 'object',
        laneEl: elLaneObject,
        initialTimes,
        initialPlayhead: currentTime,
        moved: false,
        collapseOnSimpleClick,
        pointerId: e.pointerId,
      };
      root.classList.add('is-dragging-timeline');
    }

    renderObjectLane();
    renderInspector();
  }
  elLaneObject.addEventListener('pointerdown', handleKfPointerDown);

  // 轨道空白区域框选多帧
  function handleLaneMarqueeDown(e) {
    if (e.button !== 0 || e.target.closest('.tl-kf')) return;
    hideHoverGuide();
    lastInteracted = true;
    const wrapRect = elLanesWrap.getBoundingClientRect();
    const startX = clamp(e.clientX - wrapRect.left, 0, wrapRect.width);
    const startY = clamp(e.clientY - wrapRect.top, 0, wrapRect.height);
    const additive = e.shiftKey || e.ctrlKey || e.metaKey;
    const baseKeys = additive ? [...selectedKfs] : [];
    marqueeDrag = {
      startX,
      startY,
      curX: startX,
      curY: startY,
      pointerId: e.pointerId,
      additive,
      baseKeys,
      moved: false,
    };
  }
  elLaneObject.addEventListener('pointerdown', handleLaneMarqueeDown);

  function updateMarqueeSelection(clientX, clientY) {
    if (!marqueeDrag) return;
    const wrapRect = elLanesWrap.getBoundingClientRect();
    const curX = clamp(clientX - wrapRect.left, 0, wrapRect.width);
    const curY = clamp(clientY - wrapRect.top, 0, wrapRect.height);
    marqueeDrag.curX = curX;
    marqueeDrag.curY = curY;

    const dx = Math.abs(curX - marqueeDrag.startX);
    const dy = Math.abs(curY - marqueeDrag.startY);
    if (!marqueeDrag.moved && dx < 4 && dy < 4) return;
    if (!marqueeDrag.moved) {
      marqueeDrag.moved = true;
      root.classList.add('is-dragging-timeline');
      elMarqueeBox.classList.remove('hidden');
    }

    const left = Math.min(marqueeDrag.startX, curX);
    const top = Math.min(marqueeDrag.startY, curY);
    const width = Math.max(2, Math.abs(curX - marqueeDrag.startX));
    const height = Math.max(2, Math.abs(curY - marqueeDrag.startY));
    elMarqueeBox.style.left = `${left.toFixed(1)}px`;
    elMarqueeBox.style.top = `${top.toFixed(1)}px`;
    elMarqueeBox.style.width = `${width.toFixed(1)}px`;
    elMarqueeBox.style.height = `${height.toFixed(1)}px`;

    const selBoxLeft = wrapRect.left + left;
    const selBoxRight = selBoxLeft + width;
    const selBoxTop = wrapRect.top + top;
    const selBoxBottom = selBoxTop + height;

    const merged = new Map();
    if (marqueeDrag.additive) {
      marqueeDrag.baseKeys.forEach((s) => {
        merged.set(makeKfKey('object', s.id, s.targetKey || ''), s);
      });
    }
    const lr = elLaneObject.getBoundingClientRect();
    if (!(lr.bottom < selBoxTop || lr.top > selBoxBottom)) {
      elLaneObject.querySelectorAll('.tl-kf').forEach((btn) => {
        const kr = btn.getBoundingClientRect();
        const cx = kr.left + kr.width * 0.5;
        if (cx >= selBoxLeft - 4 && cx <= selBoxRight + 4) {
          const id = btn.dataset.kfId;
          const targetKey = btn.dataset.kfTarget || '';
          const item = { trackType: 'object', targetKey, id };
          merged.set(makeKfKey('object', id, targetKey), item);
        }
      });
    }

    selectedKfs = Array.from(merged.values());
    if (selectedKfs.length && !selectionAnchor) {
      selectionAnchor = selectedKfs[0];
    }
    renderObjectLane();
    renderInspector();
  }

  function handleKfDblClick(e) {
    const btn = e.target.closest('.tl-kf');
    if (!btn) return;
    e.stopPropagation();
    deleteKeyframe('object', btn.dataset.kfId, btn.dataset.kfTarget || '');
    onToast?.('已删除关键帧');
  }
  elLaneObject.addEventListener('dblclick', handleKfDblClick);

  window.addEventListener('pointermove', (e) => {
    if (draggingShot && e.pointerId === draggingShot.pointerId) {
      const dx = e.clientX - draggingShot.startX;
      if (!draggingShot.moved && Math.abs(dx) < 6) return;
      if (!draggingShot.moved) {
        draggingShot.moved = true;
        draggingShot.el?.classList.add('is-dragging');
        root.classList.add('is-dragging-timeline');
        if (isPlaying) setPlaying(false);
      }
      e.preventDefault();
      draggingShot.insertIdx = updateShotDropPosition(e.clientX);
      return;
    }
    if (draggingPlayhead) {
      scrubFromClientX(e.clientX);
      return;
    }
    if (marqueeDrag && e.pointerId === marqueeDrag.pointerId) {
      updateMarqueeSelection(e.clientX, e.clientY);
      return;
    }
    if (draggingKf && e.pointerId === draggingKf.pointerId) {
      hideHoverGuide();
      const rect = draggingKf.laneEl.getBoundingClientRect();
      const frac = clamp((e.clientX - rect.left) / Math.max(1, rect.width), 0, 1);
      const rawAnchor = frac * duration;
      const bounds = computeSelectionDeltaBounds(Array.from(draggingKf.initialTimes.values()), duration);
      const minAnchor = clamp(draggingKf.anchorStartTime + bounds.minDelta, 0, duration);
      const maxAnchor = clamp(draggingKf.anchorStartTime + bounds.maxDelta, 0, duration);

      let nextAnchor = Number(clamp(rawAnchor, minAnchor, maxAnchor).toFixed(2));
      let snapResult = null;
      const excludeSet = new Set(draggingKf.initialTimes.keys());
      if (!e.altKey) {
        const { otherTimes, shotBoundaries } = collectTrackSnapTimes(excludeSet);
        const candidates = collectSnapCandidates({
          duration,
          majorStep: getTickStep(duration).major,
          otherTimes,
          shotBoundaries,
          playheadTime: draggingKf.initialPlayhead,
        });
        const thresholdSec = clamp((10 / Math.max(120, rect.width)) * duration, 0.06, 0.28);
        snapResult = snapTimelineTime(rawAnchor, candidates, thresholdSec, {
          min: minAnchor,
          max: maxAnchor,
        });
        nextAnchor = snapResult.time;
      }

      const delta = nextAnchor - draggingKf.anchorStartTime;
      if (Math.abs(delta) > 1e-4) {
        draggingKf.moved = true;
      }

      const objTouchedKeys = new Set();
      draggingKf.initialTimes.forEach((origTime, key) => {
        const nextT = Number(clamp(origTime + delta, 0, duration).toFixed(2));
        if (!key.startsWith('object:')) return;
        const rest = key.slice(7);
        const sepIdx = rest.lastIndexOf(':');
        if (sepIdx > 0) {
          const tKey = rest.slice(0, sepIdx);
          const kfId = rest.slice(sepIdx + 1);
          const tr = objectTracks[tKey];
          const kf = tr?.keyframes.find((k) => k.id === kfId);
          if (kf) {
            kf.time = nextT;
            objTouchedKeys.add(tKey);
          }
        }
      });

      if (objTouchedKeys.size) {
        objTouchedKeys.forEach((tKey) => {
          if (objectTracks[tKey]) {
            objectTracks[tKey].keyframes = sortKeyframes(objectTracks[tKey].keyframes);
          }
        });
        renderObjectLane();
      }

      if (snapResult?.snapped) {
        showSnapGuide(snapResult.time, snapResult.label, snapResult.kind, excludeSet);
      } else {
        hideSnapGuide();
      }

      if (draggingKf.moved) {
        seekTo(nextAnchor, { apply: true });
      }
      renderInspector();
    }
  });

  window.addEventListener('pointerup', (e) => {
    if (draggingShot && e.pointerId === draggingShot.pointerId) {
      finishShotDrag(true);
    }
    if (draggingPlayhead) {
      draggingPlayhead = false;
      root.classList.remove('is-dragging-timeline');
    }
    if (marqueeDrag && e.pointerId === marqueeDrag.pointerId) {
      const wasMoved = marqueeDrag.moved;
      const wasAdditive = marqueeDrag.additive;
      marqueeDrag = null;
      elMarqueeBox.classList.add('hidden');
      root.classList.remove('is-dragging-timeline');
      if (!wasMoved && !wasAdditive) {
        clearKeyframeSelection();
      }
    }
    if (draggingKf && e.pointerId === draggingKf.pointerId) {
      hideSnapGuide();
      if (draggingKf.moved) {
        persist();
      } else {
        if (draggingKf.collapseOnSimpleClick && draggingKf.anchorItem) {
          setSingleSelection(draggingKf.anchorItem);
          renderObjectLane();
          renderInspector();
        }
        const rec = getSelectedRecords().find((r) => r.key === draggingKf.anchorKey) || getSelectedRecords()[0];
        if (rec) seekTo(rec.kf.time, { apply: true });
      }
      draggingKf = null;
      root.classList.remove('is-dragging-timeline');
    }
  });

  window.addEventListener('pointercancel', (e) => {
    if (draggingShot && e.pointerId === draggingShot.pointerId) {
      finishShotDrag(false);
    }
    if (marqueeDrag && e.pointerId === marqueeDrag.pointerId) {
      marqueeDrag = null;
      elMarqueeBox.classList.add('hidden');
    }
    draggingPlayhead = false;
    draggingKf = null;
    hideSnapGuide();
    hideHoverGuide();
    root.classList.remove('is-dragging-timeline');
  });

  // 关键帧属性条（单选精细修改 + 多选整体平移/批量插值）
  elInspTime.addEventListener('change', () => {
    const records = getSelectedRecords();
    if (!records.length) return;
    if (records.length === 1) {
      const rec = records[0];
      rec.kf.time = Number(clamp(Number(elInspTime.value) || 0, 0, duration).toFixed(2));
      objectTracks[rec.targetKey].keyframes = sortKeyframes(objectTracks[rec.targetKey].keyframes);
      renderObjectLane();
      persist();
      seekTo(rec.kf.time, { apply: true });
      return;
    }

    const times = records.map((r) => r.kf.time);
    const bounds = computeSelectionDeltaBounds(times, duration);
    const reqStart = clamp(Number(elInspTime.value) || 0, 0, duration);
    const delta = clamp(reqStart - bounds.minTime, bounds.minDelta, bounds.maxDelta);
    const touchedObj = new Set();

    records.forEach((r) => {
      r.kf.time = Number(clamp(r.kf.time + delta, 0, duration).toFixed(2));
      touchedObj.add(r.targetKey);
    });
    touchedObj.forEach((tKey) => {
      if (objectTracks[tKey]) {
        objectTracks[tKey].keyframes = sortKeyframes(objectTracks[tKey].keyframes);
      }
    });
    if (touchedObj.size) renderObjectLane();
    persist();
    seekTo(Number((bounds.minTime + delta).toFixed(2)), { apply: true });
  });

  elInspEasing.addEventListener('change', () => {
    const records = getSelectedRecords();
    if (!records.length) return;
    const nextEasing = elInspEasing.value;
    records.forEach((rec) => {
      rec.kf.easing = nextEasing;
    });
    persist();
    applyTimelinePoseAt(currentTime, { includeCamera: true });
    if (records.length > 1) {
      onToast?.(`已统一 ${records.length} 个关键帧插值为 ${nextEasing}`);
    }
  });

  elInspJumpBtn.addEventListener('click', () => {
    const records = getSelectedRecords();
    if (records.length) seekTo(records[0].kf.time, { apply: true });
  });

  elInspUpdateBtn.addEventListener('click', () => {
    const records = getSelectedRecords();
    if (records.length !== 1) return;
    const rec = records[0];
    const obj = findObjectByTimelineKey(rec.targetKey) || getActiveTargetObject();
    if (!obj) return;
    rec.kf.pos = [obj.position.x, obj.position.y, obj.position.z];
    rec.kf.quat = [obj.quaternion.x, obj.quaternion.y, obj.quaternion.z, obj.quaternion.w];
    rec.kf.scale = [obj.scale.x, obj.scale.y, obj.scale.z];
    onToast?.('已用当前目标姿态更新该关键帧');
    persist();
  });

  elInspCopyBtn.addEventListener('click', copySelectedKeyframes);
  elInspPasteBtn.addEventListener('click', pasteKeyframesAtCurrent);
  elInspDeleteBtn.addEventListener('click', deleteSelectedKeyframes);

  /* ---------- 11. 对外 API ---------- */
  function loadModelTimeline(nextKey) {
    modelKey = nextKey || 'default';
    const saved = loadTimelineData(modelKey);
    duration = saved?.duration ?? 6;
    loop = saved?.loop ?? true;
    speed = saved?.speed ?? 1;
    objectTracks = saved?.objectTracks ?? {};
    storyboardLinkEnabled = saved?.storyboardLinkEnabled ?? false;
    linkedShotId = saved?.linkedShotId ?? '';
    activeShotId = linkedShotId;
    lastNotifiedShotId = '';
    currentTime = 0;
    selectedKfs = [];
    selectionAnchor = null;
    isPlaying = false;
    lastShotSig = '';
    lastCollapsedShotHtml = '';
    releasePausedAgents();
    refreshStoryboardShots({ force: true });
    renderAll();
  }

  function setModelScene(nextRoot, nextAnimations = [], nextKey = 'default') {
    disposeMainMixer();
    disposeAllPfMixers();
    modelRoot = nextRoot || null;
    modelAnimations = Array.isArray(nextAnimations) ? nextAnimations : [];
    selectedClipKey = '';
    lastClipSig = '';
    loadModelTimeline(nextKey);
    refreshClipsList();
  }

  function refreshSources() {
    refreshClipsList();
    refreshStoryboardShots();
    renderObjectLane();
    renderInspector();
  }

  function refreshTarget() {
    renderObjectLane();
    renderInspector();
  }

  function onPolyforkRemoved(removedRoot) {
    const instId = removedRoot?.userData?.polyforkInstanceId;
    if (instId && pfMixers.has(instId)) {
      disposePfMixer(instId);
    }
    refreshClipsList();
    renderObjectLane();
  }

  function isDrivingCamera() {
    return Boolean(
      isPlaying
      && storyboardLinkEnabled
      && getShotList().length > 0
    );
  }

  function update(dt) {
    if (!isPlaying) {
      return { drivingCamera: false };
    }
    currentTime += Math.max(0, dt) * speed;
    if (currentTime >= duration) {
      if (loop) {
        currentTime = currentTime % duration;
        lastNotifiedShotId = '';
      } else {
        currentTime = duration;
        applyTimelinePoseAt(currentTime, { includeCamera: true, notifyShot: true });
        isPlaying = false;
        releasePausedAgents();
        syncTransportUI();
        syncPlayheadUI(true);
        onPlaybackStateChange?.(false);
        return { drivingCamera: false };
      }
    }
    applyTimelinePoseAt(currentTime, { includeCamera: true, notifyShot: true });
    syncPlayheadUI(false);
    return { drivingCamera: isDrivingCamera() };
  }

  function togglePlay() {
    setPlaying(!isPlaying);
    return isPlaying;
  }

  function dispose() {
    disposeMainMixer();
    disposeAllPfMixers();
    releasePausedAgents();
    root.remove();
    document.body.classList.remove('timeline-open', 'timeline-collapsed');
    document.documentElement.style.setProperty('--timeline-h', '0px');
  }

  syncCollapsedLayout();
  renderAll();

  return {
    root,
    setModelScene,
    refreshSources,
    refreshTarget,
    refreshStoryboardShots,
    onPolyforkRemoved,
    update,
    seekTo,
    seekToShot,
    toggleSequencePreview,
    syncActiveShotHighlight,
    fitDurationToStoryboard,
    play: () => setPlaying(true),
    pause: () => setPlaying(false),
    stop: stopAndReset,
    togglePlay,
    isPlaying: () => isPlaying,
    isDrivingCamera,
    isCollapsed: () => collapsed,
    setCollapsed: (next) => {
      collapsed = Boolean(next);
      saveTimelineCollapsedPref(collapsed);
      syncCollapsedLayout();
    },
    addObjectKeyframeAtCurrent,
    applyObjectChoreoPreset,
    copySelectedKeyframes,
    pasteKeyframesAtCurrent,
    deleteSelectedKeyframes,
    selectAllKeyframes,
    clearKeyframeSelection,
    hasSelectedKeyframes: () => getSelectedRecords().length > 0,
    hasClipboard: () => keyframeClipboard.length > 0,
    isInteractingOrFocused: () => Boolean(
      lastInteracted
      || root.matches(':hover')
      || (document.activeElement && root.contains(document.activeElement))
    ),
    getState: () => ({
      modelKey,
      isPlaying,
      loop,
      speed,
      duration,
      currentTime,
      selectedClipKey,
      skeletalEnabled,
      storyboardLinkEnabled,
      storyboardBlendSec: 0,
      activeShotId,
      linkedShotId,
      selectedCount: getSelectedRecords().length,
      clipboardCount: keyframeClipboard.length,
      objectTrackKeys: Object.keys(objectTracks),
      clipCount: collectAvailableClips().length,
    }),
    dispose,
  };
}

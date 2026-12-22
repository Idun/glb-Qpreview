/* ============================================================
 * 分镜层（右侧传统分镜稿面板）
 * - 左栏：保存的机位缩略图、景别、运镜与镜头参数
 * - 右栏：镜头标题、画面内容/调度说明、关联物体与操作
 * - 打通：物体点选、快捷景别框取、图层/剖切同步、顺序预演、传统分镜稿 PNG 导出与本地持久化
 * ==========================================================*/
import { qingIconSvg } from './qingicon.js';
import { DOLL_JOINT_DEFS, DOLL_POSE_PRESETS } from './articulatedDoll.js';
import { GAIT_MODES } from './gaitCycle.js';
import { ALL_CAM_PRESETS, CAM_PICKER_GROUPS } from './cameraPresets.js';
import {
  CAMERA_MOVE_GROUPS,
  CAMERA_MOVE_OPTIONS,
  getCameraMoveInfo,
  getCameraMovePrompt,
  normalizeCameraMove,
} from './cameraMoves.js';
import { createCustomSelectTrigger, openCustomSelectMenu } from './customSelect.js';
import { PERSPECTIVE_MAP } from './perspectiveLibrary.js';
import { createPolyforkTab } from './polyforkTab.js';
import { createAiStoryboardPanel } from './aiStoryboardPanel.js';

export { CAMERA_MOVE_OPTIONS, CAMERA_MOVE_GROUPS, getCameraMovePrompt, normalizeCameraMove };

const STORAGE_PREFIX = 'glb_studio_storyboard_v1:';
const COLLAPSED_KEY = 'glb_studio_storyboard_collapsed';
const PROP_COLLAPSED_KEY = 'glb_studio_prop_form_collapsed';
const PAGE_SIZE = 4;

const COMMON_SHOT_GROUP = CAM_PICKER_GROUPS.find((g) => g.title === '常用景别与机位');
export const SHOT_SIZE_OPTIONS = COMMON_SHOT_GROUP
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

export const QUICK_SHOT_FRAMES = [
  { key: 'long_shot', label: '远景', shotSize: '远景' },
  { key: 'full_shot', label: '全景', shotSize: '全景' },
  { key: 'medium_shot', label: '中景', shotSize: '中景' },
  { key: 'close_shot', label: '近景', shotSize: '近景' },
  { key: 'closeup', label: '特写', shotSize: '特写' },
];

export const DURATION_OPTIONS = ['1.5s', '2.0s', '3.0s', '5.0s', '8.0s'];

export const PROP_STYLE_OPTIONS = [
  { key: 'mannequin', label: '简约雕塑人偶', desc: '流线雕塑躯干 · 适合建筑/空间尺度参考' },
  { key: 'robot', label: '关节机器人', desc: '双足双臂关节 · 适合调度走位与朝向参考' },
  { key: 'doll', label: '细腻多关节白模', desc: '高精细解剖球形关节白模 · 支持全身调姿' },
  { key: 'default', label: '默认方块人', desc: '简洁体块人偶 · 适合快速占位与景别测试' },
];

export const PROP_ROLE_OPTIONS = [
  { key: 'male', label: '男性' },
  { key: 'female', label: '女性' },
  { key: 'child', label: '儿童' },
];

export const PROP_HEIGHT_OPTIONS = [
  { key: 'standard', label: '标准身高' },
  { key: 'tall', label: '偏高' },
  { key: 'short', label: '偏矮' },
];

export const PROP_BUILD_OPTIONS = [
  { key: 'standard', label: '标准体型' },
  { key: 'heavy', label: '偏胖' },
  { key: 'slim', label: '偏瘦' },
];

export const PROP_COLOR_PALETTE = [
  { hex: '#4a6fa5', label: '晴岚蓝' },
  { hex: '#c85a48', label: '朱砂红' },
  { hex: '#3e8e6f', label: '松石绿' },
  { hex: '#cc8a36', label: '琥珀金' },
  { hex: '#7a56a6', label: '藤萝紫' },
  { hex: '#368a96', label: '湖水青' },
  { hex: '#d46a2c', label: '柿子橙' },
  { hex: '#b85680', label: '玫瑰粉' },
];

export const ROBOT_JOINT_DEFS = [
  {
    key: 'head',
    label: '头部',
    axes: [
      { axis: 'y', label: '左右转头', min: -75, max: 75 },
      { axis: 'x', label: '低头 / 抬头', min: -35, max: 45 },
    ],
  },
  {
    key: 'rightShoulder',
    label: '右肩',
    axes: [
      { axis: 'x', label: '前后摆臂', min: -70, max: 165 },
      { axis: 'z', label: '向外抬臂', min: -15, max: 145 },
    ],
  },
  {
    key: 'rightElbow',
    label: '右肘',
    axes: [
      { axis: 'x', label: '屈肘角度', min: 0, max: 145 },
    ],
  },
  {
    key: 'leftShoulder',
    label: '左肩',
    axes: [
      { axis: 'x', label: '前后摆臂', min: -70, max: 165 },
      { axis: 'z', label: '向外抬臂', min: -15, max: 145 },
    ],
  },
  {
    key: 'leftElbow',
    label: '左肘',
    axes: [
      { axis: 'x', label: '屈肘角度', min: 0, max: 145 },
    ],
  },
  {
    key: 'rightHip',
    label: '右髋（大腿）',
    axes: [
      { axis: 'x', label: '前抬 / 后伸', min: -55, max: 115 },
      { axis: 'z', label: '向外跨步', min: -15, max: 50 },
    ],
  },
  {
    key: 'rightKnee',
    label: '右膝（小腿）',
    axes: [
      { axis: 'x', label: '屈膝角度', min: 0, max: 140 },
    ],
  },
  {
    key: 'leftHip',
    label: '左髋（大腿）',
    axes: [
      { axis: 'x', label: '前抬 / 后伸', min: -55, max: 115 },
      { axis: 'z', label: '向外跨步', min: -15, max: 50 },
    ],
  },
  {
    key: 'leftKnee',
    label: '左膝（小腿）',
    axes: [
      { axis: 'x', label: '屈膝角度', min: 0, max: 140 },
    ],
  },
];

export const ROBOT_POSE_PRESETS = [
  { key: 'stand', label: '站立', pose: {} },
  {
    key: 'walk',
    label: '行走',
    pose: {
      head: { y: 6, x: 0 },
      leftHip: { x: 26, z: 0 },
      leftKnee: { x: 14 },
      rightHip: { x: -24, z: 0 },
      rightKnee: { x: 26 },
      leftShoulder: { x: -22, z: 6 },
      leftElbow: { x: 20 },
      rightShoulder: { x: 28, z: 6 },
      rightElbow: { x: 32 },
    },
  },
  {
    key: 'run',
    label: '奔跑',
    pose: {
      head: { y: 0, x: -10 },
      leftHip: { x: 62, z: 0 },
      leftKnee: { x: 76 },
      rightHip: { x: -40, z: 0 },
      rightKnee: { x: 66 },
      leftShoulder: { x: -46, z: 8 },
      leftElbow: { x: 96 },
      rightShoulder: { x: 60, z: 8 },
      rightElbow: { x: 104 },
    },
  },
  {
    key: 'think',
    label: '思考',
    pose: {
      head: { y: -10, x: 14 },
      rightShoulder: { x: 64, z: -15 },
      rightElbow: { x: 126 },
      leftShoulder: { x: 34, z: -18 },
      leftElbow: { x: 84 },
      leftHip: { x: 6, z: 4 },
      rightHip: { x: -6, z: 6 },
      rightKnee: { x: 10 },
    },
  },
  {
    key: 'sit',
    label: '坐姿',
    pose: {
      head: { y: 0, x: 6 },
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
      head: { y: 0, x: -14 },
      leftHip: { x: 72, z: 12 },
      leftKnee: { x: 112 },
      rightHip: { x: 72, z: 12 },
      rightKnee: { x: 112 },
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
      head: { y: -12, x: -8 },
      rightShoulder: { x: 28, z: 128 },
      rightElbow: { x: 75 },
      leftShoulder: { x: -8, z: 10 },
      leftElbow: { x: 18 },
      leftHip: { x: 0, z: 4 },
      rightHip: { x: 0, z: 4 },
    },
  },
  {
    key: 'akimbo',
    label: '叉腰',
    pose: {
      head: { y: 0, x: -6 },
      leftShoulder: { x: -12, z: 48 },
      leftElbow: { x: 82 },
      rightShoulder: { x: -12, z: 48 },
      rightElbow: { x: 82 },
      leftHip: { x: 0, z: 7 },
      rightHip: { x: 0, z: 7 },
    },
  },
  {
    key: 'point',
    label: '指引',
    pose: {
      head: { y: -15, x: -4 },
      rightShoulder: { x: 88, z: 8 },
      rightElbow: { x: 10 },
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
      head: { y: -8, x: -2 },
      leftShoulder: { x: 38, z: -20 },
      leftElbow: { x: 92 },
      rightShoulder: { x: 44, z: -20 },
      rightElbow: { x: 94 },
      leftHip: { x: 4, z: 6 },
      rightHip: { x: -4, z: 8 },
    },
  },
  {
    key: 'salute',
    label: '敬礼',
    pose: {
      head: { y: 0, x: -4 },
      rightShoulder: { x: 42, z: 80 },
      rightElbow: { x: 122 },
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
      head: { y: -12, x: 8 },
      rightShoulder: { x: 10, z: 54 },
      rightElbow: { x: 28 },
      leftShoulder: { x: 18, z: 98 },
      leftElbow: { x: 102 },
      rightHip: { x: -4, z: 22 },
      rightKnee: { x: 8 },
      leftHip: { x: 14, z: -6 },
      leftKnee: { x: 16 },
    },
  },
];

function formatPropDescriptor(role = 'male', height = 'standard', build = 'standard') {
  const roleMap = { male: '男性', female: '女性', child: '儿童' };
  const roleText = roleMap[role] || '男性';
  if (height === 'standard' && build === 'standard') {
    return `标准${roleText}`;
  }
  const hMap = { tall: '偏高', short: '偏矮', standard: '' };
  const bMap = { heavy: '偏胖', slim: '偏瘦', standard: '' };
  return `${hMap[height] || ''}${bMap[build] || ''}${roleText}`;
}

function tintHex(hex, ratioToWhite = 0.4) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return '#6f8ab5';
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  const mix = (c) => Math.round(c + (242 - c) * ratioToWhite);
  return `#${[mix(r), mix(g), mix(b)].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

function shadeHex(hex, factor = 0.48) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
  if (!m) return '#253652';
  const n = parseInt(m[1], 16);
  const r = Math.round(((n >> 16) & 255) * factor);
  const g = Math.round(((n >> 8) & 255) * factor);
  const b = Math.round((n & 255) * factor);
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

function propStyleSvg(style, { color = '#4a6fa5', role = 'male', height = 'standard', build = 'standard' } = {}) {
  const main = color || '#4a6fa5';
  const light = tintHex(main, 0.46);
  const dark = shadeHex(main, 0.45);
  const wMul = build === 'heavy' ? 1.24 : (build === 'slim' ? 0.8 : (role === 'female' ? 0.88 : 1));
  const hMul = (role === 'child' ? 0.78 : (role === 'female' ? 0.94 : 1)) * (height === 'tall' ? 1.07 : (height === 'short' ? 0.91 : 1));
  const headMul = role === 'child' ? 1.18 : 1;
  const transformAttr = `transform="translate(20 35) scale(${wMul.toFixed(2)} ${hMul.toFixed(2)}) translate(-20 -35)"`;

  if (style === 'robot') {
    const headY = 8.5 + (1 - headMul) * 2;
    return `<svg viewBox="0 0 40 40" fill="none" aria-hidden="true">
      <ellipse cx="20" cy="35" rx="9" ry="2.2" fill="rgba(255,131,38,0.22)"/>
      <g ${transformAttr}>
        <circle cx="20" cy="${headY}" r="${(4.1 * headMul).toFixed(2)}" fill="#eceef4" stroke="${light}" stroke-width="1.2"/>
        <rect x="17" y="${headY - 1}" width="6" height="2" rx="1" fill="${dark}"/>
        <rect x="14.5" y="13.5" width="11" height="11" rx="2.4" fill="${main}"/>
        <rect x="17" y="15.5" width="6" height="2.4" rx="0.8" fill="${dark}"/>
        <rect x="10.2" y="14" width="3.2" height="9.5" rx="1.5" fill="${light}"/>
        <rect x="26.6" y="14" width="3.2" height="9.5" rx="1.5" fill="${light}"/>
        <rect x="15" y="25" width="3.8" height="9.2" rx="1.5" fill="${light}"/>
        <rect x="21.2" y="25" width="3.8" height="9.2" rx="1.5" fill="${light}"/>
      </g>
    </svg>`;
  }
  if (style === 'doll') {
    const shell = main;
    const shellHi = tintHex(shell, 0.38);
    const shellShade = shadeHex(shell, 0.76);
    const headY = 7.6 + (1 - headMul) * 1.8;
    return `<svg viewBox="0 0 40 40" fill="none" aria-hidden="true">
      <ellipse cx="20" cy="35.6" rx="9" ry="2.1" fill="rgba(255,131,38,0.22)"/>
      <g ${transformAttr}>
        <ellipse cx="20" cy="${headY}" rx="${(3.2 * headMul).toFixed(2)}" ry="${(4.0 * headMul).toFixed(2)}" fill="${shellHi}" stroke="${shellShade}" stroke-width="0.6"/>
        <circle cx="20" cy="12.2" r="1.15" fill="#32353b"/>
        <path d="M15.2 14.5c0-1.2 2.1-1.9 4.8-1.9s4.8.7 4.8 1.9l-.8 4.4c-.3.9-1.7 1.4-4 1.4s-3.7-.5-4-1.4l-.8-4.4z" fill="${shell}"/>
        <path d="M16.7 20.4h6.6l-.5 3.1h-5.6l-.5-3.1z" fill="${shellShade}"/>
        <path d="M15.8 24.1h8.4l-.9 3.6c-.8.7-5.8.7-6.6 0l-.9-3.6z" fill="${shell}"/>
        <circle cx="14.2" cy="14.8" r="1.2" fill="#32353b"/>
        <circle cx="25.8" cy="14.8" r="1.2" fill="#32353b"/>
        <path d="M13.3 15.6l-1.9 4.4 1.3.7 1.8-4.2z" fill="${shell}"/>
        <path d="M26.7 15.6l1.9 4.4-1.3.7-1.8-4.2z" fill="${shell}"/>
        <circle cx="11.8" cy="20.4" r="1.0" fill="#32353b"/>
        <circle cx="28.2" cy="20.4" r="1.0" fill="#32353b"/>
        <path d="M11.2 21.1l-1.3 3.9 1.1.5 1.4-3.8z" fill="${shellHi}"/>
        <path d="M28.8 21.1l1.3 3.9-1.1.5-1.4-3.8z" fill="${shellHi}"/>
        <circle cx="16.8" cy="26.9" r="1.35" fill="#32353b"/>
        <circle cx="23.2" cy="26.9" r="1.35" fill="#32353b"/>
        <path d="M15.7 27.6l-.7 3.6 2.1.2.6-3.7z" fill="${shell}"/>
        <path d="M24.3 27.6l.7 3.6-2.1.2-.6-3.7z" fill="${shell}"/>
        <circle cx="15.9" cy="31.5" r="0.95" fill="#32353b"/>
        <circle cx="24.1" cy="31.5" r="0.95" fill="#32353b"/>
        <path d="M15.1 32.1l-.5 3.1 2.0.1.3-3.1z" fill="${shellHi}"/>
        <path d="M24.9 32.1l.5 3.1-2.0.1-.3-3.1z" fill="${shellHi}"/>
      </g>
    </svg>`;
  }
  if (style === 'default') {
    return `<svg viewBox="0 0 40 40" fill="none" aria-hidden="true">
      <ellipse cx="20" cy="35" rx="8.5" ry="2.2" fill="rgba(255,131,38,0.22)"/>
      <g ${transformAttr}>
        <circle cx="20" cy="9" r="${(4.1 * headMul).toFixed(2)}" fill="#e8c9a8"/>
        <rect x="15" y="14" width="10" height="20.5" rx="1.5" fill="${main}"/>
      </g>
    </svg>`;
  }
  const waistX = role === 'female' ? 2.4 : (build === 'heavy' ? 0.4 : 1.4);
  const pathD = `M${(14.2).toFixed(1)} 17.6c0-2.4 2.5-3.9 5.8-3.9s5.8 1.5 5.8 3.9c0 2.6-${waistX.toFixed(1)} 4.8-2 7.5-.7 2.4-.8 5.9-1.2 9.1h-5.2c-.4-3.2-.5-6.7-1.2-9.1-.8-2.7-${(waistX > 1.8 ? 2.0 : 1.6).toFixed(1)}-4.9-2-7.5z`;
  return `<svg viewBox="0 0 40 40" fill="none" aria-hidden="true">
    <ellipse cx="20" cy="35" rx="8.5" ry="2.2" fill="rgba(255,131,38,0.22)"/>
    <g ${transformAttr}>
      <ellipse cx="20" cy="8.8" rx="${(3.6 * headMul).toFixed(2)}" ry="${(4.5 * headMul).toFixed(2)}" fill="${light}"/>
      <circle cx="18.7" cy="8.7" r="0.65" fill="#1e222a"/>
      <circle cx="21.3" cy="8.7" r="0.65" fill="#1e222a"/>
      <path d="${pathD}" fill="${main}"/>
    </g>
  </svg>`;
}

function readCollapsedPref() {
  try {
    return localStorage.getItem(COLLAPSED_KEY) === '1';
  } catch {
    return false;
  }
}

function writeCollapsedPref(collapsed) {
  try {
    localStorage.setItem(COLLAPSED_KEY, collapsed ? '1' : '0');
  } catch {
    // 忽略存储受限场景
  }
}

function readPropCollapsedPref() {
  try {
    return localStorage.getItem(PROP_COLLAPSED_KEY) === '1';
  } catch {
    return false;
  }
}

function writePropCollapsedPref(propCollapsed) {
  try {
    localStorage.setItem(PROP_COLLAPSED_KEY, propCollapsed ? '1' : '0');
  } catch {
    // 忽略存储受限场景
  }
}

function padIndex(idx) {
  return String(idx + 1).padStart(2, '0');
}

function formatDateTime(ts = Date.now()) {
  const d = new Date(ts);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function parseDurationMs(durStr) {
  const sec = parseFloat(String(durStr || '3.0s'));
  if (!Number.isFinite(sec) || sec <= 0) return 3000;
  return Math.max(800, Math.min(15000, Math.round(sec * 1000)));
}

function wrapTextLines(ctx, text, maxWidth) {
  const raw = String(text || '').trim();
  if (!raw) return ['（暂无内容说明）'];
  const paragraphs = raw.split(/\r?\n/);
  const lines = [];
  for (const para of paragraphs) {
    if (!para) {
      lines.push('');
      continue;
    }
    let line = '';
    for (const ch of para) {
      const test = line + ch;
      if (ctx.measureText(test).width > maxWidth && line) {
        lines.push(line);
        line = ch;
      } else {
        line = test;
      }
    }
    if (line) lines.push(line);
  }
  return lines.length ? lines : ['（暂无内容说明）'];
}

function fitCanvasText(ctx, text, maxWidth) {
  const raw = String(text || '');
  if (!raw || maxWidth <= 0 || ctx.measureText(raw).width <= maxWidth) return raw;
  let end = raw.length;
  while (end > 1 && ctx.measureText(`${raw.slice(0, end)}…`).width > maxWidth) {
    end -= 1;
  }
  return end > 0 ? `${raw.slice(0, end)}…` : raw;
}

function getShotPerspectiveMeta(shot) {
  const cam = shot?.camera;
  const projId = cam?.perspProjId;
  if (!projId || projId === 'none') return null;
  const def = PERSPECTIVE_MAP[projId];
  const name = cam.perspProjName || def?.name || '';
  if (!name) return null;
  const cat = def?.cat || '';
  const fovNum = Number(cam.perspFovOverride);
  const fovLabel = Number.isFinite(fovNum) && fovNum > 0 ? `${Math.round(fovNum)}°` : '';
  const shortText = fovLabel ? `${name} · ${fovLabel}` : name;
  const detailText = [name, cat, fovLabel ? `扩展视角 ${fovLabel}` : ''].filter(Boolean).join(' · ');
  return { projId, name, cat, fovLabel, shortText, detailText };
}

export function createStoryboardPanel(options) {
  const {
    container = document.getElementById('app') || document.body,
    getContext,
    onFrameShotSize,
    onApplyShot,
    onChangeShotSize,
    onChangeShotMove,
    onSelectSubjectByName,
    onStopPlayback,
    onPreviewPropDrag,
    onDropProp,
    onCancelPropDrag,
    onClearProps,
    onRemoveSelectedProp,
    onSelectPlacedProp,
    onSetTransformMode,
    onSnapSelectedPropToGround,
    onApplyRobotPosePreset,
    onSetRobotJoint,
    onResetRobotPose,
    onSetPropGait,
    onTogglePropGaitPlay,
    onBakePropGaitPose,
    onPoseEditorStateChange,
    onPolyforkPreviewDrag,
    onPolyforkDropAsset,
    onPolyforkCancelDrag,
    getPolyforkPlacedAssets,
    onPolyforkSelectPlaced,
    onPolyforkAdaptPlaced,
    onPolyforkSnapPlaced,
    onPolyforkRemovePlaced,
    onPolyforkClearPlaced,
    onPolyforkResetTransform,
    onPolyforkChangeTransform,
    onPolyforkTransformStart,
    onPolyforkTransformCommit,
    getTransformMode,
    onRequestPreviewToggle,
    onShotsMutated,
    onShotSelected,
    onExportAnimationMp4,
    onToast,
  } = options;

  let modelKey = 'default';
  let shots = [];
  let activeShotId = null;
  let currentPage = 0;
  let draggingShotId = null;
  let propStyle = PROP_STYLE_OPTIONS[0].key;
  let propRole = 'male';
  let propHeight = 'standard';
  let propBuild = 'standard';
  let propColor = null; // null 表示未指定特定颜色，拖入时自动与前面的模型区分颜色
  let nextAutoColor = PROP_COLOR_PALETTE[0].hex;
  let propCollapsed = readPropCollapsedPref();
  let poseEditorOpen = false;
  let activeJointKey = 'rightShoulder';
  let activePoseStyle = '';
  let syncLayers = true;
  let collapsed = readCollapsedPref();
  let isPlaying = false;
  let playTimer = 0;
  let playIndex = 0;
  let exportBlob = null;
  let exportUrl = '';
  let exportVideoBlob = null;
  let exportVideoUrl = '';
  let exportVideoExt = 'mp4';
  let exportAbortCtrl = null;
  let exportScope = 'all';
  let exportMode = 'sheet'; // 'sheet'（默认：导出分镜图） | 'storyboard'（导出故事版） | 'video'（导出动画序列）
  let activeDragCleanup = null;
  let activeTab = 'shots'; // 'shots' | 'props' | 'polyfork'
  let panelMode = 'storyboard'; // 'storyboard' | 'ai'

  /* ---------- 1. 构建右侧分镜层面板 DOM ---------- */
  const panel = document.createElement('aside');
  panel.id = 'storyboardPanel';
  panel.className = 'storyboard-panel';
  panel.setAttribute('aria-label', '分镜层');
  panel.innerHTML = `
    <div class="panel-header sb-panel-header">
      <button type="button" class="sb-header-left sb-header-switch is-active" id="sbBackToShotsBtn" title="切回分镜稿面板" aria-pressed="true">
        <span class="panel-title">分镜层</span>
        <span class="sb-header-sep" aria-hidden="true">·</span>
        <span class="sb-count-text" id="sbCountTag">0 镜</span>
      </button>
      <button type="button" class="sb-ai-switch-btn" id="sbOpenAiBtn" title="切换到 AI 分镜对话面板" aria-pressed="false">
        <span class="qi">${qingIconSvg('sparkles')}</span>
        <span>AI分镜</span>
      </button>
    </div>

    <div class="sb-view-stage" id="sbViewStage">
    <div class="sb-view-layer sb-view-main" id="sbMainView" aria-hidden="false">
    <div class="sb-tabs" role="tablist" aria-label="分镜层标签页">
      <button type="button" class="sb-tab-btn is-active" data-sb-tab="shots" role="tab" aria-selected="true">分镜稿</button>
      <button type="button" class="sb-tab-btn" data-sb-tab="props" role="tab" aria-selected="false">
        <span>单人模型</span>
        <span class="sb-tab-count hidden" id="sbPropTabCount"></span>
      </button>
      <button type="button" class="sb-tab-btn" data-sb-tab="polyfork" role="tab" aria-selected="false">
        <span>在线模型</span>
        <span class="sb-tab-count hidden" id="sbPolyforkCount"></span>
      </button>
    </div>

    <div class="sb-tab-pane" id="sbShotsPane" role="tabpanel" aria-label="分镜稿">
    <div class="sb-toolbar">
      <div class="sb-focus-bar">
        <span class="sb-focus-subject" id="sbFocusSubject">焦点: 整场景</span>
        <span class="sb-focus-lens" id="sbFocusLens">24mm · 全景</span>
      </div>

      <div class="sb-shotsize-row">
        <span class="sb-shotsize-label">定景别</span>
        <div class="sb-shotsize-chips" id="sbQuickFraming"></div>
      </div>

      <div class="sb-record-row">
        <button type="button" class="btn primary sb-add-btn" id="sbAddBtn">
          <span class="qi">${qingIconSvg('plus')}</span>
          <span>记下当前分镜</span>
        </button>
        <button type="button" class="btn sb-play-btn" id="sbPlayBtn" title="按分镜顺序自动预演">
          <span class="qi">${qingIconSvg('play')}</span>
          <span>预演</span>
        </button>
      </div>

      <label class="check sb-sync-chk">
        <input type="checkbox" id="sbSyncLayers" checked />
        <span>定位分镜时同步图层与剖切状态</span>
      </label>
    </div>

    <div class="sb-sheet-head" aria-hidden="true">
      <div class="sb-head-left">机位 / 景别</div>
      <div class="sb-head-right">画面内容 / 说明</div>
    </div>

    <div class="sb-list" id="sbList"></div>

    <div class="sb-pagination" id="sbPagination" aria-label="分镜分页">
      <button type="button" class="btn ghost sb-page-nav" id="sbPrevPageBtn" title="上一页">
        <span class="qi">${qingIconSvg('chevron-left-s')}</span>
        <span>上一页</span>
      </button>
      <div class="sb-page-nums" id="sbPageNums" role="navigation" aria-label="分镜页码"></div>
      <button type="button" class="btn ghost sb-page-nav" id="sbNextPageBtn" title="下一页">
        <span>下一页</span>
        <span class="qi">${qingIconSvg('chevron-right-s')}</span>
      </button>
    </div>

    <div class="sb-footer">
      <div class="sb-footer-export-row">
        <select id="sbExportModeSel" class="sb-export-mode-sel" aria-label="导出样式" title="选择导出分镜图、故事版或动画序列 MP4">
          <option value="sheet">导出分镜图</option>
          <option value="storyboard">导出故事版</option>
          <option value="video">导出动画序列</option>
        </select>
        <button type="button" class="btn primary sb-export-btn" id="sbExportBtn" title="生成传统双栏分镜稿长图预览与下载">
          <span class="qi">${qingIconSvg('download')}</span>
          <span id="sbExportBtnLabel">预览导出</span>
        </button>
      </div>
      <div class="sb-footer-ops-row">
        <button type="button" class="btn ghost sb-json-btn" id="sbExportJsonBtn" title="一键导出所有模型已保存的分镜 JSON 配置文件">导出配置</button>
        <button type="button" class="btn ghost sb-json-btn" id="sbImportJsonBtn" title="导入分镜 JSON 配置文件">导入</button>
        <button type="button" class="btn ghost sb-clear-btn" id="sbClearBtn" title="清空当前模型分镜">清空</button>
      </div>
    </div>
    </div>

    <div class="sb-tab-pane sb-prop-pane hidden" id="sbPropsPane" role="tabpanel" aria-label="单人模型">
      <div class="sb-prop-pane-inner">
        <div class="sb-prop-box" id="sbPropBox">
          <div class="sb-prop-head">
            <div class="sb-prop-title-wrap">
              <span class="sb-prop-title" id="sbPropTitle">单人模型</span>
              <span class="sb-prop-count hidden" id="sbPropCount"></span>
            </div>
            <div class="sb-prop-head-tools">
              <select id="sbPropStyle" class="sb-prop-style" title="选择可拖入场景的单个人物样式">
                ${PROP_STYLE_OPTIONS.map((item) => `<option value="${item.key}">${item.label}</option>`).join('')}
              </select>
              <button type="button" class="sb-act-btn is-danger hidden" id="sbPropClearBtn" title="清空已放入的人物模型">
                ${qingIconSvg('trash')}
              </button>
            </div>
          </div>

          <div class="sb-prop-body" id="sbPropBody">
            <div class="sb-prop-traits">
              <select id="sbPropRole" class="sb-prop-trait" title="选择男女或儿童（默认男性）">
                ${PROP_ROLE_OPTIONS.map((item) => `<option value="${item.key}">${item.label}</option>`).join('')}
              </select>
              <select id="sbPropHeight" class="sb-prop-trait" title="选择人物高矮">
                ${PROP_HEIGHT_OPTIONS.map((item) => `<option value="${item.key}">${item.label}</option>`).join('')}
              </select>
              <select id="sbPropBuild" class="sb-prop-trait" title="选择人物胖瘦">
                ${PROP_BUILD_OPTIONS.map((item) => `<option value="${item.key}">${item.label}</option>`).join('')}
              </select>
            </div>

            <div class="sb-prop-palette-row" role="group" aria-label="人物模型颜色调色盘">
              <span class="sb-prop-palette-label">配色</span>
              <div class="sb-prop-swatches" id="sbPropSwatches">
                <button type="button" class="sb-swatch-auto is-active" id="sbPropColorAuto" title="自动配色（未指定特定颜色时，每次拖入自动与前面的模型区分颜色）">自动</button>
                ${PROP_COLOR_PALETTE.map((c) => `
                  <button type="button" class="sb-color-swatch" data-color="${c.hex}" title="${c.label} (${c.hex})" style="background:${c.hex}" aria-label="${c.label}"></button>
                `).join('')}
                <label class="sb-swatch-custom" id="sbPropCustomWrap" title="打开调色盘自选任意颜色">
                  <span class="sb-swatch-custom-dot" id="sbPropCustomDot"></span>
                  <input type="color" id="sbPropColorPicker" value="#ff8326" aria-label="自选人物模型颜色" />
                </label>
              </div>
            </div>

            <div class="sb-prop-card" id="sbPropCard" role="button" tabindex="0" title="按住拖入左侧 3D 场景松开即可摆放位置（或点击快速放入）">
              <div class="sb-prop-thumb" id="sbPropThumb">${propStyleSvg(PROP_STYLE_OPTIONS[0].key)}</div>
              <div class="sb-prop-meta">
                <div class="sb-prop-name" id="sbPropName">${PROP_STYLE_OPTIONS[0].label} · 标准男性</div>
                <div class="sb-prop-hint" id="sbPropHint">按住拖入场景 · 自动区分配色</div>
              </div>
              <span class="qi sb-prop-grip" aria-hidden="true">${qingIconSvg('grip')}</span>
            </div>

            <div class="sb-prop-placed-section" id="sbPropPlacedSection">
              <div class="sb-prop-placed-head">
                <span class="sb-prop-placed-title" id="sbPropPlacedTitle">场景中的单人模型</span>
                <span class="sb-prop-placed-hint">点选定位场景模型</span>
              </div>
              <div class="sb-prop-placed-list" id="sbPropPlacedList" role="listbox" aria-label="场景中的单人模型列表">
                <div class="sb-prop-placed-empty">当前场景暂无单人模型，可拖动上方卡片放入</div>
              </div>
            </div>

            <div class="sb-prop-selected-bar hidden" id="sbPropSelectedBar">
              <div class="sb-prop-selected-top">
                <span class="sb-prop-selected-name" id="sbPropSelectedName"></span>
                <div class="sb-prop-selected-acts">
                  <button type="button" class="sb-prop-mini-btn hidden" id="sbPropPoseBtn" title="调整关节机器人四肢与头部姿势">调姿势</button>
                  <button type="button" class="sb-prop-mini-btn" id="sbPropSnapBtn" title="吸附到地平线地面">落地</button>
                  <button type="button" class="sb-prop-mini-btn" id="sbPropMoveBtn" title="移动选中人物 (G)">移动</button>
                  <button type="button" class="sb-prop-mini-btn" id="sbPropRotBtn" title="旋转朝向 (R)">旋转</button>
                  <button type="button" class="sb-prop-mini-btn is-danger" id="sbPropDelBtn" title="删除选中人物 (Delete)">删除</button>
                </div>
              </div>

              <div class="sb-pose-panel hidden" id="sbPosePanel">
                <div class="sb-pose-presets" id="sbPosePresets">
                  ${ROBOT_POSE_PRESETS.map((p) => `<button type="button" class="sb-pose-preset-btn" data-pose-key="${p.key}">${p.label}</button>`).join('')}
                </div>
                <div class="sb-pose-joint-row">
                  <span class="sb-pose-joint-lbl">关节</span>
                  <select id="sbPoseJointSelect" class="sb-pose-joint-select" title="选择要调整的模型关节（也可直接点击 3D 肢体）">
                    ${ROBOT_JOINT_DEFS.map((j) => `<option value="${j.key}">${j.label}</option>`).join('')}
                  </select>
                  <button type="button" class="sb-pose-preset-btn is-reset" id="sbPoseResetBtn" title="重置所有关节到默认站立姿势">重置</button>
                </div>
                <label class="sb-pose-slider-row" id="sbPoseAxisRow1">
                  <span class="sb-pose-axis-lbl" id="sbPoseAxisLbl1">角度</span>
                  <input type="range" id="sbPoseAxis1" min="-165" max="165" step="1" value="0" />
                  <output id="sbPoseAxisOut1">0°</output>
                </label>
                <label class="sb-pose-slider-row hidden" id="sbPoseAxisRow2">
                  <span class="sb-pose-axis-lbl" id="sbPoseAxisLbl2">外展</span>
                  <input type="range" id="sbPoseAxis2" min="-45" max="145" step="1" value="0" />
                  <output id="sbPoseAxisOut2">0°</output>
                </label>
                <label class="sb-pose-slider-row hidden" id="sbPoseAxisRow3">
                  <span class="sb-pose-axis-lbl" id="sbPoseAxisLbl3">旋转</span>
                  <input type="range" id="sbPoseAxis3" min="-90" max="90" step="1" value="0" />
                  <output id="sbPoseAxisOut3">0°</output>
                </label>

                <div class="sb-gait-section" id="sbGaitSection">
                  <div class="sb-gait-head">
                    <span class="sb-gait-title">步态骨骼循环</span>
                    <div class="sb-gait-acts">
                      <button type="button" class="sb-pose-preset-btn hidden" id="sbGaitPlayBtn" title="暂停或继续当前步态循环">暂停</button>
                      <button type="button" class="sb-pose-preset-btn is-reset hidden" id="sbGaitBakeBtn" title="将当前瞬时步态定格为可编辑静态姿态">定格</button>
                    </div>
                  </div>
                  <div class="sb-gait-modes" id="sbGaitModes">
                    ${GAIT_MODES.map((m) => `<button type="button" class="sb-pose-preset-btn" data-gait-mode="${m.key}">${m.label}</button>`).join('')}
                  </div>
                  <div class="sb-gait-params hidden" id="sbGaitParams">
                    <label class="sb-pose-slider-row">
                      <span class="sb-pose-axis-lbl">步频</span>
                      <input type="range" id="sbGaitSpeed" min="0.3" max="2.4" step="0.05" value="1.0" />
                      <output id="sbGaitSpeedOut">1.0x</output>
                    </label>
                    <label class="sb-pose-slider-row">
                      <span class="sb-pose-axis-lbl">摆幅</span>
                      <input type="range" id="sbGaitAmp" min="0.3" max="1.5" step="0.05" value="1.0" />
                      <output id="sbGaitAmpOut">1.0</output>
                    </label>
                    <label class="sb-pose-slider-row">
                      <span class="sb-pose-axis-lbl">相位</span>
                      <input type="range" id="sbGaitPhase" min="0" max="1" step="0.02" value="0" />
                      <output id="sbGaitPhaseOut">0%</output>
                    </label>
                    <label class="sb-gait-sync-row">
                      <input type="checkbox" id="sbGaitSyncTimeline" />
                      <span>同步底部动画时间轴</span>
                    </label>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
    </div>
    </div>
  `;

  const toggleBtn = document.createElement('button');
  toggleBtn.type = 'button';
  toggleBtn.id = 'btnToggleStoryboard';
  toggleBtn.className = 'btn ghost icon-only storyboard-toggle-btn';
  toggleBtn.title = '收起/展开分镜层 (Y)';
  toggleBtn.setAttribute('aria-label', '收起/展开分镜层 (Y)');
  toggleBtn.innerHTML = `<span class="qi">${qingIconSvg(collapsed ? 'sidebar-right-open' : 'sidebar-right-close')}</span>`;

  const importInput = document.createElement('input');
  importInput.type = 'file';
  importInput.accept = '.json,application/json';
  importInput.hidden = true;

  const exportOverlay = document.createElement('div');
  exportOverlay.id = 'storyboardExportOverlay';
  exportOverlay.className = 'overlay hidden';
  exportOverlay.setAttribute('role', 'dialog');
  exportOverlay.setAttribute('aria-modal', 'true');
  exportOverlay.setAttribute('aria-label', '传统分镜稿导出预览');
  exportOverlay.innerHTML = `
    <div class="shot-grid-modal sb-export-modal">
      <div class="shot-grid-head">
        <div class="shot-grid-title-wrap">
          <h2 id="sbExportTitle">分镜稿导出预览</h2>
          <span class="shot-grid-meta" id="sbExportMeta">—</span>
        </div>
        <div class="shot-grid-actions">
          <div class="tb-seg sb-export-mode" id="sbExportModeGroup" role="group" aria-label="导出样式">
            <button type="button" class="tb-btn on" data-export-mode="sheet">导出分镜图</button>
            <button type="button" class="tb-btn" data-export-mode="storyboard">导出故事版</button>
            <button type="button" class="tb-btn" data-export-mode="video">导出动画序列</button>
          </div>
          <div class="tb-seg sb-export-scope hidden" id="sbExportScopeGroup" role="group" aria-label="导出范围">
            <button type="button" class="tb-btn on" data-scope="all">全部页</button>
            <button type="button" class="tb-btn" data-scope="page" id="sbExportPageScopeBtn">仅当前页</button>
          </div>
          <button type="button" class="btn ghost icon-only" id="sbCloseExportTop" title="关闭 (Esc)">
            <span class="qi">${qingIconSvg('close')}</span>
          </button>
        </div>
      </div>
      <div class="shot-grid-stage sb-export-stage" id="sbExportStage">
        <img id="sbExportPreviewImg" alt="分镜稿导出预览图" />
        <video id="sbExportPreviewVideo" class="sb-export-video hidden" controls loop playsinline></video>
        <div class="sb-export-progress hidden" id="sbExportProgress" role="status" aria-live="polite">
          <div class="sb-export-progress-title" id="sbExportProgressTitle">正在渲染动画序列...</div>
          <div class="sb-export-progress-bar"><div class="sb-export-progress-fill" id="sbExportProgressFill"></div></div>
          <div class="sb-export-progress-meta" id="sbExportProgressMeta">0%</div>
          <button type="button" class="btn ghost sb-export-cancel-btn" id="sbExportCancelBtn">取消导出</button>
        </div>
      </div>
      <div class="shot-grid-foot">
        <span class="hint sb-export-hint" id="sbExportHint">传统双栏分镜稿排版（每页 4 镜）：左栏含镜号、画面帧、景别、运镜与焦段；右栏含标题、内容说明与对象标记。</span>
        <div class="shot-grid-actions">
          <button type="button" class="btn primary" id="sbDownloadExportBtn">下载 PNG</button>
          <button type="button" class="btn ghost" id="sbCloseExportBtn">关闭</button>
        </div>
      </div>
    </div>
  `;

  container.append(panel, toggleBtn, importInput, exportOverlay);

  const elViewStage = panel.querySelector('#sbViewStage');
  const elMainView = panel.querySelector('#sbMainView');
  const elBackToShotsBtn = panel.querySelector('#sbBackToShotsBtn');
  const elOpenAiBtn = panel.querySelector('#sbOpenAiBtn');
  const elTabsBar = panel.querySelector('.sb-tabs');
  const elShotsPane = panel.querySelector('#sbShotsPane');
  const elPropsPane = panel.querySelector('#sbPropsPane');
  const elPropTabCount = panel.querySelector('#sbPropTabCount');
  const elPolyforkTabCount = panel.querySelector('#sbPolyforkCount');

  const polyforkTab = createPolyforkTab({
    onPreviewDrag: onPolyforkPreviewDrag,
    onDropAsset: onPolyforkDropAsset,
    onCancelDrag: onPolyforkCancelDrag,
    getPlacedAssets: getPolyforkPlacedAssets,
    onSelectPlaced: onPolyforkSelectPlaced,
    onAdaptPlaced: onPolyforkAdaptPlaced,
    onSnapPlaced: onPolyforkSnapPlaced,
    onRemovePlaced: onPolyforkRemovePlaced,
    onClearPlaced: onPolyforkClearPlaced,
    onResetTransform: onPolyforkResetTransform,
    onChangeTransform: onPolyforkChangeTransform,
    onTransformStart: onPolyforkTransformStart,
    onTransformCommit: onPolyforkTransformCommit,
    onSetTransformMode,
    getTransformMode: getTransformMode || (() => getContext?.()?.transformMode || 'select'),
    onToast,
  });
  elMainView.appendChild(polyforkTab.root);

  const storyboardActionApi = {
    getShots: () => shots,
    activateShot,
    addShotFromSnapshot(shotData, { silent = false } = {}) {
      if (!shotData || typeof shotData !== 'object') return null;
      stopPlayback();
      shots.push(shotData);
      activeShotId = shotData.id;
      currentPage = Math.max(0, Math.ceil(shots.length / PAGE_SIZE) - 1);
      saveShots();
      renderList();
      refreshContextStrip();
      if (!silent) {
        onToast?.(`已新增分镜 ${padIndex(shots.length - 1)}（${shotData.shotSize}）`);
      }
      return shotData;
    },
    updateShotByRef(ref, patch = {}) {
      const idx = typeof ref === 'number' || /^\d+$/.test(String(ref || ''))
        ? Number(ref) - 1
        : shots.findIndex((s) => s.id === ref);
      if (idx < 0 || idx >= shots.length) return null;
      const target = shots[idx];
      Object.assign(target, patch);
      activeShotId = target.id;
      const targetPage = Math.floor(idx / PAGE_SIZE);
      if (targetPage !== currentPage) {
        currentPage = targetPage;
        renderList();
      } else {
        updateShotRowUI(target.id);
        syncActiveCardUI();
      }
      saveShots();
      refreshContextStrip();
      return target;
    },
    deleteShotByRef(ref) {
      const idx = typeof ref === 'number' || /^\d+$/.test(String(ref || ''))
        ? Number(ref) - 1
        : shots.findIndex((s) => s.id === ref);
      if (idx < 0 || idx >= shots.length) return false;
      stopPlayback();
      const [removed] = shots.splice(idx, 1);
      if (activeShotId === removed?.id) activeShotId = null;
      const totalPages = Math.max(1, Math.ceil(shots.length / PAGE_SIZE));
      if (currentPage >= totalPages) currentPage = totalPages - 1;
      saveShots();
      renderList();
      refreshContextStrip();
      return true;
    },
    clearAllShotsDirect() {
      stopPlayback();
      shots = [];
      activeShotId = null;
      currentPage = 0;
      saveShots();
      renderList();
      refreshContextStrip();
    },
  };

  const aiStoryboardPanel = createAiStoryboardPanel({
    getContext,
    getShots: () => shots,
    storyboardApi: storyboardActionApi,
    onToast,
  });
  elViewStage.appendChild(aiStoryboardPanel.root);

  function setPanelMode(nextMode) {
    const mode = nextMode === 'ai' ? 'ai' : 'storyboard';
    panelMode = mode;
    const isAi = mode === 'ai';
    panel.classList.toggle('is-ai-mode', isAi);
    elMainView?.setAttribute('aria-hidden', isAi ? 'true' : 'false');
    aiStoryboardPanel.root.setAttribute('aria-hidden', isAi ? 'false' : 'true');
    elBackToShotsBtn?.classList.toggle('is-active', !isAi);
    elBackToShotsBtn?.setAttribute('aria-pressed', !isAi ? 'true' : 'false');
    elOpenAiBtn?.classList.toggle('is-active', isAi);
    elOpenAiBtn?.setAttribute('aria-pressed', isAi ? 'true' : 'false');
    if (isAi) {
      aiStoryboardPanel.onActivate();
    }
  }

  elBackToShotsBtn?.addEventListener('click', () => {
    setPanelMode('storyboard');
  });

  elOpenAiBtn?.addEventListener('click', () => {
    setPanelMode(panelMode === 'ai' ? 'storyboard' : 'ai');
  });

  function syncPolyforkTabCount() {
    const cnt = Number(getPolyforkPlacedAssets?.()?.length || 0);
    if (elPolyforkTabCount) {
      elPolyforkTabCount.textContent = cnt ? `· ${cnt}` : '';
      elPolyforkTabCount.classList.toggle('hidden', cnt === 0);
    }
  }

  function setActiveTab(nextTab) {
    const tab = nextTab === 'polyfork' ? 'polyfork' : (nextTab === 'props' ? 'props' : 'shots');
    activeTab = tab;
    elTabsBar?.querySelectorAll('[data-sb-tab]').forEach((btn) => {
      const hit = btn.dataset.sbTab === tab;
      btn.classList.toggle('is-active', hit);
      btn.setAttribute('aria-selected', hit ? 'true' : 'false');
    });
    elShotsPane?.classList.toggle('hidden', tab !== 'shots');
    elPropsPane?.classList.toggle('hidden', tab !== 'props');
    polyforkTab.setVisible(tab === 'polyfork');
    syncPolyforkTabCount();
  }

  elTabsBar?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-sb-tab]');
    if (!btn) return;
    setActiveTab(btn.dataset.sbTab);
  });

  const elCountTag = panel.querySelector('#sbCountTag');
  const elPropBox = panel.querySelector('#sbPropBox');
  const elPropCount = panel.querySelector('#sbPropCount');
  const elPropStyle = panel.querySelector('#sbPropStyle');
  const elPropRole = panel.querySelector('#sbPropRole');
  const elPropHeight = panel.querySelector('#sbPropHeight');
  const elPropBuild = panel.querySelector('#sbPropBuild');
  const elPropSwatches = panel.querySelector('#sbPropSwatches');
  const elPropColorAuto = panel.querySelector('#sbPropColorAuto');
  const elPropCustomWrap = panel.querySelector('#sbPropCustomWrap');
  const elPropCustomDot = panel.querySelector('#sbPropCustomDot');
  const elPropColorPicker = panel.querySelector('#sbPropColorPicker');
  const elPropClearBtn = panel.querySelector('#sbPropClearBtn');
  const elPropCard = panel.querySelector('#sbPropCard');
  const elPropThumb = panel.querySelector('#sbPropThumb');
  const elPropName = panel.querySelector('#sbPropName');
  const elPropHint = panel.querySelector('#sbPropHint');
  const elPropPlacedTitle = panel.querySelector('#sbPropPlacedTitle');
  const elPropPlacedList = panel.querySelector('#sbPropPlacedList');
  const elPropSelectedBar = panel.querySelector('#sbPropSelectedBar');
  const elPropSelectedName = panel.querySelector('#sbPropSelectedName');
  const elPropPoseBtn = panel.querySelector('#sbPropPoseBtn');
  const elPropSnapBtn = panel.querySelector('#sbPropSnapBtn');
  const elPropMoveBtn = panel.querySelector('#sbPropMoveBtn');
  const elPropRotBtn = panel.querySelector('#sbPropRotBtn');
  const elPropDelBtn = panel.querySelector('#sbPropDelBtn');
  const elPosePanel = panel.querySelector('#sbPosePanel');
  const elPosePresets = panel.querySelector('#sbPosePresets');
  const elPoseResetBtn = panel.querySelector('#sbPoseResetBtn');
  const elPoseJointSelect = panel.querySelector('#sbPoseJointSelect');
  const elPoseAxisRow1 = panel.querySelector('#sbPoseAxisRow1');
  const elPoseAxisLbl1 = panel.querySelector('#sbPoseAxisLbl1');
  const elPoseAxis1 = panel.querySelector('#sbPoseAxis1');
  const elPoseAxisOut1 = panel.querySelector('#sbPoseAxisOut1');
  const elPoseAxisRow2 = panel.querySelector('#sbPoseAxisRow2');
  const elPoseAxisLbl2 = panel.querySelector('#sbPoseAxisLbl2');
  const elPoseAxis2 = panel.querySelector('#sbPoseAxis2');
  const elPoseAxisOut2 = panel.querySelector('#sbPoseAxisOut2');
  const elPoseAxisRow3 = panel.querySelector('#sbPoseAxisRow3');
  const elPoseAxisLbl3 = panel.querySelector('#sbPoseAxisLbl3');
  const elPoseAxis3 = panel.querySelector('#sbPoseAxis3');
  const elPoseAxisOut3 = panel.querySelector('#sbPoseAxisOut3');
  const elGaitPlayBtn = panel.querySelector('#sbGaitPlayBtn');
  const elGaitBakeBtn = panel.querySelector('#sbGaitBakeBtn');
  const elGaitModes = panel.querySelector('#sbGaitModes');
  const elGaitParams = panel.querySelector('#sbGaitParams');
  const elGaitSpeed = panel.querySelector('#sbGaitSpeed');
  const elGaitSpeedOut = panel.querySelector('#sbGaitSpeedOut');
  const elGaitAmp = panel.querySelector('#sbGaitAmp');
  const elGaitAmpOut = panel.querySelector('#sbGaitAmpOut');
  const elGaitPhase = panel.querySelector('#sbGaitPhase');
  const elGaitPhaseOut = panel.querySelector('#sbGaitPhaseOut');
  const elGaitSyncTimeline = panel.querySelector('#sbGaitSyncTimeline');
  const elFocusSubject = panel.querySelector('#sbFocusSubject');
  const elFocusLens = panel.querySelector('#sbFocusLens');
  const elQuickFraming = panel.querySelector('#sbQuickFraming');
  const elAddBtn = panel.querySelector('#sbAddBtn');
  const elPlayBtn = panel.querySelector('#sbPlayBtn');
  const elSyncChk = panel.querySelector('#sbSyncLayers');
  const elList = panel.querySelector('#sbList');
  const elPrevPageBtn = panel.querySelector('#sbPrevPageBtn');
  const elNextPageBtn = panel.querySelector('#sbNextPageBtn');
  const elPageNums = panel.querySelector('#sbPageNums');
  const elExportModeSel = panel.querySelector('#sbExportModeSel');
  const elExportBtn = panel.querySelector('#sbExportBtn');
  const elExportBtnLabel = panel.querySelector('#sbExportBtnLabel');
  const elExportJsonBtn = panel.querySelector('#sbExportJsonBtn');
  const elImportJsonBtn = panel.querySelector('#sbImportJsonBtn');
  const elClearBtn = panel.querySelector('#sbClearBtn');

  const elExportTitle = exportOverlay.querySelector('#sbExportTitle');
  const elExportMeta = exportOverlay.querySelector('#sbExportMeta');
  const elExportStage = exportOverlay.querySelector('#sbExportStage');
  const elExportImg = exportOverlay.querySelector('#sbExportPreviewImg');
  const elExportVideo = exportOverlay.querySelector('#sbExportPreviewVideo');
  const elExportProgress = exportOverlay.querySelector('#sbExportProgress');
  const elExportProgressTitle = exportOverlay.querySelector('#sbExportProgressTitle');
  const elExportProgressFill = exportOverlay.querySelector('#sbExportProgressFill');
  const elExportProgressMeta = exportOverlay.querySelector('#sbExportProgressMeta');
  const elExportCancelBtn = exportOverlay.querySelector('#sbExportCancelBtn');
  const elExportModeGroup = exportOverlay.querySelector('#sbExportModeGroup');
  const elExportScopeGroup = exportOverlay.querySelector('#sbExportScopeGroup');
  const elExportPageScopeBtn = exportOverlay.querySelector('#sbExportPageScopeBtn');
  const elExportHint = exportOverlay.querySelector('#sbExportHint');
  const elDownloadExportBtn = exportOverlay.querySelector('#sbDownloadExportBtn');
  const elCloseExportBtn = exportOverlay.querySelector('#sbCloseExportBtn');
  const elCloseExportTop = exportOverlay.querySelector('#sbCloseExportTop');

  /* ---------- 2. 快捷景别栏 ---------- */
  QUICK_SHOT_FRAMES.forEach((item) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'sb-chip-btn';
    btn.dataset.shotKey = item.key;
    btn.textContent = item.label;
    btn.title = `按${item.label}框取当前选中物体或整场景`;
    btn.addEventListener('click', () => {
      stopPlayback();
      onFrameShotSize?.(item.key);
      refreshContextStrip();
    });
    elQuickFraming.appendChild(btn);
  });

  /* ---------- 3. 持久化 ---------- */
  function storageKey(key = modelKey) {
    return `${STORAGE_PREFIX}${key || 'default'}`;
  }

  function saveShots() {
    try {
      localStorage.setItem(storageKey(), JSON.stringify(shots));
    } catch {
      // 如果图片过大超出配额，退避移除最旧缩略图后再保存
      try {
        const trimmed = shots.map((s, i) => (i < shots.length - 8 ? { ...s, thumbnail: '' } : s));
        localStorage.setItem(storageKey(), JSON.stringify(trimmed));
      } catch {
        // 忽略存储受限场景
      }
    }
    onShotsMutated?.(shots);
    aiStoryboardPanel.syncContextHint();
  }

  function loadShotsForKey(key) {
    try {
      const raw = localStorage.getItem(storageKey(key));
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function collectAllSavedStoryboards() {
    const models = {};
    try {
      for (let i = 0; i < localStorage.length; i += 1) {
        const k = localStorage.key(i);
        if (!k || !k.startsWith(STORAGE_PREFIX)) continue;
        const mKey = k.slice(STORAGE_PREFIX.length) || 'default';
        try {
          const parsed = JSON.parse(localStorage.getItem(k) || '[]');
          if (Array.isArray(parsed) && parsed.length) {
            models[mKey] = parsed;
          }
        } catch {
          // 忽略损坏条目
        }
      }
    } catch {
      // 忽略存储受限场景
    }
    if (shots.length) {
      models[modelKey || 'default'] = shots;
    }
    return models;
  }

  function countAllSavedShots() {
    const models = collectAllSavedStoryboards();
    return Object.values(models).reduce((sum, list) => sum + (Array.isArray(list) ? list.length : 0), 0);
  }

  /* ---------- 4. 上下文与景别自动推断 ---------- */
  function getPropConfig() {
    return {
      style: propStyle,
      role: propRole,
      height: propHeight,
      build: propBuild,
      color: propColor,
    };
  }

  function syncPropCardUI() {
    const info = PROP_STYLE_OPTIONS.find((item) => item.key === propStyle) || PROP_STYLE_OPTIONS[0];
    elPropStyle.value = info.key;
    elPropRole.value = propRole;
    elPropHeight.value = propHeight;
    elPropBuild.value = propBuild;

    const activeColor = propColor || nextAutoColor || PROP_COLOR_PALETTE[0].hex;
    const isAuto = !propColor;
    const normalizedColor = propColor ? propColor.toLowerCase() : '';
    let matchedPreset = false;

    elPropColorAuto.classList.toggle('is-active', isAuto);
    elPropSwatches.querySelectorAll('.sb-color-swatch').forEach((btn) => {
      const hit = !isAuto && String(btn.dataset.color || '').toLowerCase() === normalizedColor;
      if (hit) matchedPreset = true;
      btn.classList.toggle('is-active', hit);
    });
    const isCustom = !isAuto && !matchedPreset;
    elPropCustomWrap.classList.toggle('is-active', isCustom);
    if (isCustom) {
      elPropCustomDot.style.background = propColor;
      elPropColorPicker.value = propColor;
    } else {
      elPropCustomDot.style.background = '';
    }

    elPropThumb.innerHTML = propStyleSvg(info.key, {
      color: activeColor,
      role: propRole,
      height: propHeight,
      build: propBuild,
    });
    elPropName.textContent = `${info.label} · ${formatPropDescriptor(propRole, propHeight, propBuild)}`;
    elPropHint.textContent = isAuto
      ? '按住拖入场景 · 自动区分配色'
      : `按住拖入场景 · 已定色 ${normalizedColor.toUpperCase()}`;
  }

  function setPropCollapsed(next) {
    propCollapsed = false;
    writePropCollapsedPref(false);
    elPropBox?.classList.remove('is-collapsed');
    if (next) return;
  }

  function getJointDefsForStyle(style) {
    return style === 'doll' ? DOLL_JOINT_DEFS : ROBOT_JOINT_DEFS;
  }

  function getPosePresetsForStyle(style) {
    return style === 'doll' ? DOLL_POSE_PRESETS : ROBOT_POSE_PRESETS;
  }

  function isPosePresetMatched(poseObj, presetPose, jointDefs) {
    const cur = poseObj && typeof poseObj === 'object' ? poseObj : {};
    const target = presetPose && typeof presetPose === 'object' ? presetPose : {};
    for (const j of jointDefs) {
      const a = cur[j.key] || {};
      const b = target[j.key] || {};
      for (const ax of j.axes) {
        if (Math.round(Number(a[ax.axis] || 0)) !== Math.round(Number(b[ax.axis] || 0))) {
          return false;
        }
      }
    }
    return true;
  }

  function syncPoseSchema(style) {
    const targetStyle = style === 'doll' ? 'doll' : 'robot';
    if (activePoseStyle === targetStyle) return;
    activePoseStyle = targetStyle;
    const presets = getPosePresetsForStyle(targetStyle);
    const joints = getJointDefsForStyle(targetStyle);
    elPosePresets.innerHTML = presets
      .map((p) => `<button type="button" class="sb-pose-preset-btn" data-pose-key="${p.key}">${p.label}</button>`)
      .join('');
    elPoseJointSelect.innerHTML = joints.map((j) => `<option value="${j.key}">${j.label}</option>`).join('');
    if (!joints.some((j) => j.key === activeJointKey)) {
      activeJointKey = joints[0].key;
    }
  }

  function syncPoseControls(poseObj = null, style = activePoseStyle || 'robot') {
    syncPoseSchema(style);
    const defs = getJointDefsForStyle(activePoseStyle);
    const presets = getPosePresetsForStyle(activePoseStyle);
    elPosePresets.querySelectorAll('[data-pose-key]').forEach((btn) => {
      const preset = presets.find((p) => p.key === btn.dataset.poseKey);
      btn.classList.toggle('is-active', Boolean(preset && isPosePresetMatched(poseObj, preset.pose, defs)));
    });
    const def = defs.find((j) => j.key === activeJointKey) || defs[0];
    const jointChanged = elPoseAxis1.dataset.joint !== def.key || elPoseAxis1.dataset.style !== activePoseStyle;
    activeJointKey = def.key;
    elPoseJointSelect.value = def.key;
    const jPose = (poseObj && poseObj[def.key]) || {};

    const bindAxisRow = (rowEl, lblEl, inputEl, outEl, axisDef, forceShow = false) => {
      if (!axisDef) {
        rowEl.classList.add('hidden');
        return;
      }
      const val = Math.round(Number(jPose[axisDef.axis] || 0));
      if (!forceShow) rowEl.classList.remove('hidden');
      lblEl.textContent = axisDef.label;
      inputEl.min = String(axisDef.min);
      inputEl.max = String(axisDef.max);
      inputEl.dataset.axis = axisDef.axis;
      inputEl.dataset.joint = def.key;
      inputEl.dataset.style = activePoseStyle;
      if (jointChanged || document.activeElement !== inputEl) {
        inputEl.value = String(val);
      }
      outEl.textContent = `${val}°`;
    };

    bindAxisRow(elPoseAxisRow1, elPoseAxisLbl1, elPoseAxis1, elPoseAxisOut1, def.axes[0], true);
    bindAxisRow(elPoseAxisRow2, elPoseAxisLbl2, elPoseAxis2, elPoseAxisOut2, def.axes[1], false);
    bindAxisRow(elPoseAxisRow3, elPoseAxisLbl3, elPoseAxis3, elPoseAxisOut3, def.axes[2], false);
  }

  function syncGaitControls(gaitObj = null) {
    const mode = gaitObj?.mode && GAIT_MODES.some((m) => m.key === gaitObj.mode) ? gaitObj.mode : 'off';
    const active = mode !== 'off';
    const isPlaying = gaitObj?.isPlaying !== false;
    elGaitModes?.querySelectorAll('[data-gait-mode]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.gaitMode === mode);
    });
    elGaitParams?.classList.toggle('hidden', !active);
    elGaitPlayBtn?.classList.toggle('hidden', !active);
    elGaitBakeBtn?.classList.toggle('hidden', !active);
    if (elGaitPlayBtn) {
      elGaitPlayBtn.textContent = isPlaying ? '暂停' : '播放';
      elGaitPlayBtn.classList.toggle('is-active', !isPlaying);
    }
    const spd = Number(gaitObj?.speed ?? 1.0);
    if (elGaitSpeed && document.activeElement !== elGaitSpeed) elGaitSpeed.value = String(spd);
    if (elGaitSpeedOut) elGaitSpeedOut.textContent = `${spd.toFixed(1)}x`;
    const amp = Number(gaitObj?.amplitude ?? 1.0);
    if (elGaitAmp && document.activeElement !== elGaitAmp) elGaitAmp.value = String(amp);
    if (elGaitAmpOut) elGaitAmpOut.textContent = amp.toFixed(2);
    const phase = Number(gaitObj?.phaseOffset ?? 0);
    if (elGaitPhase && document.activeElement !== elGaitPhase) elGaitPhase.value = String(phase);
    if (elGaitPhaseOut) elGaitPhaseOut.textContent = `${Math.round(phase * 100)}%`;
    if (elGaitSyncTimeline) elGaitSyncTimeline.checked = Boolean(gaitObj?.syncTimeline);
  }

  function refreshContextStrip() {
    const ctx = getContext?.();
    if (!ctx) return;
    const isCharFocus = ctx.selectedObjectKind === 'character';
    const subjectText = ctx.selectedObjectLabel
      ? `${isCharFocus ? '焦点(人物)' : '焦点'}: ${ctx.selectedObjectLabel}`
      : '焦点: 整场景';
    elFocusSubject.textContent = subjectText;
    elFocusSubject.title = ctx.selectedObjectLabel
      ? `${isCharFocus ? '当前焦点人物' : '当前焦点对象'}：${ctx.selectedObjectLabel}`
      : '当前焦点：整场景（点击场景物体或人物模型即可设为焦点）';
    elFocusSubject.classList.toggle('has-target', Boolean(ctx.selectedObjectLabel));
    elFocusSubject.classList.toggle('is-character', Boolean(ctx.selectedObjectLabel) && isCharFocus);

    const inferred = ctx.inferShotSize ? ctx.inferShotSize() : '全景';
    const focalMm = Math.round(ctx.focal || 24);
    const modeLabel = ctx.camMode === 'fly' ? '漫游' : '轨道';
    const aspectTag = ctx.showFrameGuide && ctx.lensAspect ? ` · ${ctx.lensAspect}` : '';
    const perspStripTag = ctx.perspProjId && ctx.perspProjId !== 'none' && ctx.perspProjName
      ? ` · ${ctx.perspProjName}`
      : '';
    elFocusLens.textContent = `${focalMm}mm · ${inferred} · ${modeLabel}${aspectTag}${perspStripTag}`;

    if (ctx.nextAutoPropColor && ctx.nextAutoPropColor !== nextAutoColor) {
      nextAutoColor = ctx.nextAutoPropColor;
      syncPropCardUI();
    }

    const propCount = Number(ctx.propCount || 0);
    elPropCount.textContent = propCount ? `· 已放 ${propCount}` : '';
    elPropCount.classList.toggle('hidden', propCount === 0);
    if (elPropTabCount) {
      elPropTabCount.textContent = propCount ? `· ${propCount}` : '';
      elPropTabCount.classList.toggle('hidden', propCount === 0);
    }
    elPropClearBtn.classList.toggle('hidden', propCount === 0);

    const hasSelectedProp = Boolean(ctx.selectedPropLabel);
    elPropSelectedBar.classList.toggle('hidden', !hasSelectedProp);
    if (hasSelectedProp) {
      elPropSelectedName.textContent = ctx.selectedPropLabel;
      elPropMoveBtn.classList.toggle('is-active', ctx.transformMode === 'translate');
      elPropRotBtn.classList.toggle('is-active', ctx.transformMode === 'rotate');

      const isPoseable = ctx.selectedPropStyle === 'robot' || ctx.selectedPropStyle === 'doll';
      elPropPoseBtn.classList.toggle('hidden', !isPoseable);
      if (!isPoseable) poseEditorOpen = false;
      elPropPoseBtn.classList.toggle('is-active', isPoseable && poseEditorOpen);
      elPosePanel.classList.toggle('hidden', !(isPoseable && poseEditorOpen));
      if (isPoseable && poseEditorOpen) {
        syncPoseControls(ctx.selectedPropPose, ctx.selectedPropStyle);
        syncGaitControls(ctx.selectedPropGait);
      }
    } else {
      poseEditorOpen = false;
      elPropPoseBtn.classList.add('hidden');
      elPosePanel.classList.add('hidden');
    }
    renderPlacedPropList(ctx);
  }

  function findShotIndexForProp(propItem) {
    if (!propItem || !shots.length) return -1;
    const targetName = propItem.name || '';
    const targetLabel = propItem.userData?.propLabel || propItem.label || '';
    // 优先匹配将该单人模型作为主体框选的分镜
    const primaryIdx = shots.findIndex((s) => (
      (targetName && s.subjectRawName === targetName)
      || (targetLabel && s.subjectLabel === targetLabel)
    ));
    if (primaryIdx >= 0) return primaryIdx;
    // 次优先匹配场景快照中包含该单人模型的分镜
    return shots.findIndex((s) => {
      const arr = s?.sceneState?.placedProps;
      if (!Array.isArray(arr)) return false;
      return arr.some((p) => (
        (targetName && p?.name === targetName)
        || (targetLabel && p?.label === targetLabel)
      ));
    });
  }

  let lastPlacedPropSig = '';
  function renderPlacedPropList(ctx = getContext?.()) {
    if (!elPropPlacedList) return;
    const items = Array.isArray(ctx?.placedProps) ? ctx.placedProps : [];
    const selName = ctx?.selectedPropName || '';
    const sig = items.map((item) => {
      const sIdx = findShotIndexForProp(item);
      return `${item.name}|${item.label}|${item.colorHex || ''}|${sIdx}`;
    }).join(';;') + `@@${selName}@@${shots.length}`;
    if (sig === lastPlacedPropSig) return;
    lastPlacedPropSig = sig;

    if (elPropPlacedTitle) {
      elPropPlacedTitle.textContent = items.length ? `场景中的单人模型 (${items.length})` : '场景中的单人模型';
    }
    if (!items.length) {
      elPropPlacedList.innerHTML = '<div class="sb-prop-placed-empty">当前场景暂无单人模型，可拖动上方卡片放入</div>';
      return;
    }
    const frag = document.createDocumentFragment();
    items.forEach((item) => {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'sb-prop-placed-row' + (selName && selName === item.name ? ' is-active' : '');
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', String(Boolean(selName && selName === item.name)));
      const shotIdx = findShotIndexForProp(item);
      row.title = shotIdx >= 0
        ? `点击在场景中选中并定位「${item.label}」（所在分镜：镜${padIndex(shotIdx)}）`
        : `点击在场景中选中并定位「${item.label}」`;

      const dot = document.createElement('span');
      dot.className = 'sb-prop-placed-dot';
      dot.style.background = item.colorHex || '#ff8326';

      const nameEl = document.createElement('span');
      nameEl.className = 'sb-prop-placed-name';
      nameEl.textContent = item.label || item.name;

      const shotTag = document.createElement('span');
      shotTag.className = 'sb-prop-placed-shot' + (shotIdx < 0 ? ' is-none' : '');
      shotTag.textContent = shotIdx >= 0 ? `镜${padIndex(shotIdx)}` : '未入镜';

      row.append(dot, nameEl, shotTag);
      row.addEventListener('click', () => {
        stopPlayback();
        onSelectPlacedProp?.(item.name);
        onToast?.(`已在场景中选中并定位「${item.label}」`);
      });
      frag.appendChild(row);
    });
    elPropPlacedList.innerHTML = '';
    elPropPlacedList.appendChild(frag);
  }

  /* ---------- 5. 捕获当前分镜 ---------- */
  function captureShotSnapshot() {
    const ctx = getContext?.();
    if (!ctx) return null;
    const shotSize = ctx.inferShotSize ? ctx.inferShotSize() : '全景';
    const camMode = ctx.camMode === 'fly' ? 'fly' : 'orbit';
    const cameraMove = ctx.autoOrbit ? '弧线环绕' : (camMode === 'fly' ? '无人机俯冲逼近' : '固定机位');
    const subjectLabel = ctx.selectedObjectLabel || '';
    const subjectRawName = ctx.selectedObjectRawName || '';
    const subjectKind = ctx.selectedObjectKind || '';
    const subjectMeshIndex = typeof ctx.selectedObjectMeshIndex === 'number' ? ctx.selectedObjectMeshIndex : -1;
    const nextNum = padIndex(shots.length);
    const defaultTitle = subjectLabel ? `${subjectLabel} · ${shotSize}` : `镜${nextNum} · ${shotSize}`;
    const thumbnail = ctx.captureThumbnail ? ctx.captureThumbnail(320, 180) : '';

    return {
      id: `sb_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title: defaultTitle,
      shotSize,
      cameraMove,
      duration: '3.0s',
      notes: '',
      subjectLabel,
      subjectRawName,
      subjectKind,
      subjectMeshIndex,
      thumbnail,
      camera: ctx.captureCameraPose(),
      sceneState: ctx.captureSceneState(),
      createdAt: Date.now(),
    };
  }

  function addCurrentShot() {
    stopPlayback();
    const shot = captureShotSnapshot();
    if (!shot) return;
    shots.push(shot);
    activeShotId = shot.id;
    currentPage = Math.max(0, Math.ceil(shots.length / PAGE_SIZE) - 1);
    saveShots();
    renderList();
    // 聚焦到新建分镜的内容说明框，方便用户直接写分镜备注
    const card = elList.querySelector(`[data-shot-id="${shot.id}"]`);
    card?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    card?.querySelector('.sb-notes-input')?.focus();
    onToast?.(`已记下分镜 ${padIndex(shots.length - 1)}（${shot.shotSize} · ${Math.round(shot.camera.focal || 24)}mm）`);
  }

  function updateShotFromCurrent(shotId) {
    stopPlayback();
    const idx = shots.findIndex((s) => s.id === shotId);
    if (idx < 0) return;
    const ctx = getContext?.();
    if (!ctx) return;
    const cur = shots[idx];
    const shotSize = ctx.inferShotSize ? ctx.inferShotSize() : cur.shotSize;
    cur.shotSize = shotSize;
    cur.camera = ctx.captureCameraPose();
    cur.sceneState = ctx.captureSceneState();
    cur.thumbnail = ctx.captureThumbnail ? ctx.captureThumbnail(320, 180) : cur.thumbnail;
    if (ctx.selectedObjectLabel) {
      cur.subjectLabel = ctx.selectedObjectLabel;
      cur.subjectRawName = ctx.selectedObjectRawName || '';
      cur.subjectKind = ctx.selectedObjectKind || '';
      cur.subjectMeshIndex = typeof ctx.selectedObjectMeshIndex === 'number' ? ctx.selectedObjectMeshIndex : -1;
    } else if (!cur.subjectLabel) {
      cur.subjectLabel = '';
      cur.subjectRawName = '';
      cur.subjectKind = '';
      cur.subjectMeshIndex = -1;
    }
    activeShotId = cur.id;
    currentPage = Math.floor(idx / PAGE_SIZE);
    saveShots();
    renderList();
    onToast?.(`已用当前画面更新分镜 ${padIndex(idx)}`);
  }

  function activateShot(shotId, { fromPlayback = false, onArrival } = {}) {
    const idx = shots.findIndex((s) => s.id === shotId);
    if (idx < 0) return;
    const shot = shots[idx];
    if (!fromPlayback) stopPlayback();
    activeShotId = shot.id;
    const targetPage = Math.floor(idx / PAGE_SIZE);
    if (targetPage !== currentPage) {
      currentPage = targetPage;
      renderList();
    } else {
      syncActiveCardUI();
    }
    onApplyShot?.(shot, { syncLayers, fromPlayback, onArrival });
    if (!fromPlayback) onShotSelected?.(shot.id, shot);
    refreshContextStrip();
  }

  function moveShot(shotId, delta) {
    stopPlayback();
    const idx = shots.findIndex((s) => s.id === shotId);
    const next = idx + delta;
    if (idx < 0 || next < 0 || next >= shots.length) return;
    const [item] = shots.splice(idx, 1);
    shots.splice(next, 0, item);
    currentPage = Math.floor(next / PAGE_SIZE);
    saveShots();
    renderList();
  }

  let dragGhostEl = null;
  let suppressNextCardClick = false;

  function clearDragVisuals() {
    elList.querySelectorAll('.sb-row').forEach((el) => {
      el.classList.remove('is-dragging', 'is-drag-over-before', 'is-drag-over-after');
    });
    panel.querySelectorAll('.is-drop-target').forEach((el) => {
      el.classList.remove('is-drop-target');
    });
    if (dragGhostEl) {
      dragGhostEl.remove();
      dragGhostEl = null;
    }
    document.body.classList.remove('sb-is-reordering');
  }

  function reorderShot(fromIdx, toIdx) {
    if (fromIdx < 0 || fromIdx >= shots.length) return;
    const clampedTo = Math.max(0, Math.min(shots.length, toIdx));
    const insertIdx = fromIdx < clampedTo ? clampedTo - 1 : clampedTo;
    if (insertIdx === fromIdx || insertIdx < 0 || insertIdx >= shots.length) return;
    stopPlayback();
    const [item] = shots.splice(fromIdx, 1);
    shots.splice(insertIdx, 0, item);
    currentPage = Math.floor(insertIdx / PAGE_SIZE);
    saveShots();
    renderList();
    onToast?.(`已将分镜调整至第 ${padIndex(insertIdx)} 镜`);
  }

  function bindPageDropTarget(btn, getTargetPage) {
    if (!btn) return;
    btn._getDropTargetPage = getTargetPage;
  }

  function startPointerReorder(e, shot, row) {
    if (e.button !== 0 || shots.length <= 1) return;
    const fromIdx = shots.findIndex((s) => s.id === shot.id);
    if (fromIdx < 0) return;
    const startX = e.clientX;
    const startY = e.clientY;
    const pointerId = e.pointerId;
    let active = false;
    let targetRowId = null;
    let placeAfter = false;
    let targetPage = null;

    const hitTestPageButtons = (cx, cy) => {
      const candidates = [elPrevPageBtn, elNextPageBtn, ...elPageNums.querySelectorAll('.sb-page-num')];
      for (const btn of candidates) {
        if (!btn || btn.disabled || typeof btn._getDropTargetPage !== 'function') continue;
        const p = btn._getDropTargetPage();
        if (p === currentPage || p < 0 || p >= getTotalPages()) continue;
        const r = btn.getBoundingClientRect();
        if (cx >= r.left - 2 && cx <= r.right + 2 && cy >= r.top - 4 && cy <= r.bottom + 4) {
          return { btn, page: p };
        }
      }
      return null;
    };

    const hitTestRows = (cx, cy) => {
      const listRect = elList.getBoundingClientRect();
      if (cx < listRect.left - 40 || cx > listRect.right + 40) return null;
      const rows = [...elList.querySelectorAll('.sb-row')];
      if (!rows.length) return null;
      for (const rEl of rows) {
        const rect = rEl.getBoundingClientRect();
        if (cy >= rect.top && cy <= rect.bottom) {
          return { el: rEl, id: rEl.dataset.shotId, after: cy > rect.top + rect.height / 2 };
        }
      }
      const firstRect = rows[0].getBoundingClientRect();
      if (cy < firstRect.top) {
        return { el: rows[0], id: rows[0].dataset.shotId, after: false };
      }
      const last = rows[rows.length - 1];
      return { el: last, id: last.dataset.shotId, after: true };
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointercancel', onCancel, true);
      draggingShotId = null;
      clearDragVisuals();
    };

    const onMove = (ev) => {
      if (ev.pointerId !== pointerId) return;
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!active) {
        if (Math.hypot(dx, dy) < 5) return;
        active = true;
        draggingShotId = shot.id;
        row.classList.add('is-dragging');
        document.body.classList.add('sb-is-reordering');
        const ghost = document.createElement('div');
        ghost.className = 'sb-drag-ghost';
        const gNum = document.createElement('span');
        gNum.className = 'sb-drag-ghost-num';
        gNum.textContent = padIndex(fromIdx);
        const gTxt = document.createElement('span');
        gTxt.textContent = (shot.title || shot.shotSize || '分镜').trim();
        ghost.append(gNum, gTxt);
        document.body.appendChild(ghost);
        dragGhostEl = ghost;
      }
      ev.preventDefault();
      if (dragGhostEl) {
        dragGhostEl.style.left = `${ev.clientX}px`;
        dragGhostEl.style.top = `${ev.clientY}px`;
      }
      elList.querySelectorAll('.sb-row').forEach((el) => {
        el.classList.remove('is-drag-over-before', 'is-drag-over-after');
      });
      panel.querySelectorAll('.is-drop-target').forEach((el) => {
        el.classList.remove('is-drop-target');
      });
      targetRowId = null;
      targetPage = null;

      const pageHit = hitTestPageButtons(ev.clientX, ev.clientY);
      if (pageHit) {
        pageHit.btn.classList.add('is-drop-target');
        targetPage = pageHit.page;
        return;
      }
      const rowHit = hitTestRows(ev.clientX, ev.clientY);
      if (rowHit && rowHit.id !== shot.id) {
        rowHit.el.classList.add(rowHit.after ? 'is-drag-over-after' : 'is-drag-over-before');
        targetRowId = rowHit.id;
        placeAfter = rowHit.after;
      }
    };

    const onUp = (ev) => {
      if (ev.pointerId !== pointerId) return;
      const wasActive = active;
      const dropPage = targetPage;
      const dropRowId = targetRowId;
      const dropAfter = placeAfter;
      cleanup();
      if (!wasActive) return;
      suppressNextCardClick = true;
      window.setTimeout(() => { suppressNextCardClick = false; }, 120);
      if (dropPage !== null) {
        const rawTo = dropPage > currentPage
          ? Math.min(shots.length, dropPage * PAGE_SIZE)
          : Math.min(shots.length, (dropPage + 1) * PAGE_SIZE);
        reorderShot(fromIdx, rawTo);
        return;
      }
      if (dropRowId) {
        const targetIdx = shots.findIndex((s) => s.id === dropRowId);
        if (targetIdx >= 0) {
          reorderShot(fromIdx, targetIdx + (dropAfter ? 1 : 0));
        }
      }
    };

    const onCancel = (ev) => {
      if (ev.pointerId !== pointerId) return;
      cleanup();
    };

    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onCancel, true);
  }

  function deleteShot(shotId) {
    stopPlayback();
    const idx = shots.findIndex((s) => s.id === shotId);
    if (idx < 0) return;
    shots.splice(idx, 1);
    if (activeShotId === shotId) activeShotId = null;
    clampPage();
    saveShots();
    renderList();
    onToast?.(`已删除分镜 ${padIndex(idx)}`);
  }

  /* ---------- 6. 顺序预演 ---------- */
  function syncPlayButton() {
    elPlayBtn.classList.toggle('on', isPlaying);
    elPlayBtn.innerHTML = `
      <span class="qi">${qingIconSvg(isPlaying ? 'stop' : 'play')}</span>
      <span>${isPlaying ? '停止' : '预演'}</span>
    `;
    elPlayBtn.disabled = !shots.length;
  }

  function stopPlayback() {
    if (!isPlaying) return;
    isPlaying = false;
    clearTimeout(playTimer);
    playTimer = 0;
    onStopPlayback?.();
    syncPlayButton();
  }

  function scheduleNextPlaybackStep() {
    if (!isPlaying || !shots.length) {
      stopPlayback();
      return;
    }
    const shot = shots[playIndex % shots.length];
    const currentPlaybackToken = playIndex;
    const waitMs = parseDurationMs(shot.duration);

    const scheduleAdvance = () => {
      if (!isPlaying || currentPlaybackToken !== playIndex) return;
      playTimer = window.setTimeout(() => {
        if (!isPlaying) return;
        playIndex += 1;
        if (playIndex >= shots.length) {
          stopPlayback();
          onToast?.('场景分镜漫游预演完成');
          return;
        }
        scheduleNextPlaybackStep();
      }, waitMs);
    };

    activateShot(shot.id, {
      fromPlayback: true,
      onArrival: scheduleAdvance,
    });
    const card = elList.querySelector(`[data-shot-id="${shot.id}"]`);
    card?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function togglePlayback() {
    if (typeof onRequestPreviewToggle === 'function') {
      onRequestPreviewToggle();
      return;
    }
    if (isPlaying) {
      stopPlayback();
      onToast?.('已停止分镜预演');
      return;
    }
    if (!shots.length) {
      onToast?.('请先记下至少一个分镜');
      return;
    }
    isPlaying = true;
    const activeIdx = shots.findIndex((s) => s.id === activeShotId);
    playIndex = activeIdx >= 0 ? activeIdx : 0;
    syncPlayButton();
    scheduleNextPlaybackStep();
  }

  /* ---------- 7. 分页与传统分镜稿列表渲染 ---------- */
  function getTotalPages() {
    return Math.max(1, Math.ceil(shots.length / PAGE_SIZE));
  }

  function clampPage() {
    currentPage = Math.max(0, Math.min(getTotalPages() - 1, currentPage));
  }

  function getPageItems(totalPages, activePage) {
    if (totalPages <= 5) {
      return Array.from({ length: totalPages }, (_, i) => i);
    }
    const pages = new Set([0, totalPages - 1, activePage - 1, activePage, activePage + 1]);
    const sorted = [...pages].filter((p) => p >= 0 && p < totalPages).sort((a, b) => a - b);
    const out = [];
    for (let i = 0; i < sorted.length; i += 1) {
      if (i > 0 && sorted[i] - sorted[i - 1] > 1) {
        out.push('ellipsis');
      }
      out.push(sorted[i]);
    }
    return out;
  }

  function goToPage(pageIdx) {
    const totalPages = getTotalPages();
    const next = Math.max(0, Math.min(totalPages - 1, Number(pageIdx) || 0));
    if (next === currentPage) return;
    currentPage = next;
    renderList();
    elList.scrollTop = 0;
  }

  function renderPagination() {
    const totalPages = getTotalPages();
    const hasShots = shots.length > 0;
    elPrevPageBtn.disabled = !hasShots || currentPage <= 0;
    elNextPageBtn.disabled = !hasShots || currentPage >= totalPages - 1;
    elPageNums.innerHTML = '';

    if (!hasShots) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sb-page-num';
      btn.textContent = '1';
      btn.disabled = true;
      elPageNums.appendChild(btn);
      return;
    }

    const items = getPageItems(totalPages, currentPage);
    items.forEach((item) => {
      if (item === 'ellipsis') {
        const span = document.createElement('span');
        span.className = 'sb-page-ellipsis';
        span.textContent = '…';
        span.setAttribute('aria-hidden', 'true');
        elPageNums.appendChild(span);
        return;
      }
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sb-page-num' + (item === currentPage ? ' is-active' : '');
      btn.textContent = String(item + 1);
      btn.title = `第 ${item + 1} 页`;
      if (item === currentPage) {
        btn.setAttribute('aria-current', 'page');
      }
      btn.addEventListener('click', () => goToPage(item));
      bindPageDropTarget(btn, () => item);
      elPageNums.appendChild(btn);
    });
  }

  function syncActiveCardUI() {
    elList.querySelectorAll('.sb-row').forEach((row) => {
      row.classList.toggle('is-active', row.dataset.shotId === activeShotId);
    });
  }

  function renderList() {
    clampPage();
    const totalPages = getTotalPages();
    elCountTag.textContent = shots.length
      ? `${shots.length} 镜 · 第 ${currentPage + 1}/${totalPages} 页`
      : '0 镜';
    elExportBtn.disabled = exportMode !== 'video' && !shots.length;
    elExportJsonBtn.disabled = countAllSavedShots() === 0;
    elClearBtn.disabled = !shots.length;
    syncPlayButton();
    renderPagination();

    elList.innerHTML = '';
    if (!shots.length) {
      const empty = document.createElement('div');
      empty.className = 'sb-empty';
      empty.innerHTML = `
        <div class="sb-empty-title">暂无保存的分镜</div>
        <p class="sb-empty-desc">在画面中点击选中场景物品，或调整好角度、焦段与图层剖切后，点击上方「记下当前分镜」即可生成传统分镜稿记录（每页 4 镜）。</p>
      `;
      elList.appendChild(empty);
      return;
    }

    const pageStart = currentPage * PAGE_SIZE;
    const pageShots = shots.slice(pageStart, pageStart + PAGE_SIZE);

    pageShots.forEach((shot, localIdx) => {
      const idx = pageStart + localIdx;
      const row = document.createElement('article');
      row.className = 'sb-row' + (shot.id === activeShotId ? ' is-active' : '');
      row.dataset.shotId = shot.id;

      /* ---- 左栏：机位景别与画面帧 ---- */
      const left = document.createElement('div');
      left.className = 'sb-col-left';

      const thumbBtn = document.createElement('button');
      thumbBtn.type = 'button';
      thumbBtn.className = 'sb-thumb-btn';
      thumbBtn.title = '点击定位到该分镜机位';

      if (shot.thumbnail) {
        const img = document.createElement('img');
        img.src = shot.thumbnail;
        img.alt = `镜${padIndex(idx)} ${shot.shotSize}`;
        thumbBtn.appendChild(img);
      } else {
        const fallback = document.createElement('div');
        fallback.className = 'sb-thumb-fallback';
        fallback.textContent = `镜 ${padIndex(idx)}`;
        thumbBtn.appendChild(fallback);
      }

      const numBadge = document.createElement('span');
      numBadge.className = 'sb-shot-num';
      numBadge.textContent = padIndex(idx);

      const hoverMask = document.createElement('span');
      hoverMask.className = 'sb-thumb-hover';
      hoverMask.textContent = '定位机位';

      thumbBtn.append(numBadge, hoverMask);
      thumbBtn.addEventListener('click', () => {
        if (suppressNextCardClick) return;
        activateShot(shot.id);
      });

      const dragHandle = document.createElement('button');
      dragHandle.type = 'button';
      dragHandle.className = 'sb-drag-handle';
      dragHandle.title = '按住拖拽调整分镜顺序（可拖至页码跨页）';
      dragHandle.setAttribute('aria-label', `拖拽调整分镜 ${padIndex(idx)} 顺序`);
      dragHandle.innerHTML = qingIconSvg('grip');
      dragHandle.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        e.preventDefault();
        startPointerReorder(e, shot, row);
      });

      const thumbWrap = document.createElement('div');
      thumbWrap.className = 'sb-thumb-wrap';
      thumbWrap.append(thumbBtn, dragHandle);

      // 卡片空白区域也支持按住拖拽排序，避开输入框、下拉框及操作按钮
      row.addEventListener('pointerdown', (e) => {
        if (e.target.closest('input, textarea, select, button, .sb-move-trigger')) return;
        startPointerReorder(e, shot, row);
      });

      const specsRow = document.createElement('div');
      specsRow.className = 'sb-left-selects';

      const sizeSel = document.createElement('select');
      sizeSel.className = 'sb-mini-select';
      sizeSel.title = '景别';
      SHOT_SIZE_OPTIONS.forEach((optLabel) => {
        const o = document.createElement('option');
        o.value = optLabel;
        o.textContent = optLabel;
        sizeSel.appendChild(o);
      });
      if (!SHOT_SIZE_OPTIONS.includes(shot.shotSize)) {
        const extra = document.createElement('option');
        extra.value = shot.shotSize;
        extra.textContent = shot.shotSize;
        sizeSel.appendChild(extra);
      }
      sizeSel.value = shot.shotSize || '全景';
      sizeSel.addEventListener('change', () => {
        stopPlayback();
        shot.shotSize = sizeSel.value;
        const cSize = row.querySelector('.sb-cover-size');
        if (cSize) cSize.textContent = shot.shotSize || '全景';
        activeShotId = shot.id;
        syncActiveCardUI();
        saveShots();
        if (onChangeShotSize) {
          onChangeShotSize(shot, {
            onUpdated: (patch = {}) => {
              if (patch.camera) shot.camera = patch.camera;
              if (patch.thumbnail) shot.thumbnail = patch.thumbnail;
              if (typeof patch.subjectLabel === 'string' && !shot.subjectLabel) {
                shot.subjectLabel = patch.subjectLabel;
              }
              if (typeof patch.subjectKind === 'string' && !shot.subjectKind) {
                shot.subjectKind = patch.subjectKind;
              }
              saveShots();
              updateShotRowUI(shot.id);
              refreshContextStrip();
            },
          });
        }
      });

      const normMove = normalizeCameraMove(shot.cameraMove);
      shot.cameraMove = normMove;
      const movePromptText = getCameraMovePrompt(normMove);
      const { button: moveTrigger, textEl: moveTriggerText } = createCustomSelectTrigger({
        className: 'sb-move-trigger',
        label: normMove,
        title: movePromptText ? `运镜方式：${normMove}\n${movePromptText}` : '运镜方式',
        ariaLabel: `选择运镜方式（当前：${normMove}）`,
      });
      const moveMenuGroups = CAMERA_MOVE_GROUPS.map((grp) => ({
        label: grp.title,
        items: grp.items.map((item) => ({
          value: item.label,
          label: item.label,
          title: item.summary || item.prompt,
        })),
      }));
      moveTrigger.addEventListener('click', (e) => {
        e.stopPropagation();
        openCustomSelectMenu(moveTrigger, {
          groups: moveMenuGroups,
          value: shot.cameraMove,
          minWidth: 184,
          onSelect: (nextVal) => {
            stopPlayback();
            shot.cameraMove = normalizeCameraMove(nextVal);
            const nextPrompt = getCameraMovePrompt(shot.cameraMove);
            moveTriggerText.textContent = shot.cameraMove;
            moveTrigger.title = nextPrompt ? `运镜方式：${shot.cameraMove}\n${nextPrompt}` : '运镜方式';
            moveTrigger.setAttribute('aria-label', `选择运镜方式（当前：${shot.cameraMove}）`);
            const promptEl = row.querySelector('.sb-move-prompt-text');
            if (promptEl) {
              promptEl.textContent = nextPrompt;
              promptEl.parentElement.title = `${nextPrompt}\n点击复制运镜提示词`;
            }
            const cMove = row.querySelector('.sb-cover-move');
            if (cMove) cMove.textContent = shot.cameraMove;
            activeShotId = shot.id;
            syncActiveCardUI();
            saveShots();
            onChangeShotMove?.(shot);
            refreshContextStrip();
          },
        });
      });

      specsRow.append(sizeSel, moveTrigger);

      const lensMeta = document.createElement('div');
      lensMeta.className = 'sb-lens-meta';
      const focalVal = Math.round(shot.camera?.focal || 24);
      const modeVal = shot.camera?.camMode === 'fly' ? '漫游' : '轨道';
      const rollVal = Math.round(Number(shot.camera?.roll || 0));
      const rollText = Math.abs(rollVal) >= 1 ? ` · ${rollVal > 0 ? '+' : ''}${rollVal}°` : '';
      const perspMeta = getShotPerspectiveMeta(shot);
      const perspTag = perspMeta ? ` · ${perspMeta.name}` : '';
      const frameVal = shot.camera?.sensorFrameLabel || '';
      lensMeta.textContent = `${focalVal}mm · ${modeVal}${rollText}${perspTag}`;
      lensMeta.title = [
        `${focalVal}mm`,
        frameVal,
        modeVal,
        rollText ? rollText.slice(3) : '',
        perspMeta ? `透视：${perspMeta.detailText}` : '',
      ].filter(Boolean).join(' · ');

      left.append(thumbWrap, specsRow, lensMeta);

      /* ---- 右栏：内容说明与对象关联 ---- */
      const right = document.createElement('div');
      right.className = 'sb-col-right';

      const titleRow = document.createElement('div');
      titleRow.className = 'sb-title-row';

      const titleInput = document.createElement('input');
      titleInput.type = 'text';
      titleInput.className = 'sb-title-input';
      titleInput.placeholder = '镜头标题（如：主建筑入口）';
      titleInput.value = shot.title || '';
      titleInput.addEventListener('input', () => {
        shot.title = titleInput.value;
        saveShots();
      });

      const durSel = document.createElement('select');
      durSel.className = 'sb-dur-select';
      durSel.title = '预演停留时长';
      DURATION_OPTIONS.forEach((d) => {
        const o = document.createElement('option');
        o.value = d;
        o.textContent = d;
        durSel.appendChild(o);
      });
      durSel.value = DURATION_OPTIONS.includes(shot.duration) ? shot.duration : '3.0s';
      durSel.addEventListener('change', () => {
        shot.duration = durSel.value;
        saveShots();
      });

      titleRow.append(titleInput, durSel);

      const notesInput = document.createElement('textarea');
      notesInput.className = 'sb-notes-input';
      notesInput.rows = 3;
      notesInput.placeholder = '填写画面内容、主体调度、材质重点或光线说明…';
      notesInput.value = shot.notes || '';
      notesInput.addEventListener('input', () => {
        shot.notes = notesInput.value;
        saveShots();
      });

      const bottomRow = document.createElement('div');
      bottomRow.className = 'sb-row-foot';

      if (shot.subjectLabel) {
        const isCharShot = shot.subjectKind === 'character'
          || /^(prop_character_|agent_character_)/.test(shot.subjectRawName || '');
        const subjBtn = document.createElement('button');
        subjBtn.type = 'button';
        subjBtn.className = 'sb-subject-link' + (isCharShot ? ' is-character' : '');
        subjBtn.title = `${isCharShot ? '选中场景人物' : '选中场景物品'}：${shot.subjectLabel}`;
        subjBtn.innerHTML = `<span class="qi">${qingIconSvg('focus')}</span><span class="sb-subject-txt"></span>`;
        subjBtn.querySelector('.sb-subject-txt').textContent = shot.subjectLabel;
        subjBtn.addEventListener('click', () => {
          onSelectSubjectByName?.(shot.subjectRawName, shot.subjectMeshIndex, shot.subjectLabel, shot.subjectKind || (isCharShot ? 'character' : ''));
        });
        bottomRow.appendChild(subjBtn);
      } else {
        const subjSpan = document.createElement('span');
        subjSpan.className = 'sb-subject-plain';
        const clipTag = shot.sceneState?.clipOn ? ` · 剖切${shot.sceneState.clipHeight}%` : '';
        subjSpan.textContent = `整场景${clipTag}`;
        bottomRow.appendChild(subjSpan);
      }

      const actions = document.createElement('div');
      actions.className = 'sb-row-actions';

      const btnUpdate = document.createElement('button');
      btnUpdate.type = 'button';
      btnUpdate.className = 'sb-act-btn';
      btnUpdate.title = '用当前视窗机位与画面覆盖更新该分镜';
      btnUpdate.innerHTML = qingIconSvg('refresh');
      btnUpdate.addEventListener('click', () => updateShotFromCurrent(shot.id));

      const btnUp = document.createElement('button');
      btnUp.type = 'button';
      btnUp.className = 'sb-act-btn';
      btnUp.title = '上移';
      btnUp.disabled = idx === 0;
      btnUp.innerHTML = qingIconSvg('arrow-up');
      btnUp.addEventListener('click', () => moveShot(shot.id, -1));

      const btnDown = document.createElement('button');
      btnDown.type = 'button';
      btnDown.className = 'sb-act-btn';
      btnDown.title = '下移';
      btnDown.disabled = idx === shots.length - 1;
      btnDown.innerHTML = qingIconSvg('arrow-down');
      btnDown.addEventListener('click', () => moveShot(shot.id, 1));

      const btnDel = document.createElement('button');
      btnDel.type = 'button';
      btnDel.className = 'sb-act-btn is-danger';
      btnDel.title = '删除该分镜';
      btnDel.innerHTML = qingIconSvg('trash');
      btnDel.addEventListener('click', () => deleteShot(shot.id));

      actions.append(btnUpdate, btnUp, btnDown, btnDel);
      bottomRow.appendChild(actions);

      const movePromptBox = document.createElement('button');
      movePromptBox.type = 'button';
      movePromptBox.className = 'sb-move-prompt';
      movePromptBox.title = `${movePromptText}\n点击复制运镜提示词`;
      const movePromptLabel = document.createElement('span');
      movePromptLabel.className = 'sb-move-prompt-tag';
      movePromptLabel.textContent = '运镜词';
      const movePromptSpan = document.createElement('span');
      movePromptSpan.className = 'sb-move-prompt-text';
      movePromptSpan.textContent = movePromptText;
      movePromptBox.append(movePromptLabel, movePromptSpan);
      movePromptBox.addEventListener('click', () => {
        const txt = getCameraMovePrompt(shot.cameraMove);
        if (!txt) return;
        if (navigator.clipboard?.writeText) {
          navigator.clipboard.writeText(txt).then(
            () => onToast?.(`已复制「${normalizeCameraMove(shot.cameraMove)}」运镜提示词`),
            () => onToast?.('复制失败，请手动在导出图中查看')
          );
        } else {
          onToast?.('当前环境不支持一键复制');
        }
      });

      right.append(titleRow, notesInput, movePromptBox, bottomRow);

      /* ---- 覆盖层：鼠标离开时最大化展示定位机位缩略图、景别与运镜；鼠标靠近时平滑让位给下方表单 ---- */
      const cover = document.createElement('div');
      cover.className = 'sb-cover-view';

      const coverThumbBtn = document.createElement('button');
      coverThumbBtn.type = 'button';
      coverThumbBtn.className = 'sb-cover-thumb';
      coverThumbBtn.title = '点击定位到该分镜机位（悬停可编辑表单）';

      if (shot.thumbnail) {
        const cImg = document.createElement('img');
        cImg.src = shot.thumbnail;
        cImg.alt = `镜${padIndex(idx)} ${shot.shotSize || '全景'}`;
        coverThumbBtn.appendChild(cImg);
      } else {
        const cFallback = document.createElement('div');
        cFallback.className = 'sb-thumb-fallback sb-cover-fallback';
        cFallback.textContent = `镜 ${padIndex(idx)}`;
        coverThumbBtn.appendChild(cFallback);
      }

      const coverNum = document.createElement('span');
      coverNum.className = 'sb-shot-num sb-cover-num';
      coverNum.textContent = padIndex(idx);

      const coverLocate = document.createElement('span');
      coverLocate.className = 'sb-cover-locate';
      coverLocate.textContent = '定位机位';

      coverThumbBtn.append(coverNum, coverLocate);
      coverThumbBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (suppressNextCardClick) return;
        activateShot(shot.id);
      });

      const coverMeta = document.createElement('div');
      coverMeta.className = 'sb-cover-meta';

      const coverSize = document.createElement('span');
      coverSize.className = 'sb-cover-size';
      coverSize.textContent = shot.shotSize || '全景';

      const coverSep = document.createElement('span');
      coverSep.className = 'sb-cover-sep';
      coverSep.setAttribute('aria-hidden', 'true');
      coverSep.textContent = '·';

      const coverMove = document.createElement('span');
      coverMove.className = 'sb-cover-move';
      coverMove.textContent = normMove;

      const coverFocal = document.createElement('span');
      coverFocal.className = 'sb-cover-focal';
      coverFocal.textContent = `${focalVal}mm`;

      coverMeta.append(coverSize, coverSep, coverMove, coverFocal);
      cover.append(coverThumbBtn, coverMeta);

      row.append(left, right, cover);
      elList.appendChild(row);
    });
  }

  /* ---------- 8. 导出传统分镜稿 PNG（纸面双栏表格排版） ---------- */
  function loadImageAsync(src) {
    return new Promise((resolve) => {
      if (!src) { resolve(null); return; }
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }

  function revokeExportUrl() {
    if (exportUrl) {
      URL.revokeObjectURL(exportUrl);
      exportUrl = '';
    }
  }

  function updateShotRowUI(shotId) {
    const idx = shots.findIndex((s) => s.id === shotId);
    if (idx < 0) return;
    const shot = shots[idx];
    const row = elList.querySelector(`[data-shot-id="${shot.id}"]`);
    if (!row) return;
    const metaEl = row.querySelector('.sb-lens-meta');
    if (metaEl) {
      const focalVal = Math.round(shot.camera?.focal || 24);
      const modeVal = shot.camera?.camMode === 'fly' ? '漫游' : '轨道';
      const rollVal = Math.round(Number(shot.camera?.roll || 0));
      const rollText = Math.abs(rollVal) >= 1 ? ` · ${rollVal > 0 ? '+' : ''}${rollVal}°` : '';
      const perspMeta = getShotPerspectiveMeta(shot);
      const perspTag = perspMeta ? ` · ${perspMeta.name}` : '';
      const frameVal = shot.camera?.sensorFrameLabel || '';
      metaEl.textContent = `${focalVal}mm · ${modeVal}${rollText}${perspTag}`;
      metaEl.title = [
        `${focalVal}mm`,
        frameVal,
        modeVal,
        rollText ? rollText.slice(3) : '',
        perspMeta ? `透视：${perspMeta.detailText}` : '',
      ].filter(Boolean).join(' · ');
    }
    if (shot.thumbnail) {
      const thumbBtn = row.querySelector('.sb-thumb-btn');
      if (thumbBtn) {
        let img = thumbBtn.querySelector('img');
        if (!img) {
          img = document.createElement('img');
          img.alt = `镜${padIndex(idx)} ${shot.shotSize}`;
          const fallback = thumbBtn.querySelector('.sb-thumb-fallback, .sb-thumb-placeholder');
          if (fallback) fallback.remove();
          thumbBtn.prepend(img);
        } else {
          img.alt = `镜${padIndex(idx)} ${shot.shotSize}`;
        }
        img.src = shot.thumbnail;
      }
    }
    const selects = row.querySelectorAll('.sb-left-selects select');
    if (selects[0] && shot.shotSize) selects[0].value = shot.shotSize;
    const moveTrigger = row.querySelector('.sb-move-trigger');
    if (moveTrigger && shot.cameraMove) {
      const nm = normalizeCameraMove(shot.cameraMove);
      const mt = moveTrigger.querySelector('.custom-select-trigger-text');
      if (mt) mt.textContent = nm;
      const np = getCameraMovePrompt(nm);
      moveTrigger.title = np ? `运镜方式：${nm}\n${np}` : '运镜方式';
      moveTrigger.setAttribute('aria-label', `选择运镜方式（当前：${nm}）`);
      const promptEl = row.querySelector('.sb-move-prompt-text');
      if (promptEl) {
        promptEl.textContent = np;
        promptEl.parentElement.title = `${np}\n点击复制运镜提示词`;
      }
    }
    const durSel = row.querySelector('.sb-dur-select');
    if (durSel && shot.duration) {
      const val = String(shot.duration);
      const hasOpt = Array.from(durSel.options).some((o) => o.value === val);
      if (!hasOpt) {
        const opt = document.createElement('option');
        opt.value = val;
        opt.textContent = val;
        durSel.appendChild(opt);
      }
      durSel.value = val;
    }
    const cSize = row.querySelector('.sb-cover-size');
    if (cSize && shot.shotSize) cSize.textContent = shot.shotSize;
    const cMove = row.querySelector('.sb-cover-move');
    if (cMove && shot.cameraMove) cMove.textContent = normalizeCameraMove(shot.cameraMove);
    const cFocal = row.querySelector('.sb-cover-focal');
    if (cFocal) cFocal.textContent = `${Math.round(shot.camera?.focal || 24)}mm`;
    if (shot.thumbnail) {
      const cThumbBtn = row.querySelector('.sb-cover-thumb');
      if (cThumbBtn) {
        let cImg = cThumbBtn.querySelector('img');
        if (!cImg) {
          cImg = document.createElement('img');
          cImg.alt = `镜${padIndex(idx)} ${shot.shotSize || '全景'}`;
          const cFallback = cThumbBtn.querySelector('.sb-cover-fallback, .sb-thumb-fallback');
          if (cFallback) cFallback.remove();
          cThumbBtn.prepend(cImg);
        } else {
          cImg.alt = `镜${padIndex(idx)} ${shot.shotSize || '全景'}`;
        }
        cImg.src = shot.thumbnail;
      }
    }
  }

  function revokeExportVideoUrl() {
    if (exportVideoUrl) {
      URL.revokeObjectURL(exportVideoUrl);
      exportVideoUrl = '';
    }
    if (elExportVideo) {
      elExportVideo.pause();
      elExportVideo.removeAttribute('src');
      elExportVideo.load();
    }
  }

  function normalizeExportMode(mode) {
    if (mode === 'storyboard') return 'storyboard';
    if (mode === 'video') return 'video';
    return 'sheet';
  }

  function syncExportModeUI() {
    const isBoard = exportMode === 'storyboard';
    const isVideo = exportMode === 'video';
    if (elExportModeSel) elExportModeSel.value = exportMode;
    if (elExportBtnLabel) elExportBtnLabel.textContent = isVideo ? '导出视频' : '预览导出';
    if (elExportBtn) {
      elExportBtn.disabled = !isVideo && !shots.length;
      elExportBtn.title = isVideo
        ? '逐帧渲染当前动画时间轴并导出 MP4 视频'
        : isBoard
          ? '生成 2×2 视觉故事版长图预览与下载'
          : '生成传统双栏分镜稿长图预览与下载';
    }
    if (elExportModeGroup) {
      elExportModeGroup.querySelectorAll('[data-export-mode]').forEach((btn) => {
        btn.classList.toggle('on', btn.dataset.exportMode === exportMode);
      });
    }
    if (elExportTitle) {
      elExportTitle.textContent = isVideo
        ? '动画序列 MP4 导出'
        : isBoard
          ? '故事版导出预览'
          : '分镜稿导出预览';
    }
    if (elExportHint) {
      elExportHint.textContent = isVideo
        ? '按当前动画时间轴（24fps）逐帧渲染并封装为 MP4 视频，完整保留骨骼、目标关键帧与运镜联动效果。'
        : isBoard
          ? '故事版画面排版（每页 4 格 2×2）：突出大画幅分镜图帧，附镜号、时长、景别、运镜、标题、画面说明与中文运镜提示词。'
          : '传统双栏分镜稿排版（每页 4 镜）：左栏含镜号、画面帧、景别、运镜与焦段；右栏含标题、内容说明、对象标记与中文运镜提示词。';
    }
    if (elExportImg) {
      elExportImg.alt = isBoard ? '故事版导出预览图' : '分镜稿导出预览图';
      elExportImg.classList.toggle('hidden', isVideo);
    }
    if (elExportVideo) {
      elExportVideo.classList.toggle('hidden', !isVideo || !exportVideoUrl);
    }
    if (elExportStage) {
      elExportStage.classList.toggle('is-video', isVideo);
    }
    if (elExportScopeGroup && isVideo) {
      elExportScopeGroup.classList.add('hidden');
    }
    if (elDownloadExportBtn) {
      if (isVideo) {
        elDownloadExportBtn.textContent = `下载 ${exportVideoExt.toUpperCase()}`;
        elDownloadExportBtn.disabled = !exportVideoBlob || Boolean(exportAbortCtrl);
      } else {
        elDownloadExportBtn.textContent = '下载 PNG';
        elDownloadExportBtn.disabled = false;
      }
    }
  }

  function closeExportOverlay() {
    if (exportAbortCtrl) {
      exportAbortCtrl.abort();
      exportAbortCtrl = null;
    }
    elExportProgress?.classList.add('hidden');
    elExportVideo?.pause();
    exportOverlay.classList.add('hidden');
  }

  function renderVisualStoryboardCanvas(pagesToRender, loadedImgs, totalPages, ctxInfo) {
    const sheetW = 1440;
    const marginX = 48;
    const headerH = 104;
    const pageFooterH = 46;
    const pageGapH = 36;
    const colGap = 28;
    const rowGap = 24;
    const cardW = Math.floor((sheetW - marginX * 2 - colGap) / 2);
    const framePad = 14;
    const imgW = cardW - framePad * 2;
    const imgH = Math.round(imgW * 9 / 16);

    const measureCanvas = document.createElement('canvas');
    const mctx = measureCanvas.getContext('2d');
    mctx.font = '400 14px "PingFang SC", "Microsoft YaHei", sans-serif';

    const cardMetaMap = new Map();
    shots.forEach((shot, idx) => {
      mctx.font = '400 14px "PingFang SC", "Microsoft YaHei", sans-serif';
      const wrapped = wrapTextLines(mctx, shot.notes, imgW - 4);
      const maxLines = 4;
      const lines = wrapped.slice(0, maxLines);
      if (wrapped.length > maxLines && lines.length) {
        const last = lines[maxLines - 1];
        lines[maxLines - 1] = last.length > 1 ? `${last.slice(0, -1)}…` : '…';
      }
      const normMove = normalizeCameraMove(shot.cameraMove);
      const moveInfo = getCameraMoveInfo(normMove);
      const movePrompt = moveInfo?.prompt || '';
      const perspMeta = getShotPerspectiveMeta(shot);
      const perspLineH = perspMeta ? 26 : 0;
      mctx.font = '400 12.5px "PingFang SC", "Microsoft YaHei", sans-serif';
      const promptLines = movePrompt ? wrapTextLines(mctx, movePrompt, imgW - 28) : [];
      const promptBoxH = promptLines.length ? (26 + promptLines.length * 18 + 10) : 0;
      const captionH = 26 + perspLineH + 30 + Math.max(1, lines.length) * 22 + (promptBoxH ? 12 + promptBoxH : 0) + 16;
      cardMetaMap.set(idx, { lines, normMove, moveInfo, perspMeta, promptLines, promptBoxH, captionH });
    });

    const pageLayouts = pagesToRender.map((pg) => {
      const rows = [];
      for (let i = 0; i < pg.entries.length; i += 2) {
        const rowEntries = pg.entries.slice(i, i + 2);
        const maxCaptionH = Math.max(...rowEntries.map((en) => cardMetaMap.get(en.idx).captionH), 112);
        const cardH = framePad + imgH + 12 + maxCaptionH;
        rows.push({ entries: rowEntries, cardH });
      }
      const bodyH = rows.reduce((sum, r, ri) => sum + r.cardH + (ri > 0 ? rowGap : 0), 0);
      const pageH = headerH + bodyH + 22 + pageFooterH;
      return { ...pg, rows, pageH };
    });

    const totalH = pageLayouts.reduce((sum, p, i) => sum + p.pageH + (i > 0 ? pageGapH : 0), 0);
    const out = document.createElement('canvas');
    out.width = sheetW;
    out.height = totalH;
    const ctx = out.getContext('2d');

    ctx.fillStyle = '#e6e2d8';
    ctx.fillRect(0, 0, sheetW, totalH);

    let pageTopY = 0;
    pageLayouts.forEach((pg) => {
      ctx.fillStyle = '#f8f7f3';
      ctx.fillRect(0, pageTopY, sheetW, pg.pageH);

      ctx.fillStyle = '#1e1e20';
      ctx.font = '700 26px "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.textBaseline = 'middle';
      ctx.fillText('故事版 · 画面分镜板', marginX, pageTopY + 40);

      const pagePerspNames = [...new Set(
        pg.entries.map((en) => cardMetaMap.get(en.idx)?.perspMeta?.name).filter(Boolean)
      )];
      const perspHeaderTag = pagePerspNames.length ? `    ·    标准透视：${pagePerspNames.join(' / ')}` : '';
      ctx.fillStyle = '#66645e';
      ctx.font = '500 14px "PingFang SC", "Microsoft YaHei", sans-serif';
      const metaText = `场景模型：${ctxInfo.modelName || modelKey}    ·    第 ${pg.pageNumber}/${totalPages} 页（共 ${shots.length} 格 · 每页 ${PAGE_SIZE} 格）${perspHeaderTag}    ·    导出时间：${formatDateTime()}`;
      ctx.fillText(fitCanvasText(ctx, metaText, sheetW - marginX * 2), marginX, pageTopY + 74);

      // 分隔线
      ctx.strokeStyle = '#cbc6ba';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(marginX, pageTopY + headerH - 8);
      ctx.lineTo(sheetW - marginX, pageTopY + headerH - 8);
      ctx.stroke();

      let curY = pageTopY + headerH + 8;
      pg.rows.forEach((rowObj) => {
        rowObj.entries.forEach(({ shot, idx }, colIdx) => {
          const cx = marginX + colIdx * (cardW + colGap);
          const cy = curY;
          const ch = rowObj.cardH;
          const { lines, normMove, perspMeta, promptLines, promptBoxH } = cardMetaMap.get(idx);

          // 卡片底板与边框
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(cx, cy, cardW, ch);
          ctx.strokeStyle = '#c8c3b8';
          ctx.lineWidth = 1.5;
          ctx.strokeRect(cx, cy, cardW, ch);

          // 16:9 画面画框
          const fx = cx + framePad;
          const fy = cy + framePad;
          ctx.fillStyle = '#141415';
          ctx.fillRect(fx, fy, imgW, imgH);
          const img = loadedImgs[idx];
          if (img) {
            const boxAspect = imgW / imgH;
            const imgAspect = (img.naturalWidth || imgW) / Math.max(1, img.naturalHeight || imgH);
            let dw = imgW, dh = imgH, dx = fx, dy = fy;
            if (imgAspect > boxAspect) {
              dh = Math.max(1, Math.round(imgW / imgAspect));
              dy = fy + Math.round((imgH - dh) / 2);
            } else if (imgAspect < boxAspect) {
              dw = Math.max(1, Math.round(imgH * imgAspect));
              dx = fx + Math.round((imgW - dw) / 2);
            }
            ctx.drawImage(img, dx, dy, dw, dh);
          } else {
            ctx.fillStyle = '#a0a0a0';
            ctx.font = '500 16px "PingFang SC", sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('无画面缩略图', fx + imgW / 2, fy + imgH / 2);
            ctx.textAlign = 'left';
          }
          ctx.strokeStyle = '#2b2a28';
          ctx.lineWidth = 1;
          ctx.strokeRect(fx, fy, imgW, imgH);

          // 画框左上角镜号与右上角时长
          ctx.fillStyle = 'rgba(20, 20, 22, 0.82)';
          ctx.fillRect(fx + 10, fy + 10, 52, 26);
          ctx.fillStyle = '#ff8326';
          ctx.font = '700 15px ui-monospace, Menlo, Consolas, monospace';
          ctx.textBaseline = 'middle';
          ctx.textAlign = 'center';
          ctx.fillText(padIndex(idx), fx + 36, fy + 23);

          const durText = shot.duration || '3.0s';
          ctx.fillStyle = 'rgba(20, 20, 22, 0.78)';
          ctx.fillRect(fx + imgW - 66, fy + 10, 56, 24);
          ctx.fillStyle = '#f2f2f2';
          ctx.font = '500 12px ui-monospace, Menlo, Consolas, monospace';
          ctx.fillText(durText, fx + imgW - 38, fy + 22);
          ctx.textAlign = 'left';

          // 参数行（景别 / 运镜 / 焦段 / 模式）
          const textX = fx;
          let ty = fy + imgH + 14;
          const focalMm = Math.round(shot.camera?.focal || 24);
          const modeName = shot.camera?.camMode === 'fly' ? '漫游' : '轨道';
          const aspectLabel = shot.camera?.lensAspect || ctxInfo.lensAspect || '16:9';
          const rollDeg = Math.round(Number(shot.camera?.roll || 0));
          const rollTag = Math.abs(rollDeg) >= 1 ? ` · ${rollDeg > 0 ? '+' : ''}${rollDeg}°` : '';
          ctx.fillStyle = '#6c665d';
          ctx.font = '500 13px "PingFang SC", "Microsoft YaHei", sans-serif';
          ctx.textBaseline = 'top';
          ctx.fillText(
            fitCanvasText(ctx, `${shot.shotSize || '全景'} · ${normMove} · ${focalMm}mm${rollTag} · ${aspectLabel} · ${modeName}`, imgW),
            textX,
            ty
          );

          // 启用标准透视时显示透视参数条，未启用则不渲染
          if (perspMeta) {
            ty += 22;
            ctx.fillStyle = '#f4efe7';
            ctx.fillRect(textX, ty, imgW, 21);
            ctx.fillStyle = '#d96b14';
            ctx.fillRect(textX, ty, 3, 21);
            ctx.fillStyle = '#8b4612';
            ctx.font = '600 12px "PingFang SC", "Microsoft YaHei", sans-serif';
            ctx.fillText(
              fitCanvasText(ctx, `标准透视：${perspMeta.detailText}`, imgW - 18),
              textX + 10,
              ty + 4
            );
            ty += 26;
          } else {
            ty += 24;
          }

          // 标题行
          ctx.fillStyle = '#1b1a18';
          ctx.font = '700 17px "PingFang SC", "Microsoft YaHei", sans-serif';
          ctx.fillText(fitCanvasText(ctx, shot.title || `分镜 ${padIndex(idx)}`, imgW), textX, ty);

          // 说明正文
          ty += 28;
          ctx.fillStyle = '#33302c';
          ctx.font = '400 14px "PingFang SC", "Microsoft YaHei", sans-serif';
          lines.forEach((ln, li) => {
            ctx.fillText(ln, textX, ty + li * 22);
          });

          // 中文运镜提示词区块
          if (promptBoxH > 0) {
            const py = ty + Math.max(1, lines.length) * 22 + 10;
            ctx.fillStyle = '#f2efe8';
            ctx.fillRect(textX, py, imgW, promptBoxH);
            ctx.fillStyle = '#d96b14';
            ctx.fillRect(textX, py, 3, promptBoxH);
            ctx.fillStyle = '#9a4d12';
            ctx.font = '600 11.5px "PingFang SC", "Microsoft YaHei", sans-serif';
            ctx.fillText(`运镜提示词 · ${normMove}`, textX + 12, py + 8);
            ctx.fillStyle = '#47433c';
            ctx.font = '400 12.5px "PingFang SC", "Microsoft YaHei", sans-serif';
            promptLines.forEach((pln, pi) => {
              ctx.fillText(pln, textX + 12, py + 26 + pi * 18);
            });
          }
        });

        curY += rowObj.cardH + rowGap;
      });

      // 页脚
      ctx.fillStyle = '#8b867d';
      ctx.font = '400 12px "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.textBaseline = 'middle';
      ctx.fillText('由 GLB Studio 故事版导出', marginX, pageTopY + pg.pageH - pageFooterH / 2);
      ctx.textAlign = 'right';
      ctx.fillText(`第 ${pg.pageNumber} 页 / 共 ${totalPages} 页`, sheetW - marginX, pageTopY + pg.pageH - pageFooterH / 2);
      ctx.textAlign = 'left';

      pageTopY += pg.pageH + pageGapH;
    });

    return { canvas: out, sheetW, totalH };
  }

  async function renderStoryboardSheetPreview() {
    if (!shots.length) {
      onToast?.('请先记下至少一个分镜');
      return;
    }
    syncExportModeUI();
    const totalPages = getTotalPages();
    const ctxInfo = getContext?.() || {};
    const sheetW = 1440;
    const marginX = 44;
    const headerH = 104;
    const colHeaderH = 38;
    const colNumW = 86;
    const colLeftW = 440;
    const colRightW = sheetW - marginX * 2 - colNumW - colLeftW;
    const thumbW = 392;
    const thumbH = 220;
    const pageFooterH = 44;
    const pageGapH = 36;

    if (totalPages <= 1) exportScope = 'all';
    elExportScopeGroup.classList.toggle('hidden', totalPages <= 1);
    elExportPageScopeBtn.textContent = `仅当前第 ${currentPage + 1} 页`;
    elExportScopeGroup.querySelectorAll('[data-scope]').forEach((btn) => {
      btn.classList.toggle('on', btn.dataset.scope === exportScope);
    });

    const pagesToRender = [];
    if (exportScope === 'page') {
      const start = currentPage * PAGE_SIZE;
      pagesToRender.push({
        pageNumber: currentPage + 1,
        entries: shots.slice(start, start + PAGE_SIZE).map((shot, i) => ({ shot, idx: start + i })),
      });
    } else {
      for (let p = 0; p < totalPages; p += 1) {
        const start = p * PAGE_SIZE;
        pagesToRender.push({
          pageNumber: p + 1,
          entries: shots.slice(start, start + PAGE_SIZE).map((shot, i) => ({ shot, idx: start + i })),
        });
      }
    }

    const loadedImgs = await Promise.all(shots.map((s) => loadImageAsync(s.thumbnail)));

    let out;
    let outW = sheetW;
    let outH = 0;

    if (exportMode === 'storyboard') {
      const boardRes = renderVisualStoryboardCanvas(pagesToRender, loadedImgs, totalPages, ctxInfo);
      out = boardRes.canvas;
      outW = boardRes.sheetW;
      outH = boardRes.totalH;
    } else {
      const measureCanvas = document.createElement('canvas');
      const mctx = measureCanvas.getContext('2d');
      mctx.font = '400 17px "PingFang SC", "Microsoft YaHei", sans-serif';
      const rowMetaMap = new Map();
      shots.forEach((shot, idx) => {
        mctx.font = '400 16px "PingFang SC", "Microsoft YaHei", sans-serif';
        const lines = wrapTextLines(mctx, shot.notes, colRightW - 56);
        const normMove = normalizeCameraMove(shot.cameraMove);
        const movePrompt = getCameraMovePrompt(normMove);
        const perspMeta = getShotPerspectiveMeta(shot);
        mctx.font = '400 13.5px "PingFang SC", "Microsoft YaHei", sans-serif';
        const promptLines = movePrompt ? wrapTextLines(mctx, movePrompt, colRightW - 84) : [];
        const promptBoxH = promptLines.length ? (28 + promptLines.length * 20 + 12) : 0;
        const textBlockH = 22 + 64 + Math.max(1, lines.length) * 26 + (promptBoxH ? 16 + promptBoxH : 0) + 26;
        const minLeftH = thumbH + (perspMeta ? 104 : 78);
        const rowH = Math.max(minLeftH, textBlockH, 300);
        rowMetaMap.set(idx, { lines, normMove, perspMeta, promptLines, promptBoxH, rowH });
      });

      const pageLayouts = pagesToRender.map((pg) => {
        const rowsH = pg.entries.reduce((sum, entry) => sum + rowMetaMap.get(entry.idx).rowH, 0);
        const pageH = headerH + colHeaderH + rowsH + pageFooterH;
        return { ...pg, rowsH, pageH };
      });

      outH = pageLayouts.reduce((sum, p, i) => sum + p.pageH + (i > 0 ? pageGapH : 0), 0);

      out = document.createElement('canvas');
      out.width = sheetW;
      out.height = outH;
      const ctx = out.getContext('2d');

      ctx.fillStyle = '#e6e2d8';
      ctx.fillRect(0, 0, sheetW, outH);

      let pageTopY = 0;
      pageLayouts.forEach((pg) => {
        // 单页纸面底色
        ctx.fillStyle = '#f8f7f3';
        ctx.fillRect(0, pageTopY, sheetW, pg.pageH);

        // 页眉标题栏
        ctx.fillStyle = '#1e1e20';
        ctx.font = '700 26px "PingFang SC", "Microsoft YaHei", sans-serif';
        ctx.textBaseline = 'middle';
        ctx.fillText('分镜脚本 · 机位景别表', marginX, pageTopY + 40);

        const pagePerspNames = [...new Set(
          pg.entries.map((en) => rowMetaMap.get(en.idx)?.perspMeta?.name).filter(Boolean)
        )];
        const perspHeaderTag = pagePerspNames.length ? `    ·    标准透视：${pagePerspNames.join(' / ')}` : '';
        ctx.fillStyle = '#66645e';
        ctx.font = '500 14px "PingFang SC", "Microsoft YaHei", sans-serif';
        const metaText = `场景模型：${ctxInfo.modelName || modelKey}    ·    第 ${pg.pageNumber}/${totalPages} 页（共 ${shots.length} 镜 · 每页 ${PAGE_SIZE} 镜）${perspHeaderTag}    ·    导出时间：${formatDateTime()}`;
        ctx.fillText(fitCanvasText(ctx, metaText, sheetW - marginX * 2), marginX, pageTopY + 74);

        // 表格外框与表头
        const tableX = marginX;
        const tableY = pageTopY + headerH;
        const tableW = sheetW - marginX * 2;
        const tableH = colHeaderH + pg.rowsH;

        ctx.fillStyle = '#eceae2';
        ctx.fillRect(tableX, tableY, tableW, colHeaderH);

        ctx.strokeStyle = '#c4bfb4';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(tableX, tableY, tableW, tableH);

        ctx.fillStyle = '#33312d';
        ctx.font = '600 14px "PingFang SC", "Microsoft YaHei", sans-serif';
        ctx.textBaseline = 'middle';
        ctx.fillText('镜号', tableX + 24, tableY + colHeaderH / 2);
        ctx.fillText('机位与景别参数', tableX + colNumW + 24, tableY + colHeaderH / 2);
        ctx.fillText('画面内容与调度说明', tableX + colNumW + colLeftW + 24, tableY + colHeaderH / 2);

        // 竖线分隔
        ctx.beginPath();
        ctx.moveTo(tableX + colNumW, tableY);
        ctx.lineTo(tableX + colNumW, tableY + tableH);
        ctx.moveTo(tableX + colNumW + colLeftW, tableY);
        ctx.lineTo(tableX + colNumW + colLeftW, tableY + tableH);
        ctx.moveTo(tableX, tableY + colHeaderH);
        ctx.lineTo(tableX + tableW, tableY + colHeaderH);
        ctx.stroke();

        let curY = tableY + colHeaderH;
        pg.entries.forEach(({ shot, idx }, localIdx) => {
          const { lines, normMove, perspMeta, promptLines, promptBoxH, rowH } = rowMetaMap.get(idx);

          if (localIdx % 2 === 1) {
            ctx.fillStyle = '#f3f1eb';
            ctx.fillRect(tableX + 1, curY + 1, tableW - 2, rowH - 2);
          }

          // 第 1 列：镜号与时长
          ctx.fillStyle = '#d96b14';
          ctx.font = '700 24px ui-monospace, Menlo, Consolas, monospace';
          ctx.textBaseline = 'top';
          ctx.fillText(padIndex(idx), tableX + 24, curY + 26);

          ctx.fillStyle = '#6c6860';
          ctx.font = '500 13px ui-monospace, Menlo, Consolas, monospace';
          ctx.fillText(shot.duration || '3.0s', tableX + 24, curY + 62);

          // 第 2 列：画面缩略图 + 景别/焦段参数
          const lx = tableX + colNumW + 24;
          const ly = curY + 18;
          ctx.fillStyle = '#141415';
          ctx.fillRect(lx, ly, thumbW, thumbH);
          const img = loadedImgs[idx];
          if (img) {
            const boxAspect = thumbW / thumbH;
            const imgAspect = (img.naturalWidth || thumbW) / Math.max(1, img.naturalHeight || thumbH);
            let dw = thumbW, dh = thumbH, dx = lx, dy = ly;
            if (imgAspect > boxAspect) {
              dh = Math.max(1, Math.round(thumbW / imgAspect));
              dy = ly + Math.round((thumbH - dh) / 2);
            } else if (imgAspect < boxAspect) {
              dw = Math.max(1, Math.round(thumbH * imgAspect));
              dx = lx + Math.round((thumbW - dw) / 2);
            }
            ctx.drawImage(img, dx, dy, dw, dh);
          } else {
            ctx.fillStyle = '#a0a0a0';
            ctx.font = '500 15px "PingFang SC", sans-serif';
            ctx.fillText('无画面缩略图', lx + 148, ly + 102);
          }
          ctx.strokeStyle = '#b9b4a8';
          ctx.lineWidth = 1;
          ctx.strokeRect(lx, ly, thumbW, thumbH);

          const focalMm = Math.round(shot.camera?.focal || 24);
          const modeName = shot.camera?.camMode === 'fly' ? '漫游' : '轨道';
          const frameName = shot.camera?.sensorFrameLabel || '全画幅';
          const aspectLabel = shot.camera?.lensAspect || ctxInfo.lensAspect || '16:9';
          const rollDeg = Math.round(Number(shot.camera?.roll || 0));
          const rollTag = Math.abs(rollDeg) >= 1 ? ` · ${rollDeg > 0 ? '+' : ''}${rollDeg}°` : '';
          ctx.fillStyle = '#1f1e1c';
          ctx.font = '600 14.5px "PingFang SC", "Microsoft YaHei", sans-serif';
          ctx.fillText(`景别：${shot.shotSize || '全景'}`, lx, ly + thumbH + 14);
          ctx.fillStyle = '#47433c';
          ctx.font = '500 13.5px "PingFang SC", "Microsoft YaHei", sans-serif';
          ctx.fillText(fitCanvasText(ctx, `运镜：${normMove}`, thumbW - 122), lx + 122, ly + thumbH + 14);
          ctx.fillStyle = '#66635c';
          ctx.font = '400 13px ui-monospace, Menlo, Consolas, monospace';
          ctx.fillText(
            fitCanvasText(ctx, `${focalMm}mm${rollTag} · ${frameName} · ${aspectLabel} · ${modeName}`, thumbW),
            lx,
            ly + thumbH + 38
          );

          if (perspMeta) {
            const pBarY = ly + thumbH + 62;
            ctx.fillStyle = '#f2efe8';
            ctx.fillRect(lx, pBarY, thumbW, 22);
            ctx.fillStyle = '#d96b14';
            ctx.fillRect(lx, pBarY, 3, 22);
            ctx.fillStyle = '#8b4612';
            ctx.font = '600 12px "PingFang SC", "Microsoft YaHei", sans-serif';
            ctx.fillText(
              fitCanvasText(ctx, `透视：${perspMeta.detailText}`, thumbW - 16),
              lx + 10,
              pBarY + 5
            );
          }

          // 第 3 列：标题、对象、内容说明
          const rx = tableX + colNumW + colLeftW + 28;
          const ry = curY + 22;

          ctx.fillStyle = '#1b1a18';
          ctx.font = '700 19px "PingFang SC", "Microsoft YaHei", sans-serif';
          ctx.fillText(shot.title || `分镜 ${padIndex(idx)}`, rx, ry);

          ctx.fillStyle = '#756f66';
          ctx.font = '500 13px "PingFang SC", "Microsoft YaHei", sans-serif';
          const isCharSubj = shot.subjectKind === 'character'
            || /^(prop_character_|agent_character_)/.test(shot.subjectRawName || '');
          const subjInfo = shot.subjectLabel
            ? `${isCharSubj ? '绑定人物' : '绑定对象'}：${shot.subjectLabel}`
            : '对象：整场景';
          const clipInfo = shot.sceneState?.clipOn ? `    ·    剖切高度 ${shot.sceneState.clipHeight}%` : '';
          ctx.fillText(`${subjInfo}${clipInfo}`, rx, ry + 30);

          ctx.fillStyle = '#2d2b28';
          ctx.font = '400 16px "PingFang SC", "Microsoft YaHei", sans-serif';
          lines.forEach((ln, li) => {
            ctx.fillText(ln, rx, ry + 64 + li * 26);
          });

          if (promptBoxH > 0) {
            const boxW = colRightW - 56;
            const py = ry + 64 + Math.max(1, lines.length) * 26 + 16;
            ctx.fillStyle = '#f2efe8';
            ctx.fillRect(rx, py, boxW, promptBoxH);
            ctx.fillStyle = '#d96b14';
            ctx.fillRect(rx, py, 3.5, promptBoxH);
            ctx.fillStyle = '#9a4d12';
            ctx.font = '600 12px "PingFang SC", "Microsoft YaHei", sans-serif';
            ctx.fillText(`运镜提示词 · ${normMove}`, rx + 14, py + 9);
            ctx.fillStyle = '#47433c';
            ctx.font = '400 13.5px "PingFang SC", "Microsoft YaHei", sans-serif';
            promptLines.forEach((pln, pi) => {
              ctx.fillText(pln, rx + 14, py + 28 + pi * 20);
            });
          }

          curY += rowH;
          if (localIdx < pg.entries.length - 1) {
            ctx.strokeStyle = '#d3cec4';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(tableX, curY);
            ctx.lineTo(tableX + tableW, curY);
            ctx.stroke();
          }
        });

        // 页脚（显示当前页码与总页数）
        ctx.fillStyle = '#8b867d';
        ctx.font = '400 12px "PingFang SC", "Microsoft YaHei", sans-serif';
        ctx.textBaseline = 'middle';
        ctx.fillText('由 GLB Studio 分镜层导出', marginX, pageTopY + pg.pageH - pageFooterH / 2);
        ctx.textAlign = 'right';
        ctx.fillText(`第 ${pg.pageNumber} 页 / 共 ${totalPages} 页`, sheetW - marginX, pageTopY + pg.pageH - pageFooterH / 2);
        ctx.textAlign = 'left';

        pageTopY += pg.pageH + pageGapH;
      });
    }

    out.toBlob((blob) => {
      if (!blob) {
        onToast?.(exportMode === 'storyboard' ? '生成故事版图片失败' : '生成分镜稿图片失败');
        return;
      }
      exportBlob = blob;
      revokeExportUrl();
      exportUrl = URL.createObjectURL(blob);
      elExportImg.src = exportUrl;
      const scopeDesc = exportScope === 'page'
        ? `第 ${currentPage + 1}/${totalPages} 页 · ${pagesToRender[0].entries.length} ${exportMode === 'storyboard' ? '格' : '镜'}`
        : `共 ${totalPages} 页 · ${shots.length} ${exportMode === 'storyboard' ? '格' : '镜'}`;
      elExportMeta.textContent = `${outW} × ${outH} px · ${scopeDesc}`;
      exportOverlay.classList.remove('hidden');
    }, 'image/png');
  }

  async function runAnimationVideoExport() {
    if (typeof onExportAnimationMp4 !== 'function') {
      onToast?.('当前环境未接入动画视频导出接口');
      return;
    }
    if (exportAbortCtrl) {
      exportAbortCtrl.abort();
      exportAbortCtrl = null;
    }
    const ctrl = new AbortController();
    exportAbortCtrl = ctrl;
    exportVideoBlob = null;
    exportVideoExt = 'mp4';
    revokeExportVideoUrl();
    syncExportModeUI();

    elExportMeta.textContent = '正在准备渲染...';
    elExportImg?.classList.add('hidden');
    elExportVideo?.classList.add('hidden');
    elExportProgress?.classList.remove('hidden');
    if (elExportProgressTitle) elExportProgressTitle.textContent = '正在逐帧渲染动画序列...';
    if (elExportProgressFill) elExportProgressFill.style.width = '0%';
    if (elExportProgressMeta) elExportProgressMeta.textContent = '0%';
    if (elDownloadExportBtn) elDownloadExportBtn.disabled = true;
    exportOverlay.classList.remove('hidden');

    try {
      const result = await onExportAnimationMp4({
        signal: ctrl.signal,
        onProgress: ({ current, total, phase, ratio }) => {
          if (ctrl.signal.aborted) return;
          const pct = Math.max(0, Math.min(100, Math.round((ratio ?? (total > 0 ? current / total : 0)) * 100)));
          if (elExportProgressFill) elExportProgressFill.style.width = `${pct}%`;
          if (elExportProgressTitle) {
            elExportProgressTitle.textContent = phase === 'mux' ? '正在封装视频文件...' : '正在逐帧渲染动画序列...';
          }
          if (elExportProgressMeta) {
            elExportProgressMeta.textContent = total > 0 ? `${pct}% · 第 ${current}/${total} 帧` : `${pct}%`;
          }
        },
      });
      if (ctrl.signal.aborted || !result?.blob) return;
      exportVideoBlob = result.blob;
      exportVideoExt = result.ext === 'webm' ? 'webm' : 'mp4';
      exportVideoUrl = URL.createObjectURL(result.blob);
      if (elExportVideo) {
        elExportVideo.src = exportVideoUrl;
        elExportVideo.classList.remove('hidden');
      }
      const mb = (result.blob.size / (1024 * 1024)).toFixed(2);
      const secText = Number.isFinite(result.duration) ? `${result.duration.toFixed(1)}s` : '';
      elExportMeta.textContent = `${result.width} × ${result.height} · ${result.fps || 24}fps · ${secText} · ${mb} MB · ${exportVideoExt.toUpperCase()}`;
      elExportProgress?.classList.add('hidden');
      if (elDownloadExportBtn) {
        elDownloadExportBtn.textContent = `下载 ${exportVideoExt.toUpperCase()}`;
        elDownloadExportBtn.disabled = false;
      }
      onToast?.(`动画序列 ${exportVideoExt.toUpperCase()} 已生成，可预览并下载`);
    } catch (err) {
      if (ctrl.signal.aborted || err?.name === 'AbortError') {
        elExportProgress?.classList.add('hidden');
        elExportMeta.textContent = '已取消导出';
        onToast?.('已取消动画序列导出');
      } else {
        console.error('[storyboard] export video failed:', err);
        elExportProgress?.classList.add('hidden');
        elExportMeta.textContent = '导出失败';
        onToast?.(err?.message || '导出动画序列失败，请稍后重试');
      }
    } finally {
      if (exportAbortCtrl === ctrl) exportAbortCtrl = null;
      if (elDownloadExportBtn && exportMode === 'video') {
        elDownloadExportBtn.disabled = !exportVideoBlob;
      }
    }
  }

  function openStoryboardSheetPreview(modeOverride = null) {
    if (modeOverride === 'sheet' || modeOverride === 'storyboard' || modeOverride === 'video') {
      exportMode = modeOverride;
    }
    if (exportMode === 'video') {
      syncExportModeUI();
      return runAnimationVideoExport();
    }
    if (exportAbortCtrl) {
      exportAbortCtrl.abort();
      exportAbortCtrl = null;
    }
    elExportProgress?.classList.add('hidden');
    elExportVideo?.pause();
    elExportVideo?.classList.add('hidden');
    elExportImg?.classList.remove('hidden');
    exportScope = 'all';
    syncExportModeUI();
    return renderStoryboardSheetPreview();
  }

  function downloadExportPng() {
    if (exportMode === 'video') {
      if (!exportVideoBlob) return;
      const a = document.createElement('a');
      const tmpUrl = URL.createObjectURL(exportVideoBlob);
      a.href = tmpUrl;
      const base = (modelKey.replace(/\.(glb|gltf)$/i, '') || 'animation').replace(/[\\/:*?"<>|]/g, '_');
      a.download = `${base}-animation-${Date.now()}.${exportVideoExt}`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(tmpUrl), 1500);
      onToast?.(`已下载动画序列 ${exportVideoExt.toUpperCase()}`);
      return;
    }
    if (!exportBlob) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(exportBlob);
    const base = (modelKey.replace(/\.(glb|gltf)$/i, '') || 'storyboard').replace(/[\\/:*?"<>|]/g, '_');
    const suffix = exportMode === 'storyboard' ? 'storyboard-board' : 'storyboard-sheet';
    a.download = `${base}-${suffix}-${Date.now()}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    onToast?.(exportMode === 'storyboard' ? '已下载故事版 PNG' : '已下载分镜稿 PNG');
  }

  /* ---------- 9. 一键导出所有已保存分镜 JSON / 导入 ---------- */
  function exportJson() {
    const models = collectAllSavedStoryboards();
    const modelNames = Object.keys(models);
    const totalShots = modelNames.reduce((sum, key) => sum + models[key].length, 0);
    if (!totalShots) {
      onToast?.('暂无已保存的分镜数据可导出');
      return;
    }
    const payload = {
      version: 2,
      type: 'glb-studio-storyboards',
      exportedAt: new Date().toISOString(),
      activeModelKey: modelKey,
      modelCount: modelNames.length,
      totalShots,
      models,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `glb-studio-storyboards-${Date.now()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    onToast?.(`已一键导出 ${modelNames.length} 个模型共 ${totalShots} 条分镜配置`);
  }

  function importJsonFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || ''));
        if (parsed && parsed.models && typeof parsed.models === 'object') {
          let importedModels = 0;
          let importedShots = 0;
          stopPlayback();
          Object.entries(parsed.models).forEach(([mKey, list]) => {
            if (!Array.isArray(list)) return;
            const valid = list.filter((item) => item && item.camera && Array.isArray(item.camera.position));
            if (!valid.length) return;
            try {
              localStorage.setItem(storageKey(mKey), JSON.stringify(valid));
            } catch {
              // 忽略存储受限场景
            }
            if (mKey === modelKey) {
              shots = valid;
              activeShotId = shots[0]?.id || null;
              currentPage = 0;
            }
            importedModels += 1;
            importedShots += valid.length;
          });
          if (!importedShots) {
            onToast?.('配置文件中未包含有效的分镜数据');
            return;
          }
          renderList();
          onToast?.(`已导入 ${importedModels} 个模型共 ${importedShots} 条分镜配置`);
          return;
        }
        const list = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.shots) ? parsed.shots : null);
        if (!list) {
          onToast?.('JSON 格式不正确');
          return;
        }
        stopPlayback();
        shots = list.filter((item) => item && item.camera && Array.isArray(item.camera.position));
        activeShotId = shots[0]?.id || null;
        currentPage = 0;
        saveShots();
        renderList();
        onToast?.(`已导入 ${shots.length} 条分镜`);
      } catch {
        onToast?.('分镜 JSON 解析失败');
      }
    };
    reader.readAsText(file);
  }

  /* ---------- 10. 收起 / 展开 ---------- */
  function setCollapsed(next) {
    collapsed = Boolean(next);
    writeCollapsedPref(collapsed);
    document.body.classList.toggle('storyboard-hidden', collapsed);
    panel.inert = collapsed;
    toggleBtn.innerHTML = `<span class="qi">${qingIconSvg(collapsed ? 'sidebar-right-open' : 'sidebar-right-close')}</span>`;
  }

  setCollapsed(collapsed);

  /* ---------- 11. 事件绑定 ---------- */

  elPropStyle.addEventListener('change', () => {
    propStyle = elPropStyle.value || PROP_STYLE_OPTIONS[0].key;
    syncPropCardUI();
  });
  elPropRole.addEventListener('change', () => {
    propRole = elPropRole.value || 'male';
    syncPropCardUI();
  });
  elPropHeight.addEventListener('change', () => {
    propHeight = elPropHeight.value || 'standard';
    syncPropCardUI();
  });
  elPropBuild.addEventListener('change', () => {
    propBuild = elPropBuild.value || 'standard';
    syncPropCardUI();
  });

  elPropColorAuto.addEventListener('click', () => {
    propColor = null;
    syncPropCardUI();
  });
  elPropSwatches.addEventListener('click', (e) => {
    const swatch = e.target.closest('.sb-color-swatch');
    if (!swatch) return;
    const hex = String(swatch.dataset.color || '').toLowerCase();
    propColor = propColor && propColor.toLowerCase() === hex ? null : hex;
    syncPropCardUI();
  });
  elPropColorPicker.addEventListener('input', () => {
    propColor = elPropColorPicker.value || null;
    syncPropCardUI();
  });
  elPropColorPicker.addEventListener('change', () => {
    propColor = elPropColorPicker.value || null;
    syncPropCardUI();
  });

  elPropClearBtn.addEventListener('click', () => onClearProps?.());
  elPropPoseBtn.addEventListener('click', () => {
    poseEditorOpen = !poseEditorOpen;
    refreshContextStrip();
    onPoseEditorStateChange?.(poseEditorOpen, activeJointKey);
  });
  elPropSnapBtn.addEventListener('click', () => onSnapSelectedPropToGround?.());
  elPropMoveBtn.addEventListener('click', () => {
    onSetTransformMode?.('translate');
    refreshContextStrip();
  });
  elPropRotBtn.addEventListener('click', () => {
    onSetTransformMode?.('rotate');
    refreshContextStrip();
  });
  elPropDelBtn.addEventListener('click', () => onRemoveSelectedProp?.());

  elPosePresets.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-pose-key]');
    if (!btn) return;
    onApplyRobotPosePreset?.(btn.dataset.poseKey);
    const ctx = getContext?.();
    syncPoseControls(ctx?.selectedPropPose, ctx?.selectedPropStyle);
  });
  elPoseResetBtn.addEventListener('click', () => {
    onResetRobotPose?.();
    const ctx = getContext?.();
    syncPoseControls(ctx?.selectedPropPose, ctx?.selectedPropStyle);
  });
  elPoseJointSelect.addEventListener('change', () => {
    activeJointKey = elPoseJointSelect.value || 'rightShoulder';
    const ctx = getContext?.();
    syncPoseControls(ctx?.selectedPropPose, ctx?.selectedPropStyle);
    onPoseEditorStateChange?.(poseEditorOpen, activeJointKey);
  });
  elPoseAxis1.addEventListener('input', () => {
    const val = Number(elPoseAxis1.value) || 0;
    const axis = elPoseAxis1.dataset.axis || 'x';
    elPoseAxisOut1.textContent = `${Math.round(val)}°`;
    onSetRobotJoint?.(activeJointKey, axis, val);
  });
  elPoseAxis2.addEventListener('input', () => {
    const val = Number(elPoseAxis2.value) || 0;
    const axis = elPoseAxis2.dataset.axis || 'z';
    elPoseAxisOut2.textContent = `${Math.round(val)}°`;
    onSetRobotJoint?.(activeJointKey, axis, val);
  });
  elPoseAxis3.addEventListener('input', () => {
    const val = Number(elPoseAxis3.value) || 0;
    const axis = elPoseAxis3.dataset.axis || 'y';
    elPoseAxisOut3.textContent = `${Math.round(val)}°`;
    onSetRobotJoint?.(activeJointKey, axis, val);
  });

  elGaitModes?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-gait-mode]');
    if (!btn) return;
    onSetPropGait?.({ mode: btn.dataset.gaitMode || 'off' }, { recordHistory: true });
    const ctx = getContext?.();
    syncGaitControls(ctx?.selectedPropGait);
  });
  elGaitPlayBtn?.addEventListener('click', () => {
    onTogglePropGaitPlay?.();
    const ctx = getContext?.();
    syncGaitControls(ctx?.selectedPropGait);
  });
  elGaitBakeBtn?.addEventListener('click', () => {
    onBakePropGaitPose?.();
    const ctx = getContext?.();
    syncPoseControls(ctx?.selectedPropPose, ctx?.selectedPropStyle);
    syncGaitControls(ctx?.selectedPropGait);
  });
  elGaitSpeed?.addEventListener('input', () => {
    const val = Number(elGaitSpeed.value) || 1.0;
    if (elGaitSpeedOut) elGaitSpeedOut.textContent = `${val.toFixed(1)}x`;
    onSetPropGait?.({ speed: val });
  });
  elGaitAmp?.addEventListener('input', () => {
    const val = Number(elGaitAmp.value) || 1.0;
    if (elGaitAmpOut) elGaitAmpOut.textContent = val.toFixed(2);
    onSetPropGait?.({ amplitude: val });
  });
  elGaitPhase?.addEventListener('input', () => {
    const val = Number(elGaitPhase.value) || 0;
    if (elGaitPhaseOut) elGaitPhaseOut.textContent = `${Math.round(val * 100)}%`;
    onSetPropGait?.({ phaseOffset: val });
  });
  elGaitSyncTimeline?.addEventListener('change', (e) => {
    onSetPropGait?.({ syncTimeline: Boolean(e.target.checked) }, { recordHistory: true });
  });

  elPropCard.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    stopPlayback();

    const startX = e.clientX;
    const startY = e.clientY;
    let dragging = false;
    let ghost = null;
    const cfg = getPropConfig();
    const info = PROP_STYLE_OPTIONS.find((item) => item.key === cfg.style) || PROP_STYLE_OPTIONS[0];
    const traitDesc = formatPropDescriptor(cfg.role, cfg.height, cfg.build);
    const previewColor = cfg.color || nextAutoColor || PROP_COLOR_PALETTE[0].hex;

    const ensureGhost = (x, y) => {
      if (!ghost) {
        ghost = document.createElement('div');
        ghost.className = 'sb-prop-drag-ghost';
        ghost.innerHTML = `<span class="sb-prop-drag-icon">${propStyleSvg(cfg.style, {
          color: previewColor,
          role: cfg.role,
          height: cfg.height,
          build: cfg.build,
        })}</span><span>松开放置：${info.label} · ${traitDesc}</span>`;
        document.body.appendChild(ghost);
      }
      ghost.style.left = `${x + 14}px`;
      ghost.style.top = `${y + 14}px`;
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      document.body.classList.remove('is-dragging-prop');
      elPropCard.classList.remove('is-dragging');
      if (ghost) {
        ghost.remove();
        ghost = null;
      }
      activeDragCleanup = null;
    };

    const onMove = (ev) => {
      if (!dragging && Math.hypot(ev.clientX - startX, ev.clientY - startY) > 5) {
        dragging = true;
        document.body.classList.add('is-dragging-prop');
        elPropCard.classList.add('is-dragging');
      }
      if (!dragging) return;
      ensureGhost(ev.clientX, ev.clientY);
      const overScene = Boolean(onPreviewPropDrag?.(cfg, ev.clientX, ev.clientY));
      ghost.classList.toggle('is-over-scene', overScene);
    };

    const onUp = (ev) => {
      const wasDragging = dragging;
      cleanup();
      if (wasDragging) {
        onDropProp?.(cfg, ev.clientX, ev.clientY);
      } else {
        onDropProp?.(cfg, null, null);
      }
    };

    const onCancel = () => {
      cleanup();
      onCancelPropDrag?.();
    };

    activeDragCleanup = onCancel;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  });

  elPropCard.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      stopPlayback();
      onDropProp?.(getPropConfig(), null, null);
    }
  });

  toggleBtn.addEventListener('click', () => setCollapsed(!collapsed));
  elAddBtn.addEventListener('click', addCurrentShot);
  elPlayBtn.addEventListener('click', togglePlayback);
  elSyncChk.addEventListener('change', () => {
    syncLayers = elSyncChk.checked;
  });
  elPrevPageBtn.addEventListener('click', () => goToPage(currentPage - 1));
  elNextPageBtn.addEventListener('click', () => goToPage(currentPage + 1));
  bindPageDropTarget(elPrevPageBtn, () => currentPage - 1);
  bindPageDropTarget(elNextPageBtn, () => currentPage + 1);
  elExportModeSel?.addEventListener('change', () => {
    exportMode = normalizeExportMode(elExportModeSel.value);
    syncExportModeUI();
  });
  elExportBtn.addEventListener('click', () => openStoryboardSheetPreview());
  elExportJsonBtn.addEventListener('click', exportJson);
  elImportJsonBtn.addEventListener('click', () => importInput.click());
  importInput.addEventListener('change', (e) => {
    const f = e.target.files?.[0];
    if (f) importJsonFile(f);
    e.target.value = '';
  });
  elClearBtn.addEventListener('click', () => {
    if (!shots.length) return;
    stopPlayback();
    shots = [];
    activeShotId = null;
    currentPage = 0;
    saveShots();
    renderList();
    onToast?.('已清空当前模型分镜');
  });

  elExportModeGroup?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-export-mode]');
    if (!btn) return;
    const nextMode = normalizeExportMode(btn.dataset.exportMode);
    if (nextMode === exportMode) return;
    if (nextMode !== 'video' && !shots.length) {
      onToast?.('请先记下至少一个分镜');
      return;
    }
    exportMode = nextMode;
    if (nextMode === 'video') {
      openStoryboardSheetPreview('video');
    } else {
      if (exportAbortCtrl) {
        exportAbortCtrl.abort();
        exportAbortCtrl = null;
      }
      elExportProgress?.classList.add('hidden');
      elExportVideo?.pause();
      syncExportModeUI();
      renderStoryboardSheetPreview();
    }
  });
  elExportCancelBtn?.addEventListener('click', () => {
    if (exportAbortCtrl) {
      exportAbortCtrl.abort();
    }
  });

  elExportScopeGroup.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-scope]');
    if (!btn) return;
    const nextScope = btn.dataset.scope === 'page' ? 'page' : 'all';
    if (nextScope === exportScope) return;
    exportScope = nextScope;
    renderStoryboardSheetPreview();
  });
  elDownloadExportBtn.addEventListener('click', downloadExportPng);
  elCloseExportBtn.addEventListener('click', closeExportOverlay);
  elCloseExportTop.addEventListener('click', closeExportOverlay);
  exportOverlay.addEventListener('click', (e) => {
    if (e.target === exportOverlay) closeExportOverlay();
  });

  syncExportModeUI();
  syncPropCardUI();
  renderList();
  refreshContextStrip();

  return {
    panel,
    toggleBtn,
    exportOverlay,
    pageSize: PAGE_SIZE,
    get shots() { return shots; },
    get currentPage() { return currentPage; },
    get totalPages() { return getTotalPages(); },
    goToPage,
    isCollapsed: () => collapsed,
    isPropCollapsed: () => propCollapsed,
    setPropCollapsed,
    isPoseEditorOpen: () => poseEditorOpen,
    getActiveJointKey: () => activeJointKey,
    selectPoseJoint(jointKey) {
      const style = getContext?.()?.selectedPropStyle || activePoseStyle || 'robot';
      const validJoint = getJointDefsForStyle(style).some((j) => j.key === jointKey)
        || DOLL_JOINT_DEFS.some((j) => j.key === jointKey)
        || ROBOT_JOINT_DEFS.some((j) => j.key === jointKey);
      if (!validJoint) return;
      activeJointKey = jointKey;
      poseEditorOpen = true;
      setActiveTab('props');
      refreshContextStrip();
      onPoseEditorStateChange?.(poseEditorOpen, activeJointKey);
    },
    isPlaying: () => isPlaying,
    isExportOpen: () => !exportOverlay.classList.contains('hidden'),
    closeExportOverlay,
    setCollapsed,
    getActiveShotId: () => activeShotId,
    getActiveShot: () => (activeShotId ? shots.find((s) => s.id === activeShotId) || null : null),
    getActiveShotLabel: () => {
      if (!activeShotId) return '';
      const idx = shots.findIndex((s) => s.id === activeShotId);
      return idx >= 0 ? `镜${padIndex(idx)}` : '';
    },
    clearActiveShot: () => {
      if (!activeShotId) return;
      activeShotId = null;
      syncActiveCardUI();
    },
    setActiveShotRoll: (rollDeg, newQuatArray = null, thumbnail = '') => {
      if (!activeShotId) return null;
      const idx = shots.findIndex((s) => s.id === activeShotId);
      if (idx < 0) return null;
      const shot = shots[idx];
      if (!shot.camera) return null;
      const cleanRoll = Math.abs(rollDeg) < 0.05 ? 0 : Math.max(-180, Math.min(180, Math.round(rollDeg)));
      shot.camera.roll = cleanRoll;
      if (Array.isArray(newQuatArray) && newQuatArray.length === 4) {
        shot.camera.quaternion = newQuatArray;
      }
      if (thumbnail) {
        shot.thumbnail = thumbnail;
      }
      saveShots();

      const row = elList.querySelector(`[data-shot-id="${shot.id}"]`);
      if (row) {
        const metaEl = row.querySelector('.sb-lens-meta');
        if (metaEl) {
          const focalVal = Math.round(shot.camera?.focal || 24);
          const modeVal = shot.camera?.camMode === 'fly' ? '漫游' : '轨道';
          const rollText = Math.abs(cleanRoll) >= 1 ? ` · ${cleanRoll > 0 ? '+' : ''}${cleanRoll}°` : '';
          const perspMeta = getShotPerspectiveMeta(shot);
          const perspTag = perspMeta ? ` · ${perspMeta.name}` : '';
          const frameVal = shot.camera?.sensorFrameLabel || '';
          metaEl.textContent = `${focalVal}mm · ${modeVal}${rollText}${perspTag}`;
          metaEl.title = [
            `${focalVal}mm`,
            frameVal,
            modeVal,
            rollText ? rollText.slice(3) : '',
            perspMeta ? `透视：${perspMeta.detailText}` : '',
          ].filter(Boolean).join(' · ');
        }
        if (thumbnail) {
          const thumbBtn = row.querySelector('.sb-thumb-btn');
          if (thumbBtn) {
            let img = thumbBtn.querySelector('img');
            if (!img) {
              img = document.createElement('img');
              img.alt = `镜${padIndex(idx)} ${shot.shotSize}`;
              const placeholder = thumbBtn.querySelector('.sb-thumb-placeholder');
              if (placeholder) placeholder.remove();
              thumbBtn.prepend(img);
            }
            img.src = thumbnail;
          }
          const cThumbBtn = row.querySelector('.sb-cover-thumb');
          if (cThumbBtn) {
            let cImg = cThumbBtn.querySelector('img');
            if (!cImg) {
              cImg = document.createElement('img');
              cImg.alt = `镜${padIndex(idx)} ${shot.shotSize || '全景'}`;
              const cFallback = cThumbBtn.querySelector('.sb-cover-fallback, .sb-thumb-fallback');
              if (cFallback) cFallback.remove();
              cThumbBtn.prepend(cImg);
            }
            cImg.src = thumbnail;
          }
        }
      }
      return shot;
    },
    setModelKey(nextKey) {
      stopPlayback();
      modelKey = nextKey || 'default';
      shots = loadShotsForKey(modelKey);
      activeShotId = null;
      currentPage = 0;
      renderList();
      refreshContextStrip();
      aiStoryboardPanel.setModelKey(modelKey);
    },
    addCurrentShot,
    activateShot,
    stopPlayback,
    refreshContextStrip,
    updateShotRowUI,
    openStoryboardSheetPreview,
    getExportMode: () => exportMode,
    setExportMode: (mode) => {
      exportMode = normalizeExportMode(mode);
      syncExportModeUI();
    },
    getActiveTab: () => activeTab,
    setActiveTab,
    getPanelMode: () => panelMode,
    setPanelMode,
    getAiPanel: () => aiStoryboardPanel,
    ...storyboardActionApi,
    refreshPolyforkPlacedList() {
      polyforkTab.refreshPlacedList();
      syncPolyforkTabCount();
    },
    syncPolyforkTransformUI() {
      polyforkTab.syncTransformUI();
    },
    syncExternalPlaybackState(playing) {
      isPlaying = Boolean(playing);
      if (!isPlaying) {
        clearTimeout(playTimer);
        playTimer = 0;
      }
      syncPlayButton();
    },
    highlightShotFromTimeline(shotId) {
      const idx = shots.findIndex((s) => s.id === shotId);
      if (idx < 0) return;
      activeShotId = shotId;
      const targetPage = Math.floor(idx / PAGE_SIZE);
      if (targetPage !== currentPage) {
        currentPage = targetPage;
        renderList();
      } else {
        syncActiveCardUI();
      }
      const card = elList.querySelector(`[data-shot-id="${shotId}"]`);
      card?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      refreshContextStrip();
    },
    reorderShotById(shotId, rawToIdx) {
      const fromIdx = shots.findIndex((s) => s.id === shotId);
      if (fromIdx < 0) return false;
      reorderShot(fromIdx, rawToIdx);
      return true;
    },
    setShotSize(shotId, shotSize, { applyCamera = false } = {}) {
      const idx = shots.findIndex((s) => s.id === shotId);
      if (idx < 0) return null;
      const shot = shots[idx];
      const nextSize = String(shotSize || '').trim() || '全景';
      shot.shotSize = nextSize;
      activeShotId = shot.id;
      const targetPage = Math.floor(idx / PAGE_SIZE);
      if (targetPage !== currentPage) {
        currentPage = targetPage;
        renderList();
      } else {
        updateShotRowUI(shot.id);
        syncActiveCardUI();
      }
      saveShots();
      if (applyCamera && onChangeShotSize) {
        onChangeShotSize(shot, {
          onUpdated: (patch = {}) => {
            if (patch.camera) shot.camera = patch.camera;
            if (patch.thumbnail) shot.thumbnail = patch.thumbnail;
            if (typeof patch.subjectLabel === 'string' && !shot.subjectLabel) {
              shot.subjectLabel = patch.subjectLabel;
            }
            if (typeof patch.subjectKind === 'string' && !shot.subjectKind) {
              shot.subjectKind = patch.subjectKind;
            }
            saveShots();
            updateShotRowUI(shot.id);
            refreshContextStrip();
          },
        });
      }
      refreshContextStrip();
      onToast?.(`已将镜${padIndex(idx)}景别同步为「${nextSize}」`);
      return shot;
    },
    setShotCameraMove(shotId, moveName, { preview = false } = {}) {
      const idx = shots.findIndex((s) => s.id === shotId);
      if (idx < 0) return null;
      const shot = shots[idx];
      const norm = normalizeCameraMove(moveName);
      shot.cameraMove = norm;
      activeShotId = shot.id;
      const targetPage = Math.floor(idx / PAGE_SIZE);
      if (targetPage !== currentPage) {
        currentPage = targetPage;
        renderList();
      } else {
        updateShotRowUI(shot.id);
        syncActiveCardUI();
      }
      saveShots();
      if (preview) {
        onChangeShotMove?.(shot);
      }
      refreshContextStrip();
      onToast?.(`已将镜${padIndex(idx)}运镜同步为「${norm}」`);
      return shot;
    },
    setShotDuration(shotId, secVal) {
      const idx = shots.findIndex((s) => s.id === shotId);
      if (idx < 0) return null;
      const shot = shots[idx];
      const clamped = Math.max(0.5, Math.min(30, Math.round(Number(secVal) * 10) / 10));
      const label = `${clamped.toFixed(1)}s`;
      shot.duration = label;
      activeShotId = shot.id;
      const targetPage = Math.floor(idx / PAGE_SIZE);
      if (targetPage === currentPage) {
        updateShotRowUI(shot.id);
        syncActiveCardUI();
      }
      saveShots();
      return shot;
    },
    dispose() {
      activeDragCleanup?.();
      if (exportAbortCtrl) {
        exportAbortCtrl.abort();
        exportAbortCtrl = null;
      }
      stopPlayback();
      revokeExportUrl();
      revokeExportVideoUrl();
      polyforkTab.dispose();
      aiStoryboardPanel.dispose();
      panel.remove();
      toggleBtn.remove();
      importInput.remove();
      exportOverlay.remove();
    },
  };
}

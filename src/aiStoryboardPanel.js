/* ============================================================
 * AI 分镜对话面板模块（src/aiStoryboardPanel.js）
 * - 独立模块，便于后续针对性扩展提示词模板、历史会话管理、场景联动等功能
 * - 对接服务端 /api/ai-storyboard/* 接口（调用 Google AI Studio / Gemini API，并动态加载 .agents/skills）
 * - 支持：
 *   1. 新建对话 & 对话历史抽屉（切换 / 删除 / 清空全部 / localStorage 自动持久化）
 *   2. 紧凑型模型下拉列表（为新建对话与历史记录留出充足空间）
 *   3. 完整安全 Markdown 渲染（表格、标题、引用、任务列表、嵌套列表、代码块一键复制、行内格式、链接）
 *   4. `glb-action` 场景指令卡片（一键执行或自动执行，直接驱动分镜/景别/运镜/时间轴/环境）
 *   5. 文本、图片、文档上传、拖拽上传、剪贴板粘贴图片与 3D 视窗截帧引用
 * ==========================================================*/
import { qingIconSvg } from './qingicon.js';
import { createCustomSelectTrigger, openCustomSelectMenu } from './customSelect.js';
import {
  executeGlbActions,
  parseGlbActionPayload,
  summarizeGlbAction,
} from './aiSceneActions.js';

const LEGACY_STORAGE_PREFIX = 'glb_studio_ai_storyboard_v1:';
const SESSIONS_STORAGE_PREFIX = 'glb_studio_ai_sessions_v2:';
const MODEL_PREF_KEY = 'glb_studio_ai_storyboard_model_v1';
const AUTO_EXEC_PREF_KEY = 'glb_studio_ai_auto_exec_v1';
const MAX_SESSIONS = 30;
const MAX_ATTACHMENT_COUNT = 8;
const MAX_BINARY_BYTES = 12 * 1024 * 1024;
const MAX_TEXT_BYTES = 1.5 * 1024 * 1024;

// 默认模型列表（会在初始化时与服务端 /api/ai-storyboard/models 同步）
const FALLBACK_MODELS = [
  {
    id: 'gemini-helium',
    label: 'Gemini Helium',
    shortLabel: 'Helium',
    tag: '推荐',
    desc: '均衡快速，支持图文与文档多模态分镜分析',
  },
  {
    id: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen',
    shortLabel: 'Hydrogen',
    tag: '推理',
    desc: '适合复杂剧情拆解、连续镜头调度与长文本',
  },
  {
    id: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash Lite',
    shortLabel: 'Flash Lite',
    tag: '轻量',
    desc: '极速响应，适合快速润色与简短分镜建议',
  },
];

const TEXT_EXTENSIONS = new Set([
  'txt', 'md', 'markdown', 'json', 'csv', 'tsv', 'srt', 'vtt', 'xml', 'yaml', 'yml',
  'html', 'htm', 'css', 'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'py', 'log', 'ini', 'sql',
]);

function uid(prefix = 'ai') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n}B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)}KB`;
  return `${(n / (1024 * 1024)).toFixed(1)}MB`;
}

function formatRelativeTime(ts) {
  const diffSec = Math.max(0, Math.floor((Date.now() - Number(ts || 0)) / 1000));
  if (diffSec < 60) return '刚刚';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}分钟前`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}小时前`;
  const d = new Date(ts);
  const p = (v) => String(v).padStart(2, '0');
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function shortModelLabel(model) {
  if (!model) return '模型';
  if (model.shortLabel) return model.shortLabel;
  return String(model.label || model.id || '模型')
    .replace(/^Gemini\s+/i, '')
    .replace(/^4\s+/, '')
    .replace(/^3\.5\s+/, '');
}

function makeSessionTitle(msgs) {
  const firstUser = (msgs || []).find((m) => m && m.role === 'user');
  if (!firstUser) return '新对话';
  const rawText = String(firstUser.text || '').replace(/\s+/g, ' ').trim();
  if (rawText) return rawText.length > 18 ? `${rawText.slice(0, 18)}…` : rawText;
  const attName = firstUser.attachments?.[0]?.name;
  if (attName) return `附件：${attName.slice(0, 14)}`;
  return '新对话';
}

function readPref(key, fallback = '') {
  try {
    const val = localStorage.getItem(key);
    return val === null ? fallback : val;
  } catch {
    return fallback;
  }
}

function writePref(key, val) {
  try {
    localStorage.setItem(key, String(val));
  } catch {
    // 忽略存储受限
  }
}

function sanitizeMessagesForStorage(messages) {
  return (Array.isArray(messages) ? messages : []).slice(-40).map((m) => ({
    id: m.id,
    role: m.role,
    text: m.text || '',
    thought: m.thought || '',
    model: m.model || '',
    ts: m.ts || Date.now(),
    attachments: Array.isArray(m.attachments)
      ? m.attachments.map((a) => ({
        id: a.id,
        name: a.name,
        mimeType: a.mimeType,
        size: a.size,
        kind: a.kind,
        textContent: a.kind === 'text' ? String(a.textContent || '').slice(0, 8000) : undefined,
      }))
      : [],
    referencedObjects: Array.isArray(m.referencedObjects)
      ? m.referencedObjects.map((o) => ({
        label: o.label || '',
        rawName: o.rawName || '',
        kind: o.kind || 'object',
        meshIndex: typeof o.meshIndex === 'number' ? o.meshIndex : -1,
        isProp: Boolean(o.isProp),
        isPolyfork: Boolean(o.isPolyfork),
        isAgent: Boolean(o.isAgent),
        polyforkId: o.polyforkId || '',
        polyforkSeq: o.polyforkSeq ?? null,
        position: Array.isArray(o.position) ? o.position.slice(0, 3) : null,
        center: Array.isArray(o.center) ? o.center.slice(0, 3) : null,
        size: Array.isArray(o.size) ? o.size.slice(0, 3) : null,
      }))
      : [],
    tokens: Array.isArray(m.tokens)
      ? m.tokens.map((t) => (
        t?.type === 'ref'
          ? { type: 'ref', label: String(t.label || ''), refKey: String(t.refKey || '') }
          : { type: 'text', text: String(t?.text || '') }
      ))
      : undefined,
    actionStates: m.actionStates && typeof m.actionStates === 'object' ? { ...m.actionStates } : undefined,
  }));
}

function sessionsStorageKey(modelKey) {
  return `${SESSIONS_STORAGE_PREFIX}${modelKey || 'default'}`;
}

function loadSessionsStore(modelKey, defaultModelId) {
  try {
    const raw = localStorage.getItem(sessionsStorageKey(modelKey));
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.sessions)) {
        const clean = parsed.sessions
          .filter((s) => s && typeof s.id === 'string' && Array.isArray(s.messages))
          .slice(0, MAX_SESSIONS);
        if (clean.length) {
          return {
            activeId: clean.some((s) => s.id === parsed.activeId) ? parsed.activeId : clean[0].id,
            sessions: clean.map((s) => ({
              ...s,
              lastInteractionId: typeof s.lastInteractionId === 'string' ? s.lastInteractionId : '',
              skillSent: Boolean(s.skillSent),
              lastModelId: typeof s.lastModelId === 'string' ? s.lastModelId : (s.modelId || ''),
            })),
          };
        }
      }
    }
  } catch {
    // 忽略损坏数据
  }

  // 兼容迁移旧版单会话记录
  try {
    const legacyRaw = localStorage.getItem(`${LEGACY_STORAGE_PREFIX}${modelKey || 'default'}`);
    if (legacyRaw) {
      const legacyMsgs = JSON.parse(legacyRaw);
      if (Array.isArray(legacyMsgs) && legacyMsgs.length > 0) {
        const migrated = {
          id: uid('sess'),
          title: makeSessionTitle(legacyMsgs),
          modelId: defaultModelId,
          lastInteractionId: '',
          skillSent: false,
          lastModelId: '',
          createdAt: Date.now(),
          updatedAt: Date.now(),
          messages: sanitizeMessagesForStorage(legacyMsgs),
        };
        return { activeId: migrated.id, sessions: [migrated] };
      }
    }
  } catch {
    // 忽略旧版迁移错误
  }

  const fresh = {
    id: uid('sess'),
    title: '新对话',
    modelId: defaultModelId,
    lastInteractionId: '',
    skillSent: false,
    lastModelId: '',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    messages: [],
  };
  return { activeId: fresh.id, sessions: [fresh] };
}

function saveSessionsStore(modelKey, store) {
  try {
    const payload = {
      activeId: store.activeId,
      sessions: store.sessions.slice(0, MAX_SESSIONS).map((s) => ({
        id: s.id,
        title: s.title || '新对话',
        modelId: s.modelId || '',
        lastInteractionId: typeof s.lastInteractionId === 'string' ? s.lastInteractionId : '',
        skillSent: Boolean(s.skillSent),
        lastModelId: typeof s.lastModelId === 'string' ? s.lastModelId : '',
        createdAt: s.createdAt || Date.now(),
        updatedAt: s.updatedAt || Date.now(),
        messages: sanitizeMessagesForStorage(s.messages),
      })),
    };
    localStorage.setItem(sessionsStorageKey(modelKey), JSON.stringify(payload));
  } catch {
    // 忽略配额限制
  }
}

function isTextLikeFile(file) {
  const mime = String(file.type || '').toLowerCase();
  if (mime.startsWith('text/')) return true;
  if (mime === 'application/json' || mime === 'application/xml' || mime === 'application/javascript') return true;
  const ext = String(file.name || '').split('.').pop()?.toLowerCase() || '';
  return TEXT_EXTENSIONS.has(ext);
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`读取文件失败：${file.name}`));
    reader.readAsDataURL(file);
  });
}

function readFileAsText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`读取文本失败：${file.name}`));
    reader.readAsText(file, 'utf-8');
  });
}

async function fileToAttachment(file, { forceImage = false } = {}) {
  const name = String(file.name || (forceImage ? `截图_${Date.now()}.png` : '未命名文件'));
  const size = Number(file.size) || 0;
  const mimeType = String(file.type || (forceImage ? 'image/png' : 'application/octet-stream')).toLowerCase();

  if (mimeType.startsWith('image/') || forceImage) {
    if (size > MAX_BINARY_BYTES) {
      throw new Error(`图片「${name}」超过 ${formatBytes(MAX_BINARY_BYTES)} 上限`);
    }
    const dataUrl = await readFileAsDataUrl(file);
    return {
      id: uid('img'),
      name,
      mimeType: mimeType.startsWith('image/') ? mimeType : 'image/png',
      size,
      kind: 'image',
      previewUrl: dataUrl,
      dataBase64: dataUrl,
    };
  }

  if (isTextLikeFile(file)) {
    if (size > MAX_TEXT_BYTES) {
      throw new Error(`文本文件「${name}」超过 ${formatBytes(MAX_TEXT_BYTES)} 上限`);
    }
    const textContent = await readFileAsText(file);
    return {
      id: uid('txt'),
      name,
      mimeType: mimeType || 'text/plain',
      size,
      kind: 'text',
      textContent,
    };
  }

  if (size > MAX_BINARY_BYTES) {
    throw new Error(`文件「${name}」超过 ${formatBytes(MAX_BINARY_BYTES)} 上限`);
  }

  const dataUrl = await readFileAsDataUrl(file);
  return {
    id: uid('file'),
    name,
    mimeType: mimeType || 'application/octet-stream',
    size,
    kind: 'binary',
    dataBase64: dataUrl,
  };
}

/* ============================================================
 * 安全 Markdown 渲染引擎（纯 DOM 构建，杜绝 innerHTML 注入）
 * 支持：标题、粗斜体、删除线、行内代码、安全链接、表格、
 *      引用块、分割线、任务列表、有序/无序列表、代码块复制、glb-action 指令卡片
 * ==========================================================*/
function appendInlineFormatted(parent, rawLine) {
  const line = String(rawLine || '');
  const tokenRegex = /(\*\*[^*]+\*\*|~~[^~]+~~|`[^`]+`|\[[^\]]+\]\((https?:\/\/[^\s)]+)\)|\*[^*\s][^*]*\*)/g;
  let lastIndex = 0;
  let match;

  while ((match = tokenRegex.exec(line)) !== null) {
    if (match.index > lastIndex) {
      parent.appendChild(document.createTextNode(line.slice(lastIndex, match.index)));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      const strong = document.createElement('strong');
      appendInlineFormatted(strong, token.slice(2, -2));
      parent.appendChild(strong);
    } else if (token.startsWith('~~') && token.endsWith('~~')) {
      const del = document.createElement('del');
      del.textContent = token.slice(2, -2);
      parent.appendChild(del);
    } else if (token.startsWith('`') && token.endsWith('`')) {
      const code = document.createElement('code');
      code.className = 'ai-sb-inline-code';
      code.textContent = token.slice(1, -1);
      parent.appendChild(code);
    } else if (token.startsWith('[') && match[2]) {
      const closeBracket = token.indexOf('](');
      const label = token.slice(1, closeBracket);
      const a = document.createElement('a');
      a.className = 'ai-sb-md-link';
      a.href = match[2];
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = label;
      parent.appendChild(a);
    } else if (token.startsWith('*') && token.endsWith('*')) {
      const em = document.createElement('em');
      em.textContent = token.slice(1, -1);
      parent.appendChild(em);
    } else {
      parent.appendChild(document.createTextNode(token));
    }
    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < line.length) {
    parent.appendChild(document.createTextNode(line.slice(lastIndex)));
  }
}

function splitTableRow(rowLine) {
  let raw = String(rowLine || '').trim();
  if (raw.startsWith('|')) raw = raw.slice(1);
  if (raw.endsWith('|')) raw = raw.slice(0, -1);
  return raw.split('|').map((cell) => cell.trim());
}

function isTableSeparatorRow(line) {
  const cells = splitTableRow(line);
  return cells.length >= 2 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

function getTableAlign(sepCell) {
  const s = String(sepCell || '').trim();
  if (s.startsWith(':') && s.endsWith(':')) return 'center';
  if (s.endsWith(':')) return 'right';
  return 'left';
}

function createCopyButton(getText, label = '复制') {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'ai-sb-copy-btn';
  btn.innerHTML = `<span class="qi">${qingIconSvg('copy')}</span><span>${label}</span>`;
  btn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(getText());
      btn.innerHTML = `<span class="qi">${qingIconSvg('check')}</span><span>已复制</span>`;
      setTimeout(() => {
        btn.innerHTML = `<span class="qi">${qingIconSvg('copy')}</span><span>${label}</span>`;
      }, 1400);
    } catch {
      // 忽略剪贴板权限错误
    }
  });
  return btn;
}

function openImageLightbox(src, title = '') {
  const existing = document.getElementById('aiSbImageLightbox');
  if (existing) existing.remove();

  const overlay = document.createElement('div');
  overlay.id = 'aiSbImageLightbox';
  overlay.className = 'overlay ai-sb-lightbox';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');

  const card = document.createElement('div');
  card.className = 'ai-sb-lightbox-card';

  const head = document.createElement('div');
  head.className = 'ai-sb-lightbox-head';
  const lbl = document.createElement('span');
  lbl.textContent = title || '图片预览';
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'btn ghost icon-only';
  closeBtn.title = '关闭';
  closeBtn.innerHTML = `<span class="qi">${qingIconSvg('close')}</span>`;
  head.append(lbl, closeBtn);

  const img = document.createElement('img');
  img.src = src;
  img.alt = title || '预览图片';

  card.append(head, img);
  overlay.appendChild(card);

  const close = () => {
    window.removeEventListener('keydown', onKey);
    overlay.remove();
  };
  const onKey = (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
    }
  };
  closeBtn.addEventListener('click', close);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });
  window.addEventListener('keydown', onKey);
  document.body.appendChild(overlay);
}

/**
 * 创建 AI 分镜对话面板实例
 */
export function createAiStoryboardPanel(options = {}) {
  const {
    getContext,
    getShots,
    storyboardApi,
    onToast,
  } = options;

  let modelKey = 'default';
  let models = [...FALLBACK_MODELS];
  let selectedModelId = readPref(MODEL_PREF_KEY, FALLBACK_MODELS[0].id);
  if (!models.some((m) => m.id === selectedModelId)) {
    selectedModelId = models[0].id;
  }

  let autoExecActions = readPref(AUTO_EXEC_PREF_KEY, '0') === '1';
  let store = loadSessionsStore(modelKey, selectedModelId);
  let historyOpen = false;
  let clearAllArmed = false;
  let clearAllTimer = 0;

  let pendingAttachments = [];
  const inlineRefMap = new Map();
  let lastSavedRange = null;
  let mentionState = { open: false, items: [], activeIndex: 0, queryRange: null, query: '' };
  let isStreaming = false;
  let abortCtrl = null;
  const loadedSkills = [];

  function getActiveSession() {
    let sess = store.sessions.find((s) => s.id === store.activeId);
    if (!sess) {
      sess = {
        id: uid('sess'),
        title: '新对话',
        modelId: selectedModelId,
        lastInteractionId: '',
        skillSent: false,
        lastModelId: '',
        createdAt: Date.now(),
        updatedAt: Date.now(),
        messages: [],
      };
      store.sessions.unshift(sess);
      store.activeId = sess.id;
    }
    return sess;
  }

  function persistStore() {
    saveSessionsStore(modelKey, store);
  }

  /* ---------- 1. 构建 DOM 结构 ---------- */
  const root = document.createElement('div');
  root.id = 'sbAiPane';
  root.className = 'sb-view-layer sb-view-ai';
  root.setAttribute('role', 'region');
  root.setAttribute('aria-label', 'AI分镜对话面板');
  root.setAttribute('aria-hidden', 'true');

  root.innerHTML = `
    <div class="ai-sb-topbar">
      <div class="ai-sb-model-wrap" id="aiSbModelWrap"></div>
      <div class="ai-sb-top-actions">
        <button type="button" class="ai-sb-icon-act" id="aiSbNewChatBtn" title="新建对话">
          <span class="qi">${qingIconSvg('plus')}</span>
          <span>新建</span>
        </button>
        <button type="button" class="ai-sb-icon-act" id="aiSbHistoryBtn" title="查看对话历史" aria-expanded="false" aria-controls="aiSbHistoryDrawer">
          <span class="qi">${qingIconSvg('history')}</span>
          <span>历史</span>
        </button>
      </div>
    </div>

    <div class="ai-sb-history-drawer hidden" id="aiSbHistoryDrawer" role="region" aria-label="对话历史">
      <div class="ai-sb-history-head">
        <span class="ai-sb-history-title" id="aiSbHistoryCount">对话历史</span>
        <button type="button" class="ai-sb-history-clear" id="aiSbClearAllBtn" title="清空当前模型全部历史记录">清空全部</button>
      </div>
      <div class="ai-sb-history-list" id="aiSbHistoryList"></div>
    </div>

    <div class="ai-sb-dropzone" id="aiSbDropzone" aria-hidden="true">
      <div class="ai-sb-dropzone-inner">
        <span class="qi">${qingIconSvg('upload')}</span>
        <span>松开以添加图片或文件</span>
      </div>
    </div>

    <div class="ai-sb-messages-wrap">
      <div class="ai-sb-messages" id="aiSbMessages" role="log" aria-live="polite"></div>
      <div class="ai-sb-msg-rail is-empty" id="aiSbMsgRail" aria-label="提问导航"></div>
      <div class="ai-sb-msg-preview hidden" id="aiSbMsgPreview" role="tooltip" aria-hidden="true"></div>
    </div>

    <div class="ai-sb-composer">
      <div class="ai-sb-attach-strip hidden" id="aiSbAttachStrip" aria-label="待发送附件"></div>
      <div class="ai-sb-mention-pop hidden" id="aiSbMentionPop" role="listbox" aria-label="引用场景物体"></div>
      <div class="ai-sb-input-box">
        <div
          id="aiSbInput"
          class="ai-sb-textarea ai-sb-editor"
          contenteditable="true"
          role="textbox"
          aria-multiline="true"
          spellcheck="false"
          data-placeholder="描述想构建的分镜或运镜，输入 @ 可引用物体…"
          aria-label="输入分镜对话内容"
        ></div>
        <div class="ai-sb-input-actions">
          <div class="ai-sb-tool-btns">
            <button type="button" class="ai-sb-tool-btn" id="aiSbAttachImgBtn" title="上传图片（支持多选、粘贴或拖拽）">
              <span class="qi">${qingIconSvg('image')}</span>
              <span>图片</span>
            </button>
            <button type="button" class="ai-sb-tool-btn" id="aiSbAttachFileBtn" title="上传文件（PDF / TXT / MD / JSON / 字幕 / 音视频）">
              <span class="qi">${qingIconSvg('paperclip')}</span>
              <span>文件</span>
            </button>
            <button type="button" class="ai-sb-tool-btn" id="aiSbCaptureBtn" title="抓取当前 3D 视窗画面作为参考图">
              <span class="qi">${qingIconSvg('camera')}</span>
              <span>截帧</span>
            </button>
            <button type="button" class="ai-sb-tool-btn ai-sb-ref-btn" id="aiSbRefObjBtn" title="将当前选中物体插入到输入框（或输入 @ 选择）" disabled>
              <span class="qi">${qingIconSvg('focus')}</span>
              <span>引用</span>
            </button>
          </div>
          <button type="button" class="ai-sb-send-btn" id="aiSbSendBtn" title="发送（Enter）" aria-label="发送">
            <span class="qi" id="aiSbSendIcon">${qingIconSvg('send')}</span>
          </button>
        </div>
      </div>
      <div class="ai-sb-composer-hint">
        <label class="ai-sb-auto-exec" title="开启后，AI 生成的场景指令块将自动应用到 3D 视窗与分镜面板">
          <input type="checkbox" id="aiSbAutoExecChk" ${autoExecActions ? 'checked' : ''} />
          <span>自动执行场景指令</span>
        </label>
        <span id="aiSbCtxHint">已关联当前场景</span>
      </div>
    </div>

    <input type="file" id="aiSbImageInput" accept="image/*" multiple hidden />
    <input type="file" id="aiSbFileInput" accept=".pdf,.txt,.md,.markdown,.json,.csv,.tsv,.srt,.vtt,.xml,.yaml,.yml,.html,.css,.js,.ts,.py,audio/*,video/*,image/*" multiple hidden />
  `;

  const elModelWrap = root.querySelector('#aiSbModelWrap');
  const elNewChatBtn = root.querySelector('#aiSbNewChatBtn');
  const elHistoryBtn = root.querySelector('#aiSbHistoryBtn');
  const elHistoryDrawer = root.querySelector('#aiSbHistoryDrawer');
  const elHistoryCount = root.querySelector('#aiSbHistoryCount');
  const elClearAllBtn = root.querySelector('#aiSbClearAllBtn');
  const elHistoryList = root.querySelector('#aiSbHistoryList');
  const elDropzone = root.querySelector('#aiSbDropzone');
  const elMessages = root.querySelector('#aiSbMessages');
  const elMsgRail = root.querySelector('#aiSbMsgRail');
  const elMsgPreview = root.querySelector('#aiSbMsgPreview');
  const elMessagesWrap = elMessages.parentElement;
  const elAttachStrip = root.querySelector('#aiSbAttachStrip');
  const elMentionPop = root.querySelector('#aiSbMentionPop');
  const elInput = root.querySelector('#aiSbInput');
  const elAttachImgBtn = root.querySelector('#aiSbAttachImgBtn');
  const elAttachFileBtn = root.querySelector('#aiSbAttachFileBtn');
  const elCaptureBtn = root.querySelector('#aiSbCaptureBtn');
  const elRefObjBtn = root.querySelector('#aiSbRefObjBtn');
  const elSendBtn = root.querySelector('#aiSbSendBtn');
  const elSendIcon = root.querySelector('#aiSbSendIcon');
  const elAutoExecChk = root.querySelector('#aiSbAutoExecChk');
  const elCtxHint = root.querySelector('#aiSbCtxHint');
  const elImageInput = root.querySelector('#aiSbImageInput');
  const elFileInput = root.querySelector('#aiSbFileInput');

  /* ---------- 2. 紧凑型模型下拉列表 ---------- */
  function getSelectedModelObj() {
    return models.find((m) => m.id === selectedModelId) || models[0];
  }

  const modelTrigger = createCustomSelectTrigger({
    className: 'ai-sb-model-trigger',
    label: shortModelLabel(getSelectedModelObj()),
    title: '切换 Google AI Studio 模型',
    ariaLabel: '选择 AI 分镜模型',
  });
  elModelWrap.appendChild(modelTrigger.button);

  function syncModelTriggerLabel() {
    const m = getSelectedModelObj();
    modelTrigger.textEl.textContent = shortModelLabel(m);
    modelTrigger.button.title = m ? `${m.label}${m.desc ? ` · ${m.desc}` : ''}` : '切换模型';
  }

  function setSelectedModel(nextId) {
    const hit = models.find((m) => m.id === nextId);
    if (!hit) return;
    selectedModelId = hit.id;
    writePref(MODEL_PREF_KEY, hit.id);
    const sess = getActiveSession();
    sess.modelId = hit.id;
    persistStore();
    syncModelTriggerLabel();
  }

  modelTrigger.button.addEventListener('click', () => {
    openCustomSelectMenu(modelTrigger.button, {
      groups: [
        {
          label: 'Google AI Studio 模型',
          items: models.map((m) => ({
            value: m.id,
            label: m.tag ? `${m.label} · ${m.tag}` : m.label,
            title: m.desc || m.id,
          })),
        },
      ],
      value: selectedModelId,
      minWidth: 230,
      onSelect: (val) => {
        setSelectedModel(val);
        onToast?.(`已切换模型：${getSelectedModelObj().label}`);
      },
    });
  });

  async function fetchServerModels() {
    try {
      const res = await fetch('/api/ai-storyboard/models');
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data?.models) && data.models.length > 0) {
        models = data.models;
        if (!models.some((m) => m.id === selectedModelId)) {
          selectedModelId = data.defaultModel && models.some((m) => m.id === data.defaultModel)
            ? data.defaultModel
            : models[0].id;
        }
        syncModelTriggerLabel();
      }
      if (Array.isArray(data?.skills)) {
        loadedSkills.splice(0, loadedSkills.length, ...data.skills);
        syncContextHint();
      }
    } catch {
      // 保留内置默认列表
    }
  }

  /* ---------- 3. 对话历史抽屉与新建对话 ---------- */
  function setHistoryOpen(open) {
    historyOpen = Boolean(open);
    elHistoryDrawer.classList.toggle('hidden', !historyOpen);
    elHistoryBtn.classList.toggle('is-active', historyOpen);
    elHistoryBtn.setAttribute('aria-expanded', historyOpen ? 'true' : 'false');
    if (historyOpen) {
      resetClearAllConfirm();
      renderHistoryDrawer();
    }
  }

  function resetClearAllConfirm() {
    clearTimeout(clearAllTimer);
    clearAllArmed = false;
    elClearAllBtn.classList.remove('is-armed');
    elClearAllBtn.textContent = '清空全部';
  }

  function renderHistoryDrawer() {
    const sorted = [...store.sessions].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    elHistoryCount.textContent = `对话历史 (${sorted.length})`;
    elHistoryList.textContent = '';

    if (!sorted.length) {
      const empty = document.createElement('div');
      empty.className = 'ai-sb-history-empty';
      empty.textContent = '暂无历史对话';
      elHistoryList.appendChild(empty);
      return;
    }

    sorted.forEach((sess) => {
      const isCurrent = sess.id === store.activeId;
      const msgCount = Array.isArray(sess.messages) ? sess.messages.length : 0;

      const row = document.createElement('div');
      row.className = `ai-sb-history-item${isCurrent ? ' is-active' : ''}`;

      const mainBtn = document.createElement('button');
      mainBtn.type = 'button';
      mainBtn.className = 'ai-sb-history-main';
      mainBtn.title = sess.title || '新对话';

      const title = document.createElement('div');
      title.className = 'ai-sb-history-item-title';
      title.textContent = sess.title || '新对话';

      const meta = document.createElement('div');
      meta.className = 'ai-sb-history-item-meta';
      meta.textContent = `${msgCount} 条 · ${formatRelativeTime(sess.updatedAt || sess.createdAt)}`;

      mainBtn.append(title, meta);
      mainBtn.addEventListener('click', () => {
        if (sess.id !== store.activeId) {
          stopStreaming();
          store.activeId = sess.id;
          persistStore();
          pendingAttachments = [];
          renderPendingAttachments();
          renderMessages();
          syncSendBtnState();
        }
        setHistoryOpen(false);
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'ai-sb-history-del';
      delBtn.title = '删除此对话';
      delBtn.innerHTML = qingIconSvg('trash');
      delBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (sess.id === store.activeId) stopStreaming();
        store.sessions = store.sessions.filter((s) => s.id !== sess.id);
        if (!store.sessions.length) {
          const fresh = {
            id: uid('sess'),
            title: '新对话',
            modelId: selectedModelId,
            lastInteractionId: '',
            skillSent: false,
            lastModelId: '',
            createdAt: Date.now(),
            updatedAt: Date.now(),
            messages: [],
          };
          store.sessions = [fresh];
          store.activeId = fresh.id;
        } else if (store.activeId === sess.id) {
          store.activeId = store.sessions[0].id;
        }
        persistStore();
        renderHistoryDrawer();
        renderMessages();
        syncSendBtnState();
      });

      row.append(mainBtn, delBtn);
      elHistoryList.appendChild(row);
    });
  }

  function startNewChat() {
    const current = getActiveSession();
    if (!current.messages.length && !pendingAttachments.length) {
      setHistoryOpen(false);
      elInput.focus();
      onToast?.('当前已是新对话');
      return;
    }
    stopStreaming();
    const fresh = {
      id: uid('sess'),
      title: '新对话',
      modelId: selectedModelId,
      lastInteractionId: '',
      skillSent: false,
      lastModelId: '',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      messages: [],
    };
    // 清理其他完全空白的临时会话
    store.sessions = store.sessions.filter((s) => s.messages.length > 0 || s.id === current.id);
    store.sessions.unshift(fresh);
    if (store.sessions.length > MAX_SESSIONS) {
      store.sessions = store.sessions.slice(0, MAX_SESSIONS);
    }
    store.activeId = fresh.id;
    pendingAttachments = [];
    clearEditor();
    closeMentionPicker();
    persistStore();
    renderPendingAttachments();
    setHistoryOpen(false);
    renderMessages();
    syncSendBtnState();
    elInput.focus();
    onToast?.('已新建对话');
  }

  elNewChatBtn.addEventListener('click', () => startNewChat());
  elHistoryBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    setHistoryOpen(!historyOpen);
  });

  // 悬浮历史面板：点击外部区域或按 Esc 自动收起
  const onDocClickCloseHistory = (e) => {
    if (!historyOpen) return;
    if (elHistoryDrawer.contains(e.target) || elHistoryBtn.contains(e.target)) return;
    setHistoryOpen(false);
  };
  const onDocKeyCloseHistory = (e) => {
    if (!historyOpen) return;
    if (e.key === 'Escape') {
      e.stopPropagation();
      setHistoryOpen(false);
    }
  };
  document.addEventListener('pointerdown', onDocClickCloseHistory);
  document.addEventListener('keydown', onDocKeyCloseHistory);

  elClearAllBtn.addEventListener('click', () => {
    if (!clearAllArmed) {
      clearAllArmed = true;
      elClearAllBtn.classList.add('is-armed');
      elClearAllBtn.textContent = '确认清空';
      clearAllTimer = window.setTimeout(resetClearAllConfirm, 3000);
      return;
    }
    stopStreaming();
    const fresh = {
      id: uid('sess'),
      title: '新对话',
      modelId: selectedModelId,
      lastInteractionId: '',
      skillSent: false,
      lastModelId: '',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      messages: [],
    };
    store.sessions = [fresh];
    store.activeId = fresh.id;
    pendingAttachments = [];
    clearEditor();
    closeMentionPicker();
    persistStore();
    resetClearAllConfirm();
    renderPendingAttachments();
    renderHistoryDrawer();
    renderMessages();
    syncSendBtnState();
    onToast?.('已清空全部历史对话');
  });

  /* ---------- 4. 场景上下文与内联物体引用 ---------- */
  function readSelectedObjectDetails() {
    const ctx = getContext?.() || {};
    if (typeof ctx.getSelectedObjectDetails === 'function') {
      const details = ctx.getSelectedObjectDetails();
      if (details && details.label) return details;
    }
    if (ctx.selectedObjectLabel) {
      return {
        label: ctx.selectedObjectLabel,
        rawName: ctx.selectedObjectRawName || '',
        kind: ctx.selectedObjectKind || 'object',
        meshIndex: typeof ctx.selectedObjectMeshIndex === 'number' ? ctx.selectedObjectMeshIndex : -1,
        isProp: false,
        isPolyfork: false,
        isAgent: false,
        polyforkId: '',
        polyforkSeq: null,
        position: null,
        center: null,
        size: null,
      };
    }
    return null;
  }

  function refKeyOf(obj) {
    if (!obj) return '';
    return `${obj.kind}|${obj.rawName || obj.label}|${obj.meshIndex ?? -1}`;
  }

  function readReferenceableObjects(query = '') {
    const ctx = getContext?.() || {};
    if (typeof ctx.getReferenceableObjects === 'function') {
      return ctx.getReferenceableObjects(query) || [];
    }
    const sel = readSelectedObjectDetails();
    if (!sel) return [];
    const q = String(query || '').trim().toLowerCase();
    if (q && !`${sel.label} ${sel.rawName}`.toLowerCase().includes(q)) return [];
    return [{ ...sel, selected: true }];
  }

  function locateObjectByRef(refObj) {
    const ctx = getContext?.() || {};
    if (typeof ctx.selectObjectByReference === 'function') {
      const ok = ctx.selectObjectByReference(refObj);
      if (!ok) onToast?.(`场景中未找到「${refObj?.label || '该物体'}」`);
    }
  }

  function setEditorText(plainText) {
    inlineRefMap.clear();
    elInput.textContent = plainText || '';
    placeCaretAtEnd(elInput);
    autoResizeTextarea();
    syncSelectedObject();
    syncSendBtnState();
  }

  function clearEditor() {
    inlineRefMap.clear();
    elInput.textContent = '';
    lastSavedRange = null;
    autoResizeTextarea();
    syncSelectedObject();
    syncSendBtnState();
  }

  function placeCaretAtEnd(el) {
    const sel = window.getSelection();
    if (!sel) return;
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    sel.removeAllRanges();
    sel.addRange(range);
    lastSavedRange = range.cloneRange();
  }

  function saveEditorRange() {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return;
    const r = sel.getRangeAt(0);
    if (elInput.contains(r.commonAncestorContainer)) {
      lastSavedRange = r.cloneRange();
    }
  }

  function getEditorInlineRefKeys() {
    const keys = new Set();
    elInput.querySelectorAll('.ai-sb-inline-ref').forEach((node) => {
      const data = inlineRefMap.get(node.dataset.refId);
      if (data) keys.add(refKeyOf(data));
    });
    return keys;
  }

  function createInlineRefChipElement(refObj, refId) {
    const chip = document.createElement('span');
    chip.className = 'ai-sb-inline-ref';
    chip.contentEditable = 'false';
    chip.dataset.refId = refId;
    chip.dataset.refKey = refKeyOf(refObj);

    const lbl = document.createElement('span');
    lbl.className = 'ai-sb-inline-ref-txt';
    lbl.textContent = `@${refObj.label}`;
    lbl.title = `点击定位「${refObj.label}」`;
    lbl.addEventListener('mousedown', (e) => {
      e.preventDefault();
    });
    lbl.addEventListener('click', (e) => {
      e.stopPropagation();
      const live = inlineRefMap.get(refId) || refObj;
      locateObjectByRef(live);
    });

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'ai-sb-inline-ref-del';
    del.tabIndex = -1;
    del.setAttribute('aria-label', `删除 ${refObj.label}`);
    del.title = '移除引用';
    del.textContent = '×';
    del.addEventListener('mousedown', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    del.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      inlineRefMap.delete(refId);
      const next = chip.nextSibling;
      chip.remove();
      if (next && next.nodeType === Node.TEXT_NODE && next.textContent === ' ') {
        next.remove();
      }
      autoResizeTextarea();
      syncSelectedObject();
      syncSendBtnState();
      elInput.focus();
    });

    chip.append(lbl, del);
    return chip;
  }

  function insertInlineRef(refObj, { replaceRange = null } = {}) {
    if (!refObj || !refObj.label) return false;
    const refId = uid('ref');
    inlineRefMap.set(refId, { ...refObj });
    const chip = createInlineRefChipElement(refObj, refId);

    elInput.focus();
    const sel = window.getSelection();
    let range = null;
    if (replaceRange) {
      range = replaceRange.cloneRange();
    } else if (sel && sel.rangeCount > 0 && elInput.contains(sel.getRangeAt(0).commonAncestorContainer)) {
      range = sel.getRangeAt(0).cloneRange();
    } else if (lastSavedRange && elInput.contains(lastSavedRange.commonAncestorContainer)) {
      range = lastSavedRange.cloneRange();
    } else {
      range = document.createRange();
      range.selectNodeContents(elInput);
      range.collapse(false);
    }

    range.deleteContents();
    // 若紧贴非空白文本，则在前面补一个空格以保持自然断句
    const needsLeadingSpace = (() => {
      if (range.startContainer.nodeType === Node.TEXT_NODE && range.startOffset > 0) {
        const ch = range.startContainer.textContent[range.startOffset - 1];
        return ch && !/\s/.test(ch);
      }
      return false;
    })();
    const trailingSpace = document.createTextNode(' ');
    const frag = document.createDocumentFragment();
    if (needsLeadingSpace) frag.appendChild(document.createTextNode(' '));
    frag.appendChild(chip);
    frag.appendChild(trailingSpace);
    range.insertNode(frag);

    const afterRange = document.createRange();
    afterRange.setStartAfter(trailingSpace);
    afterRange.collapse(true);
    if (sel) {
      sel.removeAllRanges();
      sel.addRange(afterRange);
    }
    lastSavedRange = afterRange.cloneRange();

    autoResizeTextarea();
    syncSelectedObject();
    syncSendBtnState();
    return true;
  }

  function serializeEditor() {
    const tokens = [];
    const refs = [];
    const seenRefKeys = new Set();
    let text = '';
    // 尝试用当前场景实时状态刷新坐标等元数据，确保后端收到最新空间位置
    const liveObjects = readReferenceableObjects('');
    const liveByKey = new Map();
    liveObjects.forEach((o) => liveByKey.set(refKeyOf(o), o));

    const pushText = (chunk) => {
      if (!chunk) return;
      text += chunk;
      const last = tokens[tokens.length - 1];
      if (last && last.type === 'text') {
        last.text += chunk;
      } else {
        tokens.push({ type: 'text', text: chunk });
      }
    };

    const walk = (node) => {
      if (!node) return;
      if (node.nodeType === Node.TEXT_NODE) {
        pushText(node.textContent || '');
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      if (node.classList?.contains('ai-sb-inline-ref')) {
        const stored = inlineRefMap.get(node.dataset.refId);
        if (stored && stored.label) {
          const k = refKeyOf(stored);
          const fresh = liveByKey.get(k) || stored;
          text += `@${stored.label}`;
          tokens.push({ type: 'ref', label: stored.label, refKey: k });
          if (!seenRefKeys.has(k)) {
            seenRefKeys.add(k);
            refs.push({
              label: fresh.label,
              rawName: fresh.rawName || '',
              kind: fresh.kind || 'object',
              meshIndex: typeof fresh.meshIndex === 'number' ? fresh.meshIndex : -1,
              isProp: Boolean(fresh.isProp),
              isPolyfork: Boolean(fresh.isPolyfork),
              isAgent: Boolean(fresh.isAgent),
              polyforkId: fresh.polyforkId || '',
              polyforkSeq: fresh.polyforkSeq ?? null,
              position: Array.isArray(fresh.position) ? fresh.position.slice(0, 3) : null,
              center: Array.isArray(fresh.center) ? fresh.center.slice(0, 3) : null,
              size: Array.isArray(fresh.size) ? fresh.size.slice(0, 3) : null,
            });
          }
        }
        return;
      }
      if (node.tagName === 'BR') {
        pushText('\n');
        return;
      }
      const isBlock = node !== elInput && /^(DIV|P|LI)$/.test(node.tagName);
      if (isBlock && text && !text.endsWith('\n')) {
        pushText('\n');
      }
      node.childNodes.forEach((child) => walk(child));
    };

    elInput.childNodes.forEach((child) => walk(child));
    const trimmedText = text.replace(/\u200B/g, '').trim();
    // 同步清理 tokens 首尾空白，保持渲染整洁
    while (tokens.length && tokens[0].type === 'text') {
      tokens[0].text = tokens[0].text.replace(/^\s+/, '');
      if (!tokens[0].text) tokens.shift();
      else break;
    }
    while (tokens.length && tokens[tokens.length - 1].type === 'text') {
      tokens[tokens.length - 1].text = tokens[tokens.length - 1].text.replace(/\s+$/, '');
      if (!tokens[tokens.length - 1].text) tokens.pop();
      else break;
    }
    return { text: trimmedText, tokens, referencedObjects: refs };
  }

  function closeMentionPicker() {
    mentionState = { open: false, items: [], activeIndex: 0, queryRange: null, query: '' };
    elMentionPop.classList.add('hidden');
    elMentionPop.textContent = '';
  }

  function renderMentionPicker() {
    if (!mentionState.open || !mentionState.items.length) {
      elMentionPop.classList.add('hidden');
      return;
    }
    elMentionPop.textContent = '';
    const head = document.createElement('div');
    head.className = 'ai-sb-mention-head';
    head.textContent = mentionState.query ? `匹配「${mentionState.query}」` : '引用场景物体';
    elMentionPop.appendChild(head);

    const list = document.createElement('div');
    list.className = 'ai-sb-mention-list';
    mentionState.items.forEach((item, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.role = 'option';
      btn.className = `ai-sb-mention-item${idx === mentionState.activeIndex ? ' is-active' : ''}${item.selected ? ' is-selected-obj' : ''}`;
      btn.setAttribute('aria-selected', idx === mentionState.activeIndex ? 'true' : 'false');

      const icon = document.createElement('span');
      icon.className = 'qi';
      icon.innerHTML = qingIconSvg(item.kind === 'character' ? 'user' : 'box');
      const nameEl = document.createElement('span');
      nameEl.className = 'ai-sb-mention-name';
      nameEl.textContent = item.label;
      btn.append(icon, nameEl);

      if (item.selected) {
        const tag = document.createElement('span');
        tag.className = 'ai-sb-mention-tag';
        tag.textContent = '已选中';
        btn.appendChild(tag);
      }

      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        pickMentionItem(item);
      });
      btn.addEventListener('mouseenter', () => {
        mentionState.activeIndex = idx;
        list.querySelectorAll('.ai-sb-mention-item').forEach((row, i) => {
          row.classList.toggle('is-active', i === idx);
          row.setAttribute('aria-selected', i === idx ? 'true' : 'false');
        });
      });
      list.appendChild(btn);
    });
    elMentionPop.appendChild(list);
    elMentionPop.classList.remove('hidden');

    const activeRow = list.children[mentionState.activeIndex];
    if (activeRow) activeRow.scrollIntoView({ block: 'nearest' });
  }

  function pickMentionItem(item) {
    if (!item) return;
    const range = mentionState.queryRange;
    closeMentionPicker();
    insertInlineRef(item, { replaceRange: range });
  }

  function detectMentionTrigger() {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) {
      closeMentionPicker();
      return;
    }
    const r = sel.getRangeAt(0);
    if (!elInput.contains(r.startContainer) || r.startContainer.nodeType !== Node.TEXT_NODE) {
      closeMentionPicker();
      return;
    }
    const beforeText = (r.startContainer.textContent || '').slice(0, r.startOffset);
    const match = beforeText.match(/(?:^|[\s，。！？、,.!?;:：；（(])@([^\s@]{0,24})$/);
    if (!match) {
      closeMentionPicker();
      return;
    }
    const query = match[1] || '';
    const atOffset = beforeText.lastIndexOf('@');
    if (atOffset < 0) {
      closeMentionPicker();
      return;
    }
    const items = readReferenceableObjects(query);
    if (!items.length) {
      closeMentionPicker();
      return;
    }
    const qRange = document.createRange();
    qRange.setStart(r.startContainer, atOffset);
    qRange.setEnd(r.startContainer, r.startOffset);
    mentionState = {
      open: true,
      items: items.slice(0, 12),
      activeIndex: 0,
      queryRange: qRange,
      query,
    };
    renderMentionPicker();
  }

  function syncSelectedObject() {
    const sel = readSelectedObjectDetails();
    if (!elRefObjBtn) return;
    if (sel) {
      const usedKeys = getEditorInlineRefKeys();
      const alreadyInEditor = usedKeys.has(refKeyOf(sel));
      elRefObjBtn.disabled = false;
      elRefObjBtn.classList.add('has-selection');
      elRefObjBtn.classList.toggle('is-pinned', alreadyInEditor);
      elRefObjBtn.title = `在光标处插入 @${sel.label}`;
    } else {
      elRefObjBtn.disabled = true;
      elRefObjBtn.classList.remove('has-selection', 'is-pinned');
      elRefObjBtn.title = '请先在 3D 视窗中点击选中一个物体（也可在输入框输入 @ 选择）';
    }
  }

  function toggleReferenceSelectedObject() {
    const sel = readSelectedObjectDetails();
    if (!sel) {
      onToast?.('请先在 3D 视窗中选中一个物体');
      syncSelectedObject();
      return;
    }
    insertInlineRef(sel);
  }

  function buildSceneContext(activeRefs = []) {
    const ctx = getContext?.() || {};
    const shotList = Array.isArray(getShots?.()) ? getShots() : [];
    const sel = readSelectedObjectDetails();
    return {
      modelName: ctx.modelName || '',
      lensAspect: ctx.lensAspect || '',
      focal: Number.isFinite(ctx.focal) ? ctx.focal : undefined,
      camMode: ctx.camMode || '',
      selectedObjectLabel: ctx.selectedObjectLabel || sel?.label || '',
      selectedObjectDetails: sel || undefined,
      referencedObjects: Array.isArray(activeRefs) && activeRefs.length > 0 ? activeRefs : undefined,
      propCount: Number(ctx.propCount || 0),
      shotCount: shotList.length,
      shotsSummary: shotList.slice(0, 16).map((s, idx) => ({
        indexLabel: `镜${String(idx + 1).padStart(2, '0')}`,
        title: s.title || '',
        shotSize: s.shotSize || '',
        cameraMove: s.cameraMove || '',
        duration: s.duration || '',
        focal: s.camera?.focal,
        notes: s.notes || '',
      })),
    };
  }

  function syncContextHint() {
    const ctx = getContext?.() || {};
    const shotList = Array.isArray(getShots?.()) ? getShots() : [];
    const parts = [];
    if (ctx.focal) parts.push(`${ctx.focal}mm`);
    parts.push(`${shotList.length} 镜`);
    if (loadedSkills.length > 0) parts.push('技能已载入');
    elCtxHint.textContent = parts.join(' · ');
  }

  /* ---------- 5. 附件管理（仅图片与文件） ---------- */
  function renderPendingAttachments() {
    elAttachStrip.textContent = '';
    elAttachStrip.classList.toggle('hidden', pendingAttachments.length === 0);
    if (!pendingAttachments.length) return;

    pendingAttachments.forEach((att) => {
      const chip = document.createElement('div');
      chip.className = att.kind === 'image' ? 'ai-sb-att-chip is-image' : 'ai-sb-att-chip';

      if (att.kind === 'image' && att.previewUrl) {
        const img = document.createElement('img');
        img.src = att.previewUrl;
        img.alt = att.name;
        img.title = `点击预览：${att.name}`;
        img.addEventListener('click', () => openImageLightbox(att.previewUrl, att.name));
        chip.appendChild(img);
      } else {
        const icon = document.createElement('span');
        icon.className = 'qi ai-sb-att-icon';
        icon.innerHTML = qingIconSvg('file-text');
        const info = document.createElement('div');
        info.className = 'ai-sb-att-meta';
        const nm = document.createElement('span');
        nm.className = 'ai-sb-att-name';
        nm.textContent = att.name;
        nm.title = att.name;
        const sz = document.createElement('span');
        sz.className = 'ai-sb-att-size';
        sz.textContent = formatBytes(att.size);
        info.append(nm, sz);
        chip.append(icon, info);
      }

      const rm = document.createElement('button');
      rm.type = 'button';
      rm.className = 'ai-sb-att-remove';
      rm.title = '移除附件';
      rm.innerHTML = qingIconSvg('close');
      rm.addEventListener('click', () => {
        pendingAttachments = pendingAttachments.filter((a) => a.id !== att.id);
        renderPendingAttachments();
        syncSendBtnState();
      });

      chip.appendChild(rm);
      elAttachStrip.appendChild(chip);
    });
  }

  async function addFiles(fileList, { forceImage = false } = {}) {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    const remain = MAX_ATTACHMENT_COUNT - pendingAttachments.length;
    if (remain <= 0) {
      onToast?.(`单条消息最多附加 ${MAX_ATTACHMENT_COUNT} 个图片或文件`);
      return;
    }

    const targets = files.slice(0, remain);
    if (files.length > remain) {
      onToast?.(`最多附加 ${MAX_ATTACHMENT_COUNT} 个附件，已忽略超出部分`);
    }

    for (const file of targets) {
      try {
        const att = await fileToAttachment(file, { forceImage });
        pendingAttachments.push(att);
      } catch (err) {
        onToast?.(err?.message || '附件读取失败');
      }
    }
    renderPendingAttachments();
    syncSendBtnState();
  }

  function captureViewportToAttachment() {
    if (pendingAttachments.length >= MAX_ATTACHMENT_COUNT) {
      onToast?.(`单条消息最多附加 ${MAX_ATTACHMENT_COUNT} 个图片或文件`);
      return;
    }
    const ctx = getContext?.();
    if (typeof ctx?.captureThumbnail !== 'function') {
      onToast?.('当前视窗暂不支持截帧');
      return;
    }
    try {
      const dataUrl = ctx.captureThumbnail(960, 540);
      if (!dataUrl || !dataUrl.startsWith('data:image/')) {
        onToast?.('截帧失败，请确认 3D 场景已加载');
        return;
      }
      const approxBytes = Math.round((dataUrl.length * 3) / 4);
      const mimeMatch = /^data:([^;]+);/.exec(dataUrl);
      const mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg';
      const ext = mimeType.includes('png') ? 'png' : 'jpg';
      const name = `视窗截帧_${new Date().toTimeString().slice(0, 8).replace(/:/g, '')}.${ext}`;

      pendingAttachments.push({
        id: uid('shot'),
        name,
        mimeType,
        size: approxBytes,
        kind: 'image',
        previewUrl: dataUrl,
        dataBase64: dataUrl,
      });
      renderPendingAttachments();
      syncSendBtnState();
      onToast?.('已引用当前 3D 视窗画面');
    } catch {
      onToast?.('抓取视窗画面失败');
    }
  }

  /* ---------- 6. glb-action 场景指令卡片 ---------- */
  function createActionCardElement(rawJson, msg, blockIndex) {
    const card = document.createElement('div');
    card.className = 'ai-sb-action-card';
    const parsed = parseGlbActionPayload(rawJson);

    if (!parsed) {
      // 流式输出尚未闭合时显示紧凑占位
      const pending = document.createElement('div');
      pending.className = 'ai-sb-action-pending';
      pending.textContent = msg?.streaming ? '正在生成场景指令…' : '场景指令格式待解析';
      card.appendChild(pending);
      return card;
    }

    if (!msg.actionStates) msg.actionStates = {};
    const stateKey = String(blockIndex);
    const prevState = msg.actionStates[stateKey] || null;

    const head = document.createElement('div');
    head.className = 'ai-sb-action-head';
    const headLeft = document.createElement('div');
    headLeft.className = 'ai-sb-action-title-wrap';
    headLeft.innerHTML = `<span class="qi">${qingIconSvg('bolt')}</span>`;
    const headTitle = document.createElement('span');
    headTitle.textContent = parsed.summary || `场景指令（${parsed.actions.length} 项）`;
    headLeft.appendChild(headTitle);

    const execBtn = document.createElement('button');
    execBtn.type = 'button';
    execBtn.className = `btn ai-sb-action-run${prevState?.ok ? ' is-done' : ' primary'}`;
    execBtn.textContent = prevState?.ok ? '再次执行' : '应用到场景';
    head.append(headLeft, execBtn);

    const list = document.createElement('ul');
    list.className = 'ai-sb-action-list';
    parsed.actions.forEach((act) => {
      const li = document.createElement('li');
      li.textContent = summarizeGlbAction(act);
      list.appendChild(li);
    });

    const statusLine = document.createElement('div');
    statusLine.className = `ai-sb-action-status${prevState ? (prevState.ok ? ' is-ok' : ' is-err') : ' hidden'}`;
    if (prevState?.text) statusLine.textContent = prevState.text;

    const details = document.createElement('details');
    details.className = 'ai-sb-action-raw';
    const summary = document.createElement('summary');
    summary.textContent = '查看指令 JSON';
    const pre = document.createElement('pre');
    pre.className = 'ai-sb-code-block';
    pre.textContent = rawJson;
    details.append(summary, pre);

    execBtn.addEventListener('click', async () => {
      execBtn.disabled = true;
      execBtn.textContent = '执行中…';
      const result = await executeGlbActions(parsed, { getContext, storyboardApi });
      const text = result.logs.join('；') || (result.ok ? '已应用到场景' : '执行未生效');
      msg.actionStates[stateKey] = { ok: result.ok, text };
      persistStore();
      statusLine.className = `ai-sb-action-status ${result.ok ? 'is-ok' : 'is-err'}`;
      statusLine.textContent = text;
      execBtn.disabled = false;
      execBtn.classList.toggle('primary', !result.ok);
      execBtn.classList.toggle('is-done', result.ok);
      execBtn.textContent = result.ok ? '再次执行' : '重试执行';
      syncContextHint();
      onToast?.(result.ok ? `已执行：${text}` : `执行失败：${text}`);
    });

    card.append(head, list, statusLine, details);
    return card;
  }

  /* ---------- 7. 完整 Markdown 渲染 ---------- */
  function renderMarkdown(container, text, msg) {
    container.textContent = '';
    const source = String(text || '');
    if (!source) return;

    const lines = source.split(/\r?\n/);
    let inCodeBlock = false;
    let codeLang = '';
    let codeBuffer = [];
    let actionBlockCounter = 0;

    let i = 0;
    const flushCode = () => {
      const content = codeBuffer.join('\n');
      if (codeLang.toLowerCase() === 'glb-action') {
        container.appendChild(createActionCardElement(content, msg, actionBlockCounter));
        actionBlockCounter += 1;
      } else {
        const wrap = document.createElement('div');
        wrap.className = 'ai-sb-code-wrap';
        const bar = document.createElement('div');
        bar.className = 'ai-sb-code-bar';
        const langTag = document.createElement('span');
        langTag.className = 'ai-sb-code-lang';
        langTag.textContent = codeLang || 'text';
        const copyBtn = createCopyButton(() => content, '复制');
        bar.append(langTag, copyBtn);
        const pre = document.createElement('pre');
        pre.className = 'ai-sb-code-block';
        const code = document.createElement('code');
        code.textContent = content;
        pre.appendChild(code);
        wrap.append(bar, pre);
        container.appendChild(wrap);
      }
      codeBuffer = [];
      codeLang = '';
    };

    while (i < lines.length) {
      const rawLine = lines[i];
      const trimmed = rawLine.trim();

      if (trimmed.startsWith('```')) {
        if (inCodeBlock) {
          inCodeBlock = false;
          flushCode();
        } else {
          inCodeBlock = true;
          codeLang = trimmed.slice(3).trim();
          codeBuffer = [];
        }
        i += 1;
        continue;
      }

      if (inCodeBlock) {
        codeBuffer.push(rawLine);
        i += 1;
        continue;
      }

      if (!trimmed) {
        i += 1;
        continue;
      }

      // Markdown 表格：至少包含表头行 + 分隔行
      if (
        rawLine.includes('|')
        && i + 1 < lines.length
        && lines[i + 1].includes('|')
        && isTableSeparatorRow(lines[i + 1])
      ) {
        const headerCells = splitTableRow(rawLine);
        const sepCells = splitTableRow(lines[i + 1]);
        const aligns = headerCells.map((_, idx) => getTableAlign(sepCells[idx]));

        const wrap = document.createElement('div');
        wrap.className = 'ai-sb-table-wrap';
        const table = document.createElement('table');
        table.className = 'ai-sb-md-table';

        const thead = document.createElement('thead');
        const headTr = document.createElement('tr');
        headerCells.forEach((cell, idx) => {
          const th = document.createElement('th');
          th.style.textAlign = aligns[idx];
          appendInlineFormatted(th, cell);
          headTr.appendChild(th);
        });
        thead.appendChild(headTr);
        table.appendChild(thead);

        const tbody = document.createElement('tbody');
        i += 2;
        while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
          const rowCells = splitTableRow(lines[i]);
          const tr = document.createElement('tr');
          headerCells.forEach((_, idx) => {
            const td = document.createElement('td');
            td.style.textAlign = aligns[idx];
            appendInlineFormatted(td, rowCells[idx] || '');
            tr.appendChild(td);
          });
          tbody.appendChild(tr);
          i += 1;
        }
        table.appendChild(tbody);
        wrap.appendChild(table);
        container.appendChild(wrap);
        continue;
      }

      // 标题
      const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
      if (headingMatch) {
        const h = document.createElement('div');
        h.className = `ai-sb-md-h ai-sb-md-h${headingMatch[1].length}`;
        appendInlineFormatted(h, headingMatch[2]);
        container.appendChild(h);
        i += 1;
        continue;
      }

      // 分割线
      if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
        const hr = document.createElement('hr');
        hr.className = 'ai-sb-md-hr';
        container.appendChild(hr);
        i += 1;
        continue;
      }

      // 引用块（合并连续行）
      if (/^>\s?/.test(trimmed)) {
        const bq = document.createElement('blockquote');
        bq.className = 'ai-sb-md-quote';
        const quoteLines = [];
        while (i < lines.length && /^>\s?/.test(lines[i].trim())) {
          quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
          i += 1;
        }
        quoteLines.forEach((ql) => {
          if (!ql) return;
          const qp = document.createElement('div');
          appendInlineFormatted(qp, ql);
          bq.appendChild(qp);
        });
        container.appendChild(bq);
        continue;
      }

      // 无序列表 / 任务列表
      if (/^(\s*)([-*•])\s+(.+)$/.test(rawLine)) {
        const ul = document.createElement('ul');
        ul.className = 'ai-sb-md-list';
        while (i < lines.length) {
          const m = /^(\s*)([-*•])\s+(.+)$/.exec(lines[i]);
          if (!m) break;
          const li = document.createElement('li');
          const indent = Math.min(2, Math.floor(m[1].length / 2));
          if (indent > 0) li.style.marginLeft = `${indent * 12}px`;
          const taskMatch = /^\[( |x|X)\]\s+(.+)$/.exec(m[3]);
          if (taskMatch) {
            li.classList.add('is-task');
            const chk = document.createElement('span');
            chk.className = `ai-sb-task-box${taskMatch[1].toLowerCase() === 'x' ? ' is-checked' : ''}`;
            chk.textContent = taskMatch[1].toLowerCase() === 'x' ? '✓' : '';
            const span = document.createElement('span');
            appendInlineFormatted(span, taskMatch[2]);
            li.append(chk, span);
          } else {
            appendInlineFormatted(li, m[3]);
          }
          ul.appendChild(li);
          i += 1;
        }
        container.appendChild(ul);
        continue;
      }

      // 有序列表
      if (/^(\s*)\d+[.)、]\s+(.+)$/.test(rawLine)) {
        const ol = document.createElement('ol');
        ol.className = 'ai-sb-md-list is-ordered';
        while (i < lines.length) {
          const m = /^(\s*)\d+[.)、]\s+(.+)$/.exec(lines[i]);
          if (!m) break;
          const li = document.createElement('li');
          const indent = Math.min(2, Math.floor(m[1].length / 2));
          if (indent > 0) li.style.marginLeft = `${indent * 12}px`;
          appendInlineFormatted(li, m[2]);
          ol.appendChild(li);
          i += 1;
        }
        container.appendChild(ol);
        continue;
      }

      // 普通段落
      const p = document.createElement('p');
      p.className = 'ai-sb-md-p';
      appendInlineFormatted(p, rawLine);
      container.appendChild(p);
      i += 1;
    }

    if (inCodeBlock) {
      flushCode();
    }
  }

  /* ---------- 8. 消息列表渲染 ---------- */
  let wheelScrollTimer = null;
  let activeRailMsgId = '';
  let railScrollRaf = 0;
  let hoveredDashEl = null;
  let navHighlightTimer = null;
  let railHideTimer = null;

  function showScrollbarTemporarily() {
    if (elMessages.scrollHeight <= elMessages.clientHeight + 2) {
      elMessages.classList.remove('is-scrolling');
      return;
    }
    elMessages.classList.add('is-scrolling');
    clearTimeout(wheelScrollTimer);
    wheelScrollTimer = setTimeout(() => {
      elMessages.classList.remove('is-scrolling');
    }, 850);
  }

  function renderPreviewContent(msg, userIndex) {
    elMsgPreview.textContent = '';

    const head = document.createElement('div');
    head.className = 'ai-sb-msg-preview-head';
    const title = document.createElement('span');
    title.textContent = `第 ${userIndex + 1} 条提问`;
    head.appendChild(title);
    if (Array.isArray(msg.attachments) && msg.attachments.length > 0) {
      const attMeta = document.createElement('span');
      attMeta.className = 'ai-sb-msg-preview-att';
      attMeta.textContent = `${msg.attachments.length} 个附件`;
      head.appendChild(attMeta);
    }
    elMsgPreview.appendChild(head);

    const body = document.createElement('div');
    body.className = 'ai-sb-msg-preview-body';
    if (Array.isArray(msg.tokens) && msg.tokens.length > 0) {
      msg.tokens.forEach((tok) => {
        if (tok.type === 'ref' && tok.label) {
          const refSpan = document.createElement('span');
          refSpan.className = 'ai-sb-msg-preview-ref';
          refSpan.textContent = `@${tok.label}`;
          body.appendChild(refSpan);
        } else if (tok.text) {
          body.appendChild(document.createTextNode(tok.text));
        }
      });
    } else if (msg.text) {
      body.textContent = msg.text;
    } else if (Array.isArray(msg.attachments) && msg.attachments.length > 0) {
      const names = msg.attachments.map((a) => a.name || (a.kind === 'image' ? '图片' : '附件')).join('、');
      body.textContent = `发送附件：${names}`;
    } else {
      body.textContent = '空消息';
    }
    elMsgPreview.appendChild(body);
  }

  function positionPreviewForDash(dashEl) {
    if (!dashEl || !elMessagesWrap) return;
    const wrapRect = elMessagesWrap.getBoundingClientRect();
    const dashRect = dashEl.getBoundingClientRect();
    const previewRect = elMsgPreview.getBoundingClientRect();
    const previewH = previewRect.height || 64;
    const centerOffset = dashRect.top - wrapRect.top + dashRect.height / 2;
    const minTop = 8;
    const maxTop = Math.max(minTop, wrapRect.height - previewH - 8);
    const nextTop = Math.min(maxTop, Math.max(minTop, centerOffset - previewH / 2));
    elMsgPreview.style.top = `${Math.round(nextTop)}px`;
  }

  function hideRailPreview() {
    hoveredDashEl = null;
    elMsgPreview.classList.add('hidden');
    elMsgPreview.setAttribute('aria-hidden', 'true');
    elMsgRail.querySelectorAll('.ai-sb-msg-dash.is-hovered').forEach((node) => {
      node.classList.remove('is-hovered');
    });
  }

  function showRailPreview(dashEl, msg, userIndex) {
    clearTimeout(railHideTimer);
    hoveredDashEl = dashEl;
    elMsgRail.classList.add('is-visible');
    elMsgRail.querySelectorAll('.ai-sb-msg-dash.is-hovered').forEach((node) => {
      node.classList.toggle('is-hovered', node === dashEl);
    });
    renderPreviewContent(msg, userIndex);
    elMsgPreview.classList.remove('hidden');
    elMsgPreview.setAttribute('aria-hidden', 'false');
    positionPreviewForDash(dashEl);
  }

  function scheduleHideRail() {
    clearTimeout(railHideTimer);
    railHideTimer = setTimeout(() => {
      if (!elMsgRail.matches(':hover') && !elMsgRail.matches(':focus-within')) {
        hideRailPreview();
        elMsgRail.classList.remove('is-visible');
      }
    }, 100);
  }

  function jumpToMessage(msgId) {
    const target = elMessages.querySelector(`[data-msg-id="${CSS.escape(msgId)}"]`);
    if (!target) return;
    const targetTop = Math.max(0, target.offsetTop - 12);
    elMessages.scrollTo({ top: targetTop, behavior: 'smooth' });
    activeRailMsgId = msgId;
    syncRailActiveState();
    clearTimeout(navHighlightTimer);
    elMessages.querySelectorAll('.ai-sb-msg.is-nav-highlight').forEach((node) => {
      node.classList.remove('is-nav-highlight');
    });
    void target.offsetWidth;
    target.classList.add('is-nav-highlight');
    navHighlightTimer = setTimeout(() => {
      target.classList.remove('is-nav-highlight');
    }, 1150);
  }

  function syncRailActiveState() {
    if (!elMsgRail) return;
    const dashes = elMsgRail.querySelectorAll('.ai-sb-msg-dash');
    dashes.forEach((btn) => {
      const isAct = btn.dataset.msgId === activeRailMsgId;
      btn.classList.toggle('is-active', isAct);
      btn.setAttribute('aria-current', isAct ? 'true' : 'false');
    });
  }

  function updateActiveRailFromScroll() {
    const userNodes = elMessages.querySelectorAll('.ai-sb-msg.is-user[data-msg-id]');
    if (!userNodes.length) {
      activeRailMsgId = '';
      syncRailActiveState();
      return;
    }
    const distFromBottom = elMessages.scrollHeight - elMessages.scrollTop - elMessages.clientHeight;
    if (distFromBottom <= 28) {
      activeRailMsgId = userNodes[userNodes.length - 1].dataset.msgId || '';
      syncRailActiveState();
      return;
    }
    const viewTop = elMessages.scrollTop;
    const anchor = viewTop + Math.min(180, elMessages.clientHeight * 0.42);
    let candidate = userNodes[0];
    for (let i = 0; i < userNodes.length; i += 1) {
      const node = userNodes[i];
      if (node.offsetTop <= anchor) candidate = node;
      else break;
    }
    activeRailMsgId = candidate?.dataset?.msgId || '';
    syncRailActiveState();
  }

  function renderUserMessageRail() {
    const sess = getActiveSession();
    const userMsgs = sess.messages.filter((m) => m.role === 'user');
    elMsgRail.textContent = '';
    hideRailPreview();
    if (!userMsgs.length) {
      elMsgRail.classList.add('is-empty');
      elMsgRail.classList.remove('is-visible');
      activeRailMsgId = '';
      return;
    }
    elMsgRail.classList.remove('is-empty');
    userMsgs.forEach((msg, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ai-sb-msg-dash';
      btn.dataset.msgId = msg.id;
      btn.setAttribute('aria-label', `跳转到第 ${idx + 1} 条提问`);
      const bar = document.createElement('span');
      bar.className = 'ai-sb-msg-dash-bar';
      btn.appendChild(bar);

      btn.addEventListener('pointerenter', () => showRailPreview(btn, msg, idx));
      btn.addEventListener('focus', () => showRailPreview(btn, msg, idx));
      btn.addEventListener('blur', scheduleHideRail);
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        jumpToMessage(msg.id);
      });
      elMsgRail.appendChild(btn);
    });
    updateActiveRailFromScroll();
  }

  const onMessagesWheel = () => showScrollbarTemporarily();
  const onMessagesScroll = () => {
    if (railScrollRaf) return;
    railScrollRaf = requestAnimationFrame(() => {
      railScrollRaf = 0;
      updateActiveRailFromScroll();
      if (hoveredDashEl && !elMsgPreview.classList.contains('hidden')) {
        positionPreviewForDash(hoveredDashEl);
      }
    });
  };
  const onRailPointerEnter = () => {
    if (elMsgRail.classList.contains('is-empty')) return;
    clearTimeout(railHideTimer);
    elMsgRail.classList.add('is-visible');
  };
  const onRailPointerLeave = () => {
    scheduleHideRail();
  };

  elMessages.addEventListener('wheel', onMessagesWheel, { passive: true });
  elMessages.addEventListener('scroll', onMessagesScroll, { passive: true });
  elMsgRail.addEventListener('pointerenter', onRailPointerEnter);
  elMsgRail.addEventListener('pointerleave', onRailPointerLeave);

  function scrollToBottom() {
    elMessages.scrollTop = elMessages.scrollHeight;
  }

  function createMessageElement(msg, index, msgList) {
    const item = document.createElement('div');
    item.className = `ai-sb-msg is-${msg.role}`;
    item.dataset.msgId = msg.id;

    if (msg.role === 'user') {
      const bubble = document.createElement('div');
      bubble.className = 'ai-sb-bubble is-user';

      if (Array.isArray(msg.attachments) && msg.attachments.length > 0) {
        const attBox = document.createElement('div');
        attBox.className = 'ai-sb-msg-atts';
        msg.attachments.forEach((att) => {
          if (att.kind === 'image' && att.previewUrl) {
            const img = document.createElement('img');
            img.className = 'ai-sb-msg-img';
            img.src = att.previewUrl;
            img.alt = att.name || '图片';
            img.addEventListener('click', () => openImageLightbox(att.previewUrl, att.name));
            attBox.appendChild(img);
          } else {
            const chip = document.createElement('div');
            chip.className = 'ai-sb-msg-file';
            chip.innerHTML = `<span class="qi">${qingIconSvg(att.kind === 'image' ? 'image' : 'file-text')}</span>`;
            const nm = document.createElement('span');
            nm.textContent = att.name || '附件';
            chip.appendChild(nm);
            attBox.appendChild(chip);
          }
        });
        bubble.appendChild(attBox);
      }

      if ((Array.isArray(msg.tokens) && msg.tokens.length > 0) || msg.text) {
        const txt = document.createElement('div');
        txt.className = 'ai-sb-user-text';
        const refLookup = new Map();
        if (Array.isArray(msg.referencedObjects)) {
          msg.referencedObjects.forEach((r) => {
            refLookup.set(refKeyOf(r), r);
            if (r.label) refLookup.set(`lbl:${r.label}`, r);
          });
        }
        if (Array.isArray(msg.tokens) && msg.tokens.length > 0) {
          msg.tokens.forEach((tok) => {
            if (tok.type === 'ref' && tok.label) {
              const span = document.createElement('span');
              span.className = 'ai-sb-msg-inline-ref';
              span.textContent = `@${tok.label}`;
              span.title = `点击定位「${tok.label}」`;
              const refData = refLookup.get(tok.refKey) || refLookup.get(`lbl:${tok.label}`);
              if (refData) {
                span.addEventListener('click', () => locateObjectByRef(refData));
              }
              txt.appendChild(span);
            } else if (tok.text) {
              txt.appendChild(document.createTextNode(tok.text));
            }
          });
        } else if (Array.isArray(msg.referencedObjects) && msg.referencedObjects.length > 0 && msg.text) {
          // 兼容旧历史消息：按 @名称 在句子中内联渲染标签
          const names = [...new Set(msg.referencedObjects.map((r) => r.label).filter(Boolean))]
            .sort((a, b) => b.length - a.length);
          if (names.length) {
            const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const re = new RegExp(`(@(?:${names.map(esc).join('|')}))`, 'g');
            const parts = String(msg.text).split(re);
            parts.forEach((part) => {
              if (part.startsWith('@') && names.includes(part.slice(1))) {
                const lbl = part.slice(1);
                const span = document.createElement('span');
                span.className = 'ai-sb-msg-inline-ref';
                span.textContent = part;
                const refData = refLookup.get(`lbl:${lbl}`);
                if (refData) span.addEventListener('click', () => locateObjectByRef(refData));
                txt.appendChild(span);
              } else if (part) {
                txt.appendChild(document.createTextNode(part));
              }
            });
          } else {
            txt.textContent = msg.text;
          }
        } else {
          txt.textContent = msg.text || '';
        }
        bubble.appendChild(txt);
      }

      item.appendChild(bubble);
      return item;
    }

    const meta = document.createElement('div');
    meta.className = 'ai-sb-model-meta';
    const modelObj = models.find((m) => m.id === msg.model);
    const metaLbl = document.createElement('span');
    metaLbl.textContent = modelObj ? modelObj.label : (msg.model || getSelectedModelObj().label);
    meta.appendChild(metaLbl);

    const bubble = document.createElement('div');
    bubble.className = 'ai-sb-bubble is-model';

    if (msg.thought) {
      const details = document.createElement('details');
      details.className = 'ai-sb-thought';
      const summary = document.createElement('summary');
      summary.textContent = '思考过程';
      const thoughtBody = document.createElement('div');
      thoughtBody.className = 'ai-sb-thought-body';
      thoughtBody.textContent = msg.thought;
      details.append(summary, thoughtBody);
      bubble.appendChild(details);
    }

    const body = document.createElement('div');
    body.className = 'ai-sb-model-body';
    if (msg.streaming && !msg.text) {
      const typing = document.createElement('div');
      typing.className = 'ai-sb-typing';
      typing.innerHTML = '<span></span><span></span><span></span>';
      body.appendChild(typing);
    } else {
      renderMarkdown(body, msg.text || '', msg);
      if (msg.streaming) {
        const cursor = document.createElement('span');
        cursor.className = 'ai-sb-cursor';
        body.appendChild(cursor);
      }
    }
    bubble.appendChild(body);

    if (msg.error) {
      const errBox = document.createElement('div');
      errBox.className = 'ai-sb-error';
      const errTxt = document.createElement('div');
      errTxt.textContent = msg.error;
      errBox.appendChild(errTxt);
      if (index === msgList.length - 1 && !isStreaming) {
        const retryBtn = document.createElement('button');
        retryBtn.type = 'button';
        retryBtn.className = 'btn ghost ai-sb-retry-btn';
        retryBtn.textContent = '重试';
        retryBtn.addEventListener('click', () => retryLastUserMessage());
        errBox.appendChild(retryBtn);
      }
      bubble.appendChild(errBox);
    }

    if (!msg.streaming && msg.text) {
      const foot = document.createElement('div');
      foot.className = 'ai-sb-msg-foot';
      foot.appendChild(createCopyButton(() => msg.text, '复制全文'));
      bubble.appendChild(foot);
    }

    item.append(meta, bubble);
    return item;
  }

  function renderMessages() {
    const sess = getActiveSession();
    elMessages.textContent = '';
    if (!sess.messages.length) {
      renderUserMessageRail();
      return;
    }
    sess.messages.forEach((msg, idx) => {
      elMessages.appendChild(createMessageElement(msg, idx, sess.messages));
    });
    scrollToBottom();
    renderUserMessageRail();
  }

  function updateStreamingMessageDOM(msg) {
    const sess = getActiveSession();
    const el = elMessages.querySelector(`[data-msg-id="${msg.id}"]`);
    if (!el) {
      renderMessages();
      return;
    }
    const idx = sess.messages.findIndex((m) => m.id === msg.id);
    const nextEl = createMessageElement(msg, idx, sess.messages);
    el.replaceWith(nextEl);
    const distFromBottom = elMessages.scrollHeight - elMessages.scrollTop - elMessages.clientHeight;
    if (distFromBottom < 180) {
      scrollToBottom();
    }
  }

  /* ---------- 9. 发送与 SSE 流式解析 ---------- */
  function autoResizeTextarea() {
    elInput.style.height = 'auto';
    const nextH = Math.min(132, Math.max(46, elInput.scrollHeight));
    elInput.style.height = `${nextH}px`;
  }

  function hasEditorContent() {
    if (elInput.querySelector('.ai-sb-inline-ref')) return true;
    return Boolean((elInput.textContent || '').replace(/\u200B/g, '').trim());
  }

  function syncSendBtnState() {
    if (isStreaming) {
      elSendBtn.disabled = false;
      elSendBtn.classList.add('is-stop');
      elSendBtn.title = '停止生成';
      elSendIcon.innerHTML = qingIconSvg('stop');
      return;
    }
    const canSend = hasEditorContent() || pendingAttachments.length > 0;
    elSendBtn.disabled = !canSend;
    elSendBtn.classList.remove('is-stop');
    elSendBtn.title = '发送（Enter）';
    elSendIcon.innerHTML = qingIconSvg('send');
  }

  function stopStreaming() {
    if (abortCtrl) {
      abortCtrl.abort();
      abortCtrl = null;
    }
  }

  async function maybeAutoExecuteActionBlocks(assistantMsg) {
    if (!autoExecActions || !assistantMsg?.text) return;
    const regex = /```glb-action\s*([\s\S]*?)\s*```/gi;
    let match;
    let idx = 0;
    if (!assistantMsg.actionStates) assistantMsg.actionStates = {};
    while ((match = regex.exec(assistantMsg.text)) !== null) {
      const parsed = parseGlbActionPayload(match[1]);
      if (parsed && !assistantMsg.actionStates[String(idx)]) {
        const res = await executeGlbActions(parsed, { getContext, storyboardApi });
        const text = res.logs.join('；') || (res.ok ? '已自动执行' : '执行未生效');
        assistantMsg.actionStates[String(idx)] = { ok: res.ok, text };
        onToast?.(res.ok ? `已自动执行：${text}` : `自动执行失败：${text}`);
      }
      idx += 1;
    }
    persistStore();
    syncContextHint();
  }

  async function runCompletion(sess, assistantMsg) {
    isStreaming = true;
    syncSendBtnState();
    abortCtrl = new AbortController();

    // 同一模型续聊且技能已在首轮写入上下文时，仅发送本轮最新消息以复用云端记忆并节省重复 token
    const canContinue = Boolean(
      sess.lastInteractionId
      && sess.skillSent
      && (!sess.lastModelId || sess.lastModelId === assistantMsg.model)
    );
    const validMessages = sess.messages.filter((m) => m.id !== assistantMsg.id && !m.error);
    const messagesToSend = canContinue
      ? (() => {
        const lastUser = [...validMessages].reverse().find((m) => m.role === 'user');
        return lastUser ? [lastUser] : validMessages.slice(-1);
      })()
      : validMessages;

    // 前端消息仅保留干净文本与 @物体名称，空间坐标/尺寸等详细数据独立随 referencedObjects 传给后端
    const payloadMessages = messagesToSend.map((m) => ({
      role: m.role,
      text: m.text || '',
      referencedObjects: m.role === 'user' && Array.isArray(m.referencedObjects)
        ? m.referencedObjects
        : [],
      attachments: Array.isArray(m.attachments)
        ? m.attachments.map((a) => ({
          name: a.name,
          mimeType: a.mimeType,
          kind: a.kind,
          textContent: a.textContent,
          dataBase64: a.dataBase64,
        }))
        : [],
    }));

    const lastUserWithRefs = [...sess.messages].reverse().find((m) => m.role === 'user' && Array.isArray(m.referencedObjects) && m.referencedObjects.length > 0);
    const turnRefs = lastUserWithRefs ? lastUserWithRefs.referencedObjects : [];

    try {
      const res = await fetch('/api/ai-storyboard/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: assistantMsg.model,
          messages: payloadMessages,
          sceneContext: buildSceneContext(turnRefs),
          previousInteractionId: canContinue ? sess.lastInteractionId : '',
          skillInjected: canContinue,
        }),
        signal: abortCtrl.signal,
      });

      const contentType = res.headers.get('content-type') || '';
      if (!res.ok) {
        let errText = `请求失败（HTTP ${res.status}）`;
        if (contentType.includes('application/json')) {
          const data = await res.json().catch(() => null);
          if (data?.error) errText = data.error;
        } else {
          const raw = await res.text().catch(() => '');
          if (raw) errText = raw.slice(0, 200);
        }
        throw new Error(errText);
      }

      if (!res.body) {
        throw new Error('服务端未返回流式响应');
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const chunks = buffer.split('\n\n');
        buffer = chunks.pop() || '';

        for (const chunk of chunks) {
          const line = chunk.split('\n').find((l) => l.startsWith('data:'));
          if (!line) continue;
          const rawJson = line.slice(5).trim();
          if (!rawJson) continue;
          let evt;
          try {
            evt = JSON.parse(rawJson);
          } catch {
            continue;
          }

          if (evt.type === 'delta' && evt.text) {
            assistantMsg.text += evt.text;
            updateStreamingMessageDOM(assistantMsg);
          } else if (evt.type === 'thought' && evt.text) {
            assistantMsg.thought += evt.text;
            updateStreamingMessageDOM(assistantMsg);
          } else if (evt.type === 'done') {
            if (typeof evt.interactionId === 'string' && evt.interactionId.trim()) {
              sess.lastInteractionId = evt.interactionId.trim();
              sess.skillSent = Boolean(evt.skillInjected !== false);
              sess.lastModelId = evt.model || assistantMsg.model;
            }
          } else if (evt.type === 'error') {
            assistantMsg.error = evt.error || '调用失败';
            updateStreamingMessageDOM(assistantMsg);
          }
        }
      }
    } catch (err) {
      if (err?.name === 'AbortError') {
        if (!assistantMsg.text) {
          assistantMsg.text = '（已停止生成）';
        }
      } else {
        assistantMsg.error = err?.message || '网络连接异常，请稍后重试';
      }
    } finally {
      assistantMsg.streaming = false;
      isStreaming = false;
      abortCtrl = null;
      sess.updatedAt = Date.now();
      if (!assistantMsg.error && autoExecActions) {
        await maybeAutoExecuteActionBlocks(assistantMsg);
      }
      persistStore();
      if (store.activeId === sess.id) {
        updateStreamingMessageDOM(assistantMsg);
      }
      if (historyOpen) {
        renderHistoryDrawer();
      }
      syncSendBtnState();
    }
  }

  async function sendMessage() {
    if (isStreaming) {
      stopStreaming();
      return;
    }

    const serialized = serializeEditor();
    if (!serialized.text && !serialized.referencedObjects.length && !pendingAttachments.length) return;

    closeMentionPicker();
    setHistoryOpen(false);
    const sess = getActiveSession();

    const userMsg = {
      id: uid('user'),
      role: 'user',
      text: serialized.text,
      tokens: serialized.tokens,
      attachments: pendingAttachments.map((a) => ({ ...a })),
      referencedObjects: serialized.referencedObjects,
      ts: Date.now(),
    };
    const assistantMsg = {
      id: uid('model'),
      role: 'model',
      model: selectedModelId,
      text: '',
      thought: '',
      error: '',
      streaming: true,
      actionStates: {},
      ts: Date.now(),
    };

    const wasEmpty = sess.messages.length === 0;
    sess.messages.push(userMsg, assistantMsg);
    if (wasEmpty || sess.title === '新对话') {
      sess.title = makeSessionTitle(sess.messages);
    }
    sess.modelId = selectedModelId;
    sess.updatedAt = Date.now();

    pendingAttachments = [];
    clearEditor();
    renderPendingAttachments();
    persistStore();
    renderMessages();
    syncContextHint();

    await runCompletion(sess, assistantMsg);
  }

  async function retryLastUserMessage() {
    if (isStreaming) return;
    const sess = getActiveSession();
    while (sess.messages.length > 0 && sess.messages[sess.messages.length - 1].role === 'model' && sess.messages[sess.messages.length - 1].error) {
      sess.messages.pop();
    }
    if (!sess.messages.length || sess.messages[sess.messages.length - 1].role !== 'user') return;

    const assistantMsg = {
      id: uid('model'),
      role: 'model',
      model: selectedModelId,
      text: '',
      thought: '',
      error: '',
      streaming: true,
      actionStates: {},
      ts: Date.now(),
    };
    sess.messages.push(assistantMsg);
    renderMessages();
    await runCompletion(sess, assistantMsg);
  }

  /* ---------- 10. 事件绑定 ---------- */
  elAutoExecChk.addEventListener('change', (e) => {
    autoExecActions = Boolean(e.target.checked);
    writePref(AUTO_EXEC_PREF_KEY, autoExecActions ? '1' : '0');
    onToast?.(autoExecActions ? '已开启：自动执行 AI 场景指令' : '已切换为手动确认执行场景指令');
  });

  const onDocPointerCloseMention = (e) => {
    if (!mentionState.open) return;
    if (elMentionPop.contains(e.target) || elInput.contains(e.target)) return;
    closeMentionPicker();
  };
  document.addEventListener('pointerdown', onDocPointerCloseMention);

  elInput.addEventListener('input', () => {
    // 清理空浏览器残留 <br> 确保 placeholder 正常显示
    if (!elInput.querySelector('.ai-sb-inline-ref') && !(elInput.textContent || '').trim()) {
      elInput.innerHTML = '';
    }
    saveEditorRange();
    autoResizeTextarea();
    syncSelectedObject();
    syncSendBtnState();
    detectMentionTrigger();
  });

  elInput.addEventListener('mouseup', saveEditorRange);
  elInput.addEventListener('keyup', (e) => {
    saveEditorRange();
    if (!['ArrowDown', 'ArrowUp', 'Enter', 'Tab', 'Escape'].includes(e.key)) {
      detectMentionTrigger();
    }
  });
  elInput.addEventListener('blur', () => {
    saveEditorRange();
  });

  elInput.addEventListener('keydown', (e) => {
    if (mentionState.open) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        mentionState.activeIndex = (mentionState.activeIndex + 1) % mentionState.items.length;
        renderMentionPicker();
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        mentionState.activeIndex = (mentionState.activeIndex - 1 + mentionState.items.length) % mentionState.items.length;
        renderMentionPicker();
        return;
      }
      if ((e.key === 'Enter' || e.key === 'Tab') && !e.isComposing) {
        e.preventDefault();
        pickMentionItem(mentionState.items[mentionState.activeIndex]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeMentionPicker();
        return;
      }
    }

    // 原子删除：光标紧邻内联引用标签后按 Backspace 或前按 Delete 整块移除
    if ((e.key === 'Backspace' || e.key === 'Delete') && !e.isComposing) {
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0 && sel.isCollapsed) {
        const r = sel.getRangeAt(0);
        const container = r.startContainer;
        const offset = r.startOffset;
        let targetChip = null;
        if (e.key === 'Backspace') {
          if (container.nodeType === Node.TEXT_NODE && offset === 0) {
            const prev = container.previousSibling;
            if (prev?.nodeType === Node.ELEMENT_NODE && prev.classList?.contains('ai-sb-inline-ref')) {
              targetChip = prev;
            }
          } else if (container === elInput && offset > 0) {
            const prev = container.childNodes[offset - 1];
            if (prev?.nodeType === Node.ELEMENT_NODE && prev.classList?.contains('ai-sb-inline-ref')) {
              targetChip = prev;
            }
          }
        } else if (e.key === 'Delete') {
          if (container.nodeType === Node.TEXT_NODE && offset === (container.textContent || '').length) {
            const next = container.nextSibling;
            if (next?.nodeType === Node.ELEMENT_NODE && next.classList?.contains('ai-sb-inline-ref')) {
              targetChip = next;
            }
          } else if (container === elInput && offset < container.childNodes.length) {
            const next = container.childNodes[offset];
            if (next?.nodeType === Node.ELEMENT_NODE && next.classList?.contains('ai-sb-inline-ref')) {
              targetChip = next;
            }
          }
        }
        if (targetChip) {
          e.preventDefault();
          inlineRefMap.delete(targetChip.dataset.refId);
          targetChip.remove();
          if (!elInput.querySelector('.ai-sb-inline-ref') && !(elInput.textContent || '').trim()) {
            elInput.innerHTML = '';
          }
          autoResizeTextarea();
          syncSelectedObject();
          syncSendBtnState();
          return;
        }
      }
    }

    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      sendMessage();
    }
  });

  elInput.addEventListener('paste', (e) => {
    const items = Array.from(e.clipboardData?.items || []);
    const files = items
      .filter((it) => it.kind === 'file')
      .map((it) => it.getAsFile())
      .filter(Boolean);
    if (files.length > 0) {
      e.preventDefault();
      addFiles(files, { forceImage: files.every((f) => String(f.type || '').startsWith('image/')) });
      return;
    }
    const plain = e.clipboardData?.getData('text/plain');
    if (typeof plain === 'string') {
      e.preventDefault();
      const inserted = document.execCommand?.('insertText', false, plain);
      if (!inserted) {
        const sel = window.getSelection();
        if (sel && sel.rangeCount > 0) {
          const r = sel.getRangeAt(0);
          r.deleteContents();
          r.insertNode(document.createTextNode(plain));
          r.collapse(false);
        }
      }
      autoResizeTextarea();
      syncSendBtnState();
    }
  });

  elSendBtn.addEventListener('click', () => sendMessage());
  elAttachImgBtn.addEventListener('click', () => elImageInput.click());
  elAttachFileBtn.addEventListener('click', () => elFileInput.click());
  elCaptureBtn.addEventListener('click', () => captureViewportToAttachment());
  elRefObjBtn?.addEventListener('click', () => toggleReferenceSelectedObject());

  elImageInput.addEventListener('change', (e) => {
    addFiles(e.target.files, { forceImage: true });
    elImageInput.value = '';
  });

  elFileInput.addEventListener('change', (e) => {
    addFiles(e.target.files);
    elFileInput.value = '';
  });

  // 面板拖拽上传
  let dragDepth = 0;
  root.addEventListener('dragenter', (e) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    dragDepth += 1;
    elDropzone.classList.add('is-active');
  });
  root.addEventListener('dragover', (e) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
  });
  root.addEventListener('dragleave', (e) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) {
      elDropzone.classList.remove('is-active');
    }
  });
  root.addEventListener('drop', (e) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    dragDepth = 0;
    elDropzone.classList.remove('is-active');
    if (e.dataTransfer.files?.length) {
      addFiles(e.dataTransfer.files);
    }
  });

  // 初始化
  syncModelTriggerLabel();
  syncContextHint();
  syncSelectedObject();
  syncSendBtnState();
  renderMessages();
  fetchServerModels();

  return {
    root,
    setModelKey(nextKey) {
      stopStreaming();
      modelKey = nextKey || 'default';
      store = loadSessionsStore(modelKey, selectedModelId);
      clearEditor();
      closeMentionPicker();
      setHistoryOpen(false);
      renderPendingAttachments();
      renderMessages();
      syncContextHint();
      syncSelectedObject();
    },
    onActivate() {
      syncContextHint();
      syncSelectedObject();
      requestAnimationFrame(() => {
        scrollToBottom();
        elInput.focus({ preventScroll: true });
      });
    },
    startNewChat,
    setHistoryOpen,
    syncContextHint,
    syncSelectedObject,
    toggleReferenceSelectedObject,
    getMessages: () => getActiveSession().messages,
    getSessions: () => store.sessions,
    getSelectedModel: () => selectedModelId,
    setSelectedModel,
    dispose() {
      stopStreaming();
      clearTimeout(clearAllTimer);
      clearTimeout(wheelScrollTimer);
      clearTimeout(navHighlightTimer);
      clearTimeout(railHideTimer);
      if (railScrollRaf) {
        cancelAnimationFrame(railScrollRaf);
        railScrollRaf = 0;
      }
      elMessagesWrap.removeEventListener('wheel', onMessagesWheel);
      elMessages.removeEventListener('scroll', onMessagesScroll);
      elMsgRail.removeEventListener('pointerenter', onRailPointerEnter);
      elMsgRail.removeEventListener('pointerleave', onRailPointerLeave);
      document.removeEventListener('pointerdown', onDocClickCloseHistory);
      document.removeEventListener('pointerdown', onDocPointerCloseMention);
      document.removeEventListener('keydown', onDocKeyCloseHistory);
      root.remove();
    },
  };
}

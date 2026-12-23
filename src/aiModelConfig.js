/* ============================================================
 * AI 模型与环境配置共享中心（src/aiModelConfig.js）
 * - 统一管理「内置 Gemini」与多卡片式「第三方与本地网关」配置
 * - 卡片地址与模型列表持久化到 localStorage；API Key 仅保存在当前页面内存 Map 中，绝不写入本地存储
 * - 在右上角「模型与环境设置」弹窗与 AI 分镜对话顶栏下拉列表之间实现双向实时同步
 * ==========================================================*/

export const AI_ENV_CONFIG_KEY = 'glb_studio_ai_env_config_v2';
export const LEGACY_ENV_CONFIG_KEY = 'glb_studio_ai_env_config_v1';
export const LEGACY_MODEL_PREF_KEY = 'glb_studio_ai_storyboard_model_v1';
export const GATEWAY_VALUE_PREFIX = 'gw:';
export const GATEWAY_CARD_SEP = '::';

export const BUILTIN_FALLBACK_MODELS = [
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

export const GATEWAY_PRESETS = {
  deepseek: {
    key: 'deepseek',
    group: 'cloud',
    label: 'DeepSeek',
    desc: '支持 DeepSeek-V3 / R1 推理接口',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModelId: 'deepseek-chat',
    suggestedModels: ['deepseek-chat', 'deepseek-reasoner'],
    authMode: 'card_key',
    keyPlaceholder: 'sk-...',
  },
  openai: {
    key: 'openai',
    group: 'cloud',
    label: 'OpenAI',
    desc: '支持 GPT-4o / GPT-4.1 / o3-mini 官方接口',
    baseUrl: 'https://api.openai.com/v1',
    defaultModelId: 'gpt-4o-mini',
    suggestedModels: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1', 'o3-mini'],
    authMode: 'card_key',
    keyPlaceholder: 'sk-...',
  },
  qwen: {
    key: 'qwen',
    group: 'cloud',
    label: '通义千问 (DashScope)',
    desc: '阿里云百炼 OpenAI 兼容模式接口',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    defaultModelId: 'qwen-plus',
    suggestedModels: ['qwen-plus', 'qwen-max', 'qwen-turbo', 'qwq-plus'],
    authMode: 'card_key',
    keyPlaceholder: 'sk-...',
  },
  moonshot: {
    key: 'moonshot',
    group: 'cloud',
    label: 'Moonshot (Kimi)',
    desc: '月之暗面 Kimi 长上下文推理接口',
    baseUrl: 'https://api.moonshot.cn/v1',
    defaultModelId: 'moonshot-v1-8k',
    suggestedModels: ['moonshot-v1-8k', 'moonshot-v1-32k', 'moonshot-v1-128k'],
    authMode: 'card_key',
    keyPlaceholder: 'sk-...',
  },
  zhipu: {
    key: 'zhipu',
    group: 'cloud',
    label: '智谱 GLM',
    desc: '智谱清言开放平台 OpenAI 兼容接口',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    defaultModelId: 'glm-4-plus',
    suggestedModels: ['glm-4-plus', 'glm-4-flash', 'glm-4-air'],
    authMode: 'card_key',
    keyPlaceholder: '输入智谱 API Key',
  },
  siliconflow: {
    key: 'siliconflow',
    group: 'cloud',
    label: 'SiliconFlow (硅基流动)',
    desc: '聚合托管 DeepSeek / Qwen / Llama 等开源模型',
    baseUrl: 'https://api.siliconflow.cn/v1',
    defaultModelId: 'deepseek-ai/DeepSeek-V3',
    suggestedModels: ['deepseek-ai/DeepSeek-V3', 'deepseek-ai/DeepSeek-R1', 'Qwen/Qwen2.5-72B-Instruct'],
    authMode: 'card_key',
    keyPlaceholder: 'sk-...',
  },
  volcengine: {
    key: 'volcengine',
    group: 'cloud',
    label: '火山方舟 (豆包)',
    desc: '字节跳动火山方舟 OpenAI 兼容接口（可填接入点 ID）',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    defaultModelId: 'doubao-1-5-pro-32k-250115',
    suggestedModels: ['doubao-1-5-pro-32k-250115', 'doubao-1-5-lite-32k-250115'],
    authMode: 'card_key',
    keyPlaceholder: '输入方舟 API Key',
  },
  openrouter: {
    key: 'openrouter',
    group: 'cloud',
    label: 'OpenRouter',
    desc: '一站式聚合 Claude / GPT / DeepSeek / Gemini 路由',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModelId: 'openai/gpt-4o-mini',
    suggestedModels: ['openai/gpt-4o-mini', 'anthropic/claude-3.5-sonnet', 'deepseek/deepseek-chat'],
    authMode: 'card_key',
    keyPlaceholder: 'sk-or-...',
  },
  xai: {
    key: 'xai',
    group: 'cloud',
    label: 'xAI (Grok)',
    desc: 'xAI Grok OpenAI 兼容文本与视觉接口',
    baseUrl: 'https://api.x.ai/v1',
    defaultModelId: 'grok-2-latest',
    suggestedModels: ['grok-2-latest', 'grok-2-vision-1212'],
    authMode: 'card_key',
    keyPlaceholder: 'xai-...',
  },
  groq: {
    key: 'groq',
    group: 'cloud',
    label: 'Groq',
    desc: '高速开源模型推理接口（Llama / Qwen）',
    baseUrl: 'https://api.groq.com/openai/v1',
    defaultModelId: 'llama-3.3-70b-versatile',
    suggestedModels: ['llama-3.3-70b-versatile', 'qwen-2.5-32b'],
    authMode: 'card_key',
    keyPlaceholder: 'gsk_...',
  },
  minimax: {
    key: 'minimax',
    group: 'cloud',
    label: 'MiniMax',
    desc: 'MiniMax OpenAI 兼容对话接口',
    baseUrl: 'https://api.minimax.chat/v1',
    defaultModelId: 'MiniMax-Text-01',
    suggestedModels: ['MiniMax-Text-01', 'abab6.5s-chat'],
    authMode: 'card_key',
    keyPlaceholder: '输入 MiniMax API Key',
  },
  custom: {
    key: 'custom',
    group: 'cloud',
    label: '自定义兼容网关',
    desc: '任意兼容 /chat/completions 的第三方或中转接口',
    baseUrl: '',
    defaultModelId: '',
    suggestedModels: [],
    authMode: 'card_key',
    keyPlaceholder: 'sk-...（免密网关可留空）',
  },
  ollama: {
    key: 'ollama',
    group: 'local',
    label: 'Ollama 本地',
    desc: '本机 Ollama 免密 OpenAI 兼容服务（默认端口 11434）',
    baseUrl: 'http://127.0.0.1:11434/v1',
    defaultModelId: 'qwen2.5:14b',
    suggestedModels: ['qwen2.5:14b', 'llama3.1:8b', 'deepseek-r1:14b'],
    authMode: 'none',
    keyPlaceholder: '本地免密可留空',
  },
  lmstudio: {
    key: 'lmstudio',
    group: 'local',
    label: 'LM Studio',
    desc: '本机 LM Studio 推理服务（默认端口 1234）',
    baseUrl: 'http://127.0.0.1:1234/v1',
    defaultModelId: 'local-model',
    suggestedModels: ['local-model'],
    authMode: 'none',
    keyPlaceholder: '本地免密可留空',
  },
  vllm: {
    key: 'vllm',
    group: 'local',
    label: 'vLLM 本地',
    desc: '自托管 vLLM OpenAI 兼容推理服务（默认端口 8000）',
    baseUrl: 'http://127.0.0.1:8000/v1',
    defaultModelId: 'Qwen/Qwen2.5-14B-Instruct',
    suggestedModels: ['Qwen/Qwen2.5-14B-Instruct'],
    authMode: 'none',
    keyPlaceholder: '本地免密可留空',
  },
};

function clampNum(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function readJsonStorage(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function readStringStorage(key, fallback = '') {
  try {
    return localStorage.getItem(key) || fallback;
  } catch {
    return fallback;
  }
}

function writeJsonStorage(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // 忽略隐私模式或配额异常
  }
}

function writeStringStorage(key, value) {
  try {
    localStorage.setItem(key, String(value ?? ''));
  } catch {
    // 忽略
  }
}

function makeCardId() {
  return `card_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

// 仅在页面内存中保存第三方卡片 API Key，绝不写入 localStorage / 文件 / 备份
const memoryCardKeys = new Map();

export function setCardApiKey(cardId, apiKey) {
  const id = String(cardId || '').trim();
  if (!id) return;
  const clean = String(apiKey || '').trim();
  if (!clean) {
    memoryCardKeys.delete(id);
  } else {
    memoryCardKeys.set(id, clean);
  }
}

export function getCardApiKey(cardId) {
  const id = String(cardId || '').trim();
  return id ? (memoryCardKeys.get(id) || '') : '';
}

export function hasCardApiKey(cardId) {
  return Boolean(getCardApiKey(cardId));
}

export function clearCardApiKey(cardId) {
  const id = String(cardId || '').trim();
  if (id) memoryCardKeys.delete(id);
}

let builtinModels = BUILTIN_FALLBACK_MODELS.map((m) => ({ ...m }));
let serverStatus = {
  geminiConfigured: false,
  gatewayKeyConfigured: false,
  loaded: false,
};

function dedupeStrings(arr, limit = 60) {
  const out = [];
  if (!Array.isArray(arr)) return out;
  for (const item of arr) {
    const s = String(item || '').trim();
    if (s && !out.includes(s)) {
      out.push(s);
      if (out.length >= limit) break;
    }
  }
  return out;
}

function normalizeAuthMode(mode, presetSpec) {
  if (mode === 'none' || mode === 'card_key' || mode === 'env_bearer') return mode;
  return presetSpec?.authMode || 'card_key';
}

function normalizeCard(raw = {}) {
  const preset = GATEWAY_PRESETS[raw.preset] ? raw.preset : 'custom';
  const presetSpec = GATEWAY_PRESETS[preset];
  const id = String(raw.id || '').trim() || makeCardId();
  const baseUrl = String(raw.baseUrl ?? presetSpec.baseUrl ?? '').trim();
  const defaultModelId = String(raw.defaultModelId ?? raw.modelId ?? '').trim();
  const models = dedupeStrings([
    ...(defaultModelId ? [defaultModelId] : []),
    ...(Array.isArray(raw.models) ? raw.models : []),
  ], 40);
  const discoveredModels = dedupeStrings(raw.discoveredModels, 60);
  const name = String(raw.name ?? raw.label ?? presetSpec.label).trim() || presetSpec.label;
  const authMode = normalizeAuthMode(raw.authMode, presetSpec);

  return {
    id,
    name,
    preset,
    baseUrl,
    defaultModelId: defaultModelId || models[0] || '',
    models,
    discoveredModels,
    authMode,
    temperature: Number(clampNum(raw.temperature, 0, 1.5, 0.7).toFixed(2)),
    timeoutSec: Math.round(clampNum(raw.timeoutSec, 10, 300, 60)),
  };
}

function isCardReady(card) {
  return Boolean(card && card.baseUrl && card.defaultModelId);
}

function encodeGatewayValue(cardId, modelId) {
  return `${GATEWAY_VALUE_PREFIX}${cardId}${GATEWAY_CARD_SEP}${modelId}`;
}

export function isGatewayModelValue(val) {
  return typeof val === 'string' && val.startsWith(GATEWAY_VALUE_PREFIX);
}

export function parseGatewayModelValue(val) {
  if (!isGatewayModelValue(val)) return { cardId: '', modelId: '' };
  const body = val.slice(GATEWAY_VALUE_PREFIX.length);
  const sepIdx = body.indexOf(GATEWAY_CARD_SEP);
  if (sepIdx >= 0) {
    return {
      cardId: body.slice(0, sepIdx),
      modelId: body.slice(sepIdx + GATEWAY_CARD_SEP.length),
    };
  }
  return { cardId: '', modelId: body };
}

export function getGatewayModelIdFromValue(val) {
  return parseGatewayModelValue(val).modelId;
}

function isAutoMigratedCard(card) {
  return Boolean(card && card.id === 'card_migrated');
}

function loadInitialConfig() {
  const defaultGemini = BUILTIN_FALLBACK_MODELS[0].id;
  const savedV2 = readJsonStorage(AI_ENV_CONFIG_KEY);
  const legacyModel = readStringStorage(LEGACY_MODEL_PREF_KEY, '');

  if (savedV2 && typeof savedV2 === 'object') {
    const rawCards = Array.isArray(savedV2.gatewayCards) ? savedV2.gatewayCards : [];
    const gatewayCards = rawCards
      .map((c) => normalizeCard(c))
      .filter((c) => !isAutoMigratedCard(c) && (c.baseUrl || c.defaultModelId));
    const removedLegacyCard = rawCards.length !== gatewayCards.length;

    let geminiModelId = String(savedV2.geminiModelId || '').trim();
    if (!geminiModelId) {
      geminiModelId = legacyModel && !isGatewayModelValue(legacyModel) ? legacyModel : defaultGemini;
    }
    let activeCardId = String(savedV2.activeCardId || '').trim();
    if (!gatewayCards.some((c) => c.id === activeCardId)) {
      activeCardId = gatewayCards[0]?.id || '';
    }
    const activeCard = gatewayCards.find((c) => c.id === activeCardId);
    const activeProvider = savedV2.activeProvider === 'gateway' && isCardReady(activeCard)
      ? 'gateway'
      : 'gemini';
    return {
      config: {
        activeProvider,
        geminiModelId,
        gatewayCards,
        activeCardId,
      },
      needsPersist: removedLegacyCard,
    };
  }

  // 仅继承旧版内置 Gemini 模型选择；不再自动将旧版网关配置迁移为卡片
  const savedV1 = readJsonStorage(LEGACY_ENV_CONFIG_KEY);
  let geminiModelId = '';
  if (savedV1 && typeof savedV1 === 'object') {
    geminiModelId = String(savedV1.geminiModelId || '').trim();
  }
  if (!geminiModelId) {
    geminiModelId = legacyModel && !isGatewayModelValue(legacyModel) ? legacyModel : defaultGemini;
  }
  return {
    config: {
      activeProvider: 'gemini',
      geminiModelId,
      gatewayCards: [],
      activeCardId: '',
    },
    needsPersist: Boolean(savedV1),
  };
}

const initResult = loadInitialConfig();
let currentConfig = initResult.config;
const listeners = new Set();

if (initResult.needsPersist) {
  persistConfig();
}

function persistConfig() {
  // 严格只序列化非敏感元数据，绝不写入任何 API Key
  const safeSnapshot = {
    activeProvider: currentConfig.activeProvider,
    geminiModelId: currentConfig.geminiModelId,
    activeCardId: currentConfig.activeCardId,
    gatewayCards: currentConfig.gatewayCards.map((c) => ({
      id: c.id,
      name: c.name,
      preset: c.preset,
      baseUrl: c.baseUrl,
      defaultModelId: c.defaultModelId,
      models: c.models,
      discoveredModels: c.discoveredModels,
      authMode: c.authMode,
      temperature: c.temperature,
      timeoutSec: c.timeoutSec,
    })),
  };
  writeJsonStorage(AI_ENV_CONFIG_KEY, safeSnapshot);
  writeStringStorage(LEGACY_MODEL_PREF_KEY, getEffectiveModelValue());
}

function emitConfigChange(reason = 'update') {
  const snapshot = getAiModelConfig();
  listeners.forEach((fn) => {
    try {
      fn(snapshot, reason);
    } catch {
      // 避免单个订阅方异常阻断同步
    }
  });
}

export function subscribeAiModelConfig(listener) {
  if (typeof listener !== 'function') return () => {};
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getBuiltinModels() {
  return builtinModels.map((m) => ({ ...m }));
}

export function getServerModelStatus() {
  return { ...serverStatus };
}

export function getGatewayCards() {
  return currentConfig.gatewayCards.map((c) => ({
    ...c,
    models: [...c.models],
    discoveredModels: [...c.discoveredModels],
  }));
}

export function getGatewayCard(cardId) {
  const hit = currentConfig.gatewayCards.find((c) => c.id === cardId);
  if (!hit) return null;
  return {
    ...hit,
    models: [...hit.models],
    discoveredModels: [...hit.discoveredModels],
  };
}

export function getActiveGatewayCard(cfg = currentConfig) {
  const cards = cfg?.gatewayCards || [];
  if (!cards.length) return null;
  return cards.find((c) => c.id === cfg.activeCardId) || cards[0] || null;
}

export function getAiModelConfig() {
  const activeCard = getActiveGatewayCard(currentConfig);
  return {
    activeProvider: currentConfig.activeProvider,
    geminiModelId: currentConfig.geminiModelId,
    activeCardId: currentConfig.activeCardId,
    gatewayCards: getGatewayCards(),
    // 兼容字段
    gateway: activeCard
      ? {
        enabled: true,
        preset: activeCard.preset,
        baseUrl: activeCard.baseUrl,
        modelId: activeCard.defaultModelId,
        label: activeCard.name,
        authMode: activeCard.authMode,
        temperature: activeCard.temperature,
        timeoutSec: activeCard.timeoutSec,
        discoveredModels: [...activeCard.discoveredModels],
      }
      : {
        enabled: false,
        preset: 'deepseek',
        baseUrl: '',
        modelId: '',
        label: '',
        authMode: 'card_key',
        temperature: 0.7,
        timeoutSec: 60,
        discoveredModels: [],
      },
  };
}

export function isGatewayReady(cfg = currentConfig) {
  return isCardReady(getActiveGatewayCard(cfg));
}

export function getEffectiveModelValue(cfg = currentConfig) {
  if (cfg.activeProvider === 'gateway') {
    const activeCard = getActiveGatewayCard(cfg);
    if (isCardReady(activeCard)) {
      return encodeGatewayValue(activeCard.id, activeCard.defaultModelId);
    }
  }
  return cfg.geminiModelId || builtinModels[0]?.id || 'gemini-helium';
}

function findCardForValue(val) {
  const { cardId, modelId } = parseGatewayModelValue(val);
  if (cardId) {
    const card = currentConfig.gatewayCards.find((c) => c.id === cardId);
    if (card) return { card, modelId: modelId || card.defaultModelId };
  }
  const activeCard = getActiveGatewayCard(currentConfig);
  if (activeCard) return { card: activeCard, modelId: modelId || activeCard.defaultModelId };
  return { card: null, modelId };
}

export function shortModelDisplayName(modelValue = getEffectiveModelValue()) {
  if (isGatewayModelValue(modelValue)) {
    const { modelId } = findCardForValue(modelValue);
    const raw = modelId || '网关模型';
    return raw.length > 14 ? `${raw.slice(0, 14)}…` : raw;
  }
  const hit = builtinModels.find((m) => m.id === modelValue) || builtinModels[0];
  if (!hit) return '模型';
  if (hit.shortLabel) return hit.shortLabel;
  return String(hit.label || hit.id || '模型')
    .replace(/^Gemini\s+/i, '')
    .replace(/^4\s+/, '')
    .replace(/^3\.5\s+/, '');
}

export function getFullModelDisplayName(modelValue = getEffectiveModelValue()) {
  if (isGatewayModelValue(modelValue)) {
    const { card, modelId } = findCardForValue(modelValue);
    if (card && modelId) return `${card.name} · ${modelId}`;
    return modelId || card?.name || '第三方/本地网关';
  }
  const hit = builtinModels.find((m) => m.id === modelValue) || builtinModels[0];
  return hit?.label || modelValue;
}

export function getModelDropdownGroups() {
  const groups = [
    {
      label: '内置 Gemini',
      items: builtinModels.map((m) => ({
        value: m.id,
        label: m.tag ? `${m.label} · ${m.tag}` : m.label,
        title: m.desc || m.id,
      })),
    },
  ];

  currentConfig.gatewayCards.forEach((card) => {
    if (!card.baseUrl) return;
    const modelIds = dedupeStrings([
      ...(card.defaultModelId ? [card.defaultModelId] : []),
      ...card.models,
    ], 40);
    if (!modelIds.length) return;
    const presetLabel = GATEWAY_PRESETS[card.preset]?.label || '自定义兼容网关';
    const keyHint = card.authMode === 'none'
      ? '免密'
      : (card.authMode === 'env_bearer' ? '环境变量密钥' : (hasCardApiKey(card.id) ? '已填密钥' : '待填密钥'));
    groups.push({
      label: `${card.name} · ${presetLabel}`,
      items: modelIds.map((id) => ({
        value: encodeGatewayValue(card.id, id),
        label: id,
        title: `${card.baseUrl} · ${keyHint}`,
      })),
    });
  });

  return groups;
}

export function selectModelValue(modelValue, { reason = 'dropdown' } = {}) {
  const val = String(modelValue || '').trim();
  if (!val) return false;

  if (isGatewayModelValue(val)) {
    const { card, modelId } = findCardForValue(val);
    if (!card || !modelId || !card.baseUrl) return false;
    const nextCards = currentConfig.gatewayCards.map((c) => {
      if (c.id !== card.id) return c;
      const nextModels = dedupeStrings([modelId, ...c.models], 40);
      return { ...c, defaultModelId: modelId, models: nextModels };
    });
    currentConfig = {
      ...currentConfig,
      activeProvider: 'gateway',
      activeCardId: card.id,
      gatewayCards: nextCards,
    };
    persistConfig();
    emitConfigChange(reason);
    return true;
  }

  const hit = builtinModels.find((m) => m.id === val);
  if (!hit) return false;
  currentConfig = {
    ...currentConfig,
    activeProvider: 'gemini',
    geminiModelId: hit.id,
  };
  persistConfig();
  emitConfigChange(reason);
  return true;
}

export function upsertGatewayCard(cardInput = {}, { apiKey, hasKeyInput = false, activate = false } = {}) {
  const incomingId = String(cardInput.id || '').trim();
  const normalized = normalizeCard({
    ...cardInput,
    id: incomingId || makeCardId(),
  });
  const existsIdx = currentConfig.gatewayCards.findIndex((c) => c.id === normalized.id);
  const nextCards = [...currentConfig.gatewayCards];
  if (existsIdx >= 0) {
    nextCards[existsIdx] = normalized;
  } else {
    nextCards.push(normalized);
  }

  if (hasKeyInput) {
    setCardApiKey(normalized.id, apiKey);
  }

  const shouldActivate = activate || (currentConfig.activeProvider === 'gateway' && currentConfig.activeCardId === normalized.id);
  currentConfig = {
    ...currentConfig,
    gatewayCards: nextCards,
    activeCardId: shouldActivate ? normalized.id : (currentConfig.activeCardId || normalized.id),
    activeProvider: shouldActivate && isCardReady(normalized) ? 'gateway' : currentConfig.activeProvider,
  };
  persistConfig();
  emitConfigChange(existsIdx >= 0 ? 'card-update' : 'card-create');
  return getGatewayCard(normalized.id);
}

export function deleteGatewayCard(cardId) {
  const id = String(cardId || '').trim();
  if (!id) return false;
  const idx = currentConfig.gatewayCards.findIndex((c) => c.id === id);
  if (idx < 0) return false;

  clearCardApiKey(id);
  const nextCards = currentConfig.gatewayCards.filter((c) => c.id !== id);
  let nextActiveCardId = currentConfig.activeCardId;
  let nextActiveProvider = currentConfig.activeProvider;
  if (nextActiveCardId === id) {
    nextActiveCardId = nextCards[0]?.id || '';
    if (!nextCards.length) {
      nextActiveProvider = 'gemini';
    }
  }
  currentConfig = {
    ...currentConfig,
    gatewayCards: nextCards,
    activeCardId: nextActiveCardId,
    activeProvider: nextActiveProvider,
  };
  persistConfig();
  emitConfigChange('card-delete');
  return true;
}

export function activateGatewayCard(cardId, modelId = '') {
  const id = String(cardId || '').trim();
  const hit = currentConfig.gatewayCards.find((c) => c.id === id);
  if (!hit || !hit.baseUrl) return false;
  const chosenModel = String(modelId || hit.defaultModelId || hit.models[0] || '').trim();
  if (!chosenModel) return false;

  const nextCards = currentConfig.gatewayCards.map((c) => (
    c.id === id
      ? { ...c, defaultModelId: chosenModel, models: dedupeStrings([chosenModel, ...c.models], 40) }
      : c
  ));
  currentConfig = {
    ...currentConfig,
    activeProvider: 'gateway',
    activeCardId: id,
    gatewayCards: nextCards,
  };
  persistConfig();
  emitConfigChange('card-activate');
  return true;
}

export function updateAiModelConfig(patch = {}, { reason = 'settings' } = {}) {
  let nextGeminiId = typeof patch.geminiModelId === 'string' && patch.geminiModelId.trim()
    ? patch.geminiModelId.trim()
    : currentConfig.geminiModelId;
  if (!builtinModels.some((m) => m.id === nextGeminiId)) {
    nextGeminiId = builtinModels[0]?.id || 'gemini-helium';
  }

  let nextActiveCardId = currentConfig.activeCardId;
  if (typeof patch.activeCardId === 'string' && currentConfig.gatewayCards.some((c) => c.id === patch.activeCardId)) {
    nextActiveCardId = patch.activeCardId;
  }

  let nextProvider = patch.activeProvider || currentConfig.activeProvider;
  const activeCard = currentConfig.gatewayCards.find((c) => c.id === nextActiveCardId) || currentConfig.gatewayCards[0];
  if (nextProvider === 'gateway' && !isCardReady(activeCard)) {
    nextProvider = 'gemini';
  }

  currentConfig = {
    ...currentConfig,
    activeProvider: nextProvider === 'gateway' ? 'gateway' : 'gemini',
    geminiModelId: nextGeminiId,
    activeCardId: nextActiveCardId || activeCard?.id || '',
  };
  persistConfig();
  emitConfigChange(reason);
  return getAiModelConfig();
}

export async function refreshServerModelCapabilities() {
  try {
    const res = await fetch('/api/ai-storyboard/models');
    if (!res.ok) return null;
    const data = await res.json();
    if (Array.isArray(data?.models) && data.models.length > 0) {
      builtinModels = data.models.map((m) => ({ ...m }));
      if (!builtinModels.some((m) => m.id === currentConfig.geminiModelId)) {
        const fallback = data.defaultModel && builtinModels.some((m) => m.id === data.defaultModel)
          ? data.defaultModel
          : builtinModels[0].id;
        currentConfig = { ...currentConfig, geminiModelId: fallback };
        persistConfig();
      }
    }
    serverStatus = {
      geminiConfigured: Boolean(data?.configured),
      gatewayKeyConfigured: Boolean(data?.gatewayKeyConfigured),
      loaded: true,
    };
    emitConfigChange('server-sync');
    return data;
  } catch {
    return null;
  }
}

export function buildChatModelPayload(sessionModelValue = getEffectiveModelValue()) {
  if (isGatewayModelValue(sessionModelValue)) {
    const { card, modelId } = findCardForValue(sessionModelValue);
    if (card && card.baseUrl && modelId) {
      const apiKey = getCardApiKey(card.id);
      return {
        provider: 'gateway',
        model: encodeGatewayValue(card.id, modelId),
        gatewayApiKey: apiKey,
        gatewayConfig: {
          baseUrl: card.baseUrl,
          modelId,
          authMode: card.authMode,
          temperature: card.temperature,
          timeoutSec: card.timeoutSec,
        },
      };
    }
  }
  const geminiId = builtinModels.some((m) => m.id === sessionModelValue)
    ? sessionModelValue
    : currentConfig.geminiModelId;
  return {
    provider: 'gemini',
    model: geminiId,
    gatewayApiKey: '',
    gatewayConfig: null,
  };
}

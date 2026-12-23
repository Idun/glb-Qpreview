/* ============================================================
 * 模型与环境设置弹窗（src/modelSettingsModal.js）
 * - 右上角齿轮图标入口
 * - 横向标签页分离「内置 Gemini」与「第三方与本地网关」
 * - 第三方与本地网关采用多 API 卡片排版与「新建 / 编辑 API 卡片」完整表单
 * - API Key 仅保留在当前页面内存中，绝不写入 localStorage 或备份文件
 * ==========================================================*/
import { qingIconSvg } from './qingicon.js';
import {
  closeCustomSelectMenu,
  createCustomSelectTrigger,
  openCustomSelectMenu,
} from './customSelect.js';
import {
  GATEWAY_PRESETS,
  GATEWAY_VALUE_PREFIX,
  activateGatewayCard,
  deleteGatewayCard,
  getActiveGatewayCard,
  getAiModelConfig,
  getBuiltinModels,
  getCardApiKey,
  getEffectiveModelValue,
  getFullModelDisplayName,
  getGatewayCard,
  getGatewayCards,
  getServerModelStatus,
  hasCardApiKey,
  isGatewayReady,
  refreshServerModelCapabilities,
  subscribeAiModelConfig,
  updateAiModelConfig,
  upsertGatewayCard,
} from './aiModelConfig.js';

const AUTH_MODE_OPTIONS = [
  {
    value: 'card_key',
    label: '卡片 API Key（仅保留内存）',
    title: '通过请求头转发当前卡片填写的 API Key，刷新页面后需重填',
  },
  {
    value: 'none',
    label: '免密网关（无需密钥）',
    title: '适用于 Ollama、LM Studio、vLLM 等本地免密服务',
  },
  {
    value: 'env_bearer',
    label: '服务端环境变量（GATEWAY_API_KEY）',
    title: '由服务端代理从运行环境读取 GATEWAY_API_KEY 注入请求头',
  },
];

function getAuthModeOptionLabel(mode) {
  const hit = AUTH_MODE_OPTIONS.find((item) => item.value === mode) || AUTH_MODE_OPTIONS[0];
  return hit.label;
}

function getProviderGroups() {
  const cloudItems = [];
  const localItems = [];
  Object.values(GATEWAY_PRESETS).forEach((preset) => {
    const item = {
      value: preset.key,
      label: preset.label,
      title: preset.baseUrl ? `${preset.desc} · ${preset.baseUrl}` : preset.desc,
    };
    if (preset.group === 'local') {
      localItems.push(item);
    } else {
      cloudItems.push(item);
    }
  });
  const groups = [];
  if (cloudItems.length) groups.push({ label: '主流云端服务', items: cloudItems });
  if (localItems.length) groups.push({ label: '本地网关', items: localItems });
  return groups;
}

function extractHost(urlStr) {
  try {
    const u = new URL(urlStr);
    return u.host || urlStr;
  } catch {
    return urlStr || '未设置地址';
  }
}

function dedupeModels(list) {
  const out = [];
  if (!Array.isArray(list)) return out;
  for (const item of list) {
    const s = String(item || '').trim();
    if (s && !out.includes(s)) out.push(s);
  }
  return out;
}

export function createModelSettingsModal({ triggerBtn, onToast } = {}) {
  const overlay = document.createElement('div');
  overlay.id = 'modelSettingsOverlay';
  overlay.className = 'overlay hidden';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-labelledby', 'msModalTitle');

  overlay.innerHTML = `
    <div class="ms-modal">
      <div class="ms-head">
        <div class="ms-title-wrap">
          <span class="ms-head-ico qi">${qingIconSvg('settings')}</span>
          <h2 id="msModalTitle">模型与环境设置</h2>
          <span class="ms-active-pill" id="msActivePill">当前：Gemini Helium</span>
        </div>
        <button type="button" class="btn ghost icon-only" id="msCloseBtn" title="关闭 (Esc)" aria-label="关闭">
          <span class="qi">${qingIconSvg('close')}</span>
        </button>
      </div>

      <div class="ms-tabs" role="tablist" aria-label="模型来源切换">
        <button
          type="button"
          class="ms-tab-btn is-active"
          id="msTabGemini"
          role="tab"
          aria-selected="true"
          aria-controls="msPanelGemini"
          data-tab="gemini"
        >
          <span class="qi">${qingIconSvg('sparkles')}</span>
          <span class="ms-tab-label">内置 Gemini</span>
          <span class="ms-tab-dot" id="msTabDotGemini" aria-hidden="true" title="当前使用中"></span>
        </button>
        <button
          type="button"
          class="ms-tab-btn"
          id="msTabGateway"
          role="tab"
          aria-selected="false"
          aria-controls="msPanelGateway"
          data-tab="gateway"
          tabindex="-1"
        >
          <span class="qi">${qingIconSvg('swap')}</span>
          <span class="ms-tab-label">第三方与本地网关</span>
          <span class="ms-tab-dot" id="msTabDotGateway" aria-hidden="true" title="当前使用中"></span>
        </button>
      </div>

      <div class="ms-body">
        <section
          class="ms-tab-pane"
          id="msPanelGemini"
          role="tabpanel"
          aria-labelledby="msTabGemini"
        >
          <div class="ms-pane-head">
            <div class="ms-pane-status">
              <span class="ms-status-tag" id="msGeminiEnvStatus">检测中…</span>
            </div>
            <button type="button" class="ms-use-btn" id="msUseGeminiBtn">设为当前</button>
          </div>

          <div class="ms-form-stack">
            <div class="ms-field">
              <span class="ms-field-label" id="msGeminiSelectLabel">默认模型</span>
              <div class="ms-select-mount" id="msGeminiSelectMount"></div>
            </div>

            <div class="ms-model-info" id="msGeminiModelInfo">
              <div class="ms-model-info-head">
                <span class="ms-model-info-name" id="msGeminiInfoName">Gemini Helium</span>
                <span class="ms-model-info-tag" id="msGeminiInfoTag">推荐</span>
              </div>
              <p class="ms-model-info-desc" id="msGeminiInfoDesc">均衡快速，支持图文与文档多模态分镜分析</p>
            </div>
          </div>

          <div class="ms-note-box">
            <p class="ms-note">由服务端代理调用内置模型接口，凭证通过运行环境 <code>GEMINI_API_KEY</code> 安全注入；切换默认模型后将即时同步至 AI 分镜对话框。</p>
          </div>
        </section>

        <section
          class="ms-tab-pane hidden"
          id="msPanelGateway"
          role="tabpanel"
          aria-labelledby="msTabGateway"
        >
          <!-- 视图一：卡片列表 -->
          <div class="ms-gw-view" id="msGwListView">
            <div class="ms-gw-list-top">
              <p class="ms-gw-intro">为不同提供商或本地网关建立独立卡片，在对话栏即可随时切换。</p>
              <button type="button" class="btn primary ms-new-card-btn" id="msNewCardBtn">
                <span class="qi">${qingIconSvg('card-plus')}</span>
                <span>新建卡片</span>
              </button>
            </div>

            <div class="ms-card-list" id="msCardList"></div>

            <div class="ms-note-box">
              <p class="ms-note">卡片地址与模型列表保存在本地浏览器，API Key 仅保留在当前页面内存中。刷新页面后请点击卡片「编辑」重新填入密钥。</p>
            </div>
          </div>

          <!-- 视图二：新建 / 编辑 API 卡片表单 -->
          <div class="ms-gw-view hidden" id="msGwFormView">
            <div class="ms-form-head">
              <h3 class="ms-form-title" id="msCardFormTitle">新建 API 卡片</h3>
              <button type="button" class="btn ghost icon-only ms-form-back-btn" id="msFormBackBtn" title="返回卡片列表" aria-label="返回卡片列表">
                <span class="qi">${qingIconSvg('back-tag')}</span>
              </button>
            </div>

            <div class="ms-form-stack">
              <label class="ms-field">
                <span class="ms-field-label">卡片名称</span>
                <input type="text" id="msCardName" class="ms-input" placeholder="例如 DeepSeek / 本地 Ollama" maxlength="40" />
              </label>

              <div class="ms-field">
                <span class="ms-field-label" id="msCardProviderLabel">服务商 / 网关预设</span>
                <div class="ms-select-mount" id="msCardProviderMount"></div>
                <span class="ms-field-help" id="msCardProviderDesc">支持 DeepSeek-V3 / R1 推理接口</span>
              </div>

              <label class="ms-field">
                <span class="ms-field-label">接口地址（Base URL）</span>
                <input type="url" id="msCardBaseUrl" class="ms-input ms-mono" placeholder="https://api.deepseek.com/v1" spellcheck="false" />
              </label>

              <div class="ms-field">
                <span class="ms-field-label">API Key / 访问令牌</span>
                <div class="ms-key-input-wrap">
                  <input type="password" id="msCardApiKey" class="ms-input ms-mono ms-key-input" placeholder="sk-..." autocomplete="off" spellcheck="false" />
                  <button type="button" class="ms-key-eye-btn" id="msKeyEyeBtn" title="显示密钥" aria-label="显示密钥">
                    <span class="qi">${qingIconSvg('eye')}</span>
                  </button>
                </div>
                <span class="ms-field-help">第三方密钥仅保留在当前页面内存中，不写入本地存储或备份文件。</span>
              </div>

              <div class="ms-field">
                <div class="ms-field-label-row">
                  <span class="ms-field-label">默认模型名称</span>
                  <button type="button" class="ms-fetch-link" id="msFetchModelsBtn">
                    <span class="ms-btn-spinner hidden" id="msFetchSpinner" aria-hidden="true"></span>
                    <span id="msFetchBtnText">拉取模型列表</span>
                  </button>
                </div>
                <input type="text" id="msCardModelId" class="ms-input ms-mono" placeholder="例如 deepseek-chat" spellcheck="false" />
                <span class="ms-test-result hidden" id="msFetchResult"></span>
                <span class="ms-field-help">点选添加到本卡片（可在对话框内快速切换多个模型）：</span>
                <div class="ms-chips-box" id="msCardChipsBox">
                  <div class="ms-model-chips" id="msCardModelChips"></div>
                </div>
              </div>

              <details class="ms-advanced-box" id="msCardAdvanced">
                <summary class="ms-advanced-summary">高级参数（鉴权模式、温度与超时）</summary>
                <div class="ms-advanced-body">
                  <div class="ms-field ms-span-2">
                    <span class="ms-field-label" id="msCardAuthLabel">鉴权方式</span>
                    <div class="ms-select-mount" id="msCardAuthMount"></div>
                  </div>
                  <label class="ms-field">
                    <span class="ms-field-label">采样温度 (Temperature)</span>
                    <input type="number" id="msCardTemp" class="ms-input ms-mono" min="0" max="1.5" step="0.05" value="0.7" />
                  </label>
                  <label class="ms-field">
                    <span class="ms-field-label">请求超时 (秒)</span>
                    <input type="number" id="msCardTimeout" class="ms-input ms-mono" min="10" max="300" step="5" value="60" />
                  </label>
                </div>
              </details>
            </div>
          </div>
        </section>
      </div>

      <div class="ms-foot">
        <button type="button" class="btn ghost" id="msCancelBtn">关闭</button>
        <button type="button" class="btn primary" id="msSaveBtn">保存并同步</button>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);

  const elCloseBtn = overlay.querySelector('#msCloseBtn');
  const elCancelBtn = overlay.querySelector('#msCancelBtn');
  const elSaveBtn = overlay.querySelector('#msSaveBtn');
  const elActivePill = overlay.querySelector('#msActivePill');
  const elBody = overlay.querySelector('.ms-body');

  const elTabGemini = overlay.querySelector('#msTabGemini');
  const elTabGateway = overlay.querySelector('#msTabGateway');
  const elTabDotGemini = overlay.querySelector('#msTabDotGemini');
  const elTabDotGateway = overlay.querySelector('#msTabDotGateway');
  const elPanelGemini = overlay.querySelector('#msPanelGemini');
  const elPanelGateway = overlay.querySelector('#msPanelGateway');

  const elGeminiEnvStatus = overlay.querySelector('#msGeminiEnvStatus');
  const elUseGeminiBtn = overlay.querySelector('#msUseGeminiBtn');
  const elGeminiSelectMount = overlay.querySelector('#msGeminiSelectMount');
  const elGeminiInfoName = overlay.querySelector('#msGeminiInfoName');
  const elGeminiInfoTag = overlay.querySelector('#msGeminiInfoTag');
  const elGeminiInfoDesc = overlay.querySelector('#msGeminiInfoDesc');

  const elGwListView = overlay.querySelector('#msGwListView');
  const elNewCardBtn = overlay.querySelector('#msNewCardBtn');
  const elCardList = overlay.querySelector('#msCardList');

  const elGwFormView = overlay.querySelector('#msGwFormView');
  const elCardFormTitle = overlay.querySelector('#msCardFormTitle');
  const elFormBackBtn = overlay.querySelector('#msFormBackBtn');
  const elCardName = overlay.querySelector('#msCardName');
  const elCardProviderMount = overlay.querySelector('#msCardProviderMount');
  const elCardProviderDesc = overlay.querySelector('#msCardProviderDesc');
  const elCardBaseUrl = overlay.querySelector('#msCardBaseUrl');
  const elCardApiKey = overlay.querySelector('#msCardApiKey');
  const elKeyEyeBtn = overlay.querySelector('#msKeyEyeBtn');
  const elFetchModelsBtn = overlay.querySelector('#msFetchModelsBtn');
  const elFetchSpinner = overlay.querySelector('#msFetchSpinner');
  const elFetchBtnText = overlay.querySelector('#msFetchBtnText');
  const elFetchResult = overlay.querySelector('#msFetchResult');
  const elCardModelId = overlay.querySelector('#msCardModelId');
  const elCardChipsBox = overlay.querySelector('#msCardChipsBox');
  const elCardModelChips = overlay.querySelector('#msCardModelChips');
  const elCardAdvanced = overlay.querySelector('#msCardAdvanced');
  const elCardAuthMount = overlay.querySelector('#msCardAuthMount');
  const elCardTemp = overlay.querySelector('#msCardTemp');
  const elCardTimeout = overlay.querySelector('#msCardTimeout');

  // 统一暗色自定义下拉组件
  const geminiSelect = createCustomSelectTrigger({
    className: 'ms-select-trigger',
    label: 'Gemini Helium',
    ariaLabel: '选择默认内置 Gemini 模型',
  });
  geminiSelect.button.id = 'msGeminiSelect';
  geminiSelect.button.setAttribute('aria-labelledby', 'msGeminiSelectLabel msGeminiSelect');
  elGeminiSelectMount.appendChild(geminiSelect.button);

  const cardProviderSelect = createCustomSelectTrigger({
    className: 'ms-select-trigger',
    label: 'DeepSeek',
    ariaLabel: '选择服务商或网关预设',
  });
  cardProviderSelect.button.id = 'msCardProviderSelect';
  cardProviderSelect.button.setAttribute('aria-labelledby', 'msCardProviderLabel msCardProviderSelect');
  elCardProviderMount.appendChild(cardProviderSelect.button);

  const cardAuthSelect = createCustomSelectTrigger({
    className: 'ms-select-trigger',
    label: getAuthModeOptionLabel('card_key'),
    ariaLabel: '选择鉴权方式',
  });
  cardAuthSelect.button.id = 'msCardAuthMode';
  cardAuthSelect.button.setAttribute('aria-labelledby', 'msCardAuthLabel msCardAuthMode');
  elCardAuthMount.appendChild(cardAuthSelect.button);

  let activeTab = 'gemini';
  let gwSubView = 'list'; // 'list' | 'form'
  let editingCardId = ''; // '' 表示新建
  let draftGeminiId = '';
  let draftPreset = 'deepseek';
  let draftAuthMode = 'card_key';
  let draftNameCustomized = false;
  let draftSelectedModels = []; // 当前卡片已添加的模型列表
  let draftDiscoveredModels = []; // 从 /models 拉取到的候选模型
  let isFetchingModels = false;
  let keyVisible = false;
  let pendingDeleteId = '';
  let pendingDeleteTimer = null;

  function clearPendingDelete() {
    if (pendingDeleteTimer) {
      clearTimeout(pendingDeleteTimer);
      pendingDeleteTimer = null;
    }
    pendingDeleteId = '';
  }

  function syncFooterButtons() {
    if (activeTab === 'gateway' && gwSubView === 'form') {
      elCancelBtn.textContent = '取消';
      elSaveBtn.textContent = '保存卡片';
      elSaveBtn.classList.remove('hidden');
    } else if (activeTab === 'gateway') {
      elCancelBtn.textContent = '关闭';
      elSaveBtn.textContent = '完成';
      elSaveBtn.classList.remove('hidden');
    } else {
      elCancelBtn.textContent = '关闭';
      elSaveBtn.textContent = '保存并同步';
      elSaveBtn.classList.remove('hidden');
    }
  }

  function setGwSubView(nextView) {
    gwSubView = nextView === 'form' ? 'form' : 'list';
    closeCustomSelectMenu();
    clearPendingDelete();
    const isForm = gwSubView === 'form';
    elGwListView.classList.toggle('hidden', isForm);
    elGwFormView.classList.toggle('hidden', !isForm);
    elBody.scrollTop = 0;
    syncFooterButtons();
  }

  function setActiveTab(tab, { focusTab = false } = {}) {
    const next = tab === 'gateway' ? 'gateway' : 'gemini';
    activeTab = next;
    closeCustomSelectMenu();
    clearPendingDelete();

    const isGemini = next === 'gemini';
    elTabGemini.classList.toggle('is-active', isGemini);
    elTabGemini.setAttribute('aria-selected', isGemini ? 'true' : 'false');
    elTabGemini.tabIndex = isGemini ? 0 : -1;
    elPanelGemini.classList.toggle('hidden', !isGemini);

    elTabGateway.classList.toggle('is-active', !isGemini);
    elTabGateway.setAttribute('aria-selected', !isGemini ? 'true' : 'false');
    elTabGateway.tabIndex = !isGemini ? 0 : -1;
    elPanelGateway.classList.toggle('hidden', isGemini);

    elBody.scrollTop = 0;
    syncFooterButtons();

    if (focusTab) {
      (isGemini ? elTabGemini : elTabGateway).focus();
    }
  }

  function setKeyVisibility(show) {
    keyVisible = Boolean(show);
    elCardApiKey.type = keyVisible ? 'text' : 'password';
    elKeyEyeBtn.title = keyVisible ? '隐藏密钥' : '显示密钥';
    elKeyEyeBtn.setAttribute('aria-label', keyVisible ? '隐藏密钥' : '显示密钥');
    elKeyEyeBtn.innerHTML = `<span class="qi">${qingIconSvg(keyVisible ? 'eye-off' : 'eye')}</span>`;
  }

  function setFetchStatus(msg = '', kind = '') {
    if (!msg) {
      elFetchResult.textContent = '';
      elFetchResult.className = 'ms-test-result hidden';
      return;
    }
    elFetchResult.textContent = msg;
    elFetchResult.className = `ms-test-result${kind ? ` is-${kind}` : ''}`;
  }

  function syncGeminiDisplay(selectedId) {
    const models = getBuiltinModels();
    const hit = models.find((m) => m.id === selectedId) || models[0];
    if (!hit) return;
    draftGeminiId = hit.id;
    geminiSelect.textEl.textContent = hit.tag ? `${hit.label}（${hit.tag}）` : hit.label;
    geminiSelect.button.title = hit.desc || hit.label;
    elGeminiInfoName.textContent = hit.label;
    if (hit.tag) {
      elGeminiInfoTag.textContent = hit.tag;
      elGeminiInfoTag.classList.remove('hidden');
    } else {
      elGeminiInfoTag.classList.add('hidden');
    }
    elGeminiInfoDesc.textContent = hit.desc || '服务端代理默认模型。';
  }

  function syncProviderDisplay(presetKey) {
    const spec = GATEWAY_PRESETS[presetKey] || GATEWAY_PRESETS.custom;
    draftPreset = spec.key;
    cardProviderSelect.textEl.textContent = spec.label;
    cardProviderSelect.button.title = spec.desc || spec.label;
    elCardProviderDesc.textContent = spec.desc || '';
    elCardApiKey.placeholder = spec.keyPlaceholder || 'sk-...';
  }

  function syncAuthDisplay(mode) {
    draftAuthMode = AUTH_MODE_OPTIONS.some((item) => item.value === mode) ? mode : 'card_key';
    cardAuthSelect.textEl.textContent = getAuthModeOptionLabel(draftAuthMode);
    const spec = AUTH_MODE_OPTIONS.find((item) => item.value === draftAuthMode);
    cardAuthSelect.button.title = spec?.title || '';
  }

  function renderFormModelChips() {
    const spec = GATEWAY_PRESETS[draftPreset] || GATEWAY_PRESETS.custom;
    const defaultId = elCardModelId.value.trim();
    const candidates = dedupeModels([
      ...draftSelectedModels,
      ...draftDiscoveredModels,
      ...(spec.suggestedModels || []),
      ...(defaultId ? [defaultId] : []),
    ]);

    elCardModelChips.textContent = '';
    if (!candidates.length) {
      elCardChipsBox.classList.add('hidden');
      return;
    }
    elCardChipsBox.classList.remove('hidden');

    candidates.forEach((modelId) => {
      const isAdded = draftSelectedModels.includes(modelId) || modelId === defaultId;
      const isDefault = modelId === defaultId;
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = `ms-model-chip${isAdded ? ' is-active' : ''}${isDefault ? ' is-default' : ''}`;
      chip.textContent = modelId;
      chip.title = isDefault
        ? '当前默认模型'
        : (isAdded ? '已添加到本卡片（再次点击移除）' : '点击添加到本卡片');

      chip.addEventListener('click', () => {
        const curDefault = elCardModelId.value.trim();
        if (draftSelectedModels.includes(modelId)) {
          if (modelId === curDefault && draftSelectedModels.length > 1) {
            draftSelectedModels = draftSelectedModels.filter((m) => m !== modelId);
            elCardModelId.value = draftSelectedModels[0];
          } else if (modelId !== curDefault) {
            draftSelectedModels = draftSelectedModels.filter((m) => m !== modelId);
          }
        } else {
          draftSelectedModels = dedupeModels([...draftSelectedModels, modelId]);
          if (!curDefault) {
            elCardModelId.value = modelId;
          }
        }
        renderFormModelChips();
      });

      elCardModelChips.appendChild(chip);
    });
  }

  function openCardForm(cardId = '') {
    editingCardId = cardId || '';
    setFetchStatus('');
    setKeyVisibility(false);
    elCardAdvanced.open = false;

    if (editingCardId) {
      const existing = getGatewayCard(editingCardId);
      if (existing) {
        elCardFormTitle.textContent = '编辑 API 卡片';
        draftNameCustomized = true;
        elCardName.value = existing.name;
        syncProviderDisplay(existing.preset);
        syncAuthDisplay(existing.authMode);
        elCardBaseUrl.value = existing.baseUrl;
        elCardApiKey.value = getCardApiKey(existing.id);
        elCardModelId.value = existing.defaultModelId;
        draftSelectedModels = dedupeModels([existing.defaultModelId, ...existing.models]);
        draftDiscoveredModels = [...existing.discoveredModels];
        elCardTemp.value = String(existing.temperature ?? 0.7);
        elCardTimeout.value = String(existing.timeoutSec ?? 60);
        renderFormModelChips();
        setGwSubView('form');
        elCardName.focus();
        return;
      }
    }

    // 新建 API 卡片：默认选择 DeepSeek 预设（与截图 2 一致）
    const defSpec = GATEWAY_PRESETS.deepseek;
    editingCardId = '';
    elCardFormTitle.textContent = '新建 API 卡片';
    draftNameCustomized = false;
    elCardName.value = defSpec.label;
    syncProviderDisplay(defSpec.key);
    syncAuthDisplay(defSpec.authMode);
    elCardBaseUrl.value = defSpec.baseUrl;
    elCardApiKey.value = '';
    elCardModelId.value = defSpec.defaultModelId;
    draftSelectedModels = defSpec.defaultModelId ? [defSpec.defaultModelId] : [];
    draftDiscoveredModels = [];
    elCardTemp.value = '0.7';
    elCardTimeout.value = '60';
    renderFormModelChips();
    setGwSubView('form');
    elCardApiKey.focus();
  }

  function renderCardList() {
    const cfg = getAiModelConfig();
    const status = getServerModelStatus();
    const cards = getGatewayCards();
    const activeCard = getActiveGatewayCard(cfg);
    const usingGateway = cfg.activeProvider === 'gateway' && isGatewayReady(cfg);

    elCardList.textContent = '';

    if (!cards.length) {
      const empty = document.createElement('div');
      empty.className = 'ms-card-empty';
      const title = document.createElement('div');
      title.className = 'ms-card-empty-title';
      title.textContent = '尚未添加任何第三方或本地网关卡片';
      const sub = document.createElement('div');
      sub.className = 'ms-card-empty-sub';
      sub.textContent = '点击右上角「新建卡片」，快速接入 DeepSeek、OpenAI、通义千问或本地 Ollama。';
      empty.append(title, sub);
      elCardList.appendChild(empty);
      return;
    }

    cards.forEach((card) => {
      const isActive = usingGateway && activeCard?.id === card.id;
      const presetSpec = GATEWAY_PRESETS[card.preset] || GATEWAY_PRESETS.custom;

      const cardEl = document.createElement('article');
      cardEl.className = `ms-gw-card${isActive ? ' is-active' : ''}`;

      const topRow = document.createElement('div');
      topRow.className = 'ms-gw-card-top';

      const titleGroup = document.createElement('div');
      titleGroup.className = 'ms-gw-card-title-group';

      const nameEl = document.createElement('span');
      nameEl.className = 'ms-gw-card-name';
      nameEl.textContent = card.name;
      titleGroup.appendChild(nameEl);

      const presetEl = document.createElement('span');
      presetEl.className = 'ms-gw-card-preset';
      presetEl.textContent = presetSpec.label;
      titleGroup.appendChild(presetEl);

      const acts = document.createElement('div');
      acts.className = 'ms-gw-card-acts';

      if (isActive) {
        const badge = document.createElement('span');
        badge.className = 'ms-gw-using-badge';
        badge.innerHTML = `<span class="qi">${qingIconSvg('check')}</span><span>使用中</span>`;
        acts.appendChild(badge);
      } else {
        const useBtn = document.createElement('button');
        useBtn.type = 'button';
        useBtn.className = 'ms-gw-use-btn';
        useBtn.textContent = '使用';
        useBtn.title = `切换到「${card.name}」`;
        useBtn.addEventListener('click', () => {
          if (activateGatewayCard(card.id)) {
            onToast?.(`已切换模型：${getFullModelDisplayName(getEffectiveModelValue())}`);
          }
        });
        acts.appendChild(useBtn);
      }

      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'ms-card-ico-btn';
      editBtn.title = '编辑卡片';
      editBtn.setAttribute('aria-label', `编辑 ${card.name}`);
      editBtn.innerHTML = `<span class="qi">${qingIconSvg('edit')}</span>`;
      editBtn.addEventListener('click', () => openCardForm(card.id));
      acts.appendChild(editBtn);

      const delBtn = document.createElement('button');
      const confirming = pendingDeleteId === card.id;
      delBtn.type = 'button';
      delBtn.className = `ms-card-ico-btn is-del${confirming ? ' is-confirm' : ''}`;
      delBtn.title = confirming ? '再次点击确认删除' : '删除卡片';
      delBtn.setAttribute('aria-label', confirming ? `确认删除 ${card.name}` : `删除 ${card.name}`);
      if (confirming) {
        delBtn.textContent = '删除?';
      } else {
        delBtn.innerHTML = `<span class="qi">${qingIconSvg('trash')}</span>`;
      }
      delBtn.addEventListener('click', () => {
        if (pendingDeleteId !== card.id) {
          clearPendingDelete();
          pendingDeleteId = card.id;
          renderCardList();
          pendingDeleteTimer = setTimeout(() => {
            pendingDeleteId = '';
            renderCardList();
          }, 3000);
          return;
        }
        clearPendingDelete();
        deleteGatewayCard(card.id);
        onToast?.(`已删除卡片：${card.name}`);
      });
      acts.appendChild(delBtn);

      topRow.append(titleGroup, acts);

      const modelRow = document.createElement('div');
      modelRow.className = 'ms-gw-card-model-row';
      const modelEl = document.createElement('span');
      modelEl.className = 'ms-gw-card-model';
      modelEl.textContent = card.defaultModelId || '未设置默认模型';
      modelRow.appendChild(modelEl);

      const extraCount = Math.max(0, card.models.length - 1);
      if (extraCount > 0) {
        const extraEl = document.createElement('span');
        extraEl.className = 'ms-gw-card-extra';
        extraEl.textContent = `共 ${card.models.length} 个模型`;
        modelRow.appendChild(extraEl);
      }

      const metaRow = document.createElement('div');
      metaRow.className = 'ms-gw-card-meta';
      const host = extractHost(card.baseUrl);
      let authText = '免密网关';
      let authClass = '';
      if (card.authMode === 'env_bearer') {
        authText = status.gatewayKeyConfigured ? '环境变量密钥已就绪' : '需配置环境变量密钥';
        authClass = status.gatewayKeyConfigured ? 'is-ok' : 'is-warn';
      } else if (card.authMode === 'card_key') {
        if (hasCardApiKey(card.id)) {
          authText = '内存密钥已填';
          authClass = 'is-ok';
        } else {
          authText = '待填密钥';
          authClass = 'is-warn';
        }
      }

      const hostSpan = document.createElement('span');
      hostSpan.className = 'ms-gw-card-host';
      hostSpan.textContent = host;

      const dotSpan = document.createElement('span');
      dotSpan.className = 'ms-gw-card-sep';
      dotSpan.textContent = '·';

      const authSpan = document.createElement('span');
      authSpan.className = `ms-gw-card-auth${authClass ? ` ${authClass}` : ''}`;
      authSpan.textContent = authText;

      metaRow.append(hostSpan, dotSpan, authSpan);

      cardEl.append(topRow, modelRow, metaRow);
      elCardList.appendChild(cardEl);
    });
  }

  function renderFromStore() {
    const cfg = getAiModelConfig();
    const status = getServerModelStatus();
    const effVal = getEffectiveModelValue(cfg);
    const usingGateway = cfg.activeProvider === 'gateway' && isGatewayReady(cfg);

    elActivePill.textContent = `当前：${getFullModelDisplayName(effVal)}`;
    elTabDotGemini.classList.toggle('is-on', !usingGateway);
    elTabDotGateway.classList.toggle('is-on', usingGateway);

    elUseGeminiBtn.textContent = !usingGateway ? '使用中' : '设为当前';
    elUseGeminiBtn.classList.toggle('is-active', !usingGateway);

    if (status.loaded) {
      elGeminiEnvStatus.textContent = status.geminiConfigured ? '服务端密钥已就绪' : '未配置 GEMINI_API_KEY';
      elGeminiEnvStatus.classList.toggle('is-ok', status.geminiConfigured);
      elGeminiEnvStatus.classList.toggle('is-warn', !status.geminiConfigured);
    }

    syncGeminiDisplay(cfg.geminiModelId);
    renderCardList();
  }

  async function fetchCardModels() {
    if (isFetchingModels) return;
    const baseUrl = elCardBaseUrl.value.trim();
    if (!baseUrl) {
      setFetchStatus('请先填写接口地址（Base URL）', 'err');
      elCardBaseUrl.focus();
      return;
    }

    const apiKey = elCardApiKey.value.trim();
    isFetchingModels = true;
    elFetchModelsBtn.disabled = true;
    elFetchSpinner.classList.remove('hidden');
    elFetchBtnText.textContent = '拉取中…';
    setFetchStatus('正在请求服务商模型列表…');

    try {
      const headers = { 'Content-Type': 'application/json' };
      if (apiKey) {
        headers['x-gateway-api-key'] = apiKey;
      }
      const res = await fetch('/api/ai-storyboard/gateway/test', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          baseUrl,
          authMode: draftAuthMode,
          timeoutSec: Number(elCardTimeout.value) || 20,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        setFetchStatus(data?.error || `拉取失败（HTTP ${res.status}）`, 'err');
        return;
      }
      const list = dedupeModels(data.models || []);
      if (list.length) {
        draftDiscoveredModels = list;
        if (!elCardModelId.value.trim()) {
          elCardModelId.value = list[0];
          draftSelectedModels = dedupeModels([...draftSelectedModels, list[0]]);
        }
        renderFormModelChips();
        setFetchStatus(`已拉取 ${list.length} 个模型（${data.latencyMs}ms）`, 'ok');
      } else {
        setFetchStatus(`连接成功（${data.latencyMs}ms），未返回模型列表，可手动填写模型名称。`, 'ok');
      }
    } catch (err) {
      setFetchStatus(err?.message || '网络异常，无法连接接口', 'err');
    } finally {
      isFetchingModels = false;
      elFetchModelsBtn.disabled = false;
      elFetchSpinner.classList.add('hidden');
      elFetchBtnText.textContent = '拉取模型列表';
    }
  }

  function saveCardFromForm() {
    const baseUrl = elCardBaseUrl.value.trim();
    const defaultModelId = elCardModelId.value.trim();
    const presetSpec = GATEWAY_PRESETS[draftPreset] || GATEWAY_PRESETS.custom;
    const name = elCardName.value.trim() || presetSpec.label;
    const apiKey = elCardApiKey.value.trim();

    if (!baseUrl) {
      setFetchStatus('请填写接口地址（Base URL）', 'err');
      elCardBaseUrl.focus();
      return;
    }
    if (!defaultModelId) {
      setFetchStatus('请填写或点选至少一个默认模型名称', 'err');
      elCardModelId.focus();
      return;
    }

    const models = dedupeModels([defaultModelId, ...draftSelectedModels]);
    let effectiveAuth = draftAuthMode;
    // 若用户填写了密钥，且原本是免密，自动切换为 card_key 模式以确保发送 Authorization 头
    if (apiKey && effectiveAuth === 'none') {
      effectiveAuth = 'card_key';
    }

    const isNew = !editingCardId;
    const saved = upsertGatewayCard(
      {
        id: editingCardId || undefined,
        name,
        preset: draftPreset,
        baseUrl,
        defaultModelId,
        models,
        discoveredModels: draftDiscoveredModels,
        authMode: effectiveAuth,
        temperature: Number(elCardTemp.value),
        timeoutSec: Number(elCardTimeout.value),
      },
      {
        apiKey,
        hasKeyInput: true,
        activate: isNew,
      },
    );

    setFetchStatus('');
    setGwSubView('list');
    renderFromStore();
    onToast?.(
      isNew
        ? `已创建并启用卡片：${saved.name}（${saved.defaultModelId}）`
        : `已更新卡片：${saved.name}`,
    );
  }

  function open() {
    clearPendingDelete();
    setFetchStatus('');
    setGwSubView('list');
    renderFromStore();
    const cfg = getAiModelConfig();
    const usingGateway = cfg.activeProvider === 'gateway' && isGatewayReady(cfg);
    setActiveTab(usingGateway ? 'gateway' : 'gemini');
    overlay.classList.remove('hidden');
    refreshServerModelCapabilities();
  }

  function close() {
    clearPendingDelete();
    closeCustomSelectMenu();
    overlay.classList.add('hidden');
  }

  function isOpen() {
    return !overlay.classList.contains('hidden');
  }

  // 标签页切换与键盘导航
  [elTabGemini, elTabGateway].forEach((tabBtn) => {
    tabBtn.addEventListener('click', () => {
      setActiveTab(tabBtn.dataset.tab);
    });
    tabBtn.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        setActiveTab(activeTab === 'gemini' ? 'gateway' : 'gemini', { focusTab: true });
      } else if (e.key === 'Home') {
        e.preventDefault();
        setActiveTab('gemini', { focusTab: true });
      } else if (e.key === 'End') {
        e.preventDefault();
        setActiveTab('gateway', { focusTab: true });
      }
    });
  });

  // 内置 Gemini 自定义下拉
  geminiSelect.button.addEventListener('click', () => {
    const models = getBuiltinModels();
    openCustomSelectMenu(geminiSelect.button, {
      groups: [
        {
          label: '内置 Gemini 模型',
          items: models.map((m) => ({
            value: m.id,
            label: m.tag ? `${m.label}（${m.tag}）` : m.label,
            title: m.desc || m.id,
          })),
        },
      ],
      value: draftGeminiId,
      minWidth: Math.max(geminiSelect.button.offsetWidth, 260),
      onSelect: (chosen) => {
        syncGeminiDisplay(chosen);
        updateAiModelConfig(
          { activeProvider: 'gemini', geminiModelId: chosen },
          { reason: 'settings-gemini-select' },
        );
        onToast?.(`已切换并同步内置模型：${getFullModelDisplayName(chosen)}`);
      },
    });
  });

  elUseGeminiBtn.addEventListener('click', () => {
    const chosen = draftGeminiId || getAiModelConfig().geminiModelId;
    updateAiModelConfig(
      { activeProvider: 'gemini', geminiModelId: chosen },
      { reason: 'settings-use-gemini' },
    );
    onToast?.(`已切换为内置模型：${getFullModelDisplayName(chosen)}`);
  });

  // 卡片列表与表单切换
  elNewCardBtn.addEventListener('click', () => openCardForm(''));
  elFormBackBtn.addEventListener('click', () => setGwSubView('list'));

  elCardName.addEventListener('input', () => {
    draftNameCustomized = true;
  });

  // 服务商 / 网关预设下拉（含主流云端与本地网关分组）
  cardProviderSelect.button.addEventListener('click', () => {
    openCustomSelectMenu(cardProviderSelect.button, {
      groups: getProviderGroups(),
      value: draftPreset,
      minWidth: Math.max(cardProviderSelect.button.offsetWidth, 290),
      onSelect: (presetKey) => {
        const spec = GATEWAY_PRESETS[presetKey];
        if (!spec) return;
        syncProviderDisplay(spec.key);
        syncAuthDisplay(spec.authMode);
        if (!draftNameCustomized || !elCardName.value.trim()) {
          elCardName.value = spec.label;
          draftNameCustomized = false;
        }
        elCardBaseUrl.value = spec.baseUrl || '';
        elCardModelId.value = spec.defaultModelId || '';
        draftSelectedModels = spec.defaultModelId ? [spec.defaultModelId] : [];
        draftDiscoveredModels = [];
        setFetchStatus('');
        renderFormModelChips();
      },
    });
  });

  // 鉴权模式下拉（高级参数内）
  cardAuthSelect.button.addEventListener('click', () => {
    openCustomSelectMenu(cardAuthSelect.button, {
      groups: [{ label: '请求鉴权方式', items: AUTH_MODE_OPTIONS }],
      value: draftAuthMode,
      minWidth: Math.max(cardAuthSelect.button.offsetWidth, 280),
      onSelect: (mode) => {
        syncAuthDisplay(mode);
      },
    });
  });

  elKeyEyeBtn.addEventListener('click', () => setKeyVisibility(!keyVisible));
  elFetchModelsBtn.addEventListener('click', fetchCardModels);

  elCardModelId.addEventListener('input', () => {
    renderFormModelChips();
  });

  elCancelBtn.addEventListener('click', () => {
    if (activeTab === 'gateway' && gwSubView === 'form') {
      setGwSubView('list');
      return;
    }
    close();
  });

  elSaveBtn.addEventListener('click', () => {
    if (activeTab === 'gateway' && gwSubView === 'form') {
      saveCardFromForm();
      return;
    }
    if (activeTab === 'gateway') {
      onToast?.(`当前模型：${getFullModelDisplayName(getEffectiveModelValue())}`);
      close();
      return;
    }
    const chosen = draftGeminiId || getAiModelConfig().geminiModelId;
    updateAiModelConfig(
      { activeProvider: 'gemini', geminiModelId: chosen },
      { reason: 'settings-save' },
    );
    onToast?.(`设置已保存并同步：${getFullModelDisplayName(chosen)}`);
    close();
  });

  elCloseBtn.addEventListener('click', close);
  overlay.addEventListener('pointerdown', (e) => {
    if (e.target === overlay) close();
  });
  triggerBtn?.addEventListener('click', open);

  const unsubscribe = subscribeAiModelConfig(() => {
    renderFromStore();
  });

  refreshServerModelCapabilities();

  return {
    open,
    close,
    isOpen,
    dispose() {
      clearPendingDelete();
      closeCustomSelectMenu();
      unsubscribe();
      overlay.remove();
    },
    getActiveModelValue: () => getEffectiveModelValue(),
    GATEWAY_VALUE_PREFIX,
  };
}

/* ============================================================
 * 分镜层 · Polyfork 模型库标签页（src/polyforkTab.js）
 * - 对接 https://polyfork.dev/api/assets 公共接口（免 API Key，支持 CORS）
 * - 支持关键词搜索、分类筛选、分页浏览、拖拽放入场景与点击快速放入
 * - 内置「已放入场景」资产列表，支持选中、适配比例、落地、变换与删除
 * ==========================================================*/
import { qingIconSvg } from './qingicon.js';

export const POLYFORK_API_BASE = 'https://polyfork.dev/api';
export const POLYFORK_SITE_URL = 'https://polyfork.dev';
const PER_PAGE = 16;

export const POLYFORK_CATEGORIES = [
  { key: '', label: '全部' },
  { key: 'prop', label: '道具' },
  { key: 'building', label: '建筑' },
  { key: 'vehicle', label: '载具' },
  { key: 'character', label: '角色' },
  { key: 'animal', label: '动物' },
  { key: 'terrain', label: '地形' },
];

export const POLYFORK_CLASS_LABELS = {
  prop: '道具',
  building: '建筑',
  vehicle: '载具',
  character: '角色',
  animal: '动物',
  terrain: '地形',
  attachment: '附件',
  ultra: '精细',
  hand: '手持',
};

const QUICK_KEYWORDS = ['chair', 'tree', 'table', 'car', 'lamp', 'house', 'sofa'];

/**
 * 调用 Polyfork 公开搜索接口
 */
export async function searchPolyforkAssets({
  query = '',
  category = '',
  page = 1,
  perPage = PER_PAGE,
  freeOnly = true,
  signal,
} = {}) {
  const params = new URLSearchParams();
  const q = String(query || '').trim();
  if (q) params.set('q', q);
  if (category) params.set('class', category);
  if (freeOnly) params.set('free', '1');
  params.set('page', String(Math.max(1, Number(page) || 1)));
  params.set('per_page', String(perPage));

  const res = await fetch(`${POLYFORK_API_BASE}/assets?${params.toString()}`, {
    method: 'GET',
    signal,
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  const data = await res.json();
  return {
    total: Number(data?.total || 0),
    page: Number(data?.page || page || 1),
    perPage: Number(data?.per_page || perPage),
    assets: Array.isArray(data?.assets) ? data.assets : [],
  };
}

function formatSizeMetric(sizeM) {
  if (!sizeM) return '';
  const maxDim = Math.max(Number(sizeM.x) || 0, Number(sizeM.y) || 0, Number(sizeM.z) || 0);
  if (!maxDim) return '';
  return maxDim >= 10 ? `${Math.round(maxDim)}m` : `${maxDim.toFixed(1)}m`;
}

function formatTriCount(tri) {
  const n = Number(tri || 0);
  if (!n) return '';
  return n >= 1000 ? `${(n / 1000).toFixed(1)}k面` : `${n}面`;
}

/**
 * 构建并挂载 Polyfork 模型库标签页视图
 */
export function createPolyforkTab(options = {}) {
  const {
    onPreviewDrag,
    onDropAsset,
    onCancelDrag,
    getPlacedAssets,
    onSelectPlaced,
    onAdaptPlaced,
    onSnapPlaced,
    onRemovePlaced,
    onClearPlaced,
    onResetTransform,
    onChangeTransform,
    onTransformStart,
    onTransformCommit,
    onSetTransformMode,
    getTransformMode,
    onToast,
  } = options;

  let query = '';
  let category = '';
  let page = 1;
  let total = 0;
  let assets = [];
  let loading = false;
  let errorMsg = '';
  let hasLoadedOnce = false;
  let abortCtrl = null;
  let activeDragCleanup = null;
  let placedOpen = false;
  let lastPlacedCount = 0;
  let lastSelectedId = null;
  let activeSliderSession = false;
  let boundGroup = null;
  let paramBounds = { posMin: -10, posMax: 10, scaleMax: 5 };

  const root = document.createElement('div');
  root.className = 'pf-tab-pane hidden';
  root.setAttribute('role', 'tabpanel');
  root.setAttribute('aria-label', 'Polyfork 模型库');

  root.innerHTML = `
    <div class="pf-controls">
      <form class="pf-search-form" id="pfSearchForm" role="search">
        <div class="pf-search-input-wrap">
          <span class="qi pf-search-ico" aria-hidden="true">${qingIconSvg('search')}</span>
          <input
            type="search"
            id="pfSearchInput"
            class="pf-search-input"
            placeholder="搜索模型（如 chair / tree / car）"
            autocomplete="off"
          />
          <button type="button" class="pf-search-clear hidden" id="pfSearchClear" title="清空关键词" aria-label="清空关键词">
            ${qingIconSvg('close')}
          </button>
        </div>
        <button type="submit" class="btn primary pf-search-btn" id="pfSearchBtn">搜索</button>
      </form>

      <div class="pf-placed-box" id="pfPlacedBox">
        <div class="pf-placed-head">
          <button type="button" class="pf-placed-toggle" id="pfPlacedToggle" aria-expanded="false">
            <span class="qi" id="pfPlacedChevron">${qingIconSvg('chevron-right-s')}</span>
            <span>已放入场景</span>
            <span class="pf-placed-count" id="pfPlacedCount">0</span>
          </button>
          <div class="pf-placed-head-acts">
            <button type="button" class="pf-mini-btn is-danger hidden" id="pfClearPlacedBtn" title="清空场景中的全部 Polyfork 模型">清空</button>
          </div>
        </div>

        <div class="pf-placed-body hidden" id="pfPlacedBody">
          <div class="pf-placed-list" id="pfPlacedList"></div>

          <div class="pf-transform-bar hidden" id="pfTransformBar">
            <button type="button" class="pf-mini-btn" data-pf-tmode="translate" title="移动 (G)">移动</button>
            <button type="button" class="pf-mini-btn" data-pf-tmode="rotate" title="旋转 (R)">旋转</button>
            <button type="button" class="pf-mini-btn" data-pf-tmode="scale" title="缩放 (S)">缩放</button>
            <button type="button" class="pf-mini-btn" id="pfAdaptSelBtn" title="按当前场景大小自动适配比例">适配</button>
            <button type="button" class="pf-mini-btn" id="pfSnapSelBtn" title="吸附到地面或支撑表面">落地</button>
            <button type="button" class="pf-mini-btn" id="pfResetSelBtn" title="重置旋转与缩放为适配值">重置</button>
            <button type="button" class="pf-mini-btn is-danger" id="pfDelSelBtn" title="删除选中模型 (Delete)">删除</button>
          </div>

          <div class="pf-params-form hidden" id="pfParamsForm" aria-label="所选模型变换参数">
            <div class="pf-param-head">
              <span class="pf-param-title" id="pfParamTitle">当前模型参数</span>
              <span class="pf-param-fit" id="pfParamFit"></span>
            </div>

            <div class="pf-param-row">
              <span class="pf-param-lbl is-axis-x">位置 X</span>
              <input type="range" class="pf-param-range" data-pf-field="px" step="0.01" min="-10" max="10" value="0" />
              <div class="pf-param-num-wrap">
                <input type="number" class="pf-param-num" data-pf-num="px" step="0.05" value="0" aria-label="位置 X 数值" />
                <span class="pf-param-unit">m</span>
              </div>
            </div>

            <div class="pf-param-row">
              <span class="pf-param-lbl is-axis-y">位置 Y</span>
              <input type="range" class="pf-param-range" data-pf-field="py" step="0.01" min="-10" max="10" value="0" />
              <div class="pf-param-num-wrap">
                <input type="number" class="pf-param-num" data-pf-num="py" step="0.05" value="0" aria-label="位置 Y 数值" />
                <span class="pf-param-unit">m</span>
              </div>
            </div>

            <div class="pf-param-row">
              <span class="pf-param-lbl is-axis-z">位置 Z</span>
              <input type="range" class="pf-param-range" data-pf-field="pz" step="0.01" min="-10" max="10" value="0" />
              <div class="pf-param-num-wrap">
                <input type="number" class="pf-param-num" data-pf-num="pz" step="0.05" value="0" aria-label="位置 Z 数值" />
                <span class="pf-param-unit">m</span>
              </div>
            </div>

            <div class="pf-param-row">
              <span class="pf-param-lbl is-axis-x">旋转 X</span>
              <input type="range" class="pf-param-range" data-pf-field="rx" step="1" min="-180" max="180" value="0" />
              <div class="pf-param-num-wrap">
                <input type="number" class="pf-param-num" data-pf-num="rx" step="1" min="-360" max="360" value="0" aria-label="旋转 X 角度" />
                <span class="pf-param-unit">°</span>
              </div>
            </div>

            <div class="pf-param-row">
              <span class="pf-param-lbl is-axis-y">旋转 Y</span>
              <input type="range" class="pf-param-range" data-pf-field="ry" step="1" min="-180" max="180" value="0" />
              <div class="pf-param-num-wrap">
                <input type="number" class="pf-param-num" data-pf-num="ry" step="1" min="-360" max="360" value="0" aria-label="旋转 Y 角度" />
                <span class="pf-param-unit">°</span>
              </div>
            </div>

            <div class="pf-param-row">
              <span class="pf-param-lbl is-axis-z">旋转 Z</span>
              <input type="range" class="pf-param-range" data-pf-field="rz" step="1" min="-180" max="180" value="0" />
              <div class="pf-param-num-wrap">
                <input type="number" class="pf-param-num" data-pf-num="rz" step="1" min="-360" max="360" value="0" aria-label="旋转 Z 角度" />
                <span class="pf-param-unit">°</span>
              </div>
            </div>

            <div class="pf-param-row">
              <span class="pf-param-lbl">缩放</span>
              <input type="range" class="pf-param-range" data-pf-field="scale" step="0.01" min="0.05" max="5" value="1" />
              <div class="pf-param-num-wrap">
                <input type="number" class="pf-param-num" data-pf-num="scale" step="0.05" min="0.02" max="50" value="1" aria-label="等比缩放倍率" />
                <span class="pf-param-unit">×</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div class="pf-cats" id="pfCategories" role="tablist" aria-label="模型分类">
        ${POLYFORK_CATEGORIES.map((c) => `
          <button type="button" class="pf-cat-btn${c.key === '' ? ' is-active' : ''}" data-cat="${c.key}">${c.label}</button>
        `).join('')}
      </div>

      <div class="pf-meta-bar">
        <span class="pf-result-meta" id="pfResultMeta">Polyfork 免费低模库</span>
        <a class="pf-source-link" href="${POLYFORK_SITE_URL}" target="_blank" rel="noopener noreferrer" title="打开 polyfork.dev">打开官网</a>
      </div>
    </div>

    <div class="pf-grid-wrap" id="pfGridWrap">
      <div class="pf-grid" id="pfGrid"></div>
    </div>

    <div class="pf-pagination" id="pfPagination">
      <button type="button" class="btn ghost sb-page-nav" id="pfPrevBtn" disabled>
        <span class="qi">${qingIconSvg('chevron-left-s')}</span>
        <span>上一页</span>
      </button>
      <span class="pf-page-info" id="pfPageInfo">第 1 / 1 页</span>
      <button type="button" class="btn ghost sb-page-nav" id="pfNextBtn" disabled>
        <span>下一页</span>
        <span class="qi">${qingIconSvg('chevron-right-s')}</span>
      </button>
    </div>
  `;

  const elForm = root.querySelector('#pfSearchForm');
  const elInput = root.querySelector('#pfSearchInput');
  const elClear = root.querySelector('#pfSearchClear');
  const elSearchBtn = root.querySelector('#pfSearchBtn');
  const elCats = root.querySelector('#pfCategories');
  const elResultMeta = root.querySelector('#pfResultMeta');
  const elGridWrap = root.querySelector('#pfGridWrap');
  const elGrid = root.querySelector('#pfGrid');
  const elPrevBtn = root.querySelector('#pfPrevBtn');
  const elNextBtn = root.querySelector('#pfNextBtn');
  const elPageInfo = root.querySelector('#pfPageInfo');

  const elPlacedToggle = root.querySelector('#pfPlacedToggle');
  const elPlacedChevron = root.querySelector('#pfPlacedChevron');
  const elPlacedCount = root.querySelector('#pfPlacedCount');
  const elClearPlacedBtn = root.querySelector('#pfClearPlacedBtn');
  const elPlacedBody = root.querySelector('#pfPlacedBody');
  const elTransformBar = root.querySelector('#pfTransformBar');
  const elAdaptSelBtn = root.querySelector('#pfAdaptSelBtn');
  const elSnapSelBtn = root.querySelector('#pfSnapSelBtn');
  const elResetSelBtn = root.querySelector('#pfResetSelBtn');
  const elDelSelBtn = root.querySelector('#pfDelSelBtn');
  const elPlacedList = root.querySelector('#pfPlacedList');
  const elParamsForm = root.querySelector('#pfParamsForm');
  const elParamTitle = root.querySelector('#pfParamTitle');
  const elParamFit = root.querySelector('#pfParamFit');

  const paramRanges = {};
  const paramNums = {};
  ['px', 'py', 'pz', 'rx', 'ry', 'rz', 'scale'].forEach((k) => {
    paramRanges[k] = root.querySelector(`[data-pf-field="${k}"]`);
    paramNums[k] = root.querySelector(`[data-pf-num="${k}"]`);
  });

  function getTotalPages() {
    return Math.max(1, Math.ceil(total / PER_PAGE));
  }

  function startAssetDrag(e, asset, cardEl) {
    if (e.button !== 0) return;
    if (e.target.closest('a, .pf-card-add-btn')) return;
    e.preventDefault();

    const startX = e.clientX;
    const startY = e.clientY;
    let dragging = false;
    let ghost = null;

    const ensureGhost = (x, y) => {
      if (!ghost) {
        ghost = document.createElement('div');
        ghost.className = 'pf-drag-ghost';
        const imgHtml = asset.thumbnail
          ? `<img src="${asset.thumbnail}" alt="" referrerpolicy="no-referrer" />`
          : `<span class="qi">${qingIconSvg('box')}</span>`;
        const titleTxt = String(asset.title || asset.id);
        ghost.innerHTML = `<span class="pf-drag-ghost-thumb">${imgHtml}</span><span class="pf-drag-ghost-txt"></span>`;
        ghost.querySelector('.pf-drag-ghost-txt').textContent = `松开放入：${titleTxt}`;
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
      cardEl.classList.remove('is-dragging');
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
        cardEl.classList.add('is-dragging');
      }
      if (!dragging) return;
      ensureGhost(ev.clientX, ev.clientY);
      const overScene = Boolean(onPreviewDrag?.(asset, ev.clientX, ev.clientY));
      ghost.classList.toggle('is-over-scene', overScene);
    };

    const onUp = (ev) => {
      const wasDragging = dragging;
      cleanup();
      if (wasDragging) {
        onDropAsset?.(asset, ev.clientX, ev.clientY);
      }
    };

    const onCancel = () => {
      cleanup();
      onCancelDrag?.();
    };

    activeDragCleanup = onCancel;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  }

  function renderGrid() {
    elGrid.innerHTML = '';
    const totalPages = getTotalPages();
    elPrevBtn.disabled = loading || page <= 1 || !total;
    elNextBtn.disabled = loading || page >= totalPages || !total;
    elPageInfo.textContent = total ? `第 ${page} / ${totalPages} 页` : '第 1 / 1 页';

    if (loading) {
      elResultMeta.textContent = '正在从 Polyfork 加载…';
      const box = document.createElement('div');
      box.className = 'pf-state-box';
      box.textContent = '正在检索模型库…';
      elGrid.appendChild(box);
      return;
    }

    if (errorMsg) {
      elResultMeta.textContent = '请求失败';
      const box = document.createElement('div');
      box.className = 'pf-state-box is-error';
      const msg = document.createElement('div');
      msg.textContent = `无法连接 Polyfork（${errorMsg}）`;
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'btn pf-retry-btn';
      retry.textContent = '重试';
      retry.addEventListener('click', () => runSearch(page));
      box.append(msg, retry);
      elGrid.appendChild(box);
      return;
    }

    if (!assets.length) {
      elResultMeta.textContent = '共 0 个模型';
      const box = document.createElement('div');
      box.className = 'pf-state-box';
      const txt = document.createElement('div');
      txt.textContent = query ? `未找到与「${query}」匹配的模型` : '当前分类暂无模型';
      const tips = document.createElement('div');
      tips.className = 'pf-quick-tags';
      QUICK_KEYWORDS.forEach((kw) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'pf-quick-tag';
        b.textContent = kw;
        b.addEventListener('click', () => {
          elInput.value = kw;
          query = kw;
          elClear.classList.remove('hidden');
          runSearch(1);
        });
        tips.appendChild(b);
      });
      box.append(txt, tips);
      elGrid.appendChild(box);
      return;
    }

    elResultMeta.textContent = `共 ${total.toLocaleString()} 个免费模型 · 拖入场景使用`;

    assets.forEach((asset) => {
      const card = document.createElement('article');
      card.className = 'pf-card';
      card.title = `${asset.title}\n按住拖入左侧 3D 场景，或点击「放入」`;

      const thumbBox = document.createElement('div');
      thumbBox.className = 'pf-card-thumb';

      const fallback = document.createElement('div');
      fallback.className = 'pf-card-thumb-fallback';
      fallback.innerHTML = qingIconSvg('box');
      thumbBox.appendChild(fallback);

      if (asset.thumbnail) {
        const img = document.createElement('img');
        img.src = asset.thumbnail;
        img.alt = asset.title || asset.id;
        img.loading = 'lazy';
        img.referrerPolicy = 'no-referrer';
        img.addEventListener('load', () => {
          fallback.classList.add('hidden');
        });
        img.addEventListener('error', () => {
          img.remove();
        });
        thumbBox.appendChild(img);
      }

      const addBtn = document.createElement('button');
      addBtn.type = 'button';
      addBtn.className = 'pf-card-add-btn';
      addBtn.title = '直接放入当前场景';
      addBtn.textContent = '放入';
      addBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        onDropAsset?.(asset, null, null);
      });
      thumbBox.appendChild(addBtn);

      const info = document.createElement('div');
      info.className = 'pf-card-info';

      const titleRow = document.createElement('div');
      titleRow.className = 'pf-card-title-row';

      const title = document.createElement('div');
      title.className = 'pf-card-title';
      title.textContent = asset.title || asset.id;
      titleRow.appendChild(title);

      if (asset.page) {
        const ext = document.createElement('a');
        ext.className = 'pf-card-ext';
        ext.href = asset.page;
        ext.target = '_blank';
        ext.rel = 'noopener noreferrer';
        ext.title = '在 Polyfork 查看详情';
        ext.setAttribute('aria-label', `在 Polyfork 查看 ${asset.title}`);
        ext.textContent = '页';
        ext.addEventListener('pointerdown', (e) => e.stopPropagation());
        titleRow.appendChild(ext);
      }

      const meta = document.createElement('div');
      meta.className = 'pf-card-meta';
      const classLabel = POLYFORK_CLASS_LABELS[asset.class] || asset.class || '模型';
      const parts = [classLabel, formatSizeMetric(asset.size_m), formatTriCount(asset.triangles)].filter(Boolean);
      meta.textContent = parts.join(' · ');

      info.append(titleRow, meta);
      card.append(thumbBox, info);

      card.addEventListener('pointerdown', (e) => startAssetDrag(e, asset, card));
      elGrid.appendChild(card);
    });
  }

  function computeRangeBounds(transform) {
    const span = Math.max(8, Number(transform?.sceneSpan) || 10);
    const half = Math.max(8, Math.ceil(span * 0.8));
    const [px, py, pz] = transform?.position || [0, 0, 0];
    const maxAbs = Math.max(Math.abs(px), Math.abs(py), Math.abs(pz), 0);
    const posExtent = Math.max(half, Math.ceil(maxAbs * 1.25));
    const s = Number(transform?.scale) || 1;
    const scaleMax = Math.max(5, Math.ceil(s * 2.2));
    return { posMin: -posExtent, posMax: posExtent, scaleMax };
  }

  function applyParamRangeBounds(bounds) {
    paramBounds = bounds;
    ['px', 'py', 'pz'].forEach((k) => {
      paramRanges[k].min = String(bounds.posMin);
      paramRanges[k].max = String(bounds.posMax);
    });
    paramRanges.scale.min = '0.05';
    paramRanges.scale.max = String(bounds.scaleMax);
  }

  function updateParamInputsFromTransform(item, { resetBounds = false } = {}) {
    if (!item || item.loading || !item.transform) {
      elParamsForm.classList.add('hidden');
      boundGroup = null;
      return;
    }
    const t = item.transform;
    elParamsForm.classList.remove('hidden');
    elParamTitle.textContent = item.label || item.title || '当前模型参数';
    elParamFit.textContent = Number.isFinite(t.fitScale) ? `适配基准 ×${Number(t.fitScale).toFixed(2)}` : '';

    if (resetBounds || !boundGroup || boundGroup !== item.group) {
      applyParamRangeBounds(computeRangeBounds(t));
    } else {
      // 仅在数值超出当前滑块范围时平滑扩界，避免拖拽滑块时刻度跳变
      const maxPos = Math.max(Math.abs(t.position[0]), Math.abs(t.position[1]), Math.abs(t.position[2]));
      if (maxPos > paramBounds.posMax || t.scale > paramBounds.scaleMax) {
        applyParamRangeBounds({
          posMin: -Math.max(paramBounds.posMax, Math.ceil(maxPos * 1.25)),
          posMax: Math.max(paramBounds.posMax, Math.ceil(maxPos * 1.25)),
          scaleMax: Math.max(paramBounds.scaleMax, Math.ceil(t.scale * 1.8)),
        });
      }
    }

    boundGroup = item.group;
    const vals = {
      px: t.position[0],
      py: t.position[1],
      pz: t.position[2],
      rx: t.rotationDeg[0],
      ry: t.rotationDeg[1],
      rz: t.rotationDeg[2],
      scale: t.scale,
    };
    const active = document.activeElement;
    ['px', 'py', 'pz', 'rx', 'ry', 'rz', 'scale'].forEach((k) => {
      const decimals = k === 'rx' || k === 'ry' || k === 'rz' ? 1 : 2;
      const v = Number(vals[k]);
      if (!Number.isFinite(v)) return;
      if (paramRanges[k] !== active) paramRanges[k].value = String(v);
      if (paramNums[k] !== active) paramNums[k].value = v.toFixed(decimals);
    });
  }

  function syncTransformUI() {
    const list = getPlacedAssets?.() || [];
    const selectedItem = list.find((it) => it.selected) || null;
    if (!selectedItem) {
      elParamsForm.classList.add('hidden');
      boundGroup = null;
      return;
    }
    updateParamInputsFromTransform(selectedItem, { resetBounds: false });
    // 同步列表里该项的缩放显示文案
    const activeScaleEl = elPlacedList.querySelector('.pf-placed-row.is-active .pf-placed-scale');
    if (activeScaleEl && selectedItem.transform) {
      activeScaleEl.textContent = `×${Number(selectedItem.transform.scale).toFixed(2)}`;
    }
  }

  function refreshPlacedList() {
    const list = getPlacedAssets?.() || [];
    elPlacedCount.textContent = String(list.length);
    elClearPlacedBtn.classList.toggle('hidden', list.length === 0);

    const selectedItem = list.find((it) => it.selected) || null;
    const nextSelId = selectedItem?.id || null;

    // 首次放置模型或新选中模型时自动展开；清空后自动收起以保持浏览空间
    if (list.length === 0) {
      if (lastPlacedCount > 0) setPlacedOpen(false);
    } else if (lastPlacedCount === 0 || (nextSelId && nextSelId !== lastSelectedId)) {
      setPlacedOpen(true);
    }
    lastPlacedCount = list.length;
    lastSelectedId = nextSelId;

    elTransformBar.classList.toggle('hidden', !selectedItem);
    const curMode = getTransformMode?.() || 'select';
    elTransformBar.querySelectorAll('[data-pf-tmode]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.pfTmode === curMode);
    });

    updateParamInputsFromTransform(selectedItem, { resetBounds: Boolean(selectedItem && selectedItem.group !== boundGroup) });

    elPlacedList.innerHTML = '';
    if (!list.length) {
      const empty = document.createElement('div');
      empty.className = 'pf-placed-empty';
      empty.textContent = '暂无已放入的 Polyfork 模型';
      elPlacedList.appendChild(empty);
      return;
    }

    list.forEach((item) => {
      const row = document.createElement('div');
      row.className = 'pf-placed-row' + (item.selected ? ' is-active' : '');

      const pickBtn = document.createElement('button');
      pickBtn.type = 'button';
      pickBtn.className = 'pf-placed-pick';
      pickBtn.title = `选中 ${item.label}`;
      pickBtn.addEventListener('click', () => {
        onSelectPlaced?.(item.group);
      });

      const nameEl = document.createElement('span');
      nameEl.className = 'pf-placed-name';
      nameEl.textContent = item.loading ? `${item.label}（载入中）` : item.label;
      pickBtn.appendChild(nameEl);

      const scaleEl = document.createElement('span');
      scaleEl.className = 'pf-placed-scale';
      scaleEl.textContent = `×${item.scale.toFixed(2)}`;
      pickBtn.appendChild(scaleEl);

      const acts = document.createElement('div');
      acts.className = 'pf-placed-acts';

      const fitBtn = document.createElement('button');
      fitBtn.type = 'button';
      fitBtn.className = 'sb-act-btn';
      fitBtn.title = '自动适配当前场景比例';
      fitBtn.innerHTML = qingIconSvg('focus');
      fitBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        onAdaptPlaced?.(item.group);
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'sb-act-btn is-danger';
      delBtn.title = '从场景删除';
      delBtn.innerHTML = qingIconSvg('trash');
      delBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        onRemovePlaced?.(item.group);
      });

      acts.append(fitBtn, delBtn);
      row.append(pickBtn, acts);
      elPlacedList.appendChild(row);
    });
  }

  async function runSearch(targetPage = 1) {
    if (abortCtrl) {
      abortCtrl.abort();
      abortCtrl = null;
    }
    const ctrl = new AbortController();
    abortCtrl = ctrl;

    loading = true;
    errorMsg = '';
    page = Math.max(1, Number(targetPage) || 1);
    renderGrid();
    elSearchBtn.disabled = true;

    try {
      const result = await searchPolyforkAssets({
        query,
        category,
        page,
        perPage: PER_PAGE,
        freeOnly: true,
        signal: ctrl.signal,
      });
      if (abortCtrl !== ctrl) return;
      total = result.total;
      page = result.page;
      assets = result.assets;
      hasLoadedOnce = true;
      elGridWrap.scrollTop = 0;
    } catch (err) {
      if (err?.name === 'AbortError') return;
      errorMsg = err?.message || '网络异常';
      assets = [];
    } finally {
      if (abortCtrl === ctrl) {
        abortCtrl = null;
        loading = false;
        elSearchBtn.disabled = false;
        renderGrid();
      }
    }
  }

  function setPlacedOpen(next) {
    placedOpen = Boolean(next);
    elPlacedBody.classList.toggle('hidden', !placedOpen);
    elPlacedToggle.setAttribute('aria-expanded', String(placedOpen));
    elPlacedChevron.innerHTML = qingIconSvg(placedOpen ? 'chevron-down-s' : 'chevron-right-s');
  }

  // 事件绑定
  elForm.addEventListener('submit', (e) => {
    e.preventDefault();
    query = elInput.value.trim();
    elClear.classList.toggle('hidden', !query);
    runSearch(1);
  });

  elInput.addEventListener('input', () => {
    const val = elInput.value.trim();
    elClear.classList.toggle('hidden', !val);
  });

  elClear.addEventListener('click', () => {
    elInput.value = '';
    query = '';
    elClear.classList.add('hidden');
    elInput.focus();
    runSearch(1);
  });

  elCats.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-cat]');
    if (!btn) return;
    const nextCat = btn.dataset.cat || '';
    if (nextCat === category && hasLoadedOnce) return;
    category = nextCat;
    elCats.querySelectorAll('[data-cat]').forEach((b) => {
      b.classList.toggle('is-active', (b.dataset.cat || '') === category);
    });
    runSearch(1);
  });

  elPrevBtn.addEventListener('click', () => {
    if (page > 1) runSearch(page - 1);
  });
  elNextBtn.addEventListener('click', () => {
    if (page < getTotalPages()) runSearch(page + 1);
  });

  elPlacedToggle.addEventListener('click', () => setPlacedOpen(!placedOpen));
  elClearPlacedBtn.addEventListener('click', () => onClearPlaced?.());

  elTransformBar.addEventListener('click', (e) => {
    const modeBtn = e.target.closest('[data-pf-tmode]');
    if (!modeBtn) return;
    onSetTransformMode?.(modeBtn.dataset.pfTmode);
    refreshPlacedList();
  });

  elAdaptSelBtn.addEventListener('click', () => {
    const sel = (getPlacedAssets?.() || []).find((it) => it.selected);
    if (sel) onAdaptPlaced?.(sel.group);
    else onToast?.('请先选中一个 Polyfork 模型');
  });

  elSnapSelBtn.addEventListener('click', () => {
    const sel = (getPlacedAssets?.() || []).find((it) => it.selected);
    if (sel) onSnapPlaced?.(sel.group);
    else onToast?.('请先选中一个 Polyfork 模型');
  });

  elResetSelBtn.addEventListener('click', () => {
    const sel = (getPlacedAssets?.() || []).find((it) => it.selected);
    if (sel) onResetTransform?.(sel.group);
    else onToast?.('请先选中一个 Polyfork 模型');
  });

  elDelSelBtn.addEventListener('click', () => {
    const sel = (getPlacedAssets?.() || []).find((it) => it.selected);
    if (sel) onRemovePlaced?.(sel.group);
  });

  function beginParamSession(group) {
    if (activeSliderSession) return;
    activeSliderSession = true;
    onTransformStart?.(group);
  }

  function endParamSession(group) {
    if (!activeSliderSession) return;
    activeSliderSession = false;
    onTransformCommit?.(group);
  }

  function applyParamFieldValue(field, rawVal, fromRange) {
    const group = boundGroup || (getPlacedAssets?.() || []).find((it) => it.selected)?.group;
    if (!group) return;
    let num = Number(rawVal);
    if (!Number.isFinite(num)) return;
    if (field === 'scale') {
      num = Math.max(0.02, Math.min(50, num));
    }
    const decimals = field === 'rx' || field === 'ry' || field === 'rz' ? 1 : 2;
    if (fromRange) {
      paramNums[field].value = num.toFixed(decimals);
    } else {
      if (field === 'px' || field === 'py' || field === 'pz') {
        const need = Math.ceil(Math.abs(num) * 1.25);
        if (need > paramBounds.posMax) {
          applyParamRangeBounds({ ...paramBounds, posMin: -need, posMax: need });
        }
      } else if (field === 'scale' && num > paramBounds.scaleMax) {
        applyParamRangeBounds({ ...paramBounds, scaleMax: Math.ceil(num * 1.5) });
      }
      paramRanges[field].value = String(num);
    }

    const partial = {};
    if (field === 'px' || field === 'py' || field === 'pz') {
      partial.position = [
        field === 'px' ? num : Number(paramNums.px.value),
        field === 'py' ? num : Number(paramNums.py.value),
        field === 'pz' ? num : Number(paramNums.pz.value),
      ];
    } else if (field === 'rx' || field === 'ry' || field === 'rz') {
      partial.rotationDeg = [
        field === 'rx' ? num : Number(paramNums.rx.value),
        field === 'ry' ? num : Number(paramNums.ry.value),
        field === 'rz' ? num : Number(paramNums.rz.value),
      ];
    } else if (field === 'scale') {
      partial.scale = num;
      const activeScaleEl = elPlacedList.querySelector('.pf-placed-row.is-active .pf-placed-scale');
      if (activeScaleEl) activeScaleEl.textContent = `×${num.toFixed(2)}`;
    }
    onChangeTransform?.(group, partial);
  }

  ['px', 'py', 'pz', 'rx', 'ry', 'rz', 'scale'].forEach((field) => {
    const rEl = paramRanges[field];
    const nEl = paramNums[field];
    rEl.addEventListener('pointerdown', () => {
      if (boundGroup) beginParamSession(boundGroup);
    });
    rEl.addEventListener('focus', () => {
      if (boundGroup) beginParamSession(boundGroup);
    });
    rEl.addEventListener('input', () => {
      if (boundGroup) beginParamSession(boundGroup);
      applyParamFieldValue(field, rEl.value, true);
    });
    rEl.addEventListener('change', () => {
      if (boundGroup) endParamSession(boundGroup);
    });
    rEl.addEventListener('blur', () => {
      if (boundGroup) endParamSession(boundGroup);
    });

    nEl.addEventListener('focus', () => {
      if (boundGroup) beginParamSession(boundGroup);
    });
    nEl.addEventListener('input', () => {
      if (boundGroup) beginParamSession(boundGroup);
      if (nEl.value !== '' && nEl.value !== '-') {
        applyParamFieldValue(field, nEl.value, false);
      }
    });
    nEl.addEventListener('change', () => {
      if (boundGroup) {
        applyParamFieldValue(field, nEl.value, false);
        endParamSession(boundGroup);
      }
    });
    nEl.addEventListener('blur', () => {
      if (boundGroup) endParamSession(boundGroup);
    });
  });

  refreshPlacedList();

  return {
    root,
    ensureLoaded() {
      if (!hasLoadedOnce && !loading) {
        runSearch(1);
      }
    },
    search(q = '') {
      query = String(q || '').trim();
      elInput.value = query;
      elClear.classList.toggle('hidden', !query);
      runSearch(1);
    },
    refreshPlacedList,
    syncTransformUI,
    setVisible(visible) {
      root.classList.toggle('hidden', !visible);
      if (visible) {
        refreshPlacedList();
        if (!hasLoadedOnce && !loading) {
          runSearch(1);
        }
      }
    },
    dispose() {
      if (abortCtrl) abortCtrl.abort();
      activeDragCleanup?.();
      root.remove();
    },
  };
}

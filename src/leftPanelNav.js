/* ============================================================
 * 左侧边栏分项导航（src/leftPanelNav.js）
 * - 保持面板宽度不变（--panel-w: 296px），将原本长列表下滑改为独立项点选切换
 * - 主菜单采用图标 + 标题 + 副标题 + 左侧高亮条样式
 * - 进入具体表单后，顶部提供返回按钮与单行图标快捷切换条，支持一键跳转任意分区
 * ==========================================================*/
import { qingIconSvg } from './qingicon.js';
import { closeCustomSelectMenu } from './customSelect.js';

const STORAGE_KEY = 'glb_studio_left_panel_section_v1';

const PANEL_ITEMS = [
  { key: 'model', icon: 'box', title: '模型', sub: 'GLB 载入与列表', badgeElId: 'modelCount' },
  { key: 'lens', icon: 'camera', title: '镜头设置', sub: '画幅与透视参考' },
  { key: 'layers', icon: 'layers', title: '图层', sub: '节点显隐与剖切', badgeElId: 'layerCount' },
  { key: 'material', icon: 'material-sphere', title: '材质编辑', sub: '颜色与 PBR 参数', badgeElId: 'matTargetTag', badgeMode: 'status' },
  { key: 'agents', icon: 'user', title: '场景人物', sub: '人群与随机预设', badgeElId: 'agentCount' },
  { key: 'camera', icon: 'orbit', title: '机位', sub: '漫游焦段与倾斜' },
  { key: 'env', icon: 'scene', title: '环境贴图', sub: '天空穹顶与光照' },
  { key: 'light', icon: 'sun', title: '光源', sub: '太阳方位与阴影' },
  { key: 'render', icon: 'image', title: '画面', sub: '曝光与截图模式' },
  { key: 'post', icon: 'sparkles', title: '后期处理', sub: '泛光景深与遮蔽' },
];

function readSavedSection() {
  try {
    const val = localStorage.getItem(STORAGE_KEY) || '';
    return PANEL_ITEMS.some((item) => item.key === val) ? val : 'model';
  } catch {
    return 'model';
  }
}

function saveSection(key) {
  try {
    localStorage.setItem(STORAGE_KEY, key);
  } catch {
    // 忽略隐私模式或配额异常
  }
}

export function createLeftPanelNav() {
  const panel = document.getElementById('panel');
  const header = panel?.querySelector('.panel-header');
  const panelScroll = document.getElementById('panelScroll');
  if (!panel || !header || !panelScroll) return null;

  const sections = new Map();
  panelScroll.querySelectorAll('section.group[data-panel-section]').forEach((sec) => {
    const key = sec.dataset.panelSection;
    if (key) sections.set(key, sec);
  });
  if (!sections.size) return null;

  // 1. 头部：在主菜单模式下显示「场景属性」，在表单模式下显示「返回」+ 当前项标题
  header.innerHTML = '';

  const headerTitle = document.createElement('span');
  headerTitle.className = 'panel-title';
  headerTitle.textContent = '场景属性';

  const headerBackWrap = document.createElement('div');
  headerBackWrap.className = 'lp-header-detail hidden';

  const backBtn = document.createElement('button');
  backBtn.type = 'button';
  backBtn.className = 'lp-back-btn';
  backBtn.title = '返回功能列表';
  backBtn.setAttribute('aria-label', '返回功能列表');
  backBtn.innerHTML = `<span class="qi">${qingIconSvg('chevron-left-s')}</span><span>全部</span>`;

  const headerSep = document.createElement('span');
  headerSep.className = 'lp-header-sep';
  headerSep.setAttribute('aria-hidden', 'true');

  const headerActiveName = document.createElement('span');
  headerActiveName.className = 'lp-header-active';
  headerActiveName.textContent = '';

  headerBackWrap.append(backBtn, headerSep, headerActiveName);
  header.append(headerTitle, headerBackWrap);

  // 2. 表单模式下的单行图标快捷切换条（宽度不变，单行容纳全部 10 项图标）
  const iconBar = document.createElement('div');
  iconBar.className = 'lp-icon-bar hidden';
  iconBar.setAttribute('role', 'tablist');
  iconBar.setAttribute('aria-label', '快捷切换场景属性项');

  const iconButtons = new Map();
  PANEL_ITEMS.forEach((item) => {
    if (!sections.has(item.key)) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'lp-icon-btn';
    btn.dataset.section = item.key;
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', 'false');
    btn.setAttribute('aria-label', item.title);
    btn.title = `${item.title} · ${item.sub}`;
    btn.innerHTML = `<span class="qi">${qingIconSvg(item.icon)}</span>`;
    btn.addEventListener('click', () => openSection(item.key));
    iconBar.appendChild(btn);
    iconButtons.set(item.key, btn);
  });

  // 3. 主菜单视图（图标 + 标题 + 副标题 + 左侧高亮条）
  const nav = document.createElement('nav');
  nav.id = 'leftPanelNav';
  nav.className = 'lp-nav';
  nav.setAttribute('aria-label', '场景属性导航');

  const navButtons = new Map();
  const badgeNodes = new Map();

  PANEL_ITEMS.forEach((item) => {
    if (!sections.has(item.key)) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'lp-nav-item';
    btn.dataset.section = item.key;

    const ico = document.createElement('span');
    ico.className = 'lp-nav-ico qi';
    ico.innerHTML = qingIconSvg(item.icon);

    const textWrap = document.createElement('span');
    textWrap.className = 'lp-nav-text';

    const title = document.createElement('span');
    title.className = 'lp-nav-title';
    title.textContent = item.title;

    const sub = document.createElement('span');
    sub.className = 'lp-nav-sub';
    sub.textContent = item.sub;

    textWrap.append(title, sub);
    btn.append(ico, textWrap);

    if (item.badgeElId) {
      const badge = document.createElement('span');
      badge.className = 'lp-nav-badge hidden';
      btn.appendChild(badge);
      badgeNodes.set(item.key, { badge, sourceId: item.badgeElId, mode: item.badgeMode || 'count' });
    }

    btn.addEventListener('click', () => openSection(item.key));
    nav.appendChild(btn);
    navButtons.set(item.key, btn);
  });

  panel.insertBefore(iconBar, panelScroll);
  panel.insertBefore(nav, panelScroll);

  let mode = 'menu'; // 'menu' | 'detail'
  let activeKey = readSavedSection();
  if (!sections.has(activeKey)) {
    activeKey = PANEL_ITEMS.find((item) => sections.has(item.key))?.key || 'model';
  }

  function dismissFloatingMenus() {
    closeCustomSelectMenu();
    const lensMenu = document.getElementById('lensAspectMenu');
    const lensTrigger = document.getElementById('lensAspectTrigger');
    if (lensMenu && !lensMenu.classList.contains('hidden')) {
      lensMenu.classList.add('hidden');
      lensTrigger?.setAttribute('aria-expanded', 'false');
    }
  }

  function syncBadges() {
    badgeNodes.forEach(({ badge, sourceId, mode: bMode }) => {
      const src = document.getElementById(sourceId);
      const raw = String(src?.textContent || '').trim();
      if (!raw || (bMode === 'count' && raw === '0') || (bMode === 'status' && raw === '未选中')) {
        badge.classList.add('hidden');
        badge.classList.remove('is-status');
        return;
      }
      badge.classList.remove('hidden');
      if (bMode === 'status') {
        badge.classList.add('is-status');
        badge.textContent = raw.length > 6 ? '已选' : raw;
        badge.title = raw;
      } else {
        badge.classList.remove('is-status');
        badge.textContent = raw;
        badge.title = '';
      }
    });
  }

  function render() {
    const isDetail = mode === 'detail';
    const activeItem = PANEL_ITEMS.find((item) => item.key === activeKey);

    headerTitle.classList.toggle('hidden', isDetail);
    headerBackWrap.classList.toggle('hidden', !isDetail);
    if (activeItem) {
      headerActiveName.textContent = activeItem.title;
    }

    nav.classList.toggle('hidden', isDetail);
    iconBar.classList.toggle('hidden', !isDetail);
    panelScroll.classList.toggle('is-menu-mode', !isDetail);
    panelScroll.classList.toggle('is-detail-mode', isDetail);

    navButtons.forEach((btn, key) => {
      const isAct = key === activeKey;
      btn.classList.toggle('is-active', isAct);
      btn.setAttribute('aria-current', isAct ? 'true' : 'false');
    });

    iconButtons.forEach((btn, key) => {
      const isAct = key === activeKey;
      btn.classList.toggle('is-active', isAct);
      btn.setAttribute('aria-selected', isAct ? 'true' : 'false');
    });

    sections.forEach((sec, key) => {
      const show = isDetail && key === activeKey;
      sec.classList.toggle('lp-section-hidden', !show);
      sec.classList.toggle('lp-section-active', show);
    });
  }

  function openSection(key) {
    if (!sections.has(key)) return;
    dismissFloatingMenus();
    activeKey = key;
    mode = 'detail';
    saveSection(key);
    render();
    panelScroll.scrollTop = 0;
  }

  function showMenu() {
    dismissFloatingMenus();
    mode = 'menu';
    syncBadges();
    render();
  }

  backBtn.addEventListener('click', showMenu);

  // 监听计数 / 材质选中标签变化，实时同步主菜单角标
  const observers = [];
  badgeNodes.forEach(({ sourceId }) => {
    const src = document.getElementById(sourceId);
    if (!src || typeof MutationObserver === 'undefined') return;
    const obs = new MutationObserver(syncBadges);
    obs.observe(src, { childList: true, characterData: true, subtree: true });
    observers.push(obs);
  });

  // 初始进入时渲染菜单列表并高亮上次访问项
  syncBadges();
  render();

  return {
    openSection,
    showMenu,
    getActiveSection: () => activeKey,
    getMode: () => mode,
    dispose() {
      observers.forEach((obs) => obs.disconnect());
    },
  };
}

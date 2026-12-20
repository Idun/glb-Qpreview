import { qingIconSvg } from './qingicon.js';

let activeMenu = null;
let sharedPopover = null;

function ensurePopover() {
  if (sharedPopover) return sharedPopover;
  const el = document.createElement('div');
  el.className = 'custom-select-popover hidden';
  el.setAttribute('role', 'listbox');
  document.body.appendChild(el);
  sharedPopover = el;

  document.addEventListener('pointerdown', (e) => {
    if (!activeMenu) return;
    if (el.contains(e.target) || activeMenu.trigger.contains(e.target)) return;
    closeCustomSelectMenu();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && activeMenu) {
      e.stopPropagation();
      const trigger = activeMenu.trigger;
      closeCustomSelectMenu();
      trigger?.focus?.();
    }
  });

  window.addEventListener('resize', () => {
    if (activeMenu) positionPopover(activeMenu.trigger, el, activeMenu.minWidth);
  });

  window.addEventListener('scroll', (e) => {
    if (!activeMenu) return;
    if (el.contains(e.target)) return;
    positionPopover(activeMenu.trigger, el, activeMenu.minWidth);
  }, true);

  return el;
}

function positionPopover(trigger, popover, minWidth = 0) {
  const rect = trigger.getBoundingClientRect();
  const margin = 8;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const width = Math.max(rect.width, minWidth || 0);
  const clampedW = Math.min(width, vw - margin * 2);

  popover.style.width = `${clampedW}px`;
  popover.style.maxHeight = `${Math.max(160, Math.min(340, vh - margin * 2))}px`;

  // Measure height after width is set
  const popRect = popover.getBoundingClientRect();
  const spaceBelow = vh - rect.bottom - margin;
  const spaceAbove = rect.top - margin;

  let top = rect.bottom + 4;
  let maxH = Math.min(340, Math.max(140, spaceBelow - 4));
  if (spaceBelow < Math.min(220, popRect.height || 220) && spaceAbove > spaceBelow) {
    maxH = Math.min(340, Math.max(140, spaceAbove - 4));
    popover.style.maxHeight = `${maxH}px`;
    const actualH = Math.min(popover.scrollHeight, maxH);
    top = Math.max(margin, rect.top - actualH - 4);
  } else {
    popover.style.maxHeight = `${maxH}px`;
  }

  let left = rect.left;
  if (left + clampedW > vw - margin) {
    left = vw - margin - clampedW;
  }
  if (left < margin) left = margin;

  popover.style.left = `${Math.round(left)}px`;
  popover.style.top = `${Math.round(top)}px`;
}

export function closeCustomSelectMenu() {
  if (!sharedPopover || !activeMenu) return;
  sharedPopover.classList.add('hidden');
  sharedPopover.innerHTML = '';
  activeMenu.trigger.setAttribute('aria-expanded', 'false');
  activeMenu.trigger.classList.remove('is-open');
  activeMenu = null;
}

/**
 * 打开统一样式的暗色下拉弹层（滚动条与工作台保持一致）。
 * @param {HTMLElement} trigger
 * @param {object} opts
 * @param {Array<{value:string,label:string,title?:string}>} [opts.topItems]
 * @param {Array<{label:string,items:Array<{value:string,label:string,title?:string}>}>} opts.groups
 * @param {string} opts.value
 * @param {number} [opts.minWidth]
 * @param {(val:string, item:{value:string,label:string,title?:string})=>void} opts.onSelect
 */
export function openCustomSelectMenu(trigger, opts) {
  const popover = ensurePopover();
  if (activeMenu && activeMenu.trigger === trigger) {
    closeCustomSelectMenu();
    return;
  }
  closeCustomSelectMenu();

  const { topItems = [], groups = [], value, minWidth = 0, onSelect } = opts || {};
  popover.innerHTML = '';

  const renderItem = (item) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'custom-select-opt' + (item.value === value ? ' is-selected' : '');
    btn.setAttribute('role', 'option');
    btn.setAttribute('aria-selected', item.value === value ? 'true' : 'false');
    if (item.title) btn.title = item.title;

    const lbl = document.createElement('span');
    lbl.className = 'custom-select-opt-label';
    lbl.textContent = item.label;
    btn.appendChild(lbl);

    if (item.value === value) {
      const check = document.createElement('span');
      check.className = 'custom-select-opt-check';
      check.textContent = '当前';
      btn.appendChild(check);
    }

    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      closeCustomSelectMenu();
      onSelect?.(item.value, item);
    });
    return btn;
  };

  if (topItems.length) {
    const topWrap = document.createElement('div');
    topWrap.className = 'custom-select-group';
    topItems.forEach((item) => topWrap.appendChild(renderItem(item)));
    popover.appendChild(topWrap);
  }

  groups.forEach((grp) => {
    if (!grp.items?.length) return;
    const gWrap = document.createElement('div');
    gWrap.className = 'custom-select-group';
    if (grp.label) {
      const title = document.createElement('div');
      title.className = 'custom-select-group-title';
      title.textContent = grp.label;
      gWrap.appendChild(title);
    }
    grp.items.forEach((item) => gWrap.appendChild(renderItem(item)));
    popover.appendChild(gWrap);
  });

  popover.classList.remove('hidden');
  trigger.setAttribute('aria-expanded', 'true');
  trigger.classList.add('is-open');
  activeMenu = { trigger, minWidth };
  positionPopover(trigger, popover, minWidth);

  const selectedEl = popover.querySelector('.custom-select-opt.is-selected');
  if (selectedEl) {
    selectedEl.scrollIntoView({ block: 'nearest' });
  }
}

export function createCustomSelectTrigger({ className = '', label = '', title = '', ariaLabel = '' } = {}) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = `custom-select-trigger ${className}`.trim();
  btn.setAttribute('aria-haspopup', 'listbox');
  btn.setAttribute('aria-expanded', 'false');
  if (title) btn.title = title;
  if (ariaLabel) btn.setAttribute('aria-label', ariaLabel);

  const txt = document.createElement('span');
  txt.className = 'custom-select-trigger-text';
  txt.textContent = label;

  const chev = document.createElement('span');
  chev.className = 'qi custom-select-trigger-chevron';
  chev.innerHTML = qingIconSvg('chevron-down-s');

  btn.append(txt, chev);
  return { button: btn, textEl: txt };
}

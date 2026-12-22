/* ============================================================
 * 场景走动人物随机性配置与编队规划模块（src/agentRandom.js）
 * - 管理高矮、胖瘦、男女、老幼、几人结伴等随机选项与预设方案
 * - 提供 localStorage 持久化读写与可测试的编队生成纯函数
 * ==========================================================*/

export const AGENT_PREFS_STORAGE_KEY = 'glb_studio_agent_prefs_v1';

export const AGENT_GROUP_OPTIONS = [
  { key: 'none',   label: '各自独行' },
  { key: 'pair',   label: '两人结伴' },
  { key: 'trio',   label: '三人同行' },
  { key: 'quad',   label: '四人小队' },
  { key: 'random', label: '随机结伴（1–4人）' },
];

export const AGENT_RANDOM_PRESETS = [
  {
    key: 'uniform',
    label: '整齐标准',
    config: { randHeight: false, randBuild: false, randGender: false, randAge: false, groupMode: 'none' },
  },
  {
    key: 'office',
    label: '职场通勤',
    config: { randHeight: true, randBuild: true, randGender: true, randAge: false, groupMode: 'pair' },
  },
  {
    key: 'street',
    label: '街头百态',
    config: { randHeight: true, randBuild: true, randGender: true, randAge: true, groupMode: 'random' },
  },
  {
    key: 'family',
    label: '亲子漫步',
    config: { randHeight: true, randBuild: true, randGender: true, randAge: true, groupMode: 'trio' },
  },
  {
    key: 'exhibition',
    label: '展馆观展',
    config: { randHeight: true, randBuild: false, randGender: true, randAge: true, groupMode: 'pair' },
  },
  {
    key: 'squad',
    label: '结伴出游',
    config: { randHeight: true, randBuild: true, randGender: true, randAge: false, groupMode: 'quad' },
  },
];

export const DEFAULT_AGENT_PREFS = {
  style: 'default',
  preset: 'street',
  randHeight: true,
  randBuild: true,
  randGender: true,
  randAge: true,
  groupMode: 'random',
};

const VALID_STYLES = new Set(['default', 'mannequin', 'robot', 'doll']);
const VALID_GROUP_MODES = new Set(AGENT_GROUP_OPTIONS.map((o) => o.key));

export function detectMatchingPreset(prefs) {
  for (const p of AGENT_RANDOM_PRESETS) {
    const c = p.config;
    if (
      Boolean(prefs.randHeight) === c.randHeight
      && Boolean(prefs.randBuild) === c.randBuild
      && Boolean(prefs.randGender) === c.randGender
      && Boolean(prefs.randAge) === c.randAge
      && prefs.groupMode === c.groupMode
    ) {
      return p.key;
    }
  }
  return 'custom';
}

export function normalizeAgentPrefs(raw = {}) {
  const style = VALID_STYLES.has(raw?.style) ? raw.style : DEFAULT_AGENT_PREFS.style;
  const groupMode = VALID_GROUP_MODES.has(raw?.groupMode) ? raw.groupMode : DEFAULT_AGENT_PREFS.groupMode;
  const base = {
    style,
    randHeight: typeof raw?.randHeight === 'boolean' ? raw.randHeight : DEFAULT_AGENT_PREFS.randHeight,
    randBuild: typeof raw?.randBuild === 'boolean' ? raw.randBuild : DEFAULT_AGENT_PREFS.randBuild,
    randGender: typeof raw?.randGender === 'boolean' ? raw.randGender : DEFAULT_AGENT_PREFS.randGender,
    randAge: typeof raw?.randAge === 'boolean' ? raw.randAge : DEFAULT_AGENT_PREFS.randAge,
    groupMode,
  };
  return {
    ...base,
    preset: detectMatchingPreset(base),
  };
}

export function applyAgentPreset(presetKey, currentPrefs = DEFAULT_AGENT_PREFS) {
  const hit = AGENT_RANDOM_PRESETS.find((p) => p.key === presetKey);
  if (!hit) return normalizeAgentPrefs(currentPrefs);
  return normalizeAgentPrefs({
    ...currentPrefs,
    ...hit.config,
  });
}

export function loadAgentPrefs() {
  try {
    const raw = localStorage.getItem(AGENT_PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_AGENT_PREFS };
    const parsed = JSON.parse(raw);
    return normalizeAgentPrefs(parsed);
  } catch {
    return { ...DEFAULT_AGENT_PREFS };
  }
}

export function saveAgentPrefs(prefs) {
  try {
    localStorage.setItem(AGENT_PREFS_STORAGE_KEY, JSON.stringify(normalizeAgentPrefs(prefs)));
  } catch {
    // 忽略存储受限场景
  }
}

export function roleLabelZh(role) {
  if (role === 'female') return '女性';
  if (role === 'child') return '儿童';
  if (role === 'elder') return '长者';
  return '男性';
}

function pickWeighted(items, rng) {
  let sum = 0;
  for (const it of items) sum += it.w;
  let r = rng() * sum;
  for (const it of items) {
    r -= it.w;
    if (r <= 0) return it.v;
  }
  return items[items.length - 1].v;
}

/**
 * 按人数与结伴策略将 n 个角色划分为编组（返回每组人数数组）
 */
export function buildCompanionGroupSizes(n, groupMode = 'none', rng = Math.random) {
  const count = Math.max(0, n | 0);
  if (!count) return [];
  if (groupMode === 'none') return Array(count).fill(1);
  if (groupMode === 'pair' || groupMode === 'trio' || groupMode === 'quad') {
    const fixed = groupMode === 'pair' ? 2 : (groupMode === 'trio' ? 3 : 4);
    const out = [];
    let rem = count;
    while (rem > 0) {
      const sz = Math.min(fixed, rem);
      out.push(sz);
      rem -= sz;
    }
    return out;
  }
  // random: 混合 1–4 人结伴
  const out = [];
  let rem = count;
  while (rem > 0) {
    let sz = pickWeighted([
      { v: 1, w: 28 },
      { v: 2, w: 38 },
      { v: 3, w: 22 },
      { v: 4, w: 12 },
    ], rng);
    sz = Math.min(sz, rem);
    out.push(sz);
    rem -= sz;
  }
  return out;
}

/**
 * 根据当前走动人数解析实际生效的结伴模式（不破坏用户保存的原始偏好）
 */
export function getEffectiveGroupMode(groupMode = 'none', count = 0) {
  const n = Math.max(0, count | 0);
  if (n <= 1 || groupMode === 'none') return 'none';
  if (groupMode === 'pair') return n >= 2 ? 'pair' : 'none';
  if (groupMode === 'trio') return n >= 3 ? 'trio' : (n >= 2 ? 'pair' : 'none');
  if (groupMode === 'quad') return n >= 4 ? 'quad' : (n === 3 ? 'trio' : (n >= 2 ? 'pair' : 'none'));
  return 'random';
}

/**
 * 生成左侧面板的精简实时配置摘要（反映当前人数下实际生效的分组与属性）
 */
export function formatAgentPlanSummary(count = 0, prefs = DEFAULT_AGENT_PREFS) {
  const n = Math.max(0, count | 0);
  if (n === 0) return '当前未显示走动人物（可拖动人数滑块或勾选开启）';
  const cfg = normalizeAgentPrefs(prefs);
  const effMode = getEffectiveGroupMode(cfg.groupMode, n);
  let groupText = '各自独行';
  if (effMode === 'pair') {
    groupText = n % 2 === 0 ? `两人结伴（${n / 2} 组）` : `两人结伴（${Math.floor(n / 2)} 组 + 1 独行）`;
  } else if (effMode === 'trio') {
    const full = Math.floor(n / 3);
    const rem = n % 3;
    groupText = rem === 0 ? `三人同行（${full} 组）` : `三人同行（${full} 组 + ${rem} 人）`;
  } else if (effMode === 'quad') {
    const full = Math.floor(n / 4);
    const rem = n % 4;
    groupText = rem === 0 ? `四人小队（${full} 组）` : `四人小队（${full} 组 + ${rem} 人）`;
  } else if (effMode === 'random') {
    groupText = `随机结伴（1–${Math.min(4, n)} 人）`;
  }
  const adjustedNote = (effMode !== cfg.groupMode && n > 0) ? '，已按人数自动适配' : '';
  const traits = [];
  if (cfg.randHeight) traits.push('高矮');
  if (cfg.randBuild) traits.push('胖瘦');
  if (cfg.randGender) traits.push('男女');
  if (cfg.randAge) traits.push('老幼');
  const traitText = traits.length ? traits.join('/') + '随机' : '标准统一外观';
  return `当前 ${n} 人：${groupText}${adjustedNote} · ${traitText}`;
}

/**
 * 生成 n 名场景走动人物的属性与结伴编队计划
 */
export function planAgentRoster(n, prefs = DEFAULT_AGENT_PREFS, rng = Math.random) {
  const cfg = normalizeAgentPrefs(prefs);
  const effMode = getEffectiveGroupMode(cfg.groupMode, n);
  const sizes = buildCompanionGroupSizes(n, effMode, rng);
  const roster = [];
  let idx = 0;

  sizes.forEach((groupSize, groupIdx) => {
    const isGrouped = groupSize > 1;
    for (let memberIdx = 0; memberIdx < groupSize; memberIdx++) {
      let role = 'male';
      if (cfg.randAge && cfg.randGender) {
        role = pickWeighted([
          { v: 'male',   w: 32 },
          { v: 'female', w: 32 },
          { v: 'child',  w: 18 },
          { v: 'elder',  w: 18 },
        ], rng);
      } else if (cfg.randAge) {
        role = pickWeighted([
          { v: 'male',   w: 52 },
          { v: 'child',  w: 24 },
          { v: 'elder',  w: 24 },
        ], rng);
      } else if (cfg.randGender) {
        role = rng() < 0.5 ? 'male' : 'female';
      }

      const height = cfg.randHeight
        ? pickWeighted([{ v: 'short', w: 26 }, { v: 'standard', w: 46 }, { v: 'tall', w: 28 }], rng)
        : 'standard';

      const build = cfg.randBuild
        ? pickWeighted([{ v: 'slim', w: 28 }, { v: 'standard', w: 46 }, { v: 'heavy', w: 26 }], rng)
        : 'standard';

      const heightJitter = cfg.randHeight ? (0.96 + rng() * 0.08) : 1.0;

      roster.push({
        index: idx,
        groupId: isGrouped ? groupIdx : -1,
        groupSize,
        memberIdx,
        isLeader: memberIdx === 0,
        role,
        height,
        build,
        heightJitter,
      });
      idx += 1;
    }
  });

  // 亲子/结伴场景下，若组内全是儿童且开启了老幼随机，把领队改为成人更符合常识
  if (cfg.randAge) {
    const byGroup = new Map();
    for (const r of roster) {
      if (r.groupId < 0) continue;
      if (!byGroup.has(r.groupId)) byGroup.set(r.groupId, []);
      byGroup.get(r.groupId).push(r);
    }
    for (const members of byGroup.values()) {
      if (members.length > 1 && members.every((m) => m.role === 'child')) {
        members[0].role = cfg.randGender && rng() < 0.5 ? 'female' : 'male';
      }
    }
  }

  return roster;
}

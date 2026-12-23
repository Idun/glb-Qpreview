import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// 可用的 Google AI Studio 模型列表（后续可在此统一扩展）
export const AI_STORYBOARD_MODELS = [
  {
    id: 'gemini-helium',
    label: 'Gemini Helium',
    tag: '推荐',
    desc: '均衡快速，支持图文与文档多模态分镜分析',
  },
  {
    id: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen',
    tag: '推理',
    desc: '适合复杂剧情拆解、连续镜头调度与长文本',
  },
  {
    id: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash Lite',
    tag: '轻量',
    desc: '极速响应，适合快速润色与简短分镜建议',
  },
];

const MODEL_ID_SET = new Set(AI_STORYBOARD_MODELS.map((m) => m.id));

const DEFAULT_SYSTEM_INSTRUCTION = `你是 GLB Studio 工作台内置的「AI 分镜」助手，专注于 3D 场景预演、影视分镜脚本策划、景别与焦段建议、运镜设计与画面构图分析。
请遵循以下原则：
1. 默认使用清晰、自然的简体中文回复，结构利落，避免无意义的装饰表情符号和空泛套话。
2. 输出分镜方案时，尽量给出可直接落地的镜号、景别（远景/全景/中景/近景/特写/过肩/俯拍/荷兰角等）、建议焦段（如 24mm/35mm/50mm/85mm）、运镜方式（推/拉/摇/移/跟/环绕/固定等）、预计时长与画面调度要点。
3. 当用户上传图片、场景截帧或文档时，认真结合素材里的构图、光影、人物站位、空间关系与文本细节进行具体分析。
4. 若当前对话附带了 3D 场景上下文（模型名、焦段、画幅、现有分镜列表等），请紧扣场景现状给出连贯建议。`;

let cachedSkillsText = null;
let cachedSkillNames = [];
let lastSkillsMtime = 0;

function loadProjectSkills() {
  const skillsRoot = path.resolve(__dirname, '.agents', 'skills');
  try {
    if (!fs.existsSync(skillsRoot)) {
      cachedSkillsText = '';
      cachedSkillNames = [];
      return { text: '', names: [] };
    }
    const entries = fs.readdirSync(skillsRoot, { withFileTypes: true });
    let maxMtime = 0;
    const skillFiles = [];

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const skillFile = path.join(skillsRoot, entry.name, 'SKILL.md');
      if (fs.existsSync(skillFile)) {
        const stat = fs.statSync(skillFile);
        if (stat.mtimeMs > maxMtime) maxMtime = stat.mtimeMs;
        skillFiles.push({ name: entry.name, filePath: skillFile });
      }
    }

    if (cachedSkillsText !== null && maxMtime <= lastSkillsMtime) {
      return { text: cachedSkillsText, names: cachedSkillNames };
    }

    const sections = [];
    const names = [];
    for (const sf of skillFiles) {
      const raw = fs.readFileSync(sf.filePath, 'utf-8').trim();
      if (!raw) continue;
      names.push(sf.name);
      sections.push(`\n\n【已加载项目技能：${sf.name}】\n${raw}`);
    }
    cachedSkillsText = sections.join('\n');
    cachedSkillNames = names;
    lastSkillsMtime = maxMtime;
    return { text: cachedSkillsText, names: cachedSkillNames };
  } catch (err) {
    console.warn('[glb-studio] loadProjectSkills error:', err?.message || err);
    return { text: cachedSkillsText || '', names: cachedSkillNames || [] };
  }
}

let cachedClient = null;
let cachedApiKey = '';

function getGeminiClient() {
  const apiKey = String(process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    return null;
  }
  if (cachedClient && cachedApiKey === apiKey) {
    return cachedClient;
  }
  cachedApiKey = apiKey;
  cachedClient = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  return cachedClient;
}

function classifyGeminiError(err) {
  const status = Number(err?.status || err?.statusCode || err?.code || 0);
  const rawMessage = String(err?.message || err || '未知错误');
  const lower = rawMessage.toLowerCase();

  if (
    status === 403
    || lower.includes('permission_denied')
    || lower.includes('api_key_invalid')
    || lower.includes('api key not valid')
  ) {
    return {
      status: status || 403,
      code: 'KEY_INVALID',
      message: 'API 密钥无效或权限不足，请在「Settings > Secrets」面板检查并重新配置 GEMINI_API_KEY。',
    };
  }
  if (status === 429 || lower.includes('resource_exhausted') || lower.includes('quota')) {
    return {
      status: 429,
      code: 'RATE_LIMIT',
      message: '当前调用配额已用尽或频率过高，请稍后重试，或在「Settings > Secrets」面板切换已启用计费的密钥。',
    };
  }
  if (status === 404 || lower.includes('not_found')) {
    return {
      status: 404,
      code: 'MODEL_NOT_FOUND',
      message: '所选模型暂不可用，请切换至其他模型后重试。',
    };
  }
  return {
    status: status >= 400 && status < 600 ? status : 500,
    code: 'UPSTREAM_ERROR',
    message: `调用 Google AI Studio 接口失败：${rawMessage}`,
  };
}

function buildContextBlock(sceneContext) {
  if (!sceneContext || typeof sceneContext !== 'object') return '';
  const lines = [];
  if (sceneContext.modelName) lines.push(`- 当前模型：${sceneContext.modelName}`);
  if (sceneContext.lensAspect) lines.push(`- 镜头画幅：${sceneContext.lensAspect}`);
  if (sceneContext.focal) lines.push(`- 当前焦段：${sceneContext.focal}mm`);
  if (sceneContext.camMode) lines.push(`- 相机模式：${sceneContext.camMode === 'orbit' ? '轨道模式' : '穿透漫游'}`);
  if (sceneContext.selectedObjectDetails && sceneContext.selectedObjectDetails.label) {
    const d = sceneContext.selectedObjectDetails;
    const fmt = (v) => (Array.isArray(v) && v.length >= 3 ? `(${v.map((n) => Number(n || 0).toFixed(2)).join(', ')})` : '');
    const extra = [
      d.isProp ? '人物模型' : d.isPolyfork ? '素材模型' : d.isAgent ? '走动人物' : '场景物体',
      d.center ? `中心 ${fmt(d.center)}` : '',
      d.size ? `尺寸 ${fmt(d.size)}` : '',
    ].filter(Boolean).join(' · ');
    lines.push(`- 当前选中物体：${d.label}${extra ? ` [${extra}]` : ''}`);
  } else if (sceneContext.selectedObjectLabel) {
    lines.push(`- 当前选中物体：${sceneContext.selectedObjectLabel}`);
  }
  if (Array.isArray(sceneContext.referencedObjects) && sceneContext.referencedObjects.length > 0) {
    lines.push('- 用户明确引用的目标物体（请优先围绕这些物体完成指定的构图、景别、分镜或动画任务）：');
    sceneContext.referencedObjects.slice(0, 8).forEach((r, idx) => {
      const fmt = (v) => (Array.isArray(v) && v.length >= 3 ? `(${v.map((n) => Number(n || 0).toFixed(2)).join(', ')})` : '');
      const parts = [
        `${idx + 1}. ${r.label || r.rawName || '未命名物体'}`,
        r.isProp ? '人物模型' : r.isPolyfork ? '素材模型' : r.isAgent ? '走动人物' : '场景物体',
        r.rawName && r.rawName !== r.label ? `节点=${r.rawName}` : '',
        r.center ? `中心=${fmt(r.center)}` : '',
        r.position ? `原点=${fmt(r.position)}` : '',
        r.size ? `尺寸=${fmt(r.size)}` : '',
      ].filter(Boolean);
      lines.push(`  - ${parts.join(' | ')}`);
    });
  }
  if (Number.isFinite(sceneContext.propCount) && sceneContext.propCount > 0) {
    lines.push(`- 已摆放单人模型数量：${sceneContext.propCount}`);
  }
  if (Number.isFinite(sceneContext.shotCount)) {
    lines.push(`- 已记录分镜数：${sceneContext.shotCount} 镜`);
  }
  if (Array.isArray(sceneContext.shotsSummary) && sceneContext.shotsSummary.length > 0) {
    lines.push('- 现有分镜摘要：');
    sceneContext.shotsSummary.slice(0, 16).forEach((s) => {
      const noteText = s.notes || s.description || '';
      const parts = [
        s.indexLabel || '',
        s.shotSize ? `[${s.shotSize}]` : '',
        s.focal ? `${s.focal}mm` : '',
        s.cameraMove ? `运镜:${s.cameraMove}` : '',
        s.duration || '',
        s.title || '',
        noteText ? `(${String(noteText).slice(0, 80)})` : '',
      ].filter(Boolean);
      if (parts.length) lines.push(`  * ${parts.join(' ')}`);
    });
  }
  if (!lines.length) return '';
  return `\n\n【当前 GLB Studio 场景上下文】\n${lines.join('\n')}`;
}

function normalizeAttachmentsToContentBlocks(attachments, { includeBinary = true } = {}) {
  if (!Array.isArray(attachments) || !attachments.length) return [];
  const blocks = [];

  for (const att of attachments) {
    if (!att || typeof att !== 'object') continue;
    const name = String(att.name || '未命名文件').slice(0, 120);
    const mimeType = String(att.mimeType || 'application/octet-stream').toLowerCase();
    const kind = String(att.kind || '');

    if (kind === 'text' && typeof att.textContent === 'string') {
      const trimmed = att.textContent.slice(0, 60000);
      blocks.push({
        type: 'text',
        text: `【附件文本：${name}】\n${trimmed}`,
      });
      continue;
    }

    if (!includeBinary || !att.dataBase64) {
      blocks.push({
        type: 'text',
        text: `【历史附件：${name}（${mimeType}）】`,
      });
      continue;
    }

    const cleanBase64 = String(att.dataBase64).replace(/^data:[^;]+;base64,/, '').trim();
    if (!cleanBase64) continue;

    if (mimeType.startsWith('image/')) {
      blocks.push({
        type: 'image',
        mime_type: mimeType === 'image/jpg' ? 'image/jpeg' : mimeType,
        data: cleanBase64,
      });
    } else if (mimeType === 'application/pdf') {
      blocks.push({
        type: 'document',
        mime_type: 'application/pdf',
        data: cleanBase64,
      });
    } else if (mimeType.startsWith('audio/')) {
      blocks.push({
        type: 'audio',
        mime_type: mimeType,
        data: cleanBase64,
      });
    } else if (mimeType.startsWith('video/')) {
      blocks.push({
        type: 'video',
        mime_type: mimeType,
        data: cleanBase64,
      });
    } else {
      blocks.push({
        type: 'text',
        text: `【无法直接内联解析的二进制文件：${name}（${mimeType}），请提示用户转为文本或 PDF】`,
      });
    }
  }

  return blocks;
}

function formatReferencedObjectsNote(refs) {
  if (!Array.isArray(refs) || !refs.length) return '';
  const fmt = (v) => (Array.isArray(v) && v.length >= 3 ? `(${v.map((n) => Number(n || 0).toFixed(2)).join(', ')})` : '');
  const lines = refs.slice(0, 12).map((r) => {
    const parts = [`名称=${r.label || r.rawName || '未命名物体'}`];
    if (r.rawName && r.rawName !== r.label) parts.push(`节点=${r.rawName}`);
    parts.push(`类型=${r.isProp ? '人物模型' : r.isPolyfork ? '素材模型' : r.isAgent ? '走动人物' : '场景物体'}`);
    if (typeof r.meshIndex === 'number' && r.meshIndex >= 0) parts.push(`meshIndex=${r.meshIndex}`);
    if (r.center) parts.push(`中心=${fmt(r.center)}`);
    if (r.position) parts.push(`原点=${fmt(r.position)}`);
    if (r.size) parts.push(`尺寸=${fmt(r.size)}`);
    return `- ${parts.join(' | ')}`;
  });
  return `[后端附带的引用物体空间信息（仅用于精准理解用户提到的 @名称）]\n${lines.join('\n')}`;
}

function buildInteractionInput(messages) {
  const validMessages = (Array.isArray(messages) ? messages : [])
    .filter((m) => m && (m.role === 'user' || m.role === 'model'));

  // 仅保留最近 16 条对话，控制上下文体积；二进制附件仅在最新一条用户消息中完整传输，更早轮次保留说明文本
  const recent = validMessages.slice(-16);
  const lastUserIdx = (() => {
    for (let i = recent.length - 1; i >= 0; i -= 1) {
      if (recent[i].role === 'user') return i;
    }
    return -1;
  })();

  const steps = [];
  for (let i = 0; i < recent.length; i += 1) {
    const msg = recent[i];
    const text = String(msg.text || '').trim();
    if (msg.role === 'user') {
      const content = [];
      const includeBinary = i >= lastUserIdx - 1;
      const attBlocks = normalizeAttachmentsToContentBlocks(msg.attachments, { includeBinary });
      content.push(...attBlocks);
      const refNote = formatReferencedObjectsNote(msg.referencedObjects);
      if (refNote) {
        content.push({ type: 'text', text: refNote });
      }
      if (text) {
        content.push({ type: 'text', text });
      } else if (attBlocks.length > 0) {
        content.push({ type: 'text', text: '请分析以上附件内容，并给出分镜方面的专业建议。' });
      }
      if (content.length > 0) {
        steps.push({ type: 'user_input', content });
      }
    } else if (msg.role === 'model' && text) {
      steps.push({ type: 'model_output', content: [{ type: 'text', text }] });
    }
  }

  // 如果只有一轮单条消息且直接是纯文本，也可以兼容传 steps
  return steps;
}

function writeSse(res, payload) {
  if (res.writableEnded || res.destroyed) return;
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

function isContinuationError(err) {
  const status = Number(err?.status || err?.statusCode || err?.code || 0);
  const msg = String(err?.message || '').toLowerCase();
  if (status === 404 || status === 400) {
    if (
      msg.includes('previous_interaction')
      || msg.includes('interaction')
      || msg.includes('not_found')
      || msg.includes('not found')
      || msg.includes('expired')
      || msg.includes('invalid')
    ) {
      return true;
    }
  }
  return false;
}

function buildSingleTurnInput(messages, { skillText = '', sceneContextBlock = '' } = {}) {
  const validMessages = (Array.isArray(messages) ? messages : [])
    .filter((m) => m && m.role === 'user');
  const latest = validMessages[validMessages.length - 1];
  if (!latest) return [];

  const content = [];
  if (skillText) {
    content.push({
      type: 'text',
      text: `【项目技能上下文（仅本对话首轮加载一次，后续轮次请直接记忆沿用，无需重复读取）】\n${skillText}`,
    });
  }
  if (sceneContextBlock) {
    content.push({ type: 'text', text: sceneContextBlock.trim() });
  }
  const attBlocks = normalizeAttachmentsToContentBlocks(latest.attachments, { includeBinary: true });
  content.push(...attBlocks);
  const refNote = formatReferencedObjectsNote(latest.referencedObjects);
  if (refNote) {
    content.push({ type: 'text', text: refNote });
  }
  const text = String(latest.text || '').trim();
  if (text) {
    content.push({ type: 'text', text });
  } else if (attBlocks.length > 0) {
    content.push({ type: 'text', text: '请分析以上附件内容，并给出分镜方面的专业建议。' });
  }
  return content.length > 0 ? [{ type: 'user_input', content }] : [];
}

function injectSkillIntoHistoryInput(inputSteps, skillText, sceneContextBlock) {
  if (!Array.isArray(inputSteps) || !inputSteps.length) return [];
  const cloned = inputSteps.map((step) => ({
    ...step,
    content: Array.isArray(step.content) ? [...step.content] : [],
  }));
  const firstUser = cloned.find((s) => s.type === 'user_input');
  if (firstUser && skillText) {
    firstUser.content.unshift({
      type: 'text',
      text: `【项目技能上下文（仅本对话首轮加载一次，后续轮次请直接记忆沿用，无需重复读取）】\n${skillText}`,
    });
  }
  const lastUser = [...cloned].reverse().find((s) => s.type === 'user_input');
  if (lastUser && sceneContextBlock) {
    lastUser.content.unshift({
      type: 'text',
      text: sceneContextBlock.trim(),
    });
  }
  return cloned;
}

function isBlockedMetadataHost(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (host === 'metadata.google.internal' || host === 'metadata.internal') return true;
  if (host.startsWith('169.254.') || host.startsWith('::ffff:169.254.')) return true;
  return false;
}

function normalizeGatewayBaseUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return { ok: false, error: '请填写网关接口地址 (Base URL)。' };
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: '网关接口地址格式无效，请填写完整 http:// 或 https:// 地址。' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, error: '仅支持 http:// 或 https:// 协议的网关地址。' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: '接口地址请勿包含用户名或密码凭据。' };
  }
  if (isBlockedMetadataHost(parsed.hostname)) {
    return { ok: false, error: '该接口地址不允许访问，请填写合法的模型服务地址。' };
  }
  let clean = parsed.toString().replace(/\/+$/, '');
  clean = clean.replace(/\/chat\/completions$/i, '').replace(/\/models$/i, '');
  return { ok: true, baseUrl: clean };
}

function extractClientGatewayKey(req) {
  const raw = req?.get?.('x-gateway-api-key');
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/[\r\n]/.test(trimmed) || trimmed.length > 512) return '';
  return trimmed.replace(/^Bearer\s+/i, '').trim();
}

function buildGatewayHeaders(authMode, req) {
  const headers = { 'Content-Type': 'application/json' };
  const clientKey = extractClientGatewayKey(req);

  if (clientKey) {
    headers.Authorization = `Bearer ${clientKey}`;
    return { ok: true, headers };
  }

  if (authMode === 'env_bearer') {
    const gwKey = String(process.env.GATEWAY_API_KEY || '').trim();
    if (!gwKey) {
      return {
        ok: false,
        error: '已选择服务端环境变量 Bearer 鉴权，但未检测到 GATEWAY_API_KEY。请在「Settings > Secrets」或运行环境配置，或改为在卡片中填入 API Key。',
      };
    }
    headers.Authorization = `Bearer ${gwKey}`;
    return { ok: true, headers };
  }

  if (authMode === 'card_key') {
    return {
      ok: false,
      error: '当前 API 卡片未填入 API Key（密钥仅保存在内存，刷新页面后需重新填写）。请点击卡片「编辑」输入密钥后再试。',
    };
  }

  return { ok: true, headers };
}

function buildOpenAiMessages(messages, { systemInstruction = '', skillText = '', sceneContextBlock = '' } = {}) {
  const out = [];
  const systemParts = [systemInstruction];
  if (skillText) {
    systemParts.push(`【项目技能上下文（仅注入一次）】\n${skillText}`);
  }
  out.push({ role: 'system', content: systemParts.filter(Boolean).join('\n\n') });

  const valid = (Array.isArray(messages) ? messages : [])
    .filter((m) => m && (m.role === 'user' || m.role === 'model'));
  const recent = valid.slice(-16);
  const lastUserIdx = (() => {
    for (let i = recent.length - 1; i >= 0; i -= 1) {
      if (recent[i].role === 'user') return i;
    }
    return -1;
  })();

  for (let i = 0; i < recent.length; i += 1) {
    const msg = recent[i];
    const role = msg.role === 'model' ? 'assistant' : 'user';
    if (role === 'assistant') {
      const txt = String(msg.text || '').trim();
      if (txt) out.push({ role: 'assistant', content: txt });
      continue;
    }

    const parts = [];
    if (i === lastUserIdx && sceneContextBlock) {
      parts.push({ type: 'text', text: sceneContextBlock.trim() });
    }
    const refNote = formatReferencedObjectsNote(msg.referencedObjects);
    if (refNote) {
      parts.push({ type: 'text', text: refNote });
    }

    const includeBinary = i >= lastUserIdx - 1;
    const atts = Array.isArray(msg.attachments) ? msg.attachments : [];
    for (const att of atts) {
      if (!att || typeof att !== 'object') continue;
      const name = String(att.name || '未命名文件').slice(0, 120);
      const mime = String(att.mimeType || 'application/octet-stream').toLowerCase();
      if (att.kind === 'text' && typeof att.textContent === 'string') {
        parts.push({ type: 'text', text: `【附件文本：${name}】\n${att.textContent.slice(0, 60000)}` });
      } else if (includeBinary && mime.startsWith('image/') && att.dataBase64) {
        const cleanB64 = String(att.dataBase64).replace(/^data:[^;]+;base64,/, '').trim();
        if (cleanB64) {
          parts.push({
            type: 'image_url',
            image_url: { url: `data:${mime === 'image/jpg' ? 'image/jpeg' : mime};base64,${cleanB64}` },
          });
        }
      } else {
        parts.push({ type: 'text', text: `【附件：${name}（${mime}）】` });
      }
    }

    const text = String(msg.text || '').trim();
    if (text) {
      parts.push({ type: 'text', text });
    } else if (parts.length > 0) {
      parts.push({ type: 'text', text: '请分析以上附件内容，并给出分镜方面的专业建议。' });
    }

    if (!parts.length) continue;
    const onlyText = parts.every((p) => p.type === 'text');
    out.push({
      role: 'user',
      content: onlyText ? parts.map((p) => p.text).join('\n\n') : parts,
    });
  }
  return out;
}

function registerApiRoutes(app) {
  app.use('/api', express.json({ limit: '36mb' }));

  app.get('/api/ai-storyboard/models', (_req, res) => {
    const skills = loadProjectSkills();
    res.json({
      models: AI_STORYBOARD_MODELS,
      defaultModel: AI_STORYBOARD_MODELS[0].id,
      configured: Boolean(String(process.env.GEMINI_API_KEY || '').trim()),
      gatewayKeyConfigured: Boolean(String(process.env.GATEWAY_API_KEY || '').trim()),
      skills: skills.names,
    });
  });

  app.post('/api/ai-storyboard/gateway/test', async (req, res) => {
    const { baseUrl, authMode = 'none', timeoutSec = 15 } = req.body || {};
    const urlRes = normalizeGatewayBaseUrl(baseUrl);
    if (!urlRes.ok) {
      res.status(400).json({ ok: false, error: urlRes.error });
      return;
    }
    const headerRes = buildGatewayHeaders(authMode, req);
    if (!headerRes.ok) {
      res.status(400).json({ ok: false, error: headerRes.error });
      return;
    }

    const timeoutMs = Math.max(3000, Math.min(60000, (Number(timeoutSec) || 15) * 1000));
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    const t0 = Date.now();
    try {
      const upstream = await fetch(`${urlRes.baseUrl}/models`, {
        method: 'GET',
        headers: headerRes.headers,
        signal: ctrl.signal,
      });
      const latencyMs = Date.now() - t0;
      const rawText = await upstream.text().catch(() => '');
      let json = null;
      try {
        json = JSON.parse(rawText);
      } catch {
        json = null;
      }
      if (!upstream.ok) {
        res.status(upstream.status).json({
          ok: false,
          status: upstream.status,
          latencyMs,
          error: json?.error?.message || `网关返回 HTTP ${upstream.status}`,
        });
        return;
      }
      const list = Array.isArray(json?.data)
        ? json.data.map((item) => item?.id).filter((id) => typeof id === 'string' && id.trim())
        : (Array.isArray(json?.models)
          ? json.models.map((item) => (typeof item === 'string' ? item : (item?.name || item?.id))).filter(Boolean)
          : []);
      res.json({
        ok: true,
        status: upstream.status,
        latencyMs,
        models: [...new Set(list)].slice(0, 60),
      });
    } catch (err) {
      const msg = err?.name === 'AbortError'
        ? '连接网关超时，请检查本地或第三方服务是否已启动。'
        : `无法连接网关：${err?.message || '网络错误'}`;
      res.status(502).json({ ok: false, error: msg });
    } finally {
      clearTimeout(timer);
    }
  });

  app.post('/api/ai-storyboard/chat', async (req, res) => {
    const {
      provider = 'gemini',
      model: requestedModel,
      gatewayConfig,
      messages,
      sceneContext,
      customSystemPrompt,
      previousInteractionId,
      skillInjected,
    } = req.body || {};

    const baseSystemInstruction = String(customSystemPrompt || '').trim() || DEFAULT_SYSTEM_INSTRUCTION;
    const sceneContextBlock = buildContextBlock(sceneContext);

    if (provider === 'gateway') {
      const gwCfg = gatewayConfig && typeof gatewayConfig === 'object' ? gatewayConfig : {};
      const urlRes = normalizeGatewayBaseUrl(gwCfg.baseUrl);
      if (!urlRes.ok) {
        res.status(400).json({ code: 'GATEWAY_BAD_URL', error: urlRes.error });
        return;
      }
      const gwModelId = String(gwCfg.modelId || '').trim();
      if (!gwModelId) {
        res.status(400).json({ code: 'GATEWAY_NO_MODEL', error: '请先在「模型与环境设置」填写网关模型名称 (Model ID)。' });
        return;
      }
      const headerRes = buildGatewayHeaders(gwCfg.authMode, req);
      if (!headerRes.ok) {
        res.status(400).json({ code: 'GATEWAY_NO_KEY', error: headerRes.error });
        return;
      }

      const skills = loadProjectSkills();
      const openAiMessages = buildOpenAiMessages(messages, {
        systemInstruction: baseSystemInstruction,
        skillText: skills.text,
        sceneContextBlock,
      });
      if (openAiMessages.length <= 1) {
        res.status(400).json({ code: 'EMPTY_INPUT', error: '请至少输入文字或附加一个图片/文件后再发送。' });
        return;
      }

      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      if (typeof res.flushHeaders === 'function') res.flushHeaders();

      let clientAborted = false;
      const upstreamCtrl = new AbortController();
      const timeoutMs = Math.max(10000, Math.min(300000, (Number(gwCfg.timeoutSec) || 60) * 1000));
      const timer = setTimeout(() => upstreamCtrl.abort(), timeoutMs);
      res.on('close', () => {
        if (!res.writableEnded) {
          clientAborted = true;
          upstreamCtrl.abort();
        }
      });

      const temp = Number.isFinite(Number(gwCfg.temperature))
        ? Math.max(0, Math.min(1.5, Number(gwCfg.temperature)))
        : 0.7;

      try {
        const upstream = await fetch(`${urlRes.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: headerRes.headers,
          body: JSON.stringify({
            model: gwModelId,
            messages: openAiMessages,
            stream: true,
            temperature: temp,
          }),
          signal: upstreamCtrl.signal,
        });

        if (!upstream.ok) {
          const errRaw = await upstream.text().catch(() => '');
          let errMsg = `网关调用失败（HTTP ${upstream.status}）`;
          try {
            const parsed = JSON.parse(errRaw);
            if (parsed?.error?.message) errMsg = parsed.error.message;
          } catch {
            if (errRaw) errMsg = `${errMsg}: ${errRaw.slice(0, 180)}`;
          }
          writeSse(res, { type: 'error', code: 'GATEWAY_HTTP_ERROR', error: errMsg });
          return;
        }

        const ctype = (upstream.headers.get('content-type') || '').toLowerCase();
        let emittedText = false;

        if (ctype.includes('application/json')) {
          const json = await upstream.json().catch(() => null);
          const msg = json?.choices?.[0]?.message;
          if (msg?.reasoning_content) {
            writeSse(res, { type: 'thought', text: String(msg.reasoning_content) });
          }
          if (msg?.content) {
            emittedText = true;
            writeSse(res, { type: 'delta', text: String(msg.content) });
          }
        } else if (upstream.body) {
          const reader = upstream.body.getReader();
          const decoder = new TextDecoder('utf-8');
          let buf = '';
          while (!clientAborted) {
            const { done, value } = await reader.read();
            if (done) break;
            buf += decoder.decode(value, { stream: true });
            const lines = buf.split(/\r?\n/);
            buf = lines.pop() || '';
            for (const rawLine of lines) {
              const line = rawLine.trim();
              if (!line.startsWith('data:')) continue;
              const payload = line.slice(5).trim();
              if (!payload || payload === '[DONE]') continue;
              let evt;
              try {
                evt = JSON.parse(payload);
              } catch {
                continue;
              }
              const delta = evt?.choices?.[0]?.delta;
              if (delta?.reasoning_content) {
                writeSse(res, { type: 'thought', text: String(delta.reasoning_content) });
              }
              if (typeof delta?.content === 'string' && delta.content) {
                emittedText = true;
                writeSse(res, { type: 'delta', text: delta.content });
              } else if (Array.isArray(delta?.content)) {
                const joined = delta.content
                  .map((part) => (typeof part === 'string' ? part : (part?.text || '')))
                  .join('');
                if (joined) {
                  emittedText = true;
                  writeSse(res, { type: 'delta', text: joined });
                }
              }
            }
          }
        }

        if (!clientAborted) {
          if (!emittedText) {
            writeSse(res, { type: 'delta', text: '网关已完成响应，但未返回文本内容。' });
          }
          writeSse(res, {
            type: 'done',
            model: `gw:${gwModelId}`,
            interactionId: '',
            skillInjected: false,
            mode: 'gateway',
          });
        }
      } catch (err) {
        if (!clientAborted) {
          const msg = err?.name === 'AbortError'
            ? '网关响应超时，请检查模型服务负载或调大超时时间。'
            : `网关请求异常：${err?.message || '连接失败'}`;
          writeSse(res, { type: 'error', code: 'GATEWAY_ERROR', error: msg });
        }
      } finally {
        clearTimeout(timer);
        if (!res.writableEnded) res.end();
      }
      return;
    }

    const ai = getGeminiClient();
    if (!ai) {
      res.status(500).json({
        code: 'MISSING_KEY',
        error: '服务端尚未检测到 GEMINI_API_KEY，请在「Settings > Secrets」面板配置后重试。',
      });
      return;
    }

    const model = MODEL_ID_SET.has(requestedModel) ? requestedModel : AI_STORYBOARD_MODELS[0].id;
    const prevId = typeof previousInteractionId === 'string' ? previousInteractionId.trim() : '';
    const canContinue = Boolean(prevId && skillInjected);

    const initialInput = canContinue
      ? buildSingleTurnInput(messages, { sceneContextBlock })
      : (() => {
        const skills = loadProjectSkills();
        const historyInput = buildInteractionInput(messages);
        return injectSkillIntoHistoryInput(historyInput, skills.text, sceneContextBlock);
      })();

    if (!initialInput.length) {
      res.status(400).json({
        code: 'EMPTY_INPUT',
        error: '请至少输入文字或附加一个图片/文件后再发送。',
      });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') {
      res.flushHeaders();
    }

    let clientAborted = false;
    res.on('close', () => {
      if (!res.writableEnded) {
        clientAborted = true;
      }
    });

    let emittedAnyDelta = false;

    const streamTurn = async ({ input, prevInteractionId: pId }) => {
      const reqPayload = {
        model,
        input,
        system_instruction: baseSystemInstruction,
        stream: true,
        store: true,
      };
      if (pId) {
        reqPayload.previous_interaction_id = pId;
      }
      const stream = await ai.interactions.create(reqPayload);

      let emittedText = false;
      let interactionId = '';

      for await (const event of stream) {
        if (clientAborted) break;
        if (!event || typeof event !== 'object') continue;

        if (!interactionId) {
          const idCandidate = event.interaction?.id || event.interaction_id || '';
          if (typeof idCandidate === 'string' && idCandidate.trim()) {
            interactionId = idCandidate.trim();
          }
        }

        if (event.event_type === 'step.delta' && event.delta) {
          if (event.delta.type === 'text' && event.delta.text) {
            emittedText = true;
            emittedAnyDelta = true;
            writeSse(res, { type: 'delta', text: event.delta.text });
          } else if (event.delta.type === 'thought_summary' && event.delta.content) {
            const parts = Array.isArray(event.delta.content) ? event.delta.content : [event.delta.content];
            const thoughtText = parts
              .filter((c) => c && c.type === 'text' && c.text)
              .map((c) => c.text)
              .join('');
            if (thoughtText) {
              writeSse(res, { type: 'thought', text: thoughtText });
            }
          } else if (event.delta.type === 'thought' && typeof event.delta.text === 'string' && event.delta.text) {
            writeSse(res, { type: 'thought', text: event.delta.text });
          }
        }
      }

      return { emittedText, interactionId };
    };

    try {
      let mode = canContinue ? 'continued' : 'anchored';
      let result;

      try {
        result = await streamTurn({
          input: initialInput,
          prevInteractionId: canContinue ? prevId : '',
        });
      } catch (err) {
        // 若云端记忆 ID 失效/过期，则在未输出文本前自动补载一次技能并重建会话上下文
        if (canContinue && !emittedAnyDelta && isContinuationError(err) && !clientAborted) {
          const skills = loadProjectSkills();
          const fallbackInput = injectSkillIntoHistoryInput(
            buildInteractionInput(messages),
            skills.text,
            sceneContextBlock,
          );
          if (!fallbackInput.length) throw err;
          mode = 'reanchored';
          result = await streamTurn({ input: fallbackInput, prevInteractionId: '' });
        } else {
          throw err;
        }
      }

      if (!clientAborted) {
        if (!result.emittedText) {
          writeSse(res, { type: 'delta', text: '模型已完成响应，但未返回文本内容。请尝试补充更具体的描述。' });
        }
        writeSse(res, {
          type: 'done',
          model,
          interactionId: result.interactionId || '',
          skillInjected: true,
          mode,
        });
      }
    } catch (err) {
      if (!clientAborted) {
        const info = classifyGeminiError(err);
        writeSse(res, { type: 'error', code: info.code, error: info.message });
      }
    } finally {
      if (!res.writableEnded) {
        res.end();
      }
    }
  });
}

async function startServer() {
  const app = express();
  registerApiRoutes(app);

  if (IS_PROD) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'custom',
    });
    app.use(vite.middlewares);

    app.use(async (req, res, next) => {
      if (req.method !== 'GET' || req.originalUrl.startsWith('/api')) {
        next();
        return;
      }
      try {
        const indexPath = path.resolve(__dirname, 'index.html');
        let html = fs.readFileSync(indexPath, 'utf-8');
        html = await vite.transformIndexHtml(req.originalUrl, html);
        res.status(200).set({ 'Content-Type': 'text/html; charset=utf-8' }).end(html);
      } catch (err) {
        vite.ssrFixStacktrace(err);
        next(err);
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[glb-studio] server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('[glb-studio] failed to start server:', err);
  process.exit(1);
});

// Usage details shown by the #usage hook and by `node cli/usage.mjs`.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { dataDir, load, loadAll, stats, dayKey, shiftDayKey, mmddKey, hourOf, bucket, estimateDayCost } from './ledger.mjs';
import { conversationKey, compact, percentage, money, duration, countdown, cacheRate, cleanText } from './metrics.mjs';
import { truncate, groupQuotas, quotaCode, contextCode } from './render.mjs';
import { savedLanguage, TRIGGERS, toAscii, asciiGlyphs } from './common.mjs';
import { inspectConversationTranscript, analyzeQuotaPace, mergeModelStats } from './analytics.mjs';
import { loadConfig, detectViewportWidth } from './config.mjs';
import {
  THEMES,
  getTheme,
  renderBarStrings,
  renderSegmentedBar,
  renderHeatSparkline,
  renderRailCard,
  textDisplayWidth,
  truncateAnsi,
  wrapAnsiLine,
} from './theme.mjs';

let _pricing = null;
function getPricing() {
  if (_pricing !== null) return _pricing;
  try {
    const require = createRequire(import.meta.url);
    _pricing = require('../compat/pricing.cjs')();
  } catch {
    _pricing = false;
  }
  return _pricing;
}

const DAY = 86400000;
const posNum = v => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

const makeWords = (triggers = TRIGGERS, reportDays = 14) => {
  const triggerList = Array.isArray(triggers) && triggers.length ? triggers : TRIGGERS;
  const days = Number.isInteger(reportDays) && reportDays > 0 ? reportDays : 14;
  return {
    en: { title: 'Usage details', current: 'Current conversation', recent: 'Most recent conversation',
      none: 'No usage recorded yet; statistics start once the status line sees a reply.',
      missing: 'This conversation has no recorded usage yet.', tokens: 'Tokens', total: 'total', cache: 'Cache', hit: 'hit',
      read: 'read', request: 'last request', speed: 'Speed', generating: 'generating', cost: 'Cost', context: 'Context',
      capacity: 'capacity', lastTurn: 'Last turn', turn: 'This turn', observed: 'cache and speed cover requests seen by the plugin',
      local: 'This device', localNote: 'counted by the plugin', localTranscriptNote: 'from local transcripts (incl. cache)',
      withCache: 'incl. cache', today: 'Today', week: '7 days', fortnight: `${days} days`, month: '30 days',
      conversations: 'Conv.', daily: `${days} days`, trend: `${days}d trend`, peak: 'peak', models: 'Models · 7 days', quota: 'Quota', weekWindow: 'week', disabled: 'Unavailable',
      now: 'just now', minutes: n => `${n}m ago`, hours: n => `${n}h ago`, days: n => `${n}d ago`,
      routing: 'Model routing', calls: n => `${n} calls`, callUnit: 'x', path: 'Path',
      compactions: n => `${n} compactions`, composition: 'Mix', user: 'User', assistant: 'Reply', tool: 'Tool', system: 'Sys',
      subagents: 'Subagents', hourly: '24h dist', paceComfortable: 'Comfortable', paceTight: 'Tight', paceEarly: 'Runs out', paceExhausted: 'Exhausted', fullEst: 'full',
      footer: `${triggerList.join(' · ')}  answered locally, no model call or quota` },
    'zh-CN': { title: '用量详情', current: '当前会话', recent: '最近会话',
      none: '暂无用量记录；状态栏看到第一次回复后开始统计。',
      missing: '当前会话尚无用量记录。', tokens: 'Token', total: '合计', cache: '缓存', hit: '命中',
      read: '读取', request: '本次请求', speed: '速率', generating: '生成', cost: '花费', context: '上下文',
      capacity: '容量', lastTurn: '上轮', turn: '本轮', observed: '缓存与速率只统计插件观察到的请求',
      local: '本机统计', localNote: '插件观察到的增量', localTranscriptNote: '基于本机日志（含缓存读取）',
      withCache: '含缓存', today: '今天', week: '近 7 天', fortnight: `近 ${days} 天`, month: '近 30 天',
      conversations: '会话', daily: `近 ${days} 天`, trend: `${days}日趋势`, peak: '峰', models: '模型 · 近 7 天', quota: '额度', weekWindow: '周', disabled: '不可用',
      now: '刚刚', minutes: n => `${n} 分钟前`, hours: n => `${n} 小时前`, days: n => `${n} 天前`,
      routing: '模型路由', calls: n => `当前会话 · 共 ${n} 次调用`, callUnit: '次', path: '轨迹',
      compactions: n => `${n} 次压缩`, composition: '构成', user: '用户', assistant: '回复', tool: '工具', system: '系统',
      subagents: '子代理', hourly: '24h时段', paceComfortable: '宽裕', paceTight: '偏紧', paceEarly: '提前用尽', paceExhausted: '已用尽', fullEst: '满额',
      footer: `${triggerList.join(' · ')}  本地响应，不调用模型、不消耗额度` },
    'zh-TW': { title: '用量詳情', current: '目前對話', recent: '最近對話',
      none: '尚無用量紀錄；狀態列看到第一次回覆後開始統計。',
      missing: '目前對話尚無用量紀錄。', tokens: 'Token', total: '合計', cache: '快取', hit: '命中',
      read: '讀取', request: '本次請求', speed: '速率', generating: '生成', cost: '花費', context: '上下文',
      capacity: '容量', lastTurn: '上輪', turn: '本輪', observed: '快取與速率僅統計外掛觀察到的請求',
      local: '本機統計', localNote: '外掛觀察到的增量', localTranscriptNote: '基於本機日誌（含快取讀取）',
      withCache: '含快取', today: '今天', week: '近 7 天', fortnight: `近 ${days} 天`, month: '近 30 天',
      conversations: '對話', daily: `近 ${days} 天`, trend: `${days}日趨勢`, peak: '峰', models: '模型 · 近 7 天', quota: '配額', weekWindow: '週', disabled: '無法使用',
      now: '剛剛', minutes: n => `${n} 分鐘前`, hours: n => `${n} 小時前`, days: n => `${n} 天前`,
      routing: '模型路由', calls: n => `目前對話 · 共 ${n} 次呼叫`, callUnit: '次', path: '軌跡',
      compactions: n => `${n} 次壓縮`, composition: '構成', user: '用戶', assistant: '回覆', tool: '工具', system: '系統',
      subagents: '子代理', hourly: '24h時段', paceComfortable: '寬裕', paceTight: '偏緊', paceEarly: '提前用盡', paceExhausted: '已用盡', fullEst: '滿額',
      footer: `${triggerList.join(' · ')}  本機回應，不呼叫模型、不消耗配額` },
  };
};

export function aggregate(records, now, days, { timeZone = 'auto' } = {}) {
  const to = dayKey(now, timeZone);
  const from = shiftDayKey(to, -(Math.max(1, days) - 1));
  const total = { ...bucket(), estCost: 0, conversations: 0, models: {} };
  for (const record of records) {
    let active = false;
    for (const [day, entry] of Object.entries(record.days || {})) {
      if (day < from || day > to) continue;
      active = true;
      for (const key of Object.keys(bucket())) total[key] += posNum(entry[key]);
      if (!(Number(entry.cost) > 0)) {
        total.estCost += estimateDayCost(entry, day, record.model || record.modelId);
      }
      for (const [model, value] of Object.entries(entry.models || {})) {
        total.models[model] = (total.models[model] || 0) + posNum(value.input) + posNum(value.output);
      }
    }
    if (active) total.conversations += 1;
  }
  return total;
}

export function daily(records, now, days = 14, { timeZone = 'auto' } = {}) {
  const to = dayKey(now, timeZone);
  return Array.from({ length: days }, (_, index) => {
    const key = shiftDayKey(to, -(days - 1 - index));
    return records.reduce((sum, record) => sum + posNum(record.days?.[key]?.input) + posNum(record.days?.[key]?.output), 0);
  });
}

export function sparkline(values, ascii = false, { sqrt = false } = {}) {
  // ASCII ticks keep '.' for an empty day so it cannot be mistaken for a low bar.
  const max = Math.max(0, ...values), ticks = ascii ? ':-=+*#%@' : '▁▂▃▄▅▆▇█', zero = ascii ? '.' : '·';
  return values.map(value => {
    if (value <= 0 || max <= 0) return zero;
    const ratio = sqrt ? Math.sqrt(value / max) : value / max;
    return ticks[Math.min(7, Math.floor(ratio * 7.999))];
  }).join('');
}

const DEFAULT_MAX_BYTES = 16 * 1024 * 1024;
export function brainDirFromTranscript(transcriptPath) {
  if (typeof transcriptPath !== 'string' || !transcriptPath) return null;
  const match = transcriptPath.match(/^(.*[/\\]brain)[/\\][^/\\]+[/\\]/i);
  return match ? match[1] : null;
}

function formatRoutedModel(raw, pricing) {
  const cleaned = cleanText(raw, 48);
  if (!cleaned) return 'Unknown';
  if (!pricing) return cleaned;
  const parsed = pricing.parseModelTier(cleaned);
  return parsed.tier ? `${parsed.fullName} (${parsed.tier})` : parsed.fullName;
}

export function latestTranscriptInBrain(brainDir, { maxBytes = DEFAULT_MAX_BYTES } = {}) {
  if (typeof brainDir !== 'string' || !brainDir) return null;
  try {
    let best = null;
    for (const id of readdirSync(brainDir)) {
      const file = join(brainDir, id, '.system_generated', 'logs', 'transcript.jsonl');
      let st;
      try { st = statSync(file); } catch { continue; }
      if (!st.isFile() || st.size <= 0 || st.size > maxBytes) continue;
      if (!best || st.mtimeMs > best.mtimeMs) {
        best = { id, transcriptPath: file, mtimeMs: st.mtimeMs };
      }
    }
    return best;
  } catch {
    return null;
  }
}

export function readLocalTranscriptUsage(brainDir, { now = Date.now(), maxDays = 31, currentId = null, maxBytes = DEFAULT_MAX_BYTES, maxFiles = 200, timeZone = 'auto' } = {}) {
  if (typeof brainDir !== 'string' || !brainDir) return null;
  try {
    const pricing = getPricing();
    const maxDay = dayKey(now, timeZone);
    const minDay = shiftDayKey(maxDay, -(Math.max(1, maxDays) - 1));
    const weekStartMs = now - 7 * DAY;
    const cutoffMs = now - Math.max(1, maxDays) * DAY - DAY;
    const days = {};
    const hourly = new Array(24).fill(0);
    const familyEvents = [];
    let currentConv = currentId ? { uncached: 0, cacheRead: 0, cacheWrite: 0, output: 0, total: 0, cost: 0, requests: 0 } : null;
    const candidates = [];
    for (const id of readdirSync(brainDir)) {
      const file = join(brainDir, id, '.system_generated', 'logs', 'transcript.jsonl');
      let st;
      try { st = statSync(file); } catch { continue; }
      const isCurrent = Boolean(currentId && id === currentId);
      if (!st.isFile() || st.size <= 0 || st.size > maxBytes) continue;
      if (!isCurrent && st.mtimeMs < cutoffMs) continue;
      candidates.push({ id, file, mtimeMs: st.mtimeMs, isCurrent });
    }
    candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
    const selected = candidates.slice(0, Math.max(1, maxFiles));
    if (currentId && !selected.some(c => c.isCurrent)) {
      const cur = candidates.find(c => c.isCurrent);
      if (cur) selected.push(cur);
    }
    for (const { id, file, isCurrent } of selected) {
      const raw = readFileSync(file, 'utf8');
      for (const line of raw.split('\n')) {
        if (!line || !line.includes('"PLANNER_RESPONSE"')) continue;
        let entry;
        try { entry = JSON.parse(line); } catch { continue; }
        if (!entry || entry.type !== 'PLANNER_RESPONSE' || typeof entry.created_at !== 'string') continue;
        const ts = Date.parse(entry.created_at);
        if (!Number.isFinite(ts)) continue;
        const day = dayKey(ts, timeZone);
        const uncached = posNum(entry.input_tokens);
        const cacheRead = posNum(entry.cache_read_tokens);
        const cacheWrite = posNum(entry.cache_creation_tokens ?? entry.cache_creation_input_tokens);
        const output = posNum(entry.output_tokens);
        const total = uncached + cacheRead + cacheWrite + output;
        const rawModel = cleanText(entry.model || 'unknown', 48) || 'unknown';
        const usdRaw = pricing ? pricing.requestCostUsd({ model: rawModel, uncached, cacheRead, cacheWrite, output }, day) : 0;
        const usd = typeof usdRaw === 'number' && Number.isFinite(usdRaw) && usdRaw > 0 ? usdRaw : 0;
        if (isCurrent) {
          currentConv.uncached += uncached;
          currentConv.cacheRead += cacheRead;
          currentConv.cacheWrite += cacheWrite;
          currentConv.output += output;
          currentConv.total += total;
          currentConv.cost += usd;
          currentConv.requests += 1;
        }
        if (ts >= weekStartMs && ts <= now) {
          hourly[hourOf(ts, timeZone)] += total;
          familyEvents.push({ ts, family: pricing ? pricing.quotaFamily(rawModel) : null, tokens: total, cost: usd });
        }
        if (day < minDay || day > maxDay) continue;
        const slot = days[day] ||= { uncached: 0, cacheRead: 0, cacheWrite: 0, output: 0, total: 0, cost: 0, requests: 0, convs: new Set(), models: {}, modelStats: {} };
        slot.uncached += uncached;
        slot.cacheRead += cacheRead;
        slot.cacheWrite += cacheWrite;
        slot.output += output;
        slot.total += total;
        slot.cost += usd;
        slot.requests += 1;
        slot.convs.add(id);
        const label = formatRoutedModel(rawModel, pricing);
        slot.models[label] = (slot.models[label] || 0) + total;
        const ms = slot.modelStats[rawModel] ||= { tokens: 0, cacheRead: 0, cacheBase: 0, cost: 0 };
        ms.tokens += total;
        ms.cacheRead += cacheRead;
        ms.cacheBase += uncached + cacheRead + cacheWrite;
        ms.cost += usd;
      }
    }
    if (!Object.keys(days).length && !currentConv?.requests) return null;
    return { days, currentConv, hourly, familyEvents };
  } catch {
    return null;
  }
}

function aggregateTranscriptDays(daysMap, now, spanDays, { timeZone = 'auto' } = {}) {
  const to = dayKey(now, timeZone);
  const from = shiftDayKey(to, -(Math.max(1, spanDays) - 1));
  let uncached = 0, cacheRead = 0, cacheWrite = 0, output = 0, total = 0, estCost = 0, requests = 0;
  const convs = new Set();
  const models = {};
  const modelStats = {};
  for (const [day, entry] of Object.entries(daysMap || {})) {
    if (day < from || day > to) continue;
    uncached += posNum(entry.uncached);
    cacheRead += posNum(entry.cacheRead);
    cacheWrite += posNum(entry.cacheWrite);
    output += posNum(entry.output);
    total += posNum(entry.total);
    estCost += posNum(entry.cost);
    requests += posNum(entry.requests);
    for (const id of entry.convs) convs.add(id);
    for (const [model, value] of Object.entries(entry.models || {})) {
      models[model] = (models[model] || 0) + posNum(value);
    }
    for (const [rawModel, value] of Object.entries(entry.modelStats || {})) {
      const ms = modelStats[rawModel] ||= { tokens: 0, cacheRead: 0, cacheBase: 0, cost: 0 };
      ms.tokens += posNum(value.tokens);
      ms.cacheRead += posNum(value.cacheRead);
      ms.cacheBase += posNum(value.cacheBase);
      ms.cost += posNum(value.cost);
    }
  }
  return { input: uncached, output, total, cacheRead, cacheWrite, cacheBase: uncached + cacheRead + cacheWrite, cost: 0, estCost, requests, conversations: convs.size, models, modelStats };
}

export function readTranscriptRouting(transcriptPath, { maxBytes = DEFAULT_MAX_BYTES, topModels = 6 } = {}) {
  if (typeof transcriptPath !== 'string' || !transcriptPath) return null;
  try {
    const st = statSync(transcriptPath);
    if (!st.isFile() || st.size === 0 || st.size > maxBytes) return null;
    const raw = readFileSync(transcriptPath, 'utf8');
    const counts = new Map();
    const runs = [];
    let totalCalls = 0;
    for (const line of raw.split('\n')) {
      if (!line || !line.includes('"model"')) continue;
      let entry;
      try { entry = JSON.parse(line); } catch { continue; }
      if (!entry || typeof entry.model !== 'string' || !entry.model.trim()) continue;
      if (entry.type && entry.type !== 'PLANNER_RESPONSE' && entry.source !== 'MODEL') continue;
      const model = cleanText(entry.model, 48);
      if (!model) continue;
      totalCalls += 1;
      counts.set(model, (counts.get(model) || 0) + 1);
      if (runs.length && runs[runs.length - 1].model === model) runs[runs.length - 1].count += 1;
      else runs.push({ model, count: 1 });
    }
    if (!totalCalls) return null;
    const safeTop = Number.isInteger(topModels) && topModels > 0 ? topModels : 6;
    const models = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, safeTop).map(([model, calls]) => ({ model, calls }));
    return { totalCalls, models, runs };
  } catch {
    return null;
  }
}

export function buildReport({ records, current = null, isCurrent = false, now = Date.now(), routing = null, transcriptUsage = null, conversationAnalysis = null, timeZone = 'auto', reportDays = 14, topModels = 6 } = {}) {
  const summary = current ? stats(current, now, { timeZone }) : null;
  const quotaSource = current?.quotas ? current : records.find(record => record.quotas);
  const tDays = transcriptUsage?.days && Object.keys(transcriptUsage.days).length ? transcriptUsage.days : null;
  const daysCount = Number.isInteger(reportDays) && reportDays > 0 ? reportDays : 14;
  const to = dayKey(now, timeZone);
  const ranges = tDays ? {
    today: aggregateTranscriptDays(tDays, now, 1, { timeZone }),
    week: aggregateTranscriptDays(tDays, now, 7, { timeZone }),
    fortnight: aggregateTranscriptDays(tDays, now, daysCount, { timeZone }),
    month: aggregateTranscriptDays(tDays, now, 30, { timeZone }),
  } : {
    today: aggregate(records, now, 1, { timeZone }),
    week: aggregate(records, now, 7, { timeZone }),
    fortnight: aggregate(records, now, daysCount, { timeZone }),
    month: aggregate(records, now, 30, { timeZone }),
  };
  const dailySeries = tDays
    ? Array.from({ length: daysCount }, (_, index) => tDays[shiftDayKey(to, -(daysCount - 1 - index))]?.total || 0)
    : daily(records, now, daysCount, { timeZone });
  return {
    now, isCurrent, hasData: records.length > 0 || !!current || !!tDays,
    source: tDays ? 'transcript' : 'ledger',
    timeZone,
    reportDays: daysCount,
    currentTranscript: transcriptUsage?.currentConv || null,
    conversationAnalysis,
    conversation: current && {
      model: current.model, totals: current.totals, context: current.context, genMs: current.genMs,
      observed: current.observed, requestRate: current.request ? cacheRate(current.request) : null,
      session: summary.session, turn: summary.turn, lastTurn: summary.lastTurn,
      partial: !!(current.baseline && ((current.baseline.input || 0) > 0 || (current.baseline.output || 0) > 0)),
    },
    routing,
    ranges,
    daily: dailySeries,
    hourly: transcriptUsage?.hourly || null,
    mergedModels: tDays ? mergeModelStats(ranges.week.modelStats, getPricing(), { limit: topModels }) : null,
    quotas: quotaSource?.quotas || null, quotaModel: quotaSource?.modelId || quotaSource?.model || null,
    quotaPace: (quotaSource?.quotas && transcriptUsage?.familyEvents)
      ? analyzeQuotaPace(quotaSource.quotas, transcriptUsage.familyEvents, { now })
      : null,
  };
}

export function renderReport(report, {
  language = 'en',
  color = false,
  ascii = false,
  theme = 'default',
  barStyle = 'block',
  reportStyle = 'plain',
  thresholds = { contextWarn: 60, contextDanger: 90, quotaGood: 70, quotaWarn: 30 },
  barWidths = { context: 8, quota: 5, model: 10 },
  triggers = TRIGGERS,
  timeZone = report.timeZone || 'auto',
  width = null,
} = {}) {
  const daysCount = report.reportDays || (Array.isArray(report.daily) && report.daily.length) || 14;
  const w = makeWords(triggers, daysCount)[language] || makeWords(triggers, daysCount).en;
  const t = typeof theme === 'string' ? getTheme(theme) : (theme || THEMES.default);
  const isDefaultTheme = t.name === 'default';
  const isCard = reportStyle === 'card';
  const hasExplicitWidth = Number.isInteger(width) && width > 0;
  const targetWidth = hasExplicitWidth ? Math.max(24, Math.min(200, width)) : (isCard ? 58 : 80);
  const cardWidth = Math.max(24, Math.min(84, targetWidth));
  const innerW = isCard ? cardWidth - 2 : targetWidth;
  const constrainPlain = !isCard && hasExplicitWidth;
  const narrow = (isCard || hasExplicitWidth) && innerW < 52;
  const ultraNarrow = (isCard || hasExplicitWidth) && innerW < 38;
  const lblW = ultraNarrow ? 7 : narrow ? 9 : 10;

  const baseText = isDefaultTheme ? 39 : t.text;
  const c = (text, code = baseText, bold = false) => color ? `\x1b[${bold ? '1;' : ''}${code}m${text}\x1b[0m` : text;
  const dim = text => {
    if (!color) return text;
    return isDefaultTheme ? `\x1b[2m${text}\x1b[0m` : `\x1b[${t.muted}m${text}\x1b[0m`;
  };
  const padExact = (text, targetW, minGap = 0) => text + ' '.repeat(Math.max(minGap, targetW - textDisplayWidth(text)));
  const padCol = (text, targetW) => padExact(text, targetW, narrow || isCard || hasExplicitWidth ? 1 : 0);
  const rowLabel = text => {
    if (!ultraNarrow) return text;
    if (language === 'en') {
      return { Context: 'Ctx', Subagents: 'Sub', 'Last turn': 'Last', 'This turn': 'Turn', Speed: 'Spd' }[text] || text;
    }
    return text;
  };
  const row = (label, value) => `${isCard ? '' : '  '}${padCol(rowLabel(label), lblW)}${value}`;
  const ago = time => {
    const minutes = Math.floor((report.now - time) / 60000);
    return minutes < 1 ? w.now : minutes < 60 ? w.minutes(minutes) : minutes < 1440 ? w.hours(Math.floor(minutes / 60)) : w.days(Math.floor(minutes / 1440));
  };
  const turnText = turn => [
    `↑${compact(turn.input)} ↓${compact(turn.output)}`,
    turn.cacheRate !== null ? `${w.cache} ${percentage(turn.cacheRate, 0)}` : null,
    turn.tps !== null ? `≈${Math.round(turn.tps)} tok/s` : null,
    duration(turn.elapsed), turn.cost ? money(turn.cost, turn.costEstimated) : null,
  ].filter(Boolean).join(' · ');

  const paintBar = (pct, barWidth, fillCode) => {
    const { filled, empty } = renderBarStrings(pct, barWidth, { style: barStyle, ascii });
    return `${filled ? c(filled, fillCode) : ''}${empty ? dim(empty) : ''}`;
  };

  const out = [];
  if (isCard) {
    out.push(truncateAnsi(c(`${ascii ? '* ' : '◈ '}Antigrative Dashboard · ${w.title}`, t.primary, true), cardWidth, { ascii }));
  } else {
    const hdr = c(`Antigrative Dashboard · ${w.title}`, t.primary, true);
    out.push(constrainPlain ? truncateAnsi(hdr, targetWidth, { ascii }) : hdr);
    out.push(dim('─'.repeat(constrainPlain ? Math.min(44, targetWidth) : 44)));
  }

  const pushSection = (title, subtitle, bodyLines) => {
    if (!bodyLines.length) return;
    if (isCard) {
      out.push(...renderRailCard(title, subtitle, bodyLines, { width: cardWidth, theme: t, color, ascii }));
    } else {
      const heading = c(title, baseText, true) + (subtitle ? dim(subtitle) : '');
      out.push(constrainPlain ? truncateAnsi(heading, targetWidth, { ascii }) : heading);
      for (const line of bodyLines) {
        if (constrainPlain) out.push(...wrapAnsiLine(line, targetWidth, { continuationIndent: '  ' }));
        else out.push(line);
      }
    }
  };

  const conversation = report.conversation;
  if (!report.hasData) {
    const line = isCard ? `  ${w.none}` : w.none;
    out.push(...(isCard || constrainPlain ? wrapAnsiLine(line, isCard ? cardWidth : targetWidth, { continuationIndent: '  ' }) : [line]));
  } else if (!conversation) {
    const line = isCard ? `  ${w.missing}` : w.missing;
    out.push(...(isCard || constrainPlain ? wrapAnsiLine(line, isCard ? cardWidth : targetWidth, { continuationIndent: '  ' }) : [line]));
  } else {
    const convLines = [];
    const totals = conversation.totals || {};
    const ct = report.currentTranscript && report.currentTranscript.requests > 0 ? report.currentTranscript : null;
    const observed = conversation.observed;
    if (ct) {
      convLines.push(row(w.tokens, `↑${c(compact(ct.uncached), baseText, true)} · ↓${c(compact(ct.output), baseText, true)}${dim(` · ${w.withCache} ${compact(ct.total)}`)}`));
      const ctBase = ct.uncached + ct.cacheRead + (ct.cacheWrite || 0);
      const ctHit = ctBase > 0 ? ct.cacheRead / ctBase * 100 : null;
      convLines.push(row(w.cache, [
        ctHit !== null ? `${w.hit} ${c(percentage(ctHit), t.cache, true)}${dim(` (${w.read} ${compact(ct.cacheRead)} / ${compact(ctBase)})`)}` : `${w.hit} --`,
        conversation.requestRate !== null ? dim(`${w.request} ${percentage(conversation.requestRate)}`) : null,
      ].filter(Boolean).join(' · ')));
    } else {
      const sum = totals.input !== null && totals.input !== undefined && totals.output !== null && totals.output !== undefined ? totals.input + totals.output : null;
      convLines.push(row(w.tokens, `↑${c(compact(totals.input ?? null), baseText, true)} · ↓${c(compact(totals.output ?? null), baseText, true)}${sum !== null ? dim(` · ${w.total} ${compact(sum)}`) : ''}`));
      const hit = conversation.session.cacheRate;
      convLines.push(row(w.cache, [
        hit !== null ? `${w.hit} ${c(percentage(hit), t.cache, true)}${dim(` (${w.read} ${compact(observed.cacheRead)} / ${compact(observed.cacheBase)})`)}` : `${w.hit} --`,
        conversation.requestRate !== null ? dim(`${w.request} ${percentage(conversation.requestRate)}`) : null,
      ].filter(Boolean).join(' · ')));
    }
    const tps = conversation.session.tps;
    convLines.push(row(w.speed, `${tps !== null ? c(`≈${Math.round(tps)} tok/s`, t.accent, true) : '--'}${conversation.genMs ? dim(` · ${w.generating} ${duration(conversation.genMs)}`) : ''}`));
    const convCost = totals.cost || (ct ? ct.cost : 0) || conversation.session?.cost || 0;
    const convCostEst = totals.cost ? totals.estimated : (ct ? true : conversation.session?.costEstimated === true);
    if (convCost) convLines.push(row(w.cost, c(money(convCost, convCostEst), t.cost)));
    const context = conversation.context || {};
    if (context.usedPercentage !== null && context.usedPercentage !== undefined) {
      const ctxColor = contextCode(context.usedPercentage, thresholds, t);
      const ctxBarW = ultraNarrow ? 5 : (barWidths?.context ?? 8);
      const ctxBar = isCard ? ` ${paintBar(context.usedPercentage, ctxBarW, ctxColor)}` : '';
      const compCount = report.conversationAnalysis?.compactions || 0;
      const compBadge = compCount > 0 ? dim(` · ${ascii ? '[C]' : '🗜'} ${w.compactions(compCount)}`) : '';
      convLines.push(row(w.context, `${c(percentage(context.usedPercentage), isCard ? ctxColor : baseText, isCard)}${ctxBar}${context.capacity ? dim(` · ${w.capacity} ${compact(context.capacity)}`) : ''}${compBadge}`));
    }
    const comp = report.conversationAnalysis?.composition;
    if (comp) {
      const segW = ultraNarrow ? 10 : 14;
      const segBar = isCard
        ? renderSegmentedBar([
            { pct: comp.userPct, code: t.compUser, asciiChar: 'U' },
            { pct: comp.assistantPct, code: t.compAssistant, asciiChar: 'R' },
            { pct: comp.toolPct, code: t.compTool, asciiChar: 'T' },
            { pct: comp.systemPct, code: t.compSystem, asciiChar: 'S' },
          ], segW, { color, ascii, mutedCode: isDefaultTheme ? null : t.muted })
        : '';
      const compText = isCard
        ? `${c(`${w.user} ${percentage(comp.userPct, 0)}`, t.compUser)} · ${c(`${w.assistant} ${percentage(comp.assistantPct, 0)}`, t.compAssistant)} · ${c(`${w.tool} ${percentage(comp.toolPct, 0)}`, t.compTool)} · ${c(`${w.system} ${percentage(comp.systemPct, 0)}`, t.compSystem)}`
        : `${w.user} ${percentage(comp.userPct, 0)} · ${w.assistant} ${percentage(comp.assistantPct, 0)} · ${w.tool} ${percentage(comp.toolPct, 0)} · ${w.system} ${percentage(comp.systemPct, 0)}`;
      if (isCard && narrow) {
        convLines.push(row(w.composition, segBar));
        convLines.push(`${' '.repeat(lblW)}${compText}`);
      } else {
        convLines.push(row(w.composition, `${segBar ? segBar + ' ' : ''}${compText}`));
      }
    }
    const subs = report.conversationAnalysis?.subagents;
    if (subs?.count > 0) {
      convLines.push(row(w.subagents, `+${subs.count} · ↑${compact(subs.uncached)} ↓${compact(subs.output)} · ${w.withCache} ${compact(subs.total)}${subs.cost > 0 ? ` · ${money(subs.cost, true)}` : ''}`));
    }
    const hasTurnData = entry => !!(entry && (entry.input > 0 || entry.output > 0 || entry.requests > 0));
    const activeTurn = hasTurnData(conversation.turn) ? conversation.turn : null;
    const turn = activeTurn || (hasTurnData(conversation.lastTurn) ? conversation.lastTurn : null);
    if (turn) convLines.push(row(activeTurn ? w.turn : w.lastTurn, turnText(turn)));
    if (conversation.partial && !ct) convLines.push(dim(`${isCard ? '' : '  '}* ${w.observed}`));

    pushSection(report.isCurrent ? w.current : w.recent, ` · ${truncate(conversation.model || '--', 32)}`, convLines);
  }

  if (report.hasData) {
    const localLines = [];
    const lead = isCard ? '' : '  ';
    const shortRangeLabel = (key, full) => {
      if (ultraNarrow) {
        if (language === 'zh-CN' || language === 'zh-TW') {
          return { today: '今天', week: '7天', fortnight: `${daysCount}天`, month: '30天' }[key] || full;
        }
        return { today: 'Today', week: '7d', fortnight: `${daysCount}d`, month: '30d' }[key] || full;
      }
      if (narrow && (language === 'zh-CN' || language === 'zh-TW')) {
        return { today: '今天', week: '近7天', fortnight: `近${daysCount}天`, month: '近30天' }[key] || full;
      }
      return full;
    };
    const rangeEntries = [['today', w.today], ['week', w.week], ['fortnight', w.fortnight], ['month', w.month]].map(([key, label]) => ({
      key,
      label: shortRangeLabel(key, label),
      range: report.ranges[key],
    }));

    const cLbl = ultraNarrow
      ? (language === 'en' ? 6 : 5)
      : narrow
        ? Math.max(8, ...rangeEntries.map(r => textDisplayWidth(r.label) + 1))
        : 10;
    const cTok = ultraNarrow ? 7 : narrow ? 8 : 9;
    const cCache = ultraNarrow ? 5 : narrow ? 6 : 8;
    const cCost = ultraNarrow ? 8 : narrow ? 9 : 10;

    const tokHdr = ultraNarrow ? 'Tok' : w.tokens;
    const cacheHdr = ultraNarrow ? (language === 'en' ? 'Hit' : w.cache) : w.cache;
    const convHdr = ultraNarrow ? (language === 'en' ? '#' : w.conversations) : w.conversations;
    localLines.push(dim(`${lead}${padExact('', cLbl)}${padCol(tokHdr, cTok)}${padCol(cacheHdr, cCache)}${padCol(w.cost, cCost)}${convHdr}`));
    for (const { label, range } of rangeEntries) {
      const hit = range.cacheBase > 0 ? range.cacheRead / range.cacheBase * 100 : null;
      const tok = range.total ?? (range.input + range.output);
      const totalCost = (range.cost || 0) + (range.estCost || 0);
      const isEstCost = (range.estCost || 0) > 0;
      const costLabel = totalCost > 0 ? c(money(totalCost, isEstCost), t.cost) : '--';
      localLines.push(`${lead}${padCol(label, cLbl)}${padCol(c(compact(tok), baseText, true), cTok)}${padCol(c(percentage(hit, 0), t.cache), cCache)}${padCol(costLabel, cCost)}${range.conversations}`);
    }

    const peak = Math.max(0, ...report.daily);
    const toDateKey = dayKey(report.now, timeZone);
    const span = Math.max(1, report.daily.length - 1);
    const fromMmDd = shiftDayKey(toDateKey, -span).slice(5).replace('-', '/');
    const toMmDd = toDateKey.slice(5).replace('-', '/');
    const metaPlain = peak > 0 ? `${fromMmDd}${ascii ? '-' : '–'}${toMmDd} · ${w.peak} ${compact(peak)}` : '';
    const meta = metaPlain ? dim(`  ${metaPlain}`) : '';
    const dailySpark = isCard
      ? renderHeatSparkline(report.daily, { theme: t, color, ascii, sqrt: true })
      : c(sparkline(report.daily, ascii, { sqrt: true }), t.accent);
    const trendLbl = ultraNarrow
      ? (language === 'en' ? `${daysCount}d` : `${daysCount}日`)
      : w.trend;
    const trendLead = `${lead}${padCol(trendLbl, lblW)}${dailySpark}`;
    if ((isCard || hasExplicitWidth) && (textDisplayWidth(trendLead + meta) > innerW)) {
      if (textDisplayWidth(trendLead) <= innerW) {
        localLines.push(trendLead);
      } else {
        localLines.push(dim(`${lead}${w.trend}`));
        localLines.push(`${lead}  ${dailySpark}`);
      }
      if (metaPlain) localLines.push(dim(`${lead}  ${metaPlain}`));
    } else {
      localLines.push(`${trendLead}${meta}`);
    }

    if (report.hourly?.some(v => v > 0)) {
      const hourlySpark = isCard
        ? renderHeatSparkline(report.hourly, { theme: t, color, ascii, sqrt: true })
        : c(sparkline(report.hourly, ascii, { sqrt: true }), t.accent);
      const hrRange = dim(`  00${ascii ? '-' : '–'}23`);
      const hrFull = `${lead}${padCol(w.hourly, lblW)}${hourlySpark}${hrRange}`;
      if (textDisplayWidth(hrFull) <= innerW || (!isCard && !hasExplicitWidth)) {
        localLines.push(hrFull);
      } else {
        const hrLbl = ultraNarrow ? '24h' : w.hourly;
        const hrCompact = `${lead}${padCol(hrLbl, ultraNarrow ? 4 : lblW)}${hourlySpark}`;
        if (textDisplayWidth(hrCompact) <= innerW) {
          localLines.push(hrCompact);
        } else {
          localLines.push(dim(`${lead}${w.hourly} (00${ascii ? '-' : '–'}23)`));
          localLines.push(`${lead}${textDisplayWidth(lead) + 2 + 24 <= innerW ? '  ' : ''}${hourlySpark}`);
        }
      }
    }
    if (!isCard) out.push('');
    pushSection(w.local, ` · ${report.source === 'transcript' ? w.localTranscriptNote : w.localNote}`, localLines);

    const compactModels = (isCard || hasExplicitWidth) && innerW < 62;
    const modelBarW = ultraNarrow ? 5 : compactModels ? 6 : (barWidths?.model ?? 10);
    if (report.mergedModels?.length) {
      const modelLines = compactModels ? [] : [dim(`${lead}${padExact('', 23)}${padCol(w.tokens, 8)}${padCol(w.cache, 7)}${w.cost}`)];
      for (const m of report.mergedModels) {
        const costLabel = m.cost > 0 ? c(money(m.cost, true), t.cost) : '--';
        if (compactModels) {
          const shareStr = percentage(m.share, 0);
          const nameMax = Math.max(8, innerW - textDisplayWidth(lead) - textDisplayWidth(shareStr) - 2);
          modelLines.push(`${lead}${padExact(truncate(m.name, nameMax), nameMax + 1, 1)}${shareStr}`);
          modelLines.push(`${lead}  ${c(compact(m.tokens), baseText, true)} · ${c(percentage(m.cacheRate, 0), t.cache)} · ${costLabel} ${paintBar(m.share, modelBarW, t.accent)}`);
        } else {
          modelLines.push(`${lead}${padExact(truncate(m.name, 22), 23, 1)}${padCol(c(compact(m.tokens), baseText, true), 8)}${padCol(c(percentage(m.cacheRate, 0), t.cache), 7)}${padCol(costLabel, 9)}${paintBar(m.share, modelBarW, t.accent)} ${percentage(m.share, 0)}`);
        }
        if (m.tiers.length > 1) {
          modelLines.push(dim(`${lead}  ${m.tiers.slice(0, 4).map(tier => `${tier.tier} ${percentage(tier.share, 0)}`).join(' · ')}`));
        }
      }
      if (!isCard) out.push('');
      pushSection(w.models, '', modelLines);
    } else {
      const models = Object.entries(report.ranges.week.models).sort((a, b) => b[1] - a[1]).slice(0, 4);
      const all = models.reduce((sum, [, value]) => sum + value, 0);
      if (models.length && all > 0) {
        const modelLines = [];
        for (const [model, value] of models) {
          const share = value / all * 100;
          if (compactModels) {
            const shareStr = percentage(share, 0);
            const nameMax = Math.max(8, innerW - textDisplayWidth(lead) - textDisplayWidth(shareStr) - 2);
            modelLines.push(`${lead}${padExact(truncate(model, nameMax), nameMax + 1, 1)}${shareStr}`);
            modelLines.push(`${lead}  ${compact(value)} ${paintBar(share, modelBarW, t.accent)}`);
          } else {
            modelLines.push(`${lead}${padExact(truncate(model, 26), 27, 1)}${padCol(compact(value), 7)}${paintBar(share, modelBarW, t.accent)} ${percentage(share, 0)}`);
          }
        }
        if (!isCard) out.push('');
        pushSection(w.models, '', modelLines);
      }
    }
  }

  if (report.routing?.totalCalls) {
    const r = report.routing;
    const compactRouting = (isCard || hasExplicitWidth) && innerW < 54;
    const modelBarW = ultraNarrow ? 5 : compactRouting ? 6 : (barWidths?.model ?? 10);
    const lead = isCard ? '' : '  ';
    const routeLines = [];
    for (const item of r.models) {
      const share = item.calls / r.totalCalls * 100;
      if (compactRouting) {
        const right = `${item.calls}${w.callUnit} ${percentage(share, 0)}`;
        const nameMax = Math.max(6, innerW - textDisplayWidth(lead) - textDisplayWidth(right) - 2);
        routeLines.push(`${lead}${padExact(truncate(item.model, nameMax), nameMax + 1, 1)}${right}`);
        routeLines.push(`${lead}  ${paintBar(share, modelBarW, t.accent)}`);
      } else {
        routeLines.push(`${lead}${padExact(truncate(item.model, 26), 27, 1)}${padCol(`${item.calls}${w.callUnit}`, 6)}${paintBar(share, modelBarW, t.accent)} ${percentage(share, 0)}`);
      }
    }
    const maxRuns = 6;
    const shown = r.runs.length > maxRuns ? r.runs.slice(-maxRuns) : r.runs;
    const arrow = ascii ? ' -> ' : ' → ';
    const tokens = shown.map(step => `${step.model} ×${step.count}`);
    const prefix = r.runs.length > maxRuns ? '…' + arrow : '';
    const trajLimit = isCard || hasExplicitWidth ? Math.max(20, innerW) : 64;
    const pathPad = ultraNarrow ? 5 : 6;
    let cur = `${lead}${padCol(w.path, pathPad)}${prefix}`;
    const stepBudget = Math.max(10, trajLimit - textDisplayWidth(lead) - pathPad - textDisplayWidth(arrow));
    for (const [idx, tok] of tokens.entries()) {
      const safeTok = textDisplayWidth(tok) > stepBudget ? truncate(tok, stepBudget) : tok;
      const piece = (idx ? arrow : '') + safeTok;
      if (textDisplayWidth(cur + piece) > trajLimit && (idx > 0 || textDisplayWidth(cur) > pathPad)) {
        routeLines.push(dim(cur));
        cur = `${lead}${' '.repeat(pathPad)}${idx ? arrow.trimStart() : ''}${safeTok}`;
      } else {
        cur += piece;
      }
    }
    routeLines.push(dim(cur));
    if (!isCard) out.push('');
    pushSection(w.routing, ` · ${w.calls(r.totalCalls)}`, routeLines);
  }

  if (report.quotas?.items?.length) {
    const formatEta = sec => {
      if (sec === null || sec === undefined || !Number.isFinite(sec)) return '';
      if (sec < 60) return ' <1m';
      if (sec < 3540) return ` ~${Math.ceil(sec / 60)}m`;
      if (sec < 84600) return ` ~${Math.max(1, Math.round(sec / 3600))}h`;
      const d = Math.floor(sec / 86400);
      const h = Math.floor((sec % 86400) / 3600);
      return h > 0 ? ` ~${d}d${h}h` : ` ~${d}d`;
    };
    const lead = isCard ? '' : '  ';
    const quotaBarW = ultraNarrow ? 4 : (barWidths?.quota ?? 5);
    const warnThreshold = thresholds?.quotaWarn ?? 30;
    const quotaLines = [];
    for (const group of groupQuotas(report.quotas.items.map(item => ({ ...item, resetInSeconds: null })), report.quotaModel, w.weekWindow, t).slice(0, 4)) {
      const fullItems = [];
      const windows = group.windows.map(quota => {
        const reset = quota.disabled ? null : countdown(quota, report.now);
        const code = quota.disabled ? baseText : quotaCode(quota.remaining, thresholds, t);
        const value = quota.disabled ? w.disabled : percentage(quota.remaining);
        const p = report.quotaPace?.[quota.bucketId ?? quota.id];
        let badge = '';
        if (p?.status === 'comfortable') badge = ` ${c(`[${w.paceComfortable}]`, t.good)}`;
        else if (p?.status === 'tight') badge = ` ${c(`[${w.paceTight}]`, t.warn)}`;
        else if (p?.status === 'early') badge = ` ${c(`[${w.paceEarly}${formatEta(p.exhaustInSeconds)}]`, t.danger)}`;
        else if (p?.status === 'exhausted') badge = ` ${c(`[${w.paceExhausted}]`, t.danger)}`;
        if (p?.estimatedFullTokens) {
          fullItems.push(`${quota.window ? quota.window + ' ' : ''}${w.fullEst} ≈${compact(p.estimatedFullTokens)}${p.estimatedFullUsd ? ` / ${money(p.estimatedFullUsd, true)}` : ''}`);
        }
        const qBar = isCard && !quota.disabled && quota.remaining !== null ? ` ${paintBar(quota.remaining, quotaBarW, code)}` : '';
        return `${quota.window ? quota.window + ' ' : ''}${c(value, code, true)}${!quota.disabled && quota.remaining !== null && quota.remaining < warnThreshold ? c(' !', code, true) : ''}${qBar}${reset ? dim(` ↻${reset}`) : ''}${badge}`;
      });
      const combined = `${lead}${padCol(c(group.name, group.code, true), 12)}${windows.join(dim(' · '))}`;
      const stackGroup = narrow || ((isCard || hasExplicitWidth) && textDisplayWidth(combined) > innerW);
      if (stackGroup) {
        quotaLines.push(`${lead}${c(group.name, group.code, true)}`);
        for (const winStr of windows) quotaLines.push(`${lead}  ${winStr}`);
        for (const estStr of fullItems) quotaLines.push(dim(`${lead}  ${estStr}`));
      } else {
        quotaLines.push(combined);
        if (fullItems.length) quotaLines.push(dim(`${lead}  ${fullItems.join(' · ')}`));
      }
    }
    if (!isCard) out.push('');
    pushSection(w.quota, ` · ${ago(report.quotas.savedAt)}`, quotaLines);
  }

  if (!isCard) out.push('');
  if (isCard || constrainPlain) {
    const footLimit = isCard ? cardWidth : targetWidth;
    for (const fLine of wrapAnsiLine(dim(w.footer), footLimit, { continuationIndent: '' })) {
      out.push(fLine);
    }
  } else {
    out.push(dim(w.footer));
  }
  const text = out.join('\n');
  return ascii ? toAscii(text) : text;
}

export async function usageText({ conversationId = null, transcriptPath = null, brainDir = null, language = null, color = false, now = Date.now(), dir = dataDir(), ascii = asciiGlyphs(), config = null, width = null, chromeMargin = 0 } = {}) {
  const cfg = config || loadConfig({ dir });
  const reportDays = cfg.limits?.reportDays ?? 14;
  const maxDays = Math.max(31, reportDays + 1);
  const resolvedWidth = Number.isInteger(width) && width > 0
    ? width
    : detectViewportWidth({ dir, chromeMargin, fallback: 58 });
  const maxBytes = (cfg.limits?.maxTranscriptMb ?? 16) * 1024 * 1024;
  const records = loadAll(dir, { since: now - maxDays * DAY });
  const key = conversationKey(conversationId);
  const current = key ? load(dir, key) : records[0] || null;
  const routing = readTranscriptRouting(transcriptPath, { maxBytes, topModels: cfg.limits?.topModels ?? 6 });
  const resolvedBrain = brainDir || brainDirFromTranscript(transcriptPath);
  const transcriptUsage = resolvedBrain
    ? readLocalTranscriptUsage(resolvedBrain, {
        now,
        maxDays,
        currentId: conversationId,
        maxBytes,
        maxFiles: cfg.limits?.maxTranscriptFiles ?? 200,
        timeZone: cfg.timezone,
      })
    : null;
  const conversationAnalysis = resolvedBrain && conversationId
    ? inspectConversationTranscript(resolvedBrain, conversationId, {
        maxBytes,
        maxDepth: cfg.limits?.maxSubagentDepth ?? 5,
        maxDescendants: cfg.limits?.maxSubagentDescendants ?? 32,
        timeZone: cfg.timezone,
      })
    : null;
  const report = buildReport({
    records,
    current,
    isCurrent: !!key,
    now,
    routing,
    transcriptUsage,
    conversationAnalysis,
    timeZone: cfg.timezone,
    reportDays,
    topModels: cfg.limits?.topModels ?? 6,
  });
  return renderReport(report, {
    language: language || await savedLanguage() || 'en',
    color,
    ascii,
    theme: cfg.theme,
    barStyle: cfg.barStyle,
    reportStyle: cfg.reportStyle,
    thresholds: cfg.thresholds,
    barWidths: cfg.barWidths,
    triggers: cfg.triggers,
    timeZone: cfg.timezone,
    width: resolvedWidth,
  });
}

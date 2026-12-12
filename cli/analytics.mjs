// Transcript inspection, quota burn-rate analysis, and tier-merged model stats.
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { cleanText } from './metrics.mjs';
import { dayKey } from './ledger.mjs';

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

export const COMPACTION_RE = /^\s*(?:\[?context (?:summary|compaction)\]?|conversation (?:summary|checkpoint)|checkpoint summary|# Resuming from a compaction|<CONTEXT_SUMMARY>)/i;

const SUBAGENT_MARKER = 'Created the following subagent:';
const SUBAGENT_ID_RE = /"conversationId"\s*:\s*"([0-9a-f-]{36})"/gi;
const KNOWN_QUOTA_BUCKETS = new Set([
  'gemini-5h',
  'gemini-weekly',
  '3p-5h',
  '3p-weekly',
  'gemini-argon-wtu-weekly',
]);

const posNum = v => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

const extractText = (value, depth = 0) => {
  if (value == null || depth > 5) return '';
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(v => extractText(v, depth + 1)).filter(Boolean).join('\n');
  if (typeof value === 'object') {
    if (typeof value.text === 'string') return value.text;
    if (value.content !== undefined) return extractText(value.content, depth + 1);
    return Object.values(value).map(v => extractText(v, depth + 1)).filter(Boolean).join('\n');
  }
  return '';
};

const strLen = v => {
  if (typeof v === 'string') return v.length;
  if (v && typeof v === 'object') {
    if (typeof v.tokens === 'number' && Number.isFinite(v.tokens)) return Math.max(0, v.tokens * 4);
    const extracted = extractText(v);
    if (extracted) return extracted.length;
  }
  return 0;
};

function collectSubagentObjectIds(value, ids, depth = 0) {
  if (!value || typeof value !== 'object' || depth > 6) return;
  if (Array.isArray(value)) {
    for (const item of value) collectSubagentObjectIds(item, ids, depth + 1);
    return;
  }
  if (typeof value.conversationId === 'string' && /^[0-9a-f-]{36}$/i.test(value.conversationId)) {
    ids.push(value.conversationId);
  }
  for (const val of Object.values(value)) {
    if (val && typeof val === 'object') collectSubagentObjectIds(val, ids, depth + 1);
  }
}

function extractSubagentIds(entry) {
  if (!entry || entry.type === 'USER_INPUT' || entry.type === 'PLANNER_RESPONSE') return [];
  const ids = [];
  if (entry.content && typeof entry.content === 'object') {
    collectSubagentObjectIds(entry.content, ids);
  }
  const text = extractText(entry.content);
  if (text && text.includes(SUBAGENT_MARKER)) {
    for (const match of text.matchAll(SUBAGENT_ID_RE)) ids.push(match[1]);
  }
  return ids;
}

const isSafeId = id => typeof id === 'string' && Boolean(id) && !id.includes('/') && !id.includes('\\') && !id.includes('..');

export function inspectConversationTranscript(brainDir, conversationId, { maxBytes = 16 * 1024 * 1024, maxDepth = 5, maxDescendants = 32, timeZone = 'auto' } = {}) {
  if (typeof brainDir !== 'string' || !brainDir || !isSafeId(conversationId)) {
    return null;
  }

  const readFileSafe = id => {
    if (!isSafeId(id)) return null;
    try {
      const file = join(brainDir, id, '.system_generated', 'logs', 'transcript.jsonl');
      const st = statSync(file);
      if (!st.isFile() || st.size <= 0 || st.size > maxBytes) return null;
      return readFileSync(file, 'utf8');
    } catch {
      return null;
    }
  };

  const rootRaw = readFileSafe(conversationId);
  if (!rootRaw) return null;

  let compactions = 0;
  let userChars = 0;
  let assistantChars = 0;
  let toolChars = 0;
  let systemChars = 0;

  const visited = new Set([conversationId.toLowerCase()]);
  const queue = [];

  const enqueueChildren = (ids, depth) => {
    if (depth > maxDepth) return;
    for (const childId of ids) {
      if (!isSafeId(childId)) continue;
      const norm = childId.toLowerCase();
      if (visited.has(norm)) continue;
      visited.add(norm);
      queue.push({ id: childId, depth });
    }
  };

  for (const line of rootRaw.split('\n')) {
    if (!line) continue;
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    if (!entry || typeof entry !== 'object') continue;

    if (
      entry.type === 'COMPACTION' ||
      entry.type === 'CONTEXT_COMPACTION' ||
      (entry.type === 'CHECKPOINT' && COMPACTION_RE.test(extractText(entry.content)))
    ) {
      compactions += 1;
    }

    switch (entry.type) {
      case 'USER_INPUT':
        userChars += strLen(entry.content);
        break;
      case 'PLANNER_RESPONSE':
        assistantChars += strLen(entry.content) + strLen(entry.thinking);
        break;
      case 'GENERIC':
      case 'TOOL_RESULT':
      case 'TOOL_OUTPUT':
        toolChars += strLen(entry.content);
        break;
      case 'SYSTEM_MESSAGE':
      case 'CHECKPOINT':
        systemChars += strLen(entry.content);
        break;
      default:
        break;
    }

    const childIds = extractSubagentIds(entry);
    if (childIds.length) enqueueChildren(childIds, 1);
  }

  const totalChars = userChars + assistantChars + toolChars + systemChars;
  let composition = null;
  if (totalChars > 0) {
    const pct = x => Number((x / totalChars * 100).toFixed(1));
    composition = {
      userPct: pct(userChars),
      assistantPct: pct(assistantChars),
      toolPct: pct(toolChars),
      systemPct: pct(systemChars),
      totalChars,
    };
  }

  const subagents = {
    count: 0,
    uncached: 0,
    cacheRead: 0,
    cacheWrite: 0,
    output: 0,
    total: 0,
    cost: 0,
    requests: 0,
  };

  const pricing = getPricing();
  let head = 0;
  while (head < queue.length && subagents.count < maxDescendants) {
    const { id, depth } = queue[head++];
    if (depth > maxDepth) continue;
    const childRaw = readFileSafe(id);
    if (!childRaw) continue;
    subagents.count += 1;

    for (const line of childRaw.split('\n')) {
      if (!line) continue;
      let entry;
      try {
        entry = JSON.parse(line);
      } catch {
        continue;
      }
      if (!entry || typeof entry !== 'object') continue;

      if (entry.type === 'PLANNER_RESPONSE') {
        const uncached = posNum(entry.input_tokens);
        const cacheRead = posNum(entry.cache_read_tokens);
        const cacheWrite = posNum(entry.cache_creation_tokens ?? entry.cache_creation_input_tokens);
        const output = posNum(entry.output_tokens);
        const total = uncached + cacheRead + cacheWrite + output;
        const rawModel = cleanText(entry.model || 'unknown', 48) || 'unknown';
        const ts = typeof entry.created_at === 'string' ? Date.parse(entry.created_at) : NaN;
        const day = Number.isFinite(ts) ? dayKey(ts, timeZone) : dayKey(Date.now(), timeZone);
        const usdRaw = pricing
          ? pricing.requestCostUsd({ model: rawModel, uncached, cacheRead, cacheWrite, output }, day)
          : 0;
        const usd = typeof usdRaw === 'number' && Number.isFinite(usdRaw) && usdRaw > 0 ? usdRaw : 0;

        subagents.uncached += uncached;
        subagents.cacheRead += cacheRead;
        subagents.cacheWrite += cacheWrite;
        subagents.output += output;
        subagents.total += total;
        subagents.cost += usd;
        subagents.requests += 1;
      }

      if (depth < maxDepth) {
        const grandChildIds = extractSubagentIds(entry);
        if (grandChildIds.length) enqueueChildren(grandChildIds, depth + 1);
      }
    }
  }

  return { compactions, composition, subagents };
}

export function analyzeQuotaPace(quotas, familyEvents, { now = Date.now() } = {}) {
  const items = Array.isArray(quotas?.items) ? quotas.items : [];
  const resolveId = q => q?.bucketId ?? q?.id;
  const hasDedicatedArgon = items.some(q => resolveId(q) === 'gemini-argon-wtu-weekly');
  const events = Array.isArray(familyEvents) ? familyEvents : [];
  const refNow = Number.isFinite(quotas?.savedAt) ? Math.min(now, quotas.savedAt) : now;
  const result = {};

  for (const quota of items) {
    const bucketId = resolveId(quota);
    if (!quota || !KNOWN_QUOTA_BUCKETS.has(bucketId)) continue;
    if (quota.disabled) continue;
    if (typeof quota.remaining !== 'number' || !Number.isFinite(quota.remaining) || quota.remaining < 0 || quota.remaining > 100) continue;
    if (typeof quota.resetTime !== 'number' || !Number.isFinite(quota.resetTime) || quota.resetTime <= now) continue;

    const windowKind = bucketId.endsWith('-5h') ? '5h' : 'weekly';
    const windowMs = windowKind === '5h' ? 5 * 3600000 : 7 * 86400000;
    const family = bucketId === 'gemini-argon-wtu-weekly'
      ? 'gemini-argon'
      : bucketId.startsWith('3p-') ? '3p' : 'gemini';
    const windowStart = quota.resetTime - windowMs;
    const elapsedFraction = Math.max(0, Math.min(1, (refNow - windowStart) / windowMs));
    const usedFraction = Math.max(0, Math.min(1, 1 - quota.remaining / 100));

    let status = null;
    let exhaustInSeconds = null;
    let projectedUsed = null;
    if (usedFraction >= 1) {
      status = 'exhausted';
      projectedUsed = elapsedFraction > 0 ? usedFraction / elapsedFraction : null;
      exhaustInSeconds = null;
    } else if (elapsedFraction >= 0.03 && usedFraction > 0) {
      projectedUsed = usedFraction / elapsedFraction;
      status = projectedUsed > 1.0 ? 'early' : projectedUsed >= 0.8 ? 'tight' : 'comfortable';
      exhaustInSeconds = status === 'early'
        ? Math.max(0, ((1 - usedFraction) * (refNow - windowStart) / usedFraction) / 1000)
        : null;
    }

    let observedTokens = 0;
    let observedCostUsd = 0;
    let observedRequests = 0;
    for (const ev of events) {
      if (!ev || typeof ev.ts !== 'number' || ev.ts < windowStart || ev.ts > refNow) continue;
      if (ev.family === family || (!hasDedicatedArgon && family === 'gemini' && ev.family === 'gemini-argon')) {
        observedTokens += posNum(ev.tokens);
        observedCostUsd += posNum(ev.cost);
        observedRequests += 1;
      }
    }

    const minUsedForMulti = windowKind === 'weekly' ? 0.02 : 0.03;
    const gatePassed = (usedFraction >= minUsedForMulti && observedRequests >= 5) ||
      (usedFraction >= 0.05 && observedRequests >= 1);

    let estimatedFullTokens = null;
    let estimatedFullUsd = null;
    if (gatePassed && observedTokens > 0) {
      estimatedFullTokens = observedTokens / usedFraction;
      estimatedFullUsd = observedCostUsd > 0 ? observedCostUsd / usedFraction : null;
    }

    result[bucketId] = {
      status,
      exhaustInSeconds,
      projectedUsed,
      observedTokens,
      observedCostUsd,
      estimatedFullTokens,
      estimatedFullUsd,
    };
  }

  return result;
}

export function mergeModelStats(rawModelStats, pricing, { limit = 6 } = {}) {
  if (!rawModelStats || typeof rawModelStats !== 'object') return [];
  const safeLimit = Number.isInteger(limit) && limit > 0 ? limit : 6;
  const aliases = pricing && typeof pricing.buildShortAliases === 'function'
    ? pricing.buildShortAliases(Object.keys(rawModelStats))
    : undefined;
  const groups = new Map();
  let grandTotal = 0;

  for (const [rawModel, stats] of Object.entries(rawModelStats)) {
    if (!stats || typeof stats !== 'object') continue;
    const tokens = posNum(stats.tokens);
    if (tokens <= 0) continue;
    const cacheRead = posNum(stats.cacheRead);
    const cacheBase = posNum(stats.cacheBase);
    const cost = posNum(stats.cost);

    let name;
    let tierName;
    if (pricing) {
      const parsed = pricing.parseModelTier(rawModel, aliases);
      name = parsed.fullName || cleanText(rawModel, 48) || 'Unknown';
      tierName = parsed.tier || 'Default';
    } else {
      name = cleanText(rawModel, 48) || 'Unknown';
      tierName = 'Default';
    }

    const key = name.toLowerCase();
    let group = groups.get(key);
    if (!group) {
      group = { name, tokens: 0, cacheRead: 0, cacheBase: 0, cost: 0, tiers: new Map() };
      groups.set(key, group);
    }
    group.tokens += tokens;
    group.cacheRead += cacheRead;
    group.cacheBase += cacheBase;
    group.cost += cost;
    group.tiers.set(tierName, (group.tiers.get(tierName) || 0) + tokens);
    grandTotal += tokens;
  }

  return [...groups.values()]
    .sort((a, b) => b.tokens - a.tokens)
    .slice(0, safeLimit)
    .map(group => ({
      name: group.name,
      tokens: group.tokens,
      cacheRead: group.cacheRead,
      cacheBase: group.cacheBase,
      cacheRate: group.cacheBase > 0 ? group.cacheRead / group.cacheBase * 100 : null,
      cost: group.cost,
      share: grandTotal > 0 ? group.tokens / grandTotal * 100 : 0,
      tiers: [...group.tiers.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([tier, tierTokens]) => ({
          tier,
          tokens: tierTokens,
          share: group.tokens > 0 ? tierTokens / group.tokens * 100 : 0,
        })),
    }));
}

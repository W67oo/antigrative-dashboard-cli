// Local usage ledger for the CLI status line.
// Only whitelisted numbers, model labels and state are stored, one file per
// conversation under a one-way key. No prompt text, IDs, paths or account data.
import { homedir } from 'node:os';
import { join } from 'node:path';
import { readFileSync, writeFileSync, renameSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { generating, busy, cleanText } from './metrics.mjs';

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

export function estimateBucketCost(entry, model, date = '') {
  const pricing = getPricing();
  if (!pricing || !entry || !model) return null;
  const cacheRead = entry.cacheRead || 0;
  const cacheWrite = entry.cacheWrite || 0;
  const cacheBase = entry.cacheBase || 0;
  const uncached = cacheBase > 0 ? Math.max(0, cacheBase - cacheRead - cacheWrite) : (entry.input || 0);
  const output = entry.output || 0;
  if (uncached <= 0 && cacheRead <= 0 && cacheWrite <= 0 && output <= 0) return null;
  const usd = pricing.requestCostUsd({
    model,
    uncached,
    cacheRead,
    cacheWrite,
    output,
    requests: Math.max(1, entry.requests || 1),
  }, date || dayKey(Date.now()));
  return typeof usd === 'number' && Number.isFinite(usd) && usd > 0 ? usd : null;
}

export function estimateDayCost(dayEntry, date = '', fallbackModel = null) {
  const pricing = getPricing();
  if (!pricing || !dayEntry) return 0;
  const effectiveDate = date || dayKey(Date.now());
  const models = Object.entries(dayEntry.models || {});
  const totalIn = models.reduce((sum, [, v]) => sum + (Number(v.input) || 0), 0);
  const totalOut = models.reduce((sum, [, v]) => sum + (Number(v.output) || 0), 0);
  const totalTok = totalIn + totalOut;
  if (!models.length || totalTok <= 0) {
    return estimateBucketCost(dayEntry, fallbackModel, effectiveDate) || 0;
  }
  const cacheRead = dayEntry.cacheRead || 0;
  const cacheWrite = dayEntry.cacheWrite || 0;
  const cacheBase = dayEntry.cacheBase || 0;
  const totalUncached = cacheBase > 0 ? Math.max(0, cacheBase - cacheRead - cacheWrite) : (dayEntry.input || 0);
  const totalReqs = Math.max(1, dayEntry.requests || 1);
  let usd = 0;
  for (const [model, v] of models) {
    const mIn = Number(v.input) || 0, mOut = Number(v.output) || 0;
    const tokShare = (mIn + mOut) / totalTok;
    const inShare = totalIn > 0 ? mIn / totalIn : tokShare;
    const reqEst = Math.max(1, Math.round(totalReqs * tokShare));
    const c = pricing.requestCostUsd({
      model,
      uncached: totalUncached * inShare,
      cacheRead: cacheRead * inShare,
      cacheWrite: cacheWrite * inShare,
      output: mOut,
      requests: reqEst,
    }, effectiveDate);
    if (typeof c === 'number' && Number.isFinite(c) && c > 0) usd += c;
  }
  return usd;
}

export const SCHEMA = 1;
const MAX_GAP = 120000;   // a single sample interval counts as generation for at most 2 minutes
const LATE_MS = 15000;    // totals arriving shortly after idle still belong to the finished turn
const DAY_LIMIT = 120;
const MODEL_LIMIT = 8;
const KEY = /^[a-f0-9]{24}$/;

export function dataDir({ env = process.env, home = homedir() } = {}) {
  return env.AG_PULSE_CLI_DATA || join(home, '.gemini', 'antigravity-cli', 'antigrative-dashboard-data');
}
const folder = dir => join(dir, 'conversations');

const tzFormatters = new Map();
function tzParts(time, timeZone = 'auto') {
  const d = new Date(time);
  if (!Number.isFinite(d.getTime())) {
    return { year: '1970', month: '01', day: '01', hour: 0 };
  }
  if (!timeZone || timeZone === 'auto') {
    return {
      year: String(d.getFullYear()),
      month: String(d.getMonth() + 1).padStart(2, '0'),
      day: String(d.getDate()).padStart(2, '0'),
      hour: d.getHours(),
    };
  }
  let fmt = tzFormatters.get(timeZone);
  if (!fmt) {
    try {
      fmt = new Intl.DateTimeFormat('en-CA', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        hour12: false,
      });
      tzFormatters.set(timeZone, fmt);
    } catch {
      return tzParts(time, 'auto');
    }
  }
  const parts = fmt.formatToParts(d);
  const map = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  const hourNum = Number(map.hour);
  return {
    year: map.year,
    month: map.month,
    day: map.day,
    hour: Number.isFinite(hourNum) ? hourNum % 24 : 0,
  };
}

export function dayKey(time, timeZone = 'auto') {
  const { year, month, day } = tzParts(time, timeZone);
  return `${year}-${month}-${day}`;
}

export function shiftDayKey(isoDate, deltaDays) {
  const [y, m, d] = String(isoDate || '').split('-').map(Number);
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return String(isoDate || '');
  const dt = new Date(Date.UTC(y, m - 1, d + (Number.isFinite(deltaDays) ? Math.trunc(deltaDays) : 0)));
  return dt.toISOString().slice(0, 10);
}

export function mmddKey(time, timeZone = 'auto') {
  const { month, day } = tzParts(time, timeZone);
  return `${month}/${day}`;
}

export function hourOf(time, timeZone = 'auto') {
  return tzParts(time, timeZone).hour;
}

// cacheBase = uncached input + cache read + cache write of requests whose cache data is complete.
export const bucket = () => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cacheBase: 0, cost: 0, requests: 0 });

function empty(key, now) {
  return { schema: SCHEMA, key, model: null, modelId: null, firstSeen: now, lastSeen: now, baseline: null, last: null,
    totals: null, request: null, context: null, quotas: null, observed: bucket(), genMs: 0,
    days: {}, turn: null, lastTurn: null, pendingTurn: null };
}

const delta = (current, previous) => current !== null && previous !== null && previous !== undefined && current >= previous
  ? current - previous : 0;

const hasTurnActivity = entry => !!(entry && (entry.input > 0 || entry.output > 0 || entry.requests > 0));

export function update(previous, metrics, key, now = Date.now(), { timeZone = 'auto' } = {}) {
  const record = previous && previous.schema === SCHEMA && previous.key === key ? structuredClone(previous) : empty(key, now);
  const last = record.last;
  const totals = metrics.totals || { input: null, output: null };
  const cost = metrics.cost?.usd ?? null;
  const usage = [metrics.inputTokens, metrics.outputTokens, metrics.cacheReadTokens, metrics.cacheCreationTokens];
  const usageKey = usage.map(value => value === null ? '' : value).join(',');
  const hasUsage = usage.some(value => value !== null && value > 0);

  // Totals already present the first time a conversation is seen (for example a
  // resumed conversation) are kept as a baseline and never attributed to a day.
  if (!last) record.baseline = { input: totals.input, output: totals.output, cost };
  const dIn = last ? delta(totals.input, last.input) : 0;
  const dOut = last ? delta(totals.output, last.output) : 0;
  const dCost = last ? delta(cost, last.cost) : 0;
  // A changed current_usage tuple marks a newly completed request.
  const request = last && hasUsage && usageKey !== last.usage
    ? { input: usage[0], output: usage[1], cacheRead: usage[2], cacheWrite: usage[3] } : null;
  const cacheComplete = request && request.input !== null && request.cacheRead !== null;
  const gen = last && generating(last.state) ? Math.max(0, Math.min(MAX_GAP, now - last.t)) : 0;
  const changed = dIn > 0 || dOut > 0 || dCost > 0 || request !== null;

  const add = target => {
    target.input += dIn; target.output += dOut; target.cost += dCost;
    if (request) {
      target.requests += 1;
      if (cacheComplete) {
        target.cacheRead += request.cacheRead;
        target.cacheWrite = (target.cacheWrite || 0) + (request.cacheWrite || 0);
        target.cacheBase += request.input + request.cacheRead + (request.cacheWrite || 0);
      }
    }
  };
  record.genMs += gen;
  if (changed) {
    add(record.observed);
    const day = record.days[dayKey(now, timeZone)] ||= { ...bucket(), models: {} };
    add(day);
    const model = cleanText(metrics.model || record.model || 'unknown', 48);
    if (day.models[model] || Object.keys(day.models).length < MODEL_LIMIT) {
      const entry = day.models[model] ||= { input: 0, output: 0 };
      entry.input += dIn; entry.output += dOut;
    }
  }

  // Turns: busy starts one; any non-busy state ends it.
  if (busy(metrics.state) && !record.turn) {
    record.turn = { start: now, ...bucket(), genMs: 0 };
    record.pendingTurn = null;
  }
  if (record.turn) {
    if (changed) add(record.turn);
    record.turn.genMs += gen;
    if (!busy(metrics.state)) {
      if (hasTurnActivity(record.turn)) {
        record.lastTurn = { ...record.turn, end: now };
        record.pendingTurn = null;
      } else {
        record.pendingTurn = { ...record.turn, end: now };
      }
      record.turn = null;
    }
  } else if (changed) {
    if (record.pendingTurn && now >= record.pendingTurn.end && now - record.pendingTurn.end < LATE_MS) {
      add(record.pendingTurn);
      if (hasTurnActivity(record.pendingTurn)) {
        record.lastTurn = record.pendingTurn;
        record.pendingTurn = null;
      }
    } else if (record.lastTurn && now >= record.lastTurn.end && now - record.lastTurn.end < LATE_MS) {
      add(record.lastTurn);
    }
  }
  if (record.pendingTurn && (now < record.pendingTurn.end || now - record.pendingTurn.end >= LATE_MS)) {
    record.pendingTurn = null;
  }

  record.last = { t: now, state: metrics.state, input: totals.input, output: totals.output, cost, usage: usageKey };
  record.lastSeen = now;
  record.model = metrics.model || record.model;
  record.modelId = metrics.modelId || record.modelId || null;
  record.totals = { input: totals.input, output: totals.output, cost, estimated: metrics.cost?.estimated === true };
  if (usage.some(value => value !== null)) record.request = { input: usage[0], output: usage[1], cacheRead: usage[2], cacheWrite: usage[3] };
  record.context = { usedPercentage: metrics.context?.usedPercentage ?? null, capacity: metrics.context?.capacity ?? null };
  if (metrics.quotas?.length) record.quotas = { savedAt: now, items: metrics.quotas.map(quota => ({ id: quota.id, bucketId: quota.bucketId ?? null,
    disabled: quota.disabled === true, remaining: quota.remaining,
    resetTime: quota.resetTime ?? (quota.resetInSeconds !== null ? now + quota.resetInSeconds * 1000 : null) })) };
  const days = Object.keys(record.days).sort();
  for (const day of days.slice(0, Math.max(0, days.length - DAY_LIMIT))) delete record.days[day];

  // Idle samples without new numbers do not need a write.
  const dirty = !last || changed || gen > 0 || metrics.state !== last.state || !previous;
  return { record, dirty };
}

const rate = (read, base) => base > 0 ? read / base * 100 : null;
const speed = (output, ms) => ms >= 2000 && output > 0 ? output / (ms / 1000) : null;

export function summarize(entry, now = Date.now(), model = null, { timeZone = 'auto' } = {}) {
  if (!entry) return null;
  const est = !entry.cost && model ? estimateBucketCost(entry, model, dayKey(entry.end ?? now, timeZone)) : null;
  return { input: entry.input, output: entry.output, cost: entry.cost || est || 0, costEstimated: !entry.cost && !!est,
    requests: entry.requests,
    cacheRate: rate(entry.cacheRead, entry.cacheBase), tps: speed(entry.output, entry.genMs),
    elapsed: (entry.end ?? now) - entry.start, end: entry.end ?? null };
}

export function stats(record, now = Date.now(), { timeZone = 'auto' } = {}) {
  if (!record) return null;
  const model = record.model || record.modelId || null;
  const sessionEst = !record.observed.cost && model ? estimateBucketCost(record.observed, model, dayKey(record.lastSeen || now, timeZone)) : null;
  return {
    session: { cacheRate: rate(record.observed.cacheRead, record.observed.cacheBase), tps: speed(record.observed.output, record.genMs),
      cost: record.observed.cost || sessionEst || 0, costEstimated: !record.observed.cost && !!sessionEst },
    turn: summarize(record.turn, now, model, { timeZone }), lastTurn: summarize(record.lastTurn, now, model, { timeZone }),
  };
}

export function load(dir, key) {
  if (!KEY.test(key || '')) return null;
  try {
    const value = JSON.parse(readFileSync(join(folder(dir), key + '.json'), 'utf8'));
    return value && value.schema === SCHEMA && value.key === key ? value : null;
  } catch { return null; }
}

function sweepTmpInDir(targetDir, maxAgeMs, now) {
  let removed = 0;
  try {
    for (const name of readdirSync(targetDir)) {
      if (!name.endsWith('.tmp')) continue;
      try {
        const file = join(targetDir, name);
        const st = statSync(file);
        if (st.isFile() && st.mtimeMs < now - maxAgeMs) {
          rmSync(file, { force: true });
          removed++;
        }
      } catch {}
    }
  } catch {}
  return removed;
}

export function cleanupStaleTmp(dir, maxAgeMs = 60000, now = Date.now()) {
  return sweepTmpInDir(folder(dir), maxAgeMs, now) + sweepTmpInDir(dir, maxAgeMs, now);
}

export function save(dir, record) {
  if (!KEY.test(record.key || '')) throw new Error('Invalid ledger key');
  mkdirSync(folder(dir), { recursive: true, mode: 0o700 });
  if (Math.random() < 0.05) cleanupStaleTmp(dir);
  const file = join(folder(dir), record.key + '.json');
  const temporary = `${file}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`;
  try {
    writeFileSync(temporary, JSON.stringify(record), { mode: 0o600 });
    renameSync(temporary, file);
  } finally { rmSync(temporary, { force: true }); }
}

export function loadAll(dir, { since = 0, limit = 1000 } = {}) {
  const convDir = folder(dir);
  let names = [];
  try { names = readdirSync(convDir).filter(name => KEY.test(name.slice(0, -5)) && name.endsWith('.json')); } catch { return []; }
  const entries = [];
  for (const name of names) {
    try {
      const st = statSync(join(convDir, name));
      if (st.isFile()) entries.push({ name, mtimeMs: st.mtimeMs });
    } catch {}
  }
  entries.sort((a, b) => b.mtimeMs - a.mtimeMs);
  const records = [];
  for (const { name } of entries.slice(0, limit * 2)) {
    const record = load(dir, name.slice(0, -5));
    if (record && record.lastSeen >= since) records.push(record);
  }
  return records.sort((a, b) => b.lastSeen - a.lastSeen).slice(0, limit);
}

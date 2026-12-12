import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

import {
  THEME_NAMES,
  BAR_STYLES,
  REPORT_STYLES,
  truncateAnsi,
  wrapAnsiLine,
  glyphCellWidth,
  textDisplayWidth,
} from '../theme.mjs';
import { toAscii, parseMenuCommand, isHelpTrigger } from '../common.mjs';
import { saveConfig, loadConfig, detectViewportWidth } from '../config.mjs';
import { update, stats, loadAll, cleanupStaleTmp, estimateBucketCost, shiftDayKey, dayKey } from '../ledger.mjs';
import { normalize, countdown, duration, compact, percentage } from '../metrics.mjs';
import { analyzeQuotaPace, mergeModelStats, inspectConversationTranscript } from '../analytics.mjs';
import { renderReport } from '../report.mjs';
import { renderHtmlReport } from '../html-report.mjs';
import { platformPaths } from '../../compat/platform.mjs';

const require = createRequire(import.meta.url);
const pricing = require('../../compat/pricing.cjs')();

const strip = text => text.replace(/\x1b\[[\d;]*m/g, '');
const hookScript = fileURLToPath(new URL('../hook.mjs', import.meta.url));
const usageScript = fileURLToPath(new URL('../usage.mjs', import.meta.url));
const statuslineScript = fileURLToPath(new URL('../statusline.mjs', import.meta.url));

test('canonical ordering, zh-TW aliases, prototype safety, and reserved trigger protection', () => {
  assert.deepEqual(THEME_NAMES, ['tokyo', 'catppuccin', 'emerald', 'mono', 'default']);
  assert.deepEqual(BAR_STYLES, ['smooth', 'block', 'pill', 'dots']);
  assert.deepEqual(REPORT_STYLES, ['card', 'plain']);

  assert.equal(isHelpTrigger('#說明'), true);
  assert.deepEqual(parseMenuCommand('＃選單 主題 翡翠'), { kind: 'theme', rawValue: '翡翠', resolved: 'emerald' });
  assert.deepEqual(parseMenuCommand('#m b 膠囊'), { kind: 'bar', rawValue: '膠囊', resolved: 'pill' });
  assert.deepEqual(parseMenuCommand('#m s 簡潔'), { kind: 'style', rawValue: '簡潔', resolved: 'plain' });

  // Prototype property names must resolve to __invalid__, never Object.prototype methods.
  assert.deepEqual(parseMenuCommand('#m t toString'), { kind: 'theme', rawValue: 'toString', resolved: '__invalid__' });
  assert.deepEqual(parseMenuCommand('#m b constructor'), { kind: 'bar', rawValue: 'constructor', resolved: '__invalid__' });
  assert.deepEqual(parseMenuCommand('#m s valueOf'), { kind: 'style', rawValue: 'valueOf', resolved: '__invalid__' });

  // #m t r resets only theme back to default ('tokyo'), not all config.
  assert.deepEqual(parseMenuCommand('#m t r'), { kind: 'theme', rawValue: 'r', resolved: 'tokyo' });

  const dir = mkdtempSync(join(tmpdir(), 'pulse-audit-cfg-'));
  try {
    assert.throws(() => saveConfig({ triggers: ['#m'] }, { dir }));
    assert.throws(() => saveConfig({ thresholds: { contextWarn: 95, contextDanger: 90 } }, { dir }));
    assert.throws(() => saveConfig({ limits: { reportDays: 999 } }, { dir }));
    assert.throws(() => saveConfig({ update: { forkRepo: 'bad repo' } }, { dir }));
    assert.equal(detectViewportWidth({ dir, env: { AG_PULSE_CLI_WIDTH: '24' }, chromeMargin: 4 }), 20);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('toAscii replaces all smooth-bar partial blocks, em-dash, and left arrow; ANSI wrap/width edge cases hold', () => {
  const converted = toAscii('█▉▊▋▌▍▎▏░—←');
  assert.doesNotMatch(converted, /[█▉▊▋▌▍▎▏░—←]/);
  assert.equal(converted, '#=======--<');

  // Text-presentation symbol 🗜 (U+1F5DC) is 1 cell wide unless paired with FE0F.
  assert.equal(glyphCellWidth('🗜'), 1);
  assert.equal(glyphCellWidth('🚀'), 2);
  assert.equal(glyphCellWidth(''), 0);

  // wrapAnsiLine avoids phantom blank lines on trailing whitespace and handles 0;36 compound resets.
  const wrapped = wrapAnsiLine('1234567890 ', 10);
  assert.deepEqual(wrapped, ['1234567890']);

  const compound = wrapAnsiLine('\x1b[0;36mhello world test\x1b[0m', 12);
  assert.equal(compound.length, 2);
  for (const line of compound) assert.ok(textDisplayWidth(line) <= 12);

  // truncateAnsi preserves color on ellipsis and emits no dangling ANSI.
  const trunc = truncateAnsi('abc\x1b[36m中文测试\x1b[0m', 5);
  assert.ok(textDisplayWidth(trunc) <= 5);
  assert.doesNotMatch(trunc, /\x1b\[36m\x1b\[0m/);
});

test('hook.mjs recolors default-theme 2;39m borders and skips invocationNum > 0', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pulse-audit-hook-'));
  try {
    saveConfig({ theme: 'default', hookBaseColor: 'green' }, { dir });
    const env = { ...process.env, TERM: 'xterm-256color', AG_PULSE_CLI_DATA: dir };
    delete env.NO_COLOR;

    const midTurn = JSON.parse(spawnSync(process.execPath, [hookScript], {
      input: JSON.stringify({ conversationId: 'c1', lastUserInput: '#h', invocationNum: 1 }),
      encoding: 'utf8',
      env,
    }).stdout);
    assert.deepEqual(midTurn, {});

    const res = JSON.parse(spawnSync(process.execPath, [hookScript], {
      input: JSON.stringify({ conversationId: 'c1', lastUserInput: '#h', invocationNum: 0 }),
      encoding: 'utf8',
      env,
    }).stdout);
    const msg = res.injectSteps?.[0]?.errorMessage?.userMessage || '';
    assert.match(msg, /\x1b\[2;32m/);
    assert.doesNotMatch(msg, /\x1b\[[0-9;]*39m/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('usage.mjs emits zero ANSI when piped and supports --watch/--html conflict rejection', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pulse-audit-usage-'));
  try {
    const env = { ...process.env, TERM: 'xterm-256color', AG_PULSE_CLI_DATA: dir, AG_PULSE_CLI_BRAIN: join(dir, 'brain') };
    delete env.NO_COLOR;
    delete env.FORCE_COLOR;
    const piped = spawnSync(process.execPath, [usageScript, '--language', 'zh-CN'], { encoding: 'utf8', env });
    assert.equal(piped.status, 0);
    assert.doesNotMatch(piped.stdout, /\x1b/);

    const badCombo = spawnSync(process.execPath, [usageScript, '--watch', '--html'], { encoding: 'utf8', env });
    assert.equal(badCombo.status, 1);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('pricing, metrics, ledger DST/mtime/turn/cleanup, and analytics fixes hold', () => {
  // gpt-oss-120b matches pricing rule
  const ossCost = pricing.requestCostUsd({ model: 'gpt-oss-120b', uncached: 1_000_000, cacheRead: 0, cacheWrite: 0, output: 0 }, '2026-12-12');
  assert.equal(ossCost, 0.15);

  // Multi-request bucket avoids false longAt escalation (Gemini 2.5 Pro > 200k per req = 2x, across 10 reqs = 25k avg = base)
  const bucketCost = estimateBucketCost({ input: 250_000, output: 0, cacheRead: 0, cacheWrite: 0, cacheBase: 250_000, requests: 10 }, 'gemini-2.5-pro', '2026-12-12');
  assert.ok(bucketCost && bucketCost < 0.4, `expected base tier (~0.3125), got ${bucketCost}`);

  // metrics edge guards
  assert.equal(countdown({ resetTime: undefined, resetInSeconds: 120 }), '2m');
  assert.equal(duration(-5000), '0s');
  assert.equal(compact(NaN), '--');
  assert.equal(percentage(Infinity), '--');

  // DST shiftDayKey does not skip/duplicate calendar days
  const springForwardNy = Date.parse('2026-03-09T04:30:00Z'); // 2026-03-09 00:30 EDT in America/New_York
  const todayNy = dayKey(springForwardNy, 'America/New_York');
  assert.equal(todayNy, '2026-03-09');
  assert.equal(shiftDayKey(todayNy, -1), '2026-03-08');

  // Turn closes on non-idle states (error) and late totals promote pendingTurn without mutating prior lastTurn
  const mBusy = normalize({ model: { id: 'gemini-3-flash' }, agent_state: 'working', context_window: { total_input_tokens: 100, total_output_tokens: 10 } });
  let { record } = update(null, mBusy, 'a'.repeat(24), 1000);
  const mErr = normalize({ model: { id: 'gemini-3-flash' }, agent_state: 'error', context_window: { total_input_tokens: 100, total_output_tokens: 10 } });
  record = update(record, mErr, 'a'.repeat(24), 2000).record;
  assert.equal(record.turn, null);
  const mLate = normalize({ model: { id: 'gemini-3-flash' }, agent_state: 'idle', context_window: { total_input_tokens: 600, total_output_tokens: 60 } });
  record = update(record, mLate, 'a'.repeat(24), 5000).record;
  assert.equal(record.lastTurn?.input, 500);
  assert.equal(record.lastTurn?.output, 50);

  // loadAll sorts by mtimeMs before limit slicing; cleanupStaleTmp sweeps root + conversations
  const dir = mkdtempSync(join(tmpdir(), 'pulse-audit-ledger-'));
  try {
    mkdirSync(join(dir, 'conversations'), { recursive: true });
    writeFileSync(join(dir, 'config.json.99.tmp'), '{}');
    writeFileSync(join(dir, 'conversations', 'a'.repeat(24) + '.json.99.tmp'), '{}');
    const staleAt = new Date(Date.now() - 120000);
    utimesSync(join(dir, 'config.json.99.tmp'), staleAt, staleAt);
    utimesSync(join(dir, 'conversations', 'a'.repeat(24) + '.json.99.tmp'), staleAt, staleAt);
    assert.equal(cleanupStaleTmp(dir, 60000), 2);

    const kOld = '1'.repeat(24);
    const kNew = 'f'.repeat(24);
    writeFileSync(join(dir, 'conversations', kOld + '.json'), JSON.stringify({ schema: 1, key: kOld, lastSeen: 1000, observed: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cacheBase: 0, cost: 0, requests: 0 }, days: {} }));
    writeFileSync(join(dir, 'conversations', kNew + '.json'), JSON.stringify({ schema: 1, key: kNew, lastSeen: 9000, observed: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cacheBase: 0, cost: 0, requests: 0 }, days: {} }));
    utimesSync(join(dir, 'conversations', kOld + '.json'), new Date(1000), new Date(1000));
    utimesSync(join(dir, 'conversations', kNew + '.json'), new Date(900000), new Date(900000));
    const loaded = loadAll(dir, { limit: 1 });
    assert.equal(loaded[0].key, kNew);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  // analytics: structured subagent content + exhausted quota + dynamic model aliases
  const bDir = mkdtempSync(join(tmpdir(), 'pulse-audit-ana-'));
  try {
    const childId = '11111111-2222-3333-4444-555555555555';
    mkdirSync(join(bDir, 'root-conv', '.system_generated', 'logs'), { recursive: true });
    mkdirSync(join(bDir, childId, '.system_generated', 'logs'), { recursive: true });
    writeFileSync(join(bDir, 'root-conv', '.system_generated', 'logs', 'transcript.jsonl'), JSON.stringify({
      type: 'TOOL_RESULT',
      content: { result: { message: `Created the following subagent: {"conversationId":"${childId}"}` } },
    }) + '\n');
    writeFileSync(join(bDir, childId, '.system_generated', 'logs', 'transcript.jsonl'), JSON.stringify({
      type: 'PLANNER_RESPONSE',
      model: 'gemini-3-flash',
      created_at: '2026-12-12T00:00:00Z',
      input_tokens: 1000,
      cache_read_tokens: 500,
      output_tokens: 200,
    }) + '\n');
    const ana = inspectConversationTranscript(bDir, 'root-conv');
    assert.equal(ana.subagents.count, 1);
    assert.equal(ana.subagents.total, 1700);
  } finally {
    rmSync(bDir, { recursive: true, force: true });
  }

  const pace = analyzeQuotaPace(
    { savedAt: 1000 + 3600_000, items: [{ id: 'gemini-5h', remaining: 0, resetTime: 1000 + 5 * 3600_000 }] },
    [],
    { now: 1000 + 3600_000 }
  );
  assert.equal(pace['gemini-5h'].status, 'exhausted');
  assert.equal(pace['gemini-5h'].exhaustInSeconds, null);

  const merged = mergeModelStats({
    'gemini-4-krypton-high': { tokens: 100, cacheRead: 50, cacheBase: 100, cost: 0.1 },
    'Orchestrator (Krypton)': { tokens: 50, cacheRead: 25, cacheBase: 50, cost: 0.05 },
  }, pricing);
  assert.equal(merged.length, 1); // dynamic codename alias merges Orchestrator into Gemini 4 Krypton
  assert.equal(merged[0].name, 'Gemini 4 Krypton');
  assert.equal(merged[0].tiers.length, 2);

  // platformPaths survives JSON null in settings.json
  const pDir = mkdtempSync(join(tmpdir(), 'pulse-audit-plat-'));
  try {
    mkdirSync(join(pDir, 'AntigravityPulse'), { recursive: true });
    writeFileSync(join(pDir, 'AntigravityPulse', 'settings.json'), 'null');
    const paths = platformPaths({ platform: 'linux', home: pDir, env: { XDG_DATA_HOME: pDir, XDG_CONFIG_HOME: pDir } });
    assert.ok(paths.profile.includes('Antigravity'));
  } finally {
    rmSync(pDir, { recursive: true, force: true });
  }
});

test('report.mjs fixes narrow column collisions, combines cost+estCost, and html-report uses theme vars & savedAt timezone', () => {
  const sampleReport = {
    now: Date.parse('2026-12-12T12:00:00Z'),
    isCurrent: true,
    hasData: true,
    source: 'ledger',
    timeZone: 'Asia/Shanghai',
    reportDays: 10,
    conversation: {
      model: 'gemini-3-flash',
      totals: { input: 5000, output: 1000, cost: 0, estimated: false },
      context: { usedPercentage: 78.5, capacity: 1000000 },
      genMs: 3000,
      observed: { cacheRead: 0, cacheBase: 0 },
      requestRate: null,
      session: { cacheRate: null, tps: 50 },
      turn: null,
      lastTurn: null,
      partial: false,
    },
    ranges: {
      today: { input: 1000, output: 500, total: 1500, cacheRead: 0, cacheBase: 0, cost: 0.10, estCost: 1.50, conversations: 19, models: {} },
      week: { input: 1000, output: 500, total: 1500, cacheRead: 0, cacheBase: 0, cost: 0.10, estCost: 1.50, conversations: 19, models: {} },
      fortnight: { input: 2000, output: 1000, total: 251100000, cacheRead: 0, cacheBase: 0, cost: 0, estCost: 34.50, conversations: 19, models: {} },
      month: { input: 2000, output: 1000, total: 512300000, cacheRead: 0, cacheBase: 0, cost: 0, estCost: 60.00, conversations: 25, models: {} },
    },
    daily: Array.from({ length: 10 }, (_, i) => (i + 1) * 1000),
    quotas: {
      savedAt: Date.parse('2026-12-11T17:00:00Z'), // 2026-12-12 01:00 in Asia/Shanghai
      items: [{ id: 'gemini-5h', bucketId: 'gemini-5h', remaining: 80, resetTime: Date.parse('2026-12-12T16:00:00Z'), disabled: false }],
    },
  };

  for (const w of [32, 36, 42, 48]) {
    const out = strip(renderReport(sampleReport, { language: 'zh-CN', reportStyle: 'card', width: w }));
    assert.doesNotMatch(out, /天\d/);
    assert.doesNotMatch(out, /\$\d+\.\d{2}\d/);
    assert.match(out, /≈\$1\.60/); // 0.10 cost + 1.50 estCost combined!
  }

  const html = renderHtmlReport(sampleReport, { language: 'zh-CN', theme: 'emerald', timeZone: 'Asia/Shanghai' });
  assert.match(html, /#061510/); // emerald bg
  assert.doesNotMatch(html, /#5e81db|#1c1d24|#383c4c/);
  assert.match(html, /近 10 天/);
  assert.match(html, /2026-12-12 01:00:00/); // savedAt in Asia/Shanghai!
});

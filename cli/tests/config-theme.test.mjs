import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  THEME_NAMES,
  BAR_STYLES,
  getTheme,
  renderBarStrings,
  renderSegmentedBar,
  renderHeatSparkline,
  renderRailCard,
} from '../theme.mjs';
import {
  DEFAULT_CONFIG,
  loadConfig,
  saveConfig,
  resetConfig,
  resolveHookColor,
  isValidTimezone,
  isValidColorSpec,
  saveViewportWidth,
  detectViewportWidth,
  viewportPath,
} from '../config.mjs';
import { parseMenuCommand, isHelpTrigger } from '../common.mjs';
import { dayKey, mmddKey, hourOf } from '../ledger.mjs';
import { render, displayWidth } from '../render.mjs';
import { normalize } from '../metrics.mjs';
import { previewPayload, previewStats } from '../samples.mjs';
import { renderReport } from '../report.mjs';

const strip = text => text.replace(/\x1b\[[\d;]*m/g, '');
const hookScript = fileURLToPath(new URL('../hook.mjs', import.meta.url));
const statuslineScript = fileURLToPath(new URL('../statusline.mjs', import.meta.url));
const menuScript = fileURLToPath(new URL('../menu.mjs', import.meta.url));

test('config.mjs loads defaults, validates patches, handles corrupted JSON, and honors env overrides', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pulse-cfg-'));
  try {
    const emptyEnv = { ...process.env };
    for (const k of Object.keys(emptyEnv)) if (k.startsWith('AG_PULSE_CLI_')) delete emptyEnv[k];

    const initial = loadConfig({ dir, env: emptyEnv });
    assert.equal(initial.theme, 'tokyo');
    assert.equal(initial.barStyle, 'smooth');
    assert.equal(initial.reportStyle, 'card');
    assert.equal(initial.timezone, 'auto');
    assert.deepEqual(initial.triggers, DEFAULT_CONFIG.triggers);

    const saved = saveConfig({
      theme: 'catppuccin',
      barStyle: 'pill',
      reportStyle: 'plain',
      hookBaseColor: 'green',
      timezone: 'Asia/Shanghai',
      triggers: ['#usage', '#stat'],
      hidden: ['cost'],
    }, { dir });
    assert.equal(saved.theme, 'catppuccin');
    assert.equal(saved.barStyle, 'pill');
    assert.equal(saved.timezone, 'Asia/Shanghai');

    const loaded = loadConfig({ dir, env: { ...emptyEnv, AG_PULSE_CLI_THEME: 'emerald', AG_PULSE_CLI_TZ: 'UTC' } });
    assert.equal(loaded.theme, 'emerald');
    assert.equal(loaded.timezone, 'UTC');
    assert.equal(loaded.barStyle, 'pill');

    // Corrupted JSON falls back cleanly to defaults without throwing.
    writeFileSync(join(dir, 'config.json'), '{not-valid-json');
    const recovered = loadConfig({ dir, env: emptyEnv });
    assert.equal(recovered.theme, 'tokyo');

    // Validation rejects invalid timezone, theme, and ANSI injection.
    assert.equal(isValidTimezone('Invalid/Zone_Name'), false);
    assert.equal(isValidTimezone('Asia/Shanghai'), true);
    assert.equal(isValidColorSpec('32;1'), true);
    assert.equal(isValidColorSpec('32m\x1b]0;bad'), false);
    assert.throws(() => saveConfig({ theme: 'unknown-theme' }, { dir }));
    assert.throws(() => saveConfig({ timezone: 'Not/A_Zone' }, { dir }));
    assert.throws(() => saveConfig({ hookBaseColor: '31m\n' }, { dir }));

    const reset = resetConfig({ dir });
    assert.equal(reset.theme, 'tokyo');
    assert.equal(reset.barStyle, 'smooth');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('theme.mjs renders all bar styles, segmented bars, heat sparklines, and left-rail cards cleanly', () => {
  for (const name of THEME_NAMES) {
    const t = getTheme(name);
    assert.equal(t.name, name);
    assert.ok(t.primary && t.accent && t.htmlVars?.accent);
  }
  for (const style of BAR_STYLES) {
    for (const pct of [0, 33.3, 66.7, 100]) {
      const { filled, empty } = renderBarStrings(pct, 8, { style, ascii: false });
      assert.equal(displayWidth(filled + empty), 8, `style=${style} pct=${pct}`);
      const asciiBar = renderBarStrings(pct, 8, { style, ascii: true });
      assert.equal(displayWidth(asciiBar.filled + asciiBar.empty), 8);
      assert.doesNotMatch(asciiBar.filled + asciiBar.empty, /[█░▁-▉▰▱○]/);
    }
  }

  const seg = renderSegmentedBar([
    { pct: 25, code: '34', asciiChar: 'U' },
    { pct: 45, code: '35', asciiChar: 'R' },
    { pct: 20, code: '33', asciiChar: 'T' },
    { pct: 10, code: '32', asciiChar: 'S' },
  ], 14, { color: true, ascii: false });
  assert.equal(displayWidth(strip(seg)), 14);
  const segAscii = renderSegmentedBar([
    { pct: 50, code: '34', asciiChar: 'U' },
    { pct: 50, code: '35', asciiChar: 'R' },
  ], 10, { color: false, ascii: true });
  assert.equal(segAscii, 'UUUUURRRRR');

  const spark = renderHeatSparkline([0, 10, 50, 100], { theme: getTheme('tokyo'), color: true, sqrt: true });
  assert.equal(displayWidth(strip(spark)), 4);
  assert.match(spark, /\x1b\[38;2;/);

  const card = renderRailCard('当前会话', ' · Gemini 4 Neon', ['Token  ↑1K · ↓2K'], {
    width: 48,
    theme: getTheme('tokyo'),
    color: true,
    ascii: false,
  });
  assert.equal(card.length, 3);
  assert.match(strip(card[0]), /^╭─ 当前会话 · Gemini 4 Neon ─+$/);
  assert.match(strip(card[1]), /^│ Token  ↑1K · ↓2K$/);
  assert.match(strip(card[2]), /^╰─+$/);

  const asciiCard = renderRailCard('Current', '', ['Line 1'], { width: 32, theme: getTheme('tokyo'), color: false, ascii: true });
  assert.doesNotMatch(asciiCard.join('\n'), /[╭╮╰╯│─█░▁-▉▰▱○]/);
});

test('timezone helper converts UTC and Asia/Shanghai across midnight boundaries', () => {
  // 2026-12-11T17:30:00Z -> UTC: 2026-12-11 17:00, Asia/Shanghai (+8): 2026-12-12 01:00
  const ts = Date.parse('2026-12-11T17:30:00.000Z');
  assert.equal(dayKey(ts, 'UTC'), '2026-12-11');
  assert.equal(mmddKey(ts, 'UTC'), '12/11');
  assert.equal(hourOf(ts, 'UTC'), 17);
  assert.equal(dayKey(ts, 'Asia/Shanghai'), '2026-12-12');
  assert.equal(mmddKey(ts, 'Asia/Shanghai'), '12/12');
  assert.equal(hourOf(ts, 'Asia/Shanghai'), 1);
});

test('statusline and card report render cleanly in Tokyo TrueColor and safe ASCII modes', () => {
  const metrics = normalize(previewPayload());
  const styled = render(metrics, {
    language: 'zh-CN',
    width: 110,
    color: true,
    theme: 'tokyo',
    barStyle: 'smooth',
    stats: previewStats(),
  });
  assert.match(styled, /\x1b\[1;38;2;125;207;255m/);
  assert.doesNotMatch(styled, /\x1b\[4[0-9]m/);

  const hiddenTokens = render(metrics, {
    language: 'zh-CN',
    width: 110,
    color: false,
    barHidden: ['tokens', 'cost', 'hint'],
    stats: previewStats(),
  });
  assert.doesNotMatch(hiddenTokens, /Token |#usage|\$/);

  const reportAscii = renderReport({
    now: Date.parse('2026-12-12T00:00:00Z'),
    isCurrent: true,
    hasData: true,
    source: 'transcript',
    timeZone: 'UTC',
    reportDays: 14,
    conversation: {
      model: 'Gemini 4 Neon',
      totals: { input: 1000, output: 500, cost: 0.12, estimated: true },
      context: { usedPercentage: 45, capacity: 100000 },
      genMs: 5000,
      observed: { cacheRead: 2000, cacheBase: 3000 },
      requestRate: 50,
      session: { cacheRate: 66.7, tps: 80 },
      turn: null,
      lastTurn: null,
      partial: false,
    },
    conversationAnalysis: {
      compactions: 1,
      composition: { userPct: 20, assistantPct: 40, toolPct: 30, systemPct: 10, totalChars: 1000 },
      subagents: { count: 0 },
    },
    ranges: {
      today: { input: 100, output: 50, total: 150, cacheRead: 50, cacheBase: 100, cost: 0, estCost: 0.01, conversations: 1, models: {} },
      week: { input: 200, output: 100, total: 300, cacheRead: 100, cacheBase: 200, cost: 0, estCost: 0.02, conversations: 1, models: {} },
      fortnight: { input: 300, output: 150, total: 450, cacheRead: 150, cacheBase: 300, cost: 0, estCost: 0.03, conversations: 1, models: {} },
      month: { input: 400, output: 200, total: 600, cacheRead: 200, cacheBase: 400, cost: 0, estCost: 0.04, conversations: 1, models: {} },
    },
    daily: Array.from({ length: 14 }, (_, i) => i * 100),
    hourly: Array.from({ length: 24 }, (_, i) => i * 50),
  }, {
    language: 'zh-CN',
    color: true,
    ascii: true,
    theme: 'tokyo',
    barStyle: 'smooth',
    reportStyle: 'card',
  });
  assert.doesNotMatch(reportAscii, /[╭╮╰╯│─█░▁-▉▰▱○▸◈⚡◷→–🗜]/);
  assert.match(strip(reportAscii), /\+- 当前会话/);
});

test('hook.mjs respects custom triggers and configurable hookBaseColor', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pulse-hook-'));
  try {
    const brain = join(dir, 'antigravity-cli', 'brain');
    const conv = join(brain, 'conv-1', '.system_generated', 'logs');
    mkdirSync(conv, { recursive: true });
    writeFileSync(join(conv, 'transcript.jsonl'), JSON.stringify({
      type: 'PLANNER_RESPONSE',
      model: 'gemini-3-flash',
      created_at: new Date().toISOString(),
      input_tokens: 100,
      cache_read_tokens: 200,
      output_tokens: 50,
    }) + '\n');

    assert.equal(resolveHookColor('auto', getTheme('tokyo')), '38;2;192;202;245');
    assert.equal(resolveHookColor('green', getTheme('tokyo')), '32');

    const env = {
      ...process.env,
      TERM: 'xterm-256color',
      AG_PULSE_CLI_DATA: dir,
      AG_PULSE_CLI_HOOK_COLOR: 'green',
      AG_PULSE_CLI_TRIGGERS: '#stat',
    };
    delete env.NO_COLOR;

    const hit = spawnSync(process.execPath, [hookScript], {
      input: JSON.stringify({
        conversationId: 'conv-1',
        transcriptPath: join(conv, 'transcript.jsonl'),
        lastUserInput: '#stat',
      }),
      encoding: 'utf8',
      env,
    });
    assert.equal(hit.status, 0);
    const out = JSON.parse(hit.stdout);
    const msg = out.injectSteps?.[0]?.errorMessage?.userMessage || '';
    assert.match(msg, /\x1b\[32m/);
    assert.match(msg, /╭─/);

    const miss = spawnSync(process.execPath, [hookScript], {
      input: JSON.stringify({ conversationId: 'conv-1', lastUserInput: '##', transcriptPath: join(conv, 'transcript.jsonl') }),
      encoding: 'utf8',
      env,
    });
    assert.equal(miss.stdout.trim(), '{}');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('lifecycle.py resolves fork and upstream dynamically without hardcoded repos', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pulse-upd-'));
  try {
    writeFileSync(join(dir, 'package.json'), JSON.stringify({
      version: '0.9.99-test',
      repository: { type: 'git', url: 'https://github.com/example-owner/example-fork.git' },
      upstream: 'example-upstream/antigrative-dashboard',
    }));
    const lifecyclePath = fileURLToPath(new URL('../lifecycle.py', import.meta.url));
    const py = `
import importlib.util, os
spec = importlib.util.spec_from_file_location('lc', ${JSON.stringify(lifecyclePath)})
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
pkg = m.read(m.Path(${JSON.stringify(dir)}) / 'package.json')
print('|'.join(m._resolve_update_sources(m.Path(${JSON.stringify(dir)}), m.Path(${JSON.stringify(dir)}), pkg)))
`;
    const pyBin = process.platform === 'win32' ? 'python' : 'python3';
    const res = spawnSync(pyBin, ['-c', py], { encoding: 'utf8' });
    assert.equal(res.status, 0, res.stderr);
    assert.equal(res.stdout.trim(), 'example-owner/example-fork|main|example-upstream/antigrative-dashboard');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('parseMenuCommand & isHelpTrigger support unified #m/#menu shortcuts and leave other prompts untouched', () => {
  assert.equal(isHelpTrigger('#help'), true);
  assert.equal(isHelpTrigger('#h'), true);
  assert.equal(isHelpTrigger('#帮助'), true);
  assert.equal(isHelpTrigger('#help me fix this'), false);

  assert.deepEqual(parseMenuCommand('#m'), { kind: 'menu', rawValue: null, resolved: null });
  assert.deepEqual(parseMenuCommand('#menu'), { kind: 'menu', rawValue: null, resolved: null });
  assert.deepEqual(parseMenuCommand('#m 2'), { kind: 'theme', rawValue: '2', resolved: 'catppuccin' });
  assert.deepEqual(parseMenuCommand('#m catppuccin'), { kind: 'theme', rawValue: 'catppuccin', resolved: 'catppuccin' });
  assert.deepEqual(parseMenuCommand('#m t'), { kind: 'theme', rawValue: 't', resolved: '__next__' });
  assert.deepEqual(parseMenuCommand('#m t 3'), { kind: 'theme', rawValue: '3', resolved: 'emerald' });
  assert.deepEqual(parseMenuCommand('#m b'), { kind: 'bar', rawValue: 'b', resolved: '__next__' });
  assert.deepEqual(parseMenuCommand('#m b 3'), { kind: 'bar', rawValue: '3', resolved: 'pill' });
  assert.deepEqual(parseMenuCommand('#m pill'), { kind: 'bar', rawValue: 'pill', resolved: 'pill' });
  assert.deepEqual(parseMenuCommand('#m s'), { kind: 'style', rawValue: 's', resolved: '__next__' });
  assert.deepEqual(parseMenuCommand('#m s 2'), { kind: 'style', rawValue: '2', resolved: 'plain' });
  assert.deepEqual(parseMenuCommand('#m plain'), { kind: 'style', rawValue: 'plain', resolved: 'plain' });
  assert.deepEqual(parseMenuCommand('#m r'), { kind: 'reset', rawValue: 'r', resolved: '__reset__' });
  assert.deepEqual(parseMenuCommand('#m reset'), { kind: 'reset', rawValue: 'reset', resolved: '__reset__' });
  assert.deepEqual(parseMenuCommand('#m invalid'), { kind: 'menu', rawValue: 'invalid', resolved: '__invalid__' });

  assert.equal(parseMenuCommand('#t'), null);
  assert.equal(parseMenuCommand('#bar'), null);
  assert.equal(parseMenuCommand('#s'), null);
  assert.equal(parseMenuCommand('#m foo bar'), null);
  assert.equal(parseMenuCommand('#menu please help me'), null);
});

test('hook.mjs handles #help/#h and unified #m/#menu switching cleanly', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pulse-menu-hook-'));
  try {
    const env = { ...process.env, TERM: 'xterm-256color', AG_PULSE_CLI_DATA: dir };
    delete env.NO_COLOR;
    delete env.AG_PULSE_CLI_THEME;
    delete env.AG_PULSE_CLI_BAR_STYLE;
    delete env.AG_PULSE_CLI_REPORT_STYLE;

    const runHook = (lastUserInput, extraEnv = {}) => spawnSync(process.execPath, [hookScript], {
      input: JSON.stringify({ conversationId: 'conv-menu', lastUserInput }),
      encoding: 'utf8',
      env: { ...env, ...extraEnv },
    });

    // 1. #help & #h list the 3 unified commands; #help me passes through
    const helpOut = JSON.parse(runHook('#h').stdout);
    const helpMsg = strip(helpOut.injectSteps?.[0]?.errorMessage?.userMessage || '');
    assert.match(helpMsg, /#usage \/ #u/);
    assert.match(helpMsg, /#m \/ #menu/);
    assert.match(helpMsg, /#h \/ #help/);
    assert.equal(runHook('#help me please').stdout.trim(), '{}');

    // 2. Old separate commands (#t, #bar, #s) now pass through untouched
    assert.equal(runHook('#t').stdout.trim(), '{}');
    assert.equal(runHook('#bar').stdout.trim(), '{}');
    assert.equal(runHook('#s').stdout.trim(), '{}');

    // 3. Bare #m renders menu with numbered themes
    const menuOut = JSON.parse(runHook('#m').stdout);
    const menuMsg = strip(menuOut.injectSteps?.[0]?.errorMessage?.userMessage || '');
    assert.match(menuMsg, /\[1\] tokyo/);
    assert.match(menuMsg, /\[2\] catppuccin/);

    // 4. Switch via #m 2 -> catppuccin, then #m t -> cycles to emerald
    const catOut = JSON.parse(runHook('#m 2').stdout);
    const catMsg = catOut.injectSteps?.[0]?.errorMessage?.userMessage || '';
    assert.match(catMsg, /\x1b\[1;38;2;166;227;161m/);
    assert.equal(loadConfig({ dir, env }).theme, 'catppuccin');

    runHook('#m t');
    assert.equal(loadConfig({ dir, env }).theme, 'emerald');

    // 5. Switch bar & layout via #m b 3 and #m s 2
    runHook('#m b 3');
    runHook('#m s 2');
    const updated = loadConfig({ dir, env });
    assert.equal(updated.barStyle, 'pill');
    assert.equal(updated.reportStyle, 'plain');

    // 6. ASCII mode on #help emits zero risky Unicode chars
    const asciiHelp = JSON.parse(runHook('#help', { AG_PULSE_CLI_GLYPHS: 'ascii' }).stdout);
    const asciiHelpMsg = strip(asciiHelp.injectSteps?.[0]?.errorMessage?.userMessage || '');
    assert.doesNotMatch(asciiHelpMsg, /[╭╮╰╯│─█░▁-▉▰▱○▸◈⚡◷→–✓×]/);

    // 7. #m r resets defaults
    runHook('#m r');
    const resetCfg = loadConfig({ dir, env });
    assert.equal(resetCfg.theme, 'tokyo');
    assert.equal(resetCfg.barStyle, 'smooth');
    assert.equal(resetCfg.reportStyle, 'card');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('full-resolution sweep keeps every line within width across 32..200 cols in report and hooks', () => {
  const richReport = {
    now: Date.parse('2026-12-12T12:00:00Z'),
    isCurrent: true,
    hasData: true,
    source: 'transcript',
    timeZone: 'Asia/Shanghai',
    reportDays: 14,
    conversation: {
      model: 'Orchestrator (Neon Ultra Long Model Name)',
      totals: { input: 4700000, output: 297400, cost: 17.95, estimated: true },
      context: { usedPercentage: 76.4, capacity: 1000000 },
      genMs: 4500000,
      observed: { cacheRead: 47000000, cacheBase: 51700000 },
      requestRate: 98.1,
      session: { cacheRate: 90.9, tps: 63 },
      turn: { input: 160000, output: 78100, cacheRate: 89, tps: 145, elapsed: 576000, cost: 3.15, costEstimated: true, requests: 1 },
      lastTurn: null,
      partial: false,
    },
    conversationAnalysis: {
      compactions: 2,
      composition: { userPct: 12, assistantPct: 28, toolPct: 48, systemPct: 12, totalChars: 12000 },
      subagents: { count: 6, uncached: 445700, output: 113000, total: 3700000, cost: 1.75 },
    },
    ranges: {
      today: { input: 100000, output: 50000, total: 82300000, cacheRead: 75000000, cacheBase: 82000000, cost: 0, estCost: 27.77, conversations: 17, models: {} },
      week: { input: 200000, output: 100000, total: 213300000, cacheRead: 194000000, cacheBase: 213000000, cost: 0, estCost: 84.87, conversations: 20, models: {} },
      fortnight: { input: 300000, output: 150000, total: 221700000, cacheRead: 201000000, cacheBase: 221000000, cost: 0, estCost: 89.12, conversations: 20, models: {} },
      month: { input: 400000, output: 200000, total: 299600000, cacheRead: 240000000, cacheBase: 299000000, cost: 0, estCost: 156, conversations: 30, models: {} },
    },
    daily: Array.from({ length: 14 }, (_, i) => (i + 1) * 5000000),
    hourly: Array.from({ length: 24 }, (_, i) => (i % 6 + 1) * 4000000),
    mergedModels: [
      {
        name: 'Gemini 4 Neon',
        tokens: 141500000,
        cacheRate: 93,
        cost: 60.72,
        share: 66,
        tiers: [{ tier: 'High', share: 68 }, { tier: 'Medium', share: 27 }, { tier: 'XHigh', share: 5 }],
      },
      {
        name: 'Gemini 4 Hydrogen',
        tokens: 71900000,
        cacheRate: 86,
        cost: 24.15,
        share: 34,
        tiers: [{ tier: 'High', share: 100 }],
      },
    ],
    routing: {
      totalCalls: 214,
      models: [
        { model: 'gemini-4-hydrogen-high', calls: 105 },
        { model: 'gemini-4-neon-high', calls: 59 },
      ],
      runs: [
        { model: 'gemini-4-neon-high', count: 4 },
        { model: 'gemini-4-hydrogen-high', count: 12 },
        { model: 'gemini-4-neon-high', count: 10 },
        { model: 'gemini-4-hydrogen-high', count: 19 },
      ],
    },
    quotaModel: 'gemini-4-neon-high',
    quotas: {
      savedAt: Date.parse('2026-12-12T11:59:00Z'),
      items: [
        { id: '3p-5h', bucketId: '3p-5h', remaining: 100, resetTime: Date.parse('2026-12-12T16:00:00Z'), disabled: false },
        { id: 'gemini-5h', bucketId: 'gemini-5h', remaining: 10, resetTime: Date.parse('2026-12-12T13:20:00Z'), disabled: false },
        { id: 'gemini-weekly', bucketId: 'gemini-weekly', remaining: 26.8, resetTime: Date.parse('2026-12-16T03:00:00Z'), disabled: false },
      ],
    },
    quotaPace: {
      'gemini-5h': { status: 'early', exhaustInSeconds: 1500, estimatedFullTokens: 88700000, estimatedFullUsd: 29.67 },
      'gemini-weekly': { status: 'early', exhaustInSeconds: 104400, estimatedFullTokens: 291400000, estimatedFullUsd: 116 },
    },
  };

  for (const width of [32, 36, 40, 44, 48, 52, 60, 72, 80, 120, 200]) {
    for (const language of ['zh-CN', 'en']) {
      for (const reportStyle of ['card', 'plain']) {
        const rendered = renderReport(richReport, {
          language,
          color: true,
          theme: 'tokyo',
          barStyle: 'smooth',
          reportStyle,
          width,
        });
        for (const line of rendered.split('\n')) {
          assert.ok(
            displayWidth(strip(line)) <= width,
            `overflow at width=${width} lang=${language} style=${reportStyle}: "${strip(line)}" (w=${displayWidth(strip(line))})`
          );
        }
      }
    }
  }

  // Hook sweep (#m and #h) respecting AG_PULSE_CLI_WIDTH with 4-col chrome margin
  const dir = mkdtempSync(join(tmpdir(), 'pulse-sweep-'));
  try {
    for (const rawWidth of [32, 40, 48, 60, 80, 120]) {
      const env = { ...process.env, TERM: 'xterm-256color', AG_PULSE_CLI_DATA: dir, AG_PULSE_CLI_WIDTH: String(rawWidth) };
      delete env.NO_COLOR;
      for (const cmd of ['#m', '#h']) {
        const out = JSON.parse(spawnSync(process.execPath, [hookScript], {
          input: JSON.stringify({ conversationId: 'conv-sweep', lastUserInput: cmd }),
          encoding: 'utf8',
          env,
        }).stdout);
        const text = out.injectSteps?.[0]?.errorMessage?.userMessage || '';
        const usableLimit = Math.max(24, rawWidth - 4);
        for (const line of text.split('\n')) {
          assert.ok(
            displayWidth(strip(line)) <= usableLimit,
            `hook ${cmd} overflow at rawWidth=${rawWidth} (limit=${usableLimit}): "${strip(line)}"`
          );
        }
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('viewport width syncs from statusline without polluting preview, and menu.mjs --print renders cleanly', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pulse-vp-'));
  try {
    const cleanEnv = { ...process.env, AG_PULSE_CLI_DATA: dir };
    delete cleanEnv.AG_PULSE_CLI_WIDTH;
    delete cleanEnv.COLUMNS;

    // Preview does not write viewport.json
    const prev = spawnSync(process.execPath, [statuslineScript, '--preview', '--no-color'], {
      encoding: 'utf8',
      env: cleanEnv,
    });
    assert.equal(prev.status, 0);
    assert.equal(detectViewportWidth({ dir, env: cleanEnv, stream: { isTTY: false }, fallback: 48 }), 48);

    // Real statusline payload saves terminal_width
    const live = spawnSync(process.execPath, [statuslineScript, '--no-color'], {
      input: JSON.stringify({ conversation_id: 'vp-conv', terminal_width: 42, model: { id: 'gemini-3-flash' } }),
      encoding: 'utf8',
      env: cleanEnv,
    });
    assert.equal(live.status, 0);
    assert.equal(detectViewportWidth({ dir, env: cleanEnv, stream: { isTTY: false }, chromeMargin: 4 }), 38);
    assert.equal(saveViewportWidth(42, { dir }), false); // unchanged -> skipped
    assert.ok(viewportPath({ dir }).endsWith('viewport.json'));

    // menu.mjs --print runs cleanly without a TTY
    const menuSnap = spawnSync(process.execPath, [menuScript, '--print', '--no-color'], {
      encoding: 'utf8',
      env: cleanEnv,
    });
    assert.equal(menuSnap.status, 0, menuSnap.stderr);
    assert.match(menuSnap.stdout, /tokyo/);
    assert.match(menuSnap.stdout, /smooth/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

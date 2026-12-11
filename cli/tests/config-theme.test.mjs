import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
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
} from '../config.mjs';
import { parseStyleCommand, isHelpTrigger } from '../common.mjs';
import { dayKey, mmddKey, hourOf } from '../ledger.mjs';
import { render, displayWidth } from '../render.mjs';
import { normalize } from '../metrics.mjs';
import { previewPayload, previewStats } from '../samples.mjs';
import { renderReport } from '../report.mjs';

const strip = text => text.replace(/\x1b\[[\d;]*m/g, '');
const hookScript = new URL('../hook.mjs', import.meta.url).pathname;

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
    const lifecyclePath = new URL('../lifecycle.py', import.meta.url).pathname;
    const py = `
import importlib.util, os
spec = importlib.util.spec_from_file_location('lc', ${JSON.stringify(lifecyclePath)})
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
pkg = m.read(m.Path(${JSON.stringify(dir)}) / 'package.json')
print('|'.join(m._resolve_update_sources(m.Path(${JSON.stringify(dir)}), m.Path(${JSON.stringify(dir)}), pkg)))
`;
    const res = spawnSync('python3', ['-c', py], { encoding: 'utf8' });
    assert.equal(res.status, 0, res.stderr);
    assert.equal(res.stdout.trim(), 'example-owner/example-fork|main|example-upstream/antigrative-dashboard');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('parseStyleCommand & isHelpTrigger support short English/numeric aliases and pass through multi-word prompts', () => {
  assert.equal(isHelpTrigger('#help'), true);
  assert.equal(isHelpTrigger('#h'), true);
  assert.equal(isHelpTrigger('#帮助'), true);
  assert.equal(isHelpTrigger('#help me fix this'), false);

  assert.deepEqual(parseStyleCommand('#t'), { kind: 'theme', rawValue: null, resolved: null });
  assert.deepEqual(parseStyleCommand('#t c'), { kind: 'theme', rawValue: 'c', resolved: 'catppuccin' });
  assert.deepEqual(parseStyleCommand('#t 3'), { kind: 'theme', rawValue: '3', resolved: 'emerald' });
  assert.deepEqual(parseStyleCommand('#t n'), { kind: 'theme', rawValue: 'n', resolved: '__next__' });
  assert.deepEqual(parseStyleCommand('#t r'), { kind: 'theme', rawValue: 'r', resolved: '__reset__' });
  assert.deepEqual(parseStyleCommand('#b 3'), { kind: 'bar', rawValue: '3', resolved: 'pill' });
  assert.deepEqual(parseStyleCommand('#b n'), { kind: 'bar', rawValue: 'n', resolved: '__next__' });
  assert.deepEqual(parseStyleCommand('#s 2'), { kind: 'style', rawValue: '2', resolved: 'plain' });
  assert.deepEqual(parseStyleCommand('#s n'), { kind: 'style', rawValue: 'n', resolved: '__next__' });
  assert.deepEqual(parseStyleCommand('#theme'), { kind: 'theme', rawValue: null, resolved: null });
  assert.deepEqual(parseStyleCommand('＃主题 翡翠'), { kind: 'theme', rawValue: '翡翠', resolved: 'emerald' });
  assert.deepEqual(parseStyleCommand('#theme catppuccin'), { kind: 'theme', rawValue: 'catppuccin', resolved: 'catppuccin' });
  assert.deepEqual(parseStyleCommand('#theme reset'), { kind: 'theme', rawValue: 'reset', resolved: '__reset__' });
  assert.deepEqual(parseStyleCommand('#bar 胶囊'), { kind: 'bar', rawValue: '胶囊', resolved: 'pill' });
  assert.deepEqual(parseStyleCommand('#style 简洁'), { kind: 'style', rawValue: '简洁', resolved: 'plain' });
  assert.deepEqual(parseStyleCommand('#theme nonexistent'), { kind: 'theme', rawValue: 'nonexistent', resolved: '__invalid__' });
  assert.equal(parseStyleCommand('#theme is a CSS variable'), null);
  assert.equal(parseStyleCommand('#t hello world'), null);
  assert.equal(parseStyleCommand('hello world'), null);
});

test('hook.mjs handles #help/#h and switches theme/barStyle/reportStyle via short English aliases', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pulse-style-hook-'));
  try {
    const env = { ...process.env, TERM: 'xterm-256color', AG_PULSE_CLI_DATA: dir };
    delete env.NO_COLOR;
    delete env.AG_PULSE_CLI_THEME;
    delete env.AG_PULSE_CLI_BAR_STYLE;
    delete env.AG_PULSE_CLI_REPORT_STYLE;

    const runHook = (lastUserInput, extraEnv = {}) => spawnSync(process.execPath, [hookScript], {
      input: JSON.stringify({ conversationId: 'conv-style', lastUserInput }),
      encoding: 'utf8',
      env: { ...env, ...extraEnv },
    });

    // 1. #help & #h show quick reference; #help me passes through
    const helpOut = JSON.parse(runHook('#h').stdout);
    const helpMsg = strip(helpOut.injectSteps?.[0]?.errorMessage?.userMessage || '');
    assert.match(helpMsg, /#t \/ #theme/);
    assert.match(helpMsg, /#b \/ #bar/);
    assert.match(helpMsg, /#h \/ #help/);
    assert.equal(runHook('#help me please').stdout.trim(), '{}');

    // 2. Bare #t lists themes with numeric/letter tags
    const listOut = JSON.parse(runHook('#t').stdout);
    const listMsg = strip(listOut.injectSteps?.[0]?.errorMessage?.userMessage || '');
    assert.match(listMsg, /\[1\/t\] tokyo/);
    assert.match(listMsg, /\[2\/c\] catppuccin/);

    // 3. Switch via #t c -> catppuccin, then #t n -> emerald
    const catOut = JSON.parse(runHook('#t c').stdout);
    const catMsg = catOut.injectSteps?.[0]?.errorMessage?.userMessage || '';
    assert.match(catMsg, /\x1b\[1;38;2;166;227;161m/);
    assert.equal(loadConfig({ dir, env }).theme, 'catppuccin');

    runHook('#t n');
    assert.equal(loadConfig({ dir, env }).theme, 'emerald');

    // 4. Short #b and #s commands
    runHook('#b 3');
    runHook('#s 2');
    const updated = loadConfig({ dir, env });
    assert.equal(updated.barStyle, 'pill');
    assert.equal(updated.reportStyle, 'plain');

    // 5. ASCII mode on #help emits zero risky Unicode chars
    const asciiHelp = JSON.parse(runHook('#help', { AG_PULSE_CLI_GLYPHS: 'ascii' }).stdout);
    const asciiHelpMsg = strip(asciiHelp.injectSteps?.[0]?.errorMessage?.userMessage || '');
    assert.doesNotMatch(asciiHelpMsg, /[╭╮╰╯│─█░▁-▉▰▱○▸◈⚡◷→–✓×]/);

    // 6. Multi-word prompt passes through untouched
    assert.equal(runHook('#t hello world').stdout.trim(), '{}');

    // 7. #t r resets defaults
    runHook('#t r');
    const resetCfg = loadConfig({ dir, env });
    assert.equal(resetCfg.theme, 'tokyo');
    assert.equal(resetCfg.barStyle, 'smooth');
    assert.equal(resetCfg.reportStyle, 'card');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

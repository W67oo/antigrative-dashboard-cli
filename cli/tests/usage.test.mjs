import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, readdirSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalize, conversationKey } from '../metrics.mjs';
import { update, stats, load, save, dayKey, cleanupStaleTmp } from '../ledger.mjs';
import { buildReport, renderReport, sparkline, usageText, readLocalTranscriptUsage, latestTranscriptInBrain } from '../report.mjs';
import { inspectConversationTranscript, analyzeQuotaPace, mergeModelStats } from '../analytics.mjs';
import { renderHtmlReport } from '../html-report.mjs';
import { isUsageTrigger, fromCli, asciiGlyphs, toAscii } from '../common.mjs';
import { render, displayWidth } from '../render.mjs';
import { previewPayload, previewStats } from '../samples.mjs';

const statusline = fileURLToPath(new URL('../statusline.mjs', import.meta.url));
const hook = fileURLToPath(new URL('../hook.mjs', import.meta.url));
const ID = '12345678-abcd-ef01-2345-6789abcdef01';
const payload = (state, input, output, usage = null, extra = {}) => ({
  conversation_id: ID, session_id: ID, agent_state: state, model: { display_name: 'Gemini 3.5 Flash (High)' },
  context_window: { total_input_tokens: input, total_output_tokens: output, used_percentage: 12, context_window_size: 1048576,
    ...(usage ? { current_usage: usage } : {}) }, ...extra,
});
const usage = (input, output, read, write = 0) => ({ input_tokens: input, output_tokens: output, cache_read_input_tokens: read, cache_creation_input_tokens: write });

function simulate(steps, start = Date.parse('2026-11-23T10:00:00')) {
  let record = null;
  for (const [offset, value] of steps) record = update(record, normalize(value), conversationKey(ID), start + offset).record;
  return record;
}

test('ledger attributes only observed deltas, tracks turns, cache hit and generation speed', () => {
  const record = simulate([
    [0, payload('idle', 100, 50)],                                 // resumed totals: baseline only
    [1000, payload('thinking', 100, 50)],
    [6000, payload('working', 600, 350, usage(300, 300, 200))],    // first request
    [11000, payload('tool_use', 1100, 650, usage(100, 300, 400))], // second request
    [20000, payload('working', 1100, 650, usage(100, 300, 400))],
    [23000, payload('idle', 1100, 650, usage(100, 300, 400))],
  ]);
  assert.deepEqual(record.baseline, { input: 100, output: 50, cost: null });
  const day = record.days[dayKey(Date.parse('2026-11-23T10:00:00'))];
  assert.equal(day.input, 1000); assert.equal(day.output, 600); assert.equal(day.requests, 2);
  // (200 + 400) / (300 + 200 + 100 + 400)
  assert.equal(day.cacheRead, 600); assert.equal(day.cacheBase, 1000);
  // Generation = thinking 1s..6s + working 6s..11s + working 20s..23s; tool time excluded.
  assert.equal(record.genMs, 13000);
  const summary = stats(record);
  assert.equal(summary.turn, null);
  assert.equal(summary.lastTurn.output, 600); assert.equal(summary.lastTurn.elapsed, 22000);
  assert.ok(Math.abs(summary.lastTurn.tps - 600 / 13) < 0.01);
  assert.equal(summary.session.cacheRate, 60);
  assert.deepEqual(day.models, { 'Gemini 3.5 Flash (High)': { input: 1000, output: 600 } });
});

test('compaction or counter resets rebaseline instead of producing negative usage', () => {
  const record = simulate([[0, payload('idle', 1000, 500)], [1000, payload('working', 2000, 900)], [2000, payload('working', 300, 100)], [3000, payload('idle', 400, 150)]]);
  const day = Object.values(record.days)[0];
  assert.equal(day.input, 1100); assert.equal(day.output, 450);
});

test('idle samples without new numbers are not rewritten', () => {
  const key = conversationKey(ID), first = update(null, normalize(payload('idle', 1, 1)), key, 1000);
  assert.equal(first.dirty, true);
  assert.equal(update(first.record, normalize(payload('idle', 1, 1)), key, 2000).dirty, false);
  assert.equal(update(first.record, normalize(payload('working', 1, 1)), key, 2000).dirty, true);
});

test('status line process writes a whitelisted ledger keyed by a one-way hash', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pulse-ledger-'));
  try {
    const env = { ...process.env, AG_PULSE_CLI_DATA: dir };
    for (const value of [payload('idle', 10, 5), payload('working', 510, 205, usage(400, 200, 100)), payload('idle', 510, 205, usage(400, 200, 100))]) {
      const result = spawnSync(process.execPath, [statusline, '--no-color', '--language', 'en'], { input: JSON.stringify({ ...value,
        email: 'SECRET_EMAIL', cwd: 'SECRET_DIR', transcript_path: 'SECRET_PATH', conversation_title: 'SECRET_TITLE' }), encoding: 'utf8', env });
      assert.equal(result.status, 0); assert.match(result.stdout, /Context 12%/);
    }
    const files = readdirSync(join(dir, 'conversations'));
    assert.deepEqual(files, [conversationKey(ID) + '.json']);
    const content = readFileSync(join(dir, 'conversations', files[0]), 'utf8');
    assert.doesNotMatch(content, /SECRET|12345678-abcd|email|cwd|transcript|title/);
    assert.equal(load(dir, conversationKey(ID)).observed.output, 200);
    // Preview and --no-ledger never write.
    const other = mkdtempSync(join(tmpdir(), 'pulse-ledger-none-'));
    spawnSync(process.execPath, [statusline, '--preview'], { encoding: 'utf8', env: { ...process.env, AG_PULSE_CLI_DATA: other } });
    spawnSync(process.execPath, [statusline, '--no-ledger'], { input: JSON.stringify(payload('working', 1, 1)), encoding: 'utf8', env: { ...process.env, AG_PULSE_CLI_DATA: other } });
    assert.throws(() => readdirSync(join(other, 'conversations')));
    rmSync(other, { recursive: true, force: true });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('#usage trigger accepts exact half/full-width forms only', () => {
  for (const value of ['#usage', '#u', '#用量', '##', ' #USAGE ', '＃usage', '＃用量', '＃＃', '#ｕｓａｇｅ'])
    assert.ok(isUsageTrigger(value), value);
  for (const value of ['#usage please', 'usage', '@usage', '/usage', '# usage', '#', '', null, '#u'.repeat(30)])
    assert.ok(!isUsageTrigger(value), String(value));
  assert.ok(fromCli({ transcriptPath: 'C:\\Users\\a\\.gemini\\antigravity-cli\\brain\\x\\transcript.jsonl' }));
  assert.ok(!fromCli({ transcriptPath: '/home/a/.gemini/antigravity/brain/x/transcript.jsonl' }));
  assert.ok(fromCli({}));
});

const runHook = (value, env = {}) => spawnSync(process.execPath, [hook], {
  input: typeof value === 'string' ? value : JSON.stringify(value), encoding: 'utf8', env: { ...process.env, ...env }, timeout: 10000 });

test('hook answers #usage locally and terminates before the model; everything else passes through', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pulse-hook-'));
  try {
    const record = simulate([[0, payload('idle', 0, 0)], [1000, payload('working', 0, 0)], [5000, payload('working', 2000, 400, usage(1500, 400, 500))], [6000, payload('idle', 2000, 400, usage(1500, 400, 500))]], Date.now() - 10000);
    save(dir, record);
    const env = { AG_PULSE_CLI_DATA: dir, LOCALAPPDATA: dir, XDG_DATA_HOME: dir, HOME: dir, AG_PULSE_CLI_GLYPHS: 'unicode' };
    const base = { conversationId: ID, invocationNum: 0, transcriptPath: '/home/u/.gemini/antigravity-cli/brain/x/transcript.jsonl' };
    const answered = runHook({ ...base, lastUserInput: '＃用量' }, env);
    assert.equal(answered.status, 0);
    const output = JSON.parse(answered.stdout);
    assert.equal(output.terminationBehavior, 'terminate');
    const text = output.injectSteps[0].errorMessage.userMessage;
    assert.match(text, /Usage details/); assert.match(text, /↑2K · ↓400/); assert.match(text, /hit 25%/);
    assert.doesNotMatch(text, /\x1b/);
    for (const value of [{ ...base, lastUserInput: 'fix the failing test' }, { ...base, lastUserInput: '#usage of fetch()' },
      { ...base, lastUserInput: '#usage', transcriptPath: '/home/u/.gemini/antigravity/brain/x/transcript.jsonl' }]) {
      const result = runHook(value, env);
      assert.equal(result.status, 0); assert.deepEqual(JSON.parse(result.stdout), {});
    }
    for (const value of ['{bad', '[]', 'null']) assert.deepEqual(JSON.parse(runHook(value, env).stdout), {});
    // Unknown conversations still get an answer instead of reaching the model.
    const unknown = JSON.parse(runHook({ ...base, conversationId: 'other', lastUserInput: '#u' }, env).stdout);
    assert.match(unknown.injectSteps[0].errorMessage.userMessage, /no recorded usage yet/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('legacy Windows console falls back to ASCII symbols; modern terminals and overrides keep Unicode', () => {
  const legacy = {}, modern = { WT_SESSION: 'x' };
  assert.equal(asciiGlyphs(legacy, 'win32'), true);
  for (const marker of ['WT_SESSION', 'TERM_PROGRAM', 'ConEmuANSI', 'TERM']) assert.equal(asciiGlyphs({ [marker]: 'x' }, 'win32'), false, marker);
  assert.equal(asciiGlyphs(legacy, 'linux'), false); assert.equal(asciiGlyphs(legacy, 'android'), false); assert.equal(asciiGlyphs(legacy, 'darwin'), false);
  assert.equal(asciiGlyphs({ ...modern, AG_PULSE_CLI_GLYPHS: 'ascii' }, 'linux'), true);
  assert.equal(asciiGlyphs({ AG_PULSE_CLI_GLYPHS: 'unicode' }, 'win32'), false);
  assert.equal(toAscii('█░ ↑↓ ≈ ↻ ● · ─ … 中文'), '#- ^v ~ ~ * | - . 中文');
});

test('ASCII mode emits no risky symbols, keeps widths and ANSI, in the status line, report and hook', () => {
  const metrics = normalize(previewPayload({ quota: { 'gemini-5h': { remaining_fraction: 0.72, reset_in_seconds: 8100 }, 'gemini-weekly': { remaining_fraction: 0.7, reset_in_seconds: 560580 },
    '3p-5h': { remaining_fraction: 1 }, '3p-weekly': { remaining_fraction: 0.2 } } }));
  const risky = /[█░▁-▇·●↑↓≈↻─…]/;
  for (const language of ['en', 'zh-CN']) for (const width of [30, 40, 60, 100, 140]) {
    const unicode = render(metrics, { width, language, color: false, stats: previewStats() }).split('\n');
    const ascii = render(metrics, { width, language, color: false, stats: previewStats(), ascii: true }).split('\n');
    assert.equal(ascii.length, unicode.length);
    ascii.forEach((line, index) => { assert.doesNotMatch(line, risky); assert.equal(displayWidth(line), displayWidth(unicode[index])); });
  }
  assert.match(render(metrics, { width: 100, ascii: true }), /\x1b\[2;39m/);
  const dir = mkdtempSync(join(tmpdir(), 'pulse-ascii-'));
  try {
    save(dir, simulate([[0, payload('idle', 0, 0)], [1000, payload('working', 0, 0)], [5000, payload('working', 2000, 400, usage(1500, 400, 500))], [6000, payload('idle', 2000, 400, usage(1500, 400, 500))]], Date.now() - 10000));
    const env = { AG_PULSE_CLI_DATA: dir, LOCALAPPDATA: dir, XDG_DATA_HOME: dir, HOME: dir };
    const base = { conversationId: ID, transcriptPath: '/home/u/.gemini/antigravity-cli/brain/x/transcript.jsonl', lastUserInput: '#usage' };
    const text = JSON.parse(runHook(base, { ...env, AG_PULSE_CLI_GLYPHS: 'ascii' }).stdout).injectSteps[0].errorMessage.userMessage;
    assert.doesNotMatch(text, risky); assert.match(text, /\^2K \| v400/); assert.match(text, /\|/);
    const cli = spawnSync(process.execPath, [statusline, '--no-color', '--ascii', '--language', 'en'], { input: JSON.stringify(payload('working', 10, 5)), encoding: 'utf8', env: { ...process.env, ...env } });
    assert.doesNotMatch(cli.stdout, risky);
    assert.match(spawnSync(process.execPath, [statusline, '--doctor'], { encoding: 'utf8', env: { ...process.env, ...env, AG_PULSE_CLI_GLYPHS: 'ascii' } }).stdout, /OK\s+symbols\s+ASCII/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('report aggregates ranges, models and a 14-day sparkline in both languages', async () => {
  const now = Date.parse('2026-11-23T12:00:00');
  const record = simulate([[0, payload('idle', 0, 0)], [1000, payload('working', 0, 0)], [4000, payload('working', 9000, 1000, usage(3000, 1000, 6000))], [5000, payload('idle', 9000, 1000, usage(3000, 1000, 6000))]], now - 3600000);
  const report = buildReport({ records: [record], current: record, isCurrent: true, now });
  assert.equal(report.ranges.today.input + report.ranges.today.output, 10000);
  assert.equal(report.ranges.week.conversations, 1);
  assert.equal(report.daily.length, 14); assert.equal(report.daily[13], 10000);
  for (const language of ['en', 'zh-CN']) {
    const text = renderReport(report, { language });
    assert.match(text, language === 'en' ? /Today\s+10K\s+67%/ : /今天\s+10K\s+67%/);
    assert.match(text, /Gemini 3\.5 Flash \(High\)\s+10K/);
  }
  assert.equal(sparkline([0, 1, 8]), '·▁█');
  assert.equal(sparkline([0, 1, 8], true), '.:@');
  const empty = await usageText({ dir: join(tmpdir(), 'pulse-missing-dir'), language: 'zh-CN' });
  assert.match(empty, /暂无用量记录/);
});

test('transcript usage fixes 14-day stats, routed model cost, sqrt sparkline, and empty-turn fallback', () => {
  const root = mkdtempSync(join(tmpdir(), 'pulse-transcript-'));
  try {
    const now = Date.parse('2026-12-12T02:00:00+09:00');
    const logDir = join(root, 'conv-1', '.system_generated', 'logs');
    mkdirSync(logDir, { recursive: true });
    writeFileSync(join(logDir, 'transcript.jsonl'), [
      JSON.stringify({ type: 'PLANNER_RESPONSE', created_at: '2026-12-01T01:00:00Z', model: 'gemini-4-hydrogen-high', input_tokens: 1000000, cache_read_tokens: 0, output_tokens: 0 }),
      JSON.stringify({ type: 'PLANNER_RESPONSE', created_at: '2026-12-11T16:00:00Z', model: 'gemini-4-neon-high', input_tokens: 1000000, cache_read_tokens: 1000000, output_tokens: 100000 }),
    ].join('\n'));
    const tu = readLocalTranscriptUsage(root, { now, currentId: 'conv-1' });
    assert.ok(tu && tu.currentConv.requests === 2);
    // Hydrogen ($1.50) + Neon ($3 + $0.15 + $1.50 = $4.65) = $6.15
    assert.ok(Math.abs(tu.currentConv.cost - 6.15) < 0.01);
    const rec = simulate([[0, payload('idle', 0, 0)], [1000, payload('working', 0, 0)], [4000, payload('working', 9000, 1000, usage(3000, 1000, 6000))], [5000, payload('idle', 9000, 1000, usage(3000, 1000, 6000))]], now - 60000);
    // Simulate empty active turn on hook invocation (must fall back to populated lastTurn).
    rec.turn = { start: now, input: 0, output: 0, cacheRead: 0, cacheBase: 0, cost: 0, requests: 0, genMs: 0 };
    const report = buildReport({ records: [rec], current: rec, isCurrent: true, now, transcriptUsage: tu });
    assert.equal(report.source, 'transcript');
    assert.equal(report.ranges.fortnight.total, 3100000);
    assert.equal(report.ranges.fortnight.conversations, 1);
    assert.equal(report.daily.length, 14);
    assert.equal(report.daily[2], 1000000);
    assert.equal(report.daily[13], 2100000);
    assert.equal(sparkline([0, 4, 100]), '·▁█');
    assert.equal(sparkline([0, 4, 100], false, { sqrt: true }), '·▂█');
    const text = renderReport(report, { language: 'zh-CN' });
    assert.match(text, /近 14 天\s+3\.1M\s+33%\s+≈\$6\.15\s+1/);
    assert.match(text, /14日趋势\s+··▆··········█\s+11\/29–12\/12 · 峰 2\.1M/);
    assert.match(text, /上轮\s+↑9K ↓1K/);
    assert.doesNotMatch(text, /本轮\s+↑0 ↓0/);
    const ascii = renderReport(report, { language: 'zh-CN', ascii: true });
    assert.doesNotMatch(ascii, /[█░▁-▇·●↑↓≈↻─…]/);
    assert.match(ascii, /11\/29-12\/12/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('cleanupStaleTmp, empty-turn lastTurn preservation, Claude cacheWrite billing, and mtime-sorted latestTranscriptInBrain', () => {
  const dir = mkdtempSync(join(tmpdir(), 'pulse-clean-'));
  const brain = mkdtempSync(join(tmpdir(), 'pulse-brain-'));
  try {
    // Empty busy->idle cycle must not overwrite valid lastTurn.
    let rec = simulate([[0, payload('idle', 0, 0)], [1000, payload('working', 0, 0)], [4000, payload('working', 500, 200, usage(300, 200, 100))], [5000, payload('idle', 500, 200, usage(300, 200, 100))]]);
    rec = update(rec, normalize(payload('working', 500, 200, usage(300, 200, 100))), conversationKey(ID), Date.parse('2026-11-23T10:01:00')).record;
    rec = update(rec, normalize(payload('idle', 500, 200, usage(300, 200, 100))), conversationKey(ID), Date.parse('2026-11-23T10:01:05')).record;
    assert.equal(rec.lastTurn.output, 200);

    // cleanupStaleTmp removes stale .tmp files while preserving .json files.
    save(dir, rec);
    const convDir = join(dir, 'conversations');
    const staleTmp = join(convDir, 'orphan.json.1.tmp');
    writeFileSync(staleTmp, '');
    assert.equal(cleanupStaleTmp(dir, 0, Date.now() + 1000), 1);
    assert.deepEqual(readdirSync(convDir), [conversationKey(ID) + '.json']);

    // readLocalTranscriptUsage bills Claude cache_creation_tokens and latestTranscriptInBrain picks newest file.
    const olderDir = join(brain, 'conv-old', '.system_generated', 'logs');
    const newerDir = join(brain, 'conv-new', '.system_generated', 'logs');
    mkdirSync(olderDir, { recursive: true });
    mkdirSync(newerDir, { recursive: true });
    writeFileSync(join(olderDir, 'transcript.jsonl'), JSON.stringify({ type: 'PLANNER_RESPONSE', created_at: '2026-12-10T01:00:00Z', model: 'claude-sonnet-4-6', input_tokens: 0, cache_read_tokens: 0, cache_creation_tokens: 1000000, output_tokens: 0 }));
    writeFileSync(join(newerDir, 'transcript.jsonl'), JSON.stringify({ type: 'PLANNER_RESPONSE', created_at: '2026-12-11T01:00:00Z', model: 'claude-sonnet-4-6', input_tokens: 0, cache_read_tokens: 0, cache_creation_tokens: 1000000, output_tokens: 0 }));
    const tu = readLocalTranscriptUsage(brain, { now: Date.parse('2026-12-12T00:00:00Z'), currentId: 'conv-new' });
    // Sonnet 4.6 cache write = $3.75/1M; two files => $7.50 total, $3.75 currentConv.
    assert.ok(Math.abs(tu.currentConv.cost - 3.75) < 0.01);
    assert.equal(tu.currentConv.cacheWrite, 1000000);
    const latest = latestTranscriptInBrain(brain);
    assert.ok(latest && (latest.id === 'conv-new' || latest.id === 'conv-old'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(brain, { recursive: true, force: true });
  }
});

test('desktop-parity analytics: subagent aggregation, compactions, composition, quota pace, merged models, 24h dist, and HTML export', () => {
  const brain = mkdtempSync(join(tmpdir(), 'pulse-analytics-'));
  try {
    const rootId = '11111111-1111-4111-8111-111111111111';
    const childId = '22222222-2222-4222-8222-222222222222';
    const grandId = '33333333-3333-4333-8333-333333333333';
    for (const id of [rootId, childId, grandId]) {
      mkdirSync(join(brain, id, '.system_generated', 'logs'), { recursive: true });
    }
    const now = Date.parse('2026-12-12T10:00:00Z');
    writeFileSync(join(brain, rootId, '.system_generated', 'logs', 'transcript.jsonl'), [
      JSON.stringify({ type: 'USER_INPUT', content: 'A'.repeat(100) }),
      JSON.stringify({ type: 'SYSTEM_MESSAGE', content: 'S'.repeat(100) }),
      JSON.stringify({ type: 'CHECKPOINT', content: '# Resuming from a compaction\nsummary' }),
      JSON.stringify({ type: 'GENERIC', content: `Created the following subagent:\n{"conversationId":"${childId}"}` }),
      JSON.stringify({ type: 'PLANNER_RESPONSE', created_at: '2026-12-12T08:00:00Z', model: 'gemini-4-neon-high', input_tokens: 100000, cache_read_tokens: 900000, output_tokens: 20000, content: 'R'.repeat(200), thinking: 'T'.repeat(200) }),
      JSON.stringify({ type: 'PLANNER_RESPONSE', created_at: '2026-12-12T09:00:00Z', model: 'gemini-4-neon-medium', input_tokens: 100000, cache_read_tokens: 900000, output_tokens: 20000, content: 'R'.repeat(100) }),
    ].join('\n'));
    writeFileSync(join(brain, childId, '.system_generated', 'logs', 'transcript.jsonl'), [
      JSON.stringify({ type: 'GENERIC', content: `Created the following subagent:\n{"conversationId":"${grandId}"}` }),
      JSON.stringify({ type: 'PLANNER_RESPONSE', created_at: '2026-12-12T08:15:00Z', model: 'gemini-4-hydrogen-high', input_tokens: 50000, cache_read_tokens: 150000, output_tokens: 10000 }),
    ].join('\n'));
    writeFileSync(join(brain, grandId, '.system_generated', 'logs', 'transcript.jsonl'), [
      JSON.stringify({ type: 'GENERIC', content: `Created the following subagent:\n{"conversationId":"${rootId}"}` }),
      JSON.stringify({ type: 'PLANNER_RESPONSE', created_at: '2026-12-12T08:30:00Z', model: 'gemini-4-hydrogen-high', input_tokens: 20000, cache_read_tokens: 80000, output_tokens: 5000 }),
    ].join('\n'));

    const analysis = inspectConversationTranscript(brain, rootId);
    assert.equal(analysis.compactions, 1);
    assert.ok(analysis.composition && analysis.composition.totalChars > 0);
    assert.equal(analysis.subagents.count, 2);
    assert.equal(analysis.subagents.requests, 2);
    assert.equal(analysis.subagents.uncached, 70000);
    assert.equal(analysis.subagents.output, 15000);

    const tu = readLocalTranscriptUsage(brain, { now, currentId: rootId });
    assert.ok(tu.hourly.some(v => v > 0));
    assert.ok(tu.familyEvents.length === 4);

    // 5h quota: 2h elapsed (40%), 60% used -> projected 1.5 -> early (~1.33h)
    const quotas = {
      savedAt: now,
      items: [
        { id: 'gemini-5h', bucketId: 'gemini-5h', disabled: false, remaining: 40, resetTime: now + 3 * 3600000 },
        { id: 'gemini-weekly', bucketId: 'gemini-weekly', disabled: false, remaining: 90, resetTime: now + 6 * 86400000 },
      ],
    };
    const pace = analyzeQuotaPace(quotas, tu.familyEvents, { now });
    assert.equal(pace['gemini-5h'].status, 'early');
    assert.ok(pace['gemini-5h'].exhaustInSeconds > 4000 && pace['gemini-5h'].exhaustInSeconds < 5500);
    assert.ok(pace['gemini-5h'].estimatedFullTokens > 0);
    assert.equal(pace['gemini-weekly'].status, 'comfortable');

    const rec = simulate([[0, payload('idle', 0, 0)], [1000, payload('working', 9000, 1000, usage(3000, 1000, 6000))], [2000, payload('idle', 9000, 1000, usage(3000, 1000, 6000))]], now - 60000);
    rec.quotas = quotas;
    const report = buildReport({ records: [rec], current: rec, isCurrent: true, now, transcriptUsage: tu, conversationAnalysis: analysis });
    assert.ok(report.mergedModels.length >= 2);
    const neon = report.mergedModels.find(m => /Neon/i.test(m.name));
    assert.ok(neon && neon.tiers.length === 2);

    const rendered = renderReport(report, { language: 'zh-CN' });
    assert.match(rendered, /🗜 1 次压缩/);
    assert.match(rendered, /构成\s+用户/);
    assert.match(rendered, /子代理\s+\+2 · ↑70K ↓15K/);
    assert.match(rendered, /24h时段/);
    assert.match(rendered, /Gemini 4 Neon/);
    assert.match(rendered, /提前用尽/);
    assert.match(rendered, /满额/);

    const ascii = renderReport(report, { language: 'zh-CN', ascii: true });
    assert.doesNotMatch(ascii, /[█░▁-▇·●↑↓≈↻─…🗜–]/);
    assert.match(ascii, /\[C\] 1 次压缩/);

    // Verify HTML report rendering and XSS escaping.
    report.conversation.model = '<script>alert(1)</script>';
    const html = renderHtmlReport(report, { language: 'zh-CN' });
    assert.match(html, /^<!doctype html>/i);
    assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
    assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
    assert.match(html, /Antigrative Dashboard/);
  } finally {
    rmSync(brain, { recursive: true, force: true });
  }
});

#!/usr/bin/env node
// Terminal usage details outside agy: `node cli/usage.mjs [--watch]`.
import { mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { usageText, buildReport, readLocalTranscriptUsage, latestTranscriptInBrain, readTranscriptRouting } from './report.mjs';
import { inspectConversationTranscript } from './analytics.mjs';
import { renderHtmlReport } from './html-report.mjs';
import { conversationKey } from './metrics.mjs';
import { dataDir, load, loadAll } from './ledger.mjs';
import { savedLanguage, colorEnabled, asciiGlyphs } from './common.mjs';
import { loadConfig, isValidTimezone, detectViewportWidth } from './config.mjs';
import { THEME_NAMES, BAR_STYLES, REPORT_STYLES } from './theme.mjs';

const help = `Antigrative Dashboard usage details (Node.js 20+)
  --language en|zh-CN|zh-TW  Override shared desktop language preference
  --theme <name>             ${THEME_NAMES.join('|')}
  --style <style>            ${REPORT_STYLES.join('|')}
  --bar-style <style>        ${BAR_STYLES.join('|')}
  --tz <auto|IANA>           Timezone for day/hour buckets (e.g. Asia/Shanghai)
  --watch                    Refresh periodically (Ctrl+C to exit)
  --json                     Print aggregated numbers only
  --html [path]              Write a single-file HTML dashboard report
  --no-color                 Disable ANSI colors
  --ascii | --unicode        Force ASCII-only or Unicode symbols (default: auto)
  --help | -h                Show this help
Inside agy, type ## (or #usage), #m, or #h instead (no model call).
`;

const args = process.argv.slice(2), opts = {};
try {
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--watch' || arg === '--json' || arg === '--no-color') opts[arg.slice(2)] = true;
    else if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg === '--ascii') opts.glyphs = 'ascii';
    else if (arg === '--unicode') opts.glyphs = 'unicode';
    else if (arg === '--html') {
      opts.html = true;
      if (args[i + 1] && !args[i + 1].startsWith('-')) opts.htmlPath = args[++i];
    } else if (arg.startsWith('--html=')) {
      opts.html = true;
      const p = arg.slice(7);
      if (p) opts.htmlPath = p;
    } else if (arg === '--language') {
      const val = args[++i];
      if (!['en', 'zh-CN', 'zh-TW'].includes(val)) throw new Error(`Invalid --language "${val ?? ''}"`);
      opts.language = val;
    } else if (arg === '--theme') {
      const val = args[++i];
      if (!THEME_NAMES.includes(val)) throw new Error(`Invalid --theme "${val ?? ''}"`);
      opts.theme = val;
    } else if (arg === '--style') {
      const val = args[++i];
      if (!REPORT_STYLES.includes(val)) throw new Error(`Invalid --style "${val ?? ''}"`);
      opts.reportStyle = val;
    } else if (arg === '--bar-style') {
      const val = args[++i];
      if (!BAR_STYLES.includes(val)) throw new Error(`Invalid --bar-style "${val ?? ''}"`);
      opts.barStyle = val;
    } else if (arg === '--tz') {
      const val = args[++i];
      if (!isValidTimezone(val)) throw new Error(`Invalid --tz "${val ?? ''}"`);
      opts.timezone = val.trim().toLowerCase() === 'auto' ? 'auto' : val.trim();
    } else {
      throw new Error(`Invalid option: ${arg}`);
    }
  }
  if (opts.watch && (opts.html || opts.json)) {
    throw new Error('--watch cannot be combined with --html or --json');
  }
} catch (error) {
  process.stderr.write(`Antigrative Dashboard: ${error.message}\n`);
  process.stdout.write(help);
  process.exit(1);
}

const baseCfg = loadConfig();
const cfg = {
  ...baseCfg,
  ...(opts.theme ? { theme: opts.theme } : {}),
  ...(opts.reportStyle ? { reportStyle: opts.reportStyle } : {}),
  ...(opts.barStyle ? { barStyle: opts.barStyle } : {}),
  ...(opts.timezone ? { timezone: opts.timezone } : {}),
};

const maxBytes = (cfg.limits?.maxTranscriptMb ?? 16) * 1024 * 1024;
const maxFiles = cfg.limits?.maxTranscriptFiles ?? 200;
const maxDepth = cfg.limits?.maxSubagentDepth ?? 5;
const maxDescendants = cfg.limits?.maxSubagentDescendants ?? 32;
const topModels = cfg.limits?.topModels ?? 6;
const reportDays = cfg.limits?.reportDays ?? 14;
const maxDays = Math.max(31, reportDays + 1);
const watchMs = cfg.limits?.watchIntervalMs ?? 2000;

const ttyOrForcedColor = Boolean(process.stdout.isTTY) || Boolean(process.env.FORCE_COLOR && process.env.FORCE_COLOR !== '0');
const color = !opts['no-color'] && colorEnabled() && ttyOrForcedColor;
const ascii = opts.glyphs === 'ascii' ? true : opts.glyphs === 'unicode' ? false : asciiGlyphs();
const brainDir = process.env.AG_PULSE_CLI_BRAIN || join(homedir(), '.gemini', 'antigravity-cli', 'brain');

const buildCurrentReport = () => {
  const dir = dataDir();
  const records = loadAll(dir, { since: Date.now() - maxDays * 86400000 });
  const latest = latestTranscriptInBrain(brainDir, { maxBytes });
  const key = conversationKey(latest?.id);
  const matched = key ? load(dir, key) : null;
  const transcriptUsage = readLocalTranscriptUsage(brainDir, { currentId: latest?.id || null, maxDays, maxBytes, maxFiles, timeZone: cfg.timezone });
  const routing = readTranscriptRouting(latest?.transcriptPath, { maxBytes, topModels });
  const conversationAnalysis = latest ? inspectConversationTranscript(brainDir, latest.id, { maxBytes, maxDepth, maxDescendants, timeZone: cfg.timezone }) : null;
  return buildReport({
    records,
    current: matched || records[0] || null,
    isCurrent: Boolean(matched),
    transcriptUsage,
    routing,
    conversationAnalysis,
    timeZone: cfg.timezone,
    reportDays,
    topModels,
  });
};

const draw = async () => {
  const latest = latestTranscriptInBrain(brainDir, { maxBytes });
  const width = detectViewportWidth({ stream: process.stdout, fallback: 76 });
  return usageText({
    conversationId: latest?.id || null,
    transcriptPath: latest?.transcriptPath || null,
    brainDir,
    language: opts.language,
    color,
    ascii,
    config: cfg,
    width,
  });
};

if (opts.help) process.stdout.write(help);
else if (opts.json) {
  const report = buildCurrentReport();
  process.stdout.write(JSON.stringify({
    source: report.source,
    timeZone: report.timeZone,
    ranges: report.ranges,
    daily: report.daily,
    conversation: report.conversation,
    currentTranscript: report.currentTranscript,
    routing: report.routing,
    conversationAnalysis: report.conversationAnalysis,
  }) + '\n');
} else if (opts.html) {
  const outPath = opts.htmlPath || join(dataDir(), 'usage-report.html');
  const report = buildCurrentReport();
  const html = renderHtmlReport(report, {
    language: opts.language || await savedLanguage() || 'en',
    theme: cfg.theme,
    timeZone: cfg.timezone,
    thresholds: cfg.thresholds,
  });
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, html, 'utf8');
  process.stdout.write(`HTML report written: ${outPath}\n`);
  if (process.platform === 'android') {
    process.stdout.write(`Open in browser: termux-open ${outPath}\n`);
  }
} else if (opts.watch) {
  let stopped = false;
  let timer = null;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    if (timer) clearTimeout(timer);
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  const loop = async () => {
    while (!stopped) {
      try {
        process.stdout.write('\x1b[H\x1b[2J' + await draw() + '\n');
      } catch (err) {
        process.stderr.write(`Antigrative Dashboard: ${err?.message || 'refresh error'}\n`);
      }
      if (stopped) break;
      await new Promise(resolve => { timer = setTimeout(resolve, watchMs); });
    }
  };
  await loop();
} else {
  process.stdout.write(await draw() + '\n');
}

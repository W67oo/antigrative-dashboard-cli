#!/usr/bin/env node
// Terminal usage details outside agy: `node cli/usage.mjs [--watch]`.
import { mkdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { usageText, buildReport, readLocalTranscriptUsage, latestTranscriptInBrain, readTranscriptRouting } from './report.mjs';
import { inspectConversationTranscript } from './analytics.mjs';
import { renderHtmlReport } from './html-report.mjs';
import { dataDir, loadAll } from './ledger.mjs';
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
Inside agy, type #usage instead (no model call).
`;

const args = process.argv.slice(2), opts = {};
try {
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (['--watch', '--json', '--no-color', '--help', '--ascii', '--unicode'].includes(arg)) opts[arg.slice(2)] = true;
    else if (arg === '--html') {
      opts.html = true;
      if (args[i + 1] && !args[i + 1].startsWith('--')) opts.htmlPath = args[++i];
    } else if (arg === '--language' && ['en', 'zh-CN', 'zh-TW'].includes(args[i + 1])) opts.language = args[++i];
    else if (arg === '--theme' && THEME_NAMES.includes(args[i + 1])) opts.theme = args[++i];
    else if (arg === '--style' && REPORT_STYLES.includes(args[i + 1])) opts.reportStyle = args[++i];
    else if (arg === '--bar-style' && BAR_STYLES.includes(args[i + 1])) opts.barStyle = args[++i];
    else if (arg === '--tz' && isValidTimezone(args[i + 1])) opts.timezone = args[++i];
    else throw new Error('Invalid option');
  }
} catch { process.stdout.write(help); process.exit(1); }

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
const watchMs = cfg.limits?.watchIntervalMs ?? 2000;

const color = !opts['no-color'] && colorEnabled() && process.stdout.isTTY !== false;
const ascii = opts.ascii || (!opts.unicode && asciiGlyphs());
const brainDir = process.env.AG_PULSE_CLI_BRAIN || join(homedir(), '.gemini', 'antigravity-cli', 'brain');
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
  const records = loadAll(dataDir(), { since: Date.now() - 31 * 86400000 });
  const latest = latestTranscriptInBrain(brainDir, { maxBytes });
  const transcriptUsage = readLocalTranscriptUsage(brainDir, { currentId: latest?.id || null, maxBytes, maxFiles, timeZone: cfg.timezone });
  const routing = readTranscriptRouting(latest?.transcriptPath, { maxBytes, topModels });
  const conversationAnalysis = latest ? inspectConversationTranscript(brainDir, latest.id, { maxBytes, maxDepth, maxDescendants, timeZone: cfg.timezone }) : null;
  const report = buildReport({ records, current: records[0] || null, transcriptUsage, routing, conversationAnalysis, timeZone: cfg.timezone, reportDays, topModels });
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
  const latest = latestTranscriptInBrain(brainDir, { maxBytes });
  const transcriptUsage = readLocalTranscriptUsage(brainDir, { currentId: latest?.id || null, maxBytes, maxFiles, timeZone: cfg.timezone });
  const routing = readTranscriptRouting(latest?.transcriptPath, { maxBytes, topModels });
  const conversationAnalysis = latest ? inspectConversationTranscript(brainDir, latest.id, { maxBytes, maxDepth, maxDescendants, timeZone: cfg.timezone }) : null;
  const records = loadAll(dataDir(), { since: Date.now() - 31 * 86400000 });
  const report = buildReport({ records, current: records[0] || null, isCurrent: !!latest, transcriptUsage, routing, conversationAnalysis, timeZone: cfg.timezone, reportDays, topModels });
  const html = renderHtmlReport(report, { language: opts.language || await savedLanguage() || 'en', theme: cfg.theme, timeZone: cfg.timezone });
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, html, 'utf8');
  process.stdout.write(`HTML report written: ${outPath}\n`);
  if (process.platform === 'android') {
    process.stdout.write(`Open in browser: termux-open ${outPath}\n`);
  }
} else if (opts.watch) {
  const tick = async () => process.stdout.write('\x1b[H\x1b[2J' + await draw() + '\n');
  await tick(); setInterval(tick, watchMs);
} else process.stdout.write(await draw() + '\n');

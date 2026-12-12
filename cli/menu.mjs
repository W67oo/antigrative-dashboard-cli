#!/usr/bin/env node
// Interactive arrow-key TUI selector for Antigrative Dashboard CLI.
// Run via: python3 manage.py menu-cli  (or `node cli/menu.mjs [--print]`)
import readline from 'node:readline';
import { loadConfig, saveConfig, resetConfig, detectViewportWidth, NAMED_COLORS } from './config.mjs';
import { savedLanguage, colorEnabled, asciiGlyphs, toAscii } from './common.mjs';
import { THEME_NAMES, BAR_STYLES, REPORT_STYLES, getTheme, renderRailCard, wrapAnsiLine, textDisplayWidth } from './theme.mjs';
import { normalize } from './metrics.mjs';
import { render } from './render.mjs';
import { previewPayload, previewStats } from './samples.mjs';

const HOOK_COLORS = ['auto', ...Object.keys(NAMED_COLORS)];

const LABELS = {
  en: {
    title: 'Interactive Appearance Menu',
    theme: 'Theme',
    bar: 'Bar Style',
    report: 'Layout',
    hookColor: 'Hook Color',
    reset: 'Reset Defaults',
    resetHint: 'Press Enter / Space to restore defaults',
    preview: 'Live StatusLine Preview',
    keys: '↑↓ Move · ←→/Enter Change & Save · 1-5 Theme · q Quit',
    saved: 'Saved! Status line updates immediately inside agy.',
    closed: 'Menu closed (no changes made).',
    noTty: 'Interactive menu requires a TTY terminal. Use `python3 manage.py config-cli` or `#m` in agy.',
  },
  'zh-CN': {
    title: '交互式外观设置选单',
    theme: '主题配色',
    bar: '进度条样式',
    report: '报告排版',
    hookColor: 'Hook 基色',
    reset: '恢复默认设置',
    resetHint: '按 Enter / 空格 恢复默认 (tokyo / smooth / card)',
    preview: '状态栏实时预览',
    keys: '↑↓ 选择行 · ←→/回车 切换并保存 · 1-5 切主题 · q 退出',
    saved: '已实时保存！agy 状态栏下次刷新即刻生效。',
    closed: '已退出选单（未修改配置）。',
    noTty: '交互选单需要 TTY 终端；当前环境请使用 `python3 manage.py config-cli` 或在 agy 内输入 `#m`。',
  },
  'zh-TW': {
    title: '互動式外觀設定選單',
    theme: '主題配色',
    bar: '進度條樣式',
    report: '報告排版',
    hookColor: 'Hook 基色',
    reset: '恢復預設設定',
    resetHint: '按 Enter / 空白鍵 恢復預設 (tokyo / smooth / card)',
    preview: '狀態列即時預覽',
    keys: '↑↓ 選擇行 · ←→/Enter 切換並儲存 · 1-5 切主題 · q 離開',
    saved: '已即時儲存！agy 狀態列下次刷新即刻生效。',
    closed: '已離開選單（未修改設定）。',
    noTty: '互動選單需要 TTY 終端；目前環境請使用 `python3 manage.py config-cli` 或在 agy 內輸入 `#m`。',
  },
};

const helpText = `Antigrative Dashboard interactive menu
  --language en|zh-CN|zh-TW  Override display language
  --print                    Render one static menu + live preview frame and exit
  --no-color                 Disable ANSI colors
  --help | -h                Show this help
`;

const args = process.argv.slice(2);
const opts = {};
try {
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--print') opts.print = true;
    else if (arg === '--no-color') opts.noColor = true;
    else if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg === '--language') {
      const val = args[++i];
      if (!['en', 'zh-CN', 'zh-TW'].includes(val)) throw new Error(`Invalid --language "${val ?? ''}"`);
      opts.language = val;
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }
} catch (error) {
  process.stderr.write(`Antigrative Dashboard: ${error.message}\n`);
  process.exit(1);
}

if (opts.help) {
  process.stdout.write(helpText);
  process.exit(0);
}

const language = opts.language || (await savedLanguage()) || 'en';
const l = LABELS[language] || LABELS.en;
const ascii = asciiGlyphs();
const color = !opts.noColor && colorEnabled();

let cfg = loadConfig();
let cursor = 0;
let statusNote = '';
let statusError = false;
let dirty = false;

const cycle = (list, cur, delta) => {
  const idx = list.indexOf(cur);
  const start = idx >= 0 ? idx : 0;
  return list[(start + delta + list.length) % list.length];
};

function buildFrame() {
  const width = detectViewportWidth({ stream: process.stdout, fallback: 68 });
  const cardWidth = Math.max(24, Math.min(80, width));
  const innerW = Math.max(18, cardWidth - 2);
  const t = getTheme(cfg.theme);
  const isDefault = t.name === 'default';
  const base = isDefault ? '39' : t.text;
  const paint = (txt, code = base, bold = false) => color ? `\x1b[${bold ? '1;' : ''}${code}m${txt}\x1b[0m` : txt;
  const muted = txt => !color ? txt : isDefault ? `\x1b[2m${txt}\x1b[0m` : `\x1b[${t.muted}m${txt}\x1b[0m`;

  const rowValues = [
    { label: l.theme, choices: THEME_NAMES, current: cfg.theme, colorCode: t.primary, numbered: true },
    { label: l.bar, choices: BAR_STYLES, current: cfg.barStyle, colorCode: t.accent, numbered: false },
    { label: l.report, choices: REPORT_STYLES, current: cfg.reportStyle, colorCode: t.cache, numbered: false },
    {
      label: l.hookColor,
      choices: HOOK_COLORS.includes(cfg.hookBaseColor) ? HOOK_COLORS : [...HOOK_COLORS, cfg.hookBaseColor],
      current: cfg.hookBaseColor,
      colorCode: t.cost,
      numbered: false,
    },
    { label: l.reset, choices: null, current: null, colorCode: t.warn, numbered: false },
  ];

  const labelW = Math.max(...rowValues.map(r => textDisplayWidth(r.label)));
  const padLabel = text => text + ' '.repeat(Math.max(1, labelW - textDisplayWidth(text) + 1));

  const menuBody = [];
  rowValues.forEach((item, idx) => {
    const selected = idx === cursor;
    const pointer = selected ? paint(ascii ? '>' : '▸', t.accent, true) : ' ';
    const nameStr = paint(padLabel(item.label), selected ? t.primary : base, selected);
    if (!item.choices) {
      menuBody.push(`${pointer} ${nameStr}${muted(l.resetHint)}`);
      return;
    }
    const pills = item.choices.map((opt, optIdx) => {
      const tag = item.numbered ? `${optIdx + 1}:${opt}` : opt;
      return opt === item.current
        ? paint(`[${tag}]`, item.colorCode, true)
        : muted(tag);
    }).join(' · ');
    menuBody.push(`${pointer} ${nameStr}${pills}`);
  });

  if (statusNote) {
    menuBody.push('');
    menuBody.push(paint(statusNote, statusError ? t.danger : t.good, true));
  }

  const previewLines = render(normalize(previewPayload()), {
    language,
    width: innerW,
    color,
    details: false,
    stats: previewStats(),
    hint: true,
    ascii,
    theme: cfg.theme,
    barStyle: cfg.barStyle,
    separator: cfg.separator,
    thresholds: cfg.thresholds,
    barWidths: cfg.barWidths,
  }).split('\n');

  const lines = [
    ...renderRailCard(l.title, ` · ${cfg.theme}`, menuBody, { width: cardWidth, theme: t, color, ascii }),
    ...renderRailCard(l.preview, '', previewLines, { width: cardWidth, theme: t, color, ascii }),
    ...wrapAnsiLine(muted(l.keys), cardWidth, { continuationIndent: '' }),
  ];

  const out = lines.join('\n');
  return ascii ? toAscii(out) : out;
}

if (opts.print) {
  process.stdout.write(buildFrame() + '\n');
  process.exit(0);
}

if (!process.stdin.isTTY || !process.stdout.isTTY) {
  process.stderr.write(l.noTty + '\n');
  process.exit(1);
}

let cleanedUp = false;
const cleanup = () => {
  if (cleanedUp) return;
  cleanedUp = true;
  try {
    if (process.stdin.isTTY) process.stdin.setRawMode(false);
  } catch {}
  try { process.stdin.pause(); } catch {}
  try { process.stdout.write('\x1b[?25h'); } catch {}
};

const draw = () => {
  try {
    process.stdout.write('\x1b[H\x1b[2J' + buildFrame() + '\n');
  } catch {}
};

const applyDelta = delta => {
  try {
    if (cursor === 0) {
      saveConfig({ theme: cycle(THEME_NAMES, cfg.theme, delta) });
      cfg = loadConfig();
      statusNote = `✓ ${l.theme}: ${cfg.theme}`;
    } else if (cursor === 1) {
      saveConfig({ barStyle: cycle(BAR_STYLES, cfg.barStyle, delta) });
      cfg = loadConfig();
      statusNote = `✓ ${l.bar}: ${cfg.barStyle}`;
    } else if (cursor === 2) {
      saveConfig({ reportStyle: cycle(REPORT_STYLES, cfg.reportStyle, delta) });
      cfg = loadConfig();
      statusNote = `✓ ${l.report}: ${cfg.reportStyle}`;
    } else if (cursor === 3) {
      saveConfig({ hookBaseColor: cycle(HOOK_COLORS, cfg.hookBaseColor, delta) });
      cfg = loadConfig();
      statusNote = `✓ ${l.hookColor}: ${cfg.hookBaseColor}`;
    } else if (cursor === 4) {
      resetConfig();
      cfg = loadConfig();
      statusNote = `✓ ${l.reset}`;
    }
    statusError = false;
    dirty = true;
  } catch (error) {
    statusNote = `× ${error?.message || 'Save failed'}`;
    statusError = true;
  }
  draw();
};

process.stdout.on('error', err => {
  if (err?.code === 'EPIPE') finish();
});
process.on('exit', cleanup);

readline.emitKeypressEvents(process.stdin);
process.stdout.write('\x1b[?25l');
process.stdin.setRawMode(true);
process.stdin.resume();
draw();

const onResize = () => draw();
process.stdout.on('resize', onResize);

let finished = false;
function finish() {
  if (finished) return;
  finished = true;
  process.stdout.off('resize', onResize);
  cleanup();
  const msg = dirty ? l.saved : l.closed;
  process.stdout.write(`\n${msg} (${cfg.theme} · ${cfg.barStyle} · ${cfg.reportStyle} · hook=${cfg.hookBaseColor})\n`);
  process.exit(0);
}

process.on('SIGINT', finish);
process.on('SIGTERM', finish);
process.stdin.on('end', finish);

process.stdin.on('keypress', (str, key) => {
  if (!key) return;
  if ((key.ctrl && key.name === 'c') || key.name === 'escape' || str === 'q' || str === 'Q') {
    finish();
    return;
  }
  if (key.name === 'up' || str === 'k' || str === 'K') {
    cursor = (cursor + 4) % 5;
    draw();
  } else if (key.name === 'down' || str === 'j' || str === 'J') {
    cursor = (cursor + 1) % 5;
    draw();
  } else if (key.name === 'left' || str === 'h' || str === 'H') {
    applyDelta(-1);
  } else if (key.name === 'right' || key.name === 'return' || key.name === 'space' || str === 'l' || str === 'L') {
    applyDelta(1);
  } else if (str && /^[1-5]$/.test(str)) {
    const picked = THEME_NAMES[Number(str) - 1];
    if (picked) {
      try {
        saveConfig({ theme: picked });
        cfg = loadConfig();
        statusNote = `✓ ${l.theme}: ${cfg.theme}`;
        statusError = false;
        dirty = true;
      } catch (error) {
        statusNote = `× ${error?.message || 'Save failed'}`;
        statusError = true;
      }
      draw();
    }
  }
});

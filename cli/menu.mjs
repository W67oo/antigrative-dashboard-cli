#!/usr/bin/env node
// Interactive arrow-key TUI selector for Antigrative Dashboard CLI.
// Run via: python3 manage.py menu-cli  (or `node cli/menu.mjs [--print]`)
import { loadConfig, saveConfig, resetConfig, detectViewportWidth } from './config.mjs';
import { savedLanguage, colorEnabled, asciiGlyphs, toAscii } from './common.mjs';
import { THEME_NAMES, BAR_STYLES, REPORT_STYLES, getTheme, renderRailCard, wrapAnsiLine } from './theme.mjs';
import { normalize } from './metrics.mjs';
import { render } from './render.mjs';
import { previewPayload, previewStats } from './samples.mjs';

const HOOK_COLORS = ['auto', 'white', 'green', 'cyan', 'yellow', 'magenta', 'default'];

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
    noTty: '互動選單需要 TTY 終端；目前環境請使用 `python3 manage.py config-cli` 或在 agy 內輸入 `#m`。',
  },
};

const args = process.argv.slice(2);
const printOnly = args.includes('--print');
const helpMode = args.includes('--help') || args.includes('-h');

if (helpMode) {
  process.stdout.write(`Antigrative Dashboard interactive menu
  --print   Render one static menu + live preview frame and exit
  --help    Show this help
`);
  process.exit(0);
}

const langArgIdx = args.indexOf('--language');
const explicitLang = langArgIdx >= 0 ? args[langArgIdx + 1] : null;
const language = explicitLang || (await savedLanguage()) || 'zh-CN';
const l = LABELS[language] || LABELS.en;
const ascii = asciiGlyphs();
const color = !args.includes('--no-color') && colorEnabled();

let cfg = loadConfig();
let cursor = 0;
let statusNote = '';

const cycle = (list, cur, delta) => {
  const idx = list.indexOf(cur);
  const start = idx >= 0 ? idx : 0;
  return list[(start + delta + list.length) % list.length];
};

function buildFrame() {
  const width = detectViewportWidth({ stream: process.stdout, fallback: 68 });
  const cardWidth = Math.max(28, Math.min(80, width));
  const innerW = Math.max(20, cardWidth - 2);
  const t = getTheme(cfg.theme);
  const isDefault = t.name === 'default';
  const base = isDefault ? '39' : t.text;
  const paint = (txt, code = base, bold = false) => color ? `\x1b[${bold ? '1;' : ''}${code}m${txt}\x1b[0m` : txt;
  const muted = txt => !color ? txt : isDefault ? `\x1b[2m${txt}\x1b[0m` : `\x1b[${t.muted}m${txt}\x1b[0m`;

  const rowValues = [
    { label: l.theme, choices: THEME_NAMES, current: cfg.theme, colorCode: t.primary },
    { label: l.bar, choices: BAR_STYLES, current: cfg.barStyle, colorCode: t.accent },
    { label: l.report, choices: REPORT_STYLES, current: cfg.reportStyle, colorCode: t.cache },
    { label: l.hookColor, choices: HOOK_COLORS, current: cfg.hookBaseColor, colorCode: t.cost },
    { label: l.reset, choices: null, current: null, colorCode: t.warn },
  ];

  const menuBody = [];
  rowValues.forEach((item, idx) => {
    const selected = idx === cursor;
    const pointer = selected ? paint(ascii ? '>' : '▸', t.accent, true) : ' ';
    const nameStr = paint(item.label.padEnd(10, ' '), selected ? t.primary : base, selected);
    if (!item.choices) {
      menuBody.push(`${pointer} ${nameStr}  ${muted(l.resetHint)}`);
      return;
    }
    const pills = item.choices.map(opt => opt === item.current
      ? paint(`[${opt}]`, item.colorCode, true)
      : muted(opt)).join(' · ');
    menuBody.push(`${pointer} ${nameStr}  ${pills}`);
  });

  if (statusNote) {
    menuBody.push('');
    menuBody.push(paint(statusNote, t.good, true));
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

if (printOnly) {
  process.stdout.write(buildFrame() + '\n');
  process.exit(0);
}

if (!process.stdin.isTTY || !process.stdout.isTTY) {
  process.stderr.write(l.noTty + '\n');
  process.exit(1);
}

const draw = () => {
  process.stdout.write('\x1b[H\x1b[2J' + buildFrame() + '\n');
};

const cleanup = () => {
  try {
    if (process.stdin.isTTY) process.stdin.setRawMode(false);
  } catch {}
  process.stdin.pause();
  process.stdout.write('\x1b[?25h');
};

const applyDelta = delta => {
  if (cursor === 0) {
    cfg = saveConfig({ theme: cycle(THEME_NAMES, cfg.theme, delta) });
    statusNote = `✓ ${l.theme}: ${cfg.theme}`;
  } else if (cursor === 1) {
    cfg = saveConfig({ barStyle: cycle(BAR_STYLES, cfg.barStyle, delta) });
    statusNote = `✓ ${l.bar}: ${cfg.barStyle}`;
  } else if (cursor === 2) {
    cfg = saveConfig({ reportStyle: cycle(REPORT_STYLES, cfg.reportStyle, delta) });
    statusNote = `✓ ${l.report}: ${cfg.reportStyle}`;
  } else if (cursor === 3) {
    cfg = saveConfig({ hookBaseColor: cycle(HOOK_COLORS, cfg.hookBaseColor, delta) });
    statusNote = `✓ ${l.hookColor}: ${cfg.hookBaseColor}`;
  } else if (cursor === 4) {
    cfg = resetConfig();
    statusNote = `✓ ${l.reset}`;
  }
  draw();
};

process.stdout.write('\x1b[?25l');
process.stdin.setRawMode(true);
process.stdin.resume();
process.stdin.setEncoding('utf8');
draw();

const onResize = () => draw();
process.stdout.on('resize', onResize);

const finish = () => {
  process.stdout.off('resize', onResize);
  cleanup();
  process.stdout.write(`\n${l.saved} (${cfg.theme} · ${cfg.barStyle} · ${cfg.reportStyle} · hook=${cfg.hookBaseColor})\n`);
  process.exit(0);
};

process.on('SIGINT', finish);
process.on('SIGTERM', finish);

process.stdin.on('data', chunk => {
  if (chunk === '\u0003' || chunk === 'q' || chunk === 'Q' || chunk === '\x1b') {
    finish();
    return;
  }
  if (chunk === '\x1b[A' || chunk === 'k' || chunk === 'K') {
    cursor = (cursor + 4) % 5;
    draw();
  } else if (chunk === '\x1b[B' || chunk === 'j' || chunk === 'J') {
    cursor = (cursor + 1) % 5;
    draw();
  } else if (chunk === '\x1b[D' || chunk === 'h' || chunk === 'H') {
    applyDelta(-1);
  } else if (chunk === '\x1b[C' || chunk === 'l' || chunk === 'L' || chunk === ' ' || chunk === '\r' || chunk === '\n') {
    applyDelta(1);
  } else if (/^[1-5]$/.test(chunk)) {
    const picked = THEME_NAMES[Number(chunk) - 1];
    if (picked) {
      cfg = saveConfig({ theme: picked });
      statusNote = `✓ ${l.theme}: ${cfg.theme}`;
      draw();
    }
  }
});

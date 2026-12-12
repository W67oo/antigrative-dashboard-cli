#!/usr/bin/env node
// agy PreInvocation hook. Handles 3 local zero-quota commands:
//   ## / #u / #usage  -> usage details, routing & quotas
//   #m / #menu        -> unified appearance menu (theme, bar, layout)
//   #h / #help        -> quick command reference
import {
  isUsageTrigger,
  isHelpTrigger,
  parseMenuCommand,
  readStdin,
  debug,
  fromCli,
  colorEnabled,
  savedLanguage,
  asciiGlyphs,
  toAscii,
} from './common.mjs';
import { loadConfig, saveConfig, resetConfig, resolveHookColor, detectViewportWidth } from './config.mjs';
import {
  THEME_NAMES,
  BAR_STYLES,
  REPORT_STYLES,
  THEMES,
  getTheme,
  renderBarStrings,
  renderRailCard,
  truncateAnsi,
  wrapAnsiLine,
} from './theme.mjs';

const applyHookBaseColor = (text, code) => {
  const cleanCode = String(code || '37').replace(/^0;/, '') || '37';
  return text
    .split('\n')
    .map(line => {
      const recolored = line
        .replace(/\x1b\[((?:[0-9]+;)*)39m/g, (_, prefix) => `\x1b[${prefix}${cleanCode}m`)
        .replace(/\x1b\[0m(?!$)/g, `\x1b[0;${cleanCode}m`);
      return `\x1b[${cleanCode}m${recolored}${recolored.endsWith('\x1b[0m') ? '' : '\x1b[0m'}`;
    })
    .join('\n');
};

const MENU_LABELS = {
  en: {
    title: 'Appearance Menu',
    switchedTheme: v => `✓ Switched theme to ${v}`,
    switchedBar: v => `✓ Switched bar style to ${v}`,
    switchedStyle: v => `✓ Switched report style to ${v}`,
    resetDone: '✓ All CLI settings reset to defaults (tokyo / smooth / card)',
    invalid: (v, opts) => `× Unknown "${v}". Try: ${opts}`,
    liveTip: 'Status line updates automatically on next refresh.',
    current: 'Active',
    themes: 'Themes (#m 1-5 | #m t)',
    bars: 'Bars (#m b 1-4)',
    reports: 'Layout (#m s 1-2)',
    commands: 'Quick: #m 1-5 theme · #m t/b/s cycle · #m b/s <n> · #m r reset',
    tuiTip: 'Arrow-key menu: python3 manage.py menu-cli',
    helpTitle: 'Quick Commands',
    helpUsage: 'Usage stats, routing & quotas',
    helpMenu: 'Appearance (1-5 theme · t/b/s cycle · r reset)',
    helpCmd: 'Show this quick reference',
    helpFooter: 'Handled locally — no model call or quota consumed.',
  },
  'zh-CN': {
    title: '外观菜单',
    switchedTheme: v => `✓ 已切换主题为 ${v}`,
    switchedBar: v => `✓ 已切换进度条为 ${v}`,
    switchedStyle: v => `✓ 已切换排版为 ${v}`,
    resetDone: '✓ 已恢复全部默认 CLI 配置 (tokyo / smooth / card)',
    invalid: (v, opts) => `× 未知选项 "${v}"，可选: ${opts}`,
    liveTip: '无需重启 agy，状态栏下次刷新即刻生效。',
    current: '当前',
    themes: '主题 (#m 1-5 | #m t)',
    bars: '进度条 (#m b 1-4)',
    reports: '排版 (#m s 1-2)',
    commands: '快捷: #m 1-5 主题 · #m t/b/s 轮换 · #m b/s <编号> · #m r 重置',
    tuiTip: '方向键选单: python3 manage.py menu-cli',
    helpTitle: '快捷命令速查',
    helpUsage: '本地用量统计、路由与额度',
    helpMenu: '外观菜单 (1-5 主题 · t/b/s 轮换 · r 重置)',
    helpCmd: '显示本速查帮助',
    helpFooter: '以上均由本地 Hook 即时响应，不耗额度。',
  },
  'zh-TW': {
    title: '外觀選單',
    switchedTheme: v => `✓ 已切換主題為 ${v}`,
    switchedBar: v => `✓ 已切換進度條為 ${v}`,
    switchedStyle: v => `✓ 已切換排版為 ${v}`,
    resetDone: '✓ 已恢復全部預設 CLI 設定 (tokyo / smooth / card)',
    invalid: (v, opts) => `× 未知選項 "${v}"，可選: ${opts}`,
    liveTip: '無需重啟 agy，狀態列下次刷新即刻生效。',
    current: '目前',
    themes: '主題 (#m 1-5 | #m t)',
    bars: '進度條 (#m b 1-4)',
    reports: '排版 (#m s 1-2)',
    commands: '快捷: #m 1-5 主題 · #m t/b/s 輪換 · #m b/s <編號> · #m r 重置',
    tuiTip: '方向鍵選單: python3 manage.py menu-cli',
    helpTitle: '快捷指令速查',
    helpUsage: '本機用量統計、路由與配額',
    helpMenu: '外觀選單 (1-5 主題 · t/b/s 輪換 · r 重置)',
    helpCmd: '顯示本速查說明',
    helpFooter: '以上皆由本機 Hook 即時回應，不耗配額。',
  },
};

function nextInCycle(order, current) {
  const idx = order.indexOf(current);
  return order[(idx + 1) % order.length];
}

function renderMenuReply(cmd, active, { language = 'en', color = false, ascii = false, width = 56 } = {}) {
  const l = MENU_LABELS[language] || MENU_LABELS.en;
  const t = getTheme(active.theme);
  const isDefault = t.name === 'default';
  const baseText = isDefault ? '39' : t.text;
  const paint = (txt, code = baseText, bold = false) => color ? `\x1b[${bold ? '1;' : ''}${code}m${txt}\x1b[0m` : txt;
  const muted = txt => !color ? txt : isDefault ? `\x1b[2m${txt}\x1b[0m` : `\x1b[${t.muted}m${txt}\x1b[0m`;

  const cardWidth = Math.max(24, Math.min(72, Math.floor(width)));
  const innerW = active.reportStyle === 'card' ? cardWidth - 2 : cardWidth;
  const narrow = innerW < 50;
  const barW = innerW < 36 ? 5 : 8;

  const body = [];
  if (cmd.resolved === '__reset__') {
    body.push(paint(l.resetDone, t.good, true));
    body.push(muted(l.liveTip));
  } else if (cmd.resolved === '__invalid__') {
    const valid = cmd.kind === 'bar' ? [...BAR_STYLES, '1-4', 'n'].join(', ')
      : cmd.kind === 'style' ? [...REPORT_STYLES, '1-2', 'n'].join(', ')
      : [...THEME_NAMES, '1-5', 't/b/s', 'r'].join(', ');
    body.push(paint(l.invalid(cmd.rawValue, valid), t.danger, true));
  } else if (cmd.resolved) {
    const msg = cmd.kind === 'theme' ? l.switchedTheme(active.theme)
      : cmd.kind === 'bar' ? l.switchedBar(active.barStyle)
      : l.switchedStyle(active.reportStyle);
    body.push(paint(msg, t.good, true));
    body.push(muted(l.liveTip));
  }

  body.push(`${muted(l.current + ': ')}${paint(active.theme, t.primary, true)} · ${paint(active.barStyle, t.accent)} · ${paint(active.reportStyle, t.cache)}`);
  body.push('');
  body.push(paint(l.themes, baseText, true));
  THEME_NAMES.forEach((name, idx) => {
    const pal = THEMES[name];
    const isActive = name === active.theme;
    const mark = isActive ? paint(ascii ? '*' : '●', pal.good, true) : muted(ascii ? 'o' : '○');
    const padName = name.padEnd(11, ' ');
    const { filled, empty } = renderBarStrings(68, barW, { style: active.barStyle, ascii });
    const bar = `${filled ? paint(filled, pal.accent) : ''}${empty ? muted(empty) : ''}`;
    body.push(`  ${mark} ${muted(`[${idx + 1}]`)} ${paint(padName, pal.primary, isActive)} ${bar}`);
  });

  const barChoices = BAR_STYLES.map((s, i) => s === active.barStyle ? paint(`[${i + 1}:${s}]`, t.accent, true) : muted(`${i + 1}:${s}`)).join(' · ');
  const styleChoices = REPORT_STYLES.map((s, i) => s === active.reportStyle ? paint(`[${i + 1}:${s}]`, t.cache, true) : muted(`${i + 1}:${s}`)).join(' · ');
  body.push('');
  if (narrow) {
    body.push(muted(l.bars + ':'));
    body.push(`  ${barChoices}`);
    body.push(muted(l.reports + ': ') + styleChoices);
  } else {
    body.push(`${muted(l.bars + ': ')}${barChoices}`);
    body.push(`${muted(l.reports + ': ')}${styleChoices}`);
  }
  body.push(muted(l.commands));
  body.push(muted(l.tuiTip));

  let lines;
  if (active.reportStyle === 'card') {
    lines = renderRailCard(l.title, ` · ${active.theme}`, body, { width: cardWidth, theme: t, color, ascii });
  } else {
    lines = [
      truncateAnsi(paint(`Antigrative Dashboard · ${l.title}`, t.primary, true), cardWidth, { ascii }),
      muted('-'.repeat(Math.min(44, cardWidth))),
      ...body.flatMap(line => wrapAnsiLine(line, cardWidth, { continuationIndent: '  ' })),
    ];
  }
  const text = lines.join('\n');
  return ascii ? toAscii(text) : text;
}

function renderHelpReply(active, { language = 'en', color = false, ascii = false, width = 56 } = {}) {
  const l = MENU_LABELS[language] || MENU_LABELS.en;
  const t = getTheme(active.theme);
  const isDefault = t.name === 'default';
  const baseText = isDefault ? '39' : t.text;
  const paint = (txt, code = baseText, bold = false) => color ? `\x1b[${bold ? '1;' : ''}${code}m${txt}\x1b[0m` : txt;
  const muted = txt => !color ? txt : isDefault ? `\x1b[2m${txt}\x1b[0m` : `\x1b[${t.muted}m${txt}\x1b[0m`;

  const cardWidth = Math.max(24, Math.min(72, Math.floor(width)));
  const innerW = active.reportStyle === 'card' ? cardWidth - 2 : cardWidth;
  const narrow = innerW < 52;
  const usageCmds = (active.triggers || ['##', '#u', '#usage']).slice(0, 3).join(' / ');

  const row = (cmdText, desc) => narrow
    ? [paint(cmdText, t.accent, true), `  ${desc}`]
    : [`  ${paint(cmdText.padEnd(20, ' '), t.accent, true)}${desc}`];

  const body = [
    ...row(usageCmds, l.helpUsage),
    ...row('#m / #menu', l.helpMenu),
    ...row('#h / #help', l.helpCmd),
    '',
    `${muted(l.current + ': ')}${paint(active.theme, t.primary, true)} · ${paint(active.barStyle, t.accent)} · ${paint(active.reportStyle, t.cache)} · ${muted(`tz=${active.timezone}`)}`,
    muted(l.tuiTip),
    muted(l.helpFooter),
  ];

  let lines;
  if (active.reportStyle === 'card') {
    lines = renderRailCard(l.helpTitle, ' · Antigrative Dashboard', body, { width: cardWidth, theme: t, color, ascii });
  } else {
    lines = [
      truncateAnsi(paint(`Antigrative Dashboard · ${l.helpTitle}`, t.primary, true), cardWidth, { ascii }),
      muted('-'.repeat(Math.min(44, cardWidth))),
      ...body.flatMap(line => wrapAnsiLine(line, cardWidth, { continuationIndent: '  ' })),
    ];
  }
  const text = lines.join('\n');
  return ascii ? toAscii(text) : text;
}

const respond = value => process.stdout.write(JSON.stringify(value) + '\n');

let payload = null;
try { payload = await readStdin(8 * 1024 * 1024); } catch (error) { debug(error?.code || 'input'); }
const config = loadConfig();

const isMidTurnContinuation = payload && typeof payload === 'object' && typeof payload.invocationNum === 'number' && payload.invocationNum > 0;

if (!payload || typeof payload !== 'object' || Array.isArray(payload) || isMidTurnContinuation || !fromCli(payload)) {
  respond({});
} else {
  // Reserve 4 cols for agy's errorMessage indentation/padding so lines never wrap outside the rail.
  const hookWidth = detectViewportWidth({ payload, chromeMargin: 4, fallback: 62 });

  if (isUsageTrigger(payload.lastUserInput, config.triggers)) {
    let text;
    try {
      const { usageText } = await import('./report.mjs');
      const color = colorEnabled();
      text = await usageText({
        conversationId: payload.conversationId,
        transcriptPath: payload.transcriptPath,
        color,
        config,
        width: hookWidth,
      });
      if (color) {
        const baseCode = resolveHookColor(config.hookBaseColor, getTheme(config.theme));
        if (baseCode !== '39') text = applyHookBaseColor(text, baseCode);
      }
    } catch {
      debug('report');
      text = 'Antigrative Dashboard: usage details unavailable · 用量详情暂不可用';
    }
    respond({ injectSteps: [{ errorMessage: { userMessage: text } }], terminationBehavior: 'terminate' });
  } else if (isHelpTrigger(payload.lastUserInput)) {
    let text;
    try {
      const color = colorEnabled();
      const ascii = asciiGlyphs();
      const language = await savedLanguage() || 'en';
      text = renderHelpReply(config, { language, color, ascii, width: hookWidth });
      if (color) {
        const baseCode = resolveHookColor(config.hookBaseColor, getTheme(config.theme));
        if (baseCode !== '39') text = applyHookBaseColor(text, baseCode);
      }
    } catch {
      debug('help');
      text = 'Antigrative Dashboard: ## · #m · #h';
    }
    respond({ injectSteps: [{ errorMessage: { userMessage: text } }], terminationBehavior: 'terminate' });
  } else {
    const menuCmd = parseMenuCommand(payload.lastUserInput);
    if (!menuCmd) {
      respond({});
    } else {
      let text;
      try {
        let active = config;
        if (menuCmd.resolved && menuCmd.resolved !== '__invalid__') {
          if (menuCmd.resolved === '__reset__') {
            resetConfig();
          } else if (menuCmd.resolved === '__next__') {
            if (menuCmd.kind === 'theme') saveConfig({ theme: nextInCycle(THEME_NAMES, config.theme) });
            else if (menuCmd.kind === 'bar') saveConfig({ barStyle: nextInCycle(BAR_STYLES, config.barStyle) });
            else if (menuCmd.kind === 'style') saveConfig({ reportStyle: nextInCycle(REPORT_STYLES, config.reportStyle) });
          } else if (menuCmd.kind === 'theme') {
            saveConfig({ theme: menuCmd.resolved });
          } else if (menuCmd.kind === 'bar') {
            saveConfig({ barStyle: menuCmd.resolved });
          } else if (menuCmd.kind === 'style') {
            saveConfig({ reportStyle: menuCmd.resolved });
          }
          active = loadConfig();
        }
        const color = colorEnabled();
        const ascii = asciiGlyphs();
        const language = await savedLanguage() || 'en';
        text = renderMenuReply(menuCmd, active, { language, color, ascii, width: hookWidth });
        if (color) {
          const baseCode = resolveHookColor(active.hookBaseColor, getTheme(active.theme));
          if (baseCode !== '39') text = applyHookBaseColor(text, baseCode);
        }
      } catch {
        debug('menu');
        text = 'Antigrative Dashboard: menu update unavailable · 外观切换暂不可用';
      }
      respond({ injectSteps: [{ errorMessage: { userMessage: text } }], terminationBehavior: 'terminate' });
    }
  }
}

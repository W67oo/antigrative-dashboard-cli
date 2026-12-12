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
import { loadConfig, saveConfig, resetConfig, resolveHookColor } from './config.mjs';
import { THEMES, getTheme, renderBarStrings, renderRailCard } from './theme.mjs';

const THEME_ORDER = ['tokyo', 'catppuccin', 'emerald', 'mono', 'default'];
const BAR_ORDER = ['smooth', 'block', 'pill', 'dots'];
const STYLE_ORDER = ['card', 'plain'];

const applyHookBaseColor = (text, code) => text
  .replace(/\x1b\[1;39m/g, `\x1b[1;${code}m`)
  .replace(/\x1b\[39m/g, `\x1b[${code}m`)
  .replace(/\x1b\[0m/g, `\x1b[0;${code}m`)
  .split('\n')
  .map(line => `\x1b[${code}m${line}\x1b[0m`)
  .join('\n');

const MENU_LABELS = {
  en: {
    title: 'Appearance Menu',
    switchedTheme: v => `✓ Switched theme to ${v}`,
    switchedBar: v => `✓ Switched bar style to ${v}`,
    switchedStyle: v => `✓ Switched report style to ${v}`,
    resetDone: '✓ Appearance reset to defaults (tokyo / smooth / card)',
    invalid: (v, opts) => `× Unknown option "${v}". Try: ${opts}`,
    liveTip: 'Status line updates on next refresh without restarting agy.',
    current: 'Current',
    themes: 'Themes (#m 1-5 | #m t)',
    bars: 'Bars (#m b <1-4|n>)',
    reports: 'Layout (#m s <1-2|n>)',
    commands: 'Quick: #m 1-5 theme · #m t/b/s cycle · #m b/s <n> · #m r reset',
    helpTitle: 'Quick Commands',
    helpUsage: 'Usage details, routing & quotas',
    helpMenu: 'Appearance menu (1-5 theme · t/b/s cycle · b/s <n> · r reset)',
    helpCmd: 'Show this quick reference',
    helpFooter: 'All handled locally — no model call or quota consumed.',
  },
  'zh-CN': {
    title: '外观菜单',
    switchedTheme: v => `✓ 已切换主题为 ${v}`,
    switchedBar: v => `✓ 已切换进度条样式为 ${v}`,
    switchedStyle: v => `✓ 已切换报告排版为 ${v}`,
    resetDone: '✓ 已恢复默认外观（tokyo / smooth / card）',
    invalid: (v, opts) => `× 未识别的选项 "${v}"，可选：${opts}`,
    liveTip: '无需重启 agy，状态栏下次刷新即刻生效。',
    current: '当前配置',
    themes: '主题 (#m 1-5 | #m t)',
    bars: '进度条 (#m b 1-4)',
    reports: '排版 (#m s 1-2)',
    commands: '快捷: #m 1-5 切主题 · #m t/b/s 轮换 · #m b/s <编号> · #m r 重置',
    helpTitle: '快捷命令速查',
    helpUsage: '本地用量统计、模型路由与额度',
    helpMenu: '外观菜单 (1-5 主题 · t/b/s 轮换 · b/s <编号> · r 重置)',
    helpCmd: '显示本速查帮助',
    helpFooter: '以上均由本地 Hook 即时响应，不调用模型、不消耗额度。',
  },
  'zh-TW': {
    title: '外觀選單',
    switchedTheme: v => `✓ 已切換主題為 ${v}`,
    switchedBar: v => `✓ 已切換進度條樣式為 ${v}`,
    switchedStyle: v => `✓ 已切換報告排版為 ${v}`,
    resetDone: '✓ 已恢復預設外觀（tokyo / smooth / card）',
    invalid: (v, opts) => `× 無法識別的選項 "${v}"，可選：${opts}`,
    liveTip: '無需重啟 agy，狀態列下次重新整理即刻生效。',
    current: '目前設定',
    themes: '主題 (#m 1-5 | #m t)',
    bars: '進度條 (#m b 1-4)',
    reports: '排版 (#m s 1-2)',
    commands: '快捷: #m 1-5 切主題 · #m t/b/s 輪換 · #m b/s <編號> · #m r 重置',
    helpTitle: '快捷指令速查',
    helpUsage: '本機用量統計、模型路由與配額',
    helpMenu: '外觀選單 (1-5 主題 · t/b/s 輪換 · b/s <編號> · r 重置)',
    helpCmd: '顯示本速查說明',
    helpFooter: '以上皆由本機 Hook 即時回應，不呼叫模型、不消耗配額。',
  },
};

function nextInCycle(order, current) {
  const idx = order.indexOf(current);
  return order[(idx + 1) % order.length];
}

function renderMenuReply(cmd, active, { language = 'en', color = false, ascii = false } = {}) {
  const l = MENU_LABELS[language] || MENU_LABELS.en;
  const t = getTheme(active.theme);
  const isDefault = t.name === 'default';
  const baseText = isDefault ? '39' : t.text;
  const paint = (txt, code = baseText, bold = false) => color ? `\x1b[${bold ? '1;' : ''}${code}m${txt}\x1b[0m` : txt;
  const muted = txt => !color ? txt : isDefault ? `\x1b[2m${txt}\x1b[0m` : `\x1b[${t.muted}m${txt}\x1b[0m`;

  const body = [];
  if (cmd.resolved === '__reset__') {
    body.push(paint(l.resetDone, t.good, true));
    body.push(muted(l.liveTip));
  } else if (cmd.resolved === '__invalid__') {
    const valid = cmd.kind === 'bar' ? [...BAR_ORDER, '1-4', 'n'].join(', ')
      : cmd.kind === 'style' ? [...STYLE_ORDER, '1-2', 'n'].join(', ')
      : [...THEME_ORDER, '1-5', 't/b/s', 'r'].join(', ');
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
  THEME_ORDER.forEach((name, idx) => {
    const pal = THEMES[name];
    const isActive = name === active.theme;
    const mark = isActive ? paint(ascii ? '*' : '●', pal.good, true) : muted(ascii ? 'o' : '○');
    const padName = name.padEnd(11, ' ');
    const { filled, empty } = renderBarStrings(68, 8, { style: active.barStyle, ascii });
    const bar = `${filled ? paint(filled, pal.accent) : ''}${empty ? muted(empty) : ''}`;
    body.push(`  ${mark} ${muted(`[${idx + 1}]`)} ${paint(padName, pal.primary, isActive)} ${bar}`);
  });

  const barChoices = BAR_ORDER.map((s, i) => s === active.barStyle ? paint(`[${i + 1}:${s}]`, t.accent, true) : muted(`${i + 1}:${s}`)).join(' · ');
  const styleChoices = STYLE_ORDER.map((s, i) => s === active.reportStyle ? paint(`[${i + 1}:${s}]`, t.cache, true) : muted(`${i + 1}:${s}`)).join(' · ');
  body.push('');
  body.push(`${muted(l.bars + ': ')}${barChoices}`);
  body.push(`${muted(l.reports + ': ')}${styleChoices}`);
  body.push(muted(l.commands));

  let lines;
  if (active.reportStyle === 'card') {
    lines = renderRailCard(l.title, ` · ${active.theme}`, body, { width: 62, theme: t, color, ascii });
  } else {
    lines = [paint(`Antigrative Dashboard · ${l.title}`, t.primary, true), muted('-'.repeat(44)), ...body];
  }
  const text = lines.join('\n');
  return ascii ? toAscii(text) : text;
}

function renderHelpReply(active, { language = 'en', color = false, ascii = false } = {}) {
  const l = MENU_LABELS[language] || MENU_LABELS.en;
  const t = getTheme(active.theme);
  const isDefault = t.name === 'default';
  const baseText = isDefault ? '39' : t.text;
  const paint = (txt, code = baseText, bold = false) => color ? `\x1b[${bold ? '1;' : ''}${code}m${txt}\x1b[0m` : txt;
  const muted = txt => !color ? txt : isDefault ? `\x1b[2m${txt}\x1b[0m` : `\x1b[${t.muted}m${txt}\x1b[0m`;

  const row = (cmdText, desc) => `  ${paint(cmdText.padEnd(18, ' '), t.accent, true)}${desc}`;
  const body = [
    row('## / #u / #usage', l.helpUsage),
    row('#m / #menu', l.helpMenu),
    row('#h / #help', l.helpCmd),
    '',
    `${muted(l.current + ': ')}${paint(active.theme, t.primary, true)} · ${paint(active.barStyle, t.accent)} · ${paint(active.reportStyle, t.cache)} · ${muted(`tz=${active.timezone}`)}`,
    muted(l.helpFooter),
  ];

  let lines;
  if (active.reportStyle === 'card') {
    lines = renderRailCard(l.helpTitle, ' · Antigrative Dashboard', body, { width: 62, theme: t, color, ascii });
  } else {
    lines = [paint(`Antigrative Dashboard · ${l.helpTitle}`, t.primary, true), muted('-'.repeat(44)), ...body];
  }
  const text = lines.join('\n');
  return ascii ? toAscii(text) : text;
}

const respond = value => process.stdout.write(JSON.stringify(value) + '\n');

let payload = null;
try { payload = await readStdin(8 * 1024 * 1024); } catch (error) { debug(error?.code || 'input'); }
const config = loadConfig();

if (!payload || typeof payload !== 'object' || !fromCli(payload)) {
  respond({});
} else if (isUsageTrigger(payload.lastUserInput, config.triggers)) {
  let text;
  try {
    const { usageText } = await import('./report.mjs');
    const color = colorEnabled();
    text = await usageText({ conversationId: payload.conversationId, transcriptPath: payload.transcriptPath, color, config });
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
    text = renderHelpReply(config, { language, color, ascii });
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
          active = resetConfig();
        } else if (menuCmd.resolved === '__next__') {
          if (menuCmd.kind === 'theme') active = saveConfig({ theme: nextInCycle(THEME_ORDER, config.theme) });
          else if (menuCmd.kind === 'bar') active = saveConfig({ barStyle: nextInCycle(BAR_ORDER, config.barStyle) });
          else if (menuCmd.kind === 'style') active = saveConfig({ reportStyle: nextInCycle(STYLE_ORDER, config.reportStyle) });
        } else if (menuCmd.kind === 'theme') {
          active = saveConfig({ theme: menuCmd.resolved });
        } else if (menuCmd.kind === 'bar') {
          active = saveConfig({ barStyle: menuCmd.resolved });
        } else if (menuCmd.kind === 'style') {
          active = saveConfig({ reportStyle: menuCmd.resolved });
        }
      }
      const color = colorEnabled();
      const ascii = asciiGlyphs();
      const language = await savedLanguage() || 'en';
      text = renderMenuReply(menuCmd, active, { language, color, ascii });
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

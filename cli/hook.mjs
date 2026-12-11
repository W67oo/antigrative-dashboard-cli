#!/usr/bin/env node
// agy PreInvocation hook. Handles local #usage (#u, #用量, ##) reports and
// instant #theme (#主题), #bar (#进度条), #style (#样式) switching without
// calling the model or consuming quota.
import {
  isUsageTrigger,
  parseStyleCommand,
  readStdin,
  debug,
  fromCli,
  colorEnabled,
  savedLanguage,
  asciiGlyphs,
  toAscii,
} from './common.mjs';
import { loadConfig, saveConfig, resetConfig, resolveHookColor } from './config.mjs';
import { THEME_NAMES, BAR_STYLES, REPORT_STYLES, THEMES, getTheme, renderBarStrings, renderRailCard } from './theme.mjs';

const applyHookBaseColor = (text, code) => text
  .replace(/\x1b\[1;39m/g, `\x1b[1;${code}m`)
  .replace(/\x1b\[39m/g, `\x1b[${code}m`)
  .replace(/\x1b\[0m/g, `\x1b[0;${code}m`)
  .split('\n')
  .map(line => `\x1b[${code}m${line}\x1b[0m`)
  .join('\n');

const STYLE_LABELS = {
  en: {
    title: 'Appearance Settings',
    switchedTheme: v => `✓ Switched theme to ${v}`,
    switchedBar: v => `✓ Switched bar style to ${v}`,
    switchedStyle: v => `✓ Switched report style to ${v}`,
    resetDone: '✓ Appearance reset to defaults (tokyo / smooth / card)',
    invalid: (v, opts) => `× Unknown option "${v}". Valid: ${opts}`,
    liveTip: 'Status line updates on next refresh without restarting agy.',
    current: 'Current',
    themes: 'Themes',
    bars: 'Bars',
    reports: 'Layout',
    commands: 'Commands: #theme <name|reset> · #bar <style> · #style <card|plain>',
  },
  'zh-CN': {
    title: '外观主题设置',
    switchedTheme: v => `✓ 已切换主题为 ${v}`,
    switchedBar: v => `✓ 已切换进度条样式为 ${v}`,
    switchedStyle: v => `✓ 已切换报告排版为 ${v}`,
    resetDone: '✓ 已恢复默认外观（tokyo / smooth / card）',
    invalid: (v, opts) => `× 未识别的选项 "${v}"，可选值：${opts}`,
    liveTip: '无需重启 agy，状态栏下次刷新即刻生效。',
    current: '当前配置',
    themes: '主题预览',
    bars: '进度条',
    reports: '排版样式',
    commands: '快捷命令：#theme <名称|reset> · #bar <样式> · #style <card|plain>',
  },
  'zh-TW': {
    title: '外觀主題設定',
    switchedTheme: v => `✓ 已切換主題為 ${v}`,
    switchedBar: v => `✓ 已切換進度條樣式為 ${v}`,
    switchedStyle: v => `✓ 已切換報告排版為 ${v}`,
    resetDone: '✓ 已恢復預設外觀（tokyo / smooth / card）',
    invalid: (v, opts) => `× 無法識別的選項 "${v}"，可選值：${opts}`,
    liveTip: '無需重啟 agy，狀態列下次重新整理即刻生效。',
    current: '目前設定',
    themes: '主題預覽',
    bars: '進度條',
    reports: '排版樣式',
    commands: '快捷指令：#theme <名稱|reset> · #bar <樣式> · #style <card|plain>',
  },
};

function renderStyleReply(cmd, active, { language = 'en', color = false, ascii = false } = {}) {
  const l = STYLE_LABELS[language] || STYLE_LABELS.en;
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
    const valid = cmd.kind === 'theme' ? [...THEME_NAMES, 'reset'].join(', ')
      : cmd.kind === 'bar' ? BAR_STYLES.join(', ')
      : REPORT_STYLES.join(', ');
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
  for (const name of THEME_NAMES) {
    const pal = THEMES[name];
    const isActive = name === active.theme;
    const mark = isActive ? paint(ascii ? '*' : '●', pal.good, true) : muted(ascii ? 'o' : '○');
    const padName = name.padEnd(11, ' ');
    const { filled, empty } = renderBarStrings(68, 8, { style: active.barStyle, ascii });
    const bar = `${filled ? paint(filled, pal.accent) : ''}${empty ? muted(empty) : ''}`;
    body.push(`  ${mark} ${paint(padName, pal.primary, isActive)} ${bar}`);
  }

  const barChoices = BAR_STYLES.map(s => s === active.barStyle ? paint(`[${s}]`, t.accent, true) : muted(s)).join(' · ');
  const styleChoices = REPORT_STYLES.map(s => s === active.reportStyle ? paint(`[${s}]`, t.cache, true) : muted(s)).join(' · ');
  body.push('');
  body.push(`${muted(l.bars + ': ')}${barChoices}`);
  body.push(`${muted(l.reports + ': ')}${styleChoices}`);
  body.push(muted(l.commands));

  let lines;
  if (active.reportStyle === 'card') {
    lines = renderRailCard(l.title, ` · ${active.theme}`, body, { width: 58, theme: t, color, ascii });
  } else {
    lines = [paint(`Antigrative Dashboard · ${l.title}`, t.primary, true), muted('-'.repeat(44)), ...body];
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
} else {
  const styleCmd = parseStyleCommand(payload.lastUserInput);
  if (!styleCmd) {
    respond({});
  } else {
    let text;
    try {
      let active = config;
      if (styleCmd.resolved && styleCmd.resolved !== '__invalid__') {
        if (styleCmd.resolved === '__reset__') active = resetConfig();
        else if (styleCmd.kind === 'theme') active = saveConfig({ theme: styleCmd.resolved });
        else if (styleCmd.kind === 'bar') active = saveConfig({ barStyle: styleCmd.resolved });
        else if (styleCmd.kind === 'style') active = saveConfig({ reportStyle: styleCmd.resolved });
      }
      const color = colorEnabled();
      const ascii = asciiGlyphs();
      const language = await savedLanguage() || 'en';
      text = renderStyleReply(styleCmd, active, { language, color, ascii });
      if (color) {
        const baseCode = resolveHookColor(active.hookBaseColor, getTheme(active.theme));
        if (baseCode !== '39') text = applyHookBaseColor(text, baseCode);
      }
    } catch {
      debug('style');
      text = 'Antigrative Dashboard: style update unavailable · 主题切换暂不可用';
    }
    respond({ injectSteps: [{ errorMessage: { userMessage: text } }], terminationBehavior: 'terminate' });
  }
}

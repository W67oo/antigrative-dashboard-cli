// Small helpers shared by the status line, the #usage hook and the usage command.

export class InputError extends Error {
  constructor(code) { super(code); this.code = code; }
}

export async function readStdin(limit, stream = process.stdin) {
  let size = 0; const chunks = [];
  for await (const chunk of stream) {
    size += chunk.length;
    if (size > limit) throw new InputError('input-size');
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8').replace(/^\uFEFF/, '')); }
  catch { throw new InputError('input-json'); }
}

// Diagnostics name only the failing stage; payload text and exception
// messages (which can quote input) are never printed.
export function debug(stage) {
  if (process.env.AG_PULSE_CLI_DEBUG) process.stderr.write(`antigrative-dashboard: ${stage}\n`);
}

export async function savedPreferences() {
  try {
    const { PreferencesStore } = await import('../compat/preferences.mjs');
    const saved = await new PreferencesStore().snapshot();
    return {
      language: ['en', 'zh-CN', 'zh-TW'].includes(saved.language) ? saved.language : null,
      cacheRateMode: ['avg', 'latest'].includes(saved.cacheRateMode) ? saved.cacheRateMode : null,
      barHidden: Array.isArray(saved.barHidden) ? saved.barHidden.filter(k => k === 'speed' || k === 'cache') : [],
    };
  } catch { return { language: null, cacheRateMode: null, barHidden: [] }; }
}

export async function savedLanguage() {
  return (await savedPreferences()).language;
}

// `#` is typed identically with Chinese and English input methods. NFKC folds
// the full-width ＃ and full-width letters some keyboards produce.
export const TRIGGERS = ['#usage', '#u', '#用量', '##'];
export function isUsageTrigger(text, triggers = TRIGGERS) {
  if (typeof text !== 'string' || text.length > 40) return false;
  const list = Array.isArray(triggers) && triggers.length ? triggers : TRIGGERS;
  const normalized = text.normalize('NFKC').trim().toLowerCase();
  return list.some(item => typeof item === 'string' && item.normalize('NFKC').trim().toLowerCase() === normalized);
}

export function isHelpTrigger(text) {
  if (typeof text !== 'string' || text.length > 40) return false;
  return /^#(?:help|h|帮助)$/i.test(text.normalize('NFKC').trim());
}

const THEME_ALIASES = {
  '1': 'tokyo', t: 'tokyo', tokyo: 'tokyo', '霓虹': 'tokyo', '东京': 'tokyo',
  '2': 'catppuccin', c: 'catppuccin', catppuccin: 'catppuccin', '粉彩': 'catppuccin', '猫': 'catppuccin',
  '3': 'emerald', e: 'emerald', emerald: 'emerald', '翡翠': 'emerald', '绿': 'emerald',
  '4': 'mono', m: 'mono', mono: 'mono', '极简': 'mono', '黑白': 'mono',
  '5': 'default', d: 'default', default: 'default', '默认': 'default', '经典': 'default',
  n: '__next__', next: '__next__', '+': '__next__',
  '0': '__reset__', r: '__reset__', reset: '__reset__', '重置': '__reset__',
};

const BAR_ALIASES = {
  '1': 'smooth', s: 'smooth', smooth: 'smooth', '平滑': 'smooth',
  '2': 'block', b: 'block', block: 'block', '方块': 'block',
  '3': 'pill', p: 'pill', pill: 'pill', '胶囊': 'pill',
  '4': 'dots', d: 'dots', dots: 'dots', '圆点': 'dots',
  n: '__next__', next: '__next__', '+': '__next__',
};

const STYLE_ALIASES = {
  '1': 'card', c: 'card', card: 'card', '卡片': 'card',
  '2': 'plain', p: 'plain', plain: 'plain', '简洁': 'plain', '纯文本': 'plain',
  n: '__next__', next: '__next__', '+': '__next__',
};

const DIRECT_BAR_ONLY = { smooth: 'smooth', block: 'block', pill: 'pill', dots: 'dots', '平滑': 'smooth', '方块': 'block', '胶囊': 'pill', '圆点': 'dots' };
const DIRECT_STYLE_ONLY = { card: 'card', plain: 'plain', '卡片': 'card', '简洁': 'plain', '纯文本': 'plain' };

export function parseMenuCommand(text) {
  if (typeof text !== 'string' || text.length > 40) return null;
  const normalized = text.normalize('NFKC').trim();
  const match = normalized.match(/^#(?:m|menu|菜单)(?:\s+(\S+)(?:\s+(\S+))?)?$/i);
  if (!match) return null;

  const arg1 = match[1] || null;
  const arg2 = match[2] || null;
  if (!arg1) return { kind: 'menu', rawValue: null, resolved: null };

  const a1 = arg1.toLowerCase();
  if (!arg2) {
    if (['0', 'r', 'reset', '重置'].includes(a1)) return { kind: 'reset', rawValue: arg1, resolved: '__reset__' };
    if (['t', 'theme', '主题'].includes(a1)) return { kind: 'theme', rawValue: arg1, resolved: '__next__' };
    if (['b', 'bar', '进度条'].includes(a1)) return { kind: 'bar', rawValue: arg1, resolved: '__next__' };
    if (['s', 'style', '样式'].includes(a1)) return { kind: 'style', rawValue: arg1, resolved: '__next__' };
    if (Object.hasOwn(THEME_ALIASES, a1)) return { kind: 'theme', rawValue: arg1, resolved: THEME_ALIASES[a1] };
    if (Object.hasOwn(DIRECT_BAR_ONLY, a1)) return { kind: 'bar', rawValue: arg1, resolved: DIRECT_BAR_ONLY[a1] };
    if (Object.hasOwn(DIRECT_STYLE_ONLY, a1)) return { kind: 'style', rawValue: arg1, resolved: DIRECT_STYLE_ONLY[a1] };
    return { kind: 'menu', rawValue: arg1, resolved: '__invalid__' };
  }

  const a2 = arg2.toLowerCase();
  if (['t', 'theme', '主题'].includes(a1)) return { kind: 'theme', rawValue: arg2, resolved: THEME_ALIASES[a2] || '__invalid__' };
  if (['b', 'bar', '进度条'].includes(a1)) return { kind: 'bar', rawValue: arg2, resolved: BAR_ALIASES[a2] || '__invalid__' };
  if (['s', 'style', '样式'].includes(a1)) return { kind: 'style', rawValue: arg2, resolved: STYLE_ALIASES[a2] || '__invalid__' };
  return null;
}

// The global hooks file is shared with the desktop App; only CLI conversations
// (whose brain directory is under ~/.gemini/antigravity-cli) are answered.
export function fromCli(payload) {
  const paths = [payload.transcriptPath, payload.artifactDirectoryPath].filter(value => typeof value === 'string' && value);
  return !paths.length || paths.some(value => /antigravity-cli/i.test(value));
}

// The legacy Windows console host (conhost) often lacks glyphs for these
// symbols and draws hollow boxes. Every replacement keeps the same cell width.
const ASCII = {
  '█': '#', '░': '-', '▁': '_', '▂': '.', '▃': ':', '▄': '-', '▅': '=', '▆': '+', '▇': '*',
  '▏': '=', '▎': '=', '▍': '=', '▌': '=', '▋': '=', '▊': '=', '▉': '=',
  '▰': '#', '▱': '-', '○': 'o',
  '╭': '+', '╮': '+', '╰': '+', '╯': '+', '│': '|',
  '▸': '>', '◈': '*', '⚡': '!', '◷': '@', '→': '>', '–': '-', '🗜': 'C', '✓': 'v', '×': 'x',
  '·': '|', '●': '*', '↑': '^', '↓': 'v', '≈': '~', '↻': '~', '─': '-', '…': '.',
};
const ASCII_RE = /[█░▁-▉▰▱○╭╮╰╯│▸◈⚡◷→–✓×·●↑↓≈↻─…]/g;
export const toAscii = text => text.replace(ASCII_RE, char => ASCII[char] ?? char).replace(/🗜/g, 'C');

// AG_PULSE_CLI_GLYPHS=ascii|unicode forces a mode. Otherwise only a Windows
// session with no modern-terminal marker (Windows Terminal, VS Code, ConEmu,
// mintty/Git Bash set one of these) falls back to ASCII.
export function asciiGlyphs(env = process.env, platform = process.platform) {
  const mode = String(env.AG_PULSE_CLI_GLYPHS || '').toLowerCase();
  if (mode === 'ascii') return true;
  if (mode === 'unicode') return false;
  return platform === 'win32' && !env.WT_SESSION && !env.TERM_PROGRAM && !env.ConEmuANSI && !env.TERM;
}

export const colorEnabled = (env = process.env) => !Object.hasOwn(env, 'NO_COLOR') && env.TERM !== 'dumb';

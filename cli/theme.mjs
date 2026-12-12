// Theme palettes, bar renderers, heat sparklines, and left-rail cards for CLI.

export const THEME_NAMES = ['default', 'tokyo', 'catppuccin', 'emerald', 'mono'];
export const BAR_STYLES = ['block', 'smooth', 'pill', 'dots'];
export const REPORT_STYLES = ['plain', 'card'];

export const THEMES = {
  default: {
    name: 'default',
    text: '37',
    primary: '36',
    accent: '36',
    cache: '35',
    cost: '33',
    good: '32',
    warn: '33',
    danger: '31',
    muted: '39',
    border: '39',
    gemini: '36',
    argon: '36',
    claude: '38;2;218;119;86',
    gpt: '38;2;248;250;252',
    gptLight: '39',
    compUser: '36',
    compAssistant: '35',
    compTool: '33',
    compSystem: '32',
    spark: ['36', '36', '36', '36', '36'],
    htmlVars: {
      accent: '#38bdf8',
      purple: '#c084fc',
      amber: '#fbbf24',
      green: '#4ade80',
      red: '#f87171',
      bg: '#0b0e14',
      card: '#131823',
    },
  },
  tokyo: {
    name: 'tokyo',
    text: '38;2;192;202;245',
    primary: '38;2;122;162;247',
    accent: '38;2;125;207;255',
    cache: '38;2;187;154;247',
    cost: '38;2;224;175;104',
    good: '38;2;158;206;106',
    warn: '38;2;224;175;104',
    danger: '38;2;247;118;142',
    muted: '38;2;86;95;137',
    border: '38;2;65;72;104',
    gemini: '38;2;125;207;255',
    argon: '38;2;42;195;222',
    claude: '38;2;255;158;100',
    gpt: '38;2;248;250;252',
    gptLight: '39',
    compUser: '38;2;122;162;247',
    compAssistant: '38;2;187;154;247',
    compTool: '38;2;224;175;104',
    compSystem: '38;2;158;206;106',
    spark: [
      '38;2;65;72;104',
      '38;2;122;162;247',
      '38;2;125;207;255',
      '38;2;158;206;106',
      '38;2;247;118;142',
    ],
    htmlVars: {
      accent: '#7aa2f7',
      purple: '#bb9af7',
      amber: '#e0af68',
      green: '#9ece6a',
      red: '#f7768e',
      bg: '#1a1b26',
      card: '#24283b',
    },
  },
  catppuccin: {
    name: 'catppuccin',
    text: '38;2;205;214;244',
    primary: '38;2;137;180;250',
    accent: '38;2;137;220;235',
    cache: '38;2;203;166;247',
    cost: '38;2;249;226;175',
    good: '38;2;166;227;161',
    warn: '38;2;250;179;135',
    danger: '38;2;243;139;168',
    muted: '38;2;127;132;156',
    border: '38;2;88;91;112',
    gemini: '38;2;137;220;235',
    argon: '38;2;148;226;213',
    claude: '38;2;250;179;135',
    gpt: '38;2;245;224;220',
    gptLight: '39',
    compUser: '38;2;137;180;250',
    compAssistant: '38;2;203;166;247',
    compTool: '38;2;249;226;175',
    compSystem: '38;2;166;227;161',
    spark: [
      '38;2;88;91;112',
      '38;2;137;180;250',
      '38;2;137;220;235',
      '38;2;166;227;161',
      '38;2;243;139;168',
    ],
    htmlVars: {
      accent: '#89b4fa',
      purple: '#cba6f7',
      amber: '#f9e2af',
      green: '#a6e3a1',
      red: '#f38ba8',
      bg: '#1e1e2e',
      card: '#313244',
    },
  },
  emerald: {
    name: 'emerald',
    text: '38;2;209;250;229',
    primary: '38;2;52;211;153',
    accent: '38;2;16;185;129',
    cache: '38;2;167;243;208',
    cost: '38;2;251;191;36',
    good: '38;2;74;222;128',
    warn: '38;2;250;204;21',
    danger: '38;2;251;113;133',
    muted: '38;2;110;231;183',
    border: '38;2;6;95;70',
    gemini: '38;2;52;211;153',
    argon: '38;2;45;212;191',
    claude: '38;2;251;146;60',
    gpt: '38;2;236;253;245',
    gptLight: '39',
    compUser: '38;2;52;211;153',
    compAssistant: '38;2;45;212;191',
    compTool: '38;2;251;191;36',
    compSystem: '38;2;110;231;183',
    spark: [
      '38;2;6;95;70',
      '38;2;16;185;129',
      '38;2;52;211;153',
      '38;2;167;243;208',
      '38;2;251;191;36',
    ],
    htmlVars: {
      accent: '#34d399',
      purple: '#2dd4bf',
      amber: '#fbbf24',
      green: '#4ade80',
      red: '#fb7185',
      bg: '#061510',
      card: '#0c241c',
    },
  },
  mono: {
    name: 'mono',
    text: '38;2;229;231;235',
    primary: '38;2;243;244;246',
    accent: '38;2;209;213;219',
    cache: '38;2;156;163;175',
    cost: '38;2;229;231;235',
    good: '38;2;209;213;219',
    warn: '38;2;156;163;175',
    danger: '38;2;248;113;113',
    muted: '38;2;107;114;128',
    border: '38;2;75;85;99',
    gemini: '38;2;229;231;235',
    argon: '38;2;209;213;219',
    claude: '38;2;243;244;246',
    gpt: '38;2;249;250;251',
    gptLight: '39',
    compUser: '38;2;243;244;246',
    compAssistant: '38;2;156;163;175',
    compTool: '38;2;107;114;128',
    compSystem: '38;2;209;213;219',
    spark: [
      '38;2;75;85;99',
      '38;2;107;114;128',
      '38;2;156;163;175',
      '38;2;209;213;219',
      '38;2;243;244;246',
    ],
    htmlVars: {
      accent: '#e5e7eb',
      purple: '#9ca3af',
      amber: '#d1d5db',
      green: '#f3f4f6',
      red: '#f87171',
      bg: '#111827',
      card: '#1f2937',
    },
  },
};

export function getTheme(name) {
  return THEMES[name] || THEMES.default;
}

const SMOOTH_PARTS = ['', '▏', '▎', '▍', '▌', '▋', '▊', '▉'];

export function renderBarStrings(percent, size, { style = 'block', ascii = false } = {}) {
  const safeSize = Math.max(0, Math.floor(size));
  const clamped = Math.min(100, Math.max(0, Number.isFinite(percent) ? percent : 0));
  if (safeSize === 0) return { filled: '', empty: '' };

  if (style === 'smooth') {
    const eighths = Math.round((clamped / 100) * safeSize * 8);
    const full = Math.floor(eighths / 8);
    const rem = eighths % 8;
    const fillUnit = ascii ? '#' : '█';
    const partUnit = rem > 0 ? (ascii ? '=' : SMOOTH_PARTS[rem]) : '';
    const emptyUnit = ascii ? '-' : '░';
    const emptyCount = Math.max(0, safeSize - full - (rem > 0 ? 1 : 0));
    return {
      filled: fillUnit.repeat(full) + partUnit,
      empty: emptyUnit.repeat(emptyCount),
    };
  }

  const glyphs = style === 'pill'
    ? { fill: ascii ? '#' : '▰', empty: ascii ? '-' : '▱' }
    : style === 'dots'
      ? { fill: ascii ? '*' : '●', empty: ascii ? 'o' : '○' }
      : { fill: ascii ? '#' : '█', empty: ascii ? '-' : '░' };

  const count = Math.min(safeSize, Math.max(0, Math.round((clamped / 100) * safeSize)));
  return {
    filled: glyphs.fill.repeat(count),
    empty: glyphs.empty.repeat(safeSize - count),
  };
}

export function renderSegmentedBar(segments, size, { color = false, ascii = false } = {}) {
  const safeSize = Math.max(0, Math.floor(size));
  if (safeSize === 0 || !Array.isArray(segments) || !segments.length) return '';

  const valid = segments.map(seg => ({
    pct: Math.max(0, Number(seg?.pct) || 0),
    code: seg?.code || '39',
    asciiChar: seg?.asciiChar || '#',
  }));
  const sumPct = valid.reduce((acc, s) => acc + s.pct, 0);
  if (sumPct <= 0) {
    const empty = (ascii ? '-' : '░').repeat(safeSize);
    return color ? `\x1b[2m${empty}\x1b[0m` : empty;
  }

  const raw = valid.map(s => (s.pct / sumPct) * safeSize);
  const counts = raw.map(v => Math.floor(v));
  let remainder = safeSize - counts.reduce((acc, c) => acc + c, 0);
  const order = raw
    .map((v, i) => ({ i, frac: v - counts[i] }))
    .sort((a, b) => b.frac - a.frac);
  for (let k = 0; k < order.length && remainder > 0; k++) {
    counts[order[k].i] += 1;
    remainder -= 1;
  }

  return valid.map((s, i) => {
    if (counts[i] <= 0) return '';
    const text = (ascii ? s.asciiChar : '█').repeat(counts[i]);
    return color ? `\x1b[${s.code}m${text}\x1b[0m` : text;
  }).join('');
}

export function renderHeatSparkline(values, { theme = THEMES.default, color = false, ascii = false, sqrt = false } = {}) {
  const max = Math.max(0, ...values);
  const ticks = ascii ? ':-=+*#%@' : '▁▂▃▄▅▆▇█';
  const zero = ascii ? '.' : '·';
  const t = typeof theme === 'string' ? getTheme(theme) : (theme || THEMES.default);
  const stops = Array.isArray(t.spark) && t.spark.length ? t.spark : [t.accent || '36'];

  return values.map(value => {
    if (value <= 0 || max <= 0) {
      if (!color) return zero;
      return t.name === 'default' ? `\x1b[2m${zero}\x1b[0m` : `\x1b[${t.muted || '39'}m${zero}\x1b[0m`;
    }
    const ratio = sqrt ? Math.sqrt(value / max) : value / max;
    const idx = Math.min(7, Math.floor(ratio * 7.999));
    const ch = ticks[idx];
    if (!color) return ch;
    if (t.name === 'default') return `\x1b[${t.accent || '36'}m${ch}\x1b[0m`;
    const stopIdx = Math.min(stops.length - 1, Math.floor((idx / 7) * (stops.length - 1 + 0.999)));
    return `\x1b[${stops[stopIdx]}m${ch}\x1b[0m`;
  }).join('');
}

const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
const graphemeList = text => segmenter ? [...segmenter.segment(text)].map(item => item.segment) : Array.from(text);

export const stripAnsi = text => String(text ?? '').replace(/\x1b\[[\d;]*m/g, '');

const glyphCellWidth = cluster => {
  if (!cluster || /^\p{Mark}+$/u.test(cluster)) return 0;
  if (/\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(cluster)) return 2;
  const code = cluster.codePointAt(0);
  return code >= 0x1100 && (code <= 0x115f || code === 0x2329 || code === 0x232a ||
    (code >= 0x2e80 && code <= 0xa4cf && code !== 0x303f) || (code >= 0xac00 && code <= 0xd7a3) ||
    (code >= 0xf900 && code <= 0xfaff) || (code >= 0xfe10 && code <= 0xfe19) ||
    (code >= 0xfe30 && code <= 0xfe6f) || (code >= 0xff00 && code <= 0xff60) ||
    (code >= 0xffe0 && code <= 0xffe6) || (code >= 0x20000 && code <= 0x3fffd)) ? 2 : 1;
};

export const textDisplayWidth = text => graphemeList(stripAnsi(text)).reduce((sum, ch) => sum + glyphCellWidth(ch), 0);

function tokenizeAnsi(text) {
  const tokens = [];
  const re = /\x1b\[[\d;]*m/g;
  let last = 0;
  for (const m of String(text ?? '').matchAll(re)) {
    if (m.index > last) {
      for (const g of graphemeList(text.slice(last, m.index))) {
        tokens.push({ type: 'char', value: g, width: glyphCellWidth(g) });
      }
    }
    tokens.push({ type: 'ansi', value: m[0] });
    last = m.index + m[0].length;
  }
  if (last < String(text ?? '').length) {
    for (const g of graphemeList(String(text).slice(last))) {
      tokens.push({ type: 'char', value: g, width: glyphCellWidth(g) });
    }
  }
  return tokens;
}

export function truncateAnsi(text, maxWidth, { ascii = false } = {}) {
  const limit = Math.max(0, Math.floor(maxWidth));
  if (limit === 0) return '';
  if (textDisplayWidth(text) <= limit) return String(text ?? '');
  const ell = ascii ? '.' : '…';
  const target = Math.max(0, limit - 1);
  let out = '';
  let used = 0;
  let hasAnsi = false;
  for (const tok of tokenizeAnsi(text)) {
    if (tok.type === 'ansi') {
      hasAnsi = true;
      out += tok.value;
      continue;
    }
    if (used + tok.width > target) break;
    out += tok.value;
    used += tok.width;
  }
  return out + (hasAnsi && !out.endsWith('\x1b[0m') ? '\x1b[0m' : '') + ell;
}

export function wrapAnsiLine(text, maxWidth, { continuationIndent = '  ' } = {}) {
  const limit = Math.max(4, Math.floor(maxWidth));
  const raw = String(text ?? '');
  if (textDisplayWidth(raw) <= limit) return [raw];

  const indent = textDisplayWidth(continuationIndent) < limit - 2 ? continuationIndent : '';
  const indentW = textDisplayWidth(indent);
  const tokens = tokenizeAnsi(raw);
  const lines = [];

  let lineTokens = [];
  let lineW = 0;
  let activeSgr = [];
  let lastBreak = null; // { tokLen, width, sgrSnapshot }
  let isFirst = true;

  const updateSgr = (arr, code) => {
    if (code === '\x1b[0m' || code === '\x1b[m') return [];
    const next = [...arr, code];
    return next.length > 4 ? next.slice(-4) : next;
  };

  const emitLine = (sliceTokens, sgrAtEnd) => {
    let str = sliceTokens.map(t => t.value).join('').replace(/\s+$/, '');
    if (sgrAtEnd.length && !str.endsWith('\x1b[0m')) str += '\x1b[0m';
    lines.push(str);
  };

  let i = 0;
  while (i < tokens.length) {
    const tok = tokens[i];
    if (tok.type === 'ansi') {
      activeSgr = updateSgr(activeSgr, tok.value);
      lineTokens.push(tok);
      i++;
      continue;
    }

    if (lineW + tok.width <= limit) {
      lineTokens.push(tok);
      lineW += tok.width;
      if (tok.value === ' ' || tok.value === '·') {
        lastBreak = { idx: i, tokLen: lineTokens.length, sgr: [...activeSgr] };
      }
      i++;
      continue;
    }

    // Overflow: prefer breaking at lastBreak if it made meaningful progress beyond indent.
    const minBreakIdx = isFirst ? 1 : indentW + 2;
    if (lastBreak && lastBreak.tokLen > minBreakIdx) {
      const slice = lineTokens.slice(0, lastBreak.tokLen);
      emitLine(slice, lastBreak.sgr);
      i = lastBreak.idx + 1;
      // Skip leading spaces after a soft space break.
      while (i < tokens.length && tokens[i].type === 'char' && tokens[i].value === ' ') i++;
      activeSgr = [...lastBreak.sgr];
    } else if (lineTokens.some(t => t.type === 'char')) {
      emitLine(lineTokens, activeSgr);
    } else {
      // Single cluster wider than limit; force progress.
      lineTokens.push(tok);
      emitLine(lineTokens, activeSgr);
      i++;
    }

    isFirst = false;
    lineTokens = [];
    if (indent) lineTokens.push({ type: 'char', value: indent, width: indentW });
    if (activeSgr.length) {
      for (const s of activeSgr) lineTokens.push({ type: 'ansi', value: s });
    }
    lineW = indentW;
    lastBreak = null;
  }

  if (lineTokens.length) emitLine(lineTokens, activeSgr);
  return lines.length ? lines : [''];
}

export function renderRailCard(title, subtitle, bodyLines, { width = 56, theme = THEMES.default, color = false, ascii = false } = {}) {
  const t = typeof theme === 'string' ? getTheme(theme) : (theme || THEMES.default);
  const safeWidth = Math.max(24, Math.min(120, Math.floor(width)));
  const innerWidth = Math.max(12, safeWidth - 2);
  const tl = ascii ? '+- ' : '╭─ ';
  const vl = ascii ? '| ' : '│ ';
  const bl = ascii ? '+' : '╰';
  const h = ascii ? '-' : '─';

  const paintBorder = s => {
    if (!color) return s;
    return t.name === 'default' ? `\x1b[2;${t.border}m${s}\x1b[0m` : `\x1b[${t.border}m${s}\x1b[0m`;
  };
  const paintTitle = s => color ? `\x1b[1;${t.primary}m${s}\x1b[0m` : s;
  const paintSub = s => {
    if (!s) return '';
    if (!color) return s;
    return t.name === 'default' ? `\x1b[2m${s}\x1b[0m` : `\x1b[${t.muted}m${s}\x1b[0m`;
  };

  // Reserve 3 chars for `╭─ ` + 3 chars for ` ──`.
  const headerBudget = Math.max(4, safeWidth - textDisplayWidth(tl) - 3);
  let shownTitle = String(title ?? '');
  let shownSub = subtitle ? (subtitle.startsWith(' ') ? subtitle : ` ${subtitle}`) : '';
  if (textDisplayWidth(shownTitle) + textDisplayWidth(shownSub) > headerBudget) {
    const titleW = textDisplayWidth(shownTitle);
    const subBudget = headerBudget - titleW;
    if (subBudget >= 4) {
      shownSub = truncateAnsi(shownSub, subBudget, { ascii });
    } else {
      shownSub = '';
      shownTitle = truncateAnsi(shownTitle, headerBudget, { ascii });
    }
  }
  const headerUsed = textDisplayWidth(tl) + textDisplayWidth(shownTitle) + textDisplayWidth(shownSub) + 1;
  const dashCount = Math.max(2, safeWidth - headerUsed);
  const topLine = `${paintBorder(tl)}${paintTitle(shownTitle)}${paintSub(shownSub)} ${paintBorder(h.repeat(dashCount))}`;
  const bottomLine = paintBorder(bl + h.repeat(Math.max(1, safeWidth - 1)));
  const prefix = paintBorder(vl);
  const middle = [];
  for (const line of (Array.isArray(bodyLines) ? bodyLines : [])) {
    for (const wrapped of wrapAnsiLine(line, innerWidth, { continuationIndent: '  ' })) {
      middle.push(`${prefix}${wrapped}`);
    }
  }
  return [topLine, ...middle, bottomLine];
}

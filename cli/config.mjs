// Unified CLI configuration loader & validator.
// Stored separately at <dataDir>/config.json so Desktop's preferences.json schema stays untouched.
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { THEME_NAMES, BAR_STYLES, REPORT_STYLES, getTheme } from './theme.mjs';

export const HIDEABLE_MODULES = ['speed', 'cache', 'tokens', 'cost', 'turn', 'quota', 'hint'];
export const RESERVED_TRIGGERS = new Set(['#m', '#menu', '#菜单', '#選單', '#h', '#help', '#帮助', '#幫助', '#说明', '#說明']);

export const NAMED_COLORS = {
  white: '37',
  green: '32',
  cyan: '36',
  yellow: '33',
  magenta: '35',
  blue: '34',
  red: '31',
  default: '39',
};

export const DEFAULT_CONFIG = Object.freeze({
  schema: 1,
  theme: 'tokyo',
  barStyle: 'smooth',
  reportStyle: 'card',
  hookBaseColor: 'auto',
  separator: ' · ',
  timezone: 'auto',
  triggers: ['#usage', '#u', '#用量', '##'],
  hidden: [],
  details: false,
  thresholds: {
    contextWarn: 60,
    contextDanger: 90,
    quotaGood: 70,
    quotaWarn: 30,
  },
  barWidths: {
    context: 8,
    quota: 5,
    model: 10,
  },
  limits: {
    maxTranscriptMb: 16,
    maxTranscriptFiles: 200,
    maxSubagentDepth: 5,
    maxSubagentDescendants: 32,
    reportDays: 14,
    topModels: 6,
    watchIntervalMs: 2000,
  },
  update: {
    forkRepo: '',
    forkBranch: '',
    upstreamRepo: '',
  },
});

function defaultDataDir({ env = process.env, home = homedir() } = {}) {
  return env.AG_PULSE_CLI_DATA || join(home, '.gemini', 'antigravity-cli', 'antigrative-dashboard-data');
}

export function configPath({ dir, env = process.env, home = homedir() } = {}) {
  return join(dir || defaultDataDir({ env, home }), 'config.json');
}

export function viewportPath({ dir, env = process.env, home = homedir() } = {}) {
  return join(dir || defaultDataDir({ env, home }), 'viewport.json');
}

export function saveViewportWidth(width, { dir, env = process.env, home = homedir() } = {}) {
  if (!Number.isInteger(width) || width < 20 || width > 500) return false;
  const file = viewportPath({ dir, env, home });
  const existing = readStoredRaw(file);
  if (existing.width === width) return false;
  writeAtomic(file, { width, updatedAt: Date.now() });
  return true;
}

export function detectViewportWidth({ payload = null, dir, env = process.env, home = homedir(), stream = process.stdout, chromeMargin = 0, fallback = 48 } = {}) {
  const validWidth = value => {
    const n = Number(value);
    return Number.isInteger(n) && n >= 20 && n <= 500 ? n : null;
  };
  const margin = Number.isFinite(chromeMargin) ? Math.max(0, Math.floor(chromeMargin)) : 0;
  const safeFallback = Number.isFinite(fallback) ? Math.max(20, Math.min(500, Math.floor(fallback))) : 48;
  const payloadWidth = payload?.terminal_width ?? payload?.terminalWidth;
  let detected = validWidth(env.AG_PULSE_CLI_WIDTH)
    ?? validWidth(payloadWidth)
    ?? (stream?.isTTY ? validWidth(stream.columns) : null)
    ?? validWidth(env.COLUMNS);
  if (detected === null) {
    detected = validWidth(readStoredRaw(viewportPath({ dir, env, home })).width);
  }
  const base = detected ?? safeFallback;
  const afterMargin = Math.max(16, base - margin);
  return Math.min(base, Math.min(200, Math.max(base >= 24 + margin ? 24 : 16, afterMargin)));
}

export function isValidTimezone(tz) {
  if (typeof tz !== 'string') return false;
  const trimmed = tz.trim();
  if (!trimmed || trimmed.length > 64) return false;
  if (trimmed.toLowerCase() === 'auto') return true;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: trimmed });
    return true;
  } catch {
    return false;
  }
}

const SGR_RE = /^(?:[0-9]{1,3})(?:;[0-9]{1,3})*$/;
export function isValidColorSpec(spec) {
  if (typeof spec !== 'string') return false;
  const trimmed = spec.trim();
  if (!trimmed || trimmed.length > 24) return false;
  const lower = trimmed.toLowerCase();
  if (lower === 'auto' || Object.hasOwn(NAMED_COLORS, lower)) return true;
  return SGR_RE.test(trimmed);
}

export function resolveHookColor(spec, theme = getTheme(DEFAULT_CONFIG.theme)) {
  if (typeof spec !== 'string' || !spec.trim()) return theme?.text || '37';
  const trimmed = spec.trim();
  const lower = trimmed.toLowerCase();
  if (lower === 'auto') return theme?.text || '37';
  if (Object.hasOwn(NAMED_COLORS, lower)) return NAMED_COLORS[lower];
  if (SGR_RE.test(trimmed) && trimmed.length <= 24) return trimmed;
  return '37';
}

const intIn = (val, min, max, fallback) => {
  const n = Number(val);
  return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
};

const numIn = (val, min, max, fallback) => {
  const n = Number(val);
  return Number.isFinite(n) && n >= min && n <= max ? n : fallback;
};

const isReservedTrigger = value => RESERVED_TRIGGERS.has(String(value || '').normalize('NFKC').trim().toLowerCase());

const cleanTriggers = (list, fallback) => {
  if (!Array.isArray(list)) return [...fallback];
  const out = [];
  const seen = new Set();
  for (const item of list) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed || trimmed.length > 40) continue;
    const norm = trimmed.normalize('NFKC').toLowerCase();
    if (RESERVED_TRIGGERS.has(norm) || seen.has(norm)) continue;
    seen.add(norm);
    out.push(trimmed);
    if (out.length >= 16) break;
  }
  return out.length ? out : [...fallback];
};

const cleanHidden = list => {
  if (!Array.isArray(list)) return [];
  return HIDEABLE_MODULES.filter(m => list.includes(m));
};

const REPO_RE = /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/;
const BRANCH_RE = /^[A-Za-z0-9._/-]{1,80}$/;

const cleanRepo = (val, fallback = '') => {
  if (typeof val !== 'string') return fallback;
  const trimmed = val.trim();
  if (!trimmed) return '';
  return REPO_RE.test(trimmed) ? trimmed : fallback;
};

const cleanBranch = (val, fallback = '') => {
  if (typeof val !== 'string') return fallback;
  const trimmed = val.trim();
  if (!trimmed) return '';
  return BRANCH_RE.test(trimmed) && !trimmed.startsWith('-') ? trimmed : fallback;
};

const cleanSeparator = (val, fallback = DEFAULT_CONFIG.separator) => {
  if (typeof val !== 'string') return fallback;
  const sanitized = val.replace(/[\r\n\x00-\x1f\x7f]/g, '');
  return sanitized.length > 0 && sanitized.length <= 8 ? sanitized : fallback;
};

export function normalizeConfig(raw) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const th = src.thresholds && typeof src.thresholds === 'object' && !Array.isArray(src.thresholds) ? src.thresholds : {};
  const bw = src.barWidths && typeof src.barWidths === 'object' && !Array.isArray(src.barWidths) ? src.barWidths : {};
  const lm = src.limits && typeof src.limits === 'object' && !Array.isArray(src.limits) ? src.limits : {};
  const up = src.update && typeof src.update === 'object' && !Array.isArray(src.update) ? src.update : {};

  let contextWarn = numIn(th.contextWarn, 1, 99, DEFAULT_CONFIG.thresholds.contextWarn);
  let contextDanger = numIn(th.contextDanger, 2, 100, DEFAULT_CONFIG.thresholds.contextDanger);
  if (contextWarn >= contextDanger) {
    contextWarn = DEFAULT_CONFIG.thresholds.contextWarn;
    contextDanger = DEFAULT_CONFIG.thresholds.contextDanger;
  }

  let quotaWarn = numIn(th.quotaWarn, 1, 99, DEFAULT_CONFIG.thresholds.quotaWarn);
  let quotaGood = numIn(th.quotaGood, 2, 100, DEFAULT_CONFIG.thresholds.quotaGood);
  if (quotaWarn >= quotaGood) {
    quotaWarn = DEFAULT_CONFIG.thresholds.quotaWarn;
    quotaGood = DEFAULT_CONFIG.thresholds.quotaGood;
  }

  return {
    schema: 1,
    theme: THEME_NAMES.includes(src.theme) ? src.theme : DEFAULT_CONFIG.theme,
    barStyle: BAR_STYLES.includes(src.barStyle) ? src.barStyle : DEFAULT_CONFIG.barStyle,
    reportStyle: REPORT_STYLES.includes(src.reportStyle) ? src.reportStyle : DEFAULT_CONFIG.reportStyle,
    hookBaseColor: isValidColorSpec(src.hookBaseColor) ? src.hookBaseColor.trim() : DEFAULT_CONFIG.hookBaseColor,
    separator: cleanSeparator(src.separator, DEFAULT_CONFIG.separator),
    timezone: isValidTimezone(src.timezone) ? (src.timezone.trim().toLowerCase() === 'auto' ? 'auto' : src.timezone.trim()) : DEFAULT_CONFIG.timezone,
    triggers: cleanTriggers(src.triggers, DEFAULT_CONFIG.triggers),
    hidden: cleanHidden(src.hidden),
    details: typeof src.details === 'boolean' ? src.details : DEFAULT_CONFIG.details,
    thresholds: {
      contextWarn,
      contextDanger,
      quotaGood,
      quotaWarn,
    },
    barWidths: {
      context: intIn(bw.context, 2, 24, DEFAULT_CONFIG.barWidths.context),
      quota: intIn(bw.quota, 2, 20, DEFAULT_CONFIG.barWidths.quota),
      model: intIn(bw.model, 4, 24, DEFAULT_CONFIG.barWidths.model),
    },
    limits: {
      maxTranscriptMb: intIn(lm.maxTranscriptMb, 1, 256, DEFAULT_CONFIG.limits.maxTranscriptMb),
      maxTranscriptFiles: intIn(lm.maxTranscriptFiles, 10, 2000, DEFAULT_CONFIG.limits.maxTranscriptFiles),
      maxSubagentDepth: intIn(lm.maxSubagentDepth, 1, 12, DEFAULT_CONFIG.limits.maxSubagentDepth),
      maxSubagentDescendants: intIn(lm.maxSubagentDescendants, 1, 256, DEFAULT_CONFIG.limits.maxSubagentDescendants),
      reportDays: intIn(lm.reportDays, 3, 60, DEFAULT_CONFIG.limits.reportDays),
      topModels: intIn(lm.topModels, 1, 20, DEFAULT_CONFIG.limits.topModels),
      watchIntervalMs: intIn(lm.watchIntervalMs, 500, 60000, DEFAULT_CONFIG.limits.watchIntervalMs),
    },
    update: {
      forkRepo: cleanRepo(up.forkRepo, DEFAULT_CONFIG.update.forkRepo),
      forkBranch: cleanBranch(up.forkBranch, DEFAULT_CONFIG.update.forkBranch),
      upstreamRepo: cleanRepo(up.upstreamRepo, DEFAULT_CONFIG.update.upstreamRepo),
    },
  };
}

function readStoredRaw(file) {
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function hasExplicitHidden({ dir, env = process.env, home = homedir() } = {}) {
  if (typeof env.AG_PULSE_CLI_HIDDEN === 'string' && env.AG_PULSE_CLI_HIDDEN.trim() !== '') return true;
  const stored = readStoredRaw(configPath({ dir, env, home }));
  return Object.hasOwn(stored, 'hidden') && Array.isArray(stored.hidden);
}

export function loadConfig({ dir, env = process.env, home = homedir() } = {}) {
  const file = configPath({ dir, env, home });
  const base = normalizeConfig(readStoredRaw(file));

  const envTheme = typeof env.AG_PULSE_CLI_THEME === 'string' ? env.AG_PULSE_CLI_THEME.trim().toLowerCase() : '';
  if (THEME_NAMES.includes(envTheme)) base.theme = envTheme;

  const envBar = typeof env.AG_PULSE_CLI_BAR_STYLE === 'string' ? env.AG_PULSE_CLI_BAR_STYLE.trim().toLowerCase() : '';
  if (BAR_STYLES.includes(envBar)) base.barStyle = envBar;

  const envReport = typeof env.AG_PULSE_CLI_REPORT_STYLE === 'string' ? env.AG_PULSE_CLI_REPORT_STYLE.trim().toLowerCase() : '';
  if (REPORT_STYLES.includes(envReport)) base.reportStyle = envReport;

  const envHook = env.AG_PULSE_CLI_HOOK_COLOR;
  if (isValidColorSpec(envHook)) base.hookBaseColor = envHook.trim();

  const envTz = env.AG_PULSE_CLI_TZ;
  if (isValidTimezone(envTz)) base.timezone = envTz.trim().toLowerCase() === 'auto' ? 'auto' : envTz.trim();

  if (typeof env.AG_PULSE_CLI_TRIGGERS === 'string' && env.AG_PULSE_CLI_TRIGGERS.trim()) {
    base.triggers = cleanTriggers(env.AG_PULSE_CLI_TRIGGERS.split(','), base.triggers);
  }

  if (typeof env.AG_PULSE_CLI_HIDDEN === 'string') {
    const raw = env.AG_PULSE_CLI_HIDDEN.trim();
    if (raw.toLowerCase() === 'none') {
      base.hidden = [];
    } else if (raw) {
      const parsed = cleanHidden(raw.split(',').map(s => s.trim().toLowerCase()).filter(Boolean));
      if (parsed.length) base.hidden = parsed;
    }
  }

  const envDetails = typeof env.AG_PULSE_CLI_DETAILS === 'string' ? env.AG_PULSE_CLI_DETAILS.trim().toLowerCase() : '';
  if (envDetails === '1' || envDetails === 'true' || envDetails === 'on') base.details = true;
  else if (envDetails === '0' || envDetails === 'false' || envDetails === 'off') base.details = false;

  if (env.AG_PULSE_CLI_WATCH_MS !== undefined) {
    base.limits.watchIntervalMs = intIn(env.AG_PULSE_CLI_WATCH_MS, 500, 60000, base.limits.watchIntervalMs);
  }
  if (env.AG_PULSE_CLI_MAX_FILES !== undefined) {
    base.limits.maxTranscriptFiles = intIn(env.AG_PULSE_CLI_MAX_FILES, 10, 2000, base.limits.maxTranscriptFiles);
  }
  if (env.AG_PULSE_CLI_MAX_MB !== undefined) {
    base.limits.maxTranscriptMb = intIn(env.AG_PULSE_CLI_MAX_MB, 1, 256, base.limits.maxTranscriptMb);
  }

  return base;
}

function writeAtomic(file, obj) {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`;
  try {
    writeFileSync(tmp, JSON.stringify(obj, null, 2) + '\n', { mode: 0o600 });
    renameSync(tmp, file);
  } finally {
    rmSync(tmp, { force: true });
  }
}

const isPlainObj = v => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const checkInt = (name, val, min, max) => {
  if (!Number.isInteger(val) || val < min || val > max) {
    throw new Error(`Invalid ${name} (${val}). Expected integer ${min}..${max}.`);
  }
};
const checkNum = (name, val, min, max) => {
  if (typeof val !== 'number' || !Number.isFinite(val) || val < min || val > max) {
    throw new Error(`Invalid ${name} (${val}). Expected number ${min}..${max}.`);
  }
};

export function saveConfig(patch, { dir, env = process.env, home = homedir() } = {}) {
  if (!isPlainObj(patch)) {
    throw new Error('Invalid config patch object.');
  }

  if (Object.hasOwn(patch, 'theme') && !THEME_NAMES.includes(patch.theme)) {
    throw new Error(`Invalid theme "${patch.theme}". Expected: ${THEME_NAMES.join(', ')}`);
  }
  if (Object.hasOwn(patch, 'barStyle') && !BAR_STYLES.includes(patch.barStyle)) {
    throw new Error(`Invalid barStyle "${patch.barStyle}". Expected: ${BAR_STYLES.join(', ')}`);
  }
  if (Object.hasOwn(patch, 'reportStyle') && !REPORT_STYLES.includes(patch.reportStyle)) {
    throw new Error(`Invalid reportStyle "${patch.reportStyle}". Expected: ${REPORT_STYLES.join(', ')}`);
  }
  if (Object.hasOwn(patch, 'hookBaseColor') && !isValidColorSpec(patch.hookBaseColor)) {
    throw new Error(`Invalid hookBaseColor "${patch.hookBaseColor}". Expected auto, color name, or ANSI SGR digits.`);
  }
  if (Object.hasOwn(patch, 'separator')) {
    if (typeof patch.separator !== 'string' || cleanSeparator(patch.separator, '') === '') {
      throw new Error('Invalid separator; expected 1..8 non-control characters.');
    }
  }
  if (Object.hasOwn(patch, 'timezone') && !isValidTimezone(patch.timezone)) {
    throw new Error(`Invalid timezone "${patch.timezone}". Expected "auto" or an IANA timezone like "Asia/Shanghai".`);
  }
  if (Object.hasOwn(patch, 'details') && typeof patch.details !== 'boolean') {
    throw new Error('Invalid details flag; expected boolean.');
  }
  if (Object.hasOwn(patch, 'hidden')) {
    if (!Array.isArray(patch.hidden) || patch.hidden.some(k => !HIDEABLE_MODULES.includes(k))) {
      throw new Error(`Invalid hidden module list. Expected subset of: ${HIDEABLE_MODULES.join(', ')}`);
    }
  }
  if (Object.hasOwn(patch, 'triggers')) {
    if (!Array.isArray(patch.triggers) || !patch.triggers.length || patch.triggers.some(t => typeof t !== 'string' || !t.trim() || t.trim().length > 40)) {
      throw new Error('Invalid triggers list; expected non-empty array of short strings.');
    }
    if (patch.triggers.some(isReservedTrigger)) {
      throw new Error('Triggers cannot shadow reserved menu/help commands (#m, #menu, #h, #help).');
    }
  }

  const file = configPath({ dir, env, home });
  const current = normalizeConfig(readStoredRaw(file));

  if (Object.hasOwn(patch, 'thresholds')) {
    if (!isPlainObj(patch.thresholds)) throw new Error('Invalid thresholds object.');
    const th = { ...current.thresholds, ...patch.thresholds };
    checkNum('thresholds.contextWarn', th.contextWarn, 1, 99);
    checkNum('thresholds.contextDanger', th.contextDanger, 2, 100);
    if (th.contextWarn >= th.contextDanger) throw new Error('thresholds.contextWarn must be < thresholds.contextDanger.');
    checkNum('thresholds.quotaWarn', th.quotaWarn, 1, 99);
    checkNum('thresholds.quotaGood', th.quotaGood, 2, 100);
    if (th.quotaWarn >= th.quotaGood) throw new Error('thresholds.quotaWarn must be < thresholds.quotaGood.');
  }

  if (Object.hasOwn(patch, 'barWidths')) {
    if (!isPlainObj(patch.barWidths)) throw new Error('Invalid barWidths object.');
    const bw = { ...current.barWidths, ...patch.barWidths };
    checkInt('barWidths.context', bw.context, 2, 24);
    checkInt('barWidths.quota', bw.quota, 2, 20);
    checkInt('barWidths.model', bw.model, 4, 24);
  }

  if (Object.hasOwn(patch, 'limits')) {
    if (!isPlainObj(patch.limits)) throw new Error('Invalid limits object.');
    const lm = { ...current.limits, ...patch.limits };
    checkInt('limits.maxTranscriptMb', lm.maxTranscriptMb, 1, 256);
    checkInt('limits.maxTranscriptFiles', lm.maxTranscriptFiles, 10, 2000);
    checkInt('limits.maxSubagentDepth', lm.maxSubagentDepth, 1, 12);
    checkInt('limits.maxSubagentDescendants', lm.maxSubagentDescendants, 1, 256);
    checkInt('limits.reportDays', lm.reportDays, 3, 60);
    checkInt('limits.topModels', lm.topModels, 1, 20);
    checkInt('limits.watchIntervalMs', lm.watchIntervalMs, 500, 60000);
  }

  if (Object.hasOwn(patch, 'update')) {
    if (!isPlainObj(patch.update)) throw new Error('Invalid update object.');
    const up = patch.update;
    for (const key of ['forkRepo', 'upstreamRepo']) {
      if (Object.hasOwn(up, key)) {
        if (typeof up[key] !== 'string' || (up[key].trim() && !REPO_RE.test(up[key].trim()))) {
          throw new Error(`Invalid update.${key}; expected "owner/repo" or empty string.`);
        }
      }
    }
    if (Object.hasOwn(up, 'forkBranch')) {
      if (typeof up.forkBranch !== 'string' || (up.forkBranch.trim() && (!BRANCH_RE.test(up.forkBranch.trim()) || up.forkBranch.trim().startsWith('-')))) {
        throw new Error('Invalid update.forkBranch.');
      }
    }
  }

  const merged = normalizeConfig({
    ...current,
    ...patch,
    thresholds: { ...current.thresholds, ...(patch.thresholds || {}) },
    barWidths: { ...current.barWidths, ...(patch.barWidths || {}) },
    limits: { ...current.limits, ...(patch.limits || {}) },
    update: { ...current.update, ...(patch.update || {}) },
  });
  writeAtomic(file, merged);
  return merged;
}

export function resetConfig({ dir, env = process.env, home = homedir() } = {}) {
  const file = configPath({ dir, env, home });
  const fresh = normalizeConfig(DEFAULT_CONFIG);
  writeAtomic(file, fresh);
  return fresh;
}

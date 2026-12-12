// Unified CLI configuration loader & validator.
// Stored separately at <dataDir>/config.json so Desktop's preferences.json schema stays untouched.
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { THEME_NAMES, BAR_STYLES, REPORT_STYLES, getTheme } from './theme.mjs';

export const HIDEABLE_MODULES = ['speed', 'cache', 'tokens', 'cost', 'turn', 'quota', 'hint'];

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
  let detected = validWidth(env.AG_PULSE_CLI_WIDTH)
    ?? validWidth(payload?.terminal_width)
    ?? (stream?.isTTY ? validWidth(stream.columns) : null)
    ?? validWidth(env.COLUMNS);
  if (detected === null) {
    detected = validWidth(readStoredRaw(viewportPath({ dir, env, home })).width);
  }
  const base = detected ?? fallback;
  return Math.max(24, Math.min(200, base - Math.max(0, chromeMargin)));
}

export function isValidTimezone(tz) {
  if (tz === 'auto') return true;
  if (typeof tz !== 'string' || !tz.trim() || tz.length > 64) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz.trim() });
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
  if (trimmed === 'auto' || Object.hasOwn(NAMED_COLORS, trimmed.toLowerCase())) return true;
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

const cleanTriggers = (list, fallback) => {
  if (!Array.isArray(list)) return [...fallback];
  const out = [];
  const seen = new Set();
  for (const item of list) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed || trimmed.length > 40) continue;
    const norm = trimmed.normalize('NFKC').toLowerCase();
    if (seen.has(norm)) continue;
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

const cleanRepo = (val, fallback = '') => {
  if (typeof val !== 'string') return fallback;
  const trimmed = val.trim();
  if (!trimmed) return '';
  return /^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(trimmed) ? trimmed : fallback;
};

const cleanBranch = (val, fallback = '') => {
  if (typeof val !== 'string') return fallback;
  const trimmed = val.trim();
  if (!trimmed) return '';
  return /^[A-Za-z0-9._/-]{1,80}$/.test(trimmed) && !trimmed.startsWith('-') ? trimmed : fallback;
};

export function normalizeConfig(raw) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const th = src.thresholds && typeof src.thresholds === 'object' ? src.thresholds : {};
  const bw = src.barWidths && typeof src.barWidths === 'object' ? src.barWidths : {};
  const lm = src.limits && typeof src.limits === 'object' ? src.limits : {};
  const up = src.update && typeof src.update === 'object' ? src.update : {};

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
    separator: typeof src.separator === 'string' && src.separator.length > 0 && src.separator.length <= 8
      ? src.separator.replace(/[\r\n\x00-\x1f\x7f]/g, '') || DEFAULT_CONFIG.separator
      : DEFAULT_CONFIG.separator,
    timezone: isValidTimezone(src.timezone) ? (src.timezone === 'auto' ? 'auto' : src.timezone.trim()) : DEFAULT_CONFIG.timezone,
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

export function loadConfig({ dir, env = process.env, home = homedir() } = {}) {
  const file = configPath({ dir, env, home });
  const base = normalizeConfig(readStoredRaw(file));

  const envTheme = env.AG_PULSE_CLI_THEME;
  if (THEME_NAMES.includes(envTheme)) base.theme = envTheme;

  const envBar = env.AG_PULSE_CLI_BAR_STYLE;
  if (BAR_STYLES.includes(envBar)) base.barStyle = envBar;

  const envReport = env.AG_PULSE_CLI_REPORT_STYLE;
  if (REPORT_STYLES.includes(envReport)) base.reportStyle = envReport;

  const envHook = env.AG_PULSE_CLI_HOOK_COLOR;
  if (isValidColorSpec(envHook)) base.hookBaseColor = envHook.trim();

  const envTz = env.AG_PULSE_CLI_TZ;
  if (isValidTimezone(envTz)) base.timezone = envTz === 'auto' ? 'auto' : envTz.trim();

  if (typeof env.AG_PULSE_CLI_TRIGGERS === 'string' && env.AG_PULSE_CLI_TRIGGERS.trim()) {
    base.triggers = cleanTriggers(env.AG_PULSE_CLI_TRIGGERS.split(','), base.triggers);
  }

  if (typeof env.AG_PULSE_CLI_HIDDEN === 'string') {
    const raw = env.AG_PULSE_CLI_HIDDEN.trim();
    base.hidden = raw === 'none' || raw === ''
      ? []
      : cleanHidden(raw.split(',').map(s => s.trim()).filter(Boolean));
  }

  if (env.AG_PULSE_CLI_DETAILS === '1' || env.AG_PULSE_CLI_DETAILS === 'true') base.details = true;
  else if (env.AG_PULSE_CLI_DETAILS === '0' || env.AG_PULSE_CLI_DETAILS === 'false') base.details = false;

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

export function saveConfig(patch, { dir, env = process.env, home = homedir() } = {}) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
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
  }

  const file = configPath({ dir, env, home });
  const current = normalizeConfig(readStoredRaw(file));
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

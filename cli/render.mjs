import { compact, percentage, countdown, money, duration } from './metrics.mjs';
import { toAscii } from './common.mjs';
import { THEMES, getTheme, renderBarStrings } from './theme.mjs';

// Some minimal Node builds lack full ICU; code points are a safe fallback.
const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
export const clusters = text => segmenter ? [...segmenter.segment(text)].map(item => item.segment) : Array.from(text);
export function cellWidth(cluster) {
  if (/^\p{Mark}+$/u.test(cluster)) return 0;
  if (/\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(cluster)) return 2;
  const code = cluster.codePointAt(0);
  return code >= 0x1100 && (code <= 0x115f || code === 0x2329 || code === 0x232a ||
    (code >= 0x2e80 && code <= 0xa4cf && code !== 0x303f) || (code >= 0xac00 && code <= 0xd7a3) ||
    (code >= 0xf900 && code <= 0xfaff) || (code >= 0xfe10 && code <= 0xfe19) ||
    (code >= 0xfe30 && code <= 0xfe6f) || (code >= 0xff00 && code <= 0xff60) ||
    (code >= 0xffe0 && code <= 0xffe6) || (code >= 0x20000 && code <= 0x3fffd)) ? 2 : 1;
}
export const displayWidth = text => clusters(text).reduce((sum, item) => sum + cellWidth(item), 0);
export function truncate(text, width) {
  if (displayWidth(text) <= width) return text;
  let result = '', used = 0;
  for (const item of clusters(text)) {
    const size = cellWidth(item);
    if (used + size > width - 1) break;
    result += item; used += size;
  }
  return result + (width > 0 ? '…' : '');
}

export const labels = {
  en: { context: 'Context', cache: 'Cache', cacheRead: 'Cache read', tokens: 'Tokens', capacity: 'Capacity',
    created: 'Cache write', input: 'Input', output: 'Output', left: 'left', quota: 'Quota', week: 'week',
    disabled: 'Unavailable', unknown: 'Unknown', idle: 'Ready', thinking: 'Thinking', working: 'Working', tool_use: 'Tool',
    reviewing: 'Reviewing', authenticating: 'Signing in', initializing: 'Starting', error: 'Error',
    subagents: 'subagents', tasks: 'tasks', sandbox: 'sandbox',
    turn: 'Turn', lastTurn: 'Last turn', hint: '#usage details', request: 'request', read: 'read' },
  'zh-CN': { context: '上下文', cache: '缓存', cacheRead: '缓存读取', tokens: 'Token', capacity: '容量',
    created: '缓存写入', input: '输入', output: '输出', left: '剩余', quota: '额度', week: '周',
    disabled: '不可用', unknown: '未知', idle: '就绪', thinking: '思考中', working: '生成中', tool_use: '工具',
    reviewing: '审核中', authenticating: '认证中', initializing: '启动中', error: '异常',
    subagents: '子代理', tasks: '后台任务', sandbox: '沙箱',
    turn: '本轮', lastTurn: '上轮', hint: '#usage 详情', request: '本次', read: '读取' },
  'zh-TW': { context: '上下文', cache: '快取', cacheRead: '快取讀取', tokens: 'Token', capacity: '容量',
    created: '快取寫入', input: '輸入', output: '輸出', left: '剩餘', quota: '配額', week: '週',
    disabled: '無法使用', unknown: '未知', idle: '就緒', thinking: '思考中', working: '生成中', tool_use: '工具',
    reviewing: '審核中', authenticating: '認證中', initializing: '啟動中', error: '異常',
    subagents: '子代理', tasks: '背景任務', sandbox: '沙盒',
    turn: '本輪', lastTurn: '上輪', hint: '#usage 詳情', request: '本次', read: '讀取' },
};

export const quotaGroups = (week, theme = THEMES.default) => ({
  'gemini-5h': ['gemini', 'Gemini', '5h', theme.gemini || 36],
  'gemini-weekly': ['gemini', 'Gemini', week, theme.gemini || 36],
  '3p-5h': ['3p', 'Claude/GPT', '5h', theme.claude || 35],
  '3p-weekly': ['3p', 'Claude/GPT', week, theme.claude || 35],
  'gemini-argon-wtu-weekly': ['gemini-argon', 'Argon', week, theme.argon || 36],
});

export function groupQuotas(quotas, model, week, theme = THEMES.default) {
  // Group only exact contract IDs; unknown future buckets keep their identity.
  const known = quotaGroups(week, theme), groups = new Map();
  for (const quota of quotas) {
    const keyId = quota.bucketId !== undefined ? quota.bucketId : quota.id;
    const mapping = known[keyId];
    const [id, name, window, code] = mapping || [quota.id, quota.id, null, theme.gemini || 36];
    const mapKey = (mapping ? 'family:' : 'bucket:') + id;
    if (!groups.has(mapKey)) groups.set(mapKey, { id, name, code, known: !!mapping, windows: [] });
    groups.get(mapKey).windows.push({ ...quota, window });
  }
  const identity = model || '';
  const argon = /(?:^|[^a-z])argon(?:$|[^a-z])/i.test(identity);
  // The payload, not a plan-name guess or the model label alone, determines
  // whether this account exposes a dedicated Argon pool. Never create one.
  const active = argon ? (groups.has('family:gemini-argon') ? 'gemini-argon' : groups.has('family:gemini') ? 'gemini' : null)
    : /^gemini\b/i.test(identity) ? 'gemini' : /^(claude\b|gpt\b|o[134](?:-|$))/i.test(identity) ? '3p' : null;
  for (const group of groups.values()) group.windows.sort((a, b) => (a.window === '5h' ? -1 : 1) - (b.window === '5h' ? -1 : 1));
  return [...groups.values()].sort((a, b) => (b.known && b.id === active ? 1 : 0) - (a.known && a.id === active ? 1 : 0) ||
    (b.known ? 1 : 0) - (a.known ? 1 : 0) || a.name.localeCompare(b.name));
}

export const quotaCode = (remaining, thresholds = { quotaGood: 70, quotaWarn: 30 }, theme = null) => {
  if (remaining === null) return theme ? (theme.muted || 39) : 39;
  const good = thresholds?.quotaGood ?? 70;
  const warn = thresholds?.quotaWarn ?? 30;
  if (remaining >= good) return theme ? theme.good : 32;
  if (remaining >= warn) return theme ? theme.warn : 33;
  return theme ? theme.danger : 31;
};

export const contextCode = (used, thresholds = { contextWarn: 60, contextDanger: 90 }, theme = null) => {
  const danger = thresholds?.contextDanger ?? 90;
  const warn = thresholds?.contextWarn ?? 60;
  if (used !== null && used >= danger) return theme ? theme.danger : 31;
  if (used !== null && used >= warn) return theme ? theme.warn : 33;
  return theme ? theme.accent : 36;
};

// A segment lists display variants from widest to narrowest. Each variant has
// the priority of keeping it; the lowest-priority variant steps down first.
// `null` as a variant drops the segment.
const variant = (pri, ...parts) => ({ pri, parts: parts.flat() });

export function render(metrics, { language = 'en', width = metrics.width, color = true, details = false,
  lightBackground = false, now = Date.now(), stats = null, hint = true, ascii = false,
  cacheRateMode = 'avg', barHidden = [], theme = 'default', barStyle = 'block',
  separator = ' · ', thresholds = { contextWarn: 60, contextDanger: 90, quotaGood: 70, quotaWarn: 30 },
  barWidths = { context: 8, quota: 5 } } = {}) {
  const l = labels[language] || labels.en;
  const t = typeof theme === 'string' ? getTheme(theme) : (theme || THEMES.default);
  const isDefaultTheme = t.name === 'default';
  width = Math.max(1, Math.min(500, width));
  const baseText = isDefaultTheme ? 39 : t.text;
  const part = (text, code = baseText, bold = false, dim = false) => ({ text, code, bold, dim });
  const subtle = text => isDefaultTheme ? part(text, 39, false, true) : part(text, t.muted, false, false);
  const plain = parts => parts.map(item => item.text).join('');
  const fit = parts => {
    if (displayWidth(plain(parts)) <= width) return parts;
    const result = []; let left = width - 1;
    for (const item of parts) {
      let text = '';
      for (const cluster of clusters(item.text)) {
        const size = cellWidth(cluster);
        if (size > left) break;
        text += cluster; left -= size;
      }
      if (text) result.push({ ...item, text });
      if (text !== item.text) break;
    }
    return [...result, subtle('…')];
  };
  const paint = parts => fit(parts).map(item => color
    ? `\x1b[${item.bold ? '1;' : item.dim ? '2;' : ''}${item.code}m${item.text}\x1b[0m` : item.text).join('');
  const bar = (value, code, size) => {
    if (value === null) return [];
    const { filled, empty } = renderBarStrings(value, size, { style: barStyle, ascii });
    const out = [];
    if (filled) out.push(part(filled, code));
    if (empty) out.push(subtle(empty));
    return out;
  };
  const sep = separator || ' · ';
  const layout = segments => {
    const pick = segments.map(() => 0);
    const build = () => {
      const out = [];
      segments.forEach((segment, index) => {
        const chosen = segment.variants[pick[index]];
        if (!chosen || !chosen.parts.length) return;
        if (out.length) out.push(subtle(segment.lead ?? sep));
        out.push(...chosen.parts);
      });
      return out;
    };
    let row = build();
    while (displayWidth(plain(row)) > width) {
      let best = -1;
      segments.forEach((segment, index) => {
        if (pick[index] >= segment.variants.length - 1) return;
        if (best < 0 || segment.variants[pick[index]].pri < segments[best].variants[pick[best]].pri) best = index;
      });
      if (best < 0) break;
      pick[best]++; row = build();
    }
    return row;
  };
  const tokenParts = (input, output, bold = true) => [
    ...(input !== null ? [subtle('↑'), part(compact(input), baseText, bold)] : []),
    ...(input !== null && output !== null ? [subtle(' ')] : []),
    ...(output !== null ? [subtle('↓'), part(compact(output), baseText, bold)] : []),
  ];

  // Row 1: context, conversation tokens, cache, estimated speed, cost and state.
  const hidden = Array.isArray(barHidden) ? barHidden : [];
  const used = metrics.context.usedPercentage, level = contextCode(used, thresholds, t);
  const dangerThreshold = thresholds?.contextDanger ?? 90;
  const ctxBarWidth = barWidths?.context ?? 8;
  const quotaBarWidth = barWidths?.quota ?? 5;
  const alert = used !== null && used >= dangerThreshold ? [part(' !', t.danger, true)] : [];
  const value = digits => part(percentage(used, digits), used === null ? baseText : level, true);
  const main = [{ variants: [
    variant(35, part(`${l.context} `), value(1), ...alert, ...(used !== null ? [subtle(' '), ...bar(used, level, ctxBarWidth)] : [])),
    variant(76, part(`${l.context} `), value(1), ...alert),
    variant(999, value(0), ...alert)] }];
  const totals = metrics.totals || { input: null, output: null };
  if (!hidden.includes('tokens') && (totals.input !== null || totals.output !== null)) main.push({ variants: [
    variant(50, part(`${l.tokens} `), ...tokenParts(totals.input, totals.output)),
    variant(68, ...tokenParts(totals.input, totals.output)), null] });
  if (!hidden.includes('cache')) {
    const sessionRate = stats?.session?.cacheRate ?? null;
    const cacheRate = cacheRateMode === 'latest'
      ? (metrics.requestCacheRate ?? sessionRate ?? null)
      : (sessionRate ?? metrics.requestCacheRate ?? null);
    const read = metrics.cacheReadTokens;
    const cacheShort = language === 'zh-CN' ? '缓' : language === 'zh-TW' ? '快' : 'C';
    if (cacheRate !== null) main.push({ variants: [
      variant(40, part(`${l.cache} `), part(percentage(cacheRate), t.cache, true)),
      variant(86, part(`${l.cache} `), part(percentage(cacheRate, 0), t.cache, true)),
      variant(999, part(cacheShort, baseText), part(percentage(cacheRate, 0), t.cache, true))] });
    else main.push({ variants: [
      variant(40, part(`${l.cacheRead} `), part(compact(read), read === null ? baseText : t.cache, true)),
      variant(86, part(`${l.cache} `), part(compact(read), read === null ? baseText : t.cache, true)), null] });
  }
  const tps = stats?.turn?.tps ?? stats?.session?.tps ?? null;
  if (!hidden.includes('speed') && tps !== null) main.push({ variants: [variant(45, part(`≈${Math.round(tps)}`, t.accent, true), subtle(' t/s')), null] });
  if (!hidden.includes('cost') && metrics.cost?.usd) main.push({ variants: [variant(20, part(money(metrics.cost.usd, metrics.cost.estimated), t.cost)), null] });
  const stateCode = metrics.state === 'idle' ? t.good : metrics.state === 'error' ? t.danger : metrics.state ? t.warn : baseText;
  main.push({ variants: [variant(38, part('● ', stateCode), part(l[metrics.state] || l.unknown, stateCode)),
    variant(60, part('●', stateCode)), null] });

  // Quota rows: one per family, 5h and weekly windows together.
  // A third returned known family (Argon) must not disappear behind the 2-row cap.
  const groups = hidden.includes('quota') ? [] : groupQuotas(metrics.quotas, metrics.modelId || metrics.model, l.week, t);
  const hasArgon = groups.some(group => group.known && group.id === 'gemini-argon');
  const visible = groups.slice(0, hasArgon ? 3 : 2);
  const nameWidth = Math.max(0, ...visible.map(group => displayWidth(group.name)));
  const quotaRow = (group, extra) => {
    const label = name => group.id === '3p' && group.known
      ? [part('Claude', t.claude, true), subtle('/'), part('GPT', lightBackground ? t.gptLight : t.gpt, true)]
      : [part(name, group.code, true)];
    const pad = ' '.repeat(Math.max(0, nameWidth - displayWidth(group.name)));
    const short = group.id === '3p' && group.known ? 'C/G' : group.id === 'gemini' && group.known ? 'G'
      : group.id === 'gemini-argon' && group.known ? 'Ar' : group.name;
    const segments = [{ variants: [variant(30, ...label(group.name), subtle(`${pad} ${l.left}`)),
      variant(82, ...label(group.name)), variant(999, part(short, group.code, true))] }];
    const warnThreshold = thresholds?.quotaWarn ?? 30;
    group.windows.forEach((quota, index) => {
      const code = quota.disabled ? baseText : quotaCode(quota.remaining, thresholds, t);
      const reset = quota.disabled ? null : countdown(quota, now);
      const head = [...(quota.window ? [part(`${quota.window} `)] : []),
        part(quota.disabled ? l.disabled : percentage(quota.remaining), code, true),
        ...(!quota.disabled && quota.remaining !== null && quota.remaining < warnThreshold ? [part(' !', code, true)] : [])];
      const resetParts = reset !== null ? [subtle(`  ↻ ${reset}`)] : [];
      segments.push({ lead: index ? sep : '  ', variants: [
        // Later windows (weekly) give way before the 5h window.
        variant(48 - index, ...head, ...(!quota.disabled && quota.remaining !== null ? [subtle(' '), ...bar(quota.remaining, code, quotaBarWidth)] : []), ...resetParts),
        variant(58 - index, ...head, ...resetParts), variant(999, ...head)] });
    });
    if (extra) segments.push({ lead: '  ', variants: [variant(25, subtle(extra)), null] });
    return segments;
  };

  const rows = [main];
  if (!hidden.includes('quota')) {
    if (!groups.length) rows.push([{ variants: [variant(999, subtle(`${l.quota} --`))] }]);
    visible.forEach((group, index) => rows.push(quotaRow(group, index === visible.length - 1 && groups.length > visible.length ? `… +${groups.length - visible.length}` : null)));
  }

  // Turn row: live while busy, last finished turn while idle.
  const hasTurnData = entry => !!(entry && (entry.input > 0 || entry.output > 0 || entry.requests > 0));
  const turn = !hidden.includes('turn')
    ? (stats?.turn || (metrics.state !== 'thinking' && metrics.state !== 'working' && metrics.state !== 'tool_use' && hasTurnData(stats?.lastTurn) ? stats.lastTurn : null))
    : null;
  if (turn) {
    const live = turn === stats?.turn;
    const segments = [{ variants: [variant(999, subtle(live ? l.turn : l.lastTurn))] }];
    if (turn.input || turn.output) segments.push({ lead: '  ', variants: [variant(50, ...tokenParts(turn.input, turn.output, false)),
      variant(66, ...tokenParts(null, turn.output, false)), null] });
    if (turn.cacheRate !== null) segments.push({ variants: [variant(46, part(`${l.cache} `), part(percentage(turn.cacheRate, 0), t.cache)), null] });
    if (turn.tps !== null) segments.push({ variants: [variant(44, part(`≈${Math.round(turn.tps)}`, t.accent), subtle(' t/s')), null] });
    segments.push({ variants: [variant(42, subtle(duration(turn.elapsed))), null] });
    if (!hidden.includes('cost') && turn.cost) segments.push({ variants: [variant(20, part(money(turn.cost, turn.costEstimated), t.cost)), null] });
    rows.push(segments);
  }
  if (hint && !hidden.includes('hint')) rows[rows.length - 1].push({ lead: '   ', variants: [variant(15, subtle(l.hint)), variant(16, subtle('#usage')), null] });

  const lines = rows.map(segments => paint(layout(segments)));
  if (details) {
    const badges = [
      metrics.cycleMode,
      metrics.sandbox ? l.sandbox : null,
      metrics.subagentsRunning ? `${l.subagents} ${metrics.subagentsRunning}` : null,
      metrics.taskCount ? `${l.tasks} ${metrics.taskCount}` : null,
    ].filter(Boolean);
    const more = [
      `${metrics.model || 'Antigravity'}`,
      `${l.capacity} ${compact(metrics.context.capacity)}`,
      `${l.request} ${l.input} ${compact(metrics.inputTokens)}`,
      `${l.output} ${compact(metrics.outputTokens)}`,
      `${l.cacheRead} ${compact(metrics.cacheReadTokens)}`,
      `${l.created} ${compact(metrics.cacheCreationTokens)}`,
      ...badges,
    ].join(sep);
    lines.push(paint([subtle(more)]));
  }
  const text = lines.join('\n');
  return ascii ? toAscii(text) : text;
}

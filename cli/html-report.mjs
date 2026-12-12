// Zero-dependency single-file HTML dashboard renderer for `usage --html`.
import { compact, percentage, money, duration, countdown } from './metrics.mjs';
import { groupQuotas } from './render.mjs';
import { getTheme } from './theme.mjs';
import { mmddKey, dayKey, shiftDayKey } from './ledger.mjs';

const DAY = 86400000;

const i18n = {
  en: {
    title: 'Antigrative Dashboard · Usage Dashboard',
    generated: 'Generated',
    sourceTranscript: 'Local Transcripts',
    sourceLedger: 'Plugin Ledger',
    noData: 'No usage recorded yet. Statistics appear after the first model reply.',
    overview: 'Overview',
    today: 'Today',
    week: '7 days',
    fortnight: d => `${d} days`,
    month: '30 days',
    tokens: 'Tokens',
    cacheHit: 'Cache Hit',
    estCost: 'Est. Cost',
    sessions: 'Sessions',
    currentConv: 'Current Conversation',
    recentConv: 'Most Recent Conversation',
    model: 'Model',
    speed: 'Speed',
    generating: 'generating',
    context: 'Context',
    capacity: 'capacity',
    inclCache: 'incl. cache',
    total: 'total',
    lastReq: 'last req',
    compactions: 'Compactions',
    compactionTimes: n => `${n}×`,
    composition: 'Context Composition',
    compUser: 'User',
    compAssistant: 'Assistant',
    compTool: 'Tool',
    compSystem: 'System',
    subagents: 'Subagents',
    subagentCount: n => `${n} subagent${n === 1 ? '' : 's'}`,
    requests: 'reqs',
    routing: 'Model Routing',
    calls: n => `${n} calls`,
    trajectory: 'Trajectory',
    dailyActivity: d => `${d}-Day Daily Activity`,
    peak: 'Peak',
    hourlyActivity: '24-Hour Activity Distribution (7d)',
    peakHour: 'Peak hour',
    models7d: 'Merged Models (7 days)',
    colModel: 'Model',
    colTiers: 'Tiers',
    colTokens: 'Tokens',
    colCache: 'Cache %',
    colCost: 'Est. Cost',
    colShare: 'Share',
    quotas: 'Quota Pools',
    left: 'left',
    resetIn: 'Reset',
    unavailable: 'Unavailable',
    weekWindow: 'week',
    paceComfortable: 'Comfortable',
    paceTight: 'Tight',
    paceEarly: 'Runs out early',
    exhaustIn: 'Exhausts in',
    estCapacity: 'Est. full-window capacity',
    footer: 'Generated locally by Antigrative Dashboard CLI · No network requests',
  },
  'zh-CN': {
    title: 'Antigrative Dashboard · 用量看板',
    generated: '生成时间',
    sourceTranscript: '本机日志',
    sourceLedger: '插件账本',
    noData: '暂无用量记录；状态栏看到第一次回复后开始统计。',
    overview: '用量概览',
    today: '今天',
    week: '近 7 天',
    fortnight: d => `近 ${d} 天`,
    month: '近 30 天',
    tokens: 'Token',
    cacheHit: '缓存命中',
    estCost: '预估花费',
    sessions: '会话数',
    currentConv: '当前会话',
    recentConv: '最近会话',
    model: '模型',
    speed: '速率',
    generating: '生成耗时',
    context: '上下文',
    capacity: '容量',
    inclCache: '含缓存',
    total: '合计',
    lastReq: '最近请求',
    compactions: '上下文压缩',
    compactionTimes: n => `${n} 次`,
    composition: '上下文构成',
    compUser: '用户',
    compAssistant: '助手',
    compTool: '工具',
    compSystem: '系统',
    subagents: '子代理汇总',
    subagentCount: n => `${n} 个子代理`,
    requests: '次请求',
    routing: '模型路由',
    calls: n => `共 ${n} 次调用`,
    trajectory: '调用轨迹',
    dailyActivity: d => `近 ${d} 天每日活跃度`,
    peak: '峰值',
    hourlyActivity: '24 小时时段分布（近 7 天）',
    peakHour: '高峰时段',
    models7d: '合并模型统计（近 7 天）',
    colModel: '模型',
    colTiers: '挡位分布',
    colTokens: 'Token',
    colCache: '缓存率',
    colCost: '预估花费',
    colShare: '占比',
    quotas: '额度配额',
    left: '剩余',
    resetIn: '重置',
    unavailable: '不可用',
    weekWindow: '周',
    paceComfortable: '充裕',
    paceTight: '偏紧',
    paceEarly: '将提前耗尽',
    exhaustIn: '预计耗尽',
    estCapacity: '推算整窗容量',
    footer: '由 Antigrative Dashboard CLI 本地生成 · 无网络请求',
  },
  'zh-TW': {
    title: 'Antigrative Dashboard · 用量看板',
    generated: '產生時間',
    sourceTranscript: '本機日誌',
    sourceLedger: '外掛帳本',
    noData: '尚無用量紀錄；狀態列看到第一次回覆後開始統計。',
    overview: '用量概覽',
    today: '今天',
    week: '近 7 天',
    fortnight: d => `近 ${d} 天`,
    month: '近 30 天',
    tokens: 'Token',
    cacheHit: '快取命中',
    estCost: '預估花費',
    sessions: '對話數',
    currentConv: '目前對話',
    recentConv: '最近對話',
    model: '模型',
    speed: '速率',
    generating: '生成耗時',
    context: '上下文',
    capacity: '容量',
    inclCache: '含快取',
    total: '合計',
    lastReq: '最近請求',
    compactions: '上下文壓縮',
    compactionTimes: n => `${n} 次`,
    composition: '上下文構成',
    compUser: '使用者',
    compAssistant: '助理',
    compTool: '工具',
    compSystem: '系統',
    subagents: '子代理彙總',
    subagentCount: n => `${n} 個子代理`,
    requests: '次請求',
    routing: '模型路由',
    calls: n => `共 ${n} 次呼叫`,
    trajectory: '呼叫軌跡',
    dailyActivity: d => `近 ${d} 天每日活躍度`,
    peak: '峰值',
    hourlyActivity: '24 小時時段分佈（近 7 天）',
    peakHour: '高峰時段',
    models7d: '合併模型統計（近 7 天）',
    colModel: '模型',
    colTiers: '檔位分佈',
    colTokens: 'Token',
    colCache: '快取率',
    colCost: '預估花費',
    colShare: '佔比',
    quotas: '配額狀態',
    left: '剩餘',
    resetIn: '重置',
    unavailable: '無法使用',
    weekWindow: '週',
    paceComfortable: '充裕',
    paceTight: '偏緊',
    paceEarly: '將提前耗盡',
    exhaustIn: '預計耗盡',
    estCapacity: '推算整窗容量',
    footer: '由 Antigrative Dashboard CLI 本機產生 · 無網路請求',
  },
};

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const num = (value, fallback = 0) =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;

const clampPct = value =>
  Math.max(0, Math.min(100, Number(num(value, 0).toFixed(2))));

function formatDateTime(ts, timeZone = 'auto') {
  if (ts == null) return '--';
  const d = new Date(ts);
  if (!Number.isFinite(d.getTime())) return '--';
  if (!timeZone || timeZone === 'auto') {
    const pad = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  }
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).formatToParts(d);
    const m = {};
    for (const p of parts) if (p.type !== 'literal') m[p.type] = p.value;
    return `${m.year}-${m.month}-${m.day} ${String(Number(m.hour) % 24).padStart(2, '0')}:${m.minute}:${m.second}`;
  } catch {
    return formatDateTime(ts, 'auto');
  }
}

function formatMmDd(ts, timeZone = 'auto') {
  if (!Number.isFinite(new Date(ts).getTime())) return '--';
  return mmddKey(ts, timeZone);
}

function renderKpis(report, t, daysCount) {
  if (!report.ranges || typeof report.ranges !== 'object') return '';
  const fortnightLabel = typeof t.fortnight === 'function' ? t.fortnight(daysCount) : t.fortnight;
  const items = [
    ['today', t.today],
    ['week', t.week],
    ['fortnight', fortnightLabel],
    ['month', t.month],
  ];
  const cards = items.map(([key, label]) => {
    const range = report.ranges[key] || {};
    const tok = range.total ?? (num(range.input, 0) + num(range.output, 0));
    const cacheBase = num(range.cacheBase, 0);
    const cacheRead = num(range.cacheRead, 0);
    const hit = cacheBase > 0 ? cacheRead / cacheBase * 100 : null;
    const totalCost = num(range.cost, 0) + num(range.estCost, 0);
    const isEst = num(range.estCost, 0) > 0;
    const costLabel = totalCost > 0 ? money(totalCost, isEst) : '--';
    const convs = num(range.conversations, 0);
    return `
      <article class="kpi-card">
        <div class="kpi-label">${esc(label)}</div>
        <div class="kpi-value">${esc(compact(tok))}</div>
        <div class="kpi-meta">
          <span>${esc(t.cacheHit)} <strong>${esc(percentage(hit, 1))}</strong></span>
          <span>${esc(t.estCost)} <strong class="cost">${esc(costLabel)}</strong></span>
          <span>${esc(t.sessions)} <strong>${esc(convs)}</strong></span>
        </div>
      </article>`;
  }).join('');

  return `
    <section class="section">
      <div class="section-head">
        <h2>${esc(t.overview)}</h2>
      </div>
      <div class="kpi-grid">${cards}</div>
    </section>`;
}

function renderConversation(report, t, thresholds) {
  const conv = report.conversation;
  const ct = report.currentTranscript && report.currentTranscript.requests > 0
    ? report.currentTranscript
    : null;
  const ca = report.conversationAnalysis || null;
  const routing = report.routing?.totalCalls ? report.routing : null;
  if (!conv && !ct && !ca && !routing) return '';

  const title = report.isCurrent ? t.currentConv : t.recentConv;
  const modelName = conv?.model || routing?.models?.[0]?.model || '--';

  let tokenSummary = '--';
  let cacheSummary = '--';
  if (ct) {
    tokenSummary = `↑${compact(ct.uncached)} · ↓${compact(ct.output)} · ${t.inclCache} ${compact(ct.total)}`;
    const base = num(ct.uncached, 0) + num(ct.cacheRead, 0) + num(ct.cacheWrite, 0);
    const hit = base > 0 ? ct.cacheRead / base * 100 : null;
    cacheSummary = percentage(hit, 1);
    if (conv?.requestRate !== null && conv?.requestRate !== undefined) {
      cacheSummary += ` (${t.lastReq} ${percentage(conv.requestRate, 1)})`;
    }
  } else if (conv) {
    const totals = conv.totals || {};
    const hasBoth = totals.input != null && totals.output != null;
    tokenSummary = `↑${compact(totals.input ?? null)} · ↓${compact(totals.output ?? null)}${hasBoth ? ` · ${t.total} ${compact(totals.input + totals.output)}` : ''}`;
    const hit = conv.session?.cacheRate ?? null;
    cacheSummary = percentage(hit, 1);
    if (conv.requestRate !== null && conv.requestRate !== undefined) {
      cacheSummary += ` (${t.lastReq} ${percentage(conv.requestRate, 1)})`;
    }
  }

  const tps = conv?.session?.tps ?? null;
  const speedSummary = `${tps !== null ? `≈${Math.round(tps)} tok/s` : '--'}${conv?.genMs ? ` · ${t.generating} ${duration(conv.genMs)}` : ''}`;

  const convCost = num(conv?.totals?.cost, 0) || (ct ? num(ct.cost, 0) : 0) || num(conv?.session?.cost, 0);
  const convCostEst = conv?.totals?.cost ? !!conv.totals.estimated : (ct ? true : conv?.session?.costEstimated === true);
  const costSummary = convCost > 0 ? money(convCost, convCostEst) : '--';

  const ctxPct = conv?.context?.usedPercentage ?? null;
  const ctxCap = conv?.context?.capacity ?? null;
  const compactions = typeof ca?.compactions === 'number' && Number.isFinite(ca.compactions) ? ca.compactions : null;

  let contextBlock = '';
  if (ctxPct !== null || compactions !== null) {
    const pctNum = ctxPct !== null ? clampPct(ctxPct) : 0;
    const dangerAt = thresholds?.contextDanger ?? 90;
    const warnAt = thresholds?.contextWarn ?? 60;
    const barCls = pctNum >= dangerAt ? 'fill-danger' : pctNum >= warnAt ? 'fill-warn' : 'fill-accent';
    contextBlock = `
      <div class="sub-block">
        <div class="sub-row">
          <span class="sub-title">${esc(t.context)}${ctxCap ? ` · ${esc(t.capacity)} ${esc(compact(ctxCap))}` : ''}</span>
          <span class="sub-right">
            ${ctxPct !== null ? `<strong>${esc(percentage(ctxPct, 1))}</strong>` : ''}
            ${compactions !== null ? `<span class="pill ${compactions > 0 ? 'pill-warn' : 'pill-muted'}">${esc(t.compactions)}: ${esc(t.compactionTimes(compactions))}</span>` : ''}
          </span>
        </div>
        ${ctxPct !== null ? `<div class="progress-track"><div class="progress-fill ${barCls}" style="width:${pctNum}%"></div></div>` : ''}
      </div>`;
  }

  let compositionBlock = '';
  if (ca?.composition) {
    const c = ca.composition;
    const segs = [
      { key: 'user', label: t.compUser, pct: clampPct(c.userPct), cls: 'seg-user' },
      { key: 'assistant', label: t.compAssistant, pct: clampPct(c.assistantPct), cls: 'seg-assistant' },
      { key: 'tool', label: t.compTool, pct: clampPct(c.toolPct), cls: 'seg-tool' },
      { key: 'system', label: t.compSystem, pct: clampPct(c.systemPct), cls: 'seg-system' },
    ];
    const sumPct = segs.reduce((s, x) => s + x.pct, 0) || 1;
    compositionBlock = `
      <div class="sub-block">
        <div class="sub-row">
          <span class="sub-title">${esc(t.composition)}</span>
        </div>
        <div class="stacked-bar">
          ${segs.map(s => s.pct > 0 ? `<div class="stacked-seg ${s.cls}" style="width:${(s.pct / sumPct * 100).toFixed(2)}%" title="${esc(s.label)}: ${esc(percentage(s.pct, 1))}"></div>` : '').join('')}
        </div>
        <div class="legend-row">
          ${segs.map(s => `<span class="legend-item"><i class="dot ${s.cls}"></i>${esc(s.label)} <strong>${esc(percentage(s.pct, 1))}</strong></span>`).join('')}
        </div>
      </div>`;
  }

  let subagentsBlock = '';
  const sa = ca?.subagents;
  if (sa && (num(sa.count, 0) > 0 || num(sa.requests, 0) > 0)) {
    const saBase = num(sa.uncached, 0) + num(sa.cacheRead, 0) + num(sa.cacheWrite, 0);
    const saHit = saBase > 0 ? sa.cacheRead / saBase * 100 : null;
    subagentsBlock = `
      <div class="sub-block">
        <div class="sub-row">
          <span class="sub-title">${esc(t.subagents)}</span>
          <span class="pill pill-accent">${esc(t.subagentCount(num(sa.count, 0)))} · ${esc(num(sa.requests, 0))} ${esc(t.requests)}</span>
        </div>
        <div class="kv-inline">
          <span>${esc(t.tokens)}: <strong>${esc(compact(num(sa.total, 0)))}</strong> (↑${esc(compact(num(sa.uncached, 0)))} · ↓${esc(compact(num(sa.output, 0)))})</span>
          <span>${esc(t.cacheHit)}: <strong>${esc(percentage(saHit, 1))}</strong></span>
          <span>${esc(t.estCost)}: <strong class="cost">${esc(num(sa.cost, 0) > 0 ? money(sa.cost, true) : '--')}</strong></span>
        </div>
      </div>`;
  }

  let routingBlock = '';
  if (routing) {
    const totalCalls = num(routing.totalCalls, 0);
    const models = Array.isArray(routing.models) ? routing.models : [];
    const runs = Array.isArray(routing.runs) ? routing.runs : [];
    const shownRuns = runs.length > 20 ? runs.slice(-20) : runs;
    routingBlock = `
      <div class="sub-block">
        <div class="sub-row">
          <span class="sub-title">${esc(t.routing)}</span>
          <span class="muted">${esc(t.calls(totalCalls))}</span>
        </div>
        ${models.length ? `
          <div class="table-wrap">
            <table class="data-table compact-table">
              <tbody>
                ${models.map(item => {
                  const share = totalCalls > 0 ? num(item.calls, 0) / totalCalls * 100 : 0;
                  return `
                    <tr>
                      <td class="mono">${esc(item.model)}</td>
                      <td class="num">${esc(num(item.calls, 0))}</td>
                      <td class="share-cell">
                        <div class="mini-bar"><div class="mini-fill" style="width:${clampPct(share)}%"></div></div>
                        <span class="num">${esc(percentage(share, 1))}</span>
                      </td>
                    </tr>`;
                }).join('')}
              </tbody>
            </table>
          </div>` : ''}
        ${shownRuns.length ? `
          <div class="trajectory">
            <span class="traj-label">${esc(t.trajectory)}:</span>
            ${runs.length > 20 ? '<span class="traj-ellipsis">… →</span>' : ''}
            ${shownRuns.map((step, idx) => `${idx > 0 ? '<span class="traj-arrow">→</span>' : ''}<span class="traj-chip">${esc(step.model)} <em>×${esc(num(step.count, 1))}</em></span>`).join('')}
          </div>` : ''}
      </div>`;
  }

  return `
    <section class="section">
      <div class="section-head">
        <h2>${esc(title)}</h2>
        <span class="badge badge-model">${esc(modelName)}</span>
      </div>
      <div class="card">
        <div class="conv-grid">
          <div class="conv-stat"><span class="stat-label">${esc(t.tokens)}</span><span class="stat-val">${esc(tokenSummary)}</span></div>
          <div class="conv-stat"><span class="stat-label">${esc(t.cacheHit)}</span><span class="stat-val">${esc(cacheSummary)}</span></div>
          <div class="conv-stat"><span class="stat-label">${esc(t.speed)}</span><span class="stat-val">${esc(speedSummary)}</span></div>
          <div class="conv-stat"><span class="stat-label">${esc(t.estCost)}</span><span class="stat-val cost">${esc(costSummary)}</span></div>
        </div>
        ${contextBlock}
        ${compositionBlock}
        ${subagentsBlock}
        ${routingBlock}
      </div>
    </section>`;
}

function renderDailyChart(report, t, now, timeZone = 'auto', daysCount = 14) {
  if (!Array.isArray(report.daily) || !report.daily.length) return '';
  const values = report.daily.map(v => num(v, 0));
  const max = Math.max(0, ...values);
  const len = values.length;
  const toDay = dayKey(now, timeZone);
  const fmtMmDd = iso => String(iso || '').slice(5).replace('-', '/');
  const fromLabel = fmtMmDd(shiftDayKey(toDay, -(len - 1)));
  const toLabel = fmtMmDd(toDay);
  const chartTitle = typeof t.dailyActivity === 'function' ? t.dailyActivity(daysCount) : t.dailyActivity;
  const minW = Math.max(480, len * 28);

  const bars = values.map((val, idx) => {
    const label = fmtMmDd(shiftDayKey(toDay, -(len - 1 - idx)));
    const heightPct = max > 0 ? (val > 0 ? Math.max(4, Math.round(val / max * 100)) : 0) : 0;
    const tip = `${label}: ${compact(val)}`;
    return `
      <div class="vbar-col" title="${esc(tip)}">
        <div class="vbar-val">${val > 0 ? esc(compact(val)) : ''}</div>
        <div class="vbar-track">
          <div class="vbar-fill${val <= 0 ? ' is-zero' : ''}" style="height:${heightPct}%"></div>
        </div>
        <div class="vbar-lbl">${esc(label)}</div>
      </div>`;
  }).join('');

  return `
    <section class="section">
      <div class="section-head">
        <h2>${esc(chartTitle)}</h2>
        <span class="muted">${esc(fromLabel)}–${esc(toLabel)} · ${esc(t.peak)} ${esc(compact(max))}</span>
      </div>
      <div class="card chart-card">
        <div class="vbar-chart daily-chart" style="min-width:${minW}px">${bars}</div>
      </div>
    </section>`;
}

function renderHourlyChart(report, t) {
  if (!report.hourly || typeof report.hourly !== 'object') return '';
  const hours = Array.from({ length: 24 }, (_, h) => {
    const raw = Array.isArray(report.hourly)
      ? report.hourly[h]
      : (report.hourly[h] ?? report.hourly[String(h).padStart(2, '0')]);
    if (typeof raw === 'number') return num(raw, 0);
    if (raw && typeof raw === 'object') return num(raw.tokens ?? raw.total ?? raw.requests, 0);
    return 0;
  });
  const max = Math.max(0, ...hours);
  const peakIdx = hours.indexOf(max);
  const peakMeta = max > 0 ? `${t.peakHour} ${String(peakIdx).padStart(2, '0')}:00 (${compact(max)})` : '';

  const bars = hours.map((val, h) => {
    const hh = String(h).padStart(2, '0');
    const heightPct = max > 0 ? (val > 0 ? Math.max(4, Math.round(val / max * 100)) : 0) : 0;
    const tip = `${hh}:00 — ${compact(val)}`;
    return `
      <div class="vbar-col" title="${esc(tip)}">
        <div class="vbar-track">
          <div class="vbar-fill hourly-fill${val <= 0 ? ' is-zero' : ''}" style="height:${heightPct}%"></div>
        </div>
        <div class="vbar-lbl">${esc(hh)}</div>
      </div>`;
  }).join('');

  return `
    <section class="section">
      <div class="section-head">
        <h2>${esc(t.hourlyActivity)}</h2>
        ${peakMeta ? `<span class="muted">${esc(peakMeta)}</span>` : ''}
      </div>
      <div class="card chart-card">
        <div class="vbar-chart hourly-chart">${bars}</div>
      </div>
    </section>`;
}

function renderModelsTable(report, t) {
  let rows = [];
  if (Array.isArray(report.mergedModels) && report.mergedModels.length > 0) {
    rows = report.mergedModels.map(m => ({
      name: m.name || 'Unknown',
      tiers: Array.isArray(m.tiers) ? m.tiers : [],
      tokens: num(m.tokens, 0),
      cacheRate: m.cacheRate !== null && m.cacheRate !== undefined ? num(m.cacheRate, null) : null,
      cost: num(m.cost, 0),
      share: clampPct(m.share),
    }));
  } else if (report.ranges?.week?.models && typeof report.ranges.week.models === 'object') {
    const entries = Object.entries(report.ranges.week.models)
      .map(([name, val]) => [name, num(val, 0)])
      .filter(([, val]) => val > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6);
    const total = entries.reduce((sum, [, val]) => sum + val, 0);
    rows = entries.map(([name, tokens]) => ({
      name,
      tiers: [],
      tokens,
      cacheRate: null,
      cost: 0,
      share: total > 0 ? clampPct(tokens / total * 100) : 0,
    }));
  }
  if (!rows.length) return '';

  return `
    <section class="section">
      <div class="section-head">
        <h2>${esc(t.models7d)}</h2>
      </div>
      <div class="card">
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>${esc(t.colModel)}</th>
                <th>${esc(t.colTiers)}</th>
                <th class="num">${esc(t.colTokens)}</th>
                <th class="num">${esc(t.colCache)}</th>
                <th class="num">${esc(t.colCost)}</th>
                <th>${esc(t.colShare)}</th>
              </tr>
            </thead>
            <tbody>
              ${rows.map(r => {
                const tierHtml = r.tiers.length
                  ? r.tiers.map(tr => `<span class="tier-pill">${esc(tr.tier)} ${esc(percentage(tr.share, 0))}</span>`).join(' ')
                  : '<span class="muted">--</span>';
                return `
                  <tr>
                    <td class="model-name">${esc(r.name)}</td>
                    <td><div class="tiers-cell">${tierHtml}</div></td>
                    <td class="num">${esc(compact(r.tokens))}</td>
                    <td class="num">${esc(percentage(r.cacheRate, 1))}</td>
                    <td class="num cost">${esc(r.cost > 0 ? money(r.cost, true) : '--')}</td>
                    <td>
                      <div class="share-cell">
                        <div class="mini-bar"><div class="mini-fill" style="width:${r.share}%"></div></div>
                        <span class="num">${esc(percentage(r.share, 1))}</span>
                      </div>
                    </td>
                  </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>
    </section>`;
}

function renderQuotas(report, t, now, timeZone = 'auto', thresholds = null) {
  const items = report.quotas?.items;
  if (!Array.isArray(items) || !items.length) return '';
  const groups = groupQuotas(items.map(item => ({ ...item, resetInSeconds: null })), report.quotaModel, t.weekWindow);
  if (!groups.length) return '';
  const paceMap = report.quotaPace && typeof report.quotaPace === 'object' ? report.quotaPace : {};
  const goodAt = thresholds?.quotaGood ?? 70;
  const warnAt = thresholds?.quotaWarn ?? 30;

  const cards = groups.map(group => {
    const windowsHtml = group.windows.map(quota => {
      const rem = quota.disabled ? null : quota.remaining;
      const pct = rem !== null && rem !== undefined ? clampPct(rem) : 0;
      const fillCls = quota.disabled ? 'fill-muted' : pct >= goodAt ? 'fill-ok' : pct >= warnAt ? 'fill-warn' : 'fill-danger';
      const reset = quota.disabled ? null : countdown(quota, now);
      const pace = paceMap[quota.bucketId || quota.id] || null;

      let paceBadge = '';
      if (pace?.status === 'comfortable') {
        paceBadge = `<span class="pill pill-ok">${esc(t.paceComfortable)}</span>`;
      } else if (pace?.status === 'tight') {
        paceBadge = `<span class="pill pill-warn">${esc(t.paceTight)}</span>`;
      } else if (pace?.status === 'early') {
        const exhaust = pace.exhaustInSeconds != null ? ` · ${t.exhaustIn} ${duration(pace.exhaustInSeconds * 1000)}` : '';
        paceBadge = `<span class="pill pill-danger">${esc(t.paceEarly + exhaust)}</span>`;
      } else if (pace?.status === 'exhausted') {
        paceBadge = `<span class="pill pill-danger">${esc(t.paceEarly)}</span>`;
      }

      const capParts = [];
      if (pace?.estimatedFullTokens != null) capParts.push(`${compact(pace.estimatedFullTokens)} tok`);
      if (pace?.estimatedFullUsd != null) capParts.push(money(pace.estimatedFullUsd, true));
      const capHtml = capParts.length
        ? `<div class="quota-cap">${esc(t.estCapacity)}: <strong>${esc(capParts.join(' · '))}</strong></div>`
        : '';

      return `
        <div class="quota-win">
          <div class="quota-win-head">
            <span class="quota-win-label">${esc(quota.window || quota.id)}</span>
            <span class="quota-win-right">
              <strong>${esc(quota.disabled ? t.unavailable : `${percentage(rem, 1)} ${t.left}`)}</strong>
              ${reset ? `<span class="muted">↻ ${esc(reset)}</span>` : ''}
              ${paceBadge}
            </span>
          </div>
          <div class="progress-track"><div class="progress-fill ${fillCls}" style="width:${pct}%"></div></div>
          ${capHtml}
        </div>`;
    }).join('');

    return `
      <article class="card quota-card">
        <div class="quota-title">${esc(group.name)}</div>
        ${windowsHtml}
      </article>`;
  }).join('');

  return `
    <section class="section">
      <div class="section-head">
        <h2>${esc(t.quotas)}</h2>
        ${report.quotas?.savedAt ? `<span class="muted">${esc(formatDateTime(report.quotas.savedAt, timeZone))}</span>` : ''}
      </div>
      <div class="quota-grid">${cards}</div>
    </section>`;
}

const safeCssColor = (val, fallback) => typeof val === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(val.trim()) ? val.trim() : fallback;

export function renderHtmlReport(report, { language = 'zh-CN', theme = 'tokyo', timeZone = report?.timeZone || 'auto', thresholds = null } = {}) {
  const lang = ['en', 'zh-CN', 'zh-TW'].includes(language) ? language : 'zh-CN';
  const t = i18n[lang];
  const themeObj = typeof theme === 'string' ? getTheme(theme) : (theme || getTheme('tokyo'));
  const defHv = getTheme('tokyo').htmlVars;
  const rawHv = themeObj.htmlVars || defHv;
  const hv = {
    bg: safeCssColor(rawHv.bg, defHv.bg),
    surface: safeCssColor(rawHv.surface, defHv.surface),
    card: safeCssColor(rawHv.card, defHv.card),
    border: safeCssColor(rawHv.border, defHv.border),
    fg: safeCssColor(rawHv.fg, defHv.fg),
    muted: safeCssColor(rawHv.muted, defHv.muted),
    accent: safeCssColor(rawHv.accent, defHv.accent),
    green: safeCssColor(rawHv.green, defHv.green),
    amber: safeCssColor(rawHv.amber, defHv.amber),
    red: safeCssColor(rawHv.red, defHv.red),
    purple: safeCssColor(rawHv.purple, defHv.purple),
  };
  const r = report && typeof report === 'object' ? report : {};
  const now = Number.isFinite(r.now) ? r.now : Date.now();
  const daysCount = r.reportDays || (Array.isArray(r.daily) && r.daily.length) || 14;
  const sourceLabel = r.source === 'transcript'
    ? t.sourceTranscript
    : r.source === 'ledger'
      ? t.sourceLedger
      : (r.source || t.sourceLedger);

  const bodySections = r.hasData === false
    ? `<div class="card empty-card">${esc(t.noData)}</div>`
    : [
        renderKpis(r, t, daysCount),
        renderConversation(r, t, thresholds),
        renderDailyChart(r, t, now, timeZone, daysCount),
        renderHourlyChart(r, t),
        renderModelsTable(r, t),
        renderQuotas(r, t, now, timeZone, thresholds),
      ].filter(Boolean).join('\n') || `<div class="card empty-card">${esc(t.noData)}</div>`;

  return `<!doctype html>
<html lang="${esc(lang)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(t.title)}</title>
<style>
  :root {
    --bg: ${hv.bg};
    --surface: ${hv.surface};
    --card: ${hv.card};
    --card-border: ${hv.border};
    --fg: ${hv.fg};
    --muted: ${hv.muted};
    --accent: ${hv.accent};
    --ok: ${hv.green};
    --warn: ${hv.amber};
    --danger: ${hv.red};
    --track: rgba(255, 255, 255, 0.08);
    --purple: ${hv.purple};
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 20px 16px 36px;
    background: var(--bg);
    color: var(--fg);
    font-family: system-ui, -apple-system, 'Segoe UI', Roboto, 'Noto Sans SC', 'Microsoft YaHei', sans-serif;
    line-height: 1.5;
  }
  .container { max-width: 1080px; margin: 0 auto; }
  .header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px 16px;
    padding-bottom: 16px;
    margin-bottom: 20px;
    border-bottom: 1px solid var(--card-border);
  }
  h1 { margin: 0; font-size: 1.35rem; font-weight: 700; letter-spacing: -0.01em; }
  .header-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; font-size: 0.85rem; color: var(--muted); }
  .badge {
    display: inline-flex;
    align-items: center;
    padding: 2px 10px;
    border-radius: 999px;
    font-size: 0.78rem;
    font-weight: 600;
    background: color-mix(in srgb, var(--accent) 14%, transparent);
    color: var(--accent);
    border: 1px solid color-mix(in srgb, var(--accent) 30%, transparent);
  }
  .badge-model { background: color-mix(in srgb, var(--ok) 14%, transparent); color: var(--ok); border-color: color-mix(in srgb, var(--ok) 30%, transparent); }
  .section { margin-bottom: 22px; }
  .section-head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 10px;
  }
  h2 { margin: 0; font-size: 1.02rem; font-weight: 600; color: var(--fg); }
  .muted { color: var(--muted); font-size: 0.84rem; }
  .cost { color: var(--warn); }
  .mono { font-family: ui-monospace, 'Cascadia Mono', Consolas, monospace; font-size: 0.84rem; }
  .card {
    background: var(--card);
    border: 1px solid var(--card-border);
    border-radius: 12px;
    padding: 16px;
  }
  .empty-card { text-align: center; color: var(--muted); padding: 32px 16px; }
  .kpi-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 12px;
  }
  .kpi-card {
    background: var(--card);
    border: 1px solid var(--card-border);
    border-radius: 12px;
    padding: 14px 16px;
  }
  .kpi-label { font-size: 0.82rem; color: var(--muted); margin-bottom: 4px; }
  .kpi-value { font-size: 1.55rem; font-weight: 700; color: var(--accent); line-height: 1.2; margin-bottom: 8px; }
  .kpi-meta { display: flex; flex-direction: column; gap: 3px; font-size: 0.8rem; color: var(--muted); }
  .kpi-meta strong { color: var(--fg); font-weight: 600; }
  .kpi-meta strong.cost { color: var(--warn); }
  .conv-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 12px;
  }
  .conv-stat { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
  .stat-label { font-size: 0.78rem; color: var(--muted); }
  .stat-val { font-size: 0.92rem; font-weight: 600; word-break: break-word; }
  .sub-block { margin-top: 14px; padding-top: 14px; border-top: 1px solid var(--track); }
  .sub-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; }
  .sub-title { font-size: 0.88rem; font-weight: 600; }
  .sub-right { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font-size: 0.84rem; }
  .pill {
    display: inline-flex;
    align-items: center;
    padding: 1px 8px;
    border-radius: 999px;
    font-size: 0.75rem;
    font-weight: 600;
  }
  .pill-ok { background: color-mix(in srgb, var(--ok) 16%, transparent); color: var(--ok); }
  .pill-warn { background: color-mix(in srgb, var(--warn) 16%, transparent); color: var(--warn); }
  .pill-danger { background: color-mix(in srgb, var(--danger) 16%, transparent); color: var(--danger); }
  .pill-accent { background: color-mix(in srgb, var(--accent) 16%, transparent); color: var(--accent); }
  .pill-muted { background: var(--track); color: var(--muted); }
  .progress-track {
    width: 100%;
    height: 8px;
    background: var(--track);
    border-radius: 999px;
    overflow: hidden;
  }
  .progress-fill { height: 100%; border-radius: 999px; }
  .fill-accent { background: var(--accent); }
  .fill-ok { background: var(--ok); }
  .fill-warn { background: var(--warn); }
  .fill-danger { background: var(--danger); }
  .fill-muted { background: var(--muted); }
  .stacked-bar {
    display: flex;
    width: 100%;
    height: 10px;
    border-radius: 999px;
    overflow: hidden;
    background: var(--track);
    gap: 1px;
  }
  .stacked-seg { height: 100%; }
  .seg-user { background: var(--accent); }
  .seg-assistant { background: var(--purple); }
  .seg-tool { background: var(--warn); }
  .seg-system { background: var(--ok); }
  .legend-row { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 8px; font-size: 0.8rem; color: var(--muted); }
  .legend-item { display: inline-flex; align-items: center; gap: 5px; }
  .legend-item strong { color: var(--fg); }
  .dot { width: 8px; height: 8px; border-radius: 50%; display: inline-block; }
  .kv-inline { display: flex; flex-wrap: wrap; gap: 10px 18px; font-size: 0.84rem; color: var(--muted); }
  .kv-inline strong { color: var(--fg); }
  .kv-inline strong.cost { color: var(--warn); }
  .trajectory { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 10px; font-size: 0.8rem; }
  .traj-label { color: var(--muted); }
  .traj-chip {
    background: var(--surface);
    border: 1px solid var(--card-border);
    border-radius: 6px;
    padding: 2px 7px;
    font-family: ui-monospace, 'Cascadia Mono', Consolas, monospace;
    font-size: 0.76rem;
  }
  .traj-chip em { font-style: normal; color: var(--accent); }
  .traj-arrow, .traj-ellipsis { color: var(--muted); }
  .chart-card { overflow-x: auto; }
  .vbar-chart {
    display: flex;
    align-items: flex-end;
    gap: 6px;
    min-width: 480px;
    padding-top: 6px;
  }
  .hourly-chart { min-width: 540px; gap: 4px; }
  .vbar-col {
    flex: 1 1 0;
    min-width: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
  }
  .vbar-val { font-size: 0.68rem; color: var(--muted); min-height: 14px; white-space: nowrap; }
  .vbar-track {
    width: 100%;
    height: 110px;
    background: var(--track);
    border-radius: 6px 6px 3px 3px;
    display: flex;
    align-items: flex-end;
    overflow: hidden;
  }
  .hourly-chart .vbar-track { height: 90px; }
  .vbar-fill { width: 100%; background: linear-gradient(180deg, var(--accent), color-mix(in srgb, var(--accent) 60%, var(--bg))); border-radius: 4px 4px 0 0; }
  .hourly-fill { background: linear-gradient(180deg, var(--ok), color-mix(in srgb, var(--ok) 60%, var(--bg))); }
  .vbar-fill.is-zero { height: 0 !important; }
  .vbar-lbl { font-size: 0.72rem; color: var(--muted); white-space: nowrap; }
  .table-wrap { overflow-x: auto; }
  .data-table { width: 100%; border-collapse: collapse; font-size: 0.86rem; }
  .data-table th, .data-table td { padding: 8px 10px; text-align: left; border-bottom: 1px solid var(--track); }
  .data-table tr:last-child td { border-bottom: none; }
  .data-table th { font-size: 0.78rem; font-weight: 600; color: var(--muted); }
  .data-table .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .compact-table td { padding: 5px 8px; }
  .model-name { font-weight: 600; white-space: nowrap; }
  .tiers-cell { display: flex; flex-wrap: wrap; gap: 4px; }
  .tier-pill {
    background: var(--surface);
    border: 1px solid var(--card-border);
    border-radius: 5px;
    padding: 1px 6px;
    font-size: 0.74rem;
    color: var(--muted);
    white-space: nowrap;
  }
  .share-cell { display: flex; align-items: center; gap: 8px; min-width: 120px; }
  .mini-bar { flex: 1 1 auto; height: 6px; background: var(--track); border-radius: 999px; overflow: hidden; min-width: 48px; }
  .mini-fill { height: 100%; background: var(--accent); border-radius: 999px; }
  .quota-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
    gap: 12px;
  }
  .quota-title { font-size: 0.96rem; font-weight: 700; margin-bottom: 10px; }
  .quota-win { margin-top: 10px; }
  .quota-win:first-of-type { margin-top: 0; }
  .quota-win-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px; font-size: 0.82rem; margin-bottom: 5px; }
  .quota-win-label { font-weight: 600; color: var(--muted); }
  .quota-win-right { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
  .quota-cap { font-size: 0.76rem; color: var(--muted); margin-top: 4px; }
  .quota-cap strong { color: var(--fg); }
  .footer { margin-top: 24px; text-align: center; font-size: 0.78rem; color: var(--muted); }
  @media (max-width: 780px) {
    .kpi-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .conv-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
  @media (max-width: 480px) {
    body { padding: 14px 10px 28px; }
    .kpi-grid { grid-template-columns: 1fr; }
    .conv-grid { grid-template-columns: 1fr; }
  }
</style>
</head>
<body>
  <main class="container">
    <header class="header">
      <h1>${esc(t.title)}</h1>
      <div class="header-meta">
        <span>${esc(t.generated)}: ${esc(formatDateTime(now, timeZone))}</span>
        <span class="badge">${esc(sourceLabel)}</span>
      </div>
    </header>
    ${bodySections}
    <footer class="footer">${esc(t.footer)}</footer>
  </main>
</body>
</html>`;
}

'use strict';

/* ------------------------------------------------------------------ *
 *  PlotPaste — paste data, get a chart.
 *  Vanilla JS. CSV/TSV parsing, SVG charts, no dependencies.
 * ------------------------------------------------------------------ */

const $ = (sel) => document.querySelector(sel);

const SAMPLE_DATA = `Month,Espresso,Latte,Cold Brew
2025-01,420,610,180
2025-02,445,655,195
2025-03,468,690,260
2025-04,480,720,340
2025-05,510,760,430
2025-06,495,745,510
2025-07,470,710,560
2025-08,455,690,545
2025-09,470,705,460
2025-10,500,735,350
2025-11,525,770,280
2025-12,560,820,240`;

const SAMPLE_TITLE = 'Coffee sales by month';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAY = 86400000;

const PALETTES = {
  light: ['#b4532a', '#0f766e', '#4f46e5', '#a16207', '#be123c', '#0369a1', '#4d7c0f', '#7e22ce'],
  dark: ['#f08a5d', '#2dd4bf', '#818cf8', '#eab308', '#fb7185', '#38bdf8', '#a3e635', '#c084fc'],
};

const DELIMS = [
  { ch: ',', name: 'comma' },
  { ch: ';', name: 'semicolon' },
  { ch: '\t', name: 'tab' },
  { ch: '|', name: 'pipe' },
];

const state = {
  table: null,
  chartType: 'line',
  visible: new Map(),
  layout: null,
  hoverIndex: -1,
  error: '',
};

/* ------------------------------------------------------------------ *
 *  DOM
 * ------------------------------------------------------------------ */

const root = document.documentElement;
const dataInput = $('#dataInput');
const headerToggle = $('#headerToggle');
const rowsMeta = $('#rowsMeta');
const delimMeta = $('#delimMeta');
const footMeta = $('#footMeta');
const seriesList = $('#seriesList');
const typeGroup = $('#typeGroup');
const titleInput = $('#titleInput');
const chartEl = $('#chart');
const chartWrap = $('#chartWrap');
const tooltip = $('#tooltip');
const emptyState = $('#emptyState');
const emptyTitle = emptyState.querySelector('.empty-title');
const emptyBody = emptyState.querySelector('.empty-body');
const errorBanner = $('#errorBanner');
const themeBtn = $('#themeBtn');
const svgBtn = $('#svgBtn');
const pngBtn = $('#pngBtn');
const sampleBtn = $('#sampleBtn');
const clearBtn = $('#clearBtn');

/* ------------------------------------------------------------------ *
 *  Theme
 * ------------------------------------------------------------------ */

function currentTheme() {
  const dark = root.dataset.theme === 'dark';
  return {
    dark,
    bg: dark ? '#12151a' : '#fdfbf6',
    ink: dark ? '#eae4d9' : '#1c1917',
    muted: dark ? '#9a948a' : '#7c746a',
    faint: dark ? '#6c675f' : '#a79e93',
    grid: dark ? 'rgba(234,228,217,0.085)' : 'rgba(28,25,23,0.085)',
    axis: dark ? '#3a3e45' : '#cfc6b7',
    hover: dark ? '#eae4d9' : '#1c1917',
    palette: dark ? PALETTES.dark : PALETTES.light,
    sans: 'ui-sans-serif, system-ui, Segoe UI, Roboto, Helvetica Neue, sans-serif',
    serif: 'Georgia, Times New Roman, serif',
  };
}

function applyTheme(theme) {
  root.dataset.theme = theme;
  try { localStorage.setItem('plotpaste-theme', theme); } catch (_) { /* private mode */ }
  themeBtn.setAttribute('aria-pressed', String(theme === 'dark'));
  themeBtn.setAttribute('aria-label', theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
  themeBtn.title = themeBtn.getAttribute('aria-label');
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#0b0d10' : '#f2eee5');
  if (state.table) {
    buildSeriesChips();
    renderChart();
  }
}

themeBtn.addEventListener('click', () => {
  applyTheme(root.dataset.theme === 'dark' ? 'light' : 'dark');
});

/* ------------------------------------------------------------------ *
 *  Parsing
 * ------------------------------------------------------------------ */

function parseDelimited(text, delim) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += c;
      }
    } else if (c === '"' && field === '') {
      inQuotes = true;
    } else if (c === delim) {
      row.push(field);
      field = '';
    } else if (c === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (c !== '\r') {
      field += c;
    }
  }

  if (field.length || row.length) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => cell.trim() !== ''));
}

function detectDelimiter(text) {
  let best = DELIMS[0];
  let bestScore = -1;

  for (const delim of DELIMS) {
    const rows = parseDelimited(text, delim.ch).slice(0, 14);
    if (!rows.length) continue;
    const counts = rows.map((r) => r.length);
    const freq = new Map();
    for (const n of counts) freq.set(n, (freq.get(n) || 0) + 1);
    let mode = 1;
    let modeCount = 0;
    for (const [n, c] of freq) {
      if (c > modeCount || (c === modeCount && n > mode)) {
        mode = n;
        modeCount = c;
      }
    }
    const consistency = modeCount / counts.length;
    const score = (mode > 1 ? 100 : 0) + consistency * 20 + mode * 0.01;
    if (score > bestScore) {
      bestScore = score;
      best = delim;
    }
  }

  return best;
}

function toNumber(raw) {
  let s = String(raw).trim();
  if (!s) return NaN;
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  s = s.replace(/[$€£¥₹]/g, '').replace(/\s+/g, '').replace(/,/g, '');
  const pct = s.endsWith('%');
  if (pct) s = s.slice(0, -1);
  if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(s)) return NaN;
  const n = Number(s);
  if (!Number.isFinite(n)) return NaN;
  return negative ? -n : n;
}

function toDate(raw) {
  const s = String(raw).trim();
  let m = /^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?$/.exec(s);
  if (!m) m = /^(\d{4})\/(\d{1,2})(?:\/(\d{1,2}))?$/.exec(s);
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]) - 1;
    const d = m[3] ? Number(m[3]) : 1;
    if (mo < 0 || mo > 11 || d < 1 || d > 31) return null;
    return Date.UTC(y, mo, d);
  }
  const my = /^([A-Za-z]{3,9})[\s-]+(\d{4})$/.exec(s);
  if (my) {
    const idx = MONTHS.findIndex((name) => name.toLowerCase() === my[1].slice(0, 3).toLowerCase());
    if (idx >= 0) return Date.UTC(Number(my[2]), idx, 1);
  }
  return null;
}

function looksLikeHeader(rows) {
  if (rows.length < 2) return false;
  const first = rows[0];
  const second = rows[1];
  const firstHasText = first.some((v) => v.trim() !== '' && !Number.isFinite(toNumber(v)) && toDate(v) === null);
  const secondHasNumber = second.some((v) => Number.isFinite(toNumber(v)));
  if (!firstHasText || !secondHasNumber) return false;

  // "Jan,120" / "Feb,150" is data, not a header, even though "Jan" is text.
  if (looksLikePeriod(first[0]) && looksLikePeriod(second[0])) return false;
  return true;
}

function looksLikePeriod(value) {
  const s = String(value || '').trim().toLowerCase();
  if (!s) return false;
  if (/^(jan|january|feb|february|mar|march|apr|april|may|jun|june|jul|july|aug|august|sep|sept|september|oct|october|nov|november|dec|december)$/.test(s)) return true;
  if (/^(mon|monday|tue|tues|tuesday|wed|wednesday|thu|thur|thurs|thursday|fri|friday|sat|saturday|sun|sunday)$/.test(s)) return true;
  if (/^q[1-4]$/.test(s)) return true;
  if (/^week\s*\d+$/.test(s)) return true;
  if (/^\d{4}-\d{2}$/.test(s)) return true;
  return false;
}

function buildTable(text, headerOverride) {
  const clean = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
  if (!clean) throw new Error('Paste a table or a column of numbers to begin.');

  const delim = detectDelimiter(clean);
  const rows = parseDelimited(clean, delim.ch);
  if (!rows.length) throw new Error('Paste a table or a column of numbers to begin.');

  // Markdown-style pipe tables: drop the outer pipes and the |---|---| row.
  if (delim.ch === '|') {
    for (const row of rows) {
      if (row.length > 1 && row[0].trim() === '') row.shift();
      if (row.length > 1 && row[row.length - 1].trim() === '') row.pop();
    }
    for (let i = rows.length - 1; i >= 0; i--) {
      if (rows[i].length && rows[i].every((cell) => /^:?-{2,}:?$/.test(cell.trim()))) {
        rows.splice(i, 1);
      }
    }
    if (!rows.length) throw new Error('That pipe table has no data rows.');
  }

  const width = Math.max(...rows.map((r) => r.length));
  for (const row of rows) {
    while (row.length < width) row.push('');
  }

  const autoHeader = looksLikeHeader(rows);
  const hasHeader = headerOverride === null || headerOverride === undefined ? autoHeader : Boolean(headerOverride);
  const headerRow = hasHeader ? rows.shift() : null;

  if (!rows.length) throw new Error('No data rows found under the header.');

  const rawColumns = [];
  for (let c = 0; c < width; c++) {
    rawColumns.push({
      name: (hasHeader ? (headerRow[c] || '').trim() : '') || `Column ${c + 1}`,
      raw: rows.map((r) => (r[c] || '').trim()),
    });
  }

  if (width === 1) {
    if (hasHeader) rawColumns[0].name = (headerRow[0] || '').trim() || 'Value';
    else rawColumns[0].name = 'Value';
  }

  const columns = rawColumns.map((c) => {
    const nums = c.raw.map(toNumber);
    const dates = c.raw.map(toDate);
    const nonEmpty = c.raw.filter((v) => v !== '').length;
    const numCount = nums.filter(Number.isFinite).length;
    const dateCount = dates.filter((v) => v !== null).length;
    return { ...c, nums, dates, nonEmpty, numCount, dateCount };
  });

  const seriesColumns = [];
  let xColumn = null;
  let xKind = 'category';

  if (width === 1) {
    const only = columns[0];
    if (only.numCount === 0) throw new Error('No numbers found. This is a chart, not a diary — try a numeric column.');
    seriesColumns.push(only);
  } else {
    xColumn = columns[0];
    const ratioNum = xColumn.nonEmpty ? xColumn.numCount / xColumn.nonEmpty : 0;
    const ratioDate = xColumn.nonEmpty ? xColumn.dateCount / xColumn.nonEmpty : 0;
    if (ratioDate >= 0.8) xKind = 'time';
    else if (ratioNum >= 0.8) xKind = 'number';

    for (let c = 1; c < columns.length; c++) {
      const col = columns[c];
      const ratio = col.nonEmpty ? col.numCount / col.nonEmpty : 0;
      if (col.nonEmpty > 0 && ratio >= 0.5) seriesColumns.push(col);
    }

    if (!seriesColumns.length) {
      throw new Error('No numeric columns found. Put labels in the first column, numbers after it.');
    }
  }

  // Disambiguate duplicate names so the visibility map stays stable.
  const used = new Map();
  for (const col of seriesColumns) {
    const base = col.name;
    const n = (used.get(base) || 0) + 1;
    used.set(base, n);
    col.displayName = n === 1 ? base : `${base} (${n})`;
  }

  const points = [];
  let kept = 0;

  for (let r = 0; r < rows.length; r++) {
    let xValue;
    let label;

    if (xColumn) {
      if (xKind === 'number') {
        const v = xColumn.nums[r];
        if (!Number.isFinite(v)) continue;
        xValue = v;
        label = Number.isInteger(v) && v >= 1900 && v <= 2100 ? String(v) : formatValue(v);
      } else if (xKind === 'time') {
        const v = xColumn.dates[r];
        if (v === null) continue;
        xValue = v;
        label = formatDateFull(v);
      } else {
        xValue = r;
        label = xColumn.raw[r] || `Row ${r + 1}`;
      }
    } else {
      xValue = r;
      label = `Row ${r + 1}`;
    }

    const values = seriesColumns.map((col) => col.nums[r]);
    if (values.every((v) => !Number.isFinite(v))) continue;

    points.push({ x: xValue, label, row: r, values });
    kept++;
  }

  if (!points.length) throw new Error('No rows with usable values were found.');

  const series = seriesColumns.map((col, i) => ({
    name: col.displayName,
    colorIndex: i,
    values: col.nums,
  }));

  return {
    delimiter: delim.name,
    autoHeader,
    hasHeader,
    rows: kept,
    xKind,
    xName: xColumn ? xColumn.name : 'Row',
    series,
    points,
    xIsYearish: xKind === 'number' && points.length > 0 &&
      points.every((p) => Number.isInteger(p.x) && p.x >= 1900 && p.x <= 2100),
  };
}

/* ------------------------------------------------------------------ *
 *  Formatting
 * ------------------------------------------------------------------ */

function trimNumber(v, digits = 1) {
  return Number(v.toFixed(digits)).toString();
}

function formatValue(v) {
  if (!Number.isFinite(v)) return '—';
  const abs = Math.abs(v);
  let out;
  if (abs >= 1e9) out = `${trimNumber(v / 1e9, 1)}B`;
  else if (abs >= 1e6) out = `${trimNumber(v / 1e6, 1)}M`;
  else if (abs >= 1e5) out = `${trimNumber(v / 1e3, 0)}k`;
  else if (abs >= 1000) out = v.toLocaleString('en-US', { maximumFractionDigits: 0 });
  else if (abs >= 10) out = trimNumber(v, 1);
  else if (abs >= 1) out = trimNumber(v, 2);
  else out = Number(v.toPrecision(3)).toString();
  return out;
}

function formatDateFull(ms) {
  const d = new Date(ms);
  return `${MONTHS_LONG[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
}

function formatDateTick(ms, span) {
  const d = new Date(ms);
  if (span <= 45 * DAY) return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
  if (span <= 2.2 * 365 * DAY) return `${MONTHS[d.getUTCMonth()]} ’${String(d.getUTCFullYear()).slice(2)}`;
  return String(d.getUTCFullYear());
}

function escapeXML(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function truncate(value, max) {
  const s = String(value);
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/* ------------------------------------------------------------------ *
 *  Scales
 * ------------------------------------------------------------------ */

function niceTicks(min, max, count = 5) {
  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    min = 0;
    max = 1;
  }
  if (min === max) {
    if (min === 0) {
      min = 0;
      max = 1;
    } else {
      const p = Math.abs(min) * 0.1 || 1;
      min -= p;
      max += p;
    }
  }
  const span = max - min;
  const rough = span / Math.max(1, count - 1);
  const mag = Math.pow(10, Math.floor(Math.log10(rough)));
  const norm = rough / mag;
  let step;
  if (norm <= 1) step = 1;
  else if (norm <= 2) step = 2;
  else if (norm <= 2.5) step = 2.5;
  else if (norm <= 5) step = 5;
  else step = 10;
  step *= mag;

  const niceMin = Math.floor(min / step) * step;
  const niceMax = Math.ceil(max / step) * step;
  const ticks = [];
  const guard = 200;
  for (let t = niceMin; t <= niceMax + step * 0.5 && ticks.length < guard; t += step) {
    ticks.push(Number(t.toFixed(12)));
  }
  return { min: niceMin, max: niceMax, step, ticks };
}

function timeTicks(min, max, count = 6) {
  const span = max - min;
  if (span <= 0) return [min];

  if (span <= 45 * DAY) {
    const stepDays = Math.max(1, Math.ceil(span / DAY / Math.max(2, count - 1)));
    const ticks = [];
    const start = Math.ceil(min / DAY) * DAY;
    for (let t = start; t <= max; t += stepDays * DAY) ticks.push(t);
    if (ticks.length < 2) ticks.push(max);
    return ticks;
  }

  if (span <= 3.2 * 365 * DAY) {
    const months = span / (30.44 * DAY);
    let stepMonths = 1;
    for (const s of [1, 2, 3, 6, 12]) {
      stepMonths = s;
      if (months / s <= count - 1) break;
    }
    const start = new Date(min);
    let y = start.getUTCFullYear();
    let m = start.getUTCMonth();
    let t = Date.UTC(y, m, 1);
    while (t < min) {
      m++;
      if (m > 11) { m = 0; y++; }
      t = Date.UTC(y, m, 1);
    }
    const ticks = [];
    let guard = 0;
    while (t <= max && guard < 120) {
      ticks.push(t);
      m += stepMonths;
      while (m > 11) { m -= 12; y++; }
      t = Date.UTC(y, m, 1);
      guard++;
    }
    return ticks.length ? ticks : [min, max];
  }

  const years = span / (365 * DAY);
  const stepYears = Math.max(1, Math.round(years / Math.max(2, count - 1)));
  let y = Math.ceil(new Date(min).getUTCFullYear() / stepYears) * stepYears;
  const ticks = [];
  let t = Date.UTC(y, 0, 1);
  let guard = 0;
  while (t <= max && guard < 100) {
    if (t >= min) ticks.push(t);
    y += stepYears;
    t = Date.UTC(y, 0, 1);
    guard++;
  }
  return ticks.length ? ticks : [min, max];
}

/* ------------------------------------------------------------------ *
 *  Series chips
 * ------------------------------------------------------------------ */

function buildSeriesChips() {
  seriesList.innerHTML = '';
  if (!state.table) return;
  const theme = currentTheme();

  state.table.series.forEach((s, i) => {
    const visible = state.visible.get(s.name) !== false;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `series-chip${visible ? '' : ' is-off'}`;
    btn.setAttribute('aria-pressed', String(visible));
    btn.title = visible ? `Hide ${s.name}` : `Show ${s.name}`;

    const dot = document.createElement('span');
    dot.className = 'series-dot';
    dot.style.setProperty('--c', theme.palette[i % theme.palette.length]);

    const name = document.createElement('span');
    name.className = 'series-name';
    name.textContent = s.name;

    btn.append(dot, name);
    btn.addEventListener('click', () => {
      const now = state.visible.get(s.name) === false;
      state.visible.set(s.name, now);
      btn.classList.toggle('is-off', !now);
      btn.setAttribute('aria-pressed', String(now));
      btn.title = now ? `Hide ${s.name}` : `Show ${s.name}`;
      renderChart();
      updateFoot();
    });
    seriesList.appendChild(btn);
  });
}

/* ------------------------------------------------------------------ *
 *  Chart layout
 * ------------------------------------------------------------------ */

function visibleSeries() {
  if (!state.table) return [];
  return state.table.series.filter((s) => state.visible.get(s.name) !== false);
}

function linePath(points) {
  let d = '';
  let down = false;
  for (const p of points) {
    if (!p) {
      down = false;
      continue;
    }
    d += `${down ? 'L' : 'M'}${p.x.toFixed(2)} ${p.y.toFixed(2)}`;
    down = true;
  }
  return d;
}

function areaPath(points, baseY) {
  let out = '';
  let segment = [];

  const flush = () => {
    if (segment.length < 2) { segment = []; return; }
    out += `M${segment[0].x.toFixed(2)} ${baseY.toFixed(2)}`;
    for (const p of segment) out += `L${p.x.toFixed(2)} ${p.y.toFixed(2)}`;
    out += `L${segment[segment.length - 1].x.toFixed(2)} ${baseY.toFixed(2)}Z`;
    segment = [];
  };

  for (const p of points) {
    if (!p) flush();
    else segment.push(p);
  }
  flush();
  return out;
}

function buildSVG(table, width, height, opts = {}) {
  const theme = currentTheme();
  const compact = width < 560;
  const showLegend = Boolean(opts.export || opts.legend);
  const margin = {
    top: opts.title ? 88 : showLegend ? 38 : 28,
    right: compact ? 18 : 28,
    bottom: 44,
    left: compact ? 42 : 58,
  };

  const plot = {
    x0: margin.left,
    y0: margin.top,
    x1: width - margin.right,
    y1: height - margin.bottom,
  };
  const plotW = Math.max(1, plot.x1 - plot.x0);
  const plotH = Math.max(1, plot.y1 - plot.y0);

  const series = visibleSeries();
  const showBand = state.chartType === 'bar' || table.xKind === 'category';
  let displayPoints = table.points.slice();

  if (!showBand && (table.xKind === 'number' || table.xKind === 'time')) {
    displayPoints.sort((a, b) => a.x - b.x);
  }

  const n = displayPoints.length;

  // Y domain
  const values = [];
  for (const p of displayPoints) {
    for (const s of series) {
      const v = p.values[table.series.indexOf(s)];
      if (Number.isFinite(v)) values.push(v);
    }
  }
  let yRawMin = values.length ? Math.min(...values) : 0;
  let yRawMax = values.length ? Math.max(...values) : 1;
  if (state.chartType === 'bar' || state.chartType === 'area') {
    yRawMin = Math.min(0, yRawMin);
    yRawMax = Math.max(0, yRawMax);
  } else {
    const pad = (yRawMax - yRawMin) * 0.06 || Math.abs(yRawMax) * 0.1 || 1;
    yRawMin -= pad;
    yRawMax += pad;
  }
  const yNice = niceTicks(yRawMin, yRawMax, compact ? 4 : 6);
  const yMin = yNice.min;
  const yMax = yNice.max;
  const yTicks = yNice.ticks;
  const yScale = (v) => plot.y1 - ((v - yMin) / (yMax - yMin || 1)) * plotH;

  // X scale
  let xPositions = [];
  let xTicks = [];
  let bandW = 0;
  let xScale = null;
  let xMin = 0;
  let xMax = 1;

  if (showBand) {
    bandW = plotW / Math.max(1, n);
    xPositions = displayPoints.map((_, i) => plot.x0 + (i + 0.5) * bandW);
    const maxLabels = Math.max(2, Math.floor(plotW / (compact ? 60 : 78)));
    const step = Math.max(1, Math.ceil(n / maxLabels));
    const xSpan = table.xKind === 'time'
      ? Math.max(...displayPoints.map((p) => p.x)) - Math.min(...displayPoints.map((p) => p.x))
      : 0;
    for (let i = 0; i < n; i += step) {
      let label = displayPoints[i].label;
      if (table.xKind === 'time') label = formatDateTick(displayPoints[i].x, xSpan);
      else if (table.xKind === 'number') label = table.xIsYearish ? String(Math.round(displayPoints[i].x)) : formatValue(displayPoints[i].x);
      xTicks.push({ pos: xPositions[i], label, index: i });
    }
  } else if (table.xKind === 'time') {
    const xs = displayPoints.map((p) => p.x);
    xMin = Math.min(...xs);
    xMax = Math.max(...xs);
    const pad = (xMax - xMin) * 0.02 || DAY;
    xMin -= pad;
    xMax += pad;
    xScale = (v) => plot.x0 + ((v - xMin) / (xMax - xMin || 1)) * plotW;
    xPositions = displayPoints.map((p) => xScale(p.x));
    xTicks = timeTicks(xMin, xMax, compact ? 5 : 7).map((t) => ({
      pos: xScale(t),
      label: formatDateTick(t, xMax - xMin),
    }));
  } else {
    const xs = displayPoints.map((p) => p.x);
    xMin = Math.min(...xs);
    xMax = Math.max(...xs);
    const pad = (xMax - xMin) * 0.03 || 1;
    xMin -= pad;
    xMax += pad;
    xScale = (v) => plot.x0 + ((v - xMin) / (xMax - xMin || 1)) * plotW;
    xPositions = displayPoints.map((p) => xScale(p.x));
    const tickData = niceTicks(xMin, xMax, compact ? 4 : 6);
    xTicks = tickData.ticks
      .filter((t) => t >= xMin && t <= xMax)
      .map((t) => ({ pos: xScale(t), label: table.xIsYearish ? String(Math.round(t)) : formatValue(t) }));
    if (xTicks.length < 2) {
      xTicks = [
        { pos: plot.x0, label: formatValue(xMin) },
        { pos: plot.x1, label: formatValue(xMax) },
      ];
    }
  }

  // Data series coordinates
  const seriesPoints = series.map((s) => {
    const si = table.series.indexOf(s);
    return displayPoints.map((p, i) => {
      const v = p.values[si];
      return Number.isFinite(v) ? { x: xPositions[i], y: yScale(v), value: v } : null;
    });
  });

  const baseline = yScale(Math.max(yMin, Math.min(yMax, 0)));
  const layoutPoints = displayPoints.map((p, i) => {
    const vals = series.map((s, j) => {
      const v = p.values[table.series.indexOf(s)];
      return {
        seriesIndex: j,
        value: v,
        y: Number.isFinite(v) ? yScale(v) : null,
        x: xPositions[i],
      };
    });
    return { x: xPositions[i], label: p.label, values: vals };
  });

  const layout = {
    w: width,
    h: height,
    plot,
    mode: showBand ? 'band' : 'linear',
    bandW,
    points: layoutPoints,
    series: series.map((s, j) => ({
      name: s.name,
      color: theme.palette[s.colorIndex % theme.palette.length],
      points: seriesPoints[j],
    })),
    chartType: state.chartType,
  };

  /* --- markup --- */

  let svg = '';
  svg += `<rect width="${width}" height="${height}" fill="${theme.bg}"/>`;

  if (opts.title) {
    const title = truncate(opts.title, 90);
    const fontSize = opts.title.length > 56 ? 18 : 22;
    svg += `<text x="${margin.left}" y="34" fill="${theme.ink}" font-family="${theme.serif}" font-size="${fontSize}" font-weight="600">${escapeXML(title)}</text>`;
  }

  // Legend
  let legendX = margin.left;
  const legendY = opts.title ? 64 : 20;
  let shown = 0;
  if (showLegend) {
    for (const s of layout.series) {
      const label = truncate(s.name, 20);
      const itemW = 16 + label.length * 6.2 + 14;
      if (legendX + itemW > plot.x1 && shown > 0) break;
      svg += `<line x1="${legendX}" y1="${legendY - 4}" x2="${legendX + 12}" y2="${legendY - 4}" stroke="${s.color}" stroke-width="2.4" stroke-linecap="round"/>`;
      svg += `<circle cx="${legendX + 6}" cy="${legendY - 4}" r="2.6" fill="${s.color}"/>`;
      svg += `<text x="${legendX + 17}" y="${legendY}" fill="${theme.muted}" font-family="${theme.sans}" font-size="10.5">${escapeXML(label)}</text>`;
      legendX += itemW;
      shown++;
    }
  }

  // Grid + y labels
  for (const t of yTicks) {
    if (t < yMin - 1e-9 || t > yMax + 1e-9) continue;
    const y = yScale(t);
    svg += `<line x1="${plot.x0}" y1="${y.toFixed(2)}" x2="${plot.x1}" y2="${y.toFixed(2)}" stroke="${theme.grid}" stroke-width="1" stroke-dasharray="2 5"/>`;
    svg += `<text x="${plot.x0 - 10}" y="${(y + 3.5).toFixed(2)}" fill="${theme.muted}" font-family="${theme.sans}" font-size="10.5" text-anchor="end">${escapeXML(formatValue(t))}</text>`;
  }

  // Bottom axis
  svg += `<line x1="${plot.x0}" y1="${plot.y1}" x2="${plot.x1}" y2="${plot.y1}" stroke="${theme.axis}" stroke-width="1"/>`;

  for (const tick of xTicks) {
    if (tick.pos < plot.x0 - 1 || tick.pos > plot.x1 + 1) continue;
    const label = truncate(tick.label, compact ? 10 : 14);
    svg += `<text x="${tick.pos.toFixed(2)}" y="${plot.y1 + 20}" fill="${theme.muted}" font-family="${theme.sans}" font-size="10.5" text-anchor="middle">${escapeXML(label)}</text>`;
  }

  // Marks
  if (state.chartType === 'bar') {
    const groupW = Math.min(bandW * 0.78, 72);
    const innerW = groupW / Math.max(1, series.length);
    const barW = Math.max(1, innerW * 0.82);

    for (let i = 0; i < n; i++) {
      const center = xPositions[i];
      const start = center - groupW / 2;
      for (let j = 0; j < series.length; j++) {
        const pt = seriesPoints[j][i];
        if (!pt) continue;
        const x = start + j * innerW + (innerW - barW) / 2;
        const y = Math.min(pt.y, baseline);
        const h = Math.max(0.8, Math.abs(pt.y - baseline));
        const r = barW > 6 ? 2 : 0;
        svg += `<rect x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${barW.toFixed(2)}" height="${h.toFixed(2)}" rx="${r}" fill="${theme.palette[series[j].colorIndex % theme.palette.length]}" opacity="0.92"/>`;
      }
    }
  } else {
    // Area fills first
    if (state.chartType === 'area') {
      for (let j = 0; j < series.length; j++) {
        const color = theme.palette[series[j].colorIndex % theme.palette.length];
        const d = areaPath(seriesPoints[j], baseline);
        if (!d) continue;
        const gid = `area-${j}`;
        svg += `<defs><linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1">` +
          `<stop offset="0%" stop-color="${color}" stop-opacity="0.17"/>` +
          `<stop offset="100%" stop-color="${color}" stop-opacity="0.01"/>` +
          `</linearGradient></defs>`;
        svg += `<path d="${d}" fill="url(#${gid})" stroke="none"/>`;
      }
    }

    // Lines
    for (let j = 0; j < series.length; j++) {
      const color = theme.palette[series[j].colorIndex % theme.palette.length];
      const d = linePath(seriesPoints[j]);
      if (d) {
        svg += `<path d="${d}" fill="none" stroke="${color}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>`;
      }
    }

    // Markers
    if (state.chartType === 'scatter' || (state.chartType === 'line' && n <= 40)) {
      const radius = state.chartType === 'scatter' ? (n > 200 ? 2.2 : 3.4) : 2.8;
      for (let j = 0; j < series.length; j++) {
        const color = theme.palette[series[j].colorIndex % theme.palette.length];
        for (const pt of seriesPoints[j]) {
          if (!pt) continue;
          svg += `<circle cx="${pt.x.toFixed(2)}" cy="${pt.y.toFixed(2)}" r="${radius}" fill="${color}" stroke="${theme.bg}" stroke-width="1.5" opacity="${state.chartType === 'scatter' ? 0.88 : 1}"/>`;
        }
      }
    } else if (state.chartType === 'area') {
      // An isolated area point has no line or fill, so give it a dot.
      for (let j = 0; j < series.length; j++) {
        const color = theme.palette[series[j].colorIndex % theme.palette.length];
        const pts = seriesPoints[j];
        for (let i = 0; i < pts.length; i++) {
          const pt = pts[i];
          if (!pt) continue;
          const prev = i > 0 ? pts[i - 1] : null;
          const next = i < pts.length - 1 ? pts[i + 1] : null;
          if (!prev && !next) {
            svg += `<circle cx="${pt.x.toFixed(2)}" cy="${pt.y.toFixed(2)}" r="3" fill="${color}" stroke="${theme.bg}" stroke-width="1.5"/>`;
          }
        }
      }
    }
  }

  // Hover layer
  if (!opts.export) {
    svg += `<g id="hoverLayer" visibility="hidden" pointer-events="none">`;
    svg += `<rect id="hoverBand" x="0" y="${plot.y0}" width="0" height="${plotH}" fill="${theme.hover}" opacity="0.045" visibility="hidden"/>`;
    svg += `<line id="hoverLine" x1="0" y1="${plot.y0}" x2="0" y2="${plot.y1}" stroke="${theme.axis}" stroke-width="1" stroke-dasharray="3 4"/>`;
    for (let j = 0; j < layout.series.length; j++) {
      svg += `<circle class="hover-dot" data-series="${j}" cx="0" cy="0" r="4" fill="${layout.series[j].color}" stroke="${theme.bg}" stroke-width="2" visibility="hidden"/>`;
    }
    svg += `</g>`;
  }

  return { markup: svg, layout };
}

/* ------------------------------------------------------------------ *
 *  Rendering
 * ------------------------------------------------------------------ */

function renderChart() {
  if (!state.table) {
    clearChart();
    return;
  }

  const series = visibleSeries();
  if (!series.length) {
    clearChart();
    showEmptyState('All series are hidden', 'Click a series chip above to bring one back.');
    updateFoot();
    return;
  }

  const w = Math.max(280, Math.floor(chartWrap.clientWidth));
  const h = Math.max(220, Math.floor(chartWrap.clientHeight));

  const built = buildSVG(state.table, w, h, { title: '' });
  chartEl.setAttribute('viewBox', `0 0 ${w} ${h}`);
  chartEl.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  chartEl.innerHTML = built.markup;
  chartEl.setAttribute('aria-label', chartDescription());
  state.layout = built.layout;

  emptyState.hidden = true;
  tooltip.classList.remove('is-visible');

  updateFoot();
}

function clearChart() {
  chartEl.innerHTML = '';
  chartEl.setAttribute('aria-label', 'Empty chart');
  state.layout = null;
  tooltip.classList.remove('is-visible');
  emptyState.hidden = false;
}

function showEmptyState(title, body) {
  emptyTitle.textContent = title;
  emptyBody.textContent = body;
  emptyState.hidden = false;
}

function chartDescription() {
  if (!state.table) return 'Empty chart';
  const s = visibleSeries();
  const type = state.chartType;
  const title = titleInput.value.trim();
  const base = `${type} chart of ${s.map((x) => x.name).join(', ')} over ${state.table.xName}`;
  return title ? `${title}: ${base}` : base;
}

function updateFoot() {
  if (!state.table) {
    rowsMeta.textContent = '0 rows';
    delimMeta.textContent = '—';
    footMeta.textContent = 'No data yet';
    return;
  }
  const visible = visibleSeries().length;
  rowsMeta.textContent = `${state.table.rows} ${state.table.rows === 1 ? 'row' : 'rows'}`;
  delimMeta.textContent = state.table.delimiter;
  footMeta.textContent = `${visible} ${visible === 1 ? 'series' : 'series'} · ${state.table.rows} ${state.table.rows === 1 ? 'point' : 'points'}`;
}

/* ------------------------------------------------------------------ *
 *  Hover
 * ------------------------------------------------------------------ */

function hideHover() {
  const layer = chartEl.querySelector('#hoverLayer');
  if (layer) layer.setAttribute('visibility', 'hidden');
  tooltip.classList.remove('is-visible');
  state.hoverIndex = -1;
}

function handlePointerMove(event) {
  const layout = state.layout;
  if (!layout) return;
  const wrapRect = chartWrap.getBoundingClientRect();
  const localX = event.clientX - wrapRect.left;
  const localY = event.clientY - wrapRect.top;
  const scaleX = layout.w / wrapRect.width;
  const scaleY = layout.h / wrapRect.height;
  const px = localX * scaleX;
  const py = localY * scaleY;
  const { x0, x1, y0, y1 } = layout.plot;

  if (px < x0 - 12 || px > x1 + 12 || py < y0 - 10 || py > y1 + 12) {
    hideHover();
    return;
  }

  let index = -1;
  if (layout.mode === 'band') {
    index = Math.floor((px - x0) / Math.max(1, layout.bandW));
  } else {
    let best = Infinity;
    for (let i = 0; i < layout.points.length; i++) {
      const d = Math.abs(layout.points[i].x - px);
      if (d < best) { best = d; index = i; }
    }
  }
  if (index < 0 || index >= layout.points.length) { hideHover(); return; }

  const point = layout.points[index];
  const hoverLayer = chartEl.querySelector('#hoverLayer');
  if (!hoverLayer) return;
  hoverLayer.setAttribute('visibility', 'visible');

  const line = chartEl.querySelector('#hoverLine');
  const band = chartEl.querySelector('#hoverBand');
  if (line) {
    line.setAttribute('x1', point.x.toFixed(2));
    line.setAttribute('x2', point.x.toFixed(2));
  }
  if (band) {
    if (layout.mode === 'band') {
      band.setAttribute('x', (point.x - layout.bandW / 2).toFixed(2));
      band.setAttribute('width', layout.bandW.toFixed(2));
      band.setAttribute('visibility', 'visible');
    } else {
      band.setAttribute('visibility', 'hidden');
    }
  }

  const dots = chartEl.querySelectorAll('.hover-dot');
  dots.forEach((dot, j) => {
    const v = point.values[j];
    if (!v || v.y === null || !Number.isFinite(v.value)) {
      dot.setAttribute('visibility', 'hidden');
      return;
    }
    dot.setAttribute('cx', point.x.toFixed(2));
    dot.setAttribute('cy', v.y.toFixed(2));
    dot.setAttribute('visibility', 'visible');
  });

  // Tooltip content
  const rows = point.values.map((v, j) => {
    const s = layout.series[j];
    const val = Number.isFinite(v.value) ? formatValue(v.value) : '—';
    return `<div class="tt-row"><span class="tt-dot" style="background:${s.color}"></span><span class="tt-name">${escapeXML(s.name)}</span><span class="tt-value">${escapeXML(val)}</span></div>`;
  }).join('');
  tooltip.innerHTML = `<div class="tt-label">${escapeXML(point.label)}</div>${rows}`;

  tooltip.classList.add('is-visible');
  const ttW = tooltip.offsetWidth;
  const ttH = tooltip.offsetHeight;
  let left = point.x / scaleX;
  left = Math.max(ttW / 2 + 8, Math.min(left, wrapRect.width - ttW / 2 - 8));
  let top = localY - 14;
  let below = false;
  if (top - ttH < 0) {
    top = localY + 18;
    below = true;
  }
  tooltip.style.left = `${left}px`;
  tooltip.style.top = `${top}px`;
  tooltip.classList.toggle('is-below', below);
  // adjust transform for below placement
  tooltip.style.transform = below ? 'translate(-50%, 0)' : 'translate(-50%, -100%)';

  state.hoverIndex = index;
}

chartWrap.addEventListener('pointermove', handlePointerMove);
chartWrap.addEventListener('pointerdown', handlePointerMove);
chartWrap.addEventListener('pointerleave', hideHover);

/* ------------------------------------------------------------------ *
 *  Load / error
 * ------------------------------------------------------------------ */

function showError(message) {
  state.error = message;
  errorBanner.textContent = message;
  errorBanner.hidden = false;
}

function clearError() {
  state.error = '';
  errorBanner.textContent = '';
  errorBanner.hidden = true;
}

function loadData(headerOverride) {
  const text = dataInput.value;
  if (!text.trim()) {
    state.table = null;
    clearError();
    clearChart();
    showEmptyState('Your chart will appear here', 'Paste a CSV, TSV, or a column of numbers on the left.');
    seriesList.innerHTML = '';
    updateFoot();
    return;
  }

  try {
    const table = buildTable(text, headerOverride ?? null);
    state.table = table;

    if (headerOverride === null || headerOverride === undefined) {
      headerToggle.checked = table.hasHeader;
    }

    for (const s of table.series) {
      if (!state.visible.has(s.name)) state.visible.set(s.name, true);
      else state.visible.set(s.name, state.visible.get(s.name) !== false);
    }

    buildSeriesChips();
    clearError();
    renderChart();
    updateFoot();
  } catch (err) {
    if (!state.table) {
      clearChart();
      showEmptyState('Nothing to chart yet', 'Paste a table with labels in the first column and numbers after it.');
      seriesList.innerHTML = '';
      updateFoot();
    }
    showError(err.message);
  }
}

/* ------------------------------------------------------------------ *
 *  Export
 * ------------------------------------------------------------------ */

function exportSVG() {
  if (!state.table) { showError('Paste some data first — there is nothing to export.'); return; }
  if (!visibleSeries().length) { showError('All series are hidden. Show at least one to export.'); return; }
  const title = titleInput.value.trim();
  const built = buildSVG(state.table, 1000, 620, { title, export: true });
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 620" width="1000" height="620" role="img">${built.markup}</svg>`;
  downloadBlob(new Blob([xml], { type: 'image/svg+xml' }), 'plotpaste-chart.svg');
}

function exportPNG() {
  if (!state.table) { showError('Paste some data first — there is nothing to export.'); return; }
  if (!visibleSeries().length) { showError('All series are hidden. Show at least one to export.'); return; }
  const title = titleInput.value.trim();
  const built = buildSVG(state.table, 1000, 620, { title, export: true });
  const xml = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 620" width="1000" height="620">${built.markup}</svg>`;
  const blob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const img = new Image();
  img.onload = () => {
    const canvas = document.createElement('canvas');
    canvas.width = 2000;
    canvas.height = 1240;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = currentTheme().bg;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    URL.revokeObjectURL(url);
    canvas.toBlob((png) => {
      if (png) downloadBlob(png, 'plotpaste-chart.png');
    }, 'image/png');
  };
  img.onerror = () => {
    URL.revokeObjectURL(url);
    showError('Could not render the PNG. Try exporting the SVG instead.');
  };
  img.src = url;
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2500);
}

/* ------------------------------------------------------------------ *
 *  Controls
 * ------------------------------------------------------------------ */

let inputTimer = null;
let titleTouched = false;

dataInput.addEventListener('input', () => {
  clearTimeout(inputTimer);
  inputTimer = setTimeout(() => loadData(null), 220);
});

dataInput.addEventListener('paste', () => {
  if (!titleTouched && titleInput.value === SAMPLE_TITLE) titleInput.value = '';
});

titleInput.addEventListener('input', () => {
  titleTouched = true;
  if (state.table) chartEl.setAttribute('aria-label', chartDescription());
});

headerToggle.addEventListener('change', () => {
  clearTimeout(inputTimer);
  loadData(headerToggle.checked);
});

typeGroup.addEventListener('click', (event) => {
  const btn = event.target.closest('button[data-type]');
  if (!btn) return;
  state.chartType = btn.dataset.type;
  for (const b of typeGroup.querySelectorAll('button')) {
    b.setAttribute('aria-pressed', String(b === btn));
  }
  renderChart();
});

sampleBtn.addEventListener('click', () => {
  clearTimeout(inputTimer);
  dataInput.value = SAMPLE_DATA;
  titleInput.value = SAMPLE_TITLE;
  titleTouched = false;
  headerToggle.checked = true;
  state.visible.clear();
  loadData(true);
});

clearBtn.addEventListener('click', () => {
  clearTimeout(inputTimer);
  dataInput.value = '';
  state.table = null;
  state.visible.clear();
  titleInput.value = '';
  titleTouched = false;
  clearError();
  clearChart();
  showEmptyState('Your chart will appear here', 'Paste a CSV, TSV, or a column of numbers on the left.');
  seriesList.innerHTML = '';
  updateFoot();
  dataInput.focus();
});

svgBtn.addEventListener('click', exportSVG);
pngBtn.addEventListener('click', exportPNG);

const ro = new ResizeObserver(() => {
  if (state.table) renderChart();
});
ro.observe(chartWrap);

/* ------------------------------------------------------------------ *
 *  Boot
 * ------------------------------------------------------------------ */

(function boot() {
  if (root.dataset.theme !== 'light' && root.dataset.theme !== 'dark') {
    root.dataset.theme = 'light';
  }
  applyTheme(root.dataset.theme);

  if (!dataInput.value.trim()) dataInput.value = SAMPLE_DATA;
  if (!titleInput.value) titleInput.value = SAMPLE_TITLE;

  loadData(null);

  requestAnimationFrame(() => {
    if (state.table) renderChart();
  });
})();

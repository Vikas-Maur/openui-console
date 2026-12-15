/**
 * Chart subsystem for the OpenUI DevTools console renderer.
 *
 * `chart(type, props)` turns an OpenUI chart component (either its props record
 * or a full `{ typeName, props }` ElementNode) into:
 *   - `svg`:   standalone, self-contained, script-free SVG markup (480 wide, 190
 *              tall unless the chart asks otherwise, dark theme) meant to be embedded as a `data:image/svg+xml` background
 *              in a console `%c` style;
 *   - `lines`: plain unicode text fallback (bars, sparklines, values).
 *
 * All untrusted text is sanitised and XML-escaped; colours, fonts and geometry
 * are never taken from props. Inputs are capped so output size stays bounded.
 * Returns `undefined` for unknown types or when there is nothing to draw yet
 * (e.g. while a streaming response has not delivered any numbers).
 */

export interface ChartRender {
  svg: string
  lines: string[]
}

/** Chart component names this module understands (9 chat-library charts + react-ui extras). */
export const CHART_TYPES = [
  'BarChart',
  'LineChart',
  'AreaChart',
  'RadarChart',
  'HorizontalBarChart',
  'PieChart',
  'RadialChart',
  'SingleStackedBarChart',
  'ScatterChart',
  'FunnelChart',
  'HeatmapChart',
  'MiniLineChart',
  'MiniAreaChart',
  'MiniBarChart',
] as const

export type ChartType = (typeof CHART_TYPES)[number]

/** Wraps SVG markup as a data URL suitable for CSS `background-image: url("...")`. */
export function svgDataUrl(svg: string): string {
  // Chromium drops percent-encoded SVG URLs in %c styles. Encode UTF-8 bytes first.
  const bytes = new TextEncoder().encode(svg)
  return (
    'data:image/svg+xml;base64,' + btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''))
  )
}

/* ------------------------------------------------------------------------ */
/* Constants                                                                 */
/* ------------------------------------------------------------------------ */

export const CHART_WIDTH = 480
export const CHART_HEIGHT = 190
/** Drawing width. Most charts use CHART_WIDTH; `chart()` widens some to fill a column. */
let W = CHART_WIDTH
/** Drawing height. Most charts use CHART_HEIGHT; `chart()` sets it per call and restores it. */
let H = CHART_HEIGHT
const PAD = 14
// The card shrinks a chart to about two thirds in a docked Console, so text
// is drawn at 12 to stay legible there.
const FONT_SIZE = 12
const CW = 7.3 // approx monospace glyph advance at FONT_SIZE
const MAX_SVG = 64 * 1024
const MAX_SCAN = 5000 // never iterate further into an input array
const MAX_ABS = 1e15

const LIMITS = {
  series: 8,
  categories: 48,
  hbarRows: 10,
  radarAxes: 16,
  slices: 8,
  points: 300,
  heatRows: 8,
  heatCols: 16,
  label: 28,
  lines: 24,
  spark: 48,
}

const C = {
  bg: '#101010',
  border: '#292929',
  grid: '#303030',
  axis: '#545454',
  text: '#efefef',
  muted: '#dddddd',
  faint: '#bdbdbd',
}
const PALETTE = ['#f6f6f6', '#999999', '#c8c8c8', '#626262', '#dedede', '#aeaeae', '#7b7b7b', '#484848']
const FONT = 'ui-monospace,SFMono-Regular,Menlo,Consolas,Liberation Mono,monospace'
const cycle = <T>(a: readonly T[], i: number): T => a[((i % a.length) + a.length) % a.length]!
const color = (i: number): string => cycle(PALETTE, i)

// Greys alone cannot tell many series apart. From the third series on, lines
// also get a dash pattern, points a marker shape and bars a hatch.
const DASHES = ['', '', '6 3', '1.5 3', '9 3 2 3', '3 3', '12 4', '2 5']
type Shape = 'circle' | 'square' | 'triangle' | 'diamond'
const SHAPES: readonly Shape[] = ['square', 'triangle', 'diamond']
const HATCH_ANGLES = [45, -45, 0, 90]
const dash = (i: number): string => {
  const d = i < 2 ? '' : cycle(DASHES, i)
  return d ? ` stroke-dasharray="${d}"` : ''
}
const shapeOf = (i: number): Shape => (i < 2 ? 'circle' : cycle(SHAPES, i - 2))
/** Fill for a bar of series `i`; needs `hatches()` in the SVG's defs. */
const barFill = (i: number): string => (i < 2 ? color(i) : `url(#h${i})`)
function hatches(count: number): string {
  let out = ''
  for (let i = 2; i < count; i++)
    out +=
      `<pattern id="h${i}" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(${cycle(HATCH_ANGLES, i - 2)})">` +
      `<rect width="5" height="5" fill="${color(i)}"/><rect width="1.6" height="5" fill="${C.bg}"/></pattern>`
  return out
}

/* ------------------------------------------------------------------------ */
/* Input normalisation                                                       */
/* ------------------------------------------------------------------------ */

type Rec = Record<string, unknown>
type Num = number | null
interface Series {
  name: string
  values: Num[]
}
interface CatData {
  labels: string[]
  series: Series[]
  moreCats: number
  moreSeries: number
}
interface Entry {
  label: string
  value: number
}
interface Pt {
  x: number
  y: number
  z: number | null
}
interface ScatterSet {
  name: string
  points: Pt[]
}

const isRec = (v: unknown): v is Rec => v !== null && typeof v === 'object' && !Array.isArray(v)

/** Props of an ElementNode-like `{typeName, props}`, or the record itself. */
function propsOf(v: unknown): Rec | null {
  if (!isRec(v)) return null
  if (typeof v.typeName === 'string' && isRec(v.props)) return v.props
  return v
}

function own(r: Rec, k: string): unknown {
  return Object.prototype.hasOwnProperty.call(r, k) ? r[k] : undefined
}

function first(r: Rec, ...keys: string[]): unknown {
  for (const k of keys) {
    const v = own(r, k)
    if (v !== undefined && v !== null) return v
  }
  return undefined
}

/** Arrays pass through (capped); a lone record becomes a 1-item list; anything else is empty. */
function list(v: unknown): unknown[] {
  if (Array.isArray(v)) return v.length > MAX_SCAN ? v.slice(0, MAX_SCAN) : v
  if (isRec(v)) return [v]
  return []
}

function num(v: unknown): Num {
  let n: number
  if (typeof v === 'number') n = v
  else if (typeof v === 'bigint') n = Number(v)
  else if (typeof v === 'string') {
    const t = v
      .trim()
      .replace(/[,_\s]/g, '')
      .replace(/^\$/, '')
      .replace(/%$/, '')
    if (t.length > 40 || !/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(t)) return null
    n = Number(t)
  } else return null
  if (!Number.isFinite(n)) return null
  return Math.max(-MAX_ABS, Math.min(MAX_ABS, n))
}

/** Number from a scalar or from a `{value}` record / Slice node. */
function numIn(v: unknown): Num {
  const r = propsOf(v)
  return r ? num(own(r, 'value')) : num(v)
}

// Control chars, bidi overrides, zero-width/invisible formatting, XML-invalid chars.
const UNSAFE =
  /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff\ufff9-\ufffb\ufffe\uffff]/g
const LONE_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g

function chars(s: string): string[] {
  return Array.from(s)
}
function len(s: string): number {
  return chars(s).length
}

function truncate(s: string, max: number): string {
  const cs = chars(s)
  return cs.length > max ? cs.slice(0, Math.max(1, max - 1)).join('') + '…' : s
}

function text(v: unknown, max = LIMITS.label): string {
  let s = typeof v === 'string' ? v : typeof v === 'number' && Number.isFinite(v) ? fmtPlain(v) : ''
  if (s.length > 1000) s = s.slice(0, 1000)
  s = s.replace(UNSAFE, ' ').replace(LONE_SURROGATE, '').replace(/\s+/g, ' ').trim()
  return truncate(s, max)
}

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function readSeries(p: Rec): { series: Series[]; more: number } {
  const series: Series[] = []
  let more = 0
  for (const item of list(first(p, 'series', 'datasets'))) {
    let name: unknown
    let vals: unknown
    if (Array.isArray(item)) {
      if (Array.isArray(item[1])) [name, vals] = item
      else vals = item
    } else {
      const r = propsOf(item)
      if (!r) continue
      name = first(r, 'category', 'name', 'label', 'key')
      vals = first(r, 'values', 'data', 'value')
    }
    const values = (
      Array.isArray(vals) ? vals.slice(0, MAX_SCAN) : vals === undefined ? [] : [vals]
    ).map(numIn)
    if (!values.some((v) => v !== null)) continue
    if (series.length >= LIMITS.series) {
      more++
      continue
    }
    // An explicit "" (mini charts) stays unnamed; a missing name gets a placeholder.
    series.push({ name: name === '' ? '' : text(name, 20) || `Series ${series.length + 1}`, values })
  }
  if (!series.length) {
    const vals = own(p, 'values')
    if (Array.isArray(vals)) {
      const values = vals.slice(0, MAX_SCAN).map(numIn)
      if (values.some((v) => v !== null)) series.push({ name: '', values })
    }
  }
  return { series, more }
}

function readCategorical(p: Rec, maxCats = LIMITS.categories): CatData | undefined {
  const { series, more } = readSeries(p)
  if (!series.length) return undefined
  const rawLabels = list(own(p, 'labels'))
  const total = Math.max(rawLabels.length, ...series.map((s) => s.values.length))
  const n = Math.min(total, maxCats)
  const labels: string[] = []
  for (let i = 0; i < n; i++) labels.push(text(rawLabels[i], 20) || String(i + 1))
  for (const s of series) {
    const v = s.values.slice(0, n)
    while (v.length < n) v.push(null)
    s.values = v
  }
  const kept = series.filter((s) => s.values.some((v) => v !== null))
  if (!kept.length) return undefined
  return { labels, series: kept, moreCats: total - n, moreSeries: more }
}

/** 1-D data: `labels`+`values`, Slice[] (in any slot), or react-ui row data with categoryKey/dataKey. */
function readEntries(p: Rec): Entry[] {
  const catKey = typeof p.categoryKey === 'string' ? p.categoryKey : 'category'
  const valKey = typeof p.dataKey === 'string' ? p.dataKey : 'value'
  const looksLikeRows = (a: unknown): a is unknown[] =>
    Array.isArray(a) &&
    a.some((x) => {
      const r = propsOf(x)
      return !!r && (own(r, valKey) !== undefined || own(r, 'value') !== undefined)
    })
  const rows = [own(p, 'slices'), own(p, 'data'), own(p, 'labels'), own(p, 'values')].find(looksLikeRows)
  const out: Entry[] = []
  if (rows) {
    for (const it of rows.slice(0, MAX_SCAN)) {
      const r = propsOf(it)
      if (!r) continue
      const v = num(own(r, valKey) ?? own(r, 'value'))
      if (v === null) continue
      out.push({
        label: text(own(r, catKey) ?? first(r, 'category', 'label', 'name')) || `#${out.length + 1}`,
        value: v,
      })
    }
    return out
  }
  const labels = list(own(p, 'labels'))
  const values = list(own(p, 'values'))
  for (let i = 0; i < values.length; i++) {
    const v = numIn(values[i])
    if (v === null) continue
    out.push({ label: text(labels[i]) || `#${i + 1}`, value: v })
  }
  return out
}

function readScatter(p: Rec): { sets: ScatterSet[]; more: number; dropped: number } {
  let raw = list(first(p, 'datasets', 'series'))
  if (!raw.length && Array.isArray(p.points)) raw = [{ name: '', points: p.points }]
  const sets: ScatterSet[] = []
  let more = 0
  let budget = LIMITS.points
  let dropped = 0
  for (const item of raw) {
    const r = propsOf(item)
    if (!r) continue
    const pts: Pt[] = []
    for (const it of list(first(r, 'points', 'data'))) {
      let x: Num, y: Num, z: Num
      if (Array.isArray(it)) [x, y, z] = [num(it[0]), num(it[1]), num(it[2])]
      else {
        const q = propsOf(it)
        if (!q) continue
        ;[x, y, z] = [num(own(q, 'x')), num(own(q, 'y')), num(own(q, 'z'))]
      }
      if (x === null || y === null) continue
      if (budget <= 0) {
        dropped++
        continue
      }
      budget--
      pts.push({ x, y, z })
    }
    if (!pts.length) continue
    if (sets.length >= LIMITS.series) {
      more++
      continue
    }
    sets.push({
      name: text(first(r, 'name', 'category', 'label'), 20) || `Set ${sets.length + 1}`,
      points: pts,
    })
  }
  return { sets, more, dropped }
}

/* ------------------------------------------------------------------------ */
/* Formatting                                                                */
/* ------------------------------------------------------------------------ */

const trimZeros = (s: string): string =>
  s.includes('.') && !s.includes('e') ? s.replace(/\.?0+$/, '') : s

/** Compact number: 1.2k, 3.4M, 0.25, -12. */
export function fmt(n: number): string {
  if (!Number.isFinite(n)) return '?'
  const a = Math.abs(n)
  const sign = n < 0 ? '-' : ''
  for (const [u, s] of [
    [1e12, 'T'],
    [1e9, 'B'],
    [1e6, 'M'],
    [1e3, 'k'],
  ] as const) {
    if (a >= u) return sign + trimZeros((a / u).toFixed(a / u >= 100 ? 0 : 1)) + s
  }
  if (a === 0) return '0'
  if (a >= 100) return sign + a.toFixed(0)
  if (a >= 10) return sign + trimZeros(a.toFixed(1))
  if (a >= 1) return sign + trimZeros(a.toFixed(2))
  return sign + trimZeros(a.toPrecision(2))
}

function fmtPlain(n: number): string {
  return Number.isInteger(n) ? String(n) : trimZeros(n.toFixed(Math.abs(n) < 1 ? 4 : 2))
}

const pct = (x: number): string => (Number.isFinite(x) ? `${(x * 100).toFixed(1)}%` : '—')
const f = (n: number): string => (Number.isFinite(n) ? String(Math.round(n * 10) / 10) : '0')
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v))

function padEnd(s: string, n: number): string {
  const l = len(s)
  return l >= n ? s : s + ' '.repeat(n - l)
}
function padStart(s: string, n: number): string {
  const l = len(s)
  return l >= n ? s : ' '.repeat(n - l) + s
}

const EIGHTHS = ['', '▏', '▎', '▍', '▌', '▋', '▊', '▉']
function blockBar(frac: number, width: number): string {
  if (!Number.isFinite(frac)) return ''
  const units = Math.round(clamp(frac, 0, 1) * width * 8)
  return '█'.repeat(Math.floor(units / 8)) + EIGHTHS[units % 8]
}
/** Positive → solid blocks, negative → shaded blocks (so sign survives without colour). */
function signedBar(v: number, maxAbs: number, width: number): string {
  if (maxAbs <= 0) return ''
  if (v >= 0) return blockBar(v / maxAbs, width)
  return '░'.repeat(Math.max(1, Math.round((-v / maxAbs) * width)))
}

const SPARK = '▁▂▃▄▅▆▇█'
function resample(vals: Num[], width: number): Num[] {
  if (vals.length <= width) return vals
  const out: Num[] = []
  for (let i = 0; i < width; i++) {
    const a = Math.floor((i * vals.length) / width)
    const b = Math.max(a + 1, Math.floor(((i + 1) * vals.length) / width))
    const bucket = vals.slice(a, b).filter((v): v is number => v !== null)
    out.push(bucket.length ? bucket.reduce((s, v) => s + v, 0) / bucket.length : null)
  }
  return out
}
export function sparkline(vals: Num[], width = LIMITS.spark): string {
  const r = resample(vals, width)
  const fin = r.filter((v): v is number => v !== null)
  if (!fin.length) return ''
  const lo = Math.min(...fin)
  const hi = Math.max(...fin)
  return r
    .map((v) =>
      v === null ? ' ' : hi === lo ? SPARK[3] : SPARK[Math.round(((v - lo) / (hi - lo)) * 7)],
    )
    .join('')
}

/* ------------------------------------------------------------------------ */
/* SVG primitives                                                            */
/* ------------------------------------------------------------------------ */

interface TextOpts {
  fill?: string
  size?: number
  anchor?: 'start' | 'middle' | 'end'
  weight?: number
  rotate?: number
}
function t(x: number, y: number, s: string, o: TextOpts = {}): string {
  if (!s) return ''
  const a = o.anchor && o.anchor !== 'start' ? ` text-anchor="${o.anchor}"` : ''
  const sz = o.size && o.size !== FONT_SIZE ? ` font-size="${o.size}"` : ''
  const w = o.weight ? ` font-weight="${o.weight}"` : ''
  const r = o.rotate ? ` transform="rotate(${o.rotate} ${f(x)} ${f(y)})"` : ''
  return `<text x="${f(x)}" y="${f(y)}"${a} fill="${o.fill ?? C.muted}"${sz}${w}${r}>${esc(s)}</text>`
}
function rect(x: number, y: number, w: number, h: number, fill: string, rx = 0, extra = ''): string {
  if (!(w > 0 && h > 0)) return ''
  return `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}"${rx ? ` rx="${f(Math.min(rx, w / 2, h / 2))}"` : ''} fill="${fill}"${extra}/>`
}
function line(x1: number, y1: number, x2: number, y2: number, stroke: string, extra = ''): string {
  return `<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" stroke="${stroke}"${extra}/>`
}
function circle(cx: number, cy: number, r: number, fill: string, extra = ''): string {
  return `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r)}" fill="${fill}"${extra}/>`
}
function polygon(pts: [number, number][], fill: string, extra = ''): string {
  return `<polygon points="${pts.map(([x, y]) => `${f(x)},${f(y)}`).join(' ')}" fill="${fill}"${extra}/>`
}
/** A point of series `i`: a circle, or a square, triangle or diamond from the third series on. */
function marker(i: number, x: number, y: number, r: number, fill: string, extra = ''): string {
  switch (shapeOf(i)) {
    case 'square': {
      const s = r * 1.75
      return `<rect x="${f(x - s / 2)}" y="${f(y - s / 2)}" width="${f(s)}" height="${f(s)}" fill="${fill}"${extra}/>`
    }
    case 'triangle':
      return polygon(
        [
          [x, y - r * 1.3],
          [x + r * 1.2, y + r * 0.85],
          [x - r * 1.2, y + r * 0.85],
        ],
        fill,
        extra,
      )
    case 'diamond':
      return polygon(
        [
          [x, y - r * 1.35],
          [x + r * 1.35, y],
          [x, y + r * 1.35],
          [x - r * 1.35, y],
        ],
        fill,
        extra,
      )
    default:
      return circle(x, y, r, fill, extra)
  }
}

/** How a legend entry is drawn: a bar swatch, a line with its dash and marker, or a marker. */
type Mark = 'box' | 'line' | 'dot'

function shell(
  title: string,
  subtitle: string,
  body: string,
  legendItems: string[] = [],
  defs = '',
  mark: Mark = 'box',
): string {
  // OpenUI's charts carry no caption. The component's name and the default
  // grouped bars say nothing to a reader, so the drawing keeps only what
  // changes how to read it: a chosen shape, totals, scales, hidden data.
  // Plain-text mode still names the component.
  void title
  subtitle = subtitle
    .split(/ · |, /)
    .filter((part) => part !== 'grouped')
    .join(' · ')
  const titleEnd = PAD - 8
  const sub = subtitle ? t(titleEnd + 8, 20, truncate(subtitle, 34), { fill: C.faint }) : ''
  const subEnd = subtitle ? titleEnd + 8 + Math.min(len(subtitle), 34) * CW : titleEnd
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" ` +
    `font-family="${FONT}" font-size="${FONT_SIZE}">` +
    (defs ? `<defs>${defs}</defs>` : '') +
    `<rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="10" fill="${C.bg}" stroke="${C.border}"/>` +
    sub +
    legend(legendItems, subEnd + 14, mark) +
    body +
    `</svg>`
  )
}

function swatch(mark: Mark, i: number, x: number, y: number): string {
  const c = color(i)
  if (mark === 'line')
    return (
      line(x, y, x + 16, y, c, ` stroke-width="2"${dash(i)}`) +
      marker(i, x + 8, y, 3, c, ` stroke="${C.bg}" stroke-width="1"`)
    )
  if (mark === 'dot') return marker(i, x + 4.5, y, 4, c)
  return rect(x, y - 4.5, 9, 9, barFill(i), 2)
}

function legend(names: string[], minX: number, mark: Mark = 'box'): string {
  if (names.length < 2 && !(names.length === 1 && names[0])) return ''
  const items = names.map((n, i) => ({ name: truncate(n || `Series ${i + 1}`, 14) }))
  const sw = mark === 'line' ? 16 : 9
  const widthOf = (s: string): number => sw + 5 + len(s) * CW + 12
  const avail = W - PAD - minX
  let used = 0
  let k = 0
  for (; k < items.length; k++) {
    const extra = k < items.length - 1 ? 22 : 0 // room for "+N"
    if (used + widthOf(items[k]!.name) + extra > avail) break
    used += widthOf(items[k]!.name)
  }
  const hidden = items.length - k
  const plus = hidden ? `+${hidden}` : ''
  let x = W - PAD - used - (plus ? len(plus) * CW + 4 : 0) + 12
  let out = ''
  for (let i = 0; i < k; i++) {
    const it = items[i]!
    out += swatch(mark, i, x, 16) + t(x + sw + 5, 20, it.name, { fill: C.muted })
    x += widthOf(it.name)
  }
  if (plus) out += t(W - PAD, 20, plus, { fill: C.faint, anchor: 'end' })
  return out
}

/* ------------------------------------------------------------------------ */
/* Scales & axes                                                             */
/* ------------------------------------------------------------------------ */

interface Scale {
  lo: number
  hi: number
  ticks: number[]
}
function niceStep(raw: number): number {
  const p = 10 ** Math.floor(Math.log10(raw))
  const r = raw / p
  return (r <= 1 ? 1 : r <= 2 ? 2 : r <= 2.5 ? 2.5 : r <= 5 ? 5 : 10) * p
}
function niceScale(min: number, max: number, count = 4): Scale {
  if (!(Number.isFinite(min) && Number.isFinite(max)) || min > max) [min, max] = [0, 1]
  if (min === max) {
    if (min === 0) max = 1
    else {
      const d = Math.abs(min) * 0.5
      min -= d
      max += d
    }
  }
  const step = niceStep((max - min) / count)
  const lo = Math.floor(min / step + 1e-9) * step
  const hi = Math.ceil(max / step - 1e-9) * step
  const ticks: number[] = []
  const n = Math.min(Math.round((hi - lo) / step), 12)
  for (let i = 0; i <= n; i++) {
    const v = lo + i * step
    ticks.push(Math.abs(v) < step * 1e-9 ? 0 : +v.toPrecision(12))
  }
  return { lo, hi: lo === hi ? lo + 1 : hi, ticks }
}

interface Frame {
  x0: number
  x1: number
  y0: number
  y1: number
}

function axisTitles(p: Rec, fr: Frame): string {
  const yl = text(p.yLabel, 24)
  const xl = text(p.xLabel, 40)
  return (
    (yl ? t(PAD + 4, (fr.y0 + fr.y1) / 2, yl, { anchor: 'middle', rotate: -90, fill: C.faint }) : '') +
    (xl ? t((fr.x0 + fr.x1) / 2, H - 8, xl, { anchor: 'middle', fill: C.faint }) : '')
  )
}

/** Baseline of x tick labels under the plot, clear of the lowest y tick label beside it. */
const X_LABEL_DY = 17

function yAxis(s: Scale, fr: Frame, Y: (v: number) => number): string {
  let out = ''
  for (const v of s.ticks) {
    const y = Y(v)
    out += line(fr.x0, y, fr.x1, y, v === 0 ? C.axis : C.grid)
    out += t(fr.x0 - 6, y + 4, fmt(v), { anchor: 'end', fill: C.faint })
  }
  return out
}

function xAxisNumeric(s: Scale, fr: Frame, X: (v: number) => number): string {
  let out = ''
  for (const v of s.ticks) {
    const x = X(v)
    out += line(x, fr.y0, x, fr.y1, v === 0 ? C.axis : C.grid)
    out += t(x, fr.y1 + X_LABEL_DY, fmt(v), { anchor: 'middle', fill: C.faint })
  }
  return out
}

/** Label characters for a drawing as wide as this one, from those at the usual width. */
function room(chars: number): number {
  return Math.min(LIMITS.label - 4, Math.round((chars * W) / CHART_WIDTH))
}

function xCategoryLabels(labels: string[], xs: number[], fr: Frame): string {
  const n = labels.length
  if (!n) return ''
  const step = n > 1 ? Math.abs(xs[1]! - xs[0]!) : fr.x1 - fr.x0
  const want = Math.min(Math.max(...labels.map(len)), room(12))
  const fit = (stride: number): number => Math.floor((step * stride - 4) / CW)
  let stride = 1
  while (stride < n && fit(stride) < Math.min(want, 4)) stride++
  const maxChars = Math.max(1, Math.min(want, fit(stride)))
  let out = ''
  for (let i = 0; i < n; i += stride) {
    const s = truncate(labels[i]!, maxChars)
    const half = (len(s) * CW) / 2
    // Never reach left under the y tick labels.
    out += t(clamp(xs[i]!, Math.max(PAD, fr.x0 - 2) + half, W - PAD + 4 - half), fr.y1 + X_LABEL_DY, s, {
      anchor: 'middle',
      fill: C.faint,
    })
  }
  return out
}

function cartesianFrame(tickLabels: string[], p: Rec): Frame {
  const tickW = Math.max(1, ...tickLabels.map(len)) * CW + 8
  return {
    x0: PAD + (text(p.yLabel) ? 14 : 0) + tickW,
    x1: W - PAD - 2,
    y0: 37,
    y1: H - (text(p.xLabel) ? 42 : 27),
  }
}

function moreNote(...parts: [number, string][]): string {
  return parts
    .filter(([n]) => n > 0)
    .map(([n, w]) => `+${n} ${w}`)
    .join(' · ')
}

/* ------------------------------------------------------------------------ */
/* Text fallbacks                                                            */
/* ------------------------------------------------------------------------ */

function header(title: string, variant: string, summary: string): string {
  return `◆ ${title}${variant ? ` (${variant})` : ''} · ${summary}`
}

function capLines(rows: string[], what: string): string[] {
  if (rows.length <= LIMITS.lines) return rows
  return [...rows.slice(0, LIMITS.lines - 1), `  … +${rows.length - (LIMITS.lines - 1)} more ${what}`]
}

function barLines(cd: CatData, stacked: boolean): string[] {
  const S = cd.series.length
  const lw = Math.min(Math.max(...cd.labels.map(len)), 14)
  const nw = S > 1 ? Math.min(Math.max(...cd.series.map((s) => len(s.name))), 12) : 0
  const width = S > 1 ? 14 : 20
  let maxAbs = 0
  cd.labels.forEach((_, i) => {
    let pos = 0
    let neg = 0
    for (const s of cd.series) {
      const v = s.values[i] ?? null
      if (v === null) continue
      if (stacked) v > 0 ? (pos += v) : (neg += v)
      else maxAbs = Math.max(maxAbs, Math.abs(v))
    }
    if (stacked) maxAbs = Math.max(maxAbs, pos, -neg)
  })
  const rows: string[] = []
  cd.labels.forEach((label, i) => {
    let sum = 0
    cd.series.forEach((s, si) => {
      const v = s.values[i] ?? null
      if (v !== null) sum += v
      const head = si === 0 ? padEnd(truncate(label, lw), lw) : ' '.repeat(lw)
      const name = S > 1 ? padEnd(truncate(s.name, nw), nw) + ' ' : ''
      const bar = v === null ? '·' : signedBar(v, maxAbs, width)
      let row = `  ${head}  ${name}${padEnd(bar, width)} ${padStart(v === null ? '—' : fmt(v), 6)}`
      if (stacked && S > 1 && si === S - 1) row += `  Σ ${fmt(sum)}`
      rows.push(row.trimEnd())
    })
  })
  return capLines(rows, 'rows')
}

function seriesLines(cd: CatData): string[] {
  const nw = Math.min(Math.max(...cd.series.map((s) => len(s.name || 'values'))), 14)
  const rows = cd.series.map((s) => {
    const fin = s.values.filter((v): v is number => v !== null)
    const firstV = fin[0]!
    const lastV = fin[fin.length - 1]!
    let delta = ''
    if (fin.length > 1 && firstV !== 0) {
      const d = (lastV - firstV) / Math.abs(firstV)
      delta = d >= 0 ? `  ▲ +${pct(d)}` : `  ▼ ${pct(d)}`
    }
    return (
      `  ${padEnd(truncate(s.name || 'values', nw), nw)}  ${sparkline(s.values)}  ` +
      `${fmt(Math.min(...fin))} … ${fmt(Math.max(...fin))}  last ${fmt(lastV)}${delta}`
    )
  })
  const labs = cd.labels
  if (labs.length > 1) rows.push(`  ${' '.repeat(nw)}  ${labs[0]} → ${labs[labs.length - 1]}`)
  return rows
}

function entryLines(entries: Entry[], mode: 'share' | 'max' | 'first'): string[] {
  const lw = Math.min(Math.max(...entries.map((e) => len(e.label))), 18)
  const pos = entries.filter((e) => e.value > 0)
  const total = pos.reduce((s, e) => s + e.value, 0)
  const max = Math.max(0, ...pos.map((e) => e.value))
  const base = mode === 'share' ? total : mode === 'max' ? max : Math.max(0, entries[0]?.value ?? 0)
  const rows = entries.map((e) => {
    const frac = base > 0 && e.value > 0 ? e.value / base : NaN
    return (
      `  ${padEnd(truncate(e.label, lw), lw)}  ${padEnd(blockBar(frac, 16) || '·', 16)} ` +
      `${padStart(fmt(e.value), 7)}  ${padStart(pct(frac), 6)}${mode === 'max' ? ' of max' : ''}`
    )
  })
  return capLines(rows, 'items')
}

/* ------------------------------------------------------------------------ */
/* Cartesian: bar / line / area                                              */
/* ------------------------------------------------------------------------ */

function curvePath(pts: [number, number][], curve: string): string {
  const [x0, y0] = pts[0]!
  let d = `M${f(x0)} ${f(y0)}`
  if (pts.length === 1) return d
  if (curve === 'step') {
    for (let i = 1; i < pts.length; i++) {
      const px = pts[i - 1]![0]
      const [x, y] = pts[i]!
      d += `H${f((px + x) / 2)}V${f(y)}H${f(x)}`
    }
    return d
  }
  if (curve !== 'natural' || pts.length < 3) {
    for (let i = 1; i < pts.length; i++) d += `L${f(pts[i]![0])} ${f(pts[i]![1])}`
    return d
  }
  // Monotone cubic (Fritsch–Carlson): smooth without overshooting the data.
  const n = pts.length
  const dx: number[] = []
  const m: number[] = []
  for (let i = 0; i < n - 1; i++) {
    dx.push(pts[i + 1]![0] - pts[i]![0] || 1e-6)
    m.push((pts[i + 1]![1] - pts[i]![1]) / dx[i]!)
  }
  const tg: number[] = [m[0]!]
  for (let i = 1; i < n - 1; i++) {
    const a = m[i - 1]!
    const b = m[i]!
    tg.push(
      a * b <= 0
        ? 0
        : (3 * (dx[i - 1]! + dx[i]!)) / ((2 * dx[i]! + dx[i - 1]!) / a + (dx[i]! + 2 * dx[i - 1]!) / b),
    )
  }
  tg.push(m[n - 2]!)
  for (let i = 0; i < n - 1; i++) {
    const [xa, ya] = pts[i]!
    const [xb, yb] = pts[i + 1]!
    const h = dx[i]! / 3
    d += `C${f(xa + h)} ${f(ya + tg[i]! * h)} ${f(xb - h)} ${f(yb - tg[i + 1]! * h)} ${f(xb)} ${f(yb)}`
  }
  return d
}

/**
 * A title that names a series belongs on the value axis, whichever of xLabel
 * and yLabel the program put it in. Models disagree about which prop names the
 * horizontal axis of horizontal bars; the series name settles it.
 */
function valueTitle(p: Rec, cd: CatData, value: 'xLabel' | 'yLabel'): Rec {
  const other = value === 'xLabel' ? 'yLabel' : 'xLabel'
  const names = new Set(cd.series.map((s) => s.name.trim().toLowerCase()))
  const named = (v: unknown) => typeof v === 'string' && names.has(v.trim().toLowerCase())
  return named(p[other]) && !named(p[value]) ? { ...p, [value]: p[other], [other]: p[value] } : p
}

function renderCartesian(
  title: string,
  kind: 'bar' | 'line' | 'area',
  p: Rec,
  cd: CatData,
  variant: string,
  /** The curve drawn when none is asked for; it goes without saying in the subtitle. */
  plainCurve = 'natural',
): ChartRender {
  p = valueTitle(p, cd, 'yLabel')
  const stacked = kind === 'bar' && variant === 'stacked'
  const n = cd.labels.length
  const S = cd.series.length
  // OpenUI stacks areas: each series is drawn on the running total of those before it.
  const stackedArea = kind === 'area' && S > 1
  const below: number[][] = []
  const above: number[][] = []
  if (stackedArea) {
    let run = new Array<number>(n).fill(0)
    for (const s of cd.series) {
      below.push(run)
      run = run.map((r, i) => r + (s.values[i] ?? 0))
      above.push(run)
    }
  }
  const all = stackedArea
    ? above.flat()
    : cd.series.flatMap((s) => s.values.filter((v): v is number => v !== null))
  // Like OpenUI, every value axis starts at zero.
  let min = Math.min(0, ...all)
  let max = Math.max(0, ...all)
  if (stacked) {
    min = 0
    max = 0
    for (let i = 0; i < n; i++) {
      let pos = 0
      let neg = 0
      for (const s of cd.series) {
        const v = s.values[i] ?? 0
        v > 0 ? (pos += v) : (neg += v)
      }
      min = Math.min(min, neg)
      max = Math.max(max, pos)
    }
  }
  const sc = niceScale(min, max)
  const fr = cartesianFrame(sc.ticks.map(fmt), p)
  const Y = (v: number): number => fr.y1 - ((v - sc.lo) / (sc.hi - sc.lo)) * (fr.y1 - fr.y0)
  const y0v = clamp(0, sc.lo, sc.hi)
  let body = yAxis(sc, fr, Y)
  let defs = ''
  let xs: number[]

  if (kind === 'bar') {
    defs += hatches(S)
    const band = (fr.x1 - fr.x0) / n
    const bw = stacked ? Math.min(band * 0.72, 36) : Math.min((band * 0.68) / S, 54)
    const gw = stacked ? bw : bw * S
    xs = cd.labels.map((_, i) => fr.x0 + band * (i + 0.5))
    const gap = !stacked && S > 1 && bw > 4 ? 1 : 0
    const showVals = S === 1 && n <= 16 && band >= 24
    xs.forEach((cx, i) => {
      let pos = 0
      let neg = 0
      cd.series.forEach((s, si) => {
        const v = s.values[i] ?? null
        if (v === null) return
        const x = stacked ? cx - gw / 2 : cx - gw / 2 + si * bw
        let a: number
        let b: number
        if (stacked) {
          if (v >= 0) [a, b] = [pos, (pos += v)]
          else [a, b] = [neg, (neg += v)]
        } else [a, b] = [0, v]
        const ya = Y(a)
        const yb = Y(b)
        const top = Math.min(ya, yb)
        const h = Math.max(Math.abs(ya - yb), v !== 0 ? 0.8 : 0)
        body += rect(x, top, bw - gap, h, barFill(si), Math.min(2, bw / 4))
        if (showVals) {
          const ly = v >= 0 ? top - 6 : top + h + 12
          body += t(cx, clamp(ly, fr.y0 - 2, fr.y1 + 1), fmt(v), {
            anchor: 'middle',
            fill: C.text,
            size: band >= 55 ? 13 : 11,
            weight: 600,
          })
        }
      })
    })
  } else {
    const inset = n > 1 ? 6 : 0
    xs = cd.labels.map((_, i) =>
      n === 1 ? (fr.x0 + fr.x1) / 2 : fr.x0 + inset + (i * (fr.x1 - fr.x0 - 2 * inset)) / (n - 1),
    )
    const curve = variant === 'linear' || variant === 'step' ? variant : 'natural'
    const baseY = Y(y0v)
    const strokes: string[] = []
    const marks: string[] = []
    cd.series.forEach((s, si) => {
      const c = color(si)
      // Runs of present values, as [x, y of the line, y of the edge below].
      const segments: [number, number, number][][] = []
      let cur: [number, number, number][] = []
      s.values.forEach((v, i) => {
        if (v === null) {
          if (cur.length) segments.push(cur)
          cur = []
        } else if (stackedArea) cur.push([xs[i]!, Y(above[si]![i]!), Y(below[si]![i]!)])
        else cur.push([xs[i]!, Y(v), baseY])
      })
      if (cur.length) segments.push(cur)
      const top = (seg: [number, number, number][]) => seg.map(([x, y]): [number, number] => [x, y])
      if (kind === 'area') {
        defs +=
          `<linearGradient id="g${si}" x1="0" y1="0" x2="0" y2="1">` +
          `<stop offset="0" stop-color="${c}" stop-opacity="${S > 1 ? 0.3 : 0.38}"/>` +
          `<stop offset="1" stop-color="${c}" stop-opacity="${S > 1 ? 0.06 : 0}"/></linearGradient>`
        for (const seg of segments) {
          if (seg.length < 2) continue
          // Fill only between this line and the edge below it.
          const edge = seg.map(([x, , y]): [number, number] => [x, y]).reverse()
          const d = curvePath(top(seg), curve) + 'L' + curvePath(edge, curve).slice(1) + 'Z'
          body += `<path d="${d}" fill="url(#g${si})"/>`
        }
      }
      for (const seg of segments) {
        if (seg.length > 1)
          strokes.push(
            `<path d="${curvePath(top(seg), curve)}" fill="none" stroke="${c}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"${dash(si)}/>`,
          )
      }
      const pts = segments.flatMap(top)
      const ring = ` stroke="${C.bg}" stroke-width="1"`
      if (n <= 24) for (const [x, y] of pts) marks.push(marker(si, x, y, si < 2 ? 2.2 : 2.6, c, ring))
      const last = pts[pts.length - 1]
      if (last) {
        marks.push(marker(si, last[0], last[1], 3.4, c, ` stroke="${C.bg}" stroke-width="1.5"`))
        if (S === 1) {
          const lv = [...s.values].reverse().find((v) => v !== null) ?? 0
          marks.push(
            t(last[0] - 6, clamp(last[1] - 8, fr.y0 + 2, fr.y1 - 2), fmt(lv), {
              anchor: 'end',
              fill: C.text,
              size: 11,
              weight: 600,
            }),
          )
        }
      }
    })
    // Lines over every fill, points over every line.
    body += strokes.join('') + marks.join('')
  }
  body += xCategoryLabels(cd.labels, xs, fr) + axisTitles(p, fr)
  const note = moreNote([cd.moreCats, 'labels'], [cd.moreSeries, 'series'])
  const shape =
    kind === 'bar'
      ? variant
      : [stackedArea ? 'stacked' : '', variant === plainCurve ? '' : variant].filter(Boolean).join(', ')
  const sub = [shape, note].filter(Boolean).join(' · ')
  const svg = shell(
    title,
    sub,
    body,
    S > 1 || cd.series[0]!.name ? cd.series.map((s) => s.name) : [],
    defs,
    kind === 'bar' ? 'box' : 'line',
  )
  const summary = `${S} series × ${n} labels${note ? ` (${note})` : ''}`
  const total: Series = { name: 'Σ total', values: above.at(-1) ?? [] }
  const lines = [
    header(title, shape, summary),
    ...(kind === 'bar'
      ? barLines(cd, stacked)
      : seriesLines(stackedArea ? { ...cd, series: [...cd.series, total] } : cd)),
  ]
  return { svg, lines }
}

function renderHBar(title: string, p: Rec, cd: CatData, variant: string): ChartRender {
  p = valueTitle(p, cd, 'xLabel')
  const stacked = variant === 'stacked'
  const S = cd.series.length
  const rows = Math.min(cd.labels.length, LIMITS.hbarRows)
  const hidden = cd.labels.length - rows + cd.moreCats
  let min = 0
  let max = 0
  for (let i = 0; i < rows; i++) {
    let pos = 0
    let neg = 0
    for (const s of cd.series) {
      const v = s.values[i] ?? 0
      if (stacked) v > 0 ? (pos += v) : (neg += v)
      else [min, max] = [Math.min(min, v), Math.max(max, v)]
    }
    if (stacked) [min, max] = [Math.min(min, neg), Math.max(max, pos)]
  }
  const sc = niceScale(min, max)
  const labels = cd.labels.slice(0, rows).map((l) => truncate(l, room(14)))
  const lw = Math.max(...labels.map(len)) * CW + 10
  const single = S === 1
  const fr: Frame = {
    x0: PAD + (text(p.yLabel) ? 14 : 0) + lw,
    x1: W - PAD - (single ? 36 : 8),
    y0: 35,
    y1: H - (text(p.xLabel) ? 42 : 27),
  }
  const X = (v: number): number => fr.x0 + ((v - sc.lo) / (sc.hi - sc.lo)) * (fr.x1 - fr.x0)
  let body = xAxisNumeric(sc, fr, X)
  const rowH = (fr.y1 - fr.y0) / rows
  const thick = Math.min(rowH * 0.7, 18)
  const bh = stacked ? thick : thick / S
  for (let i = 0; i < rows; i++) {
    const cy = fr.y0 + rowH * (i + 0.5)
    body += t(fr.x0 - 6, cy + 4, labels[i]!, { anchor: 'end', fill: C.muted })
    let pos = 0
    let neg = 0
    cd.series.forEach((s, si) => {
      const v = s.values[i] ?? null
      if (v === null) return
      let a: number
      let b: number
      if (stacked) {
        if (v >= 0) [a, b] = [pos, (pos += v)]
        else [a, b] = [neg, (neg += v)]
      } else [a, b] = [0, v]
      const xa = X(a)
      const xb = X(b)
      const y = stacked ? cy - bh / 2 : cy - thick / 2 + si * bh
      const w = Math.max(Math.abs(xb - xa), v !== 0 ? 0.8 : 0)
      body += rect(
        Math.min(xa, xb),
        y,
        w,
        bh - (!stacked && S > 1 && bh > 4 ? 1 : 0),
        barFill(si),
        Math.min(2, bh / 4),
      )
      if (single) {
        body += t(v >= 0 ? xb + 4 : xb - 4, cy + 4, fmt(v), {
          anchor: v >= 0 ? 'start' : 'end',
          fill: C.text,
          size: 10,
        })
      }
    })
  }
  body += axisTitles(p, fr)
  const note = moreNote([hidden, 'rows'], [cd.moreSeries, 'series'])
  const sub = [variant, note].filter(Boolean).join(' · ')
  const svg = shell(
    title,
    sub,
    body,
    S > 1 || cd.series[0]!.name ? cd.series.map((s) => s.name) : [],
    hatches(S),
  )
  const lines = [
    header(title, variant, `${S} series × ${cd.labels.length + cd.moreCats} labels`),
    ...barLines(cd, stacked),
  ]
  return { svg, lines }
}

/* ------------------------------------------------------------------------ */
/* Radar                                                                     */
/* ------------------------------------------------------------------------ */

function renderRadar(title: string, p: Rec, cd: CatData): ChartRender {
  // Taller than the other charts, so the web is large enough to read.
  H = 230
  const n = cd.labels.length
  const cx = W / 2
  const cy = 126
  const R = 80
  const all = cd.series.flatMap((s) => s.values.filter((v): v is number => v !== null))
  const sc = niceScale(Math.min(0, ...all), Math.max(...all), 4)
  const r = (v: number): number => clamp((v - sc.lo) / (sc.hi - sc.lo), 0, 1) * R
  const ang = (i: number): number => -Math.PI / 2 + (i * 2 * Math.PI) / Math.max(n, 1)
  const at = (i: number, rad: number): [number, number] => [
    cx + rad * Math.cos(ang(i)),
    cy + rad * Math.sin(ang(i)),
  ]
  const poly = (rads: number[]): string => rads.map((rad, i) => at(i, rad).map(f).join(',')).join(' ')
  let body = ''
  let ticks = ''
  for (const tick of sc.ticks) {
    if (tick === sc.lo) continue
    const rr = r(tick)
    body +=
      n >= 3
        ? `<polygon points="${poly(cd.labels.map(() => rr))}" fill="none" stroke="${tick === 0 ? C.axis : C.grid}"/>`
        : circle(cx, cy, rr, 'none', ` stroke="${C.grid}"`)
    // Ring values sit left of the first spoke, clear of the points on it.
    ticks += t(cx - 7, cy - rr + 4, fmt(tick), { anchor: 'end', fill: C.faint, size: 10 })
  }
  for (let i = 0; i < n; i++) {
    const [x, y] = at(i, R)
    body += line(cx, cy, x, y, C.grid)
    const [lx, ly] = at(i, R + 10)
    const cos = Math.cos(ang(i))
    body += t(lx, ly + 4 + Math.sin(ang(i)) * 3, truncate(cd.labels[i]!, 14), {
      anchor: cos > 0.3 ? 'start' : cos < -0.3 ? 'end' : 'middle',
      fill: C.muted,
    })
  }
  body += ticks
  // OpenUI draws an outline unless asked for a filled area.
  const filled = p.variant === 'area'
  cd.series.forEach((s, si) => {
    const c = color(si)
    const rads = s.values.map((v) => r(v ?? sc.lo))
    const fill = filled
      ? `fill="${c}" fill-opacity="${cd.series.length > 1 ? 0.12 : 0.22}"`
      : 'fill="none"'
    body += `<polygon points="${poly(rads)}" ${fill} stroke="${c}" stroke-width="2" stroke-linejoin="round"${dash(si)}/>`
    s.values.forEach((v, i) => {
      if (v === null) return
      const [x, y] = at(i, rads[i]!)
      body += marker(si, x, y, si < 2 ? 2.6 : 3, c, ` stroke="${C.bg}" stroke-width="1"`)
    })
  })
  const note = moreNote([cd.moreCats, 'axes'], [cd.moreSeries, 'series'])
  const svg = shell(
    title,
    note,
    body,
    cd.series.length > 1 || cd.series[0]!.name ? cd.series.map((s) => s.name) : [],
    '',
    'line',
  )
  const lines = [header(title, '', `${cd.series.length} series × ${n} axes`), ...barLines(cd, false)]
  return { svg, lines }
}

/* ------------------------------------------------------------------------ */
/* 1-D charts: pie / radial / single stacked / funnel                        */
/* ------------------------------------------------------------------------ */

/** Top N-1 positive entries plus an aggregated "Other" when there are too many. */
function topEntries(entries: Entry[], max: number): Entry[] {
  const pos = entries.filter((e) => e.value > 0)
  if (pos.length <= max) return pos
  const sorted = [...pos].sort((a, b) => b.value - a.value)
  const rest = sorted.slice(max - 1).reduce((s, e) => s + e.value, 0)
  return [...sorted.slice(0, max - 1), { label: 'Other', value: rest }]
}

function entryLegend(
  items: Entry[],
  total: number,
  x: number,
  y0: number,
  w: number,
  colorOffset = 0,
  /** Show each value's share of `total`. Without it, only the values. */
  share = true,
): string {
  const rowH = Math.min(19, (H - y0 - 10) / Math.max(items.length, 1))
  const labelChars = Math.floor((w - 17 - (share ? 110 : 58)) / CW)
  let out = ''
  items.forEach((e, i) => {
    const y = y0 + i * rowH
    out += rect(x, y - 9, 11, 11, color(i + colorOffset), 2)
    out += t(x + 17, y, truncate(e.label, labelChars), { fill: C.text })
    out += t(x + w - (share ? 54 : 0), y, fmt(e.value), { anchor: 'end', fill: C.text, weight: 600 })
    if (share)
      out += t(x + w, y, pct(total > 0 ? e.value / total : NaN), { anchor: 'end', fill: C.faint })
  })
  return out
}

function arcPoint(cx: number, cy: number, r: number, a: number): string {
  return `${f(cx + r * Math.cos(a))} ${f(cy + r * Math.sin(a))}`
}
function slicePath(cx: number, cy: number, R: number, r0: number, a0: number, a1: number): string {
  const sweep = a1 - a0
  if (sweep >= 2 * Math.PI - 1e-6) {
    // Full circle: two half arcs (a single arc with equal endpoints renders nothing).
    const mid = a0 + Math.PI
    if (r0 <= 0)
      return `M${arcPoint(cx, cy, R, a0)}A${f(R)} ${f(R)} 0 1 1 ${arcPoint(cx, cy, R, mid)}A${f(R)} ${f(R)} 0 1 1 ${arcPoint(cx, cy, R, a0)}Z`
    return (
      `M${arcPoint(cx, cy, R, a0)}A${f(R)} ${f(R)} 0 1 1 ${arcPoint(cx, cy, R, mid)}A${f(R)} ${f(R)} 0 1 1 ${arcPoint(cx, cy, R, a0)}` +
      `M${arcPoint(cx, cy, r0, a0)}A${f(r0)} ${f(r0)} 0 1 0 ${arcPoint(cx, cy, r0, mid)}A${f(r0)} ${f(r0)} 0 1 0 ${arcPoint(cx, cy, r0, a0)}Z`
    )
  }
  const large = sweep > Math.PI ? 1 : 0
  const outer = `A${f(R)} ${f(R)} 0 ${large} 1 ${arcPoint(cx, cy, R, a1)}`
  if (r0 <= 0) return `M${f(cx)} ${f(cy)}L${arcPoint(cx, cy, R, a0)}${outer}Z`
  return `M${arcPoint(cx, cy, R, a0)}${outer}L${arcPoint(cx, cy, r0, a1)}A${f(r0)} ${f(r0)} 0 ${large} 0 ${arcPoint(cx, cy, r0, a0)}Z`
}

function renderPie(title: string, p: Rec, entries: Entry[]): ChartRender {
  const donut = p.variant === 'donut'
  const semi = p.appearance === 'semiCircular'
  const items = topEntries(entries, LIMITS.slices)
  const total = items.reduce((s, e) => s + e.value, 0)
  const cx = 110
  const cy = semi ? 150 : 104
  const R = semi ? 92 : 70
  const r0 = donut ? R * 0.62 : 0
  const start = semi ? Math.PI : -Math.PI / 2
  const span = semi ? Math.PI : 2 * Math.PI
  let body = ''
  if (total <= 0) {
    body += `<path d="${slicePath(cx, cy, R, r0, start, start + span)}" fill="${C.grid}" fill-rule="evenodd"/>`
  } else {
    let a = start
    items.forEach((e, i) => {
      const a1 = a + (e.value / total) * span
      body += `<path d="${slicePath(cx, cy, R, r0, a, a1)}" fill="${color(i)}" fill-rule="evenodd" stroke="${C.bg}" stroke-width="1.5" stroke-linejoin="round"/>`
      a = a1
    })
  }
  if (donut) {
    const ty = semi ? cy - 14 : cy + 2
    body += t(cx, ty, fmt(total), { anchor: 'middle', fill: C.text, size: 16, weight: 700 })
    body += t(cx, ty + 15, 'total', { anchor: 'middle', fill: C.faint })
  }
  body += entryLegend(items, total, 232, 48, W - PAD - 232)
  const variant = [donut ? 'donut' : '', semi ? 'semi' : ''].filter(Boolean).join(', ')
  const svg = shell(title, variant, body)
  const lines = [
    header(title, variant, `${entries.length} slices · total ${fmt(total)}`),
    ...entryLines(entries, 'share'),
  ]
  return { svg, lines }
}

function renderRadial(title: string, entries: Entry[]): ChartRender {
  const items = entries.slice(0, LIMITS.slices)
  const max = Math.max(0, ...items.map((e) => e.value))
  const cx = 110
  const cy = 106
  const Rmax = 74
  const Rmin = 20
  const band = (Rmax - Rmin) / items.length
  const sw = Math.max(2, Math.min(band * 0.72, 14))
  const start = -Math.PI / 2
  const span = 1.5 * Math.PI
  let body = ''
  items.forEach((e, i) => {
    const r = Rmax - band * (i + 0.5)
    const arc = (a1: number): string =>
      `M${arcPoint(cx, cy, r, start)}A${f(r)} ${f(r)} 0 ${a1 - start > Math.PI ? 1 : 0} 1 ${arcPoint(cx, cy, r, a1)}`
    const cap = ` fill="none" stroke-width="${f(sw)}" stroke-linecap="round"`
    body += `<path d="${arc(start + span)}" stroke="${C.grid}"${cap}/>`
    if (e.value > 0 && max > 0)
      body += `<path d="${arc(start + Math.max(0.02, (e.value / max) * span))}" stroke="${color(i)}"${cap}/>`
  })
  // Rings are scaled to the largest value, so a percentage here would read as
  // a share of the total. Show the values themselves.
  body += entryLegend(items, max, 232, 48, W - PAD - 232, 0, false)
  const note = moreNote([entries.length - items.length, 'items'])
  const svg = shell(title, [`rings scaled to max ${fmt(max)}`, note].filter(Boolean).join(' · '), body)
  const lines = [
    header(title, '', `${entries.length} items · max ${fmt(max)}`),
    ...entryLines(entries, 'max'),
  ]
  return { svg, lines }
}

function renderSingleStacked(title: string, entries: Entry[]): ChartRender {
  const items = topEntries(entries, LIMITS.slices)
  const total = items.reduce((s, e) => s + e.value, 0)
  const x0 = PAD + 2
  const x1 = W - PAD - 2
  const y = 34
  const h = 24
  const half = Math.ceil(items.length / 2)
  // Only as tall as the bar and its two-column legend.
  const legendY = 84
  H = legendY + 10 + 19 * half
  let segs = ''
  let x = x0
  items.forEach((e, i) => {
    const w = total > 0 ? (e.value / total) * (x1 - x0) : 0
    segs += rect(x, y, Math.max(0, w - (i < items.length - 1 ? 2 : 0)), h, color(i))
    const label = pct(e.value / total)
    if (w > len(label) * CW + 8)
      segs += t(x + w / 2 - 1, y + 16.5, label, { anchor: 'middle', fill: C.bg, weight: 700 })
    x += w
  })
  const defs = `<clipPath id="ssb"><rect x="${x0}" y="${y}" width="${f(x1 - x0)}" height="${h}" rx="6"/></clipPath>`
  let body = rect(x0, y, x1 - x0, h, C.grid, 6) + `<g clip-path="url(#ssb)">${segs}</g>`
  const colW = (x1 - x0 - 24) / 2
  body += entryLegend(items.slice(0, half), total, x0, legendY, colW)
  body += entryLegend(items.slice(half), total, x0 + colW + 24, legendY, colW, half)
  const svg = shell(title, `total ${fmt(total)}`, body, [], defs)
  const composite = items
    .map((e, i) =>
      total > 0 ? '█▓▒░'[i % 4]!.repeat(Math.max(1, Math.round((e.value / total) * 40))) : '',
    )
    .join('')
  const lines = [
    header(title, '', `${entries.length} parts · total ${fmt(total)}`),
    `  ${composite}`,
    ...entryLines(entries, 'share'),
  ]
  return { svg, lines }
}

function renderFunnel(title: string, entries: Entry[]): ChartRender {
  const items = entries.slice(0, LIMITS.slices)
  const top = Math.max(0, ...items.map((e) => e.value))
  const firstV = Math.max(0, items[0]?.value ?? 0)
  const lw = Math.min(Math.max(...items.map((e) => len(e.label))), 16) * CW + 8
  const x0 = PAD + lw
  const x1 = W - PAD - 92
  const cx = (x0 + x1) / 2
  const y0 = 35
  const rowH = (H - 12 - y0) / items.length
  const bh = Math.min(rowH * 0.74, 22)
  let body = ''
  const widths = items.map((e) => (top > 0 ? Math.max(0, e.value / top) * (x1 - x0) : 0))
  items.forEach((e, i) => {
    const cy = y0 + rowH * (i + 0.5)
    const w = Math.max(widths[i]!, 2)
    const next = widths[i + 1]
    if (next !== undefined) {
      const ya = cy + bh / 2
      const yb = cy + rowH - bh / 2
      const nw = Math.max(next, 2)
      body += `<polygon points="${f(cx - w / 2)},${f(ya)} ${f(cx + w / 2)},${f(ya)} ${f(cx + nw / 2)},${f(yb)} ${f(cx - nw / 2)},${f(yb)}" fill="${color(i)}" fill-opacity="0.14"/>`
    }
    body += rect(cx - w / 2, cy - bh / 2, w, bh, color(i), 3)
    body += t(x0 - 8, cy + 4, truncate(e.label, 16), { anchor: 'end', fill: C.muted })
    body += t(W - PAD - 54, cy + 4, fmt(e.value), { anchor: 'end', fill: C.text, weight: 600 })
    body += t(W - PAD, cy + 4, pct(firstV > 0 ? e.value / firstV : NaN), {
      anchor: 'end',
      fill: C.faint,
    })
  })
  const svg = shell(title, moreNote([entries.length - items.length, 'stages']), body)
  const rows = entryLines(entries, 'first')
  const lines = [
    header(
      title,
      '',
      `${entries.length} stages · ${pct(firstV > 0 ? entries[entries.length - 1]!.value / firstV : NaN)} overall`,
    ),
    ...rows,
  ]
  return { svg, lines }
}

/* ------------------------------------------------------------------------ */
/* Scatter                                                                   */
/* ------------------------------------------------------------------------ */

function pearson(pts: Pt[]): number {
  const n = pts.length
  if (n < 3) return NaN
  const mx = pts.reduce((s, q) => s + q.x, 0) / n
  const my = pts.reduce((s, q) => s + q.y, 0) / n
  let sxy = 0
  let sxx = 0
  let syy = 0
  for (const q of pts) {
    sxy += (q.x - mx) * (q.y - my)
    sxx += (q.x - mx) ** 2
    syy += (q.y - my) ** 2
  }
  return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : NaN
}

const BRAILLE = [
  [0x01, 0x08],
  [0x02, 0x10],
  [0x04, 0x20],
  [0x40, 0x80],
]
function brailleScatter(pts: Pt[], xs: Scale, ys: Scale, cols = 32, rows = 4): string[] {
  const cells = new Array<number>(cols * rows).fill(0)
  for (const q of pts) {
    const dx = Math.round(((q.x - xs.lo) / (xs.hi - xs.lo)) * (cols * 2 - 1))
    const dy = Math.round((1 - (q.y - ys.lo) / (ys.hi - ys.lo)) * (rows * 4 - 1))
    if (dx < 0 || dy < 0 || dx >= cols * 2 || dy >= rows * 4) continue
    cells[(dy >> 2) * cols + (dx >> 1)]! |= BRAILLE[dy & 3]![dx & 1]!
  }
  const out: string[] = []
  const yl = [fmt(ys.hi), fmt(ys.lo)]
  const yw = Math.max(len(yl[0]!), len(yl[1]!))
  for (let r = 0; r < rows; r++) {
    const lab = r === 0 ? yl[0]! : r === rows - 1 ? yl[1]! : ''
    out.push(
      `  ${padStart(lab, yw)} ┤${cells
        .slice(r * cols, (r + 1) * cols)
        .map((b) => String.fromCharCode(0x2800 + b))
        .join('')}`,
    )
  }
  out.push(`  ${' '.repeat(yw)} └${padEnd(fmt(xs.lo), cols - len(fmt(xs.hi)))}${fmt(xs.hi)}`)
  return out
}

function renderScatter(
  title: string,
  p: Rec,
  sets: ScatterSet[],
  more: number,
  dropped: number,
): ChartRender {
  const pts = sets.flatMap((s) => s.points)
  const xs = niceScale(Math.min(...pts.map((q) => q.x)), Math.max(...pts.map((q) => q.x)))
  const ys = niceScale(Math.min(...pts.map((q) => q.y)), Math.max(...pts.map((q) => q.y)))
  const fr = cartesianFrame(ys.ticks.map(fmt), p)
  fr.x1 -= 6
  const X = (v: number): number => fr.x0 + ((v - xs.lo) / (xs.hi - xs.lo)) * (fr.x1 - fr.x0)
  const Y = (v: number): number => fr.y1 - ((v - ys.lo) / (ys.hi - ys.lo)) * (fr.y1 - fr.y0)
  const zs = pts.map((q) => q.z).filter((z): z is number => z !== null)
  const zlo = Math.min(...zs)
  const zhi = Math.max(...zs)
  const radius = (z: number | null): number =>
    z === null || !zs.length || zhi === zlo ? 4 : 2.5 + Math.sqrt((z - zlo) / (zhi - zlo)) * 6
  let body = yAxis(ys, fr, Y)
  // A grid both ways, like OpenUI; x labels clear of the lowest y tick.
  for (const v of xs.ticks) {
    const x = X(v)
    body += line(x, fr.y0, x, fr.y1, v === 0 ? C.axis : C.grid)
    const s = fmt(v)
    const half = (len(s) * CW) / 2
    body += t(Math.max(x, fr.x0 - 2 + half), fr.y1 + X_LABEL_DY, s, { anchor: 'middle', fill: C.faint })
  }
  sets.forEach((s, si) => {
    const c = color(si)
    for (const q of s.points)
      body += marker(
        si,
        X(q.x),
        Y(q.y),
        radius(q.z),
        c,
        ` fill-opacity="0.7" stroke="${c}" stroke-width="0.8"`,
      )
  })
  body += axisTitles(p, fr)
  const note = moreNote([more, 'sets'], [dropped, 'points'])
  const svg = shell(
    title,
    note,
    body,
    sets.length > 1 || sets[0]!.name ? sets.map((s) => s.name) : [],
    '',
    'dot',
  )
  const nw = Math.min(Math.max(...sets.map((s) => len(s.name))), 14)
  const rows = sets.map((s) => {
    const px = s.points.map((q) => q.x)
    const py = s.points.map((q) => q.y)
    const r = pearson(s.points)
    return (
      `  ${padEnd(s.name, nw)}  n=${s.points.length}  x ${fmt(Math.min(...px))}…${fmt(Math.max(...px))}` +
      `  y ${fmt(Math.min(...py))}…${fmt(Math.max(...py))}${Number.isFinite(r) ? `  r=${r >= 0 ? '+' : ''}${r.toFixed(2)}` : ''}`
    )
  })
  const lines = [
    header(title, '', `${sets.length} sets · ${pts.length} points${note ? ` (${note})` : ''}`),
    ...rows,
    ...brailleScatter(pts, xs, ys),
  ]
  return { svg, lines }
}

/* ------------------------------------------------------------------------ */
/* Heatmap (react-ui extra)                                                  */
/* ------------------------------------------------------------------------ */

function readHeatmap(p: Rec): CatData | undefined {
  const rows = own(p, 'data')
  const catKey = typeof p.categoryKey === 'string' ? p.categoryKey : undefined
  if (Array.isArray(rows) && catKey) {
    const recs = rows
      .slice(0, MAX_SCAN)
      .map(propsOf)
      .filter((r): r is Rec => !!r)
    const cols: string[] = []
    for (const r of recs.slice(0, 50))
      for (const k of Object.keys(r))
        if (k !== catKey && !cols.includes(k) && num(r[k]) !== null) cols.push(k)
    return readCategorical(
      {
        labels: cols,
        series: recs.map((r) => ({ category: own(r, catKey), values: cols.map((k) => own(r, k)) })),
      },
      LIMITS.heatCols,
    )
  }
  return readCategorical(p, LIMITS.heatCols)
}

function renderHeatmap(title: string, cd: CatData): ChartRender {
  const rows = cd.series.slice(0, LIMITS.heatRows)
  const nCols = cd.labels.length
  const all = rows.flatMap((s) => s.values.filter((v): v is number => v !== null))
  const lo = Math.min(...all)
  const hi = Math.max(...all)
  const diverging = lo < 0 && hi > 0
  const maxAbs = Math.max(Math.abs(lo), Math.abs(hi)) || 1
  const intensity = (v: number): number =>
    diverging ? Math.abs(v) / maxAbs : hi === lo ? 1 : (v - lo) / (hi - lo)
  const lw = Math.min(Math.max(...rows.map((s) => len(s.name))), 14) * CW + 10
  const x0 = PAD + lw
  const x1 = W - PAD
  const y0 = 35
  const y1 = H - 27
  const cw = (x1 - x0) / nCols
  const ch = (y1 - y0) / rows.length
  let body = ''
  rows.forEach((s, ri) => {
    const y = y0 + ri * ch
    body += t(x0 - 6, y + ch / 2 + 4, truncate(s.name, 14), { anchor: 'end', fill: C.muted })
    s.values.forEach((v, ci) => {
      const x = x0 + ci * cw
      if (v === null) {
        body += rect(x + 1, y + 1, cw - 2, ch - 2, C.grid, 2)
        return
      }
      const k = intensity(v)
      const c = diverging && v < 0 ? PALETTE[2]! : PALETTE[0]!
      body += rect(x + 1, y + 1, cw - 2, ch - 2, c, 2, ` fill-opacity="${f(0.1 + 0.9 * k)}"`)
      if (cw >= 26 && ch >= 12)
        body += t(x + cw / 2, y + ch / 2 + 4, fmt(v), {
          anchor: 'middle',
          fill: k > 0.55 ? C.bg : C.text,
          size: 10,
        })
    })
  })
  body += xCategoryLabels(
    cd.labels,
    cd.labels.map((_, i) => x0 + cw * (i + 0.5)),
    { x0, x1, y0, y1 },
  )
  const note = moreNote([cd.series.length - rows.length + cd.moreSeries, 'rows'], [cd.moreCats, 'cols'])
  const svg = shell(title, [diverging ? 'diverging' : '', note].filter(Boolean).join(' · '), body)
  // Two chars per cell: shade by intensity (never blank for a real value); negatives get a "-" prefix.
  const shade = (v: Num): string => {
    if (v === null) return '··'
    const ch = '░▒▓█'[Math.min(3, Math.floor(intensity(v) * 4))]!
    return diverging && v < 0 ? '-' + ch : ch + ch
  }
  const nw = Math.min(Math.max(...rows.map((s) => len(s.name))), 14)
  const lines = [
    header(title, '', `${rows.length}×${nCols} · ${fmt(lo)} … ${fmt(hi)}`),
    ...capLines(
      rows.map((s) => {
        const fin = s.values.filter((v): v is number => v !== null)
        return `  ${padEnd(truncate(s.name, nw), nw)}  ${s.values.map(shade).join('')}  max ${fmt(Math.max(...fin))}`
      }),
      'rows',
    ),
  ]
  return { svg, lines }
}

/* ------------------------------------------------------------------------ */
/* Mini charts (react-ui extras)                                             */
/* ------------------------------------------------------------------------ */

function readMini(p: Rec): CatData | undefined {
  const data = own(p, 'data')
  if (!Array.isArray(data)) return readCategorical(p)
  const labels: unknown[] = []
  const values: Num[] = []
  for (const it of data.slice(0, MAX_SCAN)) {
    const r = propsOf(it)
    labels.push(r ? own(r, 'label') : undefined)
    values.push(numIn(it))
  }
  return readCategorical({ labels, series: [{ category: '', values }] })
}

/* ------------------------------------------------------------------------ */
/* Entry point                                                               */
/* ------------------------------------------------------------------------ */

const POSITIONAL: Record<string, string[]> = {
  BarChart: ['labels', 'series', 'variant', 'xLabel', 'yLabel', 'height'],
  LineChart: ['labels', 'series', 'variant', 'xLabel', 'yLabel', 'height'],
  AreaChart: ['labels', 'series', 'variant', 'xLabel', 'yLabel', 'height'],
  HorizontalBarChart: ['labels', 'series', 'variant', 'xLabel', 'yLabel'],
  RadarChart: ['labels', 'series'],
  PieChart: ['labels', 'values', 'variant', 'appearance'],
  RadialChart: ['labels', 'values'],
  SingleStackedBarChart: ['labels', 'values'],
  ScatterChart: ['datasets', 'xLabel', 'yLabel'],
  FunnelChart: ['labels', 'values'],
  HeatmapChart: ['labels', 'series'],
  MiniLineChart: ['data'],
  MiniAreaChart: ['data'],
  MiniBarChart: ['data'],
}

const CANON = new Map<string, ChartType>()
for (const name of CHART_TYPES) {
  const k = name.toLowerCase()
  CANON.set(k, name)
  CANON.set(k.replace(/chart$/, ''), name)
}

function canonical(type: unknown): ChartType | undefined {
  if (typeof type !== 'string' || type.length > 64) return undefined
  return CANON.get(type.replace(/[^a-z0-9]/gi, '').toLowerCase())
}

const pick = <T extends string>(v: unknown, allowed: readonly T[], dflt: T): T =>
  typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : dflt

/**
 * Drawing height for a `height` prop in CSS pixels. OpenUI draws charts across
 * a chat column; the card scales this 480-wide drawing to its own column,
 * about 640 pixels, so the prop keeps its proportions.
 */
function heightFor(v: unknown): number {
  const h = num(v)
  return h === null || h <= 0 ? CHART_HEIGHT : Math.round(clamp(h * 0.75, 130, 320))
}

function render(type: ChartType, p: Rec): ChartRender | undefined {
  switch (type) {
    case 'BarChart':
    case 'LineChart':
    case 'AreaChart': {
      const cd = readCategorical(p)
      if (!cd) return undefined
      H = heightFor(own(p, 'height'))
      if (type === 'BarChart')
        return renderCartesian(type, 'bar', p, cd, pick(p.variant, ['grouped', 'stacked'], 'grouped'))
      // OpenUI draws natural curves unless asked otherwise.
      const v = pick(p.variant, ['linear', 'natural', 'step'], 'natural')
      return renderCartesian(type, type === 'LineChart' ? 'line' : 'area', p, cd, v)
    }
    case 'HorizontalBarChart': {
      const cd = readCategorical(p)
      return cd && renderHBar(type, p, cd, pick(p.variant, ['grouped', 'stacked'], 'grouped'))
    }
    case 'RadarChart': {
      const cd = readCategorical(p, LIMITS.radarAxes)
      return cd && renderRadar(type, p, cd)
    }
    case 'PieChart':
    case 'RadialChart':
    case 'SingleStackedBarChart':
    case 'FunnelChart': {
      const entries = readEntries(p)
      if (!entries.length) return undefined
      if (type === 'PieChart') return renderPie(type, p, entries)
      if (type === 'RadialChart') return renderRadial(type, entries)
      if (type === 'FunnelChart') return renderFunnel(type, entries)
      return renderSingleStacked(type, entries)
    }
    case 'ScatterChart': {
      const { sets, more, dropped } = readScatter(p)
      return sets.length ? renderScatter(type, p, sets, more, dropped) : undefined
    }
    case 'HeatmapChart': {
      const cd = readHeatmap(p)
      return cd && renderHeatmap(type, cd)
    }
    case 'MiniLineChart':
    case 'MiniAreaChart':
    case 'MiniBarChart': {
      const cd = readMini(p)
      if (!cd) return undefined
      const kind = type === 'MiniBarChart' ? 'bar' : type === 'MiniAreaChart' ? 'area' : 'line'
      const v = kind === 'bar' ? 'grouped' : pick(p.variant, ['linear', 'natural', 'step'], 'linear')
      const out = renderCartesian(type, kind, p, cd, v, 'linear')
      out.lines[0] = header(type, '', `${cd.labels.length} points`)
      return out
    }
  }
}

/**
 * Render an OpenUI chart component for the console.
 *
 * @param type  Component name (`"BarChart"`, case/format-insensitive, `"bar"` also works).
 * @param props Props record, an ElementNode `{typeName, props}`, or positional args array.
 * @returns `{svg, lines}`, or `undefined` for unknown types / no drawable data yet.
 */
export function chart(
  type: string,
  props: Record<string, any>,
  /** Draw wider than usual to fill a column. Only charts drawn along an axis stretch. */
  width?: number,
): ChartRender | undefined {
  try {
    let ct = canonical(type)
    let p: Rec = {}
    const raw: unknown = props
    if (isRec(raw) && typeof raw.typeName === 'string' && isRec(raw.props)) {
      ct = ct ?? canonical(raw.typeName)
      p = raw.props
    } else if (isRec(raw)) p = raw
    if (!ct) return undefined
    if (Array.isArray(raw)) {
      const keys = POSITIONAL[ct] ?? []
      p = Object.fromEntries(keys.map((k, i) => [k, raw[i]]))
    }
    if (width && STRETCH.has(ct)) W = Math.round(clamp(width, CHART_WIDTH, CHART_WIDTH * 2.5))
    const out = render(ct, p)
    if (!out || out.svg.length > MAX_SVG) return undefined
    return out
  } catch {
    return undefined
  } finally {
    H = CHART_HEIGHT
    W = CHART_WIDTH
  }
}

/** Charts whose drawing spreads along an axis, so a wider one reads as well. */
const STRETCH = new Set<string>([
  'BarChart',
  'LineChart',
  'AreaChart',
  'HorizontalBarChart',
  'ScatterChart',
])

/** Whether `chart()` can draw this type wider than usual. */
export function stretches(type: string): boolean {
  const ct = canonical(type)
  return !!ct && STRETCH.has(ct)
}

/** The size a chart's SVG is drawn at, read from its root element. */
export function chartSize(svg: string): { width: number; height: number } {
  const m = /^<svg\b[^>]*?\swidth="(\d+(?:\.\d+)?)"\s+height="(\d+(?:\.\d+)?)"/.exec(svg)
  const width = m ? Number(m[1]) : CHART_WIDTH
  const height = m ? Number(m[2]) : CHART_HEIGHT
  return width > 0 && height > 0 ? { width, height } : { width: CHART_WIDTH, height: CHART_HEIGHT }
}

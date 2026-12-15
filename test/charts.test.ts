import { describe, expect, it } from 'vitest'
import {
  chart,
  chartSize,
  CHART_TYPES,
  fmt,
  sparkline,
  stretches,
  svgDataUrl,
  type ChartRender,
} from '../src/charts'

const node = (typeName: string, props: Record<string, unknown>) => ({
  type: 'element',
  typeName,
  props,
  partial: false,
})

const ALLOWED_TAGS = new Set([
  'svg',
  'defs',
  'linearGradient',
  'stop',
  'clipPath',
  'g',
  'rect',
  'line',
  'circle',
  'path',
  'polygon',
  'pattern',
  'text',
])

/** Minimal well-formedness + safety check of the generated SVG. */
function assertSafeSvg(svg: string): void {
  const size =
    /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="480" height="(\d+)" viewBox="0 0 480 (\d+)"/.exec(
      svg,
    )
  expect(size, svg.slice(0, 120)).not.toBeNull()
  expect(size![1]).toBe(size![2])
  expect(Number(size![1])).toBeGreaterThanOrEqual(110)
  expect(Number(size![1])).toBeLessThanOrEqual(320)
  expect(svg.endsWith('</svg>')).toBe(true)
  expect(svg.length).toBeLessThan(64 * 1024)
  const stack: string[] = []
  for (const m of svg.matchAll(
    /<(\/?)([A-Za-z]+)((?:\s+[A-Za-z][A-Za-z0-9:-]*="[^"<>]*")*)\s*(\/?)>/g,
  )) {
    const [, close, tag, , self] = m
    expect(ALLOWED_TAGS.has(tag!), `tag ${tag}`).toBe(true)
    if (close) expect(stack.pop()).toBe(tag)
    else if (!self) stack.push(tag!)
  }
  expect(stack).toEqual([])
  // Every '<' must start a recognised tag (i.e. no raw markup leaked through text).
  const tagCount = [...svg.matchAll(/<\/?[A-Za-z]+(?:\s+[A-Za-z][A-Za-z0-9:-]*="[^"<>]*")*\s*\/?>/g)]
    .length
  expect((svg.match(/</g) ?? []).length).toBe(tagCount)
  expect(svg).not.toMatch(/on[a-z]+=|javascript:|href|<script|<foreignObject|@import/i)
  for (const u of svg.matchAll(/url\(([^)]*)\)/g)) expect(u[1]).toMatch(/^#[a-z0-9]+$/)
  expect(svg).not.toMatch(/NaN|Infinity|undefined/)
}

function ok(r: ChartRender | undefined): ChartRender {
  expect(r).toBeDefined()
  assertSafeSvg(r!.svg)
  expect(r!.lines.length).toBeGreaterThan(1)
  expect(r!.lines.length).toBeLessThanOrEqual(32)
  for (const l of r!.lines) {
    expect(typeof l).toBe('string')
    expect(l).not.toMatch(/[\u0000-\u001f\u007f]|NaN|undefined/)
  }
  return r!
}

const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun']
const series = [
  { category: 'Revenue', values: [120, 150, 170, 140, 190, 210] },
  { category: 'Costs', values: [80, 90, 110, 95, 100, 120] },
]

/** One sample per chat chart type, in the shape the chat library produces. */
const SAMPLES: Record<string, Record<string, unknown>> = {
  BarChart: { labels: months, series, variant: 'grouped', xLabel: 'Month', yLabel: 'USD' },
  LineChart: { labels: months, series, variant: 'natural' },
  AreaChart: { labels: months, series, variant: 'step' },
  RadarChart: {
    labels: ['Speed', 'Power', 'Range', 'Comfort', 'Price'],
    series: [{ category: 'A', values: [4, 3, 5, 2, 4] }],
  },
  HorizontalBarChart: {
    labels: ['Engineering', 'Sales', 'Support'],
    series: [{ category: 'Headcount', values: [42, 18, 9] }],
  },
  PieChart: { labels: ['Chrome', 'Safari', 'Firefox'], values: [64, 20, 16], variant: 'donut' },
  RadialChart: { labels: ['CPU', 'RAM', 'Disk'], values: [72, 45, 90] },
  SingleStackedBarChart: { labels: ['Done', 'Doing', 'Todo'], values: [12, 5, 8] },
  ScatterChart: {
    datasets: [
      {
        name: 'Cohort A',
        points: [
          { x: 1, y: 2 },
          { x: 2, y: 4.1 },
          { x: 3, y: 5.9 },
          { x: 4, y: 8.2 },
        ],
      },
      {
        name: 'Cohort B',
        points: [
          { x: 1, y: 7, z: 3 },
          { x: 3, y: 3, z: 9 },
        ],
      },
    ],
    xLabel: 'Age',
    yLabel: 'Score',
  },
}

describe('chat chart types', () => {
  it('covers all 9 chart types from the chat library', () => {
    expect(Object.keys(SAMPLES)).toHaveLength(9)
    for (const t of Object.keys(SAMPLES)) expect(CHART_TYPES).toContain(t)
  })

  for (const [type, props] of Object.entries(SAMPLES)) {
    it(`${type}: plain record`, () => {
      const r = ok(chart(type, props))
      // The drawing has no caption; plain text still names the component.
      expect(r.svg).not.toContain(`>${type}</text>`)
      expect(r.lines[0]).toContain(type)
    })

    it(`${type}: ElementNode tree with nested nodes`, () => {
      const nested: Record<string, unknown> = { ...props }
      if (Array.isArray(props.series))
        nested.series = (props.series as object[]).map((s) =>
          node('Series', s as Record<string, unknown>),
        )
      if (Array.isArray(props.datasets))
        nested.datasets = (props.datasets as { name: string; points: object[] }[]).map((d) =>
          node('ScatterSeries', {
            name: d.name,
            points: d.points.map((p) => node('Point', p as Record<string, unknown>)),
          }),
        )
      const plain = chart(type, props)!
      expect(chart(type, nested)).toEqual(plain)
      expect(chart(type, node(type, nested))).toEqual(plain)
      expect(chart('', node(type, nested))).toEqual(plain)
    })
  }

  it('is deterministic', () => {
    for (const [type, props] of Object.entries(SAMPLES))
      expect(chart(type, props)).toEqual(chart(type, props))
  })
})

describe('content', () => {
  it('bar chart lists every label and value in the text fallback', () => {
    const r = ok(
      chart('BarChart', {
        labels: ['North', 'South'],
        series: [{ category: 'Units', values: [1200, 300] }],
      }),
    )
    const text = r.lines.join('\n')
    expect(text).toMatch(/North\s+█+.*1\.2k/)
    expect(text).toMatch(/South\s+█+.*300/)
    expect(r.svg).toContain('>1.2k</text>')
  })

  it('line chart produces sparklines, ranges and change', () => {
    const r = ok(chart('LineChart', SAMPLES.LineChart!))
    expect(
      r.lines.some((l) => /Revenue\s+[▁▂▃▄▅▆▇█]{6}\s+120 … 210\s+last 210\s+▲ \+75\.0%/.test(l)),
    ).toBe(true)
    expect(r.lines.at(-1)).toContain('Jan → Jun')
    expect(r.svg).toContain('>Revenue</text>')
    expect(r.svg).toContain('>Costs</text>')
  })

  it('area chart uses gradients for fills', () => {
    const r = ok(chart('AreaChart', SAMPLES.AreaChart!))
    expect(r.svg).toContain('fill="url(#g0)"')
    expect(r.svg).toContain('fill="url(#g1)"')
  })

  it('pie chart reports shares and donut total', () => {
    const r = ok(chart('PieChart', SAMPLES.PieChart!))
    expect(r.svg).toContain('>100</text>')
    expect(r.lines.join('\n')).toMatch(/Chrome\s+█+[▉-▏]?\s+64\s+64\.0%/)
    const semi = ok(
      chart('PieChart', { ...SAMPLES.PieChart, appearance: 'semiCircular', variant: 'pie' }),
    )
    expect(semi.lines[0]).toContain('(semi)')
  })

  it('single stacked bar shows a composite unicode bar', () => {
    const r = ok(chart('SingleStackedBarChart', SAMPLES.SingleStackedBarChart!))
    expect(r.lines[1]).toMatch(/^ {2}█+▓+▒+$/)
    expect(r.svg).toContain('clip-path="url(#ssb)"')
  })

  it('scatter reports correlation and a braille plot', () => {
    const r = ok(chart('ScatterChart', SAMPLES.ScatterChart!))
    expect(r.lines.join('\n')).toMatch(/Cohort A\s+n=4.*r=\+1\.00/)
    expect(r.lines.some((l) => /[⠁-⣿]/.test(l))).toBe(true)
    expect(r.svg).toContain('>Age</text>')
    expect(r.svg).toContain('>Score</text>')
  })

  it('stacked bars report a per-label sum', () => {
    const r = ok(chart('BarChart', { ...SAMPLES.BarChart, variant: 'stacked' }))
    expect(r.lines.join('\n')).toContain('Σ 200')
  })
})

/** Baseline y of the first text element with exactly this content. */
const textY = (svg: string, content: string): number => {
  const m = new RegExp(`<text x="[^"]+" y="([^"]+)"[^>]*>${content}</text>`).exec(svg)
  expect(m, content).not.toBeNull()
  return Number(m![1])
}
const paths = (svg: string) => [...svg.matchAll(/<path d="([^"]+)"([^>]*)\/>/g)]

describe('OpenUI defaults and legibility', () => {
  const four = [
    { category: 'A', values: [10, 10, 10] },
    { category: 'B', values: [10, 10, 10] },
    { category: 'C', values: [5, 5, 5] },
    { category: 'D', values: [5, 5, 5] },
  ]

  it('stacks areas on running totals and fills only between neighbouring lines', () => {
    const labels = ['x', 'y', 'z']
    const r = ok(chart('AreaChart', { labels, series: four.slice(0, 2) }))
    // Stacked: the axis reaches the total (20), not the largest single value (10).
    expect(r.svg).toContain('>20</text>')
    expect(r.svg).toContain('>stacked</text>')
    // The upper fill closes along the lower series' line rather than the baseline.
    const fills = paths(r.svg).filter(([, , rest]) => rest.includes('url(#g'))
    expect(fills).toHaveLength(2)
    const ys = (d: string) => [...d.matchAll(/[ML]?([\d.]+) ([\d.]+)/g)].map((m) => Number(m[2]))
    const lowerTop = Math.min(...ys(fills[0]![1]!))
    expect(Math.max(...ys(fills[1]![1]!))).toBeCloseTo(lowerTop, 0)
    expect(r.lines.join('\n')).toContain('Σ total')
    // One series is a plain area.
    expect(ok(chart('AreaChart', { labels, series: four.slice(0, 1) })).svg).not.toContain('>stacked<')
  })

  it('draws natural curves by default, straight lines when asked', () => {
    const props = { labels: months, series }
    for (const type of ['LineChart', 'AreaChart']) {
      const natural = paths(ok(chart(type, props)).svg).filter(([, , rest]) => rest.includes('stroke='))
      expect(natural.length).toBeGreaterThan(0)
      for (const [, d] of natural) expect(d).toContain('C')
      const linear = ok(chart(type, { ...props, variant: 'linear' }))
      for (const [, d] of paths(linear.svg)) expect(d).not.toContain('C')
      expect(linear.svg).toMatch(/[> ]linear<\/text>/)
    }
  })

  it('starts line charts at zero, like every other value axis', () => {
    const r = ok(
      chart('LineChart', {
        labels: months,
        series: [{ category: 'v', values: [100, 110, 105, 120, 118, 125] }],
      }),
    )
    expect(r.svg).toMatch(/text-anchor="end" fill="#bdbdbd">0<\/text>/)
  })

  it('keeps the first x label clear of the lowest y tick', () => {
    for (const type of ['LineChart', 'BarChart', 'AreaChart']) {
      for (const xLabel of [undefined, 'Month']) {
        const r = ok(chart(type, { labels: months, series, xLabel }))
        expect(textY(r.svg, 'Jan') - textY(r.svg, '0')).toBeGreaterThanOrEqual(12)
        if (xLabel) expect(textY(r.svg, 'Month') - textY(r.svg, 'Jan')).toBeGreaterThanOrEqual(12)
        expect(textY(r.svg, 'Jan')).toBeLessThanOrEqual(chartSize(r.svg).height - 6)
      }
    }
    const s = ok(chart('ScatterChart', SAMPLES.ScatterChart!)).svg
    const lowestY = Math.max(
      ...[...s.matchAll(/y="([\d.]+)" text-anchor="end"/g)].map((m) => Number(m[1])),
    )
    const xTicks = [...s.matchAll(/y="([\d.]+)" text-anchor="middle" fill="#bdbdbd">[\d.]+</g)]
    expect(Number(xTicks[0]![1]) - lowestY).toBeGreaterThanOrEqual(12)
  })

  it('draws scatter points at radius 4 on a grid both ways', () => {
    const s = ok(chart('ScatterChart', SAMPLES.ScatterChart!)).svg
    expect(s).toContain('r="4"')
    const vertical = [...s.matchAll(/<line x1="([\d.]+)" y1="[\d.]+" x2="([\d.]+)"/g)].filter(
      (m) => m[1] === m[2],
    )
    expect(vertical.length).toBeGreaterThanOrEqual(3)
  })

  it('honours the height prop of bar, line and area charts', () => {
    for (const type of ['BarChart', 'LineChart', 'AreaChart']) {
      expect(chartSize(ok(chart(type, { labels: months, series })).svg).height).toBe(190)
      const tall = ok(chart(type, { labels: months, series, height: 400 }))
      expect(chartSize(tall.svg)).toEqual({ width: 480, height: 300 })
      expect(chartSize(ok(chart(type, { labels: months, series, height: 40 })).svg).height).toBe(130)
    }
    expect(
      chartSize(chart('BarChart', [months, series, 'grouped', '', '', 300] as never)!.svg).height,
    ).toBe(225)
    // Other charts are unaffected by a previous call.
    expect(chartSize(ok(chart('PieChart', SAMPLES.PieChart!)).svg).height).toBe(190)
    expect(chartSize('<svg/>')).toEqual({ width: 480, height: 190 })
  })

  it('draws a larger radar outline without value labels on its spokes', () => {
    const r = ok(chart('RadarChart', SAMPLES.RadarChart!))
    expect(chartSize(r.svg).height).toBe(230)
    expect(r.svg).toMatch(/<polygon points="[^"]+" fill="none" stroke="#f6f6f6" stroke-width="2"/)
    // The first spoke (x = 240) carries points only; ring values sit to its left.
    expect(r.svg).not.toMatch(/<text x="24\d(\.\d)?"[^>]*fill="#bdbdbd"/)
    // The top point of a value at the scale's maximum is 80 from the centre.
    expect(r.svg).toMatch(/<polygon points="240,46 /)
    expect(ok(chart('RadarChart', { ...SAMPLES.RadarChart, variant: 'area' })).svg).toContain(
      'fill-opacity',
    )
  })

  it('tells series apart without colour from the third on', () => {
    const labels = ['x', 'y', 'z']
    const line = ok(chart('LineChart', { labels, series: four })).svg
    // Two dashed lines and their two legend swatches.
    expect(line.match(/stroke-dasharray/g)?.length).toBe(4)
    expect(line).toContain('<polygon') // triangle markers for the fourth series
    // Legend swatches are a line with a marker, not a 3px dot.
    expect(line).not.toMatch(/<circle cx="[^"]+" cy="15" r="3"/)
    const bar = ok(chart('BarChart', { labels, series: four, variant: 'stacked' })).svg
    expect(bar).toContain('<pattern id="h2"')
    expect(bar).toContain('fill="url(#h3)"')
    expect(bar).toMatch(/<rect x="[^"]+" y="11.5" width="9" height="9" rx="2" fill="url\(#h2\)"/)
    const scatter = ok(
      chart('ScatterChart', {
        datasets: ['a', 'b', 'c'].map((name, i) => ({ name, points: [{ x: i, y: i }] })),
      }),
    ).svg
    expect(scatter).toMatch(/<rect [^>]*fill-opacity="0\.7"/) // square points for the third set
  })

  it('labels radial values as values, not shares of a total', () => {
    const r = ok(chart('RadialChart', SAMPLES.RadialChart!))
    expect(r.svg).not.toMatch(/%<\/text>/)
    expect(r.svg).toContain('>72</text>')
    expect(r.svg).toContain('max 90')
    expect(r.lines.join('\n')).toContain('of max')
  })

  it('draws a single stacked bar only as tall as its legend needs', () => {
    const r = ok(chart('SingleStackedBarChart', SAMPLES.SingleStackedBarChart!))
    expect(chartSize(r.svg).height).toBeLessThan(140)
  })
})

describe('robustness', () => {
  it('handles negative and mixed-sign multi-series data', () => {
    const props = {
      labels: ['Q1', 'Q2', 'Q3', 'Q4'],
      series: [
        { category: 'Profit', values: [-40, 25, -10, 60] },
        { category: 'Cash', values: [10, -5, 30, -20] },
      ],
    }
    for (const type of ['BarChart', 'LineChart', 'AreaChart', 'HorizontalBarChart', 'RadarChart']) {
      const r = ok(chart(type, props))
      expect(r.svg).toMatch(/>-\d+<\/text>/) // negative axis tick
    }
    for (const variant of ['stacked', 'grouped']) ok(chart('BarChart', { ...props, variant }))
    const bar = ok(chart('BarChart', props))
    expect(bar.lines.join('\n')).toMatch(/Q1\s+Profit\s+░+\s+-40/)
  })

  it('parses numeric strings and skips junk from streaming', () => {
    const r = ok(
      chart('BarChart', {
        labels: ['a', 2, null, { evil: 1 }],
        series: [{ category: 's', values: ['1,200', '$5', null, '12abc', NaN, Infinity, { value: 7 }] }],
      }),
    )
    expect(r.lines.join('\n')).toContain('1.2k')
    expect(r.lines.join('\n')).toContain(' 5')
    expect(r.lines.join('\n')).toContain(' 7')
  })

  it('returns undefined when nothing is drawable yet', () => {
    expect(chart('BarChart', {})).toBeUndefined()
    expect(chart('BarChart', { labels: ['a', 'b'] })).toBeUndefined()
    expect(chart('BarChart', { labels: ['a'], series: [{ category: 'x', values: [] }] })).toBeUndefined()
    expect(chart('LineChart', { labels: 'Ja', series: '{' })).toBeUndefined()
    expect(chart('PieChart', { labels: ['a'], values: [null, 'x'] })).toBeUndefined()
    expect(chart('ScatterChart', { datasets: [{ name: 'a', points: [{ x: 1 }] }] })).toBeUndefined()
    expect(chart('PieChart', null as never)).toBeUndefined()
    expect(chart('PieChart', 42 as never)).toBeUndefined()
    expect(chart('Table', { labels: ['a'], values: [1] })).toBeUndefined()
    expect(chart(undefined as never, {})).toBeUndefined()
  })

  it('renders partially streamed series (values shorter than labels)', () => {
    const r = ok(
      chart('LineChart', {
        labels: months,
        series: [{ category: 's', values: [1, 2] }, { category: 't' }],
      }),
    )
    expect(r.lines[0]).toContain('1 series × 6 labels')
  })

  it('handles degenerate values (single point, constants, zeros, huge, tiny)', () => {
    ok(chart('LineChart', { labels: ['x'], series: [{ category: 's', values: [5] }] }))
    ok(chart('BarChart', { labels: ['a', 'b'], series: [{ category: 's', values: [0, 0] }] }))
    ok(chart('AreaChart', { labels: ['a', 'b'], series: [{ category: 's', values: [3, 3] }] }))
    ok(chart('BarChart', { labels: ['a', 'b'], series: [{ category: 's', values: [1e300, -1e300] }] }))
    ok(chart('LineChart', { labels: ['a', 'b'], series: [{ category: 's', values: [1e-9, 2e-9] }] }))
    ok(chart('PieChart', { labels: ['a', 'b'], values: [0, -3] }))
    ok(chart('PieChart', { labels: ['only'], values: [5] }))
    ok(chart('RadialChart', { labels: ['a'], values: [-1] }))
    ok(chart('RadarChart', { labels: ['a', 'b'], series: [{ category: 's', values: [1, 2] }] }))
    ok(chart('ScatterChart', { datasets: [{ name: 'a', points: [{ x: 1, y: 1 }] }] }))
  })

  it('escapes and sanitises untrusted labels', () => {
    const evil = `<script>alert(1)</script>"><img src=x onerror=alert(1)>\u202e\u0000&amp;`
    const props = {
      labels: [evil, 'ok'],
      values: [1, 2],
      series: [{ category: evil, values: [1, 2] }],
      datasets: [{ name: evil, points: [{ x: 1, y: 2 }] }],
      xLabel: evil,
      yLabel: evil,
      customPalette: ['url(javascript:alert(1))'],
      variant: `"><script>`,
    }
    for (const type of CHART_TYPES) {
      const r = chart(type, props)
      if (!r) continue
      assertSafeSvg(r.svg)
      expect(r.svg).not.toContain('<script')
      expect(r.svg).not.toContain('<img')
      for (const l of r.lines) expect(l).not.toMatch(/[\u0000\u202e]/)
    }
  })

  it('caps output size for huge inputs', () => {
    const N = 20000
    const labels = Array.from({ length: N }, (_, i) => `label-${i}-${'x'.repeat(50)}`)
    const values = Array.from({ length: N }, (_, i) => Math.sin(i) * 100)
    const many = Array.from({ length: 30 }, (_, s) => ({ category: `S${s}`, values }))
    for (const type of CHART_TYPES) {
      const props = {
        labels,
        values,
        series: many,
        data: values,
        datasets: many.map((s) => ({ name: s.category, points: values.map((y, x) => ({ x, y })) })),
      }
      const r = ok(chart(type, props))
      expect(r.lines.length).toBeLessThanOrEqual(30)
      for (const l of r.lines) expect(l.length).toBeLessThan(400)
    }
  })

  it('accepts positional argument arrays and loose type names', () => {
    const a = chart('BarChart', [months, series, 'stacked'] as never)
    const b = chart('bar', { labels: months, series, variant: 'stacked' })
    const c = chart('bar-chart', { labels: months, series, variant: 'stacked' })
    expect(a).toEqual(b)
    expect(b).toEqual(c)
    ok(
      chart('pie', [
        [
          { category: 'a', value: 2 },
          { category: 'b', value: 3 },
        ],
      ] as never),
    )
  })

  it('accepts Slice nodes for 1-D charts', () => {
    const slices = [
      node('Slice', { category: 'A', value: 3 }),
      node('Slice', { category: 'B', value: 1 }),
    ]
    const r = ok(chart('PieChart', { labels: slices }))
    expect(r.lines.join('\n')).toMatch(/A\s+█+\s+3\s+75\.0%/)
  })

  it('buckets extra pie slices into Other', () => {
    const labels = Array.from({ length: 20 }, (_, i) => `s${i}`)
    const r = ok(chart('PieChart', { labels, values: labels.map((_, i) => i + 1) }))
    expect(r.svg).toContain('>Other</text>')
  })
})

describe('react-ui extra charts', () => {
  it('FunnelChart (labels/values and row data)', () => {
    const r = ok(chart('FunnelChart', { labels: ['Visit', 'Signup', 'Paid'], values: [1000, 300, 45] }))
    expect(r.lines[0]).toContain('4.5% overall')
    const rows = [
      { stage: 'Visit', n: 10 },
      { stage: 'Paid', n: 2 },
    ]
    ok(chart('FunnelChart', { data: rows, categoryKey: 'stage', dataKey: 'n' }))
    ok(chart('FunnelChart', { labels: ['a', 'b'], values: [0, 5] })) // zero first stage
  })

  it('HeatmapChart (row data and labels/series)', () => {
    const r = ok(
      chart('HeatmapChart', {
        data: [
          { day: 'Mon', am: 3, pm: -2 },
          { day: 'Tue', am: 5, pm: 1 },
        ],
        categoryKey: 'day',
      }),
    )
    expect(r.svg).toContain('>Mon</text>')
    expect(r.lines[0]).toContain('2×2')
    ok(chart('HeatmapChart', { labels: ['a', 'b'], series: [{ category: 'r', values: [1, 2] }] }))
  })

  it('Mini charts accept number[] and {value,label}[]', () => {
    for (const t of ['MiniLineChart', 'MiniAreaChart', 'MiniBarChart']) {
      ok(chart(t, { data: [3, 1, null, 4, 1, 5] }))
      ok(
        chart(t, {
          data: [
            { value: 1, label: 'a' },
            { value: 2, label: 'b' },
          ],
        }),
      )
    }
  })
})

describe('helpers', () => {
  it('fmt', () => {
    expect([0, 5, 12.345, 999, 1234, -2500000, 0.0042, 3e9].map(fmt)).toEqual([
      '0',
      '5',
      '12.3',
      '999',
      '1.2k',
      '-2.5M',
      '0.0042',
      '3B',
    ])
  })
  it('sparkline', () => {
    expect(sparkline([0, 1, 2, 3, 4, 5, 6, 7])).toBe('▁▂▃▄▅▆▇█')
    expect(sparkline([1, null, 1])).toBe('▄ ▄')
    expect(
      sparkline(
        Array.from({ length: 500 }, (_, i) => i),
        10,
      ),
    ).toHaveLength(10)
  })
  it('svgDataUrl', () => {
    const url = svgDataUrl(chart('PieChart', SAMPLES.PieChart!)!.svg)
    expect(url.startsWith('data:image/svg+xml;base64,PHN2Zy')).toBe(true)
    expect(url).not.toMatch(/["\s]/)
  })
})

describe('wider drawings', () => {
  const labels = ['Burj Khalifa', 'Merdeka 118', 'Shanghai Tower']
  const series = [{ category: 'Height', values: [828, 679, 632] }]
  it('draws axis charts wider on request, with room for longer labels', () => {
    const usual = chart('HorizontalBarChart', { labels: labels.map((l) => l + ' Complex'), series })!
    const wide = chart(
      'HorizontalBarChart',
      { labels: labels.map((l) => l + ' Complex'), series },
      1000,
    )!
    expect(chartSize(usual.svg)).toEqual({ width: 480, height: chartSize(usual.svg).height })
    expect(chartSize(wide.svg).width).toBe(1000)
    expect(usual.svg).not.toContain('Burj Khalifa Complex')
    expect(wide.svg).toContain('Burj Khalifa Complex')
    // The next chart is back to the usual width.
    expect(chartSize(chart('BarChart', { labels, series })!.svg).width).toBe(480)
  })
  it('keeps round charts at their own proportions', () => {
    const pie = chart('PieChart', SAMPLES.PieChart!, 1000)
    expect(pie && chartSize(pie.svg).width).toBe(480)
    expect(stretches('PieChart')).toBe(false)
    expect(stretches('LineChart')).toBe(true)
  })
})

describe('axis titles', () => {
  const labels = ['horizon', 'llmfit', 'codex']
  const series = [{ category: 'Stars Gained', values: [85, 547, 263] }]
  // The side title is the one drawn turned on its side.
  const side = (svg: string, text: string) =>
    [...svg.matchAll(new RegExp(`<text[^>]*>${text}</text>`, 'g'))].some((m) => m[0].includes('rotate'))
  it('puts a title naming the series on the value axis, whichever prop holds it', () => {
    const right = chart('HorizontalBarChart', {
      labels,
      series,
      xLabel: 'Stars Gained',
      yLabel: 'Repo',
    })!
    const swapped = chart('HorizontalBarChart', {
      labels,
      series,
      xLabel: 'Repo',
      yLabel: 'Stars Gained',
    })!
    // Horizontal bars measure along the bottom, so the categories are titled at the side.
    for (const { svg } of [right, swapped]) {
      expect(side(svg, 'Repo')).toBe(true)
      expect(side(svg, 'Stars Gained')).toBe(false)
    }
    // Vertical bars measure up the side.
    const bars = chart('BarChart', { labels, series, xLabel: 'Stars Gained', yLabel: 'Repo' })!.svg
    expect(side(bars, 'Stars Gained')).toBe(true)
    expect(side(bars, 'Repo')).toBe(false)
  })
})

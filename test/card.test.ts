import { afterEach, expect, it, vi } from 'vitest'
import { card, type CardScreen } from '../src/card'
import { registerFormatter, type JsonML } from '../src/formatters'

afterEach(() => vi.unstubAllGlobals())

type Formatter = { header(object: object): JsonML | null }
function draw(change: Partial<CardScreen>) {
  const registry: Formatter[] = []
  vi.stubGlobal('devtoolsFormatters', registry)
  registerFormatter()
  const screen: CardScreen = {
    frame: {
      blocks: [{ kind: 'text', tone: 'heading', text: 'Answer' }],
      controls: [],
      streaming: false,
      loading: false,
    },
    active: true,
    prompt: 'Show me a site traffic dashboard',
    input: '',
    cursor: 0,
    focus: -1,
    choice: 0,
    status: '',
    previousPrompt: '',
    sourceView: false,
    page: 0,
    mode: 'standard',
    landscape: true,
    hasHistory: true,
    hasSource: true,
    home: false,
    maxWidth: 1200,
    ...change,
  }
  const noop = () => {}
  const drawn = card(screen, { item: noop, control: noop, edit: noop, command: noop })
  const panel = registry[0].header(drawn.view)!
  // Expand nested objects so the test reads the whole tree.
  const expand = (node: JsonML | string): JsonML | string =>
    typeof node === 'string'
      ? node
      : node[0] === 'object'
        ? expand(registry[0].header(node[1].object as object)!)
        : [node[0], node[1], ...(node.slice(2) as (JsonML | string)[]).map(expand)]
  const tree = expand(panel) as JsonML
  const [top, answer, bottom] = tree.slice(-3) as JsonML[]
  const pull = (node: JsonML, side: string) =>
    Number(String(node[1].style).match(new RegExp(`margin-${side}:-(\\d+)px`))![1])
  const height = pull(top, 'bottom') + pull(bottom, 'top')
  const side: JsonML = ['div', {}, top, bottom]
  const text = (node: JsonML | string): string =>
    typeof node === 'string' ? node : (node.slice(2) as (JsonML | string)[]).map(text).join('')
  return { answer, side, height, composer: text(side).match(/›  (.*?)↑/)![1], text, ...drawn }
}

it('keeps the conversation column one height while the prompt and the input grow', () => {
  const short = draw({})
  const typed = draw({
    input: 'Why does Jupiter have so many moons? Add a chart of moons per planet',
    cursor: 68,
  })
  expect(typed.height).toBe(short.height)
  // The input box shows the end of the text around the cursor and never grows.
  expect(typed.composer).toBe('…? Add a chart of moons per planet')
  // The caret is a bar with no width, not a character that reads as a space.
  expect(JSON.stringify(typed.side)).toContain('planet",["span",{"style":"border-left:2px solid')
  const long = draw({ prompt: 'Why does Jupiter have so many moons? Add a chart of moons per planet' })
  const longer = draw({ prompt: 'word '.repeat(80), previousPrompt: 'an earlier request '.repeat(9) })
  expect(long.height).toBe(short.height + 23)
  // Two prompt lines at most, and one line for the previous request.
  expect(longer.height).toBe(long.height + 19)
  for (const { side } of [short, long, longer])
    expect(JSON.stringify(side)).not.toMatch(/word( word){60}/)
})

it('starts the answer at the top beside a post as tall as the conversation', () => {
  const { answer, height } = draw({ status: 'Generated live with Gemini.' })
  expect(answer[1].style).toContain('margin-left:476px')
  const [post] = answer.slice(2) as JsonML[]
  expect(JSON.stringify(post)).toContain(`padding-top:${height - 1}px`)
})

const tall = (n: number) =>
  Array.from({ length: n }, (_, i): CardScreen['frame']['blocks'][number] => ({
    kind: 'text',
    tone: 'text',
    text: `Paragraph ${i} `.repeat(12),
  }))

it('pages an answer taller than the Console, and follows the stream to its end', () => {
  const blocks = [{ kind: 'text', tone: 'heading', text: 'Trend' } as const, ...tall(30)]
  const frame = { blocks, controls: [], streaming: false, loading: false }
  const first = draw({ frame, height: 386 })
  expect(first.pages).toBeGreaterThan(1)
  expect(first.page).toBe(0)
  expect(first.text(first.answer)).toContain('Next ›')
  expect(first.text(first.answer)).not.toContain('Previous')
  const streaming = draw({ frame: { ...frame, streaming: true }, height: 386 })
  expect(streaming.page).toBe(streaming.pages - 1)
  // Without a known height, nothing is paged.
  expect(draw({ frame }).pages).toBe(1)
})

it('keeps a heading with the chart after it, in the order written', () => {
  const frame = {
    blocks: [
      ...tall(2),
      { kind: 'text', tone: 'heading', text: 'CPU Utilization Trend' } as const,
      { kind: 'chart' as const, svg: '<svg/>', lines: [] },
      ...tall(6),
    ],
    controls: [],
    streaming: false,
    loading: false,
  }
  const { answer, text } = draw({ frame, height: 386 })
  const order = JSON.stringify(answer)
  expect(order.indexOf('CPU Utilization Trend')).toBeLessThan(order.indexOf('data:image/svg'))
  expect(order.indexOf('Paragraph 1')).toBeLessThan(order.indexOf('CPU Utilization Trend'))
  expect(text(answer)).toContain('CPU Utilization Trend')
})

it('never ends a column on a heading, and splits a section taller than the Console', () => {
  const frame = {
    blocks: [
      ...tall(3),
      { kind: 'text', tone: 'heading', text: 'Node configuration' } as const,
      ...tall(12),
    ],
    controls: [],
    streaming: false,
    loading: false,
  }
  const { answer } = draw({ frame, height: 386 })
  const columns = JSON.stringify(answer).split('margin-left:30px')
  // The heading opens the second column rather than closing the first.
  expect(columns[0]).not.toContain('Node configuration')
  expect(columns[1]).toContain('Node configuration')
})

it('pages the same with or without a status line', () => {
  const frame = { blocks: tall(9), controls: [], streaming: false, loading: false }
  const quiet = draw({ frame, height: 386 })
  const noisy = draw({ frame, height: 386, status: 'Generated live with Gemini.' })
  expect(noisy.pages).toBe(quiet.pages)
  // Only the post beside the answer follows the conversation's height.
  expect(JSON.stringify(noisy.answer.slice(3))).toBe(JSON.stringify(quiet.answer.slice(3)))
})

it('sizes a chart by its own proportions and keeps it, its margins and a heading in view', async () => {
  const { chart } = await import('../src/charts')
  const months = ['Jan', 'Feb', 'Mar']
  const series = [{ category: 'Units', values: [3, 5, 4] }]
  const frame = (svg: string) => ({
    blocks: [
      { kind: 'text', tone: 'heading', text: 'Units' } as const,
      { kind: 'chart' as const, svg, lines: [] },
    ],
    controls: [],
    streaming: false,
    loading: false,
  })
  const style = (d: ReturnType<typeof draw>) =>
    JSON.stringify(d.answer).match(/padding-top:max\(110px, min\(([^;]*)\)\);background:url/)![1]
  const tallSvg = chart('BarChart', { labels: months, series, height: 400 })!.svg
  const plainSvg = chart('BarChart', { labels: months, series })!.svg
  // 480×300 in a 635px column is 397px tall: more than a 386px Console has room for.
  const known = draw({ frame: frame(tallSvg), height: 386 })
  expect(style(known)).toBe('397px, 256px, calc(100vh - 190px)')
  expect(known.pages).toBe(1)
  expect(style(draw({ frame: frame(tallSvg) }))).toBe('397px, calc(100vh - 190px)')
  expect(style(draw({ frame: frame(plainSvg) }))).toBe('251px, calc(100vh - 190px)')
})

it('right-aligns numbers in tables, header included', () => {
  const frame = {
    blocks: [
      {
        kind: 'table' as const,
        rows: [
          { Name: 'Bolts', Qty: 5 },
          { Name: 'Nuts', Qty: 12 },
        ],
      },
    ],
    controls: [],
    streaming: false,
    loading: false,
  }
  const cells = JSON.stringify(draw({ frame }).answer)
  const td = (content: string) =>
    cells.match(new RegExp(`\\["td",\\{"style":"([^"]*)"\\},"${content}"\\]`))![1]
  expect(td('12')).toContain('text-align:right')
  expect(td('Qty')).toContain('text-align:right')
  expect(td('Nuts')).not.toContain('text-align')
  expect(td('Name')).not.toContain('text-align')
})

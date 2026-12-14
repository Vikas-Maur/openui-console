import { afterEach, expect, it, vi } from 'vitest'
import { card, type CardScreen } from '../src/card'
import { registerFormatter, type JsonML } from '../src/formatters'
import type { Block } from '../src/layout'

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

it('frames a callout with its mark, a bold title and the description below', () => {
  const frame = {
    blocks: [
      { kind: 'callout', variant: 'warning', title: 'Heads up', lines: ['Check the disk'] },
    ] as Block[],
    controls: [],
    streaming: false,
    loading: false,
  }
  const { answer } = draw({ frame })
  const json = JSON.stringify(answer)
  expect(json).toContain('background:#1a1a1a;border-left:3px solid #c8c8c8')
  expect(json).toMatch(/"font:600 15px[^"]*"\},"!  Heads up"\]/)
  expect(json).toMatch(/"color:#dedede;font:14px[^"]*"\},"Check the disk"\]/)
})

it('frames code with its language inside, and pages by its lines', () => {
  const code = Array.from({ length: 12 }, (_, i) => `line ${i}`).join('\n')
  const frame = {
    blocks: [
      { kind: 'text', tone: 'code', text: code, language: 'ts' },
      ...Array.from({ length: 3 }, () => ({ kind: 'text', tone: 'code', text: code })),
    ] as Block[],
    controls: [],
    streaming: false,
    loading: false,
  }
  const { answer, pages } = draw({ frame, height: 386 })
  const json = JSON.stringify(answer)
  expect(json).toContain(
    'background:#181818;border:1px solid #2a2a2a;border-radius:8px;padding:10px 14px',
  )
  expect(json).toMatch(/padding-bottom:4px"\},"ts"\]/)
  // Twelve short lines are far taller than the same words on one line.
  expect(pages).toBe(2)
  const flat = {
    ...frame,
    blocks: frame.blocks.map((b) =>
      b.kind === 'text' ? { ...b, text: b.text.replaceAll('\n', ' ') } : b,
    ),
  }
  expect(draw({ frame: flat, height: 386 }).pages).toBe(1)
})

it('lays out a row of short cells as one table row', () => {
  const frame = {
    blocks: [
      {
        kind: 'row',
        cells: [
          [
            { text: 'Visitors', tone: 'muted' },
            { text: '8,320', tone: 'metric' },
          ],
          [{ text: 'Bounce', tone: 'muted' }],
        ],
      },
    ] as Block[],
    controls: [],
    streaming: false,
    loading: false,
  }
  const { answer } = draw({ frame })
  const json = JSON.stringify(answer)
  expect(json).toMatch(
    /\["table",\{[^}]*\},\["tr",\{\},\["td",.*"Visitors".*"8,320"\]\],\["td",.*"Bounce"/,
  )
})

it('marks the open tab with ● and an accordion item without a tick', () => {
  const frame = {
    blocks: [
      { kind: 'control', id: 'one', label: 'One', selected: true, mark: '●' } as const,
      { kind: 'control', id: 'p', label: '▾  Price', selected: false } as const,
    ],
    controls: [
      { id: 'one', label: 'One', run: () => {} },
      { id: 'p', label: '▾  Price', run: () => {} },
    ],
    streaming: false,
    loading: false,
  }
  const { answer, text } = draw({ frame })
  expect(text(answer)).toContain('●  One')
  expect(text(answer)).toContain('▾  Price')
  expect(text(answer)).not.toContain('✓')
})

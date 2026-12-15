import { afterEach, expect, it, vi } from 'vitest'
import { card, type CardScreen } from '../src/card'
import { registerFormatter, type JsonML } from '../src/formatters'
import type { Block } from '../src/layout'
import { createConsoleUI } from '../src'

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
  // A narrow card is one column: only its tree is read.
  if (!screen.landscape) return { tree } as unknown as ReturnType<typeof columns> & { tree: JsonML }
  return { tree, ...columns(tree, drawn) }
}
function columns(tree: JsonML, drawn: ReturnType<typeof card>) {
  const [top, answer, bottom] = tree.slice(-3) as JsonML[]
  const pull = (node: JsonML, side: string) =>
    Number(String(node[1].style).match(new RegExp(`margin-${side}:-(\\d+)px`))![1])
  const height = pull(top, 'bottom') + pull(bottom, 'top')
  const side: JsonML = ['div', {}, top, bottom]
  const text = (node: JsonML | string): string =>
    typeof node === 'string' ? node : (node.slice(2) as (JsonML | string)[]).map(text).join('')
  return {
    ...drawn,
    // The conversation column's height; drawn.height is the whole card's.
    cardHeight: drawn.height,
    answer,
    side,
    height,
    composer: text(side).match(/›  (.*?)↑/)![1],
    text,
  }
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

it('splits a table taller than the Console into pages, each with its header', () => {
  const rows = Array.from({ length: 30 }, (_, i) => ({ Country: 'Country ' + i, Population: i * 1000 }))
  const frame = {
    blocks: [
      { kind: 'text', tone: 'heading', text: 'Countries' },
      { kind: 'table', rows },
    ] as Block[],
    controls: [],
    streaming: false,
    loading: false,
  }
  const first = draw({ frame, height: 346 })
  expect(first.pages).toBeGreaterThan(1)
  // Every page fits the Console's room for the answer.
  expect(first.cardHeight).toBeLessThanOrEqual(346)
  const last = draw({ frame, height: 346, page: first.pages - 1 })
  expect(last.text(last.answer)).toContain('Country 29')
  expect(last.text(last.answer)).toContain('Population')
  expect(first.text(first.answer)).not.toContain('Country 29')
  // A table that fits stays whole.
  const short = {
    ...frame,
    blocks: [frame.blocks[0], { kind: 'table', rows: rows.slice(0, 3) }] as Block[],
  }
  expect(JSON.stringify(draw({ frame: short, height: 346 }).answer).match(/"table"/g)).toHaveLength(1)
})

it('pages code taller than the Console, such as a long source view', () => {
  const code = Array.from({ length: 60 }, (_, i) => `row${i} = TextContent("${i}")`).join('\n')
  const frame = {
    blocks: [{ kind: 'text', tone: 'code', text: code }] as Block[],
    controls: [],
    streaming: false,
    loading: false,
  }
  const first = draw({ frame, height: 346, sourceView: true })
  expect(first.pages).toBeGreaterThan(1)
  expect(first.cardHeight).toBeLessThanOrEqual(346)
  const last = draw({ frame, height: 346, sourceView: true, page: first.pages - 1 })
  expect(last.text(last.answer)).toContain('row59 = ')
  expect(first.text(first.answer)).not.toContain('row59 = ')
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
  const { answer, pages } = draw({ frame, height: 415 })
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
  expect(draw({ frame: flat, height: 415 }).pages).toBe(1)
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

const program = (source: string) => {
  const ui = createConsoleUI({ frameOnly: true })
  ui.render(source)
  return ui.frame
}
/** Every element of a tree with its tag, in order. */
const nodes = (node: JsonML | string): JsonML[] =>
  typeof node === 'string' ? [] : [node, ...(node.slice(2) as (JsonML | string)[]).flatMap(nodes)]
const style = (node: JsonML) => String(node[1]?.style ?? '')
const snippets =
  'root = SnippetCardBlock([SnippetCardItem("one",IconText(Icon("sun"),"info","m","Monday"),BoldText("text","Warm")),SnippetCardItem("two",IconText(Icon("cloud"),"info","m","Tuesday"),BoldText("text","Cool")),SnippetCardItem("three",IconText(Icon("sun"),"info","m","Wednesday"),BoldText("text","Hot"))], "grid", true, Action([@ToAssistant()]))'

it('draws a card grid as bordered cells, two per row, one per row when narrow', () => {
  const frame = program(snippets)
  const { answer } = draw({ frame })
  const rows = nodes(answer).filter(
    (n) =>
      n[0] === 'tr' &&
      n
        .slice(2)
        .some(
          (c) => (c as JsonML)[0] === 'td' && style(c as JsonML).includes('border:1px solid #353535'),
        ),
  )
  expect(rows.map((r) => r.length - 2)).toEqual([2, 1])
  const cell = rows[0][2] as JsonML
  expect(style(cell)).toMatch(/border-radius:\d+px;padding:/)
  // The label and the value share a row, the value right-aligned.
  const value = nodes(cell).find((n) => n[0] === 'td' && style(n).includes('text-align:right'))!
  expect(JSON.stringify(value)).toContain('Warm')
  // The card's action is a button inside its own cell.
  expect(JSON.stringify(cell)).toContain('Monday')
  expect(JSON.stringify(cell)).not.toContain('Tuesday')
  expect(nodes(cell).some((n) => n[0] === 'span' && style(n).includes('border-radius:8px'))).toBe(true)
  const narrow = draw({ frame, landscape: false, maxWidth: 360 }).tree
  const narrowRows = nodes(narrow).filter(
    (n) =>
      n[0] === 'tr' && n.slice(2).some((c) => style(c as JsonML).includes('border:1px solid #353535')),
  )
  expect(narrowRows.map((r) => r.length - 2)).toEqual([1, 1, 1])
})

it('styles runs within a line: struck-through old prices and small muted subtext', () => {
  const frame = program(
    'root = Stack([MetricIndicatorInline("$210","orders",{direction:"up",value:8}),MetricIndicatorWithStrikethrough("$19","sale","$25")])',
  )
  const { answer } = draw({ frame })
  const spans = nodes(answer).filter((n) => n[0] === 'span')
  const find = (text: string) => spans.find((n) => n[2] === text)!
  expect(style(find('$25'))).toContain('text-decoration:line-through')
  expect(style(find('orders'))).toContain('font-size:14px')
  expect(style(find('+8%'))).toContain('16px')
  // The value inherits the big metric style of its line.
  const line = nodes(answer).find((n) => n[0] === 'div' && n.slice(2).includes(find('$210')))!
  expect(style(line)).toContain('font:600 23px')
})

it('draws tags as chips: outlines, and a filled chip for danger', () => {
  const frame = program(
    'root = Stack([Tag("Plain"),Tag("Down",null,"sm","danger"),TagBlock(["OpenUI","Browser"])])',
  )
  const { answer } = draw({ frame })
  const chips = nodes(answer).filter((n) => n[0] === 'span' && style(n).includes('border-radius:6px'))
  expect(chips.map((n) => n[2])).toEqual(['Plain', '!  Down', 'OpenUI', 'Browser'])
  for (const chip of chips)
    expect(style(chip)).toMatch(/border:1px solid [^;]+;border-radius:6px;padding:1px 8px/)
  expect(style(chips[1])).toContain('background:#f7f7f6')
  expect(style(chips[0])).not.toContain('background')
})

it('keeps a bold value apart from the label after it', () => {
  const frame = program(
    'root = CompositeCardBlock([CompositeCardItem("a",Text("text","Pencil"),[BoldText("text","Graphite")])])',
  )
  const { answer } = draw({ frame })
  const value = nodes(answer).find((n) => n[0] === 'div' && n[2] === 'Graphite')!
  expect(style(value)).toContain('font:600 16px')
  expect(style(value)).not.toContain('padding-top')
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
  // 480×300 in a 635px column is 397px tall: more than a 415px Console has room
  // for, beside a heading, a subtitle, the Previous / Next row and the line
  // DevTools gives its source link.
  const known = draw({ frame: frame(tallSvg), height: 415 })
  expect(style(known)).toBe('397px, 170px, calc(100vh - 190px)')
  expect(known.pages).toBe(1)
  expect(style(draw({ frame: frame(tallSvg) }))).toBe('397px, calc(100vh - 190px)')
  expect(style(draw({ frame: frame(plainSvg) }))).toBe('251px, calc(100vh - 190px)')
})

it('shrinks a chart so its headings and the sentence after it share its page', async () => {
  const { chart } = await import('../src/charts')
  const repos = ['horizon', 'llmfit', 'codex', 'argus', 'usque', 'cube', 'gpui', 'nautilus']
  const svg = chart('HorizontalBarChart', {
    labels: repos,
    series: [{ category: 'Stars gained', values: [85, 547, 263, 1902, 138, 17, 321, 41] }],
  })!.svg
  const rows = repos.map((r, i) => ({
    Repo: 'someone-long/' + r + '-repository',
    Lang: 'Rust',
    Stars: 1000 * i,
    Gained: i,
  }))
  const frame = {
    blocks: [
      { kind: 'text', tone: 'heading', text: 'Trending rust repos on GitHub' },
      { kind: 'text', tone: 'muted', text: 'GitHub Trending · daily · via Monid' },
      { kind: 'text', tone: 'heading', text: 'Stars gained today' },
      { kind: 'chart', svg, lines: [] },
      { kind: 'text', tone: 'body', text: 'Argus leads today with 1,902 new stars.' },
      { kind: 'table', rows },
    ] as Block[],
    controls: [],
    streaming: false,
    loading: false,
  }
  const first = draw({ frame, height: 470 })
  const words = first.text(first.answer)
  expect(words).toContain('Stars gained today')
  expect(words).toContain('Argus leads today')
  expect(words).not.toContain('someone-long/horizon')
  // The card, the line DevTools gives its source link and the prompt line fit.
  expect(first.cardHeight + 29 + 20).toBeLessThanOrEqual(470)
  // The next page starts with the table rather than a lone sentence.
  const second = draw({ frame, height: 470, page: 1 })
  expect(second.text(second.answer)).toContain('someone-long/horizon')
})

it('shrinks a chart a little rather than split a short answer into narrow columns', async () => {
  const { chart } = await import('../src/charts')
  const svg = chart('BarChart', {
    labels: ['A', 'B', 'C'],
    series: [{ category: 'Height', values: [828, 679, 632] }],
  })!.svg
  const frame = {
    blocks: [
      { kind: 'text', tone: 'heading', text: 'The tallest buildings' },
      { kind: 'text', tone: 'muted', text: 'A quick look at the towers that lead the world' },
      {
        kind: 'text',
        tone: 'body',
        text: 'Three towers lead the world, each taller than 600 meters. They show how far engineering has pushed the skyline in a few decades.',
      },
      { kind: 'text', tone: 'heading', text: 'Height comparison' },
      { kind: 'text', tone: 'muted', text: 'Measured in meters' },
      { kind: 'chart', svg, lines: [] },
    ] as Block[],
    controls: [],
    streaming: false,
    loading: false,
  }
  const roomy = draw({ frame })
  const short = draw({ frame, height: 400 })
  expect(short.pages).toBe(1)
  expect(JSON.stringify(short.answer)).not.toContain('margin-left:30px')
  expect(short.cardHeight + 29 + 20).toBeLessThanOrEqual(400)
  expect(JSON.stringify(roomy.answer)).not.toContain('margin-left:30px')
})

it('draws a short chart wider so it fills its column, and keeps it out of half columns', () => {
  const n = Array.from({ length: 9 }, (_, i) => i)
  const col = (name: string, values: unknown[]) => `Col("${name}",${JSON.stringify(values)})`
  const frame = program(
    `root = Card([CardHeader("Trending rust repos", "via Monid"), chart, note, table])
chart = HorizontalBarChart(["horizon","llmfit","codex","argus"], [Series("Stars gained",[85,547,263,1902])])
note = TextContent("Argus leads today with 1,902 new stars.")
table = Table([${col(
      'Repo',
      n.map((i) => 'someone/repository-' + i),
    )},${col(
      'Lang',
      n.map(() => 'Rust'),
    )},${col(
      'Stars',
      n.map((i) => 1000 * i),
    )},${col(
      'Gained',
      n.map((i) => 10 * i),
    )}])`,
  )
  expect(frame.blocks.map((b) => b.kind)).toContain('table')
  expect(frame.blocks.some((b) => b.kind === 'chart')).toBe(true)
  const first = draw({ frame, height: 506 })
  expect(first.pages).toBe(2)
  // At this height the usual 480-wide drawing would leave the sides of its column empty.
  const url = JSON.stringify(first.answer).match(/data:image\/svg\+xml;base64,([\w+/=]+)/)![1]
  const width = Number(
    Buffer.from(url, 'base64')
      .toString()
      .match(/^<svg[^>]* width="(\d+)"/)![1],
  )
  expect(width).toBeGreaterThan(520)
  // Full width, one column a page: never beside something in half the answer.
  expect(JSON.stringify(first.answer)).not.toContain('margin-left:30px')
  // Every page fills the same room, so turning one does not move the card.
  const second = draw({ frame, height: 506, page: 1 })
  expect(second.text(second.answer)).toContain('someone/repository-8')
  expect(second.cardHeight).toBe(first.cardHeight)
  expect(first.cardHeight + 29 + 20).toBeLessThanOrEqual(506)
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

const formFrame = (program: string) => {
  const ui = createConsoleUI({ frameOnly: true })
  ui.render(program)
  return ui.frame
}
const styleOf = (tree: JsonML | string, label: string): string | undefined => {
  if (typeof tree === 'string') return undefined
  const kids = tree.slice(2) as (JsonML | string)[]
  if (kids.some((k) => typeof k === 'string' && k.endsWith(label))) return String(tree[1].style)
  for (const k of kids) {
    const found = styleOf(k, label)
    if (found) return found
  }
}

it('draws a field with its label, a required star, its marks and a muted hint under it', () => {
  const frame = formFrame(
    'root = Form("f", Buttons([Button("Go")]), [FormControl("Workshop", RadioGroup("topic", [RadioItem("Tools", "Tool calls", "tools"), RadioItem("UI", "Generative UI", "ui")], null, {required: true})), FormControl("Plan", Select("plan", [SelectItem("a", "Alpha"), SelectItem("b", "Beta")], "Pick a plan"))])',
  )
  const { answer, text } = draw({ frame })
  const shown = text(answer)
  expect(shown).toContain('Workshop *')
  expect(shown).not.toContain('topic')
  expect(shown).toContain('○  Tools')
  expect(shown).toContain('Tools — Tool calls')
  expect(shown).toContain('UI — Generative UI')
  // An empty Select says so instead of looking like two buttons.
  expect(shown).toContain('‹Pick a plan›')
  expect(styleOf(answer, '‹Pick a plan›')).toContain('color:#afafaf')
})

it('greys disabled chips and does not make them clickable', () => {
  const frame = formFrame(
    'root = Stack([Chips("tags", "multiple", [ChipItem("js", "JavaScript"), ChipItem("go", "Go", null, true)])])',
  )
  const { answer } = draw({ frame })
  const json = JSON.stringify(answer)
  expect(json).toContain('☐  JavaScript')
  // The disabled chip is a plain greyed span, not a disclosure object.
  expect(styleOf(answer, '☐  Go')).toContain('color:#6a6a6a')
  expect(styleOf(answer, '☐  Go')).not.toContain('margin-left:-17px')
})

it('styles button variants with colour and border only, keeping the focus fill', () => {
  const frame = formFrame(
    'root = Stack([Button("Save", null, "primary"), Button("Back", null, "secondary"), Button("More", null, "tertiary"), Button("Delete", null, "secondary", "destructive"), IconButton("Find", Icon("search"))])',
  )
  const { answer } = draw({ frame })
  expect(styleOf(answer, 'Save')).toMatch(/border:1px solid #e4e4e4.*font:700/)
  expect(styleOf(answer, 'Back')).toMatch(/border:1px solid #353535.*font:550/)
  expect(styleOf(answer, 'More')).toContain('border:1px solid #1c1c1c')
  expect(styleOf(answer, 'Delete')).toContain('color:#ff7b72;border:1px solid #ff7b72')
  expect(JSON.stringify(answer)).toContain('⌕  Find')
  const focused = draw({ frame, focus: 3 })
  expect(styleOf(focused.answer, 'Delete')).toContain('background:#f7f7f6;color:#b42318')
})

it("shows a slider's track and keeps a TextArea's line breaks", () => {
  const ui = createConsoleUI({ frameOnly: true })
  ui.render(
    'root = Stack([Slider("level", "discrete", 0, 10, 1, [4], "Volume"), TextArea("bio", "About you")])',
  )
  ui.fill('bio', 'line one\nline two')
  const { answer, text } = draw({ frame: ui.frame })
  const shown = text(answer)
  expect(shown).toContain('Volume')
  expect(shown).toMatch(/0 ━+●─+ 10 {2}\[ 4 \]/)
  expect(shown).toContain('[ line one')
  expect(styleOf(answer, 'line two ]')).toContain('white-space:pre-wrap')
})

it('counts hint lines in the height, so fields with long hints page', () => {
  const group = (n: number, detail: string) =>
    `CheckBoxGroup("g${n}", [${[1, 2, 3].map((i) => `CheckBoxItem("Item ${i}", "${detail}", "i${i}")`).join(', ')}])`
  const frame = (detail: string) =>
    formFrame(`root = Stack([${Array.from({ length: 6 }, (_, n) => group(n, detail)).join(', ')}])`)
  expect(draw({ frame: frame(''), height: 415 }).pages).toBe(1)
  expect(draw({ frame: frame('a short description'), height: 415 }).pages).toBeGreaterThan(1)
})

it('holds the answer side with grey bars until a reply draws its first line', () => {
  const bars = (frame: Partial<CardScreen['frame']>) =>
    (
      JSON.stringify(
        draw({ frame: { blocks: [], controls: [], streaming: false, loading: false, ...frame } }).tree,
      ).match(/background:#1c1c1c;border-radius:6px/g) ?? []
    ).length
  expect(bars({ streaming: true })).toBe(4)
  expect(bars({ streaming: false })).toBe(0)
  expect(bars({ streaming: true, blocks: [{ kind: 'text', tone: 'heading', text: 'Answer' }] })).toBe(0)
})

import { expect, describe, it, vi } from 'vitest'
import { createConsoleUI } from '../src'
import { layout } from '../src/layout'
import { cardOrder } from '../src/stream'
import { examples } from '../demo/examples'

function setup() {
  const out = { log: vi.fn(), table: vi.fn(), warn: vi.fn(), groupCollapsed: vi.fn(), groupEnd: vi.fn() }
  const onAction = vi.fn()
  const ui = createConsoleUI({
    console: out,
    onAction,
    tools: { health: async ({ region }) => ({ region, latency: 12 }) },
  })
  return { ui, out, onAction }
}
describe('native console', () => {
  for (const [name, source] of Object.entries(examples))
    it(name + ' renders without language errors', async () => {
      const { ui, out } = setup()
      ui.render(source)
      await vi.waitFor(() => expect(ui.frame.loading).toBe(false))
      expect(ui.errors).toEqual([])
      expect(ui.frame.blocks.length).toBeGreaterThan(2)
      expect(out.warn).not.toHaveBeenCalled()
      expect(ui.frame.blocks).not.toEqual(
        expect.arrayContaining([expect.objectContaining({ tone: 'warning' })]),
      )
      ui.destroy()
    })
  it('renders the initial state, a chart and reactive table, then accepts edits', async () => {
    const { ui, out } = setup()
    ui.render(examples.Traffic)
    expect(out.table.mock.calls[0][0][0].Visitors).toBe(8320)
    expect(out.log.mock.calls.some((call) => call[1]?.includes?.('data:image/svg+xml'))).toBe(true)
    await ui.click('monthly')
    expect(out.table.mock.calls.at(-1)![0][0].Visitors).toBe(25430)
    ui.patch('header = CardHeader("Edited")')
    expect(ui.frame.blocks[0]).toMatchObject({ text: 'Edited' })
    expect(ui.state.$range).toBe('30d')
  })
  it('handles invalid and valid form submissions', async () => {
    const { ui, onAction } = setup()
    // A form button that also messages the assistant carries the form's values.
    const source = examples.Booking.replace(
      'Action([@Set($sent,true)])',
      'Action([@Set($sent,true),@ToAssistant("Book it")])',
    )
    expect(source).not.toBe(examples.Booking)
    ui.render(source)
    await expect(ui.click('submit')).rejects.toThrow()
    expect(onAction).not.toHaveBeenCalled()
    ui.fill('email', 'demo@example.org')
    ui.fill('topic', 'tools')
    await ui.click('submit')
    expect(onAction.mock.calls[0][0].formState.booking.email.value).toBe('demo@example.org')
    expect(ui.state.$sent).toBe(true)
  })
  it('streams once per completed statement, then ignores a superseded stream', async () => {
    const { ui, out } = setup()
    async function* chunks() {
      yield 'root = Card([a,b])\na = TextContent("hello'
      expect(out.log).not.toHaveBeenCalled()
      yield '")\n'
      expect(out.log).toHaveBeenCalledTimes(1)
      yield 'b = TextContent("bye")'
    }
    await ui.stream(chunks())
    expect(out.log.mock.calls.map((c) => c[2])).toEqual(['hello', 'bye'])
    const stale = ui.stream(['root = TextContent("old")'])
    ui.render('root = TextContent("new")')
    await stale
    expect(ui.frame.blocks[0]).toMatchObject({ text: 'new' })
  })
  it('compact mode never uses padded images or wide native tables', () => {
    const { ui, out } = setup()
    ui.mode('compact')
    ui.render(examples.Traffic)
    expect(out.table).not.toHaveBeenCalled()
    expect(JSON.stringify(out.log.mock.calls)).not.toContain('data:image')
    expect(JSON.stringify(out.log.mock.calls)).toContain('Direct')
  })
  it('treats format strings as untrusted text', () => {
    const { ui, out } = setup()
    ui.render('root = TextContent("%c%s%o")')
    expect(out.log).toHaveBeenCalledWith('%c%s', '', '%c%s%o')
  })
  it('exposes getter actions, rejects stale clicks and works without a DOM', async () => {
    const { ui, out } = setup()
    ui.render(examples.Laptops)
    const actions = out.log.mock.calls.at(-1)![2]
    const key = Object.keys(actions).find((k) => k.startsWith('ram'))!
    void actions[key]
    await vi.waitFor(() => expect(ui.frame.loading).toBe(false))
    expect(ui.state.$pro).toBe(true)
    ui.render(examples.Laptops)
    void actions[key]
    expect(ui.state.$pro).toBe(false)
  })
})

describe('streaming regressions', () => {
  for (const [name, source] of Object.entries(examples)) {
    it('matches the final ' + name + ' frame even with single-character chunks', async () => {
      const { ui, out } = setup()
      const batch = setup().ui
      batch.render(source)
      await ui.stream([...source])
      await vi.waitFor(() => expect(ui.frame.loading).toBe(false))
      expect(ui.errors).toEqual([])
      expect(ui.frame.blocks).toEqual(batch.frame.blocks)
      if (name === 'Traffic' || name === 'Laptops') {
        expect(out.table).toHaveBeenCalledTimes(1)
        expect(
          out.log.mock.calls.filter((c) => String(c[1]).includes('data:image/svg+xml;base64,')),
        ).toHaveLength(1)
      }
      ui.destroy()
      batch.destroy()
    })
  }
  it('keeps duplicate text while forward references insert earlier siblings', async () => {
    const { ui, out } = setup()
    await ui.stream([
      'root = Stack([a,b,c])\nb = TextContent("B")\n',
      'a = TextContent("A")\n',
      'c = TextContent("B")',
    ])
    expect(out.log.mock.calls.map((c) => c[2])).toEqual(['B', 'A', 'B'])
  })
  it('grows prose in a frame-only host without blanking between arguments', async () => {
    const program = [
      'root = Stack([intro, facts])',
      'intro = Card([',
      '  CardHeader("Black holes", "How they form"),',
      '  TextContent("A massive star runs out of fuel and its core collapses.", "default"),',
      '  MarkDownRenderer("Gravity wins.\\n\\nNothing escapes the event horizon.")',
      '], "card")',
      'facts = TextContent("Fact: they bend light.")',
    ].join('\n')
    const counts: number[] = []
    const texts: string[] = []
    const ui = createConsoleUI({
      frameOnly: true,
      onFrame: (frame) => {
        counts.push(frame.blocks.length)
        texts.push(frame.blocks.map((b) => ('text' in b ? b.text : '')).join(' | '))
      },
    })
    async function* chunks() {
      for (let i = 0; i < program.length; i += 7) yield program.slice(i, i + 7)
    }
    await ui.stream(chunks())
    // Text appears a word at a time, with a caret, and never disappears again.
    expect(texts.some((t) => /A massive star[^|]* ▍/.test(t))).toBe(true)
    for (let i = 1; i < counts.length; i++) expect(counts[i]).toBeGreaterThanOrEqual(counts[i - 1])
    expect(texts.at(-1)).toBe(
      'Black holes | How they form | A massive star runs out of fuel and its core collapses. | Gravity wins. | Nothing escapes the event horizon. | Fact: they bend light.',
    )
    expect(ui.source).toBe(program)
  })
  it('says when a streamed program still names statements that have not arrived', async () => {
    const frames: { chart: boolean; table: boolean; more?: boolean }[] = []
    const ui = createConsoleUI({
      frameOnly: true,
      onFrame: (frame) =>
        frames.push({
          chart: frame.blocks.some((b) => b.kind === 'chart'),
          table: frame.blocks.some((b) => b.kind === 'table'),
          more: frame.more,
        }),
    })
    await ui.stream(examples.Traffic.split('\n').map((line) => line + '\n'))
    // The chart arrives before its table, so the card can keep it in its column.
    expect(frames.some((f) => f.chart && !f.table && f.more)).toBe(true)
    expect(frames.at(-1)).toEqual({ chart: true, table: true, more: undefined })
  })
  it('waits for balanced multiline expressions and locks controls mid-stream', async () => {
    const { ui, out } = setup()
    async function* chunks() {
      yield 'root = Stack([b,t])\nb = Button("Wait")\n'
      await expect(ui.click('b')).rejects.toThrow('locked')
      yield 't = Table([\nCol("A",[1]),\n'
      expect(out.table).not.toHaveBeenCalled()
      yield 'Col("B",[2])])\n'
    }
    await ui.stream(chunks())
    expect(out.table).toHaveBeenCalledTimes(1)
    expect(out.table.mock.calls[0][0]).toEqual([{ A: 1, B: 2 }])
  })
})

it('does not activate a partially streamed form on transport failure', async () => {
  const { ui } = setup()
  async function* broken() {
    yield 'root = Button("Send")\n'
    throw new Error('Network closed')
  }
  await expect(ui.stream(broken())).rejects.toThrow('Network closed')
  await expect(ui.click('root')).rejects.toThrow('Unknown control')
  expect(ui.frame.blocks).toHaveLength(0)
})

it('only paints local raster data, and leaves remote images as links', () => {
  const { ui } = setup()
  ui.render('root = Image("Dot","data:image/png;base64,AAAA")')
  expect(ui.frame.blocks[0].kind).toBe('image')
  ui.render('root = Image("Dot","https://example.org/dot.png")')
  // A mark and the alt text, then the link it would have loaded, in muted monospace.
  expect(ui.frame.blocks.slice(0, 2)).toEqual([
    { kind: 'text', tone: 'accent', text: '▣  Dot' },
    { kind: 'text', tone: 'url', text: 'https://example.org/dot.png' },
  ])
  ui.render('root = Image("Dot","data:image/svg+xml;base64,AAAA")')
  expect(ui.frame.blocks).toEqual([{ kind: 'text', tone: 'accent', text: '▣  Dot' }])
})

it('only shows a verdict for the requested region and ignores late query results', async () => {
  const out = { log: vi.fn(), table: vi.fn(), warn: vi.fn(), groupCollapsed: vi.fn(), groupEnd: vi.fn() }
  const pending = new Map<string, (value: unknown) => void>()
  const ui = createConsoleUI({
    console: out,
    interactive: () => false,
    tools: { health: ({ region }) => new Promise((resolve) => pending.set(String(region), resolve)) },
  })
  ui.render(examples.Queries)
  await vi.waitFor(() => expect(pending.has('east')).toBe(true))
  expect(ui.frame.blocks).toEqual([{ kind: 'text', tone: 'muted', text: 'Checking US East…' }])
  pending.get('east')!({ region: 'east', latency: 24 })
  await vi.waitFor(() => expect(ui.frame.loading).toBe(false))
  expect(ui.frame.blocks.at(-1)).toMatchObject({
    kind: 'callout',
    variant: 'success',
    title: expect.stringContaining('US East · 24 ms'),
  })
  await ui.click('west')
  expect(ui.frame.blocks).toEqual([{ kind: 'text', tone: 'muted', text: 'Checking US West…' }])
  expect(out.log.mock.calls.filter(([format]) => format.includes('%o'))).toHaveLength(1)
  await vi.waitFor(() => expect(pending.has('west')).toBe(true))
  ui.render(examples.Laptops)
  pending.get('west')!({ region: 'west', latency: 61 })
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(ui.frame.blocks[0]).toMatchObject({ text: 'Laptops under ₹1 lakh' })
  expect(out.warn).not.toHaveBeenCalled()
  ui.destroy()
})

it('retains a native getter menu when only the result text changes', async () => {
  const out = { log: vi.fn(), table: vi.fn(), warn: vi.fn(), groupCollapsed: vi.fn(), groupEnd: vi.fn() }
  const ui = createConsoleUI({ console: out, interactive: () => false })
  ui.render(examples.Laptops)
  const menu = out.log.mock.calls.at(-1)![2]
  ui.patch('heading = CardHeader("Same filters")')
  expect(out.log.mock.calls.filter(([format]) => format.includes('%o'))).toHaveLength(1)
  void menu['16 GB or more']
  await vi.waitFor(() => expect(ui.state.$pro).toBe(true))
  ui.destroy()
})

it('puts row buttons after their table, named after the row', async () => {
  const onAction = vi.fn()
  const ui = createConsoleUI({ frameOnly: true, onAction })
  ui.render(`root = Table([
  Col("Incident", ["INC-1", "INC-2"]),
  Col("Action", [Button("View", @ToAssistant("Open INC-1")), Button("View")])
])`)
  const kinds = ui.frame.blocks.map((b) => b.kind)
  expect(kinds.indexOf('table')).toBeLessThan(kinds.indexOf('control'))
  expect(ui.frame.controls.map((c) => c.label)).toEqual(['View · INC-1', 'View · INC-2'])
  await ui.click(ui.frame.controls[1].id)
  expect(onAction.mock.calls[0][0].humanFriendlyMessage).toBe('View · INC-2')
})

it('shows a switch as on or off, not as a choice', () => {
  const ui = createConsoleUI({ frameOnly: true })
  ui.render(
    [
      'root = Form("f", btns, [FormControl("Maintenance", SwitchGroup("maintenance", [SwitchItem("Maintenance mode", "Pause traffic", "on")]))])',
      'btns = Buttons([Button("Save")])',
    ].join('\n'),
  )
  const choice = ui.frame.controls[0].field!.choices![0]
  expect(choice).toMatchObject({ label: 'Maintenance mode', selected: false, toggle: true })
})

it('renders a program again with the values the person had changed', async () => {
  const { ui } = setup()
  ui.render(examples.Traffic)
  await ui.click('monthly')
  expect(ui.state.$range).toBe('30d')
  const saved = ui.snapshot()
  ui.render(examples.Laptops)
  ui.render(examples.Traffic, saved)
  expect(ui.state.$range).toBe('30d')
  expect(ui.frame.blocks.some((b) => b.kind === 'table' && b.rows[0].Visitors === 25430)).toBe(true)
})

describe('cards and data display', () => {
  const frame = (program: string) => {
    const ui = createConsoleUI({ frameOnly: true })
    ui.render(program)
    expect(ui.errors).toEqual([])
    return ui.frame
  }
  const texts = (program: string) => frame(program).blocks.flatMap((b) => (b.kind === 'text' ? [b] : []))

  it('shows a BoldText value as strong text that opens no section, and spaces the cards', () => {
    const blocks = texts(
      'root = CompositeCardBlock([CompositeCardItem("a",Text("text","Pencil"),[BoldText("text","Graphite")]),CompositeCardItem("b",Text("text","Pen"),[BoldText("text","Ink")])])',
    )
    expect(blocks.map((b) => [b.text, b.tone, !!b.gap])).toEqual([
      ['Pencil', 'text', false],
      ['Graphite', 'strong', false],
      ['Pen', 'text', true],
      ['Ink', 'strong', false],
    ])
    // Each card's blocks share a cell of one grid, two per row.
    expect(blocks.map((b) => b.cell?.index)).toEqual([0, 0, 1, 1])
    expect(new Set(blocks.map((b) => b.cell?.grid)).size).toBe(1)
    expect(blocks[0].cell?.columns).toBe(2)
  })

  it('puts three context cards in a row unless maxPerRow says otherwise', () => {
    const items =
      '[ContextCardItem("a","Today","In the **office**"),ContextCardItem("b","Tomorrow","Remote")]'
    const blocks = texts(`root = ContextCardBlock(${items})`)
    expect(blocks[0].cell?.columns).toBe(3)
    // A small muted title over a bold body, without Markdown marks.
    expect(blocks.slice(0, 2).map((b) => [b.text, b.tone])).toEqual([
      ['Today', 'muted'],
      ['In the office', 'strong'],
    ])
    // maxPerRow is not in the signature, but a component tree may still carry it.
    const node = (typeName: string, props: Record<string, unknown>) => ({
      type: 'element' as const,
      typeName,
      props,
      partial: false,
    })
    const view = { isStreaming: false, store: { get: () => undefined } } as any
    const tree = node('ContextCardBlock', {
      items: [node('ContextCardItem', { title: 'Today', body: 'Office' })],
      maxPerRow: 4,
    })
    expect(layout(tree as any, view, new Map()).blocks[0].cell?.columns).toBe(4)
  })

  it('shows a metric as value, signed trend and a small muted subtext', () => {
    const [up] = texts('root = MetricIndicatorInline("$210","orders",{direction:"up",value:8})')
    expect(up.tone).toBe('metric')
    expect(up.runs).toEqual([
      { text: '$210' },
      { text: '+8%', tone: 'strong' },
      { text: 'orders', tone: 'muted' },
    ])
    const [down] = texts('root = MetricIndicatorInline("41 ms","p95",{direction:"down",value:3})')
    expect(down.runs?.[1].text).toBe('−3%')
    const [price, below] = texts(
      'root = MetricIndicatorWithStrikethrough("$19","sale","$25",{direction:"down",value:24})',
    )
    expect(price.runs).toEqual([
      { text: '$19' },
      { text: '$25', tone: 'muted', strike: true },
      { text: '−24%', tone: 'strong' },
    ])
    // Without styles, the old price still reads as old.
    expect(price.text).toBe('$19  was $25  −24%')
    expect(below).toMatchObject({ text: 'sale', tone: 'muted' })
  })

  it('mutes subtext and marks a metric subtext with its direction', () => {
    const [plain, rise, fall] = texts(
      'root = Stack([Text("text","Visitors","this week"),BoldText("number","8,320","+12%","metric"),Text("text","Errors","-4%","metric")])',
    )
    expect(plain.runs).toEqual([{ text: 'Visitors' }, { text: 'this week', tone: 'muted' }])
    expect(rise.runs).toEqual([
      { text: '8,320', number: true },
      { text: '▲ +12%', tone: 'muted' },
    ])
    expect(fall.runs?.[1].text).toBe('▼ -4%')
  })

  it('puts a snippet label and value on one row, and names card actions after the card', async () => {
    const onAction = vi.fn()
    const ui = createConsoleUI({ frameOnly: true, onAction })
    ui.render(
      'root = SnippetCardBlock([SnippetCardItem("one",IconText(Icon("sun"),"info","m","Monday"),BoldText("text","Warm")),SnippetCardItem("two",IconText(Icon("cloud"),"info","m","Tuesday"),BoldText("text","Cool"))], "grid", true, Action([@ToAssistant()]))',
    )
    const [monday] = ui.frame.blocks
    expect(monday).toMatchObject({
      kind: 'text',
      runs: [{ text: '☀', tone: 'accent' }, { text: 'Monday' }],
      aside: { text: 'Warm', tone: 'strong' },
    })
    expect(ui.frame.controls.map((c) => c.label)).toEqual(['Monday', 'Tuesday'])
    // The card's action shares its cell.
    const control = ui.frame.blocks.find((b) => b.kind === 'control')!
    expect(control.cell).toMatchObject({ index: 0 })
    await ui.click(ui.frame.controls[1].id)
    expect(onAction.mock.calls[0][0].humanFriendlyMessage).toBe('Tuesday')
    // A message of the program's own is kept.
    ui.render(
      'root = ContextCardBlock([ContextCardItem("a","Today","Office")], "grid", true, Action([@ToAssistant("Plan my day")]))',
    )
    expect(ui.frame.controls[0].label).toBe('Today')
    await ui.click(ui.frame.controls[0].id)
    expect(onAction.mock.calls[1][0].humanFriendlyMessage).toBe('Plan my day')
  })

  it('shows a visual card tag before its body', () => {
    const blocks = texts(
      'root = VisualCardBlock([VisualCardItem(BoldText("text","Forest"),"a",null,Tag("New",null,"sm","info"))])',
    )
    expect(blocks.map((b) => b.text)).toEqual(['ⓘ  New', 'Forest'])
  })

  it('draws tags as chips with distinct variants', () => {
    const blocks = texts(
      'root = Stack([Tag("Plain"),Tag("Note",null,"sm","info"),Tag("Done",null,"sm","success"),Tag("Low",null,"sm","warning"),Tag("Down",null,"sm","danger"),TagBlock(["OpenUI","Browser"])])',
    )
    expect(blocks.map((b) => b.runs)).toEqual([
      [{ text: 'Plain', chip: 'neutral' }],
      [{ text: 'ⓘ  Note', chip: 'info' }],
      [{ text: '✓  Done', chip: 'success' }],
      [{ text: '!  Low', chip: 'warning' }],
      [{ text: '!  Down', chip: 'danger' }],
      [
        { text: 'OpenUI', chip: 'neutral' },
        { text: 'Browser', chip: 'neutral' },
      ],
    ])
    expect(blocks.every((b) => b.tone === 'tag')).toBe(true)
  })

  it('marks image list items with a square or the picture, never the URL', () => {
    const blocks = texts(
      'root = ListBlock([ListItem("Dawn","Daybreak",{src:"https://example.org/dawn.jpg",alt:"Dawn"}),ListItem("Dot","Tiny",{src:"data:image/png;base64,AAAA",alt:"Dot"})],"image")',
    )
    expect(blocks.map((b) => b.text)).toEqual(['▣  Dawn', 'Daybreak', '▣  Dot', 'Tiny'])
    expect(JSON.stringify(blocks)).not.toContain('example.org')
    expect(blocks[2].runs?.[0]).toEqual({ text: '', image: 'data:image/png;base64,AAAA' })
    // A numbered list keeps its numbers.
    expect(texts('root = ListBlock([ListItem("Keyboard","In stock")],"number")')[0].text).toBe(
      '1.  Keyboard',
    )
  })

  it('shows entity rows as a label and a right-aligned value, without header and footer when small', () => {
    const source = (size: string) =>
      `root = EntityList([{left:"Subtotal",right:"1,200",rightVariant:"number"}],"${size}",{left:"Item",right:"Price"},{left:"Total",right:"1,290"})`
    const rows = texts(source('default'))
    expect(rows.map((b) => [b.runs?.[0].text, b.aside?.text, b.tone])).toEqual([
      ['Item', 'Price', 'subheading'],
      ['Subtotal', '1,200', 'text'],
      ['Total', '1,290', 'strong'],
    ])
    expect(rows[1].aside).toEqual({ text: '1,200', number: true })
    expect(texts(source('small')).map((b) => b.runs?.[0].text)).toEqual(['Subtotal'])
  })

  it('draws common icon names as symbols rather than bullets', () => {
    const names = [
      'sun',
      'cloud',
      'calendar',
      'clock',
      'user',
      'mail',
      'phone',
      'home',
      'settings',
      'map-pin',
      'search',
      'dollar-sign',
    ]
    const blocks = texts(`root = Stack([${names.map((n) => `Icon("${n}")`).join(',')}])`)
    expect(blocks.map((b) => b.text)).toEqual([
      '☀',
      '☁',
      '▦',
      '◷',
      '☺',
      '✉',
      '☎',
      '⌂',
      '⚙',
      '⌖',
      '⌕',
      '$',
    ])
  })
})

it('prints field captions, hints and button symbols in the native console', () => {
  const { ui, out } = setup()
  ui.render(
    [
      'root = Form("f", Buttons([IconButton("Search", Icon("search"))]), [FormControl("Workshop", RadioGroup("topic", [RadioItem("Tools", "Tool calls", "tools")], null, {required: true}))])',
    ].join('\n'),
  )
  const lines = out.log.mock.calls.map((c) =>
    c
      .slice(1)
      .filter((x) => typeof x === 'string')
      .join(' '),
  )
  expect(lines.some((l) => l.includes('Workshop *') && l.includes('○ Tools — Tool calls'))).toBe(true)
  // The description is printed once, in the field's text.
  expect(lines.filter((l) => l.includes('Tool calls'))).toHaveLength(1)
  expect(lines.some((l) => l.includes('⌕ Search'))).toBe(true)
})
describe('Card argument order', () => {
  it('reads Stack order on a Card as the direction and gap the model meant', () => {
    expect(cardOrder('c = Card([a, Stack([b], "row")], "column", "m")')).toBe(
      'c = Card([a, Stack([b], "row")], "card", "column", "m")',
    )
    expect(cardOrder('c = Card([a], "row")\nd = Card([b], "sunk", "row")')).toBe(
      'c = Card([a], "card", "row")\nd = Card([b], "sunk", "row")',
    )
    // Text and other components stay as written.
    const kept = [
      't = TextContent("Card([a], \\"row\\")")',
      'h = CardHeader("Card", "row")',
      's = Stack([Card([a])], "row")',
      'c = Card([TextContent("x, y")], "clear")',
    ].join('\n')
    expect(cardOrder(kept)).toBe(kept)
  })
  it('draws a Card written in Stack order without skipped values', () => {
    const { ui, out } = setup()
    ui.render('root = Stack([card])\ncard = Card([header, note], "column", "m")\nheader = CardHeader("Front page")\nnote = TextContent("Hello")')
    expect(ui.errors).toEqual([])
    expect(out.warn).not.toHaveBeenCalled()
    expect(ui.source).toContain('Card([header, note], "column", "m")')
  })
})

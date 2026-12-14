import { expect, describe, it, vi } from 'vitest'
import { createConsoleUI } from '../src'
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
  expect(ui.frame.blocks[0]).toMatchObject({ kind: 'text', text: 'Dot  https://example.org/dot.png' })
  ui.render('root = Image("Dot","data:image/svg+xml;base64,AAAA")')
  expect(ui.frame.blocks[0]).toMatchObject({ kind: 'text', text: 'Dot' })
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
    tone: 'success',
    text: expect.stringContaining('US East · 24 ms'),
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

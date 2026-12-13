import { expect, it, vi } from 'vitest'
import { createConsoleChat, type ChatOptions } from '../src'
import { replyFor, templates, templateNames } from '../demo/requests'

function setup(respond: ChatOptions['respond'] = replyFor) {
  const log = vi.fn(),
    clear = vi.fn()
  const ui = createConsoleChat({
    console: { log, table: vi.fn(), warn: vi.fn(), groupCollapsed: vi.fn(), groupEnd: vi.fn() },
    clear,
    respond,
    templates: templateNames.map((name) => ({
      label: templates[name].title,
      prompt: templates[name].prompt,
    })),
    tools: { health: async ({ region }) => ({ region, latency: 24 }) },
  })
  const svg = () => {
    const url = String(log.mock.lastCall?.[1]).match(/base64,([\w+/=]+)/)
    return Buffer.from(url![1], 'base64').toString()
  }
  return { ui, log, clear, svg }
}

it('prints one self-contained screen without prompting, clearing or logging action objects', async () => {
  const { ui, log, clear, svg } = setup()
  await ui.ask('compare laptops')
  expect(log).toHaveBeenCalledTimes(1)
  expect(svg()).toContain('Lite 13')
  expect(svg()).toContain('<image')
  await ui.ask('only 16 GB')
  expect(svg()).not.toContain('Lite 13')
  expect(ui.state.$pro).toBe(true)
  await ui.ask('make it a line chart')
  expect(ui.source).toContain('LineChart')
  expect(ui.state.$pro).toBe(true)
  expect(clear).not.toHaveBeenCalled()
  ui.start()
  await ui.key('ArrowDown')
  expect(clear).toHaveBeenCalledTimes(2)
  ui.pause()
  await ui.key('Enter')
  expect(clear).toHaveBeenCalledTimes(2)
})

it('composes components, appends new ones, and draws data supplied by the user', async () => {
  const { ui, svg } = setup()
  await ui.ask('show a radar chart and a table')
  expect(ui.frame.blocks.map((b) => b.kind)).toEqual(['chart', 'table'])
  await ui.ask('add a slider')
  expect(ui.frame.controls[0].field?.slider).toBeDefined()
  expect(ui.errors).toEqual([])
  await ui.ask('plot orders: Mon 12, Tue 25, Wed 19')
  expect(ui.frame.blocks.find((b) => b.kind === 'table')?.rows[1]).toEqual({ Label: 'Tue', orders: 25 })
  expect(svg()).toContain('orders')
  await ui.ask('make it a bar chart')
  expect(ui.source).toContain('BarChart')
  expect(ui.source).toContain('[12,25,19]')
})

it('browses the catalog with the keyboard, edits a request and restores a prior program', async () => {
  const { ui, svg } = setup()
  ui.start()
  ui.insert('/radar')
  expect(svg()).toContain('RadarChart')
  await ui.key('Enter')
  expect(ui.source).toContain('RadarChart')
  ui.insert('trffic')
  await ui.key('Home')
  await ui.key('ArrowRight')
  await ui.key('ArrowRight')
  await ui.key('a')
  await ui.key('Enter')
  expect(ui.source).toContain('Site traffic')
  await ui.ask('/history')
  await ui.key('ArrowDown')
  await ui.key('Enter')
  expect(ui.source).toContain('RadarChart')
  await ui.ask('/source')
  expect(svg()).toContain('root = RadarChart')
  await ui.key('Escape')
  expect(svg()).toContain('<image')
})

it('applies field assignments, choices and validation in the same session', async () => {
  const { ui, svg } = setup()
  await ui.ask('book a workshop')
  await ui.ask('Confirm booking')
  expect(svg()).toMatch(/required/i)
  await ui.ask('email = demo@example.org')
  await ui.ask('Tool calls')
  await ui.ask('seats = 2')
  await ui.ask('Confirm booking')
  expect(ui.state.$sent).toBe(true)
  expect(ui.frame.controls.slice(0, 3).map((c) => c.field?.value)).toEqual([
    'demo@example.org',
    'tools',
    [2],
  ])
})

it('never treats text as SVG, CSS or console format arguments', async () => {
  const { ui, svg } = setup()
  ui.start()
  ui.insert('<script>alert(1)</script>%c')
  expect(svg()).toContain('&lt;script&gt;')
  expect(svg()).not.toContain('<script>')
  await ui.ask('root = TextContent("</text><image href=evil>")')
  expect(svg()).toContain('&lt;image href=evil&gt;')
  expect(svg()).not.toContain('<image')
})

it('paints partial streams, stops on Escape and rejects late chunks', async () => {
  let resume!: () => void
  const gate = new Promise<void>((resolve) => {
    resume = resolve
  })
  const { ui, svg } = setup(async () => ({
    source: (async function* () {
      yield 'root = Card([title, later])\ntitle = TextContent("Progress")\n'
      await gate
      yield 'later = TextContent("Too late")'
    })(),
  }))
  ui.start()
  const task = ui.ask('test')
  await vi.waitFor(() => expect(svg()).toContain('Progress'))
  expect(svg()).toContain('Streaming')
  await ui.key('Escape')
  expect(svg()).toContain('Stopped.')
  resume()
  await task
  expect(ui.source).toBe('')
  expect(svg()).not.toContain('Too late')
})

it('paginates long content and navigates to controls outside the first page', async () => {
  const { ui, svg } = setup()
  ui.start()
  await ui.ask('root = Stack([' + 'TextContent("A long row"),'.repeat(25) + 'Button("Last action")])')
  expect(svg()).toContain('1 of 2')
  await ui.key('ArrowDown')
  expect(svg()).toContain('Last action')
  await ui.key('PageUp')
  expect(svg()).not.toContain('Last action')
})

it.each(templateNames)('routes the %s tile to its own program', async (name) => {
  const { ui } = setup()
  await ui.ask(templates[name].prompt)
  expect(ui.errors).toEqual([])
  expect(ui.source).toContain('Card(')
})

it('uses short columns in a bottom dock and supports a text-only fallback', async () => {
  const log = vi.fn()
  const ui = createConsoleChat({
    console: { log, table: vi.fn(), warn: vi.fn(), groupCollapsed: vi.fn(), groupEnd: vi.fn() },
    respond: replyFor,
    clear: vi.fn(),
    viewport: () => ({ landscape: true, maxWidth: 1100 }),
  })
  await ui.ask('compare laptops')
  const data = log.mock.lastCall![1].match(/base64,([\w+/=]+)/)[1]
  const svg = Buffer.from(data, 'base64').toString()
  expect(svg).toMatch(/viewBox="0 0 1536 2\d\d"/)
  expect(svg).toContain('Lite 13')
  expect(svg).toContain('<image')
  ui.mode('compact')
  expect(log.mock.lastCall![1]).toContain('Lite 13')
  expect(log.mock.lastCall![1]).not.toContain('base64')
})

it('masks draft and saved password fields', async () => {
  const { ui, svg } = setup()
  ui.start()
  await ui.ask('root = Input("sample","Test","password")')
  await ui.key('ArrowDown')
  await ui.key('Enter')
  ui.insert('private-test')
  expect(svg()).not.toContain('private-test')
  await ui.key('Enter')
  expect(svg()).not.toContain('private-test')
  ui.destroy()
  expect(ui.isActive()).toBe(false)
})

it('disposes an outstanding request before a late reply can draw', async () => {
  const { ui, log } = setup(
    () =>
      new Promise((resolve) => setTimeout(() => resolve({ source: 'root = TextContent("late")' }), 15)),
  )
  const task = ui.ask('query')
  ui.destroy()
  await task
  expect(ui.source).toBe('')
  expect(log).not.toHaveBeenCalled()
})

function transcript() {
  const log = vi.fn()
  const ui = createConsoleChat({
    console: { log, table: vi.fn(), warn: vi.fn(), groupCollapsed: vi.fn(), groupEnd: vi.fn() },
    respond: replyFor,
    interactive: true,
    templates: templateNames.map((name) => ({
      label: templates[name].title,
      prompt: templates[name].prompt,
    })),
  })
  const latest = () => log.mock.calls.findLast(([format]) => format.includes('%o'))![2]
  const screens = () => log.mock.calls.filter(([format]) => format === '%c ')
  return { ui, log, latest, screens }
}

it('keeps the latest menu live across blur and ignores stale or disposed actions', async () => {
  vi.useFakeTimers()
  try {
    const { ui, latest } = transcript()
    ui.menu()
    const templates = latest()
    void templates['Laptop comparison']
    await vi.runAllTimersAsync()
    expect(ui.state.$pro).toBe(false)
    ui.start()
    const filters = latest()
    ui.pause()
    void filters['16 GB or more']
    await vi.runAllTimersAsync()
    expect(ui.state.$pro).toBe(true)
    void filters['All models']
    void templates['Site traffic']
    await vi.runAllTimersAsync()
    expect(ui.state.$pro).toBe(true)
    void latest()['All models']
    ui.destroy()
    await vi.runAllTimersAsync()
    expect(ui.source).toBe('')
    expect(ui.errors).toEqual([])
  } finally {
    vi.useRealTimers()
  }
})

it('runs form actions through the native menu, including validation, choices and slider steps', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('prompt', () => 'reader@example.org')
  try {
    const { ui, latest, screens } = transcript()
    await ui.ask('book a workshop')
    async function press(label: string) {
      const menu = latest()
      void menu[label]
      await vi.runAllTimersAsync()
      // Comparing the objects deeply would invoke their getters.
      expect(latest() !== menu).toBe(true)
    }
    await press('Confirm booking')
    const svg = Buffer.from(
      screens()
        .at(-1)![1]
        .match(/base64,([\w+/=]+)/)[1],
      'base64',
    ).toString()
    expect(svg).toMatch(/required/)
    await press('Edit email')
    await press('topic · Tool calls')
    await press('seats · + 1')
    await press('Confirm booking')
    expect(ui.state.$sent).toBe(true)
    expect(ui.frame.controls.slice(0, 3).map((c) => c.field?.value)).toEqual([
      'reader@example.org',
      'tools',
      [2],
    ])
  } finally {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  }
})

it('coalesces keyboard drafts, masks passwords and cancels pending output when paused', async () => {
  vi.useFakeTimers()
  try {
    const { ui, log, screens } = transcript()
    ui.start()
    for (const c of 'compare laptops') await ui.key(c)
    await vi.advanceTimersByTimeAsync(200)
    expect(log).toHaveBeenCalledTimes(2)
    expect(log.mock.lastCall![1]).toContain('compare laptops')
    expect(screens()).toHaveLength(0)
    await ui.key('Enter')
    await ui.key('ArrowDown')
    await ui.key('ArrowDown')
    expect(screens()).toHaveLength(1)
    await ui.ask('root = Input("sample","Test","password")')
    await ui.key('ArrowDown')
    await ui.key('Enter')
    ui.insert('secret')
    await vi.advanceTimersByTimeAsync(200)
    expect(log.mock.lastCall![1]).toContain('••••••')
    ui.insert('more')
    ui.pause()
    const count = log.mock.calls.length
    await vi.runAllTimersAsync()
    expect(log).toHaveBeenCalledTimes(count)
  } finally {
    vi.useRealTimers()
  }
})

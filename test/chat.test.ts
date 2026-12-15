import { describe, expect, it, vi } from 'vitest'
import { createConsoleChat, type ChatOptions } from '../src'
import { correction, smooth } from '../src/chat'
import { replyFor, templates, templateNames } from '../demo/requests'

function setup(respond: ChatOptions['respond'] = replyFor, more: Partial<ChatOptions> = {}) {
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
    ...more,
  })
  const svg = () => {
    const url = String(log.mock.lastCall?.[1]).match(/base64,([\w+/=]+)/)
    return Buffer.from(url![1], 'base64').toString()
  }
  return { ui, log, clear, svg }
}

it('appends one full-height screen per update without clearing or prompting', async () => {
  const { ui, log, clear, svg } = setup()
  await ui.ask('compare laptops')
  // Without DevTools formatters, the clickable attempt is an inert object above the picture.
  expect(log).toHaveBeenCalledTimes(2)
  expect(log.mock.calls[0][1]).toContain('padding-left:99%')
  // The spacer and the picture together are as tall as the Console, not a whole window more.
  expect(log.mock.calls[1][1]).toMatch(/^padding-top:max\(0px, calc\(50vh - min\(/)
  expect(log.mock.calls[1][1]).toContain('center bottom / contain')
  expect(svg()).toContain('Lite 13')
  // DevTools may just be closed, so the picture does not yet ask to turn formatters on.
  expect(svg()).not.toContain('Enable custom formatters')
  expect(svg()).toContain('<image')
  await ui.ask('only 16 GB')
  expect(svg()).not.toContain('Lite 13')
  expect(ui.state.$pro).toBe(true)
  await ui.ask('make it a line chart')
  expect(ui.source).toContain('LineChart')
  expect(ui.state.$pro).toBe(true)
  ui.start()
  await ui.key('ArrowDown')
  // Someone is using the picture: now it says how to make it clickable.
  expect(svg()).toContain('Enable custom formatters')
  for (const c of 'abc') ui.insert(c)
  const before = log.mock.calls.length
  ui.pause()
  await ui.key('Enter')
  expect(log.mock.calls.length).toBe(before + 1)
  expect(clear).not.toHaveBeenCalled()
})

it('releases old frames once, before a request, after 150 frames', async () => {
  const { ui, clear } = setup()
  ui.start()
  for (let i = 0; i < 160; i++) ui.insert(i.toString(36).at(-1)!)
  expect(clear).not.toHaveBeenCalled()
  await ui.key('Enter')
  expect(clear).toHaveBeenCalledTimes(1)
  ui.insert('b')
  await ui.key('Enter')
  expect(clear).toHaveBeenCalledTimes(1)
})

// Mimic Chrome with custom formatters enabled: format objects while logging.
function devtools(enabled = true) {
  type Node = string | [string, Record<string, any>, ...Node[]]
  const formatters = () => (globalThis as { devtoolsFormatters?: any[] }).devtoolsFormatters ?? []
  const text = (node: Node | undefined): string =>
    typeof node === 'string'
      ? node
      : node
        ? node
            .slice(2)
            .map((n) => text(n as Node))
            .join('')
        : ''
  const views: { text: string; buttons: [string, object][] }[] = []
  function format(object: object) {
    const f = formatters().find((f) => f.header(object))
    if (!f) return
    const header: Node = f.header(object)
    const buttons: [string, object][] = []
    const walk = (node: Node) => {
      if (typeof node === 'string') return
      if (node[0] === 'object') {
        const inner = formatters().find((f) => f.header(node[1].object))
        if (inner?.hasBody(node[1].object))
          buttons.push([text(inner.header(node[1].object)), node[1].object])
      } else node.slice(2).forEach((n) => walk(n as Node))
    }
    walk(header)
    return { text: text(header), buttons }
  }
  const log = vi.fn((...args: unknown[]) => {
    const object = args.find((arg) => typeof arg === 'object')
    const view = enabled && object && format(object as object)
    if (view) views.push(view)
  })
  async function click(label: string) {
    const token = views.at(-1)!.buttons.find(([name]) => name.includes(label))?.[1]
    expect(token, label).toBeDefined()
    formatters()
      .find((f) => f.hasBody(token))!
      .body(token)
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
  const ui = createConsoleChat({
    console: { log, table: vi.fn(), warn: vi.fn(), groupCollapsed: vi.fn(), groupEnd: vi.fn() },
    respond: replyFor,
    templates: templateNames.map((name) => ({
      label: templates[name].title,
      prompt: templates[name].prompt,
      glyph: 'bars' as const,
    })),
  })
  return { ui, log, views, click, format, enable: () => (enabled = true) }
}

it('draws clickable buttons in place when DevTools formats objects', async () => {
  const { ui, log, views, click } = devtools()
  ui.menu()
  expect(log).toHaveBeenCalledTimes(1)
  expect(views.at(-1)!.text).toContain('What would you like to see?')
  await click('Laptop comparison')
  await vi.waitFor(() => expect(views.at(-1)!.text).toContain('Lite 13'))
  await click('16 GB or more')
  await vi.waitFor(() => expect(ui.state.$pro).toBe(true))
  expect(views.at(-1)!.text).not.toContain('Lite 13')
  expect(views.at(-1)!.buttons.map(([name]) => name)).toContain('Templates')
  // A stale control from an older frame acts on the newest program.
  await click('All models')
  await vi.waitFor(() => expect(ui.state.$pro).toBe(false))
  // Every update is the formatted screen. No picture, no clear.
  expect(log.mock.calls.every((call) => !String(call[1]).includes('base64'))).toBe(true)
  await click('Templates')
  expect(views.at(-1)!.text).toContain('What would you like to see?')
})

it('offers History and Source as soon as the first answer is done', async () => {
  const { ui, views } = devtools()
  ui.menu()
  await ui.ask('BarChart')
  const buttons = () => views.at(-1)!.buttons.map(([name]) => name)
  // The answer draws before it joins the history. The finished screen still offers it.
  expect(buttons()).toEqual(expect.arrayContaining(['History', 'Source']))
  await ui.ask('compare laptops')
  expect(buttons()).toEqual(expect.arrayContaining(['‹ Back', 'History', 'Source']))
})

it('edits text, picks options and steps sliders by clicking', async () => {
  const { ui, views, click } = devtools()
  await ui.ask('book a workshop')
  const values = () => ui.frame.controls.slice(0, 3).map((c) => c.field?.value)
  await click('Tool calls')
  await click('+')
  await vi.waitFor(() => expect(values().slice(1)).toEqual(['tools', [2]]))
  await click('Edit')
  expect(views.at(-1)!.text).toContain('Type on the page, or ask`value` in the Console')
  ui.start()
  for (const c of 'reader@example.org') ui.insert(c)
  // Typed text is drawn together, once, in clickable mode.
  const drawn = views.length
  await vi.waitFor(() => expect(views.at(-1)!.text).toContain('reader@example.org'))
  expect(views.length).toBe(drawn + 1)
  await ui.key('Enter')
  expect(values()).toEqual(['reader@example.org', 'tools', [2]])
  await click('Confirm booking')
  await vi.waitFor(() => expect(ui.state.$sent).toBe(true))
})

it('switches to clickable buttons when DevTools formats a stored message later', async () => {
  const { ui, log, views, format, enable } = devtools(false)
  ui.menu()
  expect(log).toHaveBeenCalledTimes(2)
  enable()
  // DevTools opens and formats the earlier, stored object.
  format(log.mock.calls[0][2] as object)
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(log).toHaveBeenCalledTimes(3)
  expect(views.at(-1)!.buttons.some(([name]) => name.includes('Laptop comparison'))).toBe(true)
  ui.destroy()
})

it('tries the clickable screen again when DevTools opens without formatting stored messages', () => {
  const { ui, log, views, enable } = devtools(false)
  ui.menu()
  // Without formatters, each resize tries the card again under the picture.
  ui.resize()
  expect(log).toHaveBeenCalledTimes(4)
  expect(views).toHaveLength(0)
  enable()
  // Docking DevTools resizes the page. Chrome replays old messages unformatted.
  ui.resize()
  expect(views.at(-1)!.buttons.some(([name]) => name.includes('Site traffic'))).toBe(true)
  // Opening undocked DevTools takes focus instead.
  const again = devtools(false)
  const host = new EventTarget() as unknown as Window
  again.ui.attach(host)
  again.ui.menu()
  again.enable()
  host.dispatchEvent(new Event('blur'))
  expect(again.views.at(-1)!.buttons.length).toBeGreaterThan(0)
  ui.destroy()
  again.ui.destroy()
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

it('returns to the screen it replaced, as left, when a stream is stopped', async () => {
  let resume!: () => void
  const gate = new Promise<void>((resolve) => {
    resume = resolve
  })
  const { ui, svg } = setup(async (text) => {
    if (text !== 'planets') return replyFor(text, '')
    return {
      source: (async function* () {
        yield 'root = Card([title, later])\ntitle = TextContent("Planet comparison")\n'
        await gate
        yield 'later = TextContent("Too late")'
      })(),
    }
  })
  ui.start()
  await ui.ask('compare laptops')
  await ui.ask('16 GB or more')
  const laptops = ui.source
  const task = ui.ask('planets')
  await vi.waitFor(() => expect(svg()).toContain('Planet comparison'))
  await ui.key('Escape')
  expect(ui.source).toBe(laptops)
  expect(ui.state.$pro).toBe(true)
  expect(svg()).toContain('Stopped.')
  expect(svg()).toContain('compare laptops')
  expect(svg()).not.toContain('Lite 13')
  resume()
  await task
  expect(ui.source).toBe(laptops)
  expect(svg()).not.toContain('Too late')
})

it('says why a pasted program shows nothing', async () => {
  const { ui, svg } = setup()
  await ui.ask('root = Nonexistent("x")')
  expect(svg()).toContain('Unknown component')
  expect(svg()).toContain('/source shows the')
  expect(svg()).not.toContain('Available components')
  await ui.ask('root = Card([')
  expect(svg()).toContain('That answer had nothing to show.')
  // A model's message gives way to the values it got wrong.
  const live = setup(async () => ({ source: 'root = BarChart()', message: 'Generated live.' }))
  await live.ui.ask('chart please')
  expect(live.svg()).toContain('Skipped 2 invalid values in BarChart')
  expect(live.svg()).not.toContain('Generated live.')
})

it('starts a request for the person to finish, and says when it is busy', async () => {
  let answer = (_: { source: string }) => {}
  const respond = vi.fn(
    (_text: string) => new Promise<{ source: string }>((resolve) => (answer = resolve)),
  )
  const { ui, svg } = setup(respond)
  ui.stop()
  ui.compose('Show the weather in ', 'Type a city and press Enter.')
  expect(ui.isActive()).toBe(true)
  expect(svg()).toContain('Type a city and press Enter.')
  expect(svg()).toContain('Show the weather in')
  for (const c of 'Tokyo') ui.insert(c)
  const sent = ui.key('Enter')
  await vi.waitFor(() => expect(respond).toHaveBeenCalledTimes(1))
  expect(respond.mock.calls[0][0]).toBe('Show the weather in Tokyo')
  expect(ui.isBusy()).toBe(true)
  answer({ source: 'root = TextContent("Sunny")' })
  await sent
  expect(ui.isBusy()).toBe(false)
  expect(svg()).toContain('Sunny')
  // A new composition replaces what was typed, and Esc drops it.
  ui.compose('Show GitHub pull requests by ')
  for (const c of 'octo') ui.insert(c)
  ui.compose('Show the weather in ')
  await ui.key('Escape')
  await ui.key('Enter')
  expect(respond).toHaveBeenCalledTimes(1)
})

it('leaves a template that needs a name in the composer', async () => {
  const respond = vi.fn(async (_text: string) => ({ source: 'root = TextContent("ok")' }))
  const finish = 'Type a GitHub handle and press Enter.'
  const { ui, svg } = setup(respond, {
    templates: [{ label: 'GitHub PRs by…', prompt: 'Show GitHub pull requests by ', finish }],
  })
  ui.start()
  await ui.key('1')
  expect(respond).not.toHaveBeenCalled()
  expect(svg()).toContain(finish)
  for (const c of 'octocat') ui.insert(c)
  await ui.key('Enter')
  expect(respond.mock.calls[0][0]).toBe('Show GitHub pull requests by octocat')
  // Typing its number does the same.
  ui.menu()
  for (const c of '1') ui.insert(c)
  await ui.key('Enter')
  expect(respond).toHaveBeenCalledTimes(1)
  expect(svg()).toContain(finish)
})

it('keeps the last screen when an answer breaks off', async () => {
  let fail = false
  const { ui, svg } = setup((text, previous) =>
    fail
      ? {
          source: (async function* () {
            yield 'root = Stack([header\n'
            throw new Error('The model stopped before finishing. Try again.')
          })(),
        }
      : replyFor(text, previous),
  )
  await ui.ask('compare laptops')
  const laptops = ui.source
  fail = true
  await ui.ask('something new')
  expect(ui.source).toBe(laptops)
  expect(svg()).toContain('Lite 13')
  expect(svg()).toContain('The model stopped before finishing.')
})

describe('errors go back to the model', () => {
  // Card's second argument is its variant. Models often give it Stack's order.
  const program = [
    'root = Stack([card])',
    'card = Card([header, note], "column", "m")',
    'header = CardHeader("Front page")',
    'note = TextContent("Hello")',
  ].join('\n')
  const respond = async () => ({ source: program, message: 'Generated live.' })

  it('sends the errors and the program once, then merges the fixed statements', async () => {
    const correct = vi.fn(async () => ({ patch: 'card = Card([header, note], "card", "column", "m")' }))
    const { ui, svg } = setup(respond, { correct })
    await ui.ask('front page')
    expect(correct).toHaveBeenCalledTimes(1)
    const [request, previous, , errors] = correct.mock.calls[0] as unknown as Parameters<
      NonNullable<ChatOptions['correct']>
    >
    expect(previous).toBe(program)
    expect(errors.map((e) => e.path)).toEqual(['/variant', '/direction'])
    expect(request.split('\n')[0]).toBe('The program answers: front page')
    expect(request).toContain('- card = Card: field "/variant" expects one of')
    expect(request).toContain('Card(children: [...], variant?: "card" | "sunk" | "clear", direction?')
    expect(request).toContain('Return only the statements you change')
    expect(ui.errors).toEqual([])
    expect(ui.source).toContain('note = TextContent("Hello")')
    expect(ui.source).toContain('"card", "column", "m"')
    expect(svg()).toContain('Generated live. Fixed 2 invalid values in Card')
  })

  it('keeps the answer and its notice when there is no fix or the fix is worse', async () => {
    const none = setup(respond, { correct: async () => ({}) })
    await none.ui.ask('front page')
    expect(none.ui.source).toBe(program)
    expect(none.svg()).toContain('Skipped 2 invalid values in Card')
    const correct = vi.fn(async () => ({ source: 'card = Card([header, note], 1, 2, 3, 4)' }))
    const worse = setup(respond, { correct })
    await worse.ui.ask('front page')
    expect(correct).toHaveBeenCalledTimes(1)
    expect(worse.ui.source).toBe(program)
    expect(worse.svg()).toContain('Skipped 2 invalid values in Card')
  })

  it('does not ask to fix an answer that drew nothing', async () => {
    const correct = vi.fn(async () => ({ patch: 'root = TextContent("Made up")' }))
    const { ui, svg } = setup(async () => ({ source: 'root = Nonexistent("x")' }), { correct })
    await ui.ask('front page')
    expect(correct).not.toHaveBeenCalled()
    expect(svg()).toContain('Unknown component')
  })

  it('reads a streamed fix to the end and lists at most eight errors', async () => {
    const correct = async () => ({ source: smooth(['card = Card([header, ', 'note])\n']) })
    const { ui } = setup(respond, { correct })
    await ui.ask('front page')
    expect(ui.errors).toEqual([])
    const many = Array.from({ length: 12 }, (_, i) => ({
      source: 'parser' as const,
      code: 'type-mismatch' as const,
      message: 'value ' + i,
      statementId: 's' + i,
    }))
    expect(
      correction(many)
        .split('\n')
        .filter((line) => line.startsWith('- ')),
    ).toHaveLength(8)
  })
})

it('shows a program as an answer that quotes its request and goes back', async () => {
  const { ui, svg } = setup()
  ui.start()
  await ui.ask('compare laptops')
  await ui.ask('16 GB or more')
  const laptops = ui.source
  ui.show('Callout', 'root = Callout("info", "Saved", "Your draft is ready.")')
  expect(svg()).toContain('Your draft is ready.')
  expect(svg()).toContain('>Callout<')
  expect(svg()).not.toContain('compare laptops')
  ui.back()
  expect(ui.source).toBe(laptops)
  expect(ui.state.$pro).toBe(true)
  await ui.ask('/history')
  expect(svg()).toContain('>Callout<')
})

it('goes back to the screen a request started from while it streams', async () => {
  let resume!: () => void
  const gate = new Promise<void>((resolve) => {
    resume = resolve
  })
  const { ui, svg } = setup(async (text) => {
    if (text !== 'planets') return replyFor(text, '')
    return {
      source: (async function* () {
        yield 'root = Card([title])\ntitle = TextContent("Planet comparison")\n'
        await gate
      })(),
    }
  })
  ui.start()
  await ui.ask('site traffic')
  await ui.ask('compare laptops')
  const laptops = ui.source
  for (const press of [() => ui.back(), () => ui.ask('/back')]) {
    void ui.ask('planets')
    await vi.waitFor(() => expect(svg()).toContain('Planet comparison'))
    await press()
    expect(ui.source).toBe(laptops)
    expect(ui.canGoBack()).toBe(true)
  }
  resume()
  // Back from a finished screen still steps back, and clears what was typed.
  await ui.ask('/back')
  expect(ui.source).toContain('Site traffic')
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
  expect(log.mock.lastCall![1]).toMatch(/^padding-top:max\(0px, calc\(50vh - \d+px\)\)$/)
  expect(log.mock.lastCall![2]).toContain('Lite 13')
  expect(log.mock.lastCall![2]).not.toContain('base64')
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
  // The request is quoted at once. Nothing draws after destroy.
  const drawn = log.mock.calls.length
  ui.destroy()
  await task
  await new Promise((resolve) => setTimeout(resolve, 30))
  expect(ui.source).toBe('')
  expect(log).toHaveBeenCalledTimes(drawn)
})

it('presses on-screen targets with hint keys and shows the keys only while typing is possible', async () => {
  const { ui, svg } = setup()
  ui.menu()
  expect(svg()).not.toContain('1–9  press')
  ui.start()
  expect(svg()).toContain('1–9  press')
  await ui.key('1')
  expect(ui.source).toContain('$range')
  expect(ui.state.$range).toBe('7d')
  // The final screen offers keys as soon as the reply has drawn.
  expect(svg()).toContain('1–9  press')
  await ui.key('2')
  expect(ui.state.$range).toBe('30d')
  // A typed request still starts with a letter, and digits after it are text.
  for (const c of 'plot a: x 1') ui.insert(c)
  await ui.key('2')
  expect(ui.state.$range).toBe('30d')
})

it('uses two-digit hints when a screen has more than nine targets', async () => {
  const { ui } = setup()
  const buttons = Array.from(
    { length: 11 },
    (_, i) => `b${i} = Button("B${i}", Action([@Set($n, ${i})]))`,
  )
  await ui.ask(
    ['root = Stack([' + buttons.map((_, i) => 'b' + i).join(', ') + '])', '$n = 0', ...buttons].join(
      '\n',
    ),
  )
  ui.start()
  // 11–19 are the first nine targets, 21 and 22 the rest.
  await ui.key('2')
  await ui.key('2')
  expect(ui.state.$n).toBe(10)
  await ui.key('1')
  await ui.key('Escape')
  await ui.key('1')
  await ui.key('2')
  expect(ui.state.$n).toBe(1)
})

it('sends @ToAssistant and plain buttons as the next message', async () => {
  const program = [
    'root = Stack([dash, more, form])',
    'dash = Button("Show a Dashboard", @ToAssistant("Show me a sample dashboard"))',
    'more = Button("Learn More")',
    'form = Form("signup", Buttons([go]), [FormControl("Name", Input("name", "Your name"))])',
    'go = Button("Sign up", @ToAssistant("Sign me up"))',
  ].join('\n')
  const respond = vi.fn((_text: string, _previous: string) => ({ source: program }))
  const { ui, svg } = setup(respond)
  await ui.ask('welcome')
  ui.start()
  await ui.key('1')
  await vi.waitFor(() => expect(respond).toHaveBeenCalledTimes(2))
  expect(respond.mock.calls[1][0]).toBe('Show me a sample dashboard')
  expect(respond.mock.calls[1][1]).toBe(program)
  await vi.waitFor(() => expect(svg()).toContain('Show me a sample dashboard'))
  // A button without an action sends its label, and is not clicked again in a loop.
  await ui.key('2')
  await vi.waitFor(() => expect(respond).toHaveBeenCalledTimes(3))
  expect(respond.mock.calls[2][0]).toBe('Learn More')
  // A form button carries what was entered.
  await ui.ask('name = Ada')
  await ui.key('4')
  await vi.waitFor(() => expect(respond).toHaveBeenCalledTimes(4))
  expect(respond.mock.calls[3][0]).toBe('Sign me up\n\nForm signup:\nname: Ada')
  await new Promise((r) => setTimeout(r, 20))
  expect(respond).toHaveBeenCalledTimes(4)
})

it('lists every on-screen action in the Ctrl+K palette', async () => {
  const { ui, svg } = setup()
  await ui.ask(templates.Booking.prompt)
  ui.start()
  ui.openPalette()
  expect(svg()).toContain('Confirm booking')
  expect(svg()).toContain('Tool calls')
  for (const c of 'tool') ui.insert(c)
  await ui.key('Enter')
  await vi.waitFor(() => expect(ui.frame.controls[1].field?.value).toBe('tools'))
})

it('takes the keyboard when the page gains focus', () => {
  const { ui } = setup()
  const host = new EventTarget() as unknown as Window
  ui.attach(host)
  expect(ui.isActive()).toBe(false)
  host.dispatchEvent(new Event('focus'))
  expect(ui.isActive()).toBe(true)
  host.dispatchEvent(new Event('blur'))
  expect(ui.isActive()).toBe(false)
})

it('streams prose word by word with a caret and keeps paragraph breaks', async () => {
  const program =
    'root = Stack([intro])\nintro = MarkDownRenderer("First paragraph about stars and their long lives.\\n\\nSecond paragraph about **collapse**.\\n- one item")\n'
  async function* tokens() {
    for (let i = 0; i < program.length; i += 9) yield program.slice(i, i + 9)
  }
  const { ui, log } = setup(async () => ({ source: tokens() }))
  await ui.ask('stars')
  const pictures = log.mock.calls
    .map((call) => String(call[1]).match(/base64,([\w+/=]+)/)?.[1])
    .filter(Boolean)
    .map((data) => Buffer.from(data!, 'base64').toString())
  // Some frame shows the paragraph part written, ending on a whole word and a caret.
  expect(pictures.some((svg) => /First[^<]* ▍</.test(svg))).toBe(true)
  expect(pictures.some((svg) => /\w▍|▍\w/.test(svg))).toBe(false)
  // A bold mark whose pair has not arrived yet never shows.
  expect(pictures.some((svg) => svg.includes('**'))).toBe(false)
  expect(ui.source).not.toContain('▍')
  expect(ui.frame.blocks).toEqual([
    { kind: 'text', tone: 'text', text: 'First paragraph about stars and their long lives.' },
    { kind: 'text', tone: 'text', text: 'Second paragraph about collapse.', gap: true },
    { kind: 'text', tone: 'text', text: '•  one item' },
  ])
})

it('quotes the request and says it is thinking before the first chunk', async () => {
  let release = () => {}
  const { ui, svg } = setup(
    () => new Promise((resolve) => (release = () => resolve({ source: 'root = TextContent("ok")' }))),
  )
  ui.menu()
  const task = ui.ask('a quiet request')
  expect(svg()).toContain('a quiet request')
  expect(svg()).toContain('Thinking…')
  expect(svg()).toContain('Streaming…')
  expect(svg()).not.toContain('What would you like to see?')
  release()
  await task
  expect(svg()).not.toContain('Thinking…')
  expect(ui.frame.blocks[0]).toMatchObject({ text: 'ok' })
})

it('smooths bursts into whole words without losing text', async () => {
  const text = 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu'
  const pieces: string[] = []
  for await (const piece of smooth([text], undefined, { perSecond: 200, tick: 1, catchUp: 100 }))
    pieces.push(piece)
  expect(pieces.join('')).toBe(text)
  expect(pieces.length).toBeGreaterThan(3)
  for (const piece of pieces.slice(0, -1)) expect(piece).toMatch(/[\s,)\]]$/)
})

it('keeps the last screen when a streamed answer stops before anything can be drawn', async () => {
  const { ui, svg } = setup(async (text) => {
    if (text === 'first') return { source: 'root = TextContent("Moons per planet")' }
    async function* broken() {
      yield 'root = Stack([intro])\nintro = Card([\n  TabItem("jupiter", "'
    }
    return { source: broken(), message: 'Generated live.' }
  })
  await ui.ask('first')
  await ui.ask('only the gas giants')
  expect(ui.frame.blocks).toEqual([{ kind: 'text', tone: 'text', text: 'Moons per planet' }])
  expect(svg()).toContain('That answer had nothing to show')
  expect(svg()).toContain('first')
})

it('fills a field being edited with what is typed at the Console prompt', async () => {
  const { ui, views, click } = devtools()
  await ui.ask('book a workshop')
  await click('Edit')
  expect(ui.editingField()).toBe('email')
  expect(views.at(-1)!.text).toContain('ask`value` in the Console')
  await ui.ask('reader@example.org')
  expect(ui.editingField()).toBeUndefined()
  expect(ui.frame.controls[0].field?.value).toBe('reader@example.org')
})

it('draws labels, marks, hints and per-field errors in the picture', async () => {
  const program = [
    'root = Form("f", Buttons([send, cancel]), [who, topic])',
    'who = FormControl("Your email", Input("email", "", "email", {required: true}))',
    'topic = FormControl("Workshop", RadioGroup("topic", [RadioItem("Tools", "Tool calls", "tools"), RadioItem("UI", "", "ui")], "tools"))',
    'send = Button("Send", @ToAssistant("send"), "primary")',
    'cancel = Button("Drop", @Set($dropped, true), "secondary", "destructive")',
  ].join('\n')
  const { ui, svg } = setup(async () => ({ source: program }))
  await ui.ask('a form')
  expect(svg()).toContain('Your email *')
  expect(svg()).toContain('◉ Tools')
  expect(svg()).toContain('Tools — Tool calls')
  // A destructive button is drawn in red.
  expect(svg()).toContain('#ff7b72')
  await ui.ask('Send')
  expect(svg()).toContain('✕  This field is required')
  // A secondary button skips validation.
  await ui.ask('Drop')
  expect(ui.state.$dropped).toBe(true)
})

it("keeps a TextArea's line breaks and shows a Select's placeholder in the picture", async () => {
  const { createConsoleUI } = await import('../src')
  const { screen } = await import('../src/screen')
  const ui = createConsoleUI({ frameOnly: true })
  ui.render(
    'root = Stack([TextArea("notes", "Anything else"), Select("plan", [SelectItem("a", "A")], "Pick one")])',
  )
  ui.fill('notes', 'first\nsecond')
  const picture = screen({
    frame: ui.frame,
    active: false,
    prompt: '',
    input: '',
    cursor: 0,
    focus: -1,
    choice: 0,
    status: '',
    previousPrompt: '',
    sourceView: false,
    page: 0,
    mode: 'standard',
    landscape: false,
  })
  expect(picture.svg).toContain('>[ first<')
  expect(picture.svg).toContain('>second ]<')
  expect(picture.svg).toContain('>‹Pick one›<')
})

it('goes back to the previous answer as the person left it', async () => {
  const { ui, views, click } = devtools()
  await ui.ask('compare laptops')
  await click('16 GB or more')
  await vi.waitFor(() => expect(ui.state.$pro).toBe(true))
  expect(ui.canGoBack()).toBe(false)
  await ui.ask('show me a site traffic dashboard')
  expect(ui.source).toContain('AreaChart')
  expect(ui.canGoBack()).toBe(true)
  expect(views.at(-1)!.buttons.map(([name]) => name)).toContain('‹ Back')
  await click('‹ Back')
  // The laptops answer again, still filtered to 16 GB.
  expect(ui.source).toContain('Lite 13')
  expect(ui.state.$pro).toBe(true)
  expect(ui.canGoBack()).toBe(false)
  expect(views.at(-1)!.buttons.map(([name]) => name)).not.toContain('‹ Back')
  // And /back says when there is nothing left.
  await ui.ask('/back')
  expect(views.at(-1)!.text).toContain('Nothing to go back to yet.')
})

it('keeps the picture within the Console so frames stack to one whole height', () => {
  const log = vi.fn()
  const ui = createConsoleChat({
    console: { log, table: vi.fn(), warn: vi.fn(), groupCollapsed: vi.fn(), groupEnd: vi.fn() },
    clickable: false,
    respond: replyFor,
    templates: [],
    viewport: () => ({ landscape: true, maxWidth: 1800, width: 1800, height: 340 }),
  })
  ui.menu()
  const style = String(log.mock.lastCall![1])
  // The width is capped so the picture is at most 300px tall.
  expect(style).toMatch(/min\(1800px, 98%, \d+px\)/)
  expect(style).toMatch(/^padding-top:max\(0px, calc\(300px - min\(/)
})

it('stretches typed text in the picture to where the caret is drawn', async () => {
  const { ui, svg } = setup()
  ui.menu()
  ui.start()
  for (const c of 'abcdef') ui.insert(c)
  // Six characters at 9.63px each, whatever the monospace font measures.
  expect(svg()).toContain('textLength="57.8" lengthAdjust="spacingAndGlyphs"')
})

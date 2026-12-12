import { afterEach, expect, it, vi } from 'vitest'
import { createConsoleUI } from '../src'
import { examples } from '../demo/examples'
import { actionMenu } from '../src/formatters'

type Node = [string, { object?: object }, ...(Node | string)[]]
type Formatter = {
  header(object: object): Node | null
  hasBody(object: object): boolean
  body(object: object): Node | null
}
function nested(node: Node): object[] {
  if (node[0] === 'object') return [node[1].object!]
  return node.slice(2).flatMap((child) => (Array.isArray(child) ? nested(child as Node) : []))
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function setup() {
  vi.useFakeTimers()
  const registry: Formatter[] = []
  vi.stubGlobal('devtoolsFormatters', registry)
  const cards: Node[] = []
  const out = {
    log: vi.fn((format: string, _style: string, object: object) => {
      if (format.includes('%o')) {
        const header = registry[0]?.header(object)
        if (header) cards.push(header)
      }
    }),
    table: vi.fn(),
    warn: vi.fn(),
    groupCollapsed: vi.fn(),
    groupEnd: vi.fn(),
  }
  const ui = createConsoleUI({ interactive: true, console: out })
  function control(label: string) {
    const formatter = registry[0]
    const token = nested(cards.at(-1)!).find((token) => formatter.header(token)?.[2] === label)
    if (!token) throw Error('Missing ' + label)
    expect(formatter.hasBody(token)).toBe(true)
    return () => formatter.body(token)
  }
  async function press(label: string) {
    control(label)()
    await vi.runAllTimersAsync()
  }
  return { ui, out, registry, cards, control, press }
}

it('draws one card, reveals data without activating actions and filters on click', async () => {
  const { ui, out, cards, control, press } = setup()
  ui.render(examples.Laptops)
  expect(cards).toHaveLength(1)
  expect(out.table).not.toHaveBeenCalled()
  expect(JSON.stringify(control('Table · 3 rows')())).toContain('Lite 13')
  expect(ui.state.$pro).toBe(false)
  await press('16 GB or more')
  expect(ui.state.$pro).toBe(true)
  expect(JSON.stringify(control('Table · 2 rows')())).not.toContain('Lite 13')
  control('✓ 16 GB or more')
  await press('Enlarge chart')
  expect(JSON.stringify(cards.at(-1))).toContain('490px')
  await press('Fit chart')
  expect(JSON.stringify(cards.at(-1))).toContain('326px')
  await press('All models')
  expect(ui.state.$pro).toBe(false)
})

it('validates, reissues controls, and accepts input, choices and slider steps', async () => {
  const { ui, out, press } = setup()
  vi.stubGlobal('prompt', () => 'person@example.com')
  ui.render(examples.Booking)
  await press('Confirm booking')
  expect(out.warn).toHaveBeenCalled()
  await press('Edit email')
  await press('Tool calls')
  await press('+ 1')
  expect(ui.frame.controls.map((c) => c.field?.value)).toEqual([
    'person@example.com',
    'tools',
    [2],
    undefined,
  ])
  await press('Confirm booking')
  expect(ui.state.$sent).toBe(true)
})

it('opens a disclosure once and ignores actions queued before a new program', async () => {
  const { ui, control } = setup()
  ui.render(examples.Traffic)
  const click = control('30 days')
  expect(click()).toBeTruthy()
  expect(click()).toBeNull()
  ui.render(examples.Traffic)
  await vi.runAllTimersAsync()
  expect(ui.state.$range).toBe('7d')
})

it('leaves other formatters and unrelated objects alone', () => {
  const { ui, registry } = setup()
  ui.render(examples.Booking)
  ui.replay()
  expect(registry).toHaveLength(1)
  const trap = new Proxy(
    {},
    {
      get() {
        throw Error('Unexpected property read')
      },
    },
  )
  expect(registry[0].header(trap)).toBeNull()
  expect(registry[0].hasBody(trap)).toBe(false)
  expect(registry[0].body(trap)).toBeNull()
})

it('keeps getter actions usable with a frozen formatter registry', () => {
  vi.stubGlobal('devtoolsFormatters', Object.freeze([]))
  const run = vi.fn()
  const menu = actionMenu([{ label: 'Run', key: 'run', run }], true)
  expect(run).not.toHaveBeenCalled()
  Reflect.get(menu, 'run')
  expect(run).toHaveBeenCalledTimes(1)
})

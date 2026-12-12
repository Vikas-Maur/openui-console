import { expect, describe, it, vi } from 'vitest'
import { createConsoleUI } from '../src'
import { examples } from '../demo/examples'

function setup() {
  const out = { log: vi.fn(), table: vi.fn(), warn: vi.fn(), groupCollapsed: vi.fn(), groupEnd: vi.fn() }
  const onAction = vi.fn()
  const ui = createConsoleUI({
    console: out,
    onAction,
    tools: { health: async () => ({ latency: '12 ms', status: 'Online' }) },
  })
  return { ui, out, onAction }
}
describe('native console', () => {
  for (const [name, source] of Object.entries(examples))
    it(name + ' renders without language errors', async () => {
      const { ui, out } = setup()
      ui.render(source)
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
    ui.render(examples.Booking)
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
    await Promise.resolve()
    expect(ui.state.$pro).toBe(true)
    ui.render(examples.Laptops)
    void actions[key]
    expect(ui.state.$pro).toBe(false)
  })
})

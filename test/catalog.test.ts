import { expect, it, vi } from 'vitest'
import { catalog, createConsoleUI } from '../src'
import { componentSource } from '../demo/catalog'
it('tracks all 82 reference component names', () => expect(Object.keys(catalog)).toHaveLength(82))
it.each(Object.keys(catalog))('renders a runnable %s example through the console', (name) => {
  const program = componentSource(name)
  expect(program).toMatch(new RegExp('\\b' + name + '\\('))
  const log = vi.fn()
  const ui = createConsoleUI({
    console: { log, warn: log, groupCollapsed: log, groupEnd: log, table: log },
  })
  ui.render(program)
  expect(ui.errors).toEqual([])
  expect(ui.frame.blocks.length).toBeGreaterThan(0)
  expect(log).toHaveBeenCalled()
  expect(JSON.stringify(ui.frame.blocks)).not.toContain('Unsupported component')
  ui.destroy()
})

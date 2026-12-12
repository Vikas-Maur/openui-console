import { catalog, createConsoleUI } from '../src'
import { actionMenu, wasFormatted } from '../src/formatters'
import { componentSource } from './catalog'
import { examples, type Example } from './examples'
import { matchRequest } from './requests'

const title =
  'font:600 16px system-ui;background:#f5f5f5;color:#101010;padding:4px 9px;border-radius:4px'
const hint = 'color:#888;font:13px monospace'
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
let ticket = 0
let replace = false
let lastFrame = ''
let lastMenu: object | undefined

// Each item works through a native getter. Chrome can optionally render the
// same object as a row of disclosures. Defer prompts until inspection finishes.
type Choice = [label: string, run: () => unknown]
function row(name: string, choices: Choice[]) {
  const menu = actionMenu(
    choices.map(([label, run]) => ({
      key: label,
      label,
      run: () => setTimeout(() => void Promise.resolve().then(run).catch(report), 0),
    })),
    true,
  )
  console.log('%c%s %o', 'font-weight:bold', name, menu)
  lastMenu = menu
}
function report(error: unknown) {
  console.warn('%s', error instanceof Error ? error.message : String(error))
  navigation()
}
function examplesMenu() {
  row(
    'Examples',
    (Object.keys(examples) as Example[]).map((name) => [name, () => demo(name)]),
  )
  row('Explore', [
    ['Ask', request],
    ['Components', components],
    ['New program', edit],
    ['Guide', guide],
  ])
}
function menu() {
  console.log('%c>_ OpenUI Console', title)
  console.log('Choose an example. In the default console, expand ▸ and click (…) beside its name.')
  examplesMenu()
  if (lastMenu && !wasFormatted(lastMenu)) {
    console.log(
      '%cFor buttons in Chrome, press F1 → Preferences → Console → Enable custom formatters. Then reload.',
      hint,
    )
  }
}
function replay() {
  lastFrame = ''
  ui.replay()
}
function navigation() {
  row('Menu', [
    ['Examples', examplesMenu],
    ['Ask', request],
    ['Source', source],
    ['Replay', replay],
    ['Tools', tools],
  ])
}
function guide() {
  console.log('%cUsing the console', title)
  console.log(
    'Open a triangle, then click (…) beside an action. With custom formatters, click the button directly. Use the newest controls after each change.',
  )
  console.log(
    'Ask matches local examples or component names. Try “compare laptops” or “radar chart”. All data is fictional. Never enter private information.',
  )
  console.log(
    'Source shows the program. Tools lets you edit one statement, stream it again or change chart size.',
  )
  console.log(
    'Optional commands: ui.menu()   ui.ask("compare laptops")   ui.component("Slider")   ui.render(\'root = TextContent("Hello")\')',
  )
  ui.help()
  menu()
}
function components() {
  const filter = window.prompt('Search 82 components by name. Leave blank to list all.', '')
  if (filter === null) return menu()
  const names = Object.keys(catalog).filter((name) =>
    name.toLowerCase().includes(filter.trim().toLowerCase()),
  )
  if (!names.length) console.info('No match. Try “chart” or “input”.')
  for (let i = 0; i < names.length; i += 6)
    row(
      'Run',
      names.slice(i, i + 6).map((name) => [name, () => component(name)]),
    )
  row('Browse', [
    ['Search again', components],
    ['Examples', examplesMenu],
  ])
}
function source() {
  if (!ui.source) return menu()
  console.log('%s', ui.source)
  row('Program', [
    ['Edit statement', edit],
    ['Run again', () => run(ui.source)],
    ['Stream', () => run(ui.source, true)],
    ['Examples', examplesMenu],
  ])
}
function edit() {
  const line = window.prompt(
    'Enter one OpenUI statement. Edit an existing name to replace it. A new root starts a program.',
    'root = TextContent("Hello, console")',
  )
  if (!line?.trim()) return ui.source ? navigation() : menu()
  if (/^\s*root\s*=/.test(line)) return run(line)
  if (!ui.source) throw Error('Start with a root statement.')
  lastFrame = ''
  ui.patch(line)
}
function tools() {
  lastFrame = ''
  row('Display', [
    ['Fit chart', () => ui.mode('standard')],
    ['Large chart', () => ui.mode('wide')],
    ['Text only', () => ui.mode('compact')],
  ])
  row('Program', [
    ['Edit statement', edit],
    ['Run again', () => run(ui.source)],
    ['Stream', () => run(ui.source, true)],
    ['Components', components],
    ['Guide', guide],
  ])
  row('History', [
    [
      replace ? 'Keep history' : 'Clear on update',
      () => {
        replace =
          !replace &&
          window.confirm(
            'Clear the entire DevTools console before each update? Chrome may ignore this if Preserve log is on.',
          )
        replay()
      },
    ],
  ])
}
function request() {
  const text = window.prompt(
    'Choose a local example or component. Try “compare laptops”, “book a workshop” or “radar chart”.',
  )
  if (!text?.trim()) return menu()
  return ask(text)
}
function ask(text: string) {
  const match = matchRequest(text)
  if (!match) {
    console.info('No local match. Try “compare laptops”, “book a workshop” or “radar chart”.')
    menu()
    return
  }
  return 'example' in match ? demo(match.example, true) : component(match.component, true)
}

const ui = createConsoleUI({
  interactive: () => !!lastMenu && wasFormatted(lastMenu),
  beforeSnapshot() {
    if (replace) {
      console.clear()
      lastFrame = ''
    }
    return replace
  },
  onFrame(frame) {
    if (frame.streaming || frame.loading) return
    const key = JSON.stringify([frame.blocks, ui.displayMode])
    if (key !== lastFrame) {
      lastFrame = key
      navigation()
    }
  },
  tools: {
    health: async ({ region }) => {
      await wait(350)
      return { region, latency: region === 'east' ? 24 : 61 }
    },
  },
  onAction(event) {
    console.log('%s', event.humanFriendlyMessage || event.type)
  },
})
async function run(text: string, slow = false) {
  const current = ++ticket
  lastFrame = ''
  if (!slow) return ui.render(text)
  let active = true
  row('Streaming', [
    [
      'Stop',
      () => {
        if (ticket !== current || !active) return
        ++ticket
        ui.destroy()
        console.info('Stream stopped.')
        menu()
      },
    ],
    ['Examples', examplesMenu],
  ])
  async function* chunks() {
    const step = Math.max(6, Math.ceil(text.length / 96))
    for (let i = 0; i < text.length && ticket === current; i += step) {
      yield text.slice(i, i + step)
      await wait(23)
    }
  }
  try {
    await ui.stream(chunks())
  } finally {
    active = false
  }
}
function demo(name: Example, slow = false) {
  if (!Object.hasOwn(examples, name)) throw Error('Examples: ' + Object.keys(examples).join(', '))
  return run(examples[name], slow)
}
function component(name: string, slow = false) {
  console.log('%s', catalog[name]?.signature ?? name)
  return run(componentSource(name), slow)
}

Object.assign(window, {
  ui: Object.assign(ui, { menu, ask, demo, examples, catalog, component, guide }),
})
menu()

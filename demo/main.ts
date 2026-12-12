import {
  createElement,
  BookOpen,
  ArrowUpRight,
  CornerDownLeft,
  Terminal,
  Play,
  Square,
  CodeXml,
  RotateCcw,
  Copy,
  RefreshCw,
  Ban,
  Info,
  Keyboard,
  X,
  ChartSpline,
  Laptop,
  CalendarDays,
  ChartPie,
  Boxes,
  Cloud,
} from 'lucide'
import { catalog, createConsoleUI, type Frame } from '../src'
import { componentSource } from './catalog'
import { dock } from './dock'
import { editor } from './editor'
import { preview } from './preview'
import { requestPrompt } from './prompt'
import { examples, type Example } from './examples'
import './style.css'

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const icons = {
  book: BookOpen,
  external: ArrowUpRight,
  enter: CornerDownLeft,
  terminal: Terminal,
  play: Play,
  code: CodeXml,
  reset: RotateCcw,
  copy: Copy,
  replay: RefreshCw,
  clear: Ban,
  info: Info,
  keyboard: Keyboard,
  close: X,
}
document
  .querySelectorAll<HTMLElement>('[data-icon]')
  .forEach((i) => i.replaceWith(createElement(icons[i.dataset.icon as keyof typeof icons])))
const { code, set } = editor()
const guide = el<HTMLDialogElement>('guide')
const dialog = el<HTMLDialogElement>('field-dialog')
const runButton = el<HTMLButtonElement>('run')
const stream = el<HTMLInputElement>('stream')
const mac = /Mac|iPhone|iPad/.test(navigator.platform)
el('shortcut').textContent = el('shortcut2').textContent = mac ? '⌥ ⌘ J' : 'Ctrl Shift J'
let active: Example = 'Traffic',
  started = 0,
  session = 0,
  busy = false,
  toastTimer = 0
let lastFrame = ''
function toast(message: string) {
  const t = el('toast')
  t.textContent = message
  t.className = 'visible'
  clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => (t.className = ''), 2600)
}
function message(text = '', error = false) {
  el('message').textContent = text
  el('message').className = error ? 'error' : 'success'
}
function failure(e: unknown) {
  const text = e instanceof Error ? e.message : String(e)
  message(text, true)
  console.warn('%s', text)
}
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
function draw(frame: Frame) {
  const key = JSON.stringify([frame.blocks, frame.streaming, ui.displayMode])
  if (key !== lastFrame) {
    preview(frame, activate)
    dock(
      frame,
      activate,
      (id, value) => {
        try {
          ui.fill(id, value)
        } catch (e) {
          failure(e)
        }
      },
      ui.mode,
      ui.displayMode,
    )
    lastFrame = key
  }
  requests.refresh(frame)
  el('status').textContent = frame.streaming
    ? 'Streaming'
    : frame.loading
      ? 'Loading'
      : ui.errors.length
        ? 'Check source'
        : 'Rendered'
  el('status').className = ui.errors.length ? 'bad' : ''
  const n = frame.controls.length
  el('summary').textContent =
    frame.blocks.length + ' blocks  ·  ' + n + ' control' + (n === 1 ? '' : 's')
  if (busy) el('timing').textContent = Math.round(performance.now() - started) + ' ms'
}
const ui = createConsoleUI({
  onFrame: draw,
  interactive: true,
  beforeSnapshot() {
    if (!el<HTMLInputElement>('replace').checked) return false
    console.clear()
    return true
  },
  tools: {
    health: async (args) => {
      await wait(350)
      return { latency: args.region === 'east' ? '24 ms' : '61 ms', status: 'Operational' }
    },
  },
  onAction(event) {
    const text = event.humanFriendlyMessage || event.type + ' ' + String(event.params.url ?? '')
    message(text)
    console.log('%c%s', 'color:#51e5b4', text)
  },
  onError(errors) {
    message(errors.map((e) => e.message).join('\n'), true)
    for (const e of errors) console.warn('%s', e.message)
  },
})
function activate(id: string) {
  const control = ui.frame.controls.find((c) => c.id === id)
  if (!control) return
  if (control.field && !control.field.activate) {
    el('field-title').textContent = id
    el('field-label').textContent = control.field.options?.join(' · ') || control.field.display
    const input = el<HTMLInputElement>('value')
    input.value = ''
    const choices = control.field.options ?? []
    input.placeholder = choices.length ? 'Use ↑ ↓ to choose or type a value' : 'Enter a value'
    input.onkeydown = (event) => {
      if (!choices.length || event.isComposing || !['ArrowUp', 'ArrowDown'].includes(event.key)) return
      event.preventDefault()
      const i = choices.indexOf(input.value)
      const step = event.key === 'ArrowDown' ? 1 : -1
      const start = i === -1 && step < 0 ? 0 : i
      input.value = choices[(start + step + choices.length) % choices.length]
    }
    el<HTMLFormElement>('field-form').onsubmit = (e) => {
      e.preventDefault()
      try {
        ui.fill(id, input.value)
        dialog.close()
      } catch (e) {
        failure(e)
      }
    }
    dialog.showModal()
    input.focus()
  } else void ui.click(id).catch(failure)
}
el('pin').onclick = () => {
  const pinned = document.body.classList.toggle('pinned')
  el('pin').setAttribute('aria-pressed', String(pinned))
  if (!pinned) el<HTMLInputElement>('replace').checked = false
}
el('cancel').onclick = () => dialog.close()

function running(value: boolean) {
  busy = value
  runButton.querySelector('span')!.textContent = value ? 'Stop' : 'Run'
  runButton.querySelector('svg')!.replaceWith(createElement(value ? Square : Play))
  runButton.querySelector('kbd')!.textContent = mac ? '⌘ ↵' : 'Ctrl ↵'
  el('progress').style.width = '0%'
}
async function run(slow = stream.checked) {
  const text = code.value
  const ticket = ++session
  const start = performance.now()
  requests.reset()
  started = start
  message()
  el('result-scroll').scrollTop = 0
  running(true)
  lastFrame = ''
  try {
    if (!text.trim()) {
      clear()
      message('Write an OpenUI program first.', true)
      return
    }
    if (slow) {
      async function* chunks() {
        const step = Math.max(6, Math.ceil(text.length / 96))
        for (let i = 0; i < text.length && ticket === session; i += step) {
          el('progress').style.width = Math.min(100, ((i + step) * 100) / text.length) + '%'
          yield text.slice(i, i + step)
          await wait(23)
        }
      }
      await ui.stream(chunks())
    } else ui.render(text)
    if (ticket === session) el('timing').textContent = Math.round(performance.now() - start) + ' ms'
  } catch (e) {
    failure(e)
  } finally {
    if (ticket === session) {
      running(false)
      requests.offerInConsole()
    }
  }
}
function clear() {
  ++session
  ui.destroy()
  requests.reset()
  running(false)
  message()
  el('preview').replaceChildren()
  el('dock-controls').replaceChildren()
  el('summary').textContent = el('timing').textContent = ''
  el('status').textContent = 'Cleared'
}
function toggleRun() {
  if (busy) {
    clear()
    el('status').textContent = 'Stopped'
  } else void run()
}
function choose(name: Example, slow = false) {
  if (!Object.hasOwn(examples, name)) throw new Error('Examples: ' + Object.keys(examples).join(', '))
  active = name
  set(examples[name])
  for (const b of el('examples').querySelectorAll('button'))
    b.setAttribute('aria-pressed', String(b.textContent === name))
  return run(slow)
}
const symbols = {
  Traffic: ChartSpline,
  Laptops: Laptop,
  Booking: CalendarDays,
  Portfolio: ChartPie,
  Inventory: Boxes,
  Queries: Cloud,
}
for (const name of Object.keys(examples) as Example[]) {
  const button = document.createElement('button')
  button.append(createElement(symbols[name]), name)
  button.onclick = () => choose(name)
  el('examples').append(button)
}
runButton.onclick = toggleRun
el('clear').onclick = clear
el('reset').onclick = () => choose(active)
el('copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText(code.value)
    toast('Source copied')
  } catch {
    code.select()
    toast('Source selected. Use your copy shortcut.')
  }
}
el('dock-replay').onclick = el('replay').onclick = () => {
  if (!ui.source) return void run(false)
  ui.replay()
  requests.offerInConsole()
  toast('Reprinted in DevTools')
}
el('docs').onclick = el('instructions').onclick = () => guide.showModal()
el('close').onclick = () => guide.close()
const helpRows = [
  ['ui.ask("compare laptops")', 'Find a demo or component by name.'],
  ['ui.click("ram")', 'Filter laptops by memory.'],
  ['ui.fill("email","a@b.co")', 'Edit a field in Booking.'],
  ['ui.mode("compact")', 'Use text for charts and tables in a narrow console.'],
  ['ui.mode("wide")', 'Print larger charts.'],
  ['ui.help()', 'List controls for the current program.'],
  ['ui.keys()', 'Focus or leave the page prompt.'],
  ['ui.render(\'root = CardHeader("Hi")\')', 'Render any OpenUI Lang string.'],
]
for (const [cmd, about] of helpRows) {
  const row = document.createElement('div'),
    c = document.createElement('code')
  c.textContent = cmd
  row.append(c, about)
  el('commands').append(row)
}
const search = el<HTMLInputElement>('search')
function reference() {
  el('catalog').replaceChildren()
  for (const [name, component] of Object.entries(catalog)) {
    if (!name.toLowerCase().includes(search.value.toLowerCase())) continue
    const d = document.createElement('details'),
      s = document.createElement('summary'),
      c = document.createElement('code')
    s.textContent = name
    c.textContent = component.signature
    const button = document.createElement('button')
    button.textContent = 'Run example'
    button.onclick = () => {
      guide.close()
      void showComponent(name)
    }
    d.append(s, c, button)
    el('catalog').append(d)
  }
}
search.oninput = reference
reference()
const requests = requestPrompt(activate, (request) =>
  'example' in request
    ? choose(request.example, stream.checked)
    : showComponent(request.component, stream.checked),
)
const { ask, keys } = requests
el('keys').onclick = () => keys(true)
document.addEventListener('keydown', (event) => {
  if (guide.open || dialog.open || el<HTMLDialogElement>('zoom').open || event.isComposing) return
  if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
    event.preventDefault()
    toggleRun()
  } else if (
    event.key === '/' &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey &&
    !(event.target as HTMLElement).closest('input, textarea, [contenteditable]')
  ) {
    event.preventDefault()
    keys(true)
  }
})
function showComponent(name: string, slow = false) {
  set(componentSource(name))
  for (const b of el('examples').querySelectorAll('button')) b.setAttribute('aria-pressed', 'false')
  return run(slow)
}
const api = Object.assign(ui, { ask, keys, demo: choose, examples, catalog, component: showComponent })
Object.assign(window, { ui: api })
console.log(
  '%cOpenUI Console %c  For clickable cards: F1 → Preferences → Console → Enable custom formatters, then replay.',
  'background:#312952;color:#dccfff;padding:3px 6px;font-weight:bold',
  'color:#9383df',
)
void choose('Traffic')

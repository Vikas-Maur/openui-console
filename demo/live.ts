import {
  ArrowUpRight,
  MessagesSquare,
  CloudSun,
  createElement,
  GitPullRequest,
  TrendingUp,
  type IconNode,
} from 'lucide'
import { consoleWatchers, live, ui } from './console'
import { shortcut } from './keys'
import { touch } from './touch'

// Live data templates. The page only starts them: a click either streams one
// into the Console or leaves its request in the Console's composer for the
// person to finish. Everything after that happens in the Console.
interface Template {
  /** For screen readers and the status line. The tile shows only the command. */
  title: string
  icon: IconNode
  /** Sent as is. */
  prompt?: string
  /** Left in the composer to finish, and what the person is asked to type. */
  compose?: string
  asks?: string
  slot?: string
}
const templates: Template[] = [
  {
    title: 'GitHub pull requests',
    icon: GitPullRequest,
    compose: 'PRs by ',
    asks: 'a GitHub handle',
    slot: 'handle',
  },
  { title: 'Weather', icon: CloudSun, compose: 'Weather in ', asks: 'a city', slot: 'city' },
  { title: 'Trending repos', icon: TrendingUp, prompt: 'Trending repos today' },
  { title: 'Top of r/programming', icon: MessagesSquare, prompt: 'Top of r/programming today' },
]

const section = document.querySelector<HTMLElement>('.live')!
const grid = section.querySelector<HTMLElement>('.templates')!
const note = section.querySelector<HTMLElement>('.live-state')!
// Live data needs the hosted endpoint, and DevTools needs a computer.
if (!live || touch) section.hidden = true

let state = 'closed',
  /** Picked while the Console was closed. Runs once it opens. */
  pending: { template: Template; at: number } | undefined,
  /** Left in the composer, while the composer still starts with it. */
  composing: { template: Template } | undefined,
  /** Sent, until its answer has streamed in. */
  fetching: { template: Template; at: number } | undefined
const tiles = new Map<Template, HTMLButtonElement>()

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = '') {
  const node = document.createElement(tag)
  node.className = className
  node.textContent = text
  return node
}
const keys = () => shortcut.map((key) => `<kbd>${key}</kbd>`).join(' + ')

for (const template of templates) {
  const tile = element('button', 'template')
  tile.type = 'button'
  tile.setAttribute(
    'aria-label',
    template.title + (template.compose ? `: type ${template.asks} in the Console` : ': stream it'),
  )
  const line = element('code', 'line')
  line.append(element('span', 'caret', '›'), template.compose ?? template.prompt!)
  if (template.slot) line.append(element('span', 'slot', template.slot))
  line.append(element('i', 'cursor'))
  tile.append(createElement(template.icon), line, createElement(ArrowUpRight))
  tile.addEventListener('click', (event) => {
    event.stopPropagation()
    pick(template)
  })
  tiles.set(template, tile)
  grid.append(tile)
}
// Clicking in the section gives the Console the keyboard, as in the hero.
// With a request waiting in the composer, so does a click anywhere: a docked
// DevTools can leave little of the page in view.
section.addEventListener('click', () => ui.start())
document.addEventListener('click', () => {
  if (composing) ui.start()
})

function pick(template: Template) {
  // DevTools opened from its menu, or undocked, can go unnoticed. A second,
  // separate click on the waiting template starts it anyway.
  const again = pending?.template === template && Date.now() - pending.at > 700
  if (state === 'closed' && !again) {
    if (pending?.template !== template) pending = { template, at: Date.now() }
    return show()
  }
  pending = undefined
  run(template)
}
function run(template: Template, opened = false) {
  // A new pick replaces whatever was on its way.
  fetching = undefined
  if (template.compose) {
    // Opening DevTools moves the keyboard there, though the page can still
    // report focus. After DevTools opened, ask for a click on the page first.
    const first = opened || !document.hasFocus() ? 'Click the page, then t' : ''
    ui.compose(template.compose, `${first || 'T'}ype ${template.asks} and press Enter.`)
    composing = { template }
  } else {
    composing = undefined
    // Leave any field being edited or menu being browsed, so the request is
    // sent rather than typed into them.
    ui.compose('')
    fetching = { template, at: Date.now() }
    void ui.ask(template.prompt!).then(show, show)
  }
  show()
}

function show() {
  // Read the chat rather than its keys: a request on its way was sent, and a
  // composer that no longer starts with the template was cleared or rewritten.
  if (composing && ui.isBusy()) {
    fetching = { template: composing.template, at: Date.now() }
    composing = undefined
  } else if (composing && !ui.composerText().startsWith(composing.template.compose!.trimEnd()))
    composing = undefined
  // The chat takes a moment to pick up a request. After that, idle means done.
  if (fetching && Date.now() - fetching.at > 1500 && !ui.isBusy()) fetching = undefined
  for (const [template, tile] of tiles) {
    tile.classList.toggle('pending', template === pending?.template)
    tile.classList.toggle('active', template === (composing ?? fetching)?.template)
  }
  const html = fetching
    ? 'Fetching live data, about 20 seconds…'
    : state === 'closed'
      ? `Open the Console: ${keys()}` + (pending ? ' · already open? Click again' : '')
      : state === 'other'
        ? 'Switch to the <b>Console</b> tab'
        : composing && state !== 'typing'
          ? `Click the page, then type ${composing.template.asks}`
          : composing
            ? `Type ${composing.template.asks}, then Enter`
            : 'Pick one'
  if (note.innerHTML !== html) note.innerHTML = html
  note.dataset.state = state
}

consoleWatchers.add((next) => {
  state = next
  // The Console opened after a pick. Start it there, unless the person is
  // already doing something else in it, such as a request typed at its prompt.
  if (pending && state !== 'closed') {
    const { template } = pending
    pending = undefined
    if (!ui.isBusy()) return run(template, true)
  }
  show()
})
show()

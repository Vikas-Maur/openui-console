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
  title: string
  source: string
  draws: string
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
    source: 'GitHub search',
    draws: 'Bar chart by repo · table',
    icon: GitPullRequest,
    compose: 'Show GitHub pull requests by ',
    asks: 'a GitHub handle',
    slot: 'handle',
  },
  {
    title: 'Weather this week',
    source: 'Open-Meteo',
    draws: 'Line chart · table',
    icon: CloudSun,
    compose: 'Show the weather in ',
    asks: 'a city',
    slot: 'city',
  },
  {
    title: 'Trending repos today',
    source: 'GitHub Trending',
    draws: 'Bar chart · table',
    icon: TrendingUp,
    prompt: 'Show trending repos on GitHub today',
  },
  {
    title: 'Top of r/programming',
    source: 'Reddit',
    draws: 'Bar chart · table',
    icon: MessagesSquare,
    prompt: 'Show the top posts on r/programming today',
  },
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
  const top = element('span', 'top')
  top.append(createElement(template.icon), element('b', '', template.title))
  top.append(element('span', 'source', template.source + ' · Monid'))
  const line = element('code', 'line')
  line.append(element('span', 'caret', '›'), template.compose ?? template.prompt!)
  if (template.slot) line.append(element('span', 'slot', template.slot))
  line.append(element('i', 'cursor'))
  const foot = element('span', 'foot')
  const cta = element('span', 'cta', template.compose ? 'Type it in the Console' : 'Stream it live')
  cta.append(createElement(ArrowUpRight))
  foot.append(element('span', 'draws', template.draws), cta)
  tile.append(top, line, foot)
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
    ? `Fetching <b>${fetching.template.title}</b> through Monid, which takes about 20 seconds. Then Gemini draws it in the Console.`
    : state === 'closed'
      ? pending
        ? `Now open the Console: ${keys()}. <b>${pending.template.title}</b> starts there. Already open? Click it again.`
        : composing
          ? `Open the Console: ${keys()}. Then type <b>${composing.template.asks}</b> here and press Enter.`
          : `Open the Console first: ${keys()}. Then pick one.`
      : state === 'other'
        ? 'DevTools is on another panel. Open the <b>Console</b> tab.'
        : composing && state !== 'typing'
          ? `Click anywhere on this page, then type <b>${composing.template.asks}</b> and press Enter.`
          : composing
            ? `Type <b>${composing.template.asks}</b> and press Enter. It streams in the Console.`
            : 'The Console is open. Pick one.'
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

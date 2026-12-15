import { catalog, createConsoleUI } from '../src'
import { preview } from '../src/card'
import { headerOf, isClickable, type JsonML } from '../src/formatters'
import { ArrowUpRight, createElement } from 'lucide'
import spec from '../src/spec.json'
import { componentSource } from './catalog'

// Below the first screen: every component, drawn by the same code that draws
// the Console's card, turned into page elements. Built once, when it scrolls
// into view, so the first screen stays fast.
const grid = document.querySelector<HTMLElement>('.gallery .grid')!

/** The card's markup as page elements. Objects become their inline header. */
function toDom(node: JsonML | string): Node {
  if (typeof node === 'string') return document.createTextNode(node)
  const [tag, attributes, ...children] = node
  if (tag === 'object') {
    const box = document.createElement('span')
    // DevTools puts a 14px ▸ before a clickable object, and buttons are drawn
    // over it. Keep the same room so they line up the same way here.
    box.className = isClickable(attributes.object) ? 'object clickable' : 'object'
    const header = headerOf(attributes.object)
    if (header) box.append(toDom(header))
    return box
  }
  const element = document.createElement(tag)
  if (typeof attributes.style === 'string') element.style.cssText = attributes.style
  for (const child of children) element.append(toDom(child))
  return element
}

// The reference library's groups, with its three chart groups as one.
const groups = new Map<string, string>()
for (const group of spec.componentGroups)
  for (const name of group.components)
    groups.set(name, group.name.startsWith('Charts') ? 'Charts' : group.name)
const order = ['Charts', 'Forms', 'Content', 'Cards', 'Layout', 'Data Display', 'Tables', 'Buttons']
const first = 'Charts'

/** Scale a preview down until it fits its stage. Small ones stay full size, centred. */
function fit(stage: HTMLElement) {
  const drawing = stage.firstElementChild as HTMLElement | null
  if (!drawing || !stage.clientWidth) return
  drawing.style.transform = ''
  const scale = Math.min(
    1,
    (stage.clientWidth - 32) / drawing.scrollWidth,
    (stage.clientHeight - 32) / drawing.scrollHeight,
  )
  drawing.style.transform = scale < 1 ? `scale(${scale.toFixed(3)})` : ''
}

function build() {
  const names = Object.keys(catalog)
  const wide = matchMedia('(min-width: 760px)').matches
  const stages: HTMLElement[] = []
  for (const name of names) {
    let source: string
    try {
      source = componentSource(name)
    } catch {
      continue
    }
    const ui = createConsoleUI({ frameOnly: true })
    ui.render(source)
    const group = groups.get(name) ?? 'Content'
    const tile = document.createElement('button')
    tile.className = 'component'
    tile.type = 'button'
    tile.dataset.group = group
    tile.title = 'Draw ' + name + ' in the Console'
    const stage = document.createElement('div')
    stage.className = 'shot'
    // A chart takes two columns where there are two, so its labels stay
    // readable instead of shrinking with a 300px tile.
    const chart = wide && ui.frame.blocks.some((block) => block.kind === 'chart')
    if (chart) tile.classList.add('wide')
    const drawing = document.createElement('div')
    drawing.className = 'preview'
    drawing.append(toDom(preview(ui.frame, chart ? 560 : 300)))
    stage.append(drawing)
    const label = document.createElement('span')
    label.className = 'name'
    const title = document.createElement('b')
    title.textContent = name
    const kind = document.createElement('span')
    kind.className = 'kind'
    kind.textContent = group
    const hint = document.createElement('span')
    hint.className = 'draw'
    hint.textContent = 'Draw in Console'
    hint.append(createElement(ArrowUpRight))
    label.append(title, kind, hint)
    tile.append(stage, label)
    tile.addEventListener('click', () => {
      const host = window as unknown as { ui?: { component(name: string): unknown } }
      host.ui?.component(name)
      hint.firstChild!.textContent = 'Drawn in the Console'
      tile.classList.add('drawn')
      setTimeout(() => {
        hint.firstChild!.textContent = 'Draw in Console'
        tile.classList.remove('drawn')
      }, 1800)
    })
    grid.append(tile)
    stages.push(stage)
    ui.destroy()
  }
  // Filters: one group at a time keeps the grid to a screen or two.
  const counts = new Map<string, number>()
  for (const tile of grid.children) {
    const group = (tile as HTMLElement).dataset.group!
    counts.set(group, (counts.get(group) ?? 0) + 1)
  }
  const filters = document.createElement('div')
  filters.className = 'filters'
  filters.setAttribute('role', 'group')
  filters.setAttribute('aria-label', 'Show components by group')
  const choose = (wanted: string) => {
    for (const chip of filters.children)
      chip.setAttribute('aria-pressed', String((chip as HTMLElement).dataset.group === wanted))
    grid.dataset.group = wanted
    for (const tile of grid.children)
      (tile as HTMLElement).hidden = wanted !== 'All' && (tile as HTMLElement).dataset.group !== wanted
    requestAnimationFrame(() => stages.forEach(fit))
  }
  for (const group of ['All', ...order.filter((g) => counts.has(g))]) {
    const chip = document.createElement('button')
    chip.type = 'button'
    chip.dataset.group = group
    chip.append(
      group,
      Object.assign(document.createElement('span'), {
        textContent: String(group === 'All' ? grid.children.length : counts.get(group)),
      }),
    )
    chip.addEventListener('click', () => choose(group))
    filters.append(chip)
  }
  grid.before(filters)
  choose(first)
  new ResizeObserver(() => stages.forEach(fit)).observe(grid)
}

const watcher = new IntersectionObserver(
  (entries) => {
    if (!entries.some((e) => e.isIntersecting)) return
    watcher.disconnect()
    build()
  },
  { rootMargin: '400px' },
)
watcher.observe(grid)

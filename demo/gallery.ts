import { catalog, createConsoleUI } from '../src'
import { preview } from '../src/card'
import { headerOf, isClickable, type JsonML } from '../src/formatters'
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

function build() {
  const names = Object.keys(catalog)
  const wide = matchMedia('(min-width: 760px)').matches
  for (const name of names) {
    let source: string
    try {
      source = componentSource(name)
    } catch {
      continue
    }
    const ui = createConsoleUI({ frameOnly: true })
    ui.render(source)
    const tile = document.createElement('button')
    tile.className = 'component'
    tile.type = 'button'
    tile.title = 'Draw ' + name + ' in the Console'
    const label = document.createElement('span')
    label.className = 'name'
    const title = document.createElement('b')
    title.textContent = name
    const hint = document.createElement('span')
    label.append(title, hint)
    const shot = document.createElement('div')
    shot.className = 'shot'
    // A chart takes two columns where there are two, so its labels stay
    // readable instead of shrinking with a 300px tile.
    const chart = wide && ui.frame.blocks.some((block) => block.kind === 'chart')
    if (chart) tile.classList.add('wide')
    shot.append(toDom(preview(ui.frame, chart ? 560 : 300)))
    tile.append(label, shot)
    tile.addEventListener('click', () => {
      const host = window as unknown as { ui?: { component(name: string): unknown } }
      host.ui?.component(name)
      hint.textContent = 'Drawn in the Console'
      setTimeout(() => (hint.textContent = ''), 1800)
    })
    grid.append(tile)
    ui.destroy()
  }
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

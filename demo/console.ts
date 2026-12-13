import { catalog, createConsoleChat } from '../src'
import { componentSource } from './catalog'
import { examples, type Example } from './examples'
import { replyFor, templates, templateNames } from './requests'

const glyphs = {
  Traffic: 'line',
  Booking: 'form',
  Portfolio: 'ring',
  Laptops: 'bars',
  Inventory: 'grid',
  Queries: 'pulse',
} as const
async function* chunks(source: string, signal?: AbortSignal) {
  const lines = source.split('\n')
  for (const [index, line] of lines.entries()) {
    if (signal?.aborted) return
    yield line + (index === lines.length - 1 ? '' : '\n')
    if (lines.length < 100) await new Promise((resolve) => setTimeout(resolve, 70))
  }
}
const ui = createConsoleChat({
  clear: () => console.clear(),
  // Chrome does not publish the console's dimensions. A large height gap
  // without a corresponding width gap usually indicates a bottom dock.
  viewport() {
    const gap = window.outerHeight - window.innerHeight
    const landscape =
      gap > 220 && window.outerWidth - window.innerWidth < 160 && window.innerWidth >= 850
    return {
      landscape,
      maxWidth: landscape
        ? Math.min(1500, Math.max(980, (gap - 210) * 5.5))
        : Math.min(620, Math.max(380, (window.innerHeight - 104) * 0.72)),
    }
  },
  templates: templateNames.map((name) => ({
    label: templates[name].title,
    prompt: templates[name].prompt,
    glyph: glyphs[name],
  })),
  respond(text, previous, signal) {
    const reply = replyFor(text, previous)
    if (reply.patch || !reply.source) return reply
    return { source: ui.isActive() ? chunks(reply.source, signal) : reply.source }
  },
  tools: {
    health: async ({ region }) => {
      await new Promise((resolve) => setTimeout(resolve, 350))
      return { region, latency: region === 'east' ? 24 : 61 }
    },
  },
})
function run(source: string, slow = false) {
  ui.stop()
  return slow ? ui.stream(chunks(source)) : ui.render(source)
}
function demo(name: Example, slow = false) {
  if (!Object.hasOwn(examples, name)) throw Error('Examples: ' + templateNames.join(', '))
  return run(examples[name], slow)
}
function component(name: string, slow = false) {
  return run(componentSource(name), slow)
}
function ask(input: string | TemplateStringsArray, ...args: unknown[]) {
  return ui.ask(typeof input === 'string' ? input : String.raw(input, ...args))
}

Object.assign(window, {
  ask,
  ui: Object.assign(ui, { demo, component, catalog, examples, guide: ui.menu }),
})

// Chrome owns its REPL. The existing landing page can lend the demo keyboard
// focus, but never contains an editor, a second renderer or any conversation.
document.querySelector('main')!.addEventListener('click', () => ui.start())
ui.attach(window)
let resizeTimer = 0
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer)
  resizeTimer = window.setTimeout(() => ui.resize(), 160)
})
ui.menu()
console.log(
  '%s',
  'Live mode clears the Console. Keep Preserve log off. For plain text, use ui.mode("compact").',
)

import { catalog, createConsoleChat } from '../src'
import { componentSource } from './catalog'
import { examples, type Example } from './examples'
import { replyFor, templates, templateNames, type Reply } from './requests'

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
// Requests that match nothing local go to a live model when the page is served
// with the /api/generate function (on Vercel). Offline copies and the dev
// server have no endpoint, so they keep the local answer.
const live = location.protocol === 'https:' || location.protocol === 'http:'
let liveSource = ''
async function* openui(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  const fence = /^\s*```/
  let pending = '',
    all = ''
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      pending += decoder.decode(value, { stream: true })
      const cut = pending.lastIndexOf('\n') + 1
      if (!cut) continue
      const lines = pending
        .slice(0, cut)
        .split('\n')
        .filter((line) => !fence.test(line))
        .join('\n')
      pending = pending.slice(cut)
      all += lines
      if (lines) yield lines
    }
    if (pending && !fence.test(pending)) {
      all += pending
      yield pending
    }
  } finally {
    liveSource = all.trim()
    reader.cancel().catch(() => {})
  }
}
async function generate(prompt: string, previous: string, signal: AbortSignal) {
  const response = await fetch('/api/generate', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ prompt, previous }),
    signal,
  }).catch(() => undefined)
  if (!response || [404, 405, 501].includes(response.status)) return
  if (!response.ok || !response.body)
    return { message: (await response.text().catch(() => '')) || 'The model request failed.' }
  return { message: 'Generated live with Gemini.', source: openui(response.body) }
}
const ui = createConsoleChat({
  // Only used to release old frames now and then. Updates never clear.
  clear: () => console.clear(),
  // Chrome does not publish the console's dimensions. A large height gap
  // without a corresponding width gap usually indicates a bottom dock.
  viewport() {
    const gap = window.outerHeight - window.innerHeight
    const landscape =
      gap > 220 && window.outerWidth - window.innerWidth < 160 && window.innerWidth >= 850
    // Docked at the side, DevTools takes the width the page lost.
    const side = window.outerWidth - window.innerWidth
    return {
      landscape,
      width: landscape ? window.innerWidth - 40 : side > 300 ? side - 60 : undefined,
      maxWidth: landscape
        ? Math.min(window.innerWidth - 60, 1500, Math.max(980, (gap - 210) * 5.5))
        : Math.min(620, Math.max(380, (window.innerHeight - 104) * 0.72)),
    }
  },
  templates: templateNames.map((name) => ({
    label: templates[name].title,
    prompt: templates[name].prompt,
    glyph: glyphs[name],
  })),
  async respond(text, previous, signal) {
    const reply: Reply = replyFor(text, previous)
    // Follow-ups to a generated program also go back to the model.
    const followUp = !!previous && previous.trim() === liveSource
    // Keyword matching is for the offline demo. With a model available, keep
    // only what is clearly local: a template, a pasted program, an edit to a
    // local template or a short command such as "traffic". "How black holes
    // form" is a question for the model, not the form template.
    const request = text.trim().toLowerCase()
    const local =
      /^root\s*=/.test(request) ||
      templateNames.some(
        (name) =>
          request === templates[name].prompt.toLowerCase() ||
          request === templates[name].title.toLowerCase(),
      ) ||
      (!followUp && reply.patch !== undefined) ||
      (!followUp && !reply.unmatched && request.split(/\s+/).length <= 3)
    if (live && !local) {
      const answer = await generate(text, followUp ? previous : '', signal)
      if (answer) return answer
    }
    if (reply.patch || !reply.source) return reply
    return { source: chunks(reply.source, signal) }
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

import { mergeStatements } from '@openuidev/lang-core'
import { catalog, createConsoleChat } from '../src'
import { componentSource } from './catalog'
import { examples, type Example } from './examples'
import { matchTool } from '../api/_tools'
import { liveOffline, liveTemplates, replyFor, templates, templateNames, type Reply } from './requests'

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
async function generate(prompt: string, previous: string, signal: AbortSignal, fix = false) {
  const response = await fetch('/api/generate', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ prompt, previous, ...(fix && { fix }) }),
    signal,
  }).catch(() => undefined)
  if (!response || [404, 405, 501].includes(response.status)) return
  if (!response.ok || !response.body)
    return { message: (await response.text().catch(() => '')) || 'The model request failed.' }
  const data = response.headers.get('x-data')
  return {
    message:
      data === 'unavailable'
        ? 'Live data is unavailable.'
        : data
          ? 'Live data from Monid, drawn by Gemini.'
          : 'Generated live with Gemini.',
    source: openui(response.body),
  }
}
let draws = 0,
  typedInConsole = false,
  stateReady = false
const ui = createConsoleChat({
  onDraw: () => {
    draws++
    if (stateReady) showState()
  },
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
      // The browser's toolbars and DevTools' own tabs take about 145 pixels
      // of the height the page lost. The rest is the Console.
      height: landscape ? gap - 145 : undefined,
      maxWidth: landscape
        ? Math.min(window.innerWidth - 60, 1500, Math.max(980, (gap - 210) * 5.5))
        : Math.min(620, Math.max(380, (window.innerHeight - 104) * 0.72)),
    }
  },
  templates: [
    ...templateNames.map((name) => ({
      label: templates[name].title,
      prompt: templates[name].prompt,
      glyph: glyphs[name],
    })),
    ...liveTemplates.map(({ title, prompt, glyph }) => ({ label: title, prompt, glyph })),
  ],
  async respond(text, previous, signal) {
    const reply: Reply = replyFor(text, previous)
    // Follow-ups to a generated program also go back to the model.
    const followUp = !!previous && previous.trim() === liveSource
    // Keyword matching is for the offline demo. With a model available, keep
    // only what is clearly local: a template, a pasted program, an edit to a
    // local template or a short command such as "traffic". "How black holes
    // form" is a question for the model, not the form template.
    const request = text.trim().toLowerCase()
    // Live data (GitHub PRs, weather, crypto, …) always asks the server.
    const data = !!matchTool(text)
    const local =
      /^root\s*=/.test(request) ||
      (!data &&
        (templateNames.some(
          (name) =>
            request === templates[name].prompt.toLowerCase() ||
            request === templates[name].title.toLowerCase(),
        ) ||
          (!followUp && reply.patch !== undefined) ||
          (!followUp &&
            !reply.unmatched &&
            // A greeting deserves a real answer when a model is there.
            !/^(hi|hello|hey)\b/.test(request) &&
            request.split(/\s+/).length <= 3)))
    if (live && !local) {
      // A live data request starts a fresh answer from the rows it fetches.
      const answer = await generate(text, followUp && !data ? previous : '', signal)
      if (answer) return answer
    }
    // A pasted program draws as written, even if it mentions live data.
    if (data && !/^root\s*=/.test(request)) return { message: liveOffline }
    if (reply.patch || !reply.source) return reply
    return { source: chunks(reply.source, signal) }
  },
  // Errors go back to the model that wrote the program. A template or a
  // pasted program keeps its notice: there is no model to ask.
  async correct(request, program, signal) {
    if (!live || program.trim() !== liveSource) return {}
    const answer = await generate(request, program, signal, true)
    if (!answer?.source || typeof answer.source === 'string') return {}
    let fix = ''
    for await (const chunk of answer.source) fix += chunk
    // The chat merges the fix the same way, so follow-ups still reach the model.
    liveSource = mergeStatements(program, fix).trim()
    return { patch: fix }
  },
  tools: {
    health: async ({ region }) => {
      await new Promise((resolve) => setTimeout(resolve, 350))
      return { region, latency: region === 'east' ? 24 : 61 }
    },
  },
})
// Shown as answers, so the screen quotes the request and Back returns to the last one.
function run(request: string, source: string, slow = false) {
  if (!slow) return ui.show(request, source)
  ui.stop()
  return ui.stream(chunks(source))
}
function demo(name: Example, slow = false) {
  if (!Object.hasOwn(examples, name)) throw Error('Examples: ' + templateNames.join(', '))
  return run(templates[name].prompt, examples[name], slow)
}
function component(name: string, slow = false) {
  return run(name, componentSource(name), slow)
}
function ask(input: string | TemplateStringsArray, ...args: unknown[]) {
  // Typed at the Console prompt, so the Console is open.
  typedInConsole = true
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
// The page says whether the Console is open and whether typing reaches it.
// No browser reports DevTools directly, so several signals are combined:
// - Custom formatters run only while DevTools shows the Console, so a screen
//   drawn as a clickable card proves it is open, docked or not, and a screen
//   it skipped means it is closed or on another panel.
// - A docked DevTools takes a large slice of the window.
// - Its shortcuts pressed on the page, or a command typed at the Console prompt.
const heading = document.querySelector('h1')!
const keysHint = document.querySelector<HTMLElement>('.keys')!
const note = document.querySelector<HTMLElement>('.state')!
const closedHeading = heading.innerHTML
let formatters = false,
  shortcut = false,
  wasDocked = false,
  shown = ''
function docked() {
  return window.outerWidth - window.innerWidth > 160 || window.outerHeight - window.innerHeight > 220
}
function consoleState(): 'closed' | 'other' | 'open' {
  const clickable = ui.isClickable()
  if (clickable === true) formatters = true
  const side = docked()
  // Closing a docked DevTools gives the space back. Forget the shortcut.
  if (wasDocked && !side) shortcut = typedInConsole = false
  wasDocked = side
  if (clickable === true) return 'open'
  // Formatters worked before, so DevTools skipped the last screen.
  if (formatters && clickable === false) return side ? 'other' : 'closed'
  return side || shortcut || typedInConsole ? 'open' : 'closed'
}
// Getting started ticks itself: custom formatters on (DevTools drew a
// clickable card), then a click in that card. Both are kept, because DevTools
// remembers the setting across reloads. Opening DevTools is the headline's job.
const steps = document.querySelector<HTMLElement>('.steps')!
const remember = (name: string) => {
  try {
    localStorage.setItem('openui-console:' + name, '1')
  } catch {}
}
const forget = (name: string) => {
  try {
    localStorage.removeItem('openui-console:' + name)
  } catch {}
}
const remembered = (name: string) => {
  try {
    return localStorage.getItem('openui-console:' + name) === '1'
  } catch {
    return false
  }
}
/** Screens drawn when DevTools was last seen opening. A screen skipped after that says formatters are off. */
let drawsWhenOpened = -1,
  openedAt = 0
function showSteps(state: string) {
  // Only with DevTools open, and only on evidence. Until DevTools has drawn or
  // skipped a card, nobody knows whether formatters are on, and guessing would
  // flash "Turn on custom formatters" at people who already have them.
  if (state === 'closed') drawsWhenOpened = -1
  else if (drawsWhenOpened < 0) [drawsWhenOpened, openedAt] = [draws, Date.now()]
  const skipped = ui.isClickable() === false && draws > drawsWhenOpened
  if (ui.isClickable() === true) remember('formatters')
  // Still pictures once DevTools has had time to attach: the setting was
  // turned off since it was remembered.
  else if (skipped && state === 'open' && Date.now() - openedAt > 10000) forget('formatters')
  if (ui.hasClicked()) remember('clicked')
  const done: Record<string, boolean> = {
    format: ui.isClickable() === true || remembered('formatters'),
    click: ui.hasClicked() || remembered('clicked'),
  }
  const next = ['format', 'click'].find((step) => !done[step])
  const known = done.format || skipped
  steps.hidden = !next || state === 'closed' || !known
  for (const item of steps.querySelectorAll<HTMLElement>('li')) {
    const step = item.dataset.step!
    item.classList.toggle('done', done[step])
    item.classList.toggle('next', step === next)
  }
  return next ?? 'done'
}
function showState() {
  const state = consoleState()
  const active = ui.isActive()
  const field = ui.editingField()
  const key = state + active + field + showSteps(state)
  if (key === shown) return
  shown = key
  document.body.dataset.console = state === 'open' ? (active ? 'typing' : 'open') : state
  keysHint.hidden = state !== 'closed'
  note.hidden = state === 'closed'
  if (state === 'closed') heading.innerHTML = closedHeading
  else if (state === 'other') {
    heading.innerHTML = 'Open the <em>Console tab</em>'
    note.textContent = 'DevTools is on another panel.'
  } else if (field) {
    // A form field is waiting for a value.
    heading.innerHTML = active ? `Type the <em></em>` : 'Click here <em>to type</em>'
    if (active) heading.querySelector('em')!.textContent = field
    note.textContent = active ? 'Enter saves. Esc cancels.' : `Then type the ${field} and press Enter.`
  } else if (active) {
    heading.innerHTML = 'Keyboard <em>on</em>'
    note.textContent = 'Type here. Esc pauses.'
  } else {
    heading.innerHTML = 'Click here <em>to type</em>'
    note.textContent = 'Your keys go to the Console.'
  }
}
window.addEventListener(
  'keydown',
  (event) => {
    const key = event.key.toLowerCase()
    if (
      event.key === 'F12' ||
      ((event.ctrlKey || event.metaKey) && (event.shiftKey || event.altKey) && 'ijc'.includes(key))
    ) {
      shortcut = true
      setTimeout(showState, 400)
    }
  },
  true,
)
for (const type of ['focus', 'blur', 'resize', 'visibilitychange'])
  window.addEventListener(type, () => setTimeout(showState, 0))
setInterval(showState, 1000)
stateReady = true
ui.menu()

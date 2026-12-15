import { createConsoleUI, catalog, type Options, type Control } from './index'
import { card, cardSpacer, type CardActions } from './card'
import { onFormatted, registerFormatter, wasFormatted } from './formatters'
import { listRows, listStart, screen, printScreen, spacerAbove, type ScreenItem } from './screen'
import { calloutMark } from './layout'
import type { OpenUIError } from '@openuidev/lang-core'

export interface Reply {
  message?: string
  source?: string | AsyncIterable<string>
  patch?: string
}
export interface ChatOptions extends Omit<Options, 'interactive' | 'frameOnly' | 'beforeSnapshot'> {
  /**
   * Requests offered on the home screen. With `finish`, choosing one leaves
   * its prompt in the composer for the person to complete, such as a name
   * after "by ", and shows `finish` as the instruction.
   */
  templates?: (ScreenItem & { prompt: string; finish?: string })[]
  respond: (text: string, previous: string, signal: AbortSignal) => Reply | Promise<Reply>
  /**
   * Send the errors in an answer back to the model that wrote it. Called once
   * per answer that has errors, with `correction(errors)` as the request and
   * the drawn program. Return the fixed statements as `patch` or `source`;
   * they merge into the program by name. Return `{}` to keep the answer and
   * show its errors, for example when the program did not come from a model.
   */
  correct?: (
    request: string,
    program: string,
    signal: AbortSignal,
    errors: OpenUIError[],
  ) => Reply | Promise<Reply>
  /**
   * Frames are appended, never cleared, so updates do not flicker. When given,
   * this is called before a new request once 150 frames have accumulated, to
   * release old frames from DevTools.
   */
  clear?: () => void
  /**
   * Draw clickable buttons when Chrome's custom formatters are enabled
   * (DevTools Settings › Console). Otherwise draw a picture. Default true.
   */
  clickable?: boolean
  /**
   * Layout hints. `maxWidth` sizes the picture. `width` is the best guess at
   * the Console's message column, which sizes the clickable card. `height` is
   * the best guess at the Console's visible height. A clickable answer taller
   * than that gets pages, so every button stays in view.
   */
  viewport?: () => { landscape: boolean; maxWidth: number; width?: number; height?: number }
  /**
   * Called after every screen. Read `isActive()` and `isClickable()` to show
   * the page's own state, such as whether typing reaches the Console.
   */
  onDraw?: () => void
}
const clean = (s: string) =>
  s
    .toLowerCase()
    .replace(/^[▸▾]\s*/, '')
    .trim()
const wrap = (index: number, length: number) => (length ? (index + length) % length : -1)
type Item = ScreenItem & { prompt: string; finish?: string; run?: () => unknown }
/** Something one keypress or a palette entry can do on the current screen. */
type Target = { id: string; label: string; detail: string; run: () => unknown }
/** Single digits for up to nine targets, otherwise two digits: 11–19, 21–29… */
const hintKey = (i: number, count: number) =>
  count <= 9 ? String(i + 1) : String(Math.floor(i / 9) + 1) + String((i % 9) + 1)
/**
 * Models send text in bursts. Release it in whole words at a steady pace, so
 * the screen reads as it is written. The pace rises with the backlog, so the
 * screen never trails the model by more than about `catchUp` seconds.
 */
export async function* smooth(
  source: AsyncIterable<string> | Iterable<string>,
  signal?: AbortSignal,
  { perSecond = 650, catchUp = 0.7, tick = 60 } = {},
) {
  let backlog = '',
    done = false,
    failure: { error: unknown } | undefined,
    wake: (() => void) | undefined
  const iterator =
    Symbol.asyncIterator in source
      ? source[Symbol.asyncIterator]()
      : (source as Iterable<string>)[Symbol.iterator]()
  void (async () => {
    try {
      for (;;) {
        const next = await iterator.next()
        if (next.done || signal?.aborted) break
        backlog += next.value
        wake?.()
      }
    } catch (error) {
      failure = { error }
    } finally {
      done = true
      wake?.()
    }
  })()
  try {
    for (;;) {
      if (failure) throw failure.error
      if (signal?.aborted) return
      if (!backlog) {
        if (done) return
        await new Promise<void>((resolve) => (wake = resolve))
        wake = undefined
        continue
      }
      let n = Math.ceil((Math.max(perSecond, backlog.length / catchUp) * tick) / 1000)
      // Finish the word, unless it is unusually long.
      const rest = backlog.slice(n).search(/[\s,)\]]/)
      if (rest >= 0 && rest < 24) n += rest + 1
      else if (rest < 0 && done && backlog.length - n < 24) n = backlog.length
      // More text can arrive while the consumer holds this piece.
      const piece = backlog.slice(0, n)
      yield piece
      backlog = backlog.slice(piece.length)
      if (backlog || !done) await new Promise((resolve) => setTimeout(resolve, tick))
    }
  } finally {
    // Stop reading a source nobody will see.
    if (!done) void iterator.return?.()
  }
}
// Values a model got wrong. The renderer skips them and draws the rest.
const skipped = new Set(['type-mismatch', 'excess-args', 'null-required', 'missing-required'])
/** "2 invalid values in Card", or "an error" when the errors are not all skipped values. */
function problems(errors: { code: string; component?: string }[]) {
  if (!errors.every((e) => skipped.has(e.code)))
    return errors.length === 1 ? 'an error' : errors.length + ' errors'
  const where = [...new Set(errors.map((e) => e.component).filter(Boolean))].slice(0, 2)
  const count = errors.length === 1 ? 'an invalid value' : errors.length + ' invalid values'
  return count + (where.length ? ' in ' + where.join(' and ') : '')
}
/** One readable line. Skipped values are summarised; anything else is shown as is. */
function describeErrors(errors: { code: string; message: string; component?: string }[]) {
  // Parser messages go on to list every component. The first clause says it.
  if (!errors.every((e) => skipped.has(e.code)))
    return errors[0].message.split(' — ')[0].replace(/\.?$/, '. /source shows the program.')
  return `Skipped ${problems(errors)}. /source shows the program.`
}
/**
 * The request that sends a program's errors back to the model: each error with
 * the statement it is in, and the signatures of the components involved.
 */
export function correction(errors: OpenUIError[], request = ''): string {
  const lines = errors.slice(0, 8).map((e) => {
    const where = [e.statementId, e.component].filter(Boolean).join(' = ')
    const text = '- ' + (where ? where + ': ' : '') + e.message.split(' — ')[0]
    return (text + (e.hint ? ' Hint: ' + e.hint : '')).slice(0, 240)
  })
  // The full child unions are long and the model has them already.
  const signatures = [...new Set(errors.map((e) => e.component))]
    .filter((name): name is string => !!name && Object.hasOwn(catalog, name))
    .slice(0, 3)
    .map((name) => catalog[name].signature.replace(/\((?:\w+(?: \| )?)+\)\[\]/g, '[...]').slice(0, 400))
  return [
    // Without the request, a broken program can be too short to say what it was for.
    ...(request ? ['The program answers: ' + request.replace(/\s+/g, ' ').slice(0, 300)] : []),
    'The Console could not use these parts of the current program:',
    ...lines,
    ...(signatures.length ? ['Signatures:', ...signatures] : []),
    "Arguments are positional, so follow each signature's order. Return only the statements you change, each one complete.",
  ].join('\n')
}
/** "name: value" lines for the form a button submitted, so the model sees what was entered. */
function formValues(name?: string, state?: Record<string, unknown>) {
  const fields = name ? state?.[name] : undefined
  if (!fields || typeof fields !== 'object') return ''
  const lines = Object.entries(fields as Record<string, unknown>).map(([key, field]) => {
    const value = field && typeof field === 'object' && 'value' in field ? field.value : field
    return `${key}: ${typeof value === 'string' ? value : JSON.stringify(value)}`
  })
  return lines.length ? `Form ${name}:\n${lines.join('\n')}` : ''
}

export function createConsoleChat(options: ChatOptions) {
  const out = options.console ?? console
  const templates = options.templates ?? []
  const history: { prompt: string; source: string }[] = []
  let active = false,
    home = true,
    browsingHistory = false,
    sourceView = false,
    previousPrompt = '',
    prompt = '',
    status = '',
    input = '',
    cursor = 0,
    focus = -1,
    choice = 0,
    page = 0,
    pageCount = 1,
    last = '',
    pendingHint = ''
  let editing: Control | undefined
  let typing: ReturnType<typeof setTimeout> | undefined
  let job: AbortController | undefined
  /** A request waiting for its first frame: what to quote, and where it started. */
  let waiting: { prompt: string; home: boolean; blank: boolean } | undefined
  let keysController: AbortController | undefined
  // Whether DevTools drew our last formatted object. Unknown until we try.
  let clickable: boolean | undefined =
    options.clickable === false || !registerFormatter() ? false : undefined
  const canClick = clickable !== false
  // Chrome only formats while DevTools is open, so an unformatted card is no
  // proof the setting is off. The picture says how to turn it on once DevTools
  // is known to be open: someone is using the picture, or it stayed unformatted
  // after DevTools opened.
  let hinted = false
  let probe = true,
    logging = false,
    frames = 0
  // DevTools formats stored messages when it opens or the setting changes.
  const unwatch = onFormatted(() => {
    if (logging || clickable === true || !canClick) return
    clickable = true
    setTimeout(() => draw(true), 0)
  })
  const ui = createConsoleUI({
    ...options,
    frameOnly: true,
    onAction(event) {
      status = event.humanFriendlyMessage || event.type
      options.onAction?.(event)
      // @ToAssistant, and any Button without an action, is the person's next
      // message. Send it after the click finishes drawing.
      if (event.type === 'continue_conversation' && event.humanFriendlyMessage.trim()) {
        const shown = event.humanFriendlyMessage.trim()
        const extra = [event.params.context, formValues(event.formName, event.formState)]
          .filter((part) => part !== undefined && part !== '')
          .map((part) => (typeof part === 'string' ? part : JSON.stringify(part)))
        setTimeout(() => void send(extra.length ? shown + '\n\n' + extra.join('\n') : shown, shown))
      } else if (event.type === 'open_url' && typeof event.params.url === 'string') {
        const url = event.params.url
        status =
          /^https?:/i.test(url) && globalThis.open?.(url, '_blank', 'noopener')
            ? 'Opened ' + url
            : 'Link: ' + url
      }
    },
    onError(errors) {
      if (errors.length) status = describeErrors(errors)
      options.onError?.(errors)
    },
    onFrame(frame) {
      options.onFrame?.(frame)
      if (!frame.loading && !frame.streaming && focus >= frame.controls.length) select()
      home = false
      waiting = undefined
      if (frame.streaming) streamDraw()
      else draw()
    },
  })
  // Each drawing appends a frame to the console. While streaming, draw at a
  // steady pace instead of once per chunk. DevTools formats a clickable screen
  // more slowly than a picture, so that one draws less often.
  let streamTimer: ReturnType<typeof setTimeout> | undefined,
    lastDraw = 0
  function streamDraw() {
    if (streamTimer) return
    const gap = clickable === true ? 160 : 90
    streamTimer = setTimeout(
      () => {
        streamTimer = undefined
        draw()
      },
      Math.max(0, lastDraw + gap - Date.now()),
    )
  }
  function palette(): Item[] | undefined {
    if (sourceView) return
    if (!editing && input.startsWith('/')) {
      const q = clean(input.slice(1)).replace(/\s+/g, '')
      const commands = ['back', 'templates', 'history', 'source', 'help', 'compact', 'standard', 'wide']
      return [
        ...(home ? [] : controlTargets()).map((t) => ({
          label: t.label,
          detail: t.detail,
          prompt: t.label,
          run: t.run,
        })),
        ...commands.map((name) => ({ label: '/' + name, detail: 'Command', prompt: '/' + name })),
        ...templates.map((t) => ({
          label: t.label,
          detail: 'Template',
          prompt: t.prompt,
          finish: t.finish,
        })),
        ...Object.keys(catalog).map((name) => ({ label: name, detail: 'Component', prompt: name })),
      ].filter((t) => clean(t.label).replace(/\s+/g, '').includes(q))
    }
    if (browsingHistory)
      return history.map(({ prompt }, i) => ({
        label: prompt,
        detail: '#' + (history.length - i),
        prompt,
      }))
    return home ? templates : undefined
  }
  // Everything that can be pressed on screen, in reading order. The same list
  // numbers the hint keys and fills the action palette.
  function targets(): Target[] {
    if (sourceView) return []
    const items = palette()
    if (items) {
      // As many rows as the card shows, so every number is on screen.
      const view = options.viewport?.()
      const rows = listRows(view?.landscape ? view.height : undefined)
      const start = items[0]?.glyph ? 0 : listStart(focus, items.length, rows)
      const end = items[0]?.glyph ? items.length : start + rows
      return items.slice(start, end).map((item, i) => ({
        id: 'i:' + (start + i),
        label: item.label,
        detail: item.detail ?? 'Open',
        run: () => choose(item, start + i),
      }))
    }
    return controlTargets()
  }
  function controlTargets(): Target[] {
    const list: Target[] = []
    const controls = ui.frame.controls
    for (const block of ui.frame.blocks) {
      if (block.kind !== 'control') continue
      const index = controls.findIndex((c) => c.id === block.id)
      const control = controls[index]
      if (!control) continue
      const field = control.field
      const at = () => {
        editing = undefined
        draft()
        select(index)
      }
      if (!field)
        list.push({
          id: 'c:' + control.id,
          label: block.label,
          detail: 'Button',
          run: () => (at(), apply(control)),
        })
      else if (!field.slider && field.choices?.length && field.choices.length <= 12)
        field.choices.forEach((option, k) => {
          // A disabled choice is shown greyed, never offered.
          if (option.disabled) return
          list.push({
            id: 'o:' + control.id + ':' + k,
            label: option.label,
            detail: control.id,
            run: () => {
              at()
              choice = k
              return apply(control, option.value)
            },
          })
        })
      else
        list.push({
          id: 'c:' + control.id,
          label: control.id,
          detail: field.slider ? 'Adjust' : 'Edit',
          run: () => {
            at()
            if (field.slider) {
              status = '← → to adjust ' + control.id + '. Enter types a value.'
              return draw()
            }
            return activate(control)
          },
        })
    }
    return list
  }
  function hints(): Record<string, string> | undefined {
    if (!active || input || editing || job || ui.frame.streaming) return
    const list = targets()
    return Object.fromEntries(list.map((t, i) => [t.id, hintKey(i, list.length)]))
  }
  function draw(force = false) {
    paint(force)
    options.onDraw?.()
  }
  function paint(force: boolean) {
    clearTimeout(typing)
    typing = undefined
    clearTimeout(streamTimer)
    streamTimer = undefined
    lastDraw = Date.now()
    const items = waiting ? undefined : palette()
    const frame: typeof ui.frame = sourceView
      ? {
          ...ui.frame,
          controls: [],
          blocks: [{ kind: 'text', tone: 'code', text: ui.source || 'No program yet.' }],
        }
      : waiting
        ? {
            ...(waiting.blank ? { blocks: [], controls: [] } : ui.frame),
            streaming: true,
            loading: false,
          }
        : ui.frame
    const title = sourceView
      ? 'OpenUI source'
      : waiting
        ? ''
        : input.startsWith('/') && !editing
          ? 'Commands and components'
          : browsingHistory
            ? 'Recent requests'
            : home
              ? 'What would you like to see?'
              : ''
    const {
      landscape,
      maxWidth,
      width: column,
      height,
    } = options.viewport?.() ?? { landscape: false, maxWidth: 620 }
    const visibleInput = editing?.field?.sensitive ? '•'.repeat(input.length) : input
    const state = {
      landscape,
      frame,
      active,
      prompt: waiting?.prompt ?? prompt,
      input: visibleInput,
      cursor,
      focus,
      choice,
      editing: editing?.id,
      status,
      items,
      title,
      previousPrompt: waiting ? prompt : previousPrompt,
      sourceView,
      page,
      mode: ui.displayMode,
      hints: hints(),
      pendingHint,
    }
    const picture = screen({ ...state, clickHint: canClick && clickable === false && hinted })
    // The clickable card has its own pages. It sets them once it is drawn.
    if (clickable !== true) {
      page = picture.index
      pageCount = picture.pages
    }
    const signature =
      ui.displayMode +
      maxWidth +
      '/' +
      column +
      '/' +
      height +
      '/' +
      page +
      '/' +
      backStack.length +
      // The card's History and Source buttons are not in the picture.
      (clickable === true ? (history.length > 0 ? 'h' : '') + (ui.source ? 's' : '') : '') +
      picture.svg
    if (!force && last === signature) return
    last = signature
    frames++
    if (ui.displayMode !== 'compact' && canClick && (clickable !== false || probe)) {
      probe = false
      const drawn = card(
        {
          ...state,
          height,
          items,
          home: items !== undefined && items === templates,
          hasHistory: history.length > 0,
          canGoBack: backStack.length > 0,
          hasSource: !!ui.source,
          maxWidth: Math.min(
            column ?? Infinity,
            landscape ? 1500 : ui.displayMode === 'wide' ? 960 : 640,
          ),
        },
        actions,
      )
      logging = true
      try {
        out.log('%c ', cardSpacer(drawn.height, height), drawn.view)
      } finally {
        logging = false
      }
      // Chrome calls the formatter while logging. Without it, the object is a
      // stray `{}`, which the picture's own spacer pushes out of view.
      clickable = wasFormatted(drawn.view)
      if (clickable) {
        page = drawn.page
        pageCount = drawn.pages
        return
      }
      page = picture.index
      pageCount = picture.pages
    }
    if (ui.displayMode === 'compact') {
      const lines = [title || prompt]
      if (items) items.forEach((item, i) => lines.push((i === focus ? '› ' : '  ') + item.label))
      else
        for (const b of frame.blocks) {
          if (b.kind === 'text') lines.push(b.text)
          if (b.kind === 'callout')
            lines.push(
              ...[b.title, ...b.lines]
                .filter(Boolean)
                .map((t, i) => (i ? '   ' : calloutMark[b.variant] + '  ') + t),
            )
          if (b.kind === 'row')
            lines.push(b.cells.map((c) => c.map((t) => t.text).join(' ')).join('  │  '))
          if (b.kind === 'image') lines.push(b.alt)
          if (b.kind === 'chart') lines.push(...b.lines)
          if (b.kind === 'table')
            for (const row of b.rows)
              lines.push(
                Object.entries(row)
                  .map(([k, v]) => k + ' ' + v)
                  .join(' · '),
              )
          if (b.kind === 'control')
            lines.push((frame.controls[focus]?.id === b.id ? '› ' : '  ') + b.label)
        }
      if (status) lines.push(status)
      if (active) lines.push('> ' + visibleInput)
      out.log('%c%s', spacerAbove(lines.length * 18 + 'px', height), lines.join('\n'))
      return
    }
    printScreen(out, picture, ui.displayMode === 'wide' ? Math.max(maxWidth, 900) : maxWidth, height)
  }
  // Clicks arrive from whichever frame the person clicked, so act on the
  // current program and ignore controls that no longer exist.
  const busy = () => !!job || ui.frame.streaming
  const current = (control: Control) => ui.frame.controls.find((c) => c.id === control.id)
  /** Whether the person has clicked something in the clickable card yet. */
  let clicked = false
  const actions: CardActions = {
    item(item, index) {
      clicked = true
      if (!busy()) void choose(item, index).catch(error)
    },
    control(control, value) {
      clicked = true
      if (busy()) return
      const live = current(control)
      if (!live) return error('That control changed. Use the newest screen.')
      editing = undefined
      draft()
      select(ui.frame.controls.indexOf(live))
      void apply(live, value)
    },
    edit(control) {
      clicked = true
      if (busy()) return
      const live = current(control)
      if (!live) return error('That control changed. Use the newest screen.')
      select(ui.frame.controls.indexOf(live))
      editing = live
      draft('')
      // The field itself and the page say how to type the value.
      status = ''
      draw()
    },
    command(name) {
      clicked = true
      if (name === 'stop') return stop()
      if (busy()) return
      if (name === 'previous' || name === 'next') {
        select()
        page = Math.max(0, Math.min(pageCount - 1, page + (name === 'next' ? 1 : -1)))
        draw()
      } else if (name === 'back') back()
      else if (name === 'templates') menu()
      else if (name === 'history') historyMenu()
      else void ask('/source').catch(error)
    },
  }
  /** The screen a streaming answer replaced, to return to if it stops. */
  let streamingFrom: (typeof backStack)[number] | undefined
  /** Screens to go back to, newest last, each with what the person had changed. */
  const backStack: {
    source: string
    prompt: string
    previousPrompt: string
    saved: ReturnType<typeof ui.snapshot>
  }[] = []
  function remember(screen: (typeof backStack)[number]) {
    if (!screen.source) return
    backStack.push(screen)
    backStack.splice(0, Math.max(0, backStack.length - 25))
  }
  /** Return to the screen before this answer, as the person left it. */
  function back() {
    // A request on its way has not replaced this screen yet. Cancel it instead.
    if (busy()) return stop()
    const screen = backStack.pop()
    if (!screen) {
      status = 'Nothing to go back to yet.'
      return draw()
    }
    stop()
    reset()
    home = false
    prompt = screen.prompt
    previousPrompt = screen.previousPrompt
    ui.render(screen.source, screen.saved)
    draw()
  }
  async function choose(item: Item, index: number) {
    if (item.run) {
      draft()
      select()
      status = ''
      return item.run()
    }
    const entry = browsingHistory ? history[index] : undefined
    if (!entry || entry.prompt !== item.prompt) return useTemplate(item)
    remember({ source: ui.source, prompt, previousPrompt, saved: ui.snapshot() })
    reset()
    previousPrompt = prompt
    prompt = entry.prompt
    ui.render(entry.source)
  }
  /** Send a template's request, or leave it in the composer to finish. */
  function useTemplate(template: Pick<Item, 'prompt' | 'finish'>): Promise<unknown> | void {
    if (template.finish === undefined) return ask(template.prompt)
    compose(template.prompt, template.finish)
  }
  /** Show a program as the answer to `request` without asking for one. Back returns here. */
  function show(request: string, source: string) {
    stop()
    remember({ source: ui.source, prompt, previousPrompt, saved: ui.snapshot() })
    reset()
    previousPrompt = prompt
    prompt = request
    ui.render(source)
    if (ui.source && !ui.errors.length) {
      history.unshift({ prompt, source: ui.source })
      history.splice(25)
    }
    draw()
  }
  function draft(value = '', pos = value.length) {
    input = value
    cursor = pos
  }
  function select(i = -1) {
    focus = i
    const list = ui.frame.controls[i]?.field?.choices
    choice = Math.max(0, list?.findIndex((c) => c.selected) ?? 0)
  }
  function reset() {
    draft()
    editing = undefined
    browsingHistory = false
    sourceView = false
    select()
    page = 0
    status = ''
  }
  function stop() {
    if (!job && !ui.frame.streaming) return
    job?.abort()
    job = undefined
    const before = streamingFrom
    streamingFrom = undefined
    if (ui.frame.streaming) dispose()
    reset()
    home = waiting ? waiting.home : !ui.source
    waiting = undefined
    status = 'Stopped.'
    // A partial answer is never kept, so return to the screen the request
    // replaced, as the person left it.
    if (before?.source) {
      prompt = before.prompt
      previousPrompt = before.previousPrompt
      ui.render(before.source, before.saved)
      home = false
    }
    draw()
  }
  function error(e: unknown) {
    status = e instanceof Error ? e.message : String(e)
    draw()
  }
  function menu() {
    stop()
    reset()
    probe = true
    home = true
    draw(true)
  }
  function historyMenu() {
    reset()
    browsingHistory = true
    if (history.length) select(0)
    else status = 'Send a request to start a history.'
    draw()
  }
  async function apply(control: Control, value?: unknown) {
    status = ''
    try {
      if (control.field) ui.fill(control.id, value)
      else await ui.click(control.id)
    } catch (e) {
      error(e)
    }
    draw()
  }
  async function ask(value: string) {
    const request = value.trim()
    if (!request) return
    // A field waiting for a value takes what was typed at the Console prompt.
    if (editing && !job && !ui.frame.streaming) {
      const control = editing
      editing = undefined
      draft()
      return apply(control, value)
    }
    probe = true
    if (options.clear && frames >= 150) {
      options.clear()
      frames = 0
    }
    const command = clean(request).replace(/^\//, '')
    if (command === 'back') {
      if (!busy()) reset()
      return back()
    }
    stop()
    reset()
    if (command === 'templates' || command === 'new') return menu()
    if (command === 'history') return historyMenu()
    if (command === 'components') {
      draft('/')
      select(0)
      draw()
      return
    }
    if (command === 'source') {
      sourceView = true
      draw()
      return
    }
    if (request.startsWith('/') && !['compact', 'wide', 'standard', 'help'].includes(command)) {
      draft(request)
      select(0)
      draw()
      return
    }
    if (['compact', 'standard', 'wide'].includes(command)) {
      ui.mode(command as 'compact' | 'standard' | 'wide')
      draw()
      return
    }
    const shortcut = /^0?[1-9]$/.test(command) && home ? templates[Number(command) - 1] : undefined
    if (shortcut) return useTemplate(shortcut)
    const match = request.match(/^(?:set\s+)?([\w.-]+)\s*(?:=|:|\s+to\s+)\s*(.*)$/i)
    const field = match && ui.frame.controls.find((c) => c.field && clean(c.id) === clean(match[1]))
    if (field && match) return apply(field, match[2])
    const label = command
      .replace(
        /^(?:please )?(?:show(?: me)?|switch to|select|use|choose|click|open|filter by|only) (?:the )?/,
        '',
      )
      .replace(/[.!?]+$/, '')
    const control = ui.frame.controls.find(
      (c) =>
        !c.field &&
        (clean(c.label) === label ||
          clean(c.id) === label ||
          (label.length >= 4 && clean(c.label).startsWith(label + ' ')) ||
          clean(c.label) === label.replace(/^(last|past) /, '')),
    )
    if (control) {
      previousPrompt = prompt
      prompt = request
      return apply(control)
    }
    for (const c of ui.frame.controls) {
      const option = c.field?.choices?.find((item) => clean(item.label) === label)
      if (option) return apply(c, option.value)
    }
    return send(request)
  }
  /** Leave the waiting screen. With nothing drawn, go back to where the request started. */
  function settle() {
    if (waiting) home = waiting.home
    waiting = undefined
  }
  /**
   * Send the drawn answer's errors back to the model once and merge the
   * statements it returns. Keep the first drawing if the fix is worse.
   * Returns what was fixed, such as "2 invalid values in Card".
   */
  async function correct(signal: AbortSignal): Promise<string> {
    const errors = ui.errors
    if (!options.correct) return ''
    const drawn = { source: ui.source, saved: ui.snapshot() }
    status = `Asking the model to fix ${problems(errors)}…`
    draw()
    let text: Reply['source']
    try {
      const fix = await options.correct(correction(errors, prompt), drawn.source, signal, errors)
      text = fix.patch ?? fix.source
      if (text !== undefined && typeof text !== 'string') {
        let all = ''
        for await (const chunk of text) {
          if (signal.aborted) return ''
          all += chunk
        }
        text = all
      }
    } catch {
      return ''
    }
    if (signal.aborted || !text?.trim()) return ''
    ui.patch(text)
    if (!ui.frame.blocks.length || ui.errors.length > errors.length) {
      ui.render(drawn.source, drawn.saved)
      return ''
    }
    return ui.errors.length ? '' : problems(errors)
  }
  /** Ask the model, skipping commands and label matching. `shown` is what the screen quotes. */
  async function send(request: string, shown = request) {
    stop()
    reset()
    const current = new AbortController()
    job = current
    try {
      const response = options.respond(request, ui.source, current.signal)
      // Quote the request right away. A follow-up keeps the current screen.
      if (response instanceof Promise) {
        waiting = { prompt: shown, home, blank: home || !ui.source }
        status = 'Thinking…'
        draw()
      }
      const answer = await response
      if (current.signal.aborted) return
      let empty = false,
        fixed = ''
      if (answer.source !== undefined || answer.patch !== undefined) {
        const before = {
          source: ui.source,
          prompt,
          previousPrompt,
          blocks: ui.frame.blocks.length,
          saved: ui.snapshot(),
        }
        previousPrompt = prompt
        prompt = shown
        home = false
        const streamed = answer.patch === undefined && typeof answer.source !== 'string'
        // A streamed answer shows its message once it is complete.
        status = streamed ? '' : (answer.message ?? '')
        if (!streamed) waiting = undefined
        if (answer.patch !== undefined) ui.patch(answer.patch)
        else if (typeof answer.source === 'string') ui.render(answer.source)
        else if (answer.source) {
          streamingFrom = before
          try {
            await ui.stream(smooth(answer.source, current.signal))
          } catch (e) {
            // A stream that breaks off leaves no partial answer. Put back
            // the screen it was replacing, as the person left it.
            if (!current.signal.aborted) {
              ui.render(before.source, before.saved)
              prompt = before.prompt
              previousPrompt = before.previousPrompt
              home = !before.source
            }
            throw e
          } finally {
            if (streamingFrom === before) streamingFrom = undefined
          }
        }
        if (current.signal.aborted) return
        // A stream shows its newest page as it arrives. Read it from the start.
        page = 0
        // A model can stop mid-program and leave nothing to draw. Keep the
        // last screen rather than replace it with an empty one.
        if (!ui.frame.blocks.length && before.blocks) {
          empty = true
          ui.render(before.source, before.saved)
          prompt = before.prompt
          previousPrompt = before.previousPrompt
        } else {
          remember(before)
          // Only an answer that drew something is worth fixing. One that drew
          // nothing says so below, and asking again is the better repair.
          if (ui.errors.length && ui.frame.blocks.length) {
            settle()
            fixed = await correct(current.signal)
            if (current.signal.aborted) return
          }
          if (ui.source && !ui.errors.length) {
            history.unshift({ prompt, source: ui.source })
            history.splice(25)
          }
        }
      }
      settle()
      // Say what went wrong instead of the reply's own message.
      status = empty
        ? 'That answer had nothing to show, so the last screen stays. Try asking again.'
        : ui.errors.length
          ? describeErrors(ui.errors)
          : ui.source && !ui.frame.blocks.length
            ? 'That answer had nothing to show. Try asking again.'
            : [answer.message, fixed && `Fixed ${fixed} on a second pass.`].filter(Boolean).join(' ')
      // Done, so the final screen can offer hint keys.
      if (job === current) job = undefined
      draw()
    } catch (e) {
      if (current.signal.aborted) return
      settle()
      error(e)
    } finally {
      if (job === current) job = undefined
    }
  }
  function insert(value: string) {
    if (!active || job || ui.frame.streaming) return
    draft(input.slice(0, cursor) + value + input.slice(cursor), cursor + value.length)
    if (!editing) {
      browsingHistory = false
      sourceView = false
      select(input.startsWith('/') ? 0 : -1)
      status = ''
    }
    typed()
  }
  // DevTools asks the page about every button in a clickable screen, which
  // takes longer than a keystroke. Draw typed text at most every 60 ms there.
  function typed() {
    if (clickable !== true) return draw()
    typing ??= setTimeout(() => draw(), 60)
  }
  function activate(control: Control) {
    const field = control.field
    if (!field) return apply(control)
    if (field.choices?.length && !field.slider) {
      const option = field.choices[choice]
      if (option?.disabled) {
        status = option.label + ' is unavailable.'
        return draw()
      }
      return apply(control, option?.value)
    }
    editing = control
    draft('')
    status = 'Editing ' + control.id + '. Type a new value.'
    draw()
  }
  async function key(key: string, shift = false) {
    // Someone driving the picture with keys can see it, so DevTools is open.
    if (active && clickable === false) hinted = true
    if (!active) return
    if (sourceView && !['PageDown', 'PageUp', 'Escape'].includes(key)) return
    if (job || ui.frame.streaming) {
      if (key === 'Escape') stop()
      return
    }
    const items = palette()
    const count = items?.length ?? ui.frame.controls.length
    const control = items ? undefined : ui.frame.controls[focus]
    const keys = hints()
    if (keys && /^[1-9]$/.test(key)) {
      const list = targets()
      const wanted = pendingHint + key
      const index = list.findIndex((_, i) => hintKey(i, list.length) === wanted)
      if (index >= 0) {
        pendingHint = ''
        await list[index].run()
      } else if (list.length > 9 && !pendingHint && Number(key) <= Math.ceil(list.length / 9)) {
        pendingHint = key
        draw()
      } else {
        pendingHint = ''
        draw()
      }
      return
    }
    if (pendingHint) {
      pendingHint = ''
      if (key === 'Escape') return draw()
    }
    if (key === 'Escape') {
      if (editing || input || focus >= 0 || browsingHistory || sourceView) {
        reset()
        draw()
      } else pause()
    } else if (key === 'Enter') {
      if (editing) {
        const c = editing
        const value = input
        editing = undefined
        draft()
        await apply(c, value)
      } else if (items?.[focus]) await choose(items[focus], focus)
      else if (input) await ask(input)
      else if (control) await activate(control)
    } else if (key === 'Backspace' || key === 'Delete') {
      if (key === 'Backspace' && cursor > 0) {
        const prev = Array.from(input.slice(0, cursor)).at(-1)!
        draft(input.slice(0, cursor - prev.length) + input.slice(cursor), cursor - prev.length)
      } else if (key === 'Delete')
        draft(
          input.slice(0, cursor) +
            input.slice(cursor + (Array.from(input.slice(cursor))[0]?.length ?? 0)),
          cursor,
        )
      insert('')
    } else if (key === 'ArrowLeft' || key === 'ArrowRight') {
      const delta = key === 'ArrowRight' ? 1 : -1
      const choices = control?.field?.choices
      if (home && items?.length && !input && !editing) select(focus < 0 ? 0 : wrap(focus + delta, count))
      else if (!editing && control?.field?.slider) {
        const { step, min } = control.field.slider
        const value = control.field.value
        await apply(control, Number((Array.isArray(value) ? value[0] : value) ?? min) + delta * step)
      } else if (!editing && choices?.length) choice = wrap(choice + delta, choices.length)
      else if (delta > 0) cursor += Array.from(input.slice(cursor))[0]?.length ?? 0
      else cursor -= Array.from(input.slice(0, cursor)).at(-1)?.length ?? 0
      draw()
    } else if (key === 'Home' || key === 'End') {
      cursor = key === 'Home' ? 0 : input.length
      draw()
    } else if (key === 'PageUp' || key === 'PageDown') {
      if (editing) return
      select()
      page = Math.max(0, Math.min(pageCount - 1, page + (key === 'PageUp' ? -1 : 1)))
      draw()
    } else if (key === 'Tab' || key === 'ArrowUp' || key === 'ArrowDown') {
      if (editing) return
      const back = key === 'ArrowUp' || (key === 'Tab' && shift)
      select(focus === -1 ? (back ? count - 1 : count ? 0 : -1) : wrap(focus + (back ? -1 : 1), count))
      draw()
    } else if (Array.from(key).length === 1) insert(key)
  }
  /** Ctrl+K or Cmd+K: list every action on the screen. Type to filter. */
  function openPalette() {
    if (!active || job || ui.frame.streaming || editing) return
    browsingHistory = false
    sourceView = false
    draft('/')
    select(0)
    status = ''
    draw()
  }
  // Chrome replays messages logged before DevTools opened without formatting
  // them. Opening DevTools resizes a docked page or takes focus, so try the
  // clickable screen again then.
  // DevTools may still be attaching, so try again shortly after as well.
  let rechecks: ReturnType<typeof setTimeout>[] = []
  function recheck() {
    if (!canClick || clickable !== false) return
    rechecks.forEach(clearTimeout)
    const attempt = (last = false) => {
      if (clickable !== false) return
      probe = true
      if (last) hinted = true
      draw(true)
    }
    attempt()
    rechecks = [300, 1000, 2500, 5000, 9000].map((ms) => setTimeout(() => attempt(ms === 9000), ms))
  }
  function start() {
    active = true
    probe = true
    draw(true)
  }
  /**
   * Start a request for the person to finish: put `text` in the composer with
   * the cursor at its end, turn the keyboard on and show `note` as the status.
   * Enter sends it like any typed request.
   */
  function compose(text: string, note = '') {
    stop()
    reset()
    draft(text)
    status = note
    start()
  }
  function pause() {
    active = false
    draw(true)
  }
  // Only the host that calls start() can forward ordinary keystrokes.
  // Never read text from other page editors or keep listening after disposal.
  function attach(host: Window) {
    keysController?.abort()
    function inEditor(event: Event) {
      return (
        event.target instanceof Element &&
        event.target.closest('input,textarea,select,[contenteditable]')
      )
    }
    const keys = [
      'Backspace',
      'Delete',
      'Tab',
      'Enter',
      'Escape',
      'ArrowUp',
      'ArrowDown',
      'ArrowLeft',
      'ArrowRight',
      'Home',
      'End',
      'PageUp',
      'PageDown',
    ]
    const controller = new AbortController()
    keysController = controller
    const listeners = { signal: controller.signal }
    // Clicking anywhere on the page gives it the keyboard.
    host.addEventListener('focus', () => active || start(), listeners)
    host.addEventListener(
      'blur',
      () => {
        if (active) pause()
        else recheck()
      },
      listeners,
    )
    host.addEventListener(
      'keydown',
      (event) => {
        if (
          active &&
          !inEditor(event) &&
          (event.ctrlKey || event.metaKey) &&
          !event.altKey &&
          event.key.toLowerCase() === 'k'
        ) {
          event.preventDefault()
          return openPalette()
        }
        // Alt ← goes back, like a browser.
        if (
          active &&
          !inEditor(event) &&
          event.altKey &&
          !event.ctrlKey &&
          !event.metaKey &&
          event.key === 'ArrowLeft' &&
          !editing
        ) {
          event.preventDefault()
          return back()
        }
        if (
          !active ||
          inEditor(event) ||
          event.metaKey ||
          event.ctrlKey ||
          event.altKey ||
          event.isComposing
        )
          return
        if (Array.from(event.key).length > 1 && !keys.includes(event.key)) return
        event.preventDefault()
        void key(event.key, event.shiftKey).catch(error)
      },
      listeners,
    )
    host.addEventListener(
      'paste',
      (event) => {
        if (!active || inEditor(event)) return
        event.preventDefault()
        insert(event.clipboardData?.getData('text/plain') ?? '')
      },
      listeners,
    )
    return () => {
      controller.abort()
      if (keysController === controller) active = false
    }
  }
  const originalMode = ui.mode
  const dispose = ui.destroy
  return Object.assign(ui, {
    destroy() {
      unwatch()
      rechecks.forEach(clearTimeout)
      clearTimeout(typing)
      clearTimeout(streamTimer)
      active = false
      keysController?.abort()
      job?.abort()
      job = undefined
      reset()
      home = true
      history.length = 0
      previousPrompt = prompt = last = ''
      dispose()
    },
    replay: () => draw(true),
    resize() {
      if (canClick && clickable === false) recheck()
      else draw()
    },
    mode(next: Parameters<typeof ui.mode>[0]) {
      originalMode(next)
      draw()
    },
    attach,
    ask,
    show,
    menu,
    key,
    insert,
    openPalette,
    start,
    compose,
    pause,
    stop,
    isActive: () => active,
    /** True while a request is on its way or its answer is streaming. */
    isBusy: () => busy(),
    /** What is in the composer. */
    composerText: () => input,
    /** Return to the previous screen as the person left it. */
    back,
    /** Whether there is a screen to go back to. */
    canGoBack: () => backStack.length > 0,
    /** True once DevTools drew the last screen as a clickable card, false if it did not. */
    isClickable: () => clickable,
    /** True once the person has clicked a button in the clickable card. */
    hasClicked: () => clicked,
    /** The field waiting for a typed value, if any. */
    editingField: () => editing?.id,
  })
}

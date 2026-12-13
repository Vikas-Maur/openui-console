import { createConsoleUI, catalog, type Options, type Control } from './index'
import { actionMenu, wasFormatted, type ActionItem } from './formatters'
import { controlActions } from './output'
import { screen, printScreen, paletteStart, type ScreenItem } from './screen'

export interface Reply {
  message?: string
  source?: string | AsyncIterable<string>
  patch?: string
}
export interface ChatOptions extends Omit<Options, 'interactive' | 'frameOnly' | 'beforeSnapshot'> {
  templates?: (ScreenItem & { prompt: string })[]
  respond: (text: string, previous: string, signal: AbortSignal) => Reply | Promise<Reply>
  /** Opt into replacing the whole Console on each live keyboard update. */
  clear?: () => void
  /** Add DevTools actions below each completed screen. */
  interactive?: boolean
  viewport?: () => { landscape: boolean; maxWidth: number }
}
const clean = (s: string) =>
  s
    .toLowerCase()
    .replace(/^[▸▾]\s*/, '')
    .trim()
const wrap = (index: number, length: number) => (length ? (index + length) % length : -1)
type Item = ScreenItem & { prompt: string }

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
    last = ''
  let editing: Control | undefined
  let job: AbortController | undefined
  let keysController: AbortController | undefined
  let draftTimer: ReturnType<typeof setTimeout> | undefined
  let menuVersion = 0
  const ui = createConsoleUI({
    ...options,
    frameOnly: true,
    onAction(event) {
      status = event.humanFriendlyMessage || event.type
      options.onAction?.(event)
    },
    onError(errors) {
      if (errors.length) status = errors[0].message
      options.onError?.(errors)
    },
    onFrame(frame) {
      options.onFrame?.(frame)
      if (!frame.loading && !frame.streaming && focus >= frame.controls.length) select()
      home = false
      if (!frame.streaming || (active && options.clear)) draw()
    },
  })
  function palette(): Item[] | undefined {
    if (sourceView) return
    if (!editing && input.startsWith('/')) {
      const q = clean(input.slice(1)).replace(/\s+/g, '')
      const commands = ['templates', 'history', 'source', 'help', 'compact', 'standard', 'wide']
      return [
        ...commands.map((name) => ({ label: '/' + name, detail: 'Command', prompt: '/' + name })),
        ...templates.map((t) => ({ label: t.label, detail: 'Template', prompt: t.prompt })),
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
  function actions(items?: Item[]) {
    const version = ++menuVersion
    const buttons: ActionItem[] = []
    const add = (label: string, run: ActionItem['run']) => buttons.push({ key: label, label, run })
    if (items) {
      const start = items[0]?.glyph ? 0 : paletteStart(focus, items.length)
      const visible = items[0]?.glyph ? items : items.slice(start, start + 8)
      visible.forEach((item, i) => add(item.label, () => choose(item, start + i)))
    } else if (!sourceView) {
      buttons.push(
        ...controlActions(ui.frame, true, (control, value) => {
          reset()
          // A direct edit uses the control's prompt. Choice buttons supply a value.
          void apply(control, value)
        }),
      )
    }
    if (page > 0) add('Previous page', () => turnPage(-1))
    if (page + 1 < pageCount) add('Next page', () => turnPage(1))
    if (!home || browsingHistory || sourceView || input.startsWith('/')) add('Templates', menu)
    if (typeof globalThis.prompt === 'function')
      add('Ask…', () => {
        const request = globalThis.prompt('Ask for a UI')
        if (request?.trim()) void ask(request)
        else draw()
      })
    if (!buttons.length) return
    for (const button of buttons) {
      const run = button.run
      // Defer native getters until DevTools finishes inspection. A blur on
      // the way to the Console must leave the latest controls operable.
      button.run = () =>
        setTimeout(() => {
          if (version !== menuVersion || job || ui.frame.streaming) return
          menuVersion++
          last = ''
          run()
        }, 0)
    }
    const controls = actionMenu(buttons, true)
    out.log('%cActions %o', 'font-weight:bold', controls)
    if (!wasFormatted(controls)) {
      out.log('%s', 'Expand ▸ Actions and click (…) beside a name.')
      if (items === templates)
        out.log(
          '%s',
          'For buttons, enable custom formatters in DevTools Settings → Preferences → Console, then reload.',
        )
    }
  }
  function draw(force = false) {
    clearTimeout(draftTimer)
    if (ui.frame.streaming && !options.clear) return
    const items = palette()
    const frame: typeof ui.frame = sourceView
      ? {
          ...ui.frame,
          controls: [],
          blocks: [{ kind: 'text', tone: 'code', text: ui.source || 'No program yet.' }],
        }
      : ui.frame
    const title = sourceView
      ? 'OpenUI source'
      : input.startsWith('/') && !editing
        ? 'Commands and components'
        : browsingHistory
          ? 'Recent requests'
          : home
            ? 'What would you like to see?'
            : ''
    const { landscape, maxWidth } = options.viewport?.() ?? { landscape: false, maxWidth: 620 }
    const visibleInput = editing?.field?.sensitive ? '•'.repeat(input.length) : input
    const picture = screen({
      transcript: !options.clear,
      landscape,
      frame,
      active,
      prompt,
      input: visibleInput,
      cursor,
      focus,
      choice,
      editing: editing?.id,
      status,
      items,
      title,
      previousPrompt,
      sourceView,
      page,
      mode: ui.displayMode,
    })
    page = picture.index
    pageCount = picture.pages
    const signature = ui.displayMode + maxWidth + picture.svg
    if (!force && last === signature) return
    last = signature
    if (active) options.clear?.()
    if (ui.displayMode === 'compact') {
      const lines = [title || prompt]
      if (items) items.forEach((item, i) => lines.push((i === focus ? '› ' : '  ') + item.label))
      else
        for (const b of frame.blocks) {
          if (b.kind === 'text') lines.push(b.text)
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
      if (active && (options.clear || visibleInput)) lines.push('> ' + visibleInput)
      out.log('%s', lines.join('\n'))
    } else printScreen(out, picture, ui.displayMode === 'wide' ? Math.max(maxWidth, 900) : maxWidth)
    if (options.interactive && !frame.streaming) actions(items)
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
    clearTimeout(draftTimer)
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
    if (ui.frame.streaming) dispose()
    reset()
    home = !ui.source
    status = 'Stopped.'
    draw()
  }
  function error(e: unknown) {
    status = e instanceof Error ? e.message : String(e)
    draw()
  }
  function menu() {
    stop()
    reset()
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
      if (control.field && value !== undefined) ui.fill(control.id, value)
      else await ui.click(control.id)
    } catch (e) {
      error(e)
    }
    draw()
  }
  async function ask(value: string) {
    const request = value.trim()
    if (!request) return
    stop()
    reset()
    const command = clean(request).replace(/^\//, '')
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
    if (shortcut) return ask(shortcut.prompt)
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
    if (!options.clear) last = ''
    const current = new AbortController()
    job = current
    try {
      const response = options.respond(request, ui.source, current.signal)
      if (response instanceof Promise && active) {
        if (options.clear) {
          status = 'Waiting for a response…'
          draw()
        } else out.log('%s', 'Waiting for a response…')
      }
      const answer = await response
      if (current.signal.aborted) return
      status = answer.message ?? ''
      if (answer.source !== undefined || answer.patch !== undefined) {
        previousPrompt = prompt
        prompt = request
        home = false
        if (answer.patch !== undefined) ui.patch(answer.patch)
        else if (typeof answer.source === 'string') ui.render(answer.source)
        else if (answer.source) {
          if (active && !options.clear) out.log('%s', 'Streaming…  Esc to stop')
          await ui.stream(answer.source)
        }
        if (current.signal.aborted) return
        if (ui.source && !ui.errors.length) {
          history.unshift({ prompt, source: ui.source })
          history.splice(25)
        }
      }
      draw()
    } catch (e) {
      if (!current.signal.aborted) error(e)
    } finally {
      if (job === current) job = undefined
    }
  }
  // Console messages are immutable. Append a short draft only after typing pauses.
  function showDraft() {
    if (options.clear) return draw()
    clearTimeout(draftTimer)
    draftTimer = setTimeout(() => {
      if (!editing && input.startsWith('/')) return draw()
      const value = editing?.field?.sensitive ? '•'.repeat(input.length) : input
      const start = Math.max(0, cursor - 60)
      out.log('%s', '› ' + value.slice(start, cursor) + '│' + value.slice(cursor, cursor + 20))
    }, 180)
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
    showDraft()
  }
  function activate(control: Control) {
    const field = control.field
    if (!field) return apply(control)
    if (field.choices?.length && !field.slider) return apply(control, field.choices[choice]?.value)
    editing = control
    draft('')
    status = 'Editing ' + control.id + '. Type a new value.'
    draw()
  }
  function choose(item: Item, index: number) {
    if (!browsingHistory) return ask(item.prompt)
    const entry = history[index]
    reset()
    previousPrompt = prompt
    prompt = entry.prompt
    ui.render(entry.source)
  }
  function turnPage(delta: number) {
    select()
    page = Math.max(0, Math.min(pageCount - 1, page + delta))
    draw()
  }
  function showSelection() {
    // Keep a large result in place while the keyboard moves through its actions.
    const items = palette()
    if (options.clear || pageCount > 1 || (items && items !== templates)) return draw()
    clearTimeout(draftTimer)
    const control = items ? undefined : ui.frame.controls[focus]
    const field = control?.field
    const label = items?.[focus]?.label ?? field?.name ?? control?.label
    if (!label) return
    const option = field?.slider ? field.value : field?.choices?.[choice]?.label
    const hint = field?.slider ? '← → adjust' : field?.choices?.length ? '← → choose' : ''
    out.log('%s', ['› ' + label, option, hint, 'Enter to select'].filter(Boolean).join('   '))
  }
  async function key(key: string, shift = false) {
    if (!active) return
    if (sourceView && !['PageDown', 'PageUp', 'Escape'].includes(key)) return
    if (job || ui.frame.streaming) {
      if (key === 'Escape') stop()
      return
    }
    const items = palette()
    const count = items?.length ?? ui.frame.controls.length
    const control = items ? undefined : ui.frame.controls[focus]
    if (key === 'Escape') {
      if (editing || input || focus >= 0 || browsingHistory || sourceView) {
        reset()
        draw()
      } else {
        pause()
        if (!options.clear) out.log('%s', 'Keyboard paused · Click the page to resume.')
      }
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
      else {
        if (delta > 0) cursor += Array.from(input.slice(cursor))[0]?.length ?? 0
        else cursor -= Array.from(input.slice(0, cursor)).at(-1)?.length ?? 0
        return showDraft()
      }
      showSelection()
    } else if (key === 'Home' || key === 'End') {
      cursor = key === 'Home' ? 0 : input.length
      showDraft()
    } else if (key === 'PageUp' || key === 'PageDown') {
      if (editing) return
      turnPage(key === 'PageUp' ? -1 : 1)
    } else if (key === 'Tab' || key === 'ArrowUp' || key === 'ArrowDown') {
      if (editing) return
      const back = key === 'ArrowUp' || (key === 'Tab' && shift)
      select(focus === -1 ? (back ? count - 1 : count ? 0 : -1) : wrap(focus + (back ? -1 : 1), count))
      showSelection()
    } else if (Array.from(key).length === 1) insert(key)
  }
  function start() {
    if (active) return
    active = true
    if (options.clear) draw(true)
    else {
      out.log('%s', 'Keyboard on · Type a request or use ↑ ↓ and Enter. Esc pauses.')
      if (input) showDraft()
    }
  }
  function pause() {
    active = false
    clearTimeout(draftTimer)
    if (options.clear && !options.interactive) draw(true)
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
    host.addEventListener(
      'blur',
      () => {
        if (active) pause()
      },
      listeners,
    )
    host.addEventListener(
      'keydown',
      (event) => {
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
      if (keysController === controller) {
        clearTimeout(draftTimer)
        active = false
      }
    }
  }
  const originalMode = ui.mode
  const dispose = ui.destroy
  return Object.assign(ui, {
    destroy() {
      menuVersion++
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
    resize: () => draw(),
    mode(next: Parameters<typeof ui.mode>[0]) {
      originalMode(next)
      draw()
    },
    attach,
    ask,
    menu,
    key,
    insert,
    start,
    pause,
    stop,
    isActive: () => active,
  })
}

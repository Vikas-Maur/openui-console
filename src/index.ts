import { autoClose, mergeStatements, type Library, type OpenUIError } from '@openuidev/lang-core'
import {
  createRendererRuntime,
  type RendererCallbacks,
  type RendererView,
  type ToolProviderInput,
} from '@openuidev/lang-core/runtime'
import { cardOrder, growingText, pendingStatements } from './stream'
import { layout, type Frame } from './layout'
import { library } from './library'
import { printer, type ConsoleTarget, type Mode } from './output'
export { catalog, library } from './library'
export type { Frame, Block, Control } from './layout'
export type { Mode, ConsoleTarget } from './output'

export interface Options extends RendererCallbacks {
  /** A custom host can consume frames without duplicating the native block log. */
  frameOnly?: boolean
  console?: ConsoleTarget
  library?: Library
  tools?: ToolProviderInput
  initialState?: Record<string, unknown>
  mode?: Mode
  /** Offer clickable controls. A callback can report formatter support from a previous log. */
  interactive?: boolean | (() => boolean)
  /** Return true when the host reset its output and needs the whole frame. */
  beforeSnapshot?: () => boolean
  onFrame?: (frame: Frame) => void
}

/** A program's changed values: its `$state` and unsaved field drafts. */
export interface Snapshot {
  state: Record<string, unknown>
  local: Map<string, unknown>
}

export function createConsoleUI(options: Options = {}) {
  const out = options.console ?? console
  const print = printer(out, options.interactive, options.beforeSnapshot)
  const local = new Map<string, unknown>()
  let mode = options.mode ?? 'standard'
  let source = '',
    streaming = false,
    revision = 0
  let frame: Frame = { blocks: [], controls: [], streaming, loading: false }
  let errors: OpenUIError[] = []
  let view: RendererView | undefined
  let dispose = () => {}
  let runtime = makeRuntime()
  function makeRuntime() {
    const rt = createRendererRuntime({
      library: options.library ?? library,
      initialState: () => options.initialState,
      toolProvider: () => options.tools,
      callbacks: () => ({
        ...options,
        onAction: (event) => {
          if (options.onAction) options.onAction(event)
          else
            out.log('%c%s %o', 'color:#909090', event.humanFriendlyMessage || event.type, event.params)
        },
        onError: (items) => {
          errors = items
          if (options.onError) options.onError(items)
          else for (const error of items) out.warn('%s', error.message)
        },
      }),
    })
    let queued = false
    const off = rt.subscribe(() => {
      if (!queued) {
        queued = true
        queueMicrotask(() => {
          queued = false
          if (rt === runtime && view) paint()
        })
      }
    })
    dispose = () => {
      off()
      rt.unmount()
    }
    return rt
  }
  function paint(reset = false, shown = source) {
    const program = cardOrder(shown)
    let result = runtime.render(program, streaming)
    // Mount/commit seeds $state and query defaults. Read again before logging:
    // unlike a DOM renderer we cannot take an incorrect first value back.
    runtime.mount()
    runtime.commit()
    result = runtime.render(program, streaming)
    runtime.commit()
    view = result.view
    const unresolved = runtime.getParseResult()?.meta.unresolved ?? []
    const pending = streaming ? pendingStatements(program, unresolved) : undefined
    frame = layout(result.tree.root, view, local, result.tree.isQueryLoading, pending)
    if (streaming && unresolved.length) frame.more = true
    const generation = revision
    if (!options.frameOnly)
      print(
        frame,
        mode,
        (id, value) => {
          if (generation !== revision) return
          const failed = (e: unknown) => {
            if (generation !== revision) return
            paint()
            out.warn('%s', String(e))
          }
          if (value === undefined) void click(id).catch(failed)
          else {
            try {
              fill(id, value)
            } catch (e) {
              failed(e)
            }
          }
        },
        reset,
        (next) => {
          if (generation !== revision || streaming) return
          mode = next
          paint(true)
        },
      )
    options.onFrame?.(frame)
  }
  function clear() {
    revision++
    dispose()
    source = ''
    streaming = false
    errors = []
    view = undefined
    local.clear()
    frame = { blocks: [], controls: [], streaming, loading: false }
  }
  function start() {
    clear()
    runtime = makeRuntime()
  }
  function render(program: string, saved?: Snapshot) {
    start()
    source = program
    paint(true)
    if (!saved || !view) return
    // Put back what the person changed: $state values and unsaved field drafts.
    for (const [key, value] of Object.entries(saved.state)) view.store.set(key, value)
    for (const [key, value] of saved.local) local.set(key, value)
    paint()
  }
  function patch(program: string) {
    if (streaming) throw new Error('Finish the current stream before editing')
    source = mergeStatements(source, program)
    paint()
  }
  async function stream(chunks: AsyncIterable<string> | Iterable<string>) {
    start()
    const generation = revision
    streaming = true
    let buffer = '',
      boundary = 0,
      first = true,
      shown = '',
      // The last drawable form of the statement still arriving, and where it starts.
      held = '',
      heldAt = -1
    try {
      for await (const chunk of chunks) {
        if (generation !== revision) return
        buffer += chunk
        // Commit complete lines only. The parser still resolves forward references.
        const end = buffer.lastIndexOf('\n') + 1
        if (
          chunk.includes('\n') &&
          end > boundary &&
          !autoClose(buffer.slice(boundary, end)).wasIncomplete
        ) {
          source = buffer.slice(0, end)
          boundary = end
        }
        // A frame-only host redraws whole frames, so it can also show the
        // paragraph that is still arriving.
        // Between two arguments the statement is briefly not drawable. Keep
        // its last drawable form until the next one, so nothing blinks out.
        const growing = options.frameOnly ? growingText(buffer.slice(boundary)) : ''
        if (growing) [held, heldAt] = [growing, boundary]
        else if (heldAt !== boundary) held = ''
        const program = source + held
        if (program === shown) continue
        shown = program
        paint(first, program)
        first = false
      }
    } catch (error) {
      // A failed transport must never unlock a partial form or run a pending query.
      if (generation !== revision) return
      clear()
      options.onFrame?.(frame)
      throw error
    }
    if (generation === revision) {
      source = buffer
      streaming = false
      paint(first)
    }
  }
  function find(id: string | number) {
    if (frame.streaming) throw new Error('Controls are locked while streaming')
    const item =
      typeof id === 'number'
        ? frame.controls[id - 1]
        : (frame.controls.find((c) => c.id === id) ?? frame.controls.find((c) => c.label === id))
    if (!item) throw new Error('Unknown control ' + id + '. Call ui.help() for available controls.')
    return item
  }
  async function click(id: string | number) {
    const generation = revision
    try {
      await find(id).run()
    } catch (error) {
      // A failed submit marks its fields. Draw them with their errors.
      if (generation === revision && !streaming && view) paint()
      throw error
    }
    if (generation === revision) paint()
  }
  function fill(name: string, value: unknown) {
    const input = find(name).field
    if (!input) throw new Error(name + ' is not a field')
    input.set(value)
    paint()
  }
  function help() {
    out.log('%cOpenUI Console', 'font-weight:bold;font-size:15px')
    out.log('ui.render(source)    ui.stream(chunks)    ui.patch(changes)    ui.replay()')
    out.log('ui.click(id)    ui.fill(name, value)    ui.mode("compact" | "standard" | "wide")')
    if (frame.controls.length)
      out.table(
        frame.controls.map(({ id, label, field }, i) => ({
          number: i + 1,
          id,
          label,
          method: field ? 'fill' : 'click',
        })),
      )
  }
  return {
    render,
    stream,
    patch,
    click,
    fill,
    help,
    get displayMode() {
      return mode
    },
    get frame() {
      return frame
    },
    get source() {
      return source
    },
    get meta() {
      return view ? runtime.getParseResult()?.meta : undefined
    },
    get errors() {
      return errors
    },
    get state() {
      return view?.store.getSnapshot() ?? {}
    },
    /** What the person changed in this program, for `render(source, saved)` later. */
    snapshot(): Snapshot {
      return { state: { ...(view?.store.getSnapshot() ?? {}) }, local: new Map(local) }
    },
    mode(next: Mode) {
      if (!['compact', 'standard', 'wide'].includes(next)) throw new Error('Unknown display mode')
      mode = next
      if (view) paint(true)
    },
    replay() {
      if (view) paint(true)
    },
    retry() {
      runtime.retry()
    },
    destroy: clear,
  }
}

export { createConsoleChat, smooth, type ChatOptions, type Reply } from './chat'

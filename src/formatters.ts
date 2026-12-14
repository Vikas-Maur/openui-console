import { calloutMark, type Frame, type Tone } from './layout'
import { svgDataUrl } from './charts'

// Chrome's custom formatter protocol uses JSONML. A nested object with a body is
// a real disclosure control in DevTools. Chrome requests the body on first open.
// Recognize only our own objects. Never inspect a property of an unrelated log.
export type JsonML = [string, Record<string, unknown>, ...(string | JsonML)[]]
type Entry = { header: JsonML | (() => JsonML); open?: () => void; body?: JsonML }
const formatted = new WeakSet<object>()
export const wasFormatted = (object: object) => formatted.has(object)
const entries = new WeakMap<object, Entry>()
const watchers = new Set<() => void>()
const formatter = {
  header(object: object) {
    const entry = entries.get(object)
    if (!entry) return null
    formatted.add(object)
    // DevTools may format stored messages later, when it opens. Tell listeners
    // that clickable output works, but never log from inside the inspector.
    for (const watcher of watchers) watcher()
    return typeof entry.header === 'function' ? entry.header() : entry.header
  },
  hasBody(object: object) {
    const entry = entries.get(object)
    return !!(entry?.open || entry?.body)
  },
  body(object: object): JsonML | null {
    const entry = entries.get(object)
    if (entry?.body) return entry.body
    if (!entry?.open) return null
    // Finish the inspector's read before a prompt or repaint, and never rerun
    // a callback if Chrome asks for the same disclosure body twice.
    const open = entry.open
    delete entry.open
    setTimeout(open, 0)
    // An empty body keeps the message height. If it grows, DevTools stops
    // following new messages and the result of the click lands out of view.
    return ['span', {}]
  },
}

/** Register the shared formatter. Returns false when the host froze the registry. */
export function registerFormatter() {
  const host = globalThis as typeof globalThis & { devtoolsFormatters?: unknown[] }
  try {
    const registered = (host.devtoolsFormatters ??= [])
    if (!Array.isArray(registered)) return false
    if (!registered.includes(formatter)) registered.push(formatter)
    return true
  } catch {
    return false
  }
}

/** An object that DevTools draws with `header`. With `open`, one click runs it once. */
export function formattable(header: JsonML | (() => JsonML), open?: () => void): object {
  const token = Object.create(null)
  entries.set(token, { header, open })
  return token
}

/**
 * What DevTools would draw for an object, without marking it as drawn. For
 * showing the same output outside DevTools, such as a preview on a page.
 */
export function headerOf(object: unknown): JsonML | null {
  const entry = object && typeof object === 'object' ? entries.get(object) : undefined
  if (!entry) return null
  return typeof entry.header === 'function' ? entry.header() : entry.header
}

/** Whether DevTools would draw the object as a clickable disclosure, with its ▸. */
export function isClickable(object: unknown): boolean {
  const entry = object && typeof object === 'object' ? entries.get(object) : undefined
  return !!(entry?.open || entry?.body)
}

/** Called whenever DevTools formats one of our objects. Returns an unsubscribe function. */
export function onFormatted(watcher: () => void) {
  watchers.add(watcher)
  return () => void watchers.delete(watcher)
}

export interface ActionItem {
  id?: string
  key: string
  label: string
  selected?: boolean
  run: () => void
}

/** A getter map in every browser, enhanced with clickable Chrome disclosures on opt-in. */
export function actionMenu(
  items: ActionItem[],
  interactive: boolean,
  frame?: Frame,
  wide = false,
): object {
  const actions = Object.create(null)
  for (const { key, run } of items) {
    let unique = key
    for (let i = 2; Object.hasOwn(actions, unique); i++) unique = key + ' (' + i + ')'
    Object.defineProperty(actions, unique, {
      enumerable: true,
      get() {
        run()
        return key
      },
    })
  }
  // A host can freeze its formatter registry. Getter controls still work.
  if (!interactive || !registerFormatter()) return actions
  // Chrome evaluates the header while logging, so CSS and JSONML only need to
  // be built if formatters are enabled. Without them we print the native blocks.
  entries.set(actions, { header: () => (frame ? card(frame, items, wide) : buttons(items)) })
  return actions
}

function buttons(items: ActionItem[]): JsonML {
  const row: JsonML = ['div', { style: 'padding:3px 0;line-height:40px' }]
  for (const { label, selected, run } of items) {
    const token = Object.create(null)
    const colors = selected
      ? 'color:#111111;background:#ffffff;border:1px solid #dddddd'
      : 'color:#fafafa;background:#262626;border:1px solid #606060'
    entries.set(token, {
      header: [
        'span',
        {
          style:
            colors + ';display:inline-block;font:600 13px system-ui;padding:5px 11px;border-radius:6px',
        },
        (selected ? '✓ ' : '') + label,
      ],
      open: run,
    })
    row.push(['object', { object: token }], ' ')
  }
  return row
}

function details(label: string, body: JsonML): JsonML {
  const token = Object.create(null)
  entries.set(token, {
    header: ['span', { style: 'color:#cfcfcf;font: 500 13px system-ui' }, label],
    body,
  })
  return ['object', { object: token }]
}

function table(rows: Record<string, string | number>[]): JsonML {
  const columns = Object.keys(rows[0])
  const line = (cells: (string | number)[], head = false): JsonML => [
    'tr',
    {},
    ...cells.map((v): JsonML => [
      'td',
      {
        style:
          'padding:5px 12px;border-bottom:1px solid #333333;font:13px monospace;' +
          (head ? 'color:#dedede;background:#242424' : 'color:#fafafa'),
      },
      String(v),
    ]),
  ]
  return ['table', {}, line(columns, true), ...rows.map((row) => line(columns.map((key) => row[key])))]
}

// JSONML supports a small subset of HTML. Only trusted styles and our own
// generated chart SVG become markup. Model text is always a leaf string.
function card(frame: Frame, items: ActionItem[], wide: boolean): JsonML {
  const body: JsonML = [
    'div',
    {
      style:
        'background:#101010;border:1px solid #444444;border-radius:10px;padding:12px 16px;color:#e8e8e8;font:14px system-ui',
    },
  ]
  const hasChart = frame.blocks.some((b) => b.kind === 'chart')
  const tones: Partial<Record<Tone, string>> = {
    heading: 'font:600 19px system-ui;color:#ffffff',
    subheading: 'font-weight:600;color:#dedede;padding-top:6px',
    metric: 'font:600 21px system-ui;color:#f4f4f4',
    strong: 'font-weight:600;color:#f4f4f4',
    muted: 'color:#bcbcbc;font-size:13px',
    success: 'color:#f4f4f4',
    error: 'color:#eeeeee',
    warning: 'color:#d3d3d3',
    code: 'font:13px monospace',
  }
  let group: ActionItem[] = []
  function flush() {
    if (group.length) body.push(buttons(group))
    group = []
  }
  for (const block of frame.blocks) {
    if (block.kind === 'control') {
      const matches = items.filter((i) => i.id === block.id)
      if (block.input) {
        flush()
        // The field's text carries its descriptions. With a choice made it is
        // hidden, so its hint goes under the buttons instead.
        const shown = !matches.some((i) => i.selected)
        if (shown)
          body.push([
            'div',
            { style: 'color:#cfcfcf;white-space:pre-wrap' },
            (block.caption ? block.caption + '  ' : '') + block.label,
          ])
        else if (block.caption) body.push(['div', { style: 'color:#cfcfcf' }, block.caption])
        body.push(buttons(matches))
        if (!shown && block.hint)
          body.push(['div', { style: 'color:#bcbcbc;font-size:13px;white-space:pre-wrap' }, block.hint])
      } else group.push(...matches)
      continue
    }
    flush()
    switch (block.kind) {
      case 'text':
        if (block.language)
          body.push([
            'div',
            { style: 'color:#bcbcbc;font:12px monospace;padding-top:4px' },
            block.language,
          ])
        body.push(['div', { style: 'padding:2px 0;' + (tones[block.tone] ?? '') }, block.text])
        break
      case 'callout':
        body.push([
          'div',
          {
            style:
              'background:#1a1a1a;border-left:3px solid #9a9a9a;border-radius:6px;padding:6px 10px;margin:4px 0',
          },
          ...[block.title, ...block.lines]
            .filter(Boolean)
            .map((text, i): JsonML => [
              'div',
              { style: i || !block.title ? 'color:#dedede' : 'font-weight:600' },
              (i ? '' : calloutMark[block.variant] + '  ') + text,
            ]),
        ])
        break
      case 'row':
        body.push([
          'table',
          {},
          [
            'tr',
            {},
            ...block.cells.map((cell): JsonML => [
              'td',
              { style: 'padding:2px 20px 2px 0' },
              ...cell.map((t): JsonML => ['div', { style: tones[t.tone] ?? '' }, t.text]),
            ]),
          ],
        ])
        break
      case 'chart': {
        const url = svgDataUrl(block.svg)
        body.push([
          'div',
          {
            style: `margin:6px 0;padding-top:min(39.58%,${wide ? 490 : 326}px);background:#101010 url("${url}") center / contain no-repeat;border-radius:8px`,
          },
        ])
        body.push(
          details('Chart data', [
            'div',
            {},
            ...block.lines.map((text): JsonML => [
              'div',
              { style: 'font:13px monospace;color:#cfcfcf' },
              text,
            ]),
          ]),
        )
        break
      }
      case 'table': {
        const content = table(block.rows)
        if (hasChart) body.push(details('Table · ' + block.rows.length + ' rows', content))
        else body.push(content)
        break
      }
      case 'image':
        body.push([
          'div',
          { style: `padding-top:130px;background:url("${block.url}") left center / contain no-repeat` },
          block.alt,
        ])
        break
    }
  }
  group.push(...items.filter((i) => !i.id))
  flush()
  return body
}

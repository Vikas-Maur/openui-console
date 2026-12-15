import { isElementNode, isReactiveAssign, type ElementNode } from '@openuidev/lang-core'
import type { RendererView } from '@openuidev/lang-core/runtime'
import { chart, stretches } from './charts'
import { caption as fieldCaption, field, type Field } from './fields'

export type Tone =
  | 'heading'
  | 'subheading'
  | 'text'
  | 'muted'
  | 'success'
  | 'warning'
  | 'error'
  | 'accent'
  | 'code'
  | 'tag'
  | 'rule'
  | 'metric'
  /** TextContent "large": large but not bold. */
  | 'large'
  /** A bold value: like a subheading, but it does not open a section. */
  | 'strong'
  /** A link that is not fetched, in small monospace. */
  | 'url'
export type CalloutVariant = 'success' | 'warning' | 'error' | 'info' | 'neutral'
/** The mark before a callout's title, one per variant. */
export const calloutMark: Record<CalloutVariant, string> = {
  success: '✓',
  warning: '!',
  error: '✕',
  info: 'ⓘ',
  neutral: '•',
}
/** One cell of a short row: its lines, each with a tone. */
export type RowCell = { text: string; tone: Tone }[]
/** A tag's look. Neutral is an outline, danger a filled chip. */
export type ChipVariant = 'neutral' | 'info' | 'success' | 'warning' | 'danger'
/** A styled stretch of one line. Renderers without styles show the block's `text`. */
export interface Run {
  text: string
  tone?: Tone
  strike?: boolean
  /** Tabular figures. */
  number?: boolean
  chip?: ChipVariant
  /** A local raster data URL drawn as a small thumbnail instead of the text. */
  image?: string
}
/** Blocks that belong to one card in a grid of cards, such as a SnippetCardBlock. */
export interface Cell {
  /** Consecutive blocks with the same grid id form one grid. */
  grid: string
  /** The card within the grid. */
  index: number
  /** Cards per row when there is room. */
  columns: number
}
export type Block =
  /**
   * `gap` starts a new paragraph, with space above it. `text` is always the
   * whole line as plain text. `runs` style parts of it, and with `aside` they
   * are the left side of a row whose `aside` sits on the right.
   */
  (
    | {
        kind: 'text'
        text: string
        tone: Tone
        gap?: boolean
        language?: string
        runs?: Run[]
        aside?: Run
      }
    | { kind: 'table'; rows: Record<string, string | number>[] }
    | { kind: 'image'; url: string; alt: string }
    | {
        kind: 'chart'
        svg: string
        lines: string[]
        /** The same chart drawn wider, for a column wider than it is tall. */
        redraw?: (width: number) => string | undefined
      }
    /** `mark` replaces the ✓ of a selected control, e.g. ● for the open tab. */
    | ({
        kind: 'control'
        label: string
        id: string
        selected: boolean
        input?: boolean
        mark?: string
      } & ControlLook)
    /** A framed note: the variant's mark and title, then the description's lines. */
    | { kind: 'callout'; variant: CalloutVariant; title: string; lines: string[] }
    /** Short siblings in a row (a Stack or Card with direction "row"). */
    | { kind: 'row'; cells: RowCell[] }
  ) & { cell?: Cell }
/** How a control is drawn, beyond its label. Every key is optional. */
export interface ControlLook {
  /** A Button's variant. Unset draws like secondary but validates like primary. */
  variant?: 'primary' | 'secondary' | 'tertiary'
  destructive?: boolean
  /** An IconButton's symbol, drawn before its label. */
  icon?: string
  /** A field's human label with a star when required. */
  caption?: string
  /** A field's muted text: descriptions, subtitles or a placeholder. */
  hint?: string
}
export interface Control {
  id: string
  label: string
  run: () => void | Promise<void>
  field?: Field
  form?: string
  statementId?: string
}
export interface Frame {
  blocks: Block[]
  controls: Control[]
  streaming: boolean
  loading: boolean
  /** Streaming, and the program still names statements that have not arrived. */
  more?: boolean
}
type Props = Record<string, any>
const list = (value: unknown): any[] => (Array.isArray(value) ? value : [])
const props = (value: any): Props => value?.props ?? value ?? {}
const str = (v: unknown): string =>
  v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v)
const words = (...values: unknown[]) =>
  values
    .filter((v) => v != null && v !== '')
    .map(str)
    .join('  ')
const invalid = (form: string) => 'invalid:' + form
const variant = (v: string): Tone =>
  v === 'danger' || v === 'error' ? 'error' : v === 'success' || v === 'warning' ? v : 'accent'
const calloutVariant = (v: unknown): CalloutVariant =>
  v === 'danger' || v === 'error'
    ? 'error'
    : v === 'success' || v === 'warning' || v === 'info'
      ? v
      : 'neutral'
const RULE = '────────────'
const isCard = (v: unknown) => isElementNode(v) && v.typeName === 'Card'
const chipVariant = (v: unknown): ChipVariant =>
  v === 'danger' || v === 'error'
    ? 'danger'
    : v === 'info' || v === 'success' || v === 'warning'
      ? v
      : 'neutral'
const chipMarks: Record<ChipVariant, string> = {
  neutral: '',
  info: 'ⓘ',
  success: '✓',
  warning: '!',
  danger: '!',
}
/** A trend as a signed percentage: "+8%", "−3%". */
const trend = (t: any) => {
  if (!t || t.value == null || t.value === '') return ''
  const n = Math.abs(Number(String(t.value).replace(/[%+−-]/g, '')))
  const value = Number.isFinite(n) ? String(n) : str(t.value)
  return (t.direction === 'down' ? '−' : '+') + value + '%'
}
const localImage = (src: unknown): src is string =>
  typeof src === 'string' &&
  src.length < 1_500_000 &&
  /^data:image\/(?:png|jpeg|webp|gif);base64,[a-z0-9+/]+=*$/i.test(src)

// Icon names are for an icon font. The console shows a monochrome symbol.
const symbols: [RegExp, string][] = [
  [/check|done|success/, '✓'],
  [/^x$|x-circle|circle-x|close|cancel|ban/, '✕'],
  [/alert|warning|shield|danger/, '!'],
  [/info|help/, 'ⓘ'],
  [/star/, '★'],
  [/heart/, '♥'],
  [/arrow-right|chevron-right/, '→'],
  [/arrow-left|chevron-left/, '←'],
  [/arrow-up|trending-up|rise/, '↑'],
  [/arrow-down|trending-down|fall/, '↓'],
  [/zap|bolt|flash/, 'ϟ'],
  [/plus/, '+'],
  [/minus/, '−'],
  [/sun/, '☀'],
  [/cloud/, '☁'],
  [/calendar/, '▦'],
  [/clock|timer|alarm/, '◷'],
  [/user|person|people/, '☺'],
  [/mail|envelope|inbox/, '✉'],
  [/phone/, '☎'],
  [/home|house/, '⌂'],
  [/settings|cog|gear|sliders/, '⚙'],
  [/map-pin|location|pin|map/, '⌖'],
  [/search|magnifier/, '⌕'],
  [/dollar|currency|price/, '$'],
  [/pencil|(^|-)edit($|-)|pen-line|square-pen/, '✎'],
  [/trash|delete|eraser/, '⌫'],
  [/copy|clipboard/, '⧉'],
  [/download/, '⤓'],
  [/upload/, '⤒'],
  [/refresh|rotate|redo|undo|repeat/, '↻'],
  [/external|share/, '↗'],
  [/send/, '➤'],
  [/menu|list/, '☰'],
  [/more|ellipsis|dots/, '⋯'],
  [/filter|funnel/, '⏷'],
]
export const symbol = (name: unknown) => {
  const key = typeof name === 'string' ? name.toLowerCase() : ''
  return symbols.find(([pattern]) => pattern.test(key))?.[1] ?? '•'
}

/** Inline Markdown marks dropped: bold, italics, code and links keep their words. */
const inline = (text: string) =>
  text
    .replace(/\*\*(.+?)\*\*|__(.+?)__/g, '$1$2')
    // An opening mark whose pair has not streamed in yet.
    .replace(/\*\*|__/g, '')
    .replace(/(^|[\s(])[*_](\S(?:.*?\S)?)[*_](?=[\s.,;:!?)]|$)/g, '$1$2')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')

export interface Prose {
  text: string
  heading: boolean
  gap: boolean
  /** A fenced code block: `text` keeps its line breaks. */
  code?: boolean
  language?: string
  /** A pipe table. `text` is a plain fallback. */
  rows?: Record<string, string>[]
}
const fenceOpen = /^(`{3,}|~{3,})\s*([\w+#.-]*)/
const tableRule = (line: string) => /^[|:\-\s]+$/.test(line) && line.includes('-') && line.includes('|')
const tableCells = (line: string) =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => inline(cell.trim()))

/**
 * Markdown as display lines. Blank lines separate paragraphs, wrapped lines
 * join, list items keep their own line with a bullet, and inline marks drop.
 * Fenced code keeps its lines, and a pipe table becomes rows.
 */
export function markdown(source: string) {
  const parts: Prose[] = []
  let gap = false,
    open = false
  const lines = source.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const text = lines[i].trim()
    const fence = fenceOpen.exec(text)
    if (fence) {
      // Until the closing fence, or the end while it streams in.
      const body: string[] = []
      for (i++; i < lines.length; i++) {
        const close = lines[i].trim()
        if (close.startsWith(fence[1]) && !close.replace(/[`~]/g, '')) break
        body.push(lines[i])
      }
      const indent = Math.min(...body.filter((l) => l.trim()).map((l) => l.match(/^\s*/)![0].length))
      const code = body.map((l) => l.slice(Number.isFinite(indent) ? indent : 0).trimEnd())
      parts.push({
        text: code.join('\n').replace(/^\n+|\n+$/g, ''),
        heading: false,
        gap: false,
        code: true,
        ...(fence[2] ? { language: fence[2] } : {}),
      })
      gap = open = false
      continue
    }
    if (text.includes('|') && i + 1 < lines.length && tableRule(lines[i + 1].trim())) {
      const head = tableCells(text).map((c) => c || 'Column')
      const rows: Record<string, string>[] = []
      for (i += 2; i < lines.length && lines[i].trim().includes('|'); i++) {
        const cells = tableCells(lines[i])
        const row: Record<string, string> = Object.create(null)
        head.forEach((name, j) => {
          let key = name
          while (Object.hasOwn(row, key)) key += ' '
          row[key] = cells[j] ?? ''
        })
        rows.push(row)
      }
      i--
      const fallback = [head, ...rows.map((r) => Object.values(r))].map((r) => r.join(' · '))
      parts.push({ text: fallback.join('\n'), heading: false, gap: false, rows })
      gap = open = false
      continue
    }
    if (!text) {
      gap = parts.length > 0
      open = false
      continue
    }
    const heading = /^#{1,6}\s/.test(text)
    const item = /^([-*+]|\d+[.)])\s/.test(text)
    const clean = inline(text.replace(/^#{1,6}\s+/, '').replace(/^[-*+]\s+/, '•  '))
    if (open && !heading && !item) parts.at(-1)!.text += ' ' + clean
    else parts.push({ text: clean, heading, gap: gap || (heading && parts.length > 0) })
    gap = false
    open = !heading
  }
  return parts
}

/** Build one display list. Both the native console and optional playground read it. */
export function layout(
  root: ElementNode | null,
  view: RendererView,
  local: Map<string, unknown>,
  loading = false,
  pending?: ReadonlySet<string>,
): Frame {
  const blocks: Block[] = []
  const controls: Control[] = []
  /** A paragraph right after another one gets the same space as a blank line. */
  const afterProse = () => {
    const last = blocks.at(-1)
    return last?.kind === 'text' && last.tone === 'text'
  }
  function line(value: unknown, tone: Tone = 'text', gap = false) {
    const text = str(value)
    if (text) blocks.push(gap ? { kind: 'text', text, tone, gap } : { kind: 'text', text, tone })
  }
  /** Markdown as blocks: paragraphs in `tone`, headings, framed code and tables. */
  function prose(source: unknown, tone: Tone = 'text', first = false) {
    for (const [i, part] of markdown(str(source)).entries()) {
      if (part.rows) blocks.push({ kind: 'table', rows: part.rows })
      else if (part.code) {
        if (part.text)
          blocks.push(
            part.language
              ? { kind: 'text', text: part.text, tone: 'code', language: part.language }
              : { kind: 'text', text: part.text, tone: 'code' },
          )
      } else line(part.text, part.heading ? 'subheading' : tone, i > 0 ? part.gap : first)
    }
  }
  /** Visit siblings. A Card right after another Card gets a rule between them. */
  function each(items: unknown[], form?: string, starts?: number[]) {
    items.forEach((v, i) => {
      const last = blocks.at(-1)
      if (
        i > 0 &&
        isCard(v) &&
        isCard(items[i - 1]) &&
        last &&
        !(last.kind === 'text' && last.tone === 'rule')
      )
        line(RULE, 'rule')
      starts?.push(blocks.length)
      visit(v, form)
    })
  }
  /** A line of styled runs, with `text` as its plain version. Empty runs drop. */
  function rich(tone: Tone, runs: Run[], text?: string, aside?: Run) {
    const parts = runs
      .filter((r) => r.text || r.image)
      .map((r) => Object.fromEntries(Object.entries(r).filter(([, v]) => v !== undefined)) as Run)
    const plain = text ?? words(...parts.map((r) => r.text), aside?.text)
    if (!plain && !parts.length) return
    const block: Block = { kind: 'text', text: plain, tone, runs: parts }
    if (aside?.text) block.aside = aside
    // One run with no style of its own is plain text.
    else if (parts.length === 1 && Object.keys(parts[0]).length === 1 && parts[0].text === plain)
      delete block.runs
    blocks.push(block)
  }
  function tag(text: unknown, kind: unknown, icon?: unknown) {
    const chip = chipVariant(kind)
    const mark = props(icon).name ? symbol(props(icon).name) : chipMarks[chip]
    const label = words(mark, text)
    if (label) rich('tag', [{ text: label, chip }])
  }
  /** Text and BoldText: the value, then a muted subtext. A metric subtext gets ▲ or ▼. */
  function textValue(p: Props, tone: Tone) {
    let sub = str(p.subtext)
    if (sub && p.subtextVariant === 'metric') {
      const sign = sub.trim()[0]
      if (sign === '+') sub = '▲ ' + sub
      else if (sign === '-' || sign === '−') sub = '▼ ' + sub
    }
    rich(tone, [
      { text: str(p.value ?? p.text), number: p.variant === 'number' || undefined },
      { text: sub, tone: 'muted' },
    ])
  }
  /** What a card in a grid shows first, to name its action. */
  function cardName(item: unknown): string {
    const t = props(item)
    for (const slot of [t.lhs, t.top, t.header, t.title, t.body]) {
      const value = isElementNode(slot) ? props(slot) : slot
      const name =
        value && typeof value === 'object'
          ? str(value.title ?? value.value ?? value.text ?? value.alt ?? '')
          : inline(str(value))
      if (name.trim()) return name.trim()
    }
    return ''
  }
  function image(src: unknown, alt: string) {
    // No network requests from generated code. Only local raster data can become CSS.
    if (localImage(src)) {
      blocks.push({ kind: 'image', url: src, alt })
    } else {
      line('▣  ' + alt, 'accent')
      if (typeof src === 'string' && /^https?:\/\//i.test(src)) line(src, 'url')
    }
  }
  function control(
    id: string,
    label: string,
    run: Control['run'],
    selected = false,
    input?: Field,
    form?: string,
    look: ControlLook = {},
  ) {
    const base = id || label || 'action'
    let unique = base
    for (let i = 2; controls.some((c) => c.id === unique); i++) unique = base + '-' + i
    controls.push({ id: unique, label, run, field: input, form })
    const extra: ControlLook = { ...look }
    if (input) {
      extra.caption = fieldCaption(input, unique)
      if (input.hint) extra.hint = input.hint
    }
    blocks.push({ kind: 'control', id: unique, label, selected, input: !!input, ...extra })
  }
  function action(id: string, label: string, plan: any, form?: string, look: ControlLook = {}) {
    // Only a single literal assignment has an unambiguous selected state.
    const step = plan?.steps?.length === 1 ? plan.steps[0] : undefined
    const selected =
      step?.type === 'set' &&
      ['Bool', 'Str', 'Num'].includes(step.valueAST?.k) &&
      view.store.get(step.target) === step.valueAST.v
    control(
      id,
      label,
      async () => {
        // Like react-ui, only a primary (or plain) button checks the form, so
        // a secondary Cancel is never blocked by an empty required field.
        if (form && (!look.variant || look.variant === 'primary')) {
          let first: string | undefined
          for (const item of controls) {
            if (item.form !== form || !item.field) continue
            const problem = item.field.validate()
            if (problem) first ??= (item.field.label || item.id) + ' · ' + problem
          }
          // Each field then shows its own error under it until it is fixed.
          if (first) {
            local.set(invalid(form), true)
            throw new Error(first)
          }
          local.delete(invalid(form))
        }
        await view.triggerAction(label, form, plan)
      },
      selected,
      undefined,
      undefined,
      look,
    )
  }
  function table(columns: any[], form?: string) {
    const cols = columns.map(props)
    const rows: Record<string, string | number>[] = []
    const length = Math.max(0, ...cols.map((c) => list(c.data).length))
    // Buttons in cells follow the table, named after their row: "View · INC-8091".
    const buttons: { cell: ElementNode; row: number; column: number }[] = []
    for (let i = 0; i < length; i++) {
      const row: Record<string, string | number> = Object.create(null)
      cols.forEach((col, j) => {
        const cell = col.data?.[i]
        let label = str(col.label) || 'Column'
        while (Object.hasOwn(row, label)) label += ' '
        if (isElementNode(cell)) {
          const p = props(cell)
          row[label] = str(p.text ?? p.label ?? p.value ?? p.title ?? p.name ?? cell.typeName)
          if (cell.typeName === 'Button' || cell.typeName === 'IconButton')
            buttons.push({ cell, row: i, column: j })
        } else row[label] = typeof cell === 'number' ? cell : str(cell)
      })
      rows.push(row)
    }
    if (rows.length) blocks.push({ kind: 'table', rows })
    else if (!view.isStreaming) line('No rows', 'muted')
    for (const { cell, row, column } of buttons) {
      const p = props(cell)
      const name = Object.values(rows[row]).find((_, j) => j !== column)
      const label = str(p.label ?? p.name ?? props(p.icon).name)
      const id = cell.statementId ?? cell.componentId ?? cell.typeName
      action(id, name === undefined || name === '' ? label : label + ' · ' + name, p.action, form)
    }
  }
  function editable(p: Props) {
    const name = str(p.name) || 'table',
      key = 'draft:' + name
    const data = list(local.get(key) ?? view.getFieldValue(name, name) ?? p.data)
    const cols = list(p.columns)
    // A select cell shows its option's label, not the stored value.
    const options = (col: any): any[] => (col?.type === 'select' ? list(col.options) : [])
    const shown = (col: any, value: unknown) =>
      options(col).find((o) => o?.value === value)?.label ?? value
    table(
      cols.map((c, i) => ({
        label: c.header || c.key,
        data: data.map((r) => shown(c, r?.values?.[i])),
      })),
    )
    for (const [i, row] of data.entries())
      for (const [j, col] of cols.entries()) {
        // A key to type, such as stock.a.qty, labelled for a person by column
        // and by what the row is called in its first column: "Stock · Bolts".
        const id = [name, row?.id ?? i, col.key ?? j].join('.')
        const named = j > 0 ? str(shown(cols[0], row?.values?.[0])) : ''
        const label = [
          str(col.header || col.key) || 'Column ' + (j + 1),
          named || 'row ' + (i + 1),
        ].join(' · ')
        const value = row?.values?.[j]
        const choices = options(col)
        const edit: Field = {
          name: id,
          label,
          value,
          display: str(shown(col, value)),
          options: choices.length ? choices.map((o) => str(o?.label ?? o?.value)) : undefined,
          validate: () => undefined,
          set(next) {
            if (col.type === 'number' && !Number.isFinite(Number(next)))
              throw new Error('Enter a number')
            // A select takes an option's value or its label.
            const option =
              choices.find((o) => o?.value === next) ?? choices.find((o) => o?.label === next)
            if (col.type === 'select' && !option) throw new Error('Choose a listed value')
            const copy = structuredClone(data)
            copy[i].values[j] = col.type === 'number' ? Number(next) : option ? option.value : str(next)
            local.set(key, copy)
          },
        }
        inputControl(edit)
      }
    control(name + '.save', 'Save changes', async () => {
      view.setFieldValue(name, 'EditableTable', name, data)
      local.delete(key)
      // Saving writes the form field. Report it, but not as a message to the assistant.
      await view.triggerAction('Save changes', name, { type: 'save_table' })
    })
    control(name + '.reset', 'Discard changes', () => {
      local.delete(key)
    })
  }
  function inputControl(input: Field, form?: string) {
    control(
      input.name,
      input.display,
      () => {
        if (input.activate) return input.activate()
        const next = globalThis.prompt?.(words(input.name, input.options?.join(' / ')))
        if (next != null) input.set(next)
      },
      false,
      input,
      form,
    )
  }
  /** A FormControl's label, waiting for the field it labels. */
  let caption: string | undefined
  function visit(value: unknown, form?: string) {
    if (Array.isArray(value)) {
      each(value, form)
      return
    }
    if (!isElementNode(value)) {
      if (typeof value === 'string' || typeof value === 'number') line(value)
      return
    }
    const node = value
    const p: Props = node.props,
      type = node.typeName,
      id = node.statementId ?? node.componentId ?? type
    if (
      pending?.has(id) &&
      ![
        'Stack',
        'Card',
        'Form',
        'FormControl',
        'Buttons',
        'Tabs',
        'TabItem',
        'Accordion',
        'AccordionItem',
      ].includes(type)
    )
      return
    const children = (v: unknown) => visit(v, form)
    const bound = (v: unknown) => (isReactiveAssign(v) ? view.store.get(v.target) : v)
    const input = field(node, view, form)
    if (input) {
      if (caption !== undefined) {
        if (caption) input.label = caption
        caption = undefined
      }
      inputControl(input, form)
      controls.at(-1)!.statementId = node.statementId
      // After a failed submit, each field says what is wrong with it, live.
      const problem = form && local.get(invalid(form)) ? input.validate() : undefined
      if (problem) line(problem, 'error')
      return
    }
    if (type.endsWith('Chart')) {
      const picture = chart(type, p)
      if (picture) {
        const block: Block = { kind: 'chart', ...picture }
        // Not enumerable, so equal programs still give equal frames.
        if (stretches(type))
          Object.defineProperty(block, 'redraw', {
            value: (width: number) => chart(type, p, width)?.svg,
          })
        blocks.push(block)
      }
      return
    }
    switch (type) {
      case 'Stack':
      case 'Card': {
        line(p.title, 'heading')
        if (p.direction !== 'row' || !Array.isArray(p.children)) {
          children(p.children)
          break
        }
        // Short siblings in a row (a few words or a number each) share one line of cells.
        const start = blocks.length,
          before = controls.length,
          starts: number[] = []
        each(p.children, form, starts)
        const cells = starts
          .map((at, j) => blocks.slice(at, starts[j + 1] ?? blocks.length))
          .map((part) => part.filter((b) => !(b.kind === 'text' && b.tone === 'rule')))
          .filter((part) => part.length)
        const short =
          controls.length === before &&
          cells.length >= 2 &&
          cells.length <= 6 &&
          cells.every(
            (part) =>
              part.length <= 3 &&
              part.every((b) => b.kind === 'text' && b.tone !== 'code' && b.text.length <= 40),
          )
        if (short)
          blocks.splice(start, blocks.length - start, {
            kind: 'row',
            cells: cells.map((part) =>
              part.flatMap((b) => (b.kind === 'text' ? [{ text: b.text, tone: b.tone }] : [])),
            ),
          })
        break
      }
      case 'Metric':
        line(words(p.label, p.value), 'metric')
        break
      case 'CardHeader':
      case 'InlineHeader':
        line(p.title ?? p.heading, type === 'CardHeader' ? 'heading' : 'subheading')
        line(p.subtitle ?? p.description, 'muted')
        break
      case 'TextContent': {
        const size = str(p.size)
        const tone: Tone =
          size === 'large-heavy'
            ? 'metric'
            : size === 'large'
              ? 'large'
              : size === 'small-heavy'
                ? 'strong'
                : size === 'small'
                  ? 'muted'
                  : 'text'
        // TextContent supports Markdown: lists, paragraphs, code and tables.
        prose(p.text, tone, tone === 'text' && afterProse())
        break
      }
      case 'Text':
      case 'BoldText':
        textValue(p, type === 'BoldText' ? 'strong' : 'text')
        break
      case 'Label':
        line(p.text, 'subheading')
        break
      case 'MarkDownRenderer':
        prose(p.textMarkdown, 'text', afterProse())
        break
      case 'CodeBlock': {
        const code = str(p.codeString),
          language = str(p.language)
        if (code)
          blocks.push(
            language
              ? { kind: 'text', text: code, tone: 'code', language }
              : { kind: 'text', text: code, tone: 'code' },
          )
        else line(language, 'muted')
        break
      }
      case 'Callout':
      case 'TextCallout':
        if (bound(p.visible) !== false) {
          const title = inline(str(p.title))
          const lines = markdown(str(p.description))
            .map((part) => part.text)
            .filter(Boolean)
          if (title || lines.length)
            blocks.push({ kind: 'callout', variant: calloutVariant(p.variant), title, lines })
        }
        break
      case 'TagBlock': {
        const tags = list(p.tags).map(str).filter(Boolean)
        rich(
          'tag',
          tags.map((text) => ({ text, chip: 'neutral' as const })),
          tags.join('  ·  '),
        )
        break
      }
      case 'Tag':
        tag(p.text, p.variant, p.icon)
        break
      case 'Separator':
        line(RULE, 'rule')
        break
      case 'Icon':
        line(symbol(p.name), 'accent')
        break
      case 'IconText':
        rich(p.bold ? 'strong' : 'text', [
          { text: symbol(props(p.icon).name), tone: 'accent' },
          { text: str(p.title) },
          { text: str(p.subtitle), tone: 'muted' },
        ])
        break
      case 'ImageText':
      case 'ImageTextLarge':
      case 'Image':
      case 'ImageBlock':
        image(p.src, words(p.title ?? p.alt ?? 'Image', p.subtitle))
        break
      case 'ImageGallery':
        for (const img of list(p.images)) image(img.src, words(img.alt ?? 'Image', img.details))
        break
      case 'Table':
        table(list(p.columns), form)
        break
      case 'EditableTable':
        editable(p)
        break
      case 'Form':
        visit(p.children ?? [p.fields, p.buttons], str(p.name))
        break
      case 'FormControl': {
        // The label goes in its field's row, with a star when required. An
        // input that is not a field (or has not streamed in) keeps a heading.
        const at = blocks.length
        caption = str(p.label)
        children(p.input)
        if (caption) blocks.splice(at, 0, { kind: 'text', text: caption, tone: 'subheading' })
        caption = undefined
        line(p.hint, 'muted')
        break
      }
      case 'Buttons':
        children(p.buttons)
        break
      case 'Button':
      case 'IconButton': {
        const look: ControlLook = {}
        if (['primary', 'secondary', 'tertiary'].includes(p.variant)) look.variant = p.variant
        if (p.type === 'destructive') look.destructive = true
        if (type === 'IconButton' && props(p.icon).name) look.icon = symbol(props(p.icon).name)
        action(id, str(p.label ?? p.name ?? props(p.icon).name), p.action, form, look)
        break
      }
      case 'Tabs': {
        const items = list(p.items).filter(isElementNode)
        const tab = items.find((i) => props(i).value === local.get(id)) ?? items[0]
        items.forEach((i) => {
          const t = props(i)
          control(
            str(t.value),
            str(t.trigger),
            () => {
              local.set(id, t.value)
            },
            i === tab,
          )
          // The open tab reads as a tab, not as a ticked checkbox.
          if (i === tab) Object.assign(blocks.at(-1)!, { mark: '●' })
        })
        children(tab)
        break
      }
      case 'Accordion': {
        // One item open at a time, the first until the person opens or closes one.
        const items = list(p.items).filter(isElementNode)
        const chosen = local.has(id) ? local.get(id) : props(items[0]).value
        for (const item of items) {
          const t = props(item),
            open = chosen != null && t.value === chosen
          // Not "selected": the ▾ / ▸ already says which item is open.
          control(str(t.value), words(open ? '▾' : '▸', t.trigger), () => {
            local.set(id, open ? null : t.value)
          })
          if (open) children(item)
        }
        break
      }
      case 'TabItem':
      case 'AccordionItem':
        children(p.content)
        break
      case 'Carousel': {
        const items = list(p.children),
          n = items.length
        if (!n) break
        const i = Number(local.get(id) ?? 0) % n
        line(i + 1 + ' / ' + n, 'muted')
        children(items[i])
        if (n > 1)
          for (const delta of [-1, 1])
            control(id + (delta < 0 ? '.prev' : '.next'), delta < 0 ? '← Previous' : 'Next →', () => {
              local.set(id, (i + delta + n) % n)
            })
        break
      }
      case 'Modal':
        if (bound(p.open) && !local.get(id)) {
          // Set apart from the page: a rule above and below.
          line(RULE, 'rule')
          line(p.title, 'heading')
          children(p.children)
          control(id + '.close', 'Close', () => {
            if (isReactiveAssign(p.open)) view.store.set(p.open.target, false)
            else local.set(id, true)
          })
          line(RULE, 'rule')
        }
        break
      case 'Steps':
      case 'ListBlock':
        if (type === 'ListBlock' && p.variant === 'image') {
          // A thumbnail, or a square where it cannot be drawn. Never the raw URL.
          list(p.items).forEach((item, i) => {
            const t = props(item),
              src = t.image?.src
            rich(
              'subheading',
              [localImage(src) ? { text: '', image: src } : { text: '▣' }, { text: str(t.title) }],
              words('▣', t.title),
            )
            line(t.subtitle ?? t.details, 'muted')
            if (t.action || t.actionLabel) action(id + '.' + i, t.actionLabel || t.title, t.action, form)
          })
          break
        }
        list(p.items).forEach((item, i) => {
          const t = props(item)
          line(words(i + 1 + '.', t.title), 'subheading')
          prose(t.subtitle ?? t.details, 'muted')
          line(t.image?.src, 'muted')
          if (t.action || t.actionLabel) action(id + '.' + i, t.actionLabel || t.title, t.action, form)
        })
        break
      case 'StepsItem':
      case 'ListItem':
        line(p.title)
        prose(p.details ?? p.subtitle, 'muted')
        if (p.action) action(id, p.actionLabel || p.title, p.action, form)
        break
      case 'EntityList': {
        // A small list has no header or footer.
        const small = p.size === 'small'
        const rows = [small ? null : p.header, ...list(p.rows), small ? null : p.footer]
        for (const row of rows) {
          if (!row || (row.left == null && row.right == null)) continue
          rich(
            row === p.header ? 'subheading' : row === p.footer ? 'strong' : 'text',
            [{ text: str(row.left) }],
            words(row.left, '·', row.right),
            { text: str(row.right), number: row.rightVariant === 'number' || undefined },
          )
        }
        break
      }
      case 'MetricIndicatorInline':
        // Value, trend and a small subtext, on one line.
        rich('metric', [
          { text: str(p.value) },
          { text: trend(p.trend), tone: 'strong' },
          { text: str(p.subtext), tone: 'muted' },
        ])
        break
      case 'MetricIndicatorWithStrikethrough': {
        const was = str(p.previousValue)
        rich(
          'metric',
          [
            { text: str(p.value) },
            { text: was, tone: 'muted', strike: true },
            { text: trend(p.trend), tone: 'strong' },
          ],
          words(p.value, was && 'was ' + was, trend(p.trend)),
        )
        line(p.subtext, 'muted')
        break
      }
      case 'SnippetCardBlock':
      case 'OverviewCardBlock':
      case 'ContextCardBlock':
      case 'CompositeCardBlock':
      case 'VisualCardBlock': {
        // Each card's blocks share a cell, so the card draws them as a grid.
        const grid = id + '#' + blocks.length
        const max = Math.floor(Number(p.maxPerRow))
        const columns =
          max > 0 ? max : type === 'ContextCardBlock' || type === 'OverviewCardBlock' ? 3 : 2
        list(p.items).forEach((item, i) => {
          const start = blocks.length
          children(item)
          if (p.action) {
            const name = cardName(item) || 'Card ' + (i + 1)
            // A shared message to the assistant with no words of its own names the card.
            const plan = Array.isArray(p.action.steps)
              ? {
                  ...p.action,
                  steps: p.action.steps.map((step: any) =>
                    step?.type === 'continue_conversation' && !step.message
                      ? { ...step, message: name }
                      : step,
                  ),
                }
              : p.action
            action(id + '.' + i, name, plan, form)
          }
          const first = blocks[start]
          // Read one after another, each card starts a paragraph.
          if (i > 0 && first?.kind === 'text') first.gap = true
          for (const block of blocks.slice(start)) block.cell = { grid, index: i, columns }
        })
        break
      }
      case 'SnippetCardItem': {
        // The label on the left and the value on the right of one row.
        const start = blocks.length
        children(p.lhs)
        const left = blocks.length === start + 1 ? blocks[start] : undefined
        children(p.rhs)
        const right = blocks.length === start + 2 ? blocks[start + 1] : undefined
        if (left?.kind === 'text' && right?.kind === 'text' && !left.aside) {
          blocks.splice(start, 2, {
            kind: 'text',
            text: words(left.text, right.text),
            tone: left.tone,
            runs: left.runs ?? [{ text: left.text }],
            aside: { text: right.text, tone: right.tone === 'text' ? undefined : right.tone },
          })
        }
        break
      }
      case 'OverviewCardItem':
        children([p.top, p.bottom])
        break
      case 'ContextCardItem':
        // A small muted title over a bold body.
        if (isElementNode(p.title)) children(p.title)
        else line(p.title, 'muted')
        line(inline(str(p.body)), 'strong')
        if (p.bgImageSrc) image(p.bgImageSrc, p.bgImageAlt ?? 'Image')
        break
      case 'VisualCardItem':
        children([p.tag, p.body])
        if (p.bgImageSrc) image(p.bgImageSrc, p.bgImageAlt ?? 'Image')
        break
      case 'CompositeCardItem':
        children([p.header, p.body, p.footer?.price, p.footer?.button])
        break
      case 'Col':
        line(p.label, 'subheading')
        children(p.data)
        break
      case 'Series':
      case 'Slice':
      case 'Point':
      case 'ScatterSeries':
        line(words(p.category ?? p.name, p.values ?? p.value ?? p.points ?? [p.x, p.y]))
        break
      case 'CheckBoxItem':
      case 'RadioItem':
      case 'SelectItem':
      case 'ChipItem':
      case 'OptionCard':
      case 'SwitchItem':
        line(words(p.label ?? p.title, p.description ?? p.subtitle))
        break
      default:
        line('Unsupported component ' + type, 'warning')
    }
  }
  visit(root)
  return { blocks, controls, streaming: view.isStreaming, loading }
}

import { isElementNode, isReactiveAssign, type ElementNode } from '@openuidev/lang-core'
import type { RendererView } from '@openuidev/lang-core/runtime'
import { chart } from './charts'
import { field, type Field } from './fields'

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
  /** A bold value: like a subheading, but it does not open a section. */
  | 'strong'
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
export type Block = /**
 * `gap` starts a new paragraph, with space above it. `text` is always the
 * whole line as plain text. `runs` style parts of it, and with `aside` they
 * are the left side of a row whose `aside` sits on the right.
 */
(
  | { kind: 'text'; text: string; tone: Tone; gap?: boolean; runs?: Run[]; aside?: Run }
  | { kind: 'table'; rows: Record<string, string | number>[] }
  | { kind: 'image'; url: string; alt: string }
  | { kind: 'chart'; svg: string; lines: string[] }
  | { kind: 'control'; label: string; id: string; selected: boolean; input?: boolean }
) & { cell?: Cell }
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
const variant = (v: string): Tone =>
  v === 'danger' || v === 'error' ? 'error' : v === 'success' || v === 'warning' ? v : 'accent'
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
  [/settings|cog|gear/, '⚙'],
  [/map-pin|location|pin|map/, '⌖'],
  [/search/, '⌕'],
  [/dollar|currency|price/, '$'],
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

/**
 * Markdown as display lines. Blank lines separate paragraphs, wrapped lines
 * join, list items keep their own line with a bullet, and inline marks drop.
 */
export function markdown(source: string) {
  const parts: { text: string; heading: boolean; gap: boolean }[] = []
  let gap = false,
    open = false
  for (const raw of source.split('\n')) {
    const text = raw.trim()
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
    } else line(words(alt, typeof src === 'string' && /^https?:\/\//i.test(src) ? src : ''), 'accent')
  }
  function control(
    id: string,
    label: string,
    run: Control['run'],
    selected = false,
    input?: Field,
    form?: string,
  ) {
    const base = id || label || 'action'
    let unique = base
    for (let i = 2; controls.some((c) => c.id === unique); i++) unique = base + '-' + i
    controls.push({ id: unique, label, run, field: input, form })
    blocks.push({ kind: 'control', id: unique, label, selected, input: !!input })
  }
  function action(id: string, label: string, plan: any, form?: string) {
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
        if (form)
          for (const item of controls) {
            if (item.form !== form || !item.field) continue
            const problem = item.field.validate()
            if (problem) throw new Error(item.id + ' · ' + problem)
          }
        await view.triggerAction(label, form, plan)
      },
      selected,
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
    table(cols.map((c, i) => ({ label: c.header || c.key, data: data.map((r) => r?.values?.[i]) })))
    for (const [i, row] of data.entries())
      for (const [j, col] of cols.entries()) {
        const id = [name, row.id ?? i, col.key ?? j].join('.')
        const value = row.values?.[j]
        const edit: Field = {
          name: id,
          value,
          display: words(id, value),
          validate: () => undefined,
          set(next) {
            if (col.type === 'number' && !Number.isFinite(Number(next)))
              throw new Error('Enter a number')
            if (col.type === 'select' && !list(col.options).some((o) => o.value === next))
              throw new Error('Choose a listed value')
            const copy = structuredClone(data)
            copy[i].values[j] = col.type === 'number' ? Number(next) : str(next)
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
  function visit(value: unknown, form?: string) {
    if (Array.isArray(value)) {
      value.forEach((v) => visit(v, form))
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
      inputControl(input, form)
      controls.at(-1)!.statementId = node.statementId
      return
    }
    if (type.endsWith('Chart')) {
      const picture = chart(type, p)
      if (picture) blocks.push({ kind: 'chart', ...picture })
      return
    }
    switch (type) {
      case 'Stack':
      case 'Card':
        line(p.title, 'heading')
        children(p.children)
        break
      case 'Metric':
        line(words(p.label, p.value), 'metric')
        break
      case 'CardHeader':
      case 'InlineHeader':
        line(p.title ?? p.heading, type === 'CardHeader' ? 'heading' : 'subheading')
        line(p.subtitle ?? p.description, 'muted')
        break
      case 'TextContent': {
        const tone = p.size?.includes('large') ? 'metric' : p.size === 'small' ? 'muted' : 'text'
        // Models often put Markdown emphasis in plain text. Show the words, not the marks.
        line(inline(str(p.text)), tone, tone === 'text' && afterProse())
        break
      }
      case 'Text':
      case 'BoldText':
        textValue(p, type === 'BoldText' ? 'strong' : 'text')
        break
      case 'Label':
        line(p.text, 'subheading')
        break
      case 'MarkDownRenderer': {
        const first = afterProse()
        for (const [i, part] of markdown(str(p.textMarkdown)).entries())
          line(part.text, part.heading ? 'subheading' : 'text', i > 0 ? part.gap : first)
        break
      }
      case 'CodeBlock':
        line(p.language, 'muted')
        line(p.codeString, 'code')
        break
      case 'Callout':
      case 'TextCallout':
        if (bound(p.visible) !== false) line(words(p.title, p.description), variant(p.variant))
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
        line('────────────', 'rule')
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
      case 'FormControl':
        line(p.label, 'subheading')
        children(p.input)
        line(p.hint, 'muted')
        break
      case 'Buttons':
        children(p.buttons)
        break
      case 'Button':
      case 'IconButton':
        action(id, str(p.label ?? p.name ?? props(p.icon).name), p.action, form)
        break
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
        })
        children(tab)
        break
      }
      case 'Accordion':
        for (const item of list(p.items).filter(isElementNode)) {
          const t = props(item),
            key = id + ':' + t.value,
            open = !!local.get(key)
          control(
            str(t.value),
            words(open ? '▾' : '▸', t.trigger),
            () => {
              local.set(key, !open)
            },
            open,
          )
          if (open) children(item)
        }
        break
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
          line(p.title, 'heading')
          children(p.children)
          control(id + '.close', 'Close', () => {
            if (isReactiveAssign(p.open)) view.store.set(p.open.target, false)
            else local.set(id, true)
          })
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
          line(words(t.subtitle ?? t.details, t.image?.src), 'muted')
          if (t.action || t.actionLabel) action(id + '.' + i, t.actionLabel || t.title, t.action, form)
        })
        break
      case 'StepsItem':
      case 'ListItem':
        line(words(p.title, p.details ?? p.subtitle))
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

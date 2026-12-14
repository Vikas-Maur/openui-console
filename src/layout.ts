import { isElementNode, isReactiveAssign, type ElementNode } from '@openuidev/lang-core'
import type { RendererView } from '@openuidev/lang-core/runtime'
import { chart } from './charts'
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
export type Block =
  /** `gap` starts a new paragraph, with space above it. */
  | { kind: 'text'; text: string; tone: Tone; gap?: boolean }
  | { kind: 'table'; rows: Record<string, string | number>[] }
  | { kind: 'image'; url: string; alt: string }
  | { kind: 'chart'; svg: string; lines: string[] }
  | ({ kind: 'control'; label: string; id: string; selected: boolean; input?: boolean } & ControlLook)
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
  [/search|magnifier/, '⌕'],
  [/settings|cog|gear|sliders/, '⚙'],
  [/pencil|(^|-)edit($|-)|pen-line|square-pen/, '✎'],
  [/trash|delete|eraser/, '⌫'],
  [/copy|clipboard/, '⧉'],
  [/download/, '⤓'],
  [/upload/, '⤒'],
  [/refresh|rotate|redo|undo|repeat/, '↻'],
  [/external|share/, '↗'],
  [/send/, '➤'],
  [/mail|inbox/, '✉'],
  [/home|house/, '⌂'],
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
  function image(src: unknown, alt: string) {
    // No network requests from generated code. Only local raster data can become CSS.
    if (
      typeof src === 'string' &&
      src.length < 1_500_000 &&
      /^data:image\/(?:png|jpeg|webp|gif);base64,[a-z0-9+/]+=*$/i.test(src)
    ) {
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
  /** A FormControl's label, waiting for the field it labels. */
  let caption: string | undefined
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
        line(words(p.value ?? p.text, p.subtext), type === 'BoldText' ? 'subheading' : 'text')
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
      case 'TagBlock':
        line(list(p.tags).map(str).join('  ·  '), 'tag')
        break
      case 'Tag':
        line(
          words(props(p.icon).name ? symbol(props(p.icon).name) : '', p.text),
          p.variant ? variant(p.variant) : 'tag',
        )
        break
      case 'Separator':
        line('────────────', 'rule')
        break
      case 'Icon':
        line(symbol(p.name), 'accent')
        break
      case 'IconText':
        line(words(symbol(props(p.icon).name), p.title, p.subtitle))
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
      case 'EntityList':
        for (const row of [p.header, ...list(p.rows), p.footer])
          if (row)
            line(
              words(row.left, '·', row.right),
              row === p.header || row === p.footer ? 'subheading' : 'text',
            )
        break
      case 'MetricIndicatorInline':
      case 'MetricIndicatorWithStrikethrough':
        line(
          words(
            p.value,
            p.subtext,
            p.previousValue ? 'was ' + p.previousValue : '',
            p.trend ? (p.trend.direction === 'down' ? '↓ ' : '↑ ') + p.trend.value : '',
          ),
          'metric',
        )
        break
      case 'SnippetCardBlock':
      case 'OverviewCardBlock':
      case 'ContextCardBlock':
      case 'CompositeCardBlock':
      case 'VisualCardBlock':
        list(p.items).forEach((item, i) => {
          children(item)
          if (p.action) action(id + '.' + i, 'Choose ' + (props(item).id ?? i + 1), p.action, form)
        })
        break
      case 'SnippetCardItem':
        children([p.lhs, p.rhs])
        break
      case 'OverviewCardItem':
        children([p.top, p.bottom])
        break
      case 'ContextCardItem':
      case 'VisualCardItem':
        children([p.title, p.body, p.tag])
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

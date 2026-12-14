// Console adapters for the OpenUI form inputs (react-ui genui-lib semantics, plain strings out).
// The caller draws `display`, feeds `set` (typed values or prompt strings), calls `activate`
// on Enter when present and `validate` on submit. Form/FormControl/Buttons live elsewhere.
import {
  builtInValidators,
  isElementNode,
  parseStructuredRules,
  resolveStateField,
  validate as runRules,
  type ElementNode,
  type ParsedRule,
} from '@openuidev/lang-core'
import type { RendererView } from '@openuidev/lang-core/runtime'

/** What a choice is, so its mark says what clicking it does. */
export type ChoiceKind = 'radio' | 'check' | 'switch'
export interface Choice {
  label: string
  selected: boolean
  value: unknown
  toggle?: boolean
  kind?: ChoiceKind
  /** Shown greyed, never applied. */
  disabled?: boolean
}

/**
 * The mark before a choice, without spacing: ◉/○ for one of many, ☑/☐ for
 * checkboxes and multiple chips, ● on/○ off for switches. Steppers have none.
 */
export function choiceMark(c: Pick<Choice, 'selected' | 'kind'>): string {
  switch (c.kind) {
    case 'radio':
      return c.selected ? '◉' : '○'
    case 'check':
      return c.selected ? '☑' : '☐'
    case 'switch':
      return c.selected ? '● on' : '○ off'
    default:
      return ''
  }
}

/** A field's row label: its human label (or name) and a star when it is required. */
export const caption = (f: Pick<Field, 'label' | 'name' | 'required'>, fallback = f.name) =>
  (f.label || fallback) + (f.required ? ' *' : '')

export interface Field {
  name: string
  /** The human label: a FormControl's or the Slider's own. `name` stays the key. */
  label?: string
  /** It has a `required` rule. */
  required?: boolean
  display: string
  /** Muted text under the field: descriptions, subtitles or an empty Select's placeholder. */
  readonly hint?: string
  sensitive?: boolean
  options?: string[]
  value: unknown
  /** Direct choices for mouse input, shared by DevTools and the playground. */
  readonly choices?: Choice[]
  readonly slider?: { min: number; max: number; step: number }
  set(value: unknown): void
  validate(): string | undefined
  activate?(): void
}

type Props = Record<string, unknown>
interface Item {
  key: string
  label: string
  description?: string
  disabled: boolean
  defaultChecked: boolean
}
type Selection = 'single' | 'multiple'

export const FIELD_TYPES = [
  'Input',
  'TextArea',
  'DatePicker',
  'Slider',
  'Select',
  'RadioGroup',
  'SwitchGroup',
  'CheckBoxGroup',
  'Chips',
  'OptionCards',
] as const

// `pattern` is a model-written regex: never compile it (ReDoS). Unknown keys would only warn.
const SAFE_RULES = new Set(Object.keys(builtInValidators).filter((k) => k !== 'pattern'))

export function field(node: ElementNode, view: RendererView, form?: string): Field | undefined {
  if (!isElementNode(node) || !(FIELD_TYPES as readonly string[]).includes(node.typeName))
    return undefined
  const props = node.props ?? {}
  const name = props.name
  if (typeof name !== 'string' || !name) return undefined
  const type = node.typeName
  const binding = props.value
  const rules = parseStructuredRules(props.rules).filter((r) => SAFE_RULES.has(r.type))

  // Read live on every access so a kept Field never shows a stale value.
  const state = () =>
    resolveStateField<unknown>(
      name,
      binding,
      view.store,
      view.evaluationContext,
      (n) => view.getFieldValue(form, n),
      (n, v) => view.setFieldValue(form, type === 'Input' ? 'input' : type, n, v, true),
    )
  const stored = () => state().value
  const write = (v: unknown) => {
    if (!view.isStreaming) state().setValue(v)
  }
  // Persist a visible default once (like react-ui's hydrate), only for unbound fields: a
  // `$binding` gets its default from its declaration.
  const hydrate = (defaultValue: unknown) => {
    if (state().isReactive || defaultValue === undefined) return
    view.applyDefault({
      formName: form,
      componentType: type,
      name,
      existingValue: view.getFieldValue(form, name),
      defaultValue,
    })
  }
  const base = { name, rules, stored, write, hydrate }

  const built = (() => {
    switch (type) {
      case 'Input':
      case 'TextArea':
        return textField(props, type, base)
      case 'DatePicker':
        return dateField(props, base)
      case 'Slider':
        return sliderField(props, base)
      case 'Select':
      case 'RadioGroup':
        return choiceField(props, type, base)
      case 'Chips':
      case 'OptionCards':
        return chipsField(props, type, base)
      default:
        return toggleField(props, type, base)
    }
  })()
  if (rules.some((r) => r.type === 'required')) built.required = true
  return built
}

interface Base {
  name: string
  rules: ParsedRule[]
  stored(): unknown
  write(v: unknown): void
  hydrate(defaultValue: unknown): void
}

function check(value: unknown, rules: ParsedRule[]): string | undefined {
  return rules.length ? runRules(value, rules) : undefined
}

const str = (v: unknown): string | undefined =>
  typeof v === 'string' ? v : typeof v === 'number' && Number.isFinite(v) ? String(v) : undefined
const oneLine = (s: string) => s.replace(/\s*[\r\n]+\s*/g, ' ')
const hint = (s: string) => `‹${oneLine(s)}›`

// ---------------------------------------------------------------- Input / TextArea

function textField(props: Props, type: string, b: Base): Field {
  const inputType = type === 'Input' && typeof props.type === 'string' ? props.type : 'text'
  const placeholder = str(props.placeholder) ?? ''
  const current = () => str(b.stored()) ?? ''
  // The input type implies its own (fixed, trusted) check on top of the model's rules.
  const implied: ParsedRule[] =
    inputType === 'email'
      ? [{ type: 'email' }]
      : inputType === 'url'
        ? [{ type: 'url' }]
        : inputType === 'number'
          ? [{ type: 'numeric' }]
          : []
  const rules = [...b.rules, ...implied.filter((r) => !b.rules.some((x) => x.type === r.type))]
  return {
    name: b.name,
    sensitive: inputType === 'password',
    get display() {
      const text = current()
      if (!text) return `[ ${hint(placeholder || (type === 'TextArea' ? 'type text' : 'type here'))} ]`
      if (inputType === 'password') return `[ ${'•'.repeat(Math.min(text.length, 16))} ]`
      return `[ ${type === 'Input' ? oneLine(text) : text} ]`
    },
    get value() {
      return b.stored()
    },
    set(value) {
      const text = value == null ? '' : typeof value === 'string' ? value : (str(value) ?? String(value))
      b.write(type === 'Input' ? oneLine(text) : text)
    },
    validate: () => check(current() || undefined, rules),
  }
}

// ---------------------------------------------------------------- DatePicker

function pad(n: number) {
  return String(n).padStart(2, '0')
}
function ymd(d: Date) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
/** A calendar day as YYYY-MM-DD, from a Date, a YYYY-MM-DD / ISO string or "today". */
function toDay(v: unknown): string | undefined {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? undefined : ymd(v)
  if (typeof v !== 'string') return undefined
  const s = v.trim().toLowerCase()
  const now = new Date()
  if (s === 'today') return ymd(now)
  if (s === 'tomorrow') return ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1))
  if (s === 'yesterday') return ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[t\s].*)?$/.exec(s)
  if (!m) return undefined
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const date = new Date(y, mo - 1, d)
  return date.getFullYear() === y && date.getMonth() === mo - 1 && date.getDate() === d
    ? ymd(date)
    : undefined
}
interface DayRange {
  from?: string
  to?: string
}
function toRange(v: unknown): DayRange | undefined {
  let parts: unknown[] | undefined
  if (Array.isArray(v)) parts = v
  else if (v && typeof v === 'object' && !(v instanceof Date))
    parts = [(v as Props).from, (v as Props).to]
  else if (typeof v === 'string') parts = v.trim().split(/\s*(?:→|->|\.\.|\bto\b|,|\s-\s|\s–\s)\s*/i)
  if (!parts || parts.length < 1 || parts.length > 2) return undefined
  const [from, to] = parts.map((p) => (p == null || p === '' ? undefined : toDay(p)))
  if ((parts[0] != null && parts[0] !== '' && !from) || (parts[1] != null && parts[1] !== '' && !to))
    return undefined
  return from && to && from > to ? { from: to, to: from } : { from, to }
}

function dateField(props: Props, b: Base): Field {
  const range = props.mode === 'range'
  const format = range ? 'YYYY-MM-DD → YYYY-MM-DD' : 'YYYY-MM-DD'
  // Stored as day strings ("YYYY-MM-DD", or { from, to } for ranges); Dates are read too.
  const invalid = (v: unknown) => typeof v === 'string' && v !== '' && (range ? !toRange(v) : !toDay(v))
  return {
    name: b.name,
    get display() {
      const v = b.stored()
      if (v == null || v === '') return `📅 ${hint(format)}`
      if (invalid(v)) return `📅 ${oneLine(String(v))} ⚠ use ${format}`
      if (!range) return `📅 ${toDay(v) ?? oneLine(String(v))}`
      const r = toRange(v)
      return `📅 ${r?.from ?? '…'} → ${r?.to ?? '…'}`
    },
    get value() {
      return b.stored()
    },
    set(value) {
      if (value == null || (typeof value === 'string' && !value.trim())) return b.write(undefined)
      if (range) {
        const r = toRange(value)
        return b.write(r ? r : String(value))
      }
      // Keep unparseable text so the field shows it and validate() can explain the format.
      b.write(toDay(value) ?? String(value))
    },
    validate() {
      const v = b.stored()
      if (invalid(v)) return `Enter a date as ${format}`
      if (range && b.rules.some((r) => r.type === 'required')) {
        const r = toRange(v)
        if (!r?.from || !r.to) return 'Choose a start and end date'
      }
      return check(v === '' ? undefined : v, b.rules)
    },
  }
}

// ---------------------------------------------------------------- Slider

function sliderField(props: Props, b: Base): Field {
  const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d)
  let min = num(props.min, 0)
  let max = num(props.max, 100)
  if (min > max) [min, max] = [max, min]
  const step = num(props.step, 1) > 0 ? num(props.step, 1) : 1
  const decimals = (String(step).split('.')[1] ?? '').length
  const defaults = Array.isArray(props.defaultValue)
    ? props.defaultValue.filter((n): n is number => typeof n === 'number' && Number.isFinite(n))
    : []
  const label = str(props.label)
  const snap = (n: number) => {
    const s = min + Math.round((Math.min(Math.max(n, min), max) - min) / step) * step
    return Number(Math.min(s, max).toFixed(decimals))
  }
  const numbers = (v: unknown) =>
    Array.isArray(v) ? v.filter((n): n is number => typeof n === 'number' && Number.isFinite(n)) : []
  const current = () => {
    const s = numbers(b.stored())
    return s.length ? s : defaults.length ? defaults : undefined
  }
  b.hydrate(defaults.length ? defaults.map(snap) : undefined)
  return {
    name: b.name,
    label: label ? oneLine(label) : undefined,
    slider: { min, max, step },
    get choices() {
      const vals = current()
      if (vals && vals.length > 1) return []
      const n = vals?.[0] ?? min
      return [
        ...(n > min ? [{ label: '− ' + step, value: snap(n - step), selected: false }] : []),
        ...(n < max ? [{ label: '+ ' + step, value: snap(n + step), selected: false }] : []),
      ]
    },
    get display() {
      const vals = current()
      const width = 20
      const pos = (n: number) =>
        max === min
          ? 0
          : Math.round(((Math.min(Math.max(n, min), max) - min) / (max - min)) * (width - 1))
      const marks = (vals ?? []).map(pos)
      const lo = marks.length > 1 ? Math.min(...marks) : 0
      const hi = marks.length ? Math.max(...marks) : -1
      let bar = ''
      for (let i = 0; i < width; i++) bar += marks.includes(i) ? '●' : i >= lo && i <= hi ? '━' : '─'
      const text = vals ? vals.join(' – ') : 'not set'
      return `${min} ${bar} ${max}  [ ${text} ]`
    },
    get value() {
      return current()
    },
    set(value) {
      const thumbs = Math.max(current()?.length ?? 1, 1)
      let given: number[]
      if (typeof value === 'number') given = [value]
      else if (Array.isArray(value)) given = numbers(value)
      else if (typeof value === 'string')
        given = value
          .trim()
          .split(/\s*(?:,|\.\.|\bto\b|–|—|;)\s*|\s+/i)
          .filter(Boolean)
          .map(Number)
      else return
      // Typed text says what was wrong. The − / + steps send numbers and stop at the ends.
      const range = `Enter a number from ${min} to ${max}`
      if (typeof value === 'string' && (!given.length || given.some((n) => !Number.isFinite(n))))
        throw new Error(range)
      if (typeof value === 'string' && given.some((n) => n < min || n > max)) throw new Error(range)
      if (!given.length || given.some((n) => !Number.isFinite(n))) return
      let next = given.map(snap)
      if (thumbs > 1 && next.length === 1) {
        // One number for a range: move the nearest thumb.
        const now = [...(current() ?? [])]
        const target = next[0]!
        let best = 0
        now.forEach((n, i) => {
          if (Math.abs(n - target) < Math.abs(now[best]! - target)) best = i
        })
        now[best] = target
        next = now
      }
      b.write(next.slice(0, Math.max(thumbs, 1)).sort((x, y) => x - y))
    },
    validate() {
      const vals = current()
      if (!vals?.length) return check(undefined, b.rules)
      for (const n of vals) {
        const err = check(n, b.rules)
        if (err) return err
      }
      return undefined
    },
  }
}

// ---------------------------------------------------------------- shared item helpers

function readItems(raw: unknown, key: 'value' | 'name', labelKey: 'label' | 'title'): Item[] {
  const list = Array.isArray(raw) ? raw : raw == null ? [] : [raw]
  const out: Item[] = []
  for (const entry of list) {
    const p: Props | undefined = isElementNode(entry)
      ? entry.props
      : entry && typeof entry === 'object'
        ? (entry as Props)
        : undefined
    const k = p ? str(p[key]) : undefined
    if (!p || !k) continue
    out.push({
      key: k,
      label: oneLine(str(p[labelKey]) || k),
      description: str(p.description) || str(p.subtitle) || undefined,
      disabled: p.disabled === true,
      defaultChecked: p.defaultChecked === true,
    })
  }
  return out
}

/** Find an item by key, label (case-insensitive) or 1-based position among `items`. */
function findItem(items: Item[], token: string): Item | undefined {
  const t = token.trim()
  if (!t) return undefined
  const lower = t.toLowerCase()
  return (
    items.find((i) => i.key === t) ??
    items.find((i) => i.label.toLowerCase() === lower) ??
    items.find((i) => i.key.toLowerCase() === lower) ??
    (/^\d+$/.test(t) ? items[Number(t) - 1] : undefined)
  )
}

/** Tokens for a multi-pick: an array, a single whole-string match, or a comma/newline list. */
function findItems(items: Item[], value: unknown): Item[] | undefined {
  if (value == null) return []
  if (Array.isArray(value)) {
    const found = value.map((v) =>
      typeof v === 'string' || typeof v === 'number' ? findItem(items, String(v)) : undefined,
    )
    return found.every(Boolean) ? [...new Set(found as Item[])] : undefined
  }
  if (typeof value !== 'string' && typeof value !== 'number') return undefined
  const s = String(value).trim()
  if (!s || /^(none|clear)$/i.test(s)) return []
  const whole = findItem(items, s)
  if (whole) return [whole]
  if (/^all$/i.test(s)) return items
  const found = s
    .split(/\s*[,\n;]\s*/)
    .filter(Boolean)
    .map((t) => findItem(items, t))
  return found.every(Boolean) ? [...new Set(found as Item[])] : undefined
}

const describe = (i: Item) => (i.description ? `${i.label} — ${oneLine(i.description)}` : i.label)
/** One line per item that has a description or subtitle, for the muted text under choices. */
const descriptions = (items: Item[]) =>
  items
    .filter((i) => i.description)
    .map(describe)
    .join('\n') || undefined

// ---------------------------------------------------------------- Select / RadioGroup

function choiceField(props: Props, type: string, b: Base): Field {
  const items = readItems(props.items, 'value', 'label')
  const radio = type === 'RadioGroup'
  const fallback = radio ? str(props.defaultValue) : undefined
  b.hydrate(fallback && items.some((i) => i.key === fallback) ? fallback : undefined)
  const current = () => str(b.stored()) || fallback || undefined
  return {
    name: b.name,
    options: items.map((i) => i.label),
    get choices() {
      return items.map((i) => ({
        label: i.label,
        selected: current() === i.key,
        value: i.key,
        kind: 'radio' as const,
      }))
    },
    get hint() {
      if (radio) return descriptions(items)
      if (!items.length) return 'No options'
      const v = current()
      return v && items.some((i) => i.key === v)
        ? undefined
        : hint(str(props.placeholder) || 'Select...')
    },
    get display() {
      const v = current()
      if (radio) return items.map((i) => `${i.key === v ? '◉' : '○'} ${describe(i)}`).join('\n')
      const chosen = items.find((i) => i.key === v)
      const text = chosen ? chosen.label : v ? oneLine(v) : hint(str(props.placeholder) || 'Select...')
      return `▾ ${text}  (${items.map((i) => i.label).join(' | ')})`
    },
    get value() {
      return current()
    },
    set(value) {
      if (value == null || value === '') return b.write(radio ? undefined : '')
      const item =
        typeof value === 'string' || typeof value === 'number'
          ? findItem(items, String(value))
          : undefined
      if (item) b.write(item.key)
    },
    validate: () => check(current(), b.rules),
  }
}

// ---------------------------------------------------------------- Chips / OptionCards

function selectionOf(type: Selection, stored: unknown, defaultValue: unknown): string[] {
  const pick = (v: unknown): string[] | undefined => {
    if (typeof v === 'string') return v ? [v] : []
    if (Array.isArray(v)) {
      const strings = v.filter((x): x is string => typeof x === 'string' && x !== '')
      return type === 'single' ? strings.slice(0, 1) : strings
    }
    return undefined
  }
  return pick(stored) ?? pick(defaultValue) ?? []
}

function chipsField(props: Props, type: string, b: Base): Field {
  const cards = type === 'OptionCards'
  const mode: Selection =
    props.type === 'single' || props.type === 'multiple' ? props.type : cards ? 'single' : 'multiple'
  const items = readItems(props.items, 'value', cards ? 'title' : 'label')
  const enabled = items.filter((i) => !i.disabled)
  const defaultValue = props.defaultValue
  const storedDefault =
    mode === 'single'
      ? selectionOf('single', undefined, defaultValue)[0]
      : Array.isArray(defaultValue) || typeof defaultValue === 'string'
        ? selectionOf('multiple', undefined, defaultValue)
        : undefined
  b.hydrate(storedDefault)
  const selection = () => selectionOf(mode, b.stored(), defaultValue)
  const store = (keys: string[]) => b.write(mode === 'single' ? keys[0] : keys)
  const toggle = (item: Item) => {
    const sel = selection()
    if (mode === 'single') store(sel[0] === item.key ? [] : [item.key])
    else store(sel.includes(item.key) ? sel.filter((k) => k !== item.key) : [...sel, item.key])
  }
  const f: Field = {
    name: b.name,
    options: enabled.map((i) => i.label),
    get choices() {
      const sel = selection()
      const kind = mode === 'single' ? ('radio' as const) : ('check' as const)
      return items.map((i) => {
        const selected = sel.includes(i.key)
        // A disabled item is shown but never changes the selection.
        const value = i.disabled
          ? mode === 'single'
            ? sel.slice(0, 1)
            : sel
          : mode === 'single'
            ? selected
              ? []
              : [i.key]
            : selected
              ? sel.filter((k) => k !== i.key)
              : [...sel, i.key]
        return i.disabled
          ? { label: i.label, selected, value, kind, disabled: true }
          : { label: i.label, selected, value, kind }
      })
    },
    get hint() {
      return descriptions(items)
    },
    get display() {
      const sel = selection()
      if (cards) {
        const [on, off] = mode === 'single' ? ['◉', '○'] : ['☑', '☐']
        return items
          .map(
            (i) =>
              `${sel.includes(i.key) ? on : off} ${describe(i)}${i.disabled ? ' (unavailable)' : ''}`,
          )
          .join('\n')
      }
      return items
        .map((i) =>
          i.disabled ? `[ ${i.label} ⊘ ]` : sel.includes(i.key) ? `[✓ ${i.label} ]` : `[  ${i.label} ]`,
        )
        .join(' ')
    },
    get value() {
      const sel = selection()
      return mode === 'single' ? sel[0] : sel
    },
    set(value) {
      const found = findItems(enabled, value)
      if (!found) return
      store(found.slice(0, mode === 'single' ? 1 : undefined).map((i) => i.key))
    },
    validate() {
      const sel = selection()
      return check(mode === 'single' ? sel[0] : sel.length ? sel : undefined, b.rules)
    },
  }
  if (enabled.length === 1) f.activate = () => toggle(enabled[0]!)
  return f
}

// ---------------------------------------------------------------- CheckBoxGroup / SwitchGroup

function toggleField(props: Props, type: string, b: Base): Field {
  const items = readItems(props.items, 'name', 'label')
  const switches = type === 'SwitchGroup'
  const aggregate = () => {
    const raw = b.stored()
    const s = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Props) : {}
    const out: Record<string, boolean> = {}
    for (const i of items)
      out[i.key] = typeof s[i.key] === 'boolean' ? (s[i.key] as boolean) : i.defaultChecked
    return out
  }
  if (items.some((i) => i.defaultChecked)) b.hydrate(aggregate())
  const f: Field = {
    name: b.name,
    options: items.map((i) => i.label),
    get choices() {
      const agg = aggregate()
      return items.map((i) => ({
        label: i.label,
        selected: agg[i.key]!,
        value: { [i.key]: !agg[i.key] },
        toggle: true,
        kind: switches ? ('switch' as const) : ('check' as const),
      }))
    },
    get hint() {
      return descriptions(items)
    },
    get display() {
      const agg = aggregate()
      return items
        .map((i) =>
          switches
            ? `${agg[i.key] ? '⬤ on ' : '◯ off'}  ${describe(i)}`
            : `${agg[i.key] ? '☑' : '☐'} ${describe(i)}`,
        )
        .join('\n')
    },
    get value() {
      return aggregate()
    },
    set(value) {
      if (typeof value === 'boolean' && items.length === 1) return b.write({ [items[0]!.key]: value })
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        const next = aggregate()
        for (const [k, v] of Object.entries(value as Props))
          if (k in next && typeof v === 'boolean') next[k] = v
        return b.write(next)
      }
      const found = findItems(items, value)
      if (!found) return
      const on = new Set(found.map((i) => i.key))
      b.write(Object.fromEntries(items.map((i) => [i.key, on.has(i.key)])))
    },
    validate: () => check(aggregate(), b.rules),
  }
  if (items.length === 1) {
    const only = items[0]!
    f.activate = () => b.write({ ...aggregate(), [only.key]: !aggregate()[only.key] })
  }
  return f
}

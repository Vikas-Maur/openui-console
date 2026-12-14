import { actionMenu, wasFormatted, type ActionItem } from './formatters'
import { svgDataUrl } from './charts'
import { calloutMark, type Block, type CalloutVariant, type Frame, type Tone } from './layout'
import { choiceMark } from './fields'

export type ConsoleTarget = Pick<Console, 'log' | 'table' | 'groupCollapsed' | 'groupEnd' | 'warn'>
export type Mode = 'compact' | 'standard' | 'wide'
const tones: Record<Tone, string> = {
  heading:
    'color:#fafafa;background:#1a1a1a;font-size:15px;font-weight:bold;padding:3px 6px;border-left:3px solid #f6f6f6',
  subheading: 'color:#999999;font-weight:bold',
  text: '',
  muted: 'color:#898989',
  accent: 'font-weight:bold',
  metric: 'font-size:16px;font-weight:bold',
  strong: 'font-weight:bold',
  warning: 'font-weight:bold;text-decoration:underline',
  error: 'font-weight:bold;text-decoration:underline',
  success: 'font-weight:bold',
  code: 'background:#161616;color:#eaeaea;padding:2px',
  tag: 'background:#282828;color:#eeeeee;padding:2px 5px;border-radius:4px',
  rule: 'color:#858585',
  large: 'font-size:16px',
  url: 'color:#898989;font-family:monospace',
}
const calloutEdge: Record<CalloutVariant, string> = {
  error: '#f6f6f6',
  warning: '#c8c8c8',
  success: '#9a9a9a',
  info: '#707070',
  neutral: '#4a4a4a',
}
const callout = (variant: CalloutVariant) =>
  `background:#1a1a1a;border-left:3px solid ${calloutEdge[variant]};padding:2px 8px`
function printBlock(out: ConsoleTarget, block: Block, mode: Mode) {
  switch (block.kind) {
    case 'text':
      if (block.language) out.log('%c%s', tones.muted, block.language)
      out.log('%c%s', tones[block.tone], block.text)
      break
    case 'callout': {
      const mark = calloutMark[block.variant]
      if (block.title)
        out.log('%c%s', callout(block.variant) + ';font-weight:bold', mark + '  ' + block.title)
      block.lines.forEach((text, i) =>
        out.log('%c%s', callout(block.variant), (block.title || i ? '' : mark + '  ') + text),
      )
      break
    }
    case 'row':
      out.log('%s', block.cells.map((cell) => cell.map((t) => t.text).join('  ')).join('   │   '))
      break
    case 'table':
      if (mode === 'compact')
        for (const row of block.rows)
          out.log(
            '%s',
            Object.entries(row)
              .map(([key, value]) => key + ' ' + value)
              .join(' · '),
          )
      else out.table(block.rows)
      break
    case 'image':
      if (mode !== 'compact')
        out.log(
          '%c ',
          `padding:min(72px,23%) min(114px,42%);background:url("${block.url}") center / contain no-repeat`,
        )
      out.log('%s', block.alt)
      break
    case 'chart': {
      if (mode !== 'compact' && block.svg) {
        // A single atomic background. No whitespace grid or offsets measured from the page.
        const width = mode === 'wide' ? 1248 : 848
        const height = Math.round(width * 0.4)
        const url = svgDataUrl(block.svg)
        out.log(
          '%c ',
          `padding:min(${(height - 14) / 2}px,18%) min(${(width - 8) / 2}px,46%);background:url("${url}") center / contain no-repeat;font-size:12px`,
        )
      }
      if (mode !== 'compact') out.groupCollapsed('%cChart data', tones.muted)
      for (const line of block.lines) out.log('%s', line)
      if (mode !== 'compact') out.groupEnd()
      break
    }
    case 'control':
      // Action labels belong to the live menu. Keep field values readable in history.
      if (block.input) {
        if (block.label.startsWith(block.id + '  ')) out.log('%s', block.label)
        // The field's text already carries its descriptions and placeholder.
        else out.log('%c%s  %c%s', tones.muted, block.caption ?? block.id, tones.text, block.label)
      } else
        out.log(
          '%c%s %s',
          block.selected ? tones.success : tones.accent,
          block.selected ? (block.mark ?? '✓') : '·',
          (block.icon ? block.icon + ' ' : '') + block.label,
        )
      break
  }
}

/** DevTools is append-only. Compare semantic rows, never erase the host application's logs. */
export function printer(
  out: ConsoleTarget,
  interactive: boolean | (() => boolean) = false,
  beforeSnapshot?: () => boolean,
) {
  let previous: string[] = []
  let lastControls = ''
  let latest: Frame | undefined
  let menuVersion = 0
  let previousRich = false
  return (
    frame: Frame,
    mode: Mode,
    activate: (id: string, value?: unknown) => void,
    reset = false,
    resize?: (mode: Mode) => void,
  ) => {
    const duringStream = frame.streaming || latest?.streaming
    latest = frame
    if (reset) {
      menuVersion++
      previous = []
      lastControls = ''
    }
    // Paragraph spacing depends on the neighbour, so it is not part of a block's identity.
    const keys = frame.blocks.map((b) =>
      JSON.stringify(b.kind === 'text' ? { ...b, gap: undefined } : b),
    )
    // A later forward reference can insert a block before an existing one.
    // Count matching rows while streaming, preserving intentional duplicates.
    const available = new Map<string, number>()
    if (duringStream) for (const key of previous) available.set(key, (available.get(key) ?? 0) + 1)
    const changed = keys.map((k, i) => {
      if (!duringStream) return k !== previous[i]
      const remaining = available.get(k) ?? 0
      available.set(k, remaining - 1)
      return remaining === 0
    })
    const dirty = changed.includes(true) || previous.length !== keys.length
    let rich = false
    let menu: object | undefined
    const zoom = interactive && frame.blocks.some((b) => b.kind === 'chart') && resize
    const signature = JSON.stringify([!!zoom, frame.blocks.filter((b) => b.kind === 'control')])
    const snapshot =
      !frame.streaming && (dirty || reset || signature !== lastControls) && beforeSnapshot?.()
    let enhanced = false
    if (
      !frame.streaming &&
      (frame.controls.length || zoom) &&
      (signature !== lastControls || (previousRich && dirty) || snapshot || reset)
    ) {
      const version = ++menuVersion
      const items: ActionItem[] = []
      const selected = new Set(
        frame.blocks.flatMap((b) => (b.kind === 'control' && b.selected ? [b.id] : [])),
      )
      // A mark such as the open tab's ● replaces the ✓ of a selected item.
      const marks = new Map(
        frame.blocks.flatMap((b) =>
          b.kind === 'control' && b.selected && b.mark ? [[b.id, b.mark]] : [],
        ),
      )
      for (const { label, id, field } of frame.controls) {
        const invoke = (value?: unknown) => {
          if (
            version === menuVersion &&
            !latest?.streaming &&
            latest?.controls.some((c) => c.id === id && c.label === label)
          ) {
            lastControls = ''
            activate(id, value)
          }
        }
        const choices = interactive ? (field?.choices ?? []) : []
        if (!choices.length || field?.slider || choices.length > 12) {
          items.push({
            id,
            key: interactive ? (field ? 'Edit ' + id : label) : id + ' · ' + label,
            label: field
              ? field.slider
                ? id + '  ' + String(field.value ?? '')
                : 'Edit ' + id
              : marks.has(id)
                ? marks.get(id) + ' ' + label
                : label,
            selected: selected.has(id) && !marks.has(id),
            run: () => invoke(),
          })
        }
        if (choices.length <= 12)
          choices.forEach((choice) => {
            // A disabled choice is shown in the field's text, never offered as an action.
            if (choice.disabled) return
            items.push({
              id,
              key: id + ' · ' + choice.label,
              label: choice.toggle ? choiceMark(choice) + ' ' + choice.label : choice.label,
              selected: !choice.toggle && choice.selected,
              run: () => invoke(choice.value),
            })
          })
      }
      if (zoom) {
        const label = mode === 'standard' ? 'Enlarge chart' : 'Fit chart'
        items.push({
          key: label,
          label,
          run: () => {
            if (version === menuVersion) zoom(mode === 'standard' ? 'wide' : 'standard')
          },
        })
      }
      enhanced = mode !== 'compact' && (typeof interactive === 'function' ? interactive() : interactive)
      menu = actionMenu(items, enhanced, frame, mode === 'wide')
      if (enhanced) {
        out.log('%cControls %o', tones.accent, menu)
        rich = wasFormatted(menu)
      }
      previousRich = rich
    }
    if (!rich) {
      if (
        !snapshot &&
        dirty &&
        previous.length &&
        !duringStream &&
        previous.some((key, i) => keys[i] !== key)
      )
        out.log('%c↳ Updated', tones.muted)
      frame.blocks.forEach((b, i) => {
        if (snapshot || changed[i]) printBlock(out, b, mode)
      })
      if (menu && !enhanced) out.log('%cControls · expand and click (…) %o', tones.accent, menu)
    }
    previous = keys
    lastControls = frame.streaming ? '' : signature
  }
}

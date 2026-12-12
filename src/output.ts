import { actionMenu, wasFormatted, type ActionItem } from './formatters'
import { svgDataUrl } from './charts'
import type { Block, Frame, Tone } from './layout'

export type ConsoleTarget = Pick<Console, 'log' | 'table' | 'groupCollapsed' | 'groupEnd' | 'warn'>
export type Mode = 'compact' | 'standard' | 'wide'
const tones: Record<Tone, string> = {
  heading:
    'color:#c4afff;background:#221d37;font-size:15px;font-weight:bold;padding:3px 6px;border-left:3px solid #a78bfa',
  subheading: 'color:#b099ff;font-weight:bold',
  text: '',
  muted: 'color:#8795a9',
  accent: 'color:#9275ed',
  metric: 'font-size:16px;font-weight:bold;color:#32b697',
  warning: 'color:#d99a38',
  error: 'color:#f06c78',
  success: 'color:#2eb996;font-weight:bold',
  code: 'background:#171923;color:#b9e6ff;padding:2px',
  tag: 'background:#233c39;color:#74ecc7;padding:2px 5px;border-radius:4px',
  rule: 'color:#687087',
}
function printBlock(out: ConsoleTarget, block: Block, mode: Mode) {
  switch (block.kind) {
    case 'text':
      out.log('%c%s', tones[block.tone], block.text)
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
      if (block.input) out.log('%c%s  %c%s', tones.muted, block.id, tones.text, block.label)
      else
        out.log(
          '%c%s %s',
          block.selected ? tones.success : tones.accent,
          block.selected ? '✓' : '·',
          block.label,
        )
      break
  }
}

/** DevTools is append-only. Compare semantic rows, never erase the host application's logs. */
export function printer(out: ConsoleTarget, interactive = false, beforeSnapshot?: () => boolean) {
  let previous: string[] = []
  let lastControls = ''
  let latest: Frame | undefined
  let menuVersion = 0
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
    const keys = frame.blocks.map((b) => JSON.stringify(b))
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
    const signature = JSON.stringify(frame.blocks.filter((b) => b.kind === 'control'))
    const snapshot =
      !frame.streaming && (dirty || reset || signature !== lastControls) && beforeSnapshot?.()
    const zoom = interactive && frame.blocks.some((b) => b.kind === 'chart') && resize
    if (
      !frame.streaming &&
      (frame.controls.length || zoom) &&
      (signature !== lastControls || (interactive && dirty) || reset)
    ) {
      const version = ++menuVersion
      const items: ActionItem[] = []
      const selected = new Set(
        frame.blocks.flatMap((b) => (b.kind === 'control' && b.selected ? [b.id] : [])),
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
            key: id + ' · ' + label,
            label: field ? (field.slider ? id + '  ' + String(field.value ?? '') : 'Edit ' + id) : label,
            selected: selected.has(id),
            run: () => invoke(),
          })
        }
        if (choices.length <= 12)
          choices.forEach((choice, i) =>
            items.push({
              id,
              key: id + ' · ' + (i + 1) + ' · ' + choice.label,
              label: choice.label,
              selected: choice.selected,
              run: () => invoke(choice.value),
            }),
          )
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
      const enhanced = interactive && mode !== 'compact'
      menu = actionMenu(items, enhanced, frame, mode === 'wide')
      if (enhanced) {
        out.log('%cOpenUI · actions %o', tones.accent, menu)
        rich = wasFormatted(menu)
      }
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
      if (menu && (!interactive || mode === 'compact'))
        out.log('%cActions · expand and click (…) %o', tones.accent, menu)
    }
    previous = keys
    lastControls = frame.streaming ? '' : signature
  }
}

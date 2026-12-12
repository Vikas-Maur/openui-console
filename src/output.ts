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
    case 'chart': {
      if (mode !== 'compact' && block.svg) {
        // A single atomic background. No whitespace grid or offsets measured from the page.
        const width = mode === 'wide' ? 476 : 304
        const height = Math.round(width * 0.4)
        const url =
          'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(block.svg).replaceAll("'", '%27')
        out.log(
          '%c ',
          `padding:${(height - 14) / 2}px ${(width - 8) / 2}px;background:url("${url}") center / contain no-repeat;font-size:12px`,
        )
      }
      if (mode !== 'compact') out.groupCollapsed('%cChart data', tones.muted)
      for (const line of block.lines) out.log('%s', line)
      if (mode !== 'compact') out.groupEnd()
      break
    }
    case 'control':
      out.log(
        '%c%s%c %s',
        block.selected
          ? 'background:#50debb;color:#142827;padding:2px 5px'
          : 'background:#312952;color:#dccfff;padding:2px 5px;border-radius:4px',
        block.label,
        tones.muted,
        block.input
          ? 'ui.fill(' + JSON.stringify(block.id) + ', …)'
          : 'ui.click(' + JSON.stringify(block.id) + ')',
      )
  }
}

/** DevTools is append-only. Compare semantic rows, never erase the host application's logs. */
export function printer(out: ConsoleTarget) {
  let previous: string[] = []
  let lastControls = ''
  let latest: Frame | undefined
  return (frame: Frame, mode: Mode, activate: (id: string) => void, reset = false) => {
    latest = frame
    if (reset) {
      previous = []
      lastControls = ''
    }
    const keys = frame.blocks.map((b) => JSON.stringify(b))
    const changed = keys.map((k, i) => k !== previous[i])
    const dirty = changed.includes(true) || previous.length !== keys.length
    if (dirty && previous.length && !frame.streaming && previous.some((key, i) => keys[i] !== key))
      out.log('%c↳ Updated', tones.muted)
    frame.blocks.forEach((b, i) => {
      if (changed[i]) printBlock(out, b, mode)
    })
    previous = keys
    const signature = JSON.stringify(frame.controls.map((c) => [c.id, c.label]))
    if (!frame.streaming && frame.controls.length && signature !== lastControls) {
      const actions = Object.create(null)
      for (const { label, id } of frame.controls) {
        Object.defineProperty(actions, id + ' · ' + label, {
          enumerable: true,
          get() {
            if (latest?.controls.some((c) => c.id === id && c.label === label)) activate(id)
            return 'ui.click(' + JSON.stringify(id) + ')'
          },
        })
      }
      out.log('%cActions · expand and click (…) %o', tones.accent, actions)
    }
    lastControls = frame.streaming ? '' : signature
  }
}

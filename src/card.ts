import { svgDataUrl } from './charts'
import { formattable, type JsonML } from './formatters'
import type { Control } from './layout'
import { glyph, keyboardHint, listStart, spacer, type Screen, type ScreenItem } from './screen'

// The clickable version of the screen. Chrome draws custom formatter output as
// real DOM, and a nested object with a body is a disclosure that runs page code
// when clicked. Each button below is one of those objects. DevTools removes
// width, height, display and flex from these styles, so layout relies on
// padding, line height and tables. Generated text always stays a leaf string.

export interface CardActions {
  item(item: ScreenItem & { prompt: string }, index: number): void
  control(control: Control, value?: unknown): void
  edit(control: Control): void
  command(name: 'templates' | 'history' | 'source' | 'stop'): void
}
export interface CardScreen extends Screen {
  items?: (ScreenItem & { prompt: string })[]
  hasHistory: boolean
  hasSource: boolean
  home: boolean
}

const white = '#f7f7f6',
  muted = '#afafaf',
  ink = '#101010',
  edge = '#353535'
const mono = 'ui-monospace,Consolas,Liberation Mono,monospace'
const sans = 'system-ui,sans-serif'
const tones: Record<string, string> = {
  heading: `font:600 22px ${sans};padding:4px 0 2px`,
  metric: `font:600 22px ${sans}`,
  subheading: `font:600 16px ${sans};padding-top:6px`,
  muted: `color:${muted};font-size:14px`,
  code: `font:14px ${mono};white-space:pre-wrap`,
  success: 'font-weight:550',
  warning: 'font-weight:550',
  error: 'font-weight:550',
  accent: 'font-weight:550',
  tag: 'font-weight:550',
}

function chip(label: string, on: boolean, selected = false, size = 14) {
  const colors = on
    ? `background:${white};color:${ink};border:1px solid ${white}`
    : `background:#1c1c1c;color:${white};border:1px solid ${selected ? '#999999' : edge}`
  return [
    'span',
    { style: `${colors};border-radius:8px;padding:6px 13px;font:550 ${size}px ${sans};${cover}` },
    (selected ? '✓  ' : '') + label,
  ] as JsonML
}
// DevTools draws a disclosure triangle before each clickable object. A negative
// margin lets the opaque button paint over it, and the click still lands on it.
const cover = 'margin-left:-13px'
const button = (header: JsonML, run: () => void): JsonML => [
  'object',
  { object: formattable(header, run) },
]
const row = (...children: (string | JsonML)[]): JsonML => [
  'div',
  { style: 'line-height:46px;padding:2px 0' },
  ...children.flatMap((child) => [child, ' ']),
]

export function card(s: CardScreen, on: CardActions): object {
  const panel: JsonML = [
    'div',
    {
      // DevTools drops width and max-width. A percentage margin caps the width.
      style: `background:${ink};color:${white};border:1px solid ${edge};border-radius:14px;padding:14px 20px 16px;margin-right:max(0px, calc(100% - ${s.mode === 'wide' ? 960 : 640}px));font:15px ${sans};line-height:1.45`,
    },
  ]
  const add = (...items: JsonML[]) => panel.push(...items)
  const label = s.frame.streaming
    ? 'Streaming…'
    : s.frame.loading
      ? 'Working…'
      : s.active
        ? 'Keyboard on'
        : 'Clickable'
  add([
    'div',
    { style: `border-bottom:1px solid ${edge};padding-bottom:10px;margin-bottom:12px` },
    ['span', { style: `font:620 17px ${sans}` }, '›_  OpenUI Console'],
    ['span', { style: `color:${muted};font:500 13px ${mono};padding-left:14px` }, label],
  ])
  if (s.title) add(['div', { style: `font:560 21px ${sans};padding-bottom:8px` }, s.title])
  else if (s.prompt) {
    if (s.previousPrompt && s.previousPrompt !== s.prompt)
      add(['div', { style: `color:${muted};font-size:13px` }, '↳  ' + s.previousPrompt])
    add([
      'div',
      { style: 'padding-bottom:8px;font-size:16px' },
      ['span', { style: `color:${muted};font:600 12px ${mono};padding-right:12px` }, 'YOU'],
      s.prompt,
    ])
  }
  if (s.items) items(s, on, add)
  else blocks(s, on, add)
  for (const line of s.status ? [s.status] : [])
    add(['div', { style: 'color:#dedede;padding-top:6px' }, line])
  // Navigation that the keyboard reaches with slash commands.
  const nav: JsonML[] = []
  const command = (name: Parameters<CardActions['command']>[0], text: string) =>
    nav.push(button(chip(text, false, false, 13), () => on.command(name)))
  if (s.frame.streaming || s.frame.loading) command('stop', 'Stop')
  else {
    if (!s.home) command('templates', 'Templates')
    if (s.hasHistory) command('history', 'History')
    if (s.hasSource && !s.sourceView) command('source', 'Source')
  }
  if (nav.length) add(row(...nav))
  add(composer(s))
  add(['div', { style: `color:${muted};font:13px ${mono};padding-top:8px` }, keyboardHint(s)])
  return formattable(panel)
}

/**
 * Log the card under a full-width spacer. DevTools floats the source link at
 * the top right of each message and squeezes formatter output beside it. The
 * spacer is too wide to share that line, so it drops below the link, and the
 * card that follows it gets the whole column. Like a picture frame, it is one
 * viewport tall so the newest card covers every earlier message.
 */
export const cardSpacer = `${spacer};padding-left:99%;line-height:0;font-size:0`

function items(s: CardScreen, on: CardActions, add: (...items: JsonML[]) => void) {
  const list = s.items!
  if (!list.length) {
    if (s.input.startsWith('/'))
      add(['div', { style: `color:${muted}` }, 'No matches. Try another component name.'])
    return
  }
  if (list[0].glyph) {
    // Template tiles, two per line when the column is wide enough.
    const tiles = list.map((item, i) => {
      const focused = s.focus === i
      const color = focused ? ink : white
      const icon = `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="32" viewBox="-1 -1 40 32">${glyph(item.glyph, color)}</svg>`
      return button(
        [
          'span',
          {
            style: `background:${focused ? white : '#1a1a1a'} url("${svgDataUrl(icon)}") 14px center / 30px 25px no-repeat;color:${color};border:1px solid ${focused ? white : edge};border-radius:10px;padding:13px 18px 13px 56px;font:550 16px ${sans};${cover}`,
          },
          item.label,
        ],
        () => on.item(item, i),
      )
    })
    add(['div', { style: 'line-height:62px' }, ...tiles.flatMap((tile) => [tile, ' '])])
    return
  }
  const start = listStart(s.focus, list.length)
  const table: JsonML = ['table', { style: 'border-collapse:separate;border-spacing:0 4px' }]
  list.slice(start, start + 8).forEach((item, i) => {
    const focused = s.focus === start + i
    const fg = focused ? ink : white
    table.push([
      'tr',
      {},
      [
        'td',
        { style: 'padding:0' },
        button(
          [
            'span',
            {
              style: `background:${focused ? white : '#191919'};color:${fg};border-radius:6px;padding:6px 12px;font:500 15px ${sans};${cover}`,
            },
            item.label,
          ],
          () => on.item(item, start + i),
        ),
      ],
      ['td', { style: `color:${muted};font:13px ${mono};padding:0 0 0 16px` }, item.detail ?? ''],
    ])
  })
  add(table)
  if (list.length > 8)
    add(['div', { style: `color:${muted};font:13px ${mono}` }, `${list.length} matches · ↑ ↓ for more`])
}

function blocks(s: CardScreen, on: CardActions, add: (...items: JsonML[]) => void) {
  const index = new Map(s.frame.controls.map((control, i) => [control.id, i]))
  let actions: JsonML[] = []
  const flush = () => {
    if (actions.length) add(row(...actions))
    actions = []
  }
  for (const block of s.frame.blocks) {
    if (block.kind !== 'control' || block.input) flush()
    if (block.kind === 'text') {
      if (block.tone === 'rule') add(['div', { style: `border-top:1px solid ${edge};margin:8px 0` }])
      else {
        const prefix =
          block.tone === 'success'
            ? '✓  '
            : block.tone === 'warning' || block.tone === 'error'
              ? '!  '
              : ''
        add(['div', { style: tones[block.tone] ?? '' }, prefix + block.text])
      }
    } else if (block.kind === 'chart') {
      if (s.mode === 'compact')
        add([
          'div',
          { style: `font:13px ${mono};color:${muted};white-space:pre` },
          block.lines.join('\n'),
        ])
      // Leave room for the header and composer in a short bottom dock.
      else
        add([
          'div',
          {
            style: `margin:8px 0;padding-top:max(90px, min(39.6%, ${s.mode === 'wide' ? 420 : 300}px, calc(100vh - 420px)));background:url("${svgDataUrl(block.svg)}") center / contain no-repeat`,
          },
        ])
    } else if (block.kind === 'image') {
      add([
        'div',
        {
          style: `padding-top:150px;background:url("${block.url}") left top / contain no-repeat;color:${muted};font-size:14px`,
        },
        block.alt,
      ])
    } else if (block.kind === 'table' && block.rows.length) {
      const columns = Object.keys(block.rows[0])
      const cell = (value: unknown, head: boolean): JsonML => [
        'td',
        {
          style: `padding:6px 14px 6px 10px;border-bottom:1px solid #2a2a2a;font:${head ? 600 : 400} 14px ${mono};${head ? `color:${muted};background:#252525` : 'background:#181818'}`,
        },
        String(value ?? ''),
      ]
      add([
        'table',
        { style: 'border-collapse:collapse;margin:8px 0' },
        ['tr', {}, ...columns.map((c) => cell(c, true))],
        ...block.rows.map((r): JsonML => ['tr', {}, ...columns.map((c) => cell(r[c], false))]),
      ])
    } else if (block.kind === 'control') {
      const i = index.get(block.id)
      const control = i === undefined ? undefined : s.frame.controls[i]
      if (!control) continue
      const focused = i === s.focus
      if (!control.field) {
        actions.push(button(chip(block.label, focused, block.selected), () => on.control(control)))
        continue
      }
      add(field(s, control, focused, on))
    }
  }
  flush()
}

function field(s: CardScreen, control: Control, focused: boolean, on: CardActions): JsonML {
  const f = control.field!
  const name: JsonML = [
    'span',
    { style: `color:${focused ? white : muted};font:500 13px ${mono};padding-right:10px` },
    (focused ? '› ' : '') + control.id,
  ]
  if (f.slider) {
    const value = Number((Array.isArray(f.value) ? f.value[0] : f.value) ?? f.slider.min)
    const step = (delta: number) => () => on.control(control, value + delta * f.slider!.step)
    return row(
      name,
      button(chip('−', false), step(-1)),
      ['span', { style: `font:500 15px ${mono}` }, f.display],
      button(chip('+', false), step(1)),
    )
  }
  const choices = f.choices ?? []
  if (choices.length && choices.length <= 12)
    return row(
      name,
      ...choices.map((choice, k) =>
        button(chip(choice.label, focused && k === s.choice, choice.selected), () =>
          on.control(control, choice.value),
        ),
      ),
    )
  const editing = s.editing === control.id
  const value = editing ? s.input.slice(0, s.cursor) + '│' + s.input.slice(s.cursor) : f.display
  return row(
    name,
    ['span', { style: `font:15px ${mono};color:${editing ? white : '#dedede'}` }, value || '—'],
    editing ? '' : button(chip('Edit', focused), () => on.edit(control)),
  )
}

function composer(s: CardScreen): JsonML {
  const placeholder = s.active
    ? s.editing
      ? 'Enter ' + s.editing
      : 'Ask for a UI or type / to browse'
    : 'Click a button, or click the page to type'
  const text = s.input && !s.editing ? s.input.slice(0, s.cursor) + '│' + s.input.slice(s.cursor) : ''
  return [
    'div',
    {
      style: `margin-top:12px;background:#1c1c1c;border:1px solid ${s.active ? '#a6a6a6' : '#505050'};border-radius:10px;padding:13px 16px;font:16px ${mono};color:${text ? white : muted};white-space:pre-wrap`,
    },
    '›  ' + (text || (s.active && !s.editing ? '│' : '') + placeholder),
  ]
}

import { svgDataUrl } from './charts'
import { formattable, type JsonML } from './formatters'
import type { Control } from './layout'
import { glyph, keyboardHint, listStart, spacer, type Screen, type ScreenItem } from './screen'

// The clickable version of the screen, drawn to match the picture. Chrome draws
// custom formatter output as real DOM, and a nested object with a body is a
// disclosure that runs page code when clicked. Each button is one of those.
// DevTools removes width, display, vertical-align, box-shadow and outline from
// these styles, so sizes come from padding on empty spacer elements. Generated
// text always stays a leaf string.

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
  /** The widest the card may be, in CSS pixels. */
  maxWidth: number
}

const white = '#f7f7f6',
  muted = '#afafaf',
  ink = '#101010',
  edge = '#353535'
const mono = 'ui-monospace,Consolas,Liberation Mono,monospace'
const sans = 'system-ui,sans-serif'
const tones: Record<string, string> = {
  heading: `font:600 23px ${sans};padding:4px 0 2px`,
  metric: `font:600 23px ${sans}`,
  subheading: `font:600 16px ${sans};padding-top:6px`,
  muted: `color:${muted};font-size:14px`,
  code: `font:14px ${mono};white-space:pre-wrap`,
  success: 'font-weight:550',
  warning: 'font-weight:550',
  error: 'font-weight:550',
  accent: 'font-weight:550',
  tag: 'font-weight:550',
}
const svg = (w: number, h: number, body: string) =>
  `url("${svgDataUrl(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`)}")`
const logo = svg(
  29,
  26,
  `<rect width="29" height="26" rx="6" fill="${white}"/><path d="M6 7l6 6-6 6M15 18H22" fill="none" stroke="${ink}" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/>`,
)
const pointer = svg(
  20,
  26,
  `<path d="M2 2l11 25 3.5-10.5 10.5-3.5z" transform="scale(.8) translate(2 1)" fill="none" stroke="${white}" stroke-width="2" stroke-linejoin="round"/>`,
)
// An empty block of a given width. Tables and DevTools' inline-flex widgets
// shrink to their content, so this sets the smallest width they can take.
const strut = (width: number): JsonML => [
  'div',
  { style: `padding-left:${Math.round(width)}px;line-height:0;font-size:0` },
]
// Put the next line on the same row, right-aligned.
const right = (height: number, style: string, ...children: (string | JsonML)[]): JsonML => [
  'div',
  { style: `${style};text-align:right;margin-top:-${height}px;line-height:${height}px` },
  ...children,
]
const keyBadge = (key: string | undefined, on: boolean): JsonML | string =>
  key
    ? [
        'span',
        {
          style: `background:${on ? '#d4d4d4' : '#2c2c2c'};color:${on ? ink : white};border-radius:4px;padding:1px 5px;margin-right:9px;font:600 12px ${mono}`,
        },
        key,
      ]
    : ''

// DevTools draws a disclosure triangle before each clickable object, and it
// always paints on top. Buttons are pulled left so it lands in their padding
// as a small marker. A click anywhere on the button still opens it.
const cover = 'margin-left:-17px'
const blockCover = 'margin:-18px 10px 10px -13px'
function chip(label: string, on: boolean, selected = false, key?: string, size = 14): JsonML {
  const colors = on
    ? `background:${white};color:${ink};border:1px solid ${white}`
    : `background:#1c1c1c;color:${white};border:1px solid ${selected ? '#999999' : edge}`
  return [
    'span',
    {
      style: `${colors};border-radius:8px;padding:7px 14px 7px 23px;font:550 ${size}px ${sans};white-space:nowrap;${cover}`,
    },
    keyBadge(key, on),
    (selected ? '✓  ' : '') + label,
  ]
}
const button = (header: JsonML, run: () => void): JsonML => [
  'object',
  { object: formattable(header, run) },
]
const row = (...children: (string | JsonML)[]): JsonML => [
  'div',
  { style: 'line-height:48px;padding:1px 0' },
  ...children.flatMap((child) => [child, ' ']),
]
type Add = (...items: JsonML[]) => void

export function card(s: CardScreen, on: CardActions): object {
  const wide = s.landscape && s.mode !== 'compact'
  const width = Math.round(Math.max(360, s.maxWidth))
  const panel: JsonML = [
    'div',
    {
      // DevTools drops width and max-width. A percentage margin caps the width.
      style: `background:${ink};color:${white};border:1px solid ${edge};border-radius:14px;padding:16px 20px 16px;margin-right:max(0px, calc(100% - ${width}px));font:15px ${sans};line-height:1.45`,
    },
  ]
  const side: JsonML[] = []
  const main: JsonML[] = []
  const toSide: Add = (...items) => side.push(...items)
  const toMain: Add = (...items) => main.push(...items)
  const label = s.frame.streaming
    ? 'Streaming…'
    : s.frame.loading
      ? 'Working…'
      : s.active
        ? 'Keyboard on'
        : 'DevTools'
  toSide([
    'div',
    { style: `border-bottom:1px solid ${edge};padding-bottom:12px;margin-bottom:14px;line-height:28px` },
    [
      'span',
      { style: `background:${logo} center / 29px 26px no-repeat;padding:0 14.5px;margin-right:12px` },
      '',
    ],
    ['span', { style: `font:620 18px ${sans}` }, 'OpenUI Console'],
    right(28, `color:${muted};font:500 13px ${mono}`, label),
  ])
  if (s.title)
    toSide(['div', { style: `font:560 23px ${sans};padding-bottom:10px;line-height:1.3` }, s.title])
  else if (s.prompt) {
    if (s.previousPrompt && s.previousPrompt !== s.prompt)
      toSide(['div', { style: `color:${muted};font-size:13px` }, '↳  ' + s.previousPrompt])
    toSide([
      'div',
      { style: 'padding-bottom:10px;font-size:16px' },
      ['span', { style: `color:${muted};font:600 12px ${mono};padding-right:12px` }, 'YOU'],
      s.prompt,
    ])
  }
  // A short, wide dock shows the conversation on the left and the result on
  // the right, like the picture. Otherwise everything is one column.
  const sideWidth = 440
  const mainWidth = wide ? width - sideWidth - 130 : width - 42
  const content = wide ? toMain : toSide
  if (s.items) items(s, on, content, mainWidth)
  else blocks(s, on, content, wide, mainWidth)
  for (const line of s.status ? [s.status] : [])
    toSide(['div', { style: 'color:#dedede;padding-top:8px' }, line])
  // Navigation that the keyboard reaches with slash commands.
  const nav: JsonML[] = []
  const command = (name: Parameters<CardActions['command']>[0], text: string) =>
    nav.push(button(chip(text, false, false, undefined, 13), () => on.command(name)))
  if (s.frame.streaming || s.frame.loading) command('stop', 'Stop')
  else {
    if (!s.home) command('templates', 'Templates')
    if (s.hasHistory) command('history', 'History')
    if (s.hasSource && !s.sourceView) command('source', 'Source')
  }
  if (nav.length) toSide(row(...nav))
  toSide(composer(s))
  toSide(['div', { style: `color:${muted};font:13px ${mono};padding-top:10px` }, keyboardHint(s)])
  if (!wide) panel.push(...side)
  else
    panel.push([
      'table',
      { style: 'border-collapse:collapse' },
      [
        'tr',
        {},
        ['td', { style: 'padding:0 36px 0 0' }, strut(sideWidth), ...side],
        ['td', { style: `padding:0 0 0 30px;border-left:1px solid ${edge}` }, ...main],
      ],
    ])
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

function items(s: CardScreen, on: CardActions, add: Add, width: number) {
  const list = s.items!
  if (!list.length) {
    if (s.input.startsWith('/'))
      add(['div', { style: `color:${muted}` }, 'No matches. Try another component name.'])
    return
  }
  if (list[0].glyph) {
    // Template tiles. Inline, so they wrap to one per line in a narrow column.
    const tile = Math.floor(Math.min(s.landscape ? 520 : 290, (width - 46) / 2))
    const tiles = list.map((item, i) => {
      const focused = s.focus === i
      const fg = focused ? ink : white
      const icon = svg(40, 32, `<g transform="translate(1 1)">${glyph(item.glyph, fg)}</g>`)
      const key = s.hints?.['i:' + i] ?? String(i + 1)
      const look = `background:${focused ? white : '#1a1a1a'} ${icon} ${s.landscape ? '18px center' : '16px 16px'} / 40px 32px no-repeat;color:${fg};border:1px solid ${focused ? white : edge};border-radius:10px;white-space:nowrap;${blockCover}`
      const number = s.hints?.['i:' + i]
        ? keyBadge(key, focused)
        : ([
            'span',
            { style: `color:${focused ? '#555' : '#898989'};font:500 13px ${mono}` },
            key,
          ] as JsonML)
      const header: JsonML = s.landscape
        ? [
            'div',
            { style: `${look};padding:0 18px 0 76px;font:550 18px ${sans};line-height:64px` },
            strut(tile - 96),
            item.label,
            right(64, '', number),
          ]
        : [
            'div',
            { style: `${look};padding:14px 16px 12px;font:550 16px ${sans}` },
            strut(tile - 34),
            right(0, '', number),
            ['div', { style: 'padding-top:40px' }, item.label],
          ]
      return button(header, () => on.item(item, i))
    })
    add(['div', { style: 'padding:14px 0 0 13px;line-height:0' }, ...tiles.flatMap((t) => [t, ' '])])
    return
  }
  const start = listStart(s.focus, list.length)
  const table: JsonML = ['table', { style: 'border-collapse:separate;border-spacing:0 5px' }]
  list.slice(start, start + 8).forEach((item, i) => {
    const focused = s.focus === start + i
    table.push([
      'tr',
      {},
      [
        'td',
        { style: 'padding:0 0 0 13px' },
        button(
          [
            'span',
            {
              style: `background:${focused ? white : '#191919'};color:${focused ? ink : white};border:1px solid ${focused ? white : '#2a2a2a'};border-radius:7px;padding:7px 13px 7px 23px;font:500 15px ${sans};white-space:nowrap;${cover}`,
            },
            keyBadge(s.hints?.['i:' + (start + i)], focused),
            item.label,
          ],
          () => on.item(item, start + i),
        ),
      ],
      ['td', { style: `color:${muted};font:13px ${mono};padding:0 0 0 18px` }, item.detail ?? ''],
    ])
  })
  add(table)
  if (list.length > 8)
    add(['div', { style: `color:${muted};font:13px ${mono}` }, `${list.length} matches · ↑ ↓ for more`])
}

function blocks(s: CardScreen, on: CardActions, add: Add, wide: boolean, width: number) {
  const index = new Map(s.frame.controls.map((control, i) => [control.id, i]))
  // Each part is built for a column width, with a rough height estimate so a
  // short, wide dock can flow the result into two columns like the picture.
  type Part = {
    kind: string
    height: (w: number) => number
    make: (w: number, column?: boolean) => JsonML
  }
  const parts: Part[] = []
  const put = (
    kind: string,
    height: number | ((w: number) => number),
    make: JsonML | ((w: number, column?: boolean) => JsonML),
  ) =>
    parts.push({
      kind,
      height: typeof height === 'number' ? () => height : height,
      make: typeof make === 'function' ? make : () => make,
    })
  let actions: JsonML[] = []
  const flush = () => {
    if (actions.length) {
      const items = actions
      put('control', 52, row(...items))
    }
    actions = []
  }
  for (const block of s.frame.blocks) {
    if (block.kind !== 'control' || block.input) flush()
    if (block.kind === 'text') {
      if (block.tone === 'rule')
        put('text', 17, ['div', { style: `border-top:1px solid ${edge};margin:8px 0` }])
      else {
        const prefix =
          block.tone === 'success'
            ? '✓  '
            : block.tone === 'warning' || block.tone === 'error'
              ? '!  '
              : ''
        const size = block.tone === 'heading' || block.tone === 'metric' ? 36 : 23
        const gap = block.gap ? 10 : 0
        put('text', (w) => gap + size * Math.ceil((block.text.length * 8.5) / Math.max(200, w)), [
          'div',
          { style: (tones[block.tone] ?? '') + (gap ? `;padding-top:${gap}px` : '') },
          prefix + block.text,
        ])
      }
    } else if (block.kind === 'chart') {
      if (s.mode === 'compact')
        put('chart', block.lines.length * 18, [
          'div',
          { style: `font:13px ${mono};color:${muted};white-space:pre` },
          block.lines.join('\n'),
        ])
      else {
        // Fit the chart to its column and leave room for the rest of the
        // screen in the visible height. DevTools reports neither to the page.
        const cap = wide ? 'calc(100vh - 190px)' : 'calc(100vh - 430px)'
        put(
          'chart',
          (w) => Math.min(w * 0.4, wide ? 300 : 360) + 16,
          (w, column) => [
            'div',
            {
              style: `margin:8px 0;padding-top:max(110px, min(${Math.round(w * 0.4)}px, ${cap}));background:url("${svgDataUrl(block.svg)}") center / contain no-repeat`,
            },
            column ? strut(w) : '',
          ],
        )
      }
    } else if (block.kind === 'image') {
      put('image', 176, [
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
          style: `padding:7px 16px 7px 11px;border-bottom:1px solid #2a2a2a;font:${head ? 600 : 400} 14px ${mono};white-space:nowrap;${head ? `color:${muted};background:#252525` : 'background:#181818'}`,
        },
        String(value ?? ''),
      ]
      put('table', 34 * (block.rows.length + 1) + 16, [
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
        actions.push(
          button(chip(block.label, focused, block.selected, s.hints?.['c:' + control.id]), () =>
            on.control(control),
          ),
        )
        continue
      }
      put('control', 52, field(s, control, focused, on))
    }
  }
  flush()
  const half = Math.floor((width - 30) / 2)
  // Leading text stays above both columns. A single chart leads the first.
  const lead = parts.findIndex((p) => p.kind !== 'text')
  const head = lead < 0 ? parts : parts.slice(0, lead)
  const body = lead < 0 ? [] : parts.slice(lead)
  const charts = body.filter((p) => p.kind === 'chart')
  if (charts.length === 1) body.sort((a, b) => Number(b.kind === 'chart') - Number(a.kind === 'chart'))
  const total = body.reduce((sum, p) => sum + p.height(half), 0)
  if (!wide || body.length < 2 || total < 260) {
    for (const p of parts) add(p.make(width))
    return
  }
  for (const p of head) add(p.make(width))
  const first: JsonML[] = [],
    second: JsonML[] = []
  let height = 0
  for (const p of body) {
    const h = p.height(half)
    ;(height + h / 2 <= total / 2 || !first.length ? first : second).push(p.make(half, true))
    height += h
  }
  add([
    'table',
    { style: 'border-collapse:collapse' },
    [
      'tr',
      {},
      ['td', { style: 'padding:0 30px 0 0' }, strut(half), ...first],
      ['td', { style: 'padding:0' }, strut(half), ...second],
    ],
  ])
}

function field(s: CardScreen, control: Control, focused: boolean, on: CardActions): JsonML {
  const f = control.field!
  const name: JsonML = [
    'span',
    {
      style: `color:${focused ? white : muted};font:${focused ? 600 : 500} 13px ${mono};padding-right:12px`,
    },
    (focused ? '› ' : '') + control.id,
  ]
  const key = s.hints?.['c:' + control.id]
  if (f.slider) {
    const value = Number((Array.isArray(f.value) ? f.value[0] : f.value) ?? f.slider.min)
    const step = (delta: number) => () => on.control(control, value + delta * f.slider!.step)
    return row(
      keyBadge(key, false),
      name,
      button(chip('−', false), step(-1)),
      ['span', { style: `font:600 15px ${mono};padding:0 4px` }, String(value)],
      button(chip('+', false), step(1)),
      [
        'span',
        { style: `color:${muted};font:13px ${mono}` },
        `${f.slider.min}–${f.slider.max}${focused ? '   ← →' : ''}`,
      ],
    )
  }
  const choices = f.choices ?? []
  if (choices.length && choices.length <= 12)
    return row(
      name,
      ...choices.map((choice, k) =>
        button(
          chip(
            choice.label,
            focused && k === s.choice,
            choice.selected,
            s.hints?.['o:' + control.id + ':' + k],
          ),
          () => on.control(control, choice.value),
        ),
      ),
    )
  const editing = s.editing === control.id
  const value = editing ? s.input.slice(0, s.cursor) + '│' + s.input.slice(s.cursor) : f.display
  return row(
    name,
    ['span', { style: `font:15px ${mono};color:${editing ? white : '#dedede'}` }, value || '—'],
    editing ? '' : button(chip('Edit', focused, false, key), () => on.edit(control)),
  )
}

function composer(s: CardScreen): JsonML {
  if (!s.active)
    // No input box while keys go elsewhere. It would look typeable.
    return [
      'div',
      { style: 'margin-top:14px' },
      [
        'div',
        {
          style: `background:${pointer} left center / 20px 26px no-repeat;padding-left:34px;font:560 18px ${sans};line-height:30px`,
        },
        s.input ? 'Click the page to keep typing' : 'Click the page to start typing',
      ],
      s.input
        ? ['div', { style: `color:${muted};font:14px ${mono};padding-left:34px` }, '›  ' + s.input]
        : '',
    ]
  const placeholder = s.editing ? 'Enter ' + s.editing : 'Ask for a UI or type / to browse'
  const text = s.input && !s.editing ? s.input.slice(0, s.cursor) + '│' + s.input.slice(s.cursor) : ''
  return [
    'div',
    {
      style: `margin-top:14px;background:#1c1c1c;border:1px solid #a6a6a6;border-radius:10px;padding:0 12px 0 18px;font:16px ${mono};line-height:58px;color:${text ? white : muted};white-space:pre`,
    },
    '›  ' + (text || (s.editing ? '' : '│') + placeholder),
    right(58, '', [
      'span',
      {
        style: `background:${white};color:${ink};border-radius:8px;padding:6px 11px;font:700 17px ${sans}`,
      },
      '↑',
    ]),
  ]
}

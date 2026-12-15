import { chartSize, svgDataUrl } from './charts'
import { formattable, type JsonML } from './formatters'
import {
  calloutMark,
  type Block,
  type CalloutVariant,
  type ChipVariant,
  type Control,
  type ControlLook,
  type Frame,
  type Run,
  type Tone,
} from './layout'
import { caption, choiceMark, type Choice } from './fields'
import {
  clip,
  glyph,
  keyboardHint,
  listRows,
  listStart,
  spacerAbove,
  type Screen,
  type ScreenItem,
} from './screen'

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
  command(name: 'back' | 'templates' | 'history' | 'source' | 'stop' | 'previous' | 'next'): void
}
export interface CardScreen extends Screen {
  items?: (ScreenItem & { prompt: string })[]
  hasHistory: boolean
  /** A previous screen to go back to. */
  canGoBack?: boolean
  hasSource: boolean
  home: boolean
  /** The widest the card may be, in CSS pixels. */
  maxWidth: number
  /** A guess at the Console's visible height. A taller answer gets pages. */
  height?: number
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
  strong: `font:600 16px ${sans}`,
  muted: `color:${muted};font-size:14px`,
  code: `font:14px ${mono};white-space:pre-wrap`,
  // Monochrome, so the mark, the weight and a left edge tell the variants apart.
  success: 'font-weight:550',
  warning: `font-weight:600;border-left:2px solid ${muted};padding-left:8px`,
  error: `font-weight:700;border-left:3px solid ${white};padding-left:8px`,
  accent: 'font-weight:550',
  tag: 'font-weight:550',
  large: `font:400 21px ${sans}`,
  url: `color:${muted};font:13px ${mono}`,
}
const marks: Record<string, string> = { success: '✓  ', warning: '!  ', error: '✕  ' }
/** Line height and average character width of a text tone, for height estimates. */
function metrics(tone: Tone): [number, number] {
  if (tone === 'heading' || tone === 'metric') return [34, 13]
  if (tone === 'large') return [31, 11]
  if (tone === 'subheading') return [29, 8.2]
  if (tone === 'strong') return [24, 8.2]
  if (tone === 'muted' || tone === 'url') return [21, 7.6]
  return [22, 8.2]
}
const calloutEdge: Record<CalloutVariant, string> = {
  error: white,
  warning: '#c8c8c8',
  success: '#9a9a9a',
  info: '#707070',
  neutral: '#4a4a4a',
}
// A frame for code and notes. DevTools keeps backgrounds, borders and padding.
const framed = `background:#181818;border:1px solid #2a2a2a;border-radius:8px;padding:10px 14px;margin:8px 0`
const svg = (w: number, h: number, body: string) =>
  `url("${svgDataUrl(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`)}")`
const logo = svg(
  29,
  26,
  `<rect width="29" height="26" rx="6" fill="${white}"/><path d="M6 7l6 6-6 6M15 18H22" fill="none" stroke="${ink}" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/>`,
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
/**
 * A tile's ▸ lands 13 to 27px from its left and 8 to 22px from its top. A
 * patch in the tile's colour covers it, on a line of no height moved to the
 * ▸ by its margins. DevTools makes a nested object a flex box, so the patch's
 * own margins cancel its size.
 */
const tileCover = (background: string, contentLeft: number, top: number): JsonML => [
  'div',
  { style: `line-height:0;font-size:0;margin:${9 - top}px 0 ${top - 9}px` },
  hideTriangle(
    background,
    `font-size:0;line-height:0;padding:0 0 15px 14px;margin:0 ${contentLeft - 27}px -15px ${13 - contentLeft}px`,
  ),
]
// A destructive button's red, on the dark card and on the white focus fill.
const red = '#ff7b72',
  darkRed = '#b42318'
function chip(
  label: string,
  on: boolean,
  selected = false,
  key?: string,
  size = 14,
  mark = selected ? '✓  ' : '',
  look: ControlLook = {},
): JsonML {
  // Variants change only colour, border and weight. Focus keeps the white fill.
  let border = on ? white : selected ? '#999999' : edge
  let color = on ? ink : white
  let weight = 550
  if (look.variant === 'primary') {
    if (!on) border = '#e4e4e4'
    weight = 700
  } else if (look.variant === 'tertiary' && !on && !selected) border = '#1c1c1c'
  if (look.destructive) color = border = on ? darkRed : red
  const colors = `background:${on ? white : '#1c1c1c'};color:${color};border:1px solid ${border}`
  return [
    'span',
    {
      style: `${colors};border-radius:8px;padding:7px 14px 7px 23px;font:${weight} ${size}px ${sans};white-space:nowrap;${cover}`,
    },
    hideTriangle(on ? white : '#1c1c1c'),
    keyBadge(key, on),
    mark + (look.icon ? look.icon + '  ' : '') + label,
  ]
}
/** A choice that cannot be picked: greyed, and not a disclosure, so not clickable. */
const unavailable = (label: string): JsonML => [
  'span',
  {
    style: `background:#161616;color:#6a6a6a;border:1px solid #262626;border-radius:8px;padding:7px 14px;font:550 14px ${sans};white-space:nowrap`,
  },
  label,
]
const markOf = (choice: Choice) => {
  const mark = choiceMark(choice)
  return mark ? mark + '  ' : ''
}
/** Muted lines under a field: its hint, or the rest of a multi-line value. */
const under = (text: string, style = `color:${muted};font-size:14px`): JsonML => [
  'div',
  { style: `${style};line-height:21px;white-space:pre-wrap;margin:-6px 0 8px` },
  text,
]
/**
 * DevTools marks every clickable object with a disclosure triangle and
 * positions it, so it paints over the button. A nested object is positioned
 * too and paints later, so a small one in the button's colour covers it. It
 * takes no room: its margins cancel its width.
 */
function hideTriangle(
  background: string,
  style = 'padding:9px 0 5px 14px;margin:0 7px 0 -21px',
): JsonML {
  return [
    'object',
    {
      object: formattable([
        'span',
        { style: `background:${background};font-size:14px;line-height:14px;${style}` },
        '\u200b',
      ]),
    },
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

type TextBlock = Extract<Block, { kind: 'text' }>
const localImage = /^data:image\/(?:png|jpeg|webp|gif);base64,[a-z0-9+/]+=*$/i
// A tag: an outline, or a filled chip for danger. The variant's mark leads its text.
const chipLook = (variant: ChipVariant) =>
  `${variant === 'danger' ? `background:${white};color:${ink};border:1px solid ${white}` : `border:1px solid ${variant === 'neutral' ? '#5c5c5c' : '#a0a0a0'}`};border-radius:6px;padding:1px 8px;font:550 13px ${sans};white-space:nowrap`
/** An image fitted into its own box, with its caption under it rather than over it. */
const picture = (url: string, alt: string, tall: number): JsonML => [
  'div',
  { style: `color:${muted};font-size:14px` },
  [
    'div',
    {
      style: `padding-top:${tall}px;margin-bottom:4px;background:url("${url}") left top / contain no-repeat`,
    },
  ],
  alt,
]
/** One styled stretch of a line. */
function run(r: Run, i: number): JsonML {
  const space = i ? 'margin-left:8px;' : ''
  if (r.image && localImage.test(r.image))
    return [
      'span',
      {
        style: `${space}background:url("${r.image}") center / cover no-repeat;border-radius:4px;padding:0 11px;margin-right:2px`,
      },
      '',
    ]
  let style = space + (r.tone ? (tones[r.tone] ?? '') : '')
  if (r.strike) style += ';text-decoration:line-through'
  if (r.number) style += ';font-variant-numeric:tabular-nums'
  if (r.chip) style += ';' + chipLook(r.chip)
  return ['span', { style }, r.image ? '▣' : r.text]
}
/** A text block: its runs, and an aside on the right of the same row. */
function textNode(block: TextBlock, prefix: string, style: string, w: number): JsonML {
  const runs = block.runs?.length ? block.runs : undefined
  const left: (string | JsonML)[] = runs
    ? [...(prefix ? [prefix] : []), ...runs.map(run)]
    : [prefix + block.text]
  const look = style + (runs?.some((r) => r.chip) ? ';line-height:28px' : '')
  if (!block.aside) return ['div', { style: look }, ...left]
  // Two cells, the value right-aligned. A table shrinks to fit, so a strut widens it.
  const side = Math.min(w / 2, block.aside.text.length * 8.6 + 6)
  return [
    'div',
    { style: look },
    [
      'table',
      { style: 'border-collapse:collapse' },
      [
        'tr',
        {},
        ['td', { style: 'padding:0' }, strut(Math.max(0, w - side - 16)), ...left],
        [
          'td',
          {
            style: `padding:0 0 0 16px;text-align:right;white-space:${side >= w / 2 ? 'normal' : 'nowrap'}`,
          },
          run(block.aside, 0),
        ],
      ],
    ],
  ]
}
/** About how tall a text block is in a width. */
function textHeight(block: TextBlock, w: number) {
  const big = block.tone === 'heading' || block.tone === 'metric'
  const chips = block.runs?.some((r) => r.chip)
  // A heading is 23px type on 1.45 lines with 6px of padding.
  const pad = block.tone === 'heading' && !chips ? 6 : 0
  const line = chips
    ? 28
    : big
      ? 33.4
      : block.tone === 'subheading'
        ? 29
        : block.tone === 'strong'
          ? 24
          : block.tone === 'muted'
            ? 21
            : 22
  const char = big ? 13 : block.tone === 'muted' ? 7.4 : 8.2
  return Math.round(pad + line * Math.max(1, Math.ceil((block.text.length * char) / Math.max(120, w))))
}

export function card(s: CardScreen, on: CardActions): { view: object } & Paging {
  const wide = s.landscape && s.mode !== 'compact'
  const width = Math.round(Math.max(360, s.maxWidth))
  const panel: JsonML = [
    'div',
    {
      // DevTools drops width and max-width. A percentage margin caps the width.
      style: `background:${ink};color:${white};border:1px solid ${edge};border-radius:14px;padding:16px 20px 16px;margin-right:max(0px, calc(100% - ${width}px));font:15px ${sans};line-height:1.45`,
    },
  ]
  // The conversation: a header and the request on top, the answer in the
  // middle of a narrow dock, and the composer at the bottom. In a wide dock
  // every line has a fixed height and never wraps, so both heights are known
  // and the answer can sit beside them.
  const top: JsonML[] = [],
    middle: JsonML[] = [],
    bottom: JsonML[] = []
  const main: JsonML[] = []
  let topHeight = 0,
    bottomHeight = 0
  const toSide = (item: JsonML, height = 0) => {
    top.push(item)
    topHeight += height
  }
  const toBottom = (item: JsonML, height = 0) => {
    bottom.push(item)
    bottomHeight += height
  }
  const toMain: Add = (...items) => main.push(...items)
  const one = wide ? ';white-space:nowrap' : ''
  const label = s.frame.streaming
    ? 'Streaming…'
    : s.frame.loading
      ? 'Working…'
      : s.active
        ? 'Keyboard on'
        : 'DevTools'
  toSide(
    [
      'div',
      {
        style: `border-bottom:1px solid ${edge};padding-bottom:12px;margin-bottom:14px;line-height:28px`,
      },
      [
        'span',
        { style: `background:${logo} center / 29px 26px no-repeat;padding:0 14.5px;margin-right:12px` },
        '',
      ],
      ['span', { style: `font:620 18px ${sans}` }, 'OpenUI Console'],
      right(28, `color:${muted};font:500 13px ${mono}`, label),
    ],
    55,
  )
  if (s.title)
    toSide(
      [
        'div',
        { style: `font:560 23px ${sans};padding-bottom:10px;line-height:30px${one}` },
        wide ? clip(s.title, 38) : s.title,
      ],
      40,
    )
  else if (s.prompt) {
    if (s.previousPrompt && s.previousPrompt !== s.prompt)
      toSide(
        [
          'div',
          { style: `color:${muted};font-size:13px;line-height:19px${one}` },
          '↳  ' + (wide ? clip(s.previousPrompt, 64) : s.previousPrompt),
        ],
        19,
      )
    const you: JsonML = [
      'span',
      { style: `color:${muted};font:600 12px ${mono};padding-right:12px` },
      'YOU',
    ]
    const prompt = wide ? split(s.prompt, [50, 56]) : [s.prompt]
    toSide(
      [
        'div',
        { style: 'padding-bottom:10px;font-size:16px;line-height:23px' + one },
        ...prompt.map((line, i): JsonML => ['div', {}, ...(i ? [] : [you]), line]),
      ],
      10 + 23 * prompt.length,
    )
  }
  // A short, wide dock shows the conversation on the left and the result on
  // the right, like the picture. Otherwise everything is one column.
  const sideWidth = 440
  // Panel padding and border, the gap after the conversation and the divider,
  // less a margin because the Console's true width is a guess.
  const mainWidth = wide ? width - 42 - sideWidth - 67 - 16 : width - 42
  if (s.status) {
    const status = wide ? split(s.status, [58, 58]) : [s.status]
    toBottom(
      [
        'div',
        { style: `color:#dedede;padding-top:8px;line-height:22px${one}` },
        ...status.map((line): JsonML => ['div', {}, line]),
      ],
      8 + 22 * status.length,
    )
  }
  // Navigation that the keyboard reaches with slash commands.
  const nav: JsonML[] = []
  const command = (name: Parameters<CardActions['command']>[0], text: string) =>
    nav.push(button(chip(text, false, false, undefined, 13), () => on.command(name)))
  if (s.frame.streaming || s.frame.loading) command('stop', 'Stop')
  else {
    if (s.canGoBack) command('back', '‹ Back')
    if (!s.home) command('templates', 'Templates')
    if (s.hasHistory) command('history', 'History')
    if (s.hasSource && !s.sourceView) command('source', 'Source')
  }
  if (nav.length) {
    const r = row(...nav)
    r[1] = { style: (r[1].style as string) + one }
    toBottom(r, 50)
  }
  // The box is as wide as the conversation column, or the whole card when narrow.
  toBottom(composer(s, wide ? sideWidth : width - 42), 74)
  toBottom(
    [
      'div',
      { style: `color:${muted};font:13px ${mono};padding-top:10px;line-height:19px${one}` },
      keyboardHint(s),
    ],
    29,
  )
  const content = wide ? toMain : (...items: JsonML[]) => middle.push(...items)
  // Leave room for the panel's padding, the Console's own prompt line and,
  // above a card as wide as the Console, the line DevTools gives its source
  // link (about 29px). Only the Console decides, so typing or a status line
  // never re-pages the answer.
  const room = s.height ? s.height - 70 - (wide ? 29 : 0) : Infinity
  let paging: Paging = { page: 0, pages: 1, height: 0 }
  if (s.items) paging.height = items(s, on, content, mainWidth)
  else paging = blocks(s, on, content, wide, mainWidth, room)
  if (s.frame.streaming && !s.frame.blocks.length && !s.items) paging.height += waiting(content)
  if (!wide) panel.push(...top, ...middle, ...bottom)
  // An answer with pages fills the Console's room, so every page is the same
  // height whatever its content measures, and turning one does not move the
  // card in a Console that keeps its bottom in view.
  const sides = topHeight + bottomHeight
  const post = wide && paging.pages > 1 && Number.isFinite(room) ? Math.max(sides, room) : sides
  if (wide) panel.push(...columns(sideWidth, top, topHeight, bottom, bottomHeight, main, post))
  // The whole card: its padding and border, and the taller of its columns.
  const height = 34 + (wide ? Math.max(post, paging.height) : sides + paging.height)
  return { view: formattable(panel), ...paging, height }
}

/**
 * Before a reply's first line: grey bars where a heading and text will be,
 * as the picture draws them, so the answer side is not an empty hole.
 */
function waiting(add: Add): number {
  const bar = (rest: number, tall: number, below: number): JsonML => [
    'div',
    {
      style: `background:#1c1c1c;border-radius:6px;padding-top:${tall}px;margin:0 ${rest}% ${below}px 0;line-height:0;font-size:0`,
    },
  ]
  add([
    'div',
    { style: 'padding-top:8px' },
    bar(55, 26, 16),
    bar(12, 14, 10),
    bar(30, 14, 10),
    bar(45, 14, 16),
  ])
  return 136
}

/** Split text at spaces into lines of at most these many characters, then clip. */
function split(text: string, widths: number[]): string[] {
  const words = text.replace(/\s+/g, ' ').trim().split(' ')
  const lines: string[] = []
  for (const [i, width] of widths.entries()) {
    if (!words.length) break
    if (i === widths.length - 1) {
      lines.push(clip(words.join(' '), width))
      break
    }
    let line = words.shift()!
    while (words.length && line.length + 1 + words[0].length <= width) line += ' ' + words.shift()
    lines.push(clip(line, width))
  }
  return lines.length ? lines : ['']
}

// Starts a column, so two inline columns share a first baseline.
const firstLine: JsonML = [
  'div',
  { style: 'font:1px monospace;line-height:1px;color:transparent' },
  '\u200b',
]
// Invisible words with no height, so an inline column always takes the full
// width it is given rather than shrinking to fit a short answer.
const fill: JsonML = [
  'div',
  { style: 'font:1px monospace;line-height:0;color:transparent' },
  'x '.repeat(1500),
]

// An inline column: one object on a line. Columns on one line share a first
// baseline, so they all start at the top.
const inline = (...children: JsonML[]): JsonML => [
  'object',
  { object: formattable(['div', { style: 'white-space:normal' }, firstLine, ...children]) },
]

/**
 * The conversation beside the answer, without moving either. DevTools removes
 * width, display, float and vertical-align, and table cells are always
 * centred, so a growing answer would drift and push the conversation around.
 *
 * The answer is an inline object on one line with an invisible post exactly as
 * tall as the conversation. Inline boxes line up on their first baseline, so
 * the answer starts at the top and the line is as tall as the taller of the
 * two. The header and the request sit over the top of that line, pulled down
 * by their height, and the composer under its bottom, pulled up by its own.
 * Beside a short answer they meet. Beside a long one the header stays at the
 * top and the composer at the bottom, where DevTools keeps the newest output.
 */
function columns(
  sideWidth: number,
  top: JsonML[],
  topHeight: number,
  bottom: JsonML[],
  bottomHeight: number,
  main: JsonML[],
  /** The least height of the row, at least the conversation's. */
  post = topHeight + bottomHeight,
): JsonML[] {
  const side = `margin-right:calc(100% - ${sideWidth}px)`
  return [
    ['div', { style: `${side};margin-bottom:-${topHeight}px` }, ...top],
    [
      'div',
      {
        style: `white-space:nowrap;margin-left:${sideWidth + 36}px;padding-left:30px;border-left:1px solid ${edge}`,
      },
      inline(['div', { style: `padding-top:${Math.max(0, post - 1)}px` }]),
      inline(fill, ...main),
    ],
    ['div', { style: `${side};margin-top:-${bottomHeight}px` }, ...bottom],
  ]
}

/**
 * Log the card under a full-width spacer. DevTools floats the source link at
 * the top right of each message and squeezes formatter output beside it. The
 * spacer is too wide to share that line, so it drops below the link, and the
 * card that follows it gets the whole column. Like a picture frame, it and the
 * card are as tall as the Console, so the newest card covers earlier ones.
 */
export const cardSpacer = (height: number, consoleHeight?: number) =>
  `${spacerAbove(Math.round(height) + 'px', consoleHeight)};padding-left:99%;line-height:0;font-size:0`

/** Draws a list of templates or matches. Returns about how tall it is. */
function items(s: CardScreen, on: CardActions, add: Add, width: number): number {
  const list = s.items!
  if (!list.length) {
    if (s.input.startsWith('/'))
      add(['div', { style: `color:${muted}` }, 'No matches. Try another component name.'])
    return 22
  }
  if (list[0].glyph) {
    // Template tiles. Inline, so they wrap to one per line in a narrow column.
    const tile = Math.floor(Math.min(s.landscape ? 520 : 290, (width - 46) / 2))
    const tiles = list.map((item, i) => {
      const focused = s.focus === i
      const fg = focused ? ink : white
      const icon = svg(40, 32, `<g transform="translate(1 1)">${glyph(item.glyph, fg)}</g>`)
      const key = s.hints?.['i:' + i] ?? String(i + 1)
      // The glyph sits right of the ▸ DevTools puts in the corner, which a
      // patch in the tile's colour covers.
      const look = `background:${focused ? white : '#1a1a1a'} ${icon} ${s.landscape ? '28px center' : '16px 22px'} / 40px 32px no-repeat;color:${fg};border:1px solid ${focused ? white : edge};border-radius:10px;white-space:nowrap;${blockCover}`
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
            { style: `${look};padding:0 18px 0 84px;font:550 18px ${sans};line-height:64px` },
            strut(tile - 104),
            tileCover(focused ? white : '#1a1a1a', 85, 1),
            item.label,
            right(64, '', number),
          ]
        : [
            'div',
            { style: `${look};padding:14px 16px 12px;font:550 16px ${sans}` },
            strut(tile - 34),
            tileCover(focused ? white : '#1a1a1a', 17, 15),
            right(0, '', number),
            ['div', { style: 'padding-top:46px' }, item.label],
          ]
      return button(header, () => on.item(item, i))
    })
    add(['div', { style: 'padding:14px 0 0 13px;line-height:0' }, ...tiles.flatMap((t) => [t, ' '])])
    // Tiles are about 74px a row, two to a row when there is room.
    const perRow = width >= 2 * tile + 40 ? 2 : 1
    return 14 + Math.ceil(list.length / perRow) * (s.landscape ? 86 : 114)
  }
  const rows = listRows(s.landscape ? s.height : undefined)
  const start = listStart(s.focus, list.length, rows)
  const table: JsonML = ['table', { style: 'border-collapse:separate;border-spacing:0 6px' }]
  list.slice(start, start + rows).forEach((item, i) => {
    const focused = s.focus === start + i
    table.push([
      'tr',
      {},
      [
        'td',
        // Rows as tall as their chips, so neighbours never overlap.
        { style: 'padding:0 0 0 13px;line-height:36px' },
        button(
          [
            'span',
            {
              style: `background:${focused ? white : '#191919'};color:${focused ? ink : white};border:1px solid ${focused ? white : '#2a2a2a'};border-radius:7px;padding:7px 13px 7px 23px;font:500 15px ${sans};white-space:nowrap;${cover}`,
            },
            hideTriangle(focused ? white : '#191919'),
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
  if (list.length > rows)
    add(['div', { style: `color:${muted};font:13px ${mono}` }, `${list.length} matches · ↑ ↓ for more`])
  return Math.min(rows, list.length) * 42 + (list.length > rows ? 20 : 0)
}

/** About how many lines of chips fit in a width. */
function chipLines(labels: string[], width: number, badges = false) {
  let lines = 1,
    used = 0
  for (const label of labels) {
    const w = label.length * 8.6 + 64 + (badges ? 30 : 0)
    if (used && used + w > width) {
      lines++
      used = 0
    }
    used += w
  }
  return lines
}

/** Pages of the answer in a wide dock, for the pager and the keyboard. */
/**
 * The answer alone, as the card draws it, for showing outside DevTools. Its
 * buttons are the card's own and do nothing when clicked outside the Console.
 */
export function preview(frame: Frame, width: number): JsonML {
  const screen: CardScreen = {
    frame,
    active: false,
    prompt: '',
    input: '',
    cursor: 0,
    focus: -1,
    choice: 0,
    status: '',
    previousPrompt: '',
    sourceView: false,
    page: 0,
    mode: 'standard',
    landscape: false,
    hasHistory: false,
    hasSource: false,
    home: false,
    maxWidth: width,
  }
  const parts: JsonML[] = []
  const none = () => {}
  blocks(
    screen,
    { item: none, control: none, edit: none, command: none },
    (...items) => parts.push(...items),
    false,
    width,
  )
  return ['div', { style: `color:${white};font:15px ${sans};line-height:1.45` }, ...parts]
}

export interface Paging {
  page: number
  pages: number
  /** About how tall the answer is, for the spacer above the card. */
  height: number
}

function blocks(
  s: CardScreen,
  on: CardActions,
  add: Add,
  wide: boolean,
  width: number,
  room = Infinity,
): Paging {
  const index = new Map(s.frame.controls.map((control, i) => [control.id, i]))
  // Each part is built for a column width, with a height estimate, so a short
  // dock can flow the answer into two columns and pages that fit the Console.
  type Part = {
    kind: string
    /** A heading stays with what follows it. */
    bind?: boolean
    /** The width it needs to read well, such as a table's natural width. */
    needs?: number
    controls: number[]
    height: (w: number) => number
    make: (w: number, column?: boolean) => JsonML
    /** A chart can give up this much height at this width so what follows fits beside it. */
    spare?: (w: number) => number
    /** Gives up that much more height. A negative amount restores it. */
    shrink?: (by: number) => void
  }
  const parts: Part[] = []
  const put = (
    kind: string,
    height: number | ((w: number) => number),
    make: JsonML | ((w: number, column?: boolean) => JsonML),
    extra: Partial<Part> = {},
  ) =>
    parts.push({
      kind,
      controls: [],
      height: typeof height === 'number' ? () => height : height,
      make: typeof make === 'function' ? make : () => make,
      ...extra,
    })
  let actions: JsonML[] = [],
    labels: string[] = [],
    ids: number[] = []
  const flush = () => {
    if (actions.length) {
      const items = actions,
        words = labels
      // An open accordion item (▾) stays with the content under it.
      put('control', (w) => 50 * chipLines(words, w, !!s.hints), row(...items), {
        controls: ids,
        bind: words.some((w) => w.startsWith('▾')),
      })
    }
    actions = []
    labels = []
    ids = []
  }
  // Cards in a grid, such as a SnippetCardBlock, become one part: a table of
  // bordered cells, as many per row as fit.
  let grid: Block[] = []
  const flushGrid = () => {
    if (!grid.length) return
    const cells: Block[][] = []
    for (const b of grid) (cells[b.cell!.index] ??= []).push(b)
    const list = cells.filter(Boolean)
    const want = Math.max(1, grid[0].cell!.columns)
    const ids = grid.flatMap((b) => (b.kind === 'control' && index.has(b.id) ? [index.get(b.id)!] : []))
    put(
      'grid',
      (w) => cardGrid(list, want, w).height,
      (w) => cardGrid(list, want, w).node,
      {
        controls: ids,
      },
    )
    grid = []
  }
  function cardGrid(cells: Block[][], want: number, w: number) {
    const spacing = 10,
      padX = 14,
      padY = 10
    const n = Math.max(1, Math.min(want, cells.length, Math.floor((w + spacing) / (190 + spacing))))
    const inner = Math.floor((w - (n - 1) * spacing) / n) - 2 * padX - 2
    const rows: JsonML[] = []
    let height = spacing - 8
    for (let r = 0; r < cells.length; r += n) {
      let tallest = 0
      const tds = cells.slice(r, r + n).map((cell): JsonML => {
        const made = cell.map((b, i) => cardCell(b, inner, i === 0))
        tallest = Math.max(
          tallest,
          made.reduce((sum, m) => sum + m.height, 0),
        )
        return [
          'td',
          {
            style: `border:1px solid ${edge};border-radius:10px;padding:${padY}px ${padX}px;background:#151515`,
          },
          strut(inner),
          ...made.map((m) => m.node),
        ]
      })
      rows.push(['tr', {}, ...tds])
      height += tallest + 2 * padY + 2 + spacing
    }
    return {
      height,
      node: [
        'table',
        {
          style: `border-collapse:separate;border-spacing:${spacing}px;margin:-4px -${spacing}px`,
        },
        ...rows,
      ] as JsonML,
    }
  }
  /** One block inside a card of a grid. */
  function cardCell(block: Block, w: number, first: boolean): { node: JsonML; height: number } {
    if (block.kind === 'text') {
      if (block.tone === 'rule')
        return { node: ['div', { style: `border-top:1px solid ${edge};margin:8px 0` }], height: 17 }
      const prefix =
        block.tone === 'success'
          ? '✓  '
          : block.tone === 'warning' || block.tone === 'error'
            ? '!  '
            : ''
      const gap = block.gap && !first ? 10 : 0
      return {
        node: textNode(
          block,
          prefix,
          (tones[block.tone] ?? '') + (gap ? `;padding-top:${gap}px` : ''),
          w,
        ),
        height: gap + textHeight(block, w),
      }
    }
    if (block.kind === 'image') {
      const h = Math.round(Math.min(150, w * 0.6))
      return {
        node: picture(block.url, block.alt, h),
        height: h + 26,
      }
    }
    if (block.kind === 'chart') {
      if (s.mode === 'compact')
        return {
          node: [
            'div',
            { style: `font:13px ${mono};color:${muted};white-space:pre` },
            block.lines.join('\n'),
          ],
          height: block.lines.length * 18,
        }
      const h = Math.round(Math.max(90, w * 0.5))
      return {
        node: [
          'div',
          {
            style: `margin:8px 0;padding-top:${h}px;background:url("${svgDataUrl(block.svg)}") center / contain no-repeat`,
          },
        ],
        height: h + 16,
      }
    }
    if (block.kind === 'table') {
      const lines = block.rows.map((r) =>
        Object.entries(r)
          .map(([k, v]) => k + ' ' + v)
          .join(' · '),
      )
      return {
        node: ['div', { style: tones.muted }, ...lines.map((l): JsonML => ['div', {}, l])],
        height: 21 * lines.length,
      }
    }
    if (block.kind === 'callout') {
      const lines = [calloutMark[block.variant] + '  ' + block.title, ...block.lines].filter((l) =>
        l.trim(),
      )
      return {
        node: ['div', { style: tones.muted }, ...lines.map((l): JsonML => ['div', {}, l])],
        height: 21 * lines.length,
      }
    }
    if (block.kind === 'row') {
      const lines = block.cells.map((c) => c.map((t) => t.text).join('  '))
      return {
        node: ['div', {}, ...lines.map((l): JsonML => ['div', {}, l])],
        height: 22 * lines.length,
      }
    }
    const i = index.get(block.id)
    const control = i === undefined ? undefined : s.frame.controls[i]
    if (!control) return { node: ['div', {}], height: 0 }
    if (control.field) return { node: ['div', { style: tones.muted }, block.label], height: 21 }
    const label = clip(block.label, Math.max(6, Math.floor((w - 60) / 8.6)))
    return {
      node: [
        'div',
        { style: 'line-height:48px;padding:1px 0 1px 6px' },
        button(chip(label, i === s.focus, block.selected, s.hints?.['c:' + control.id]), () =>
          on.control(control),
        ),
      ],
      height: 50,
    }
  }
  for (const block of s.frame.blocks) {
    if (block.cell) {
      if (grid.length && grid[0].cell!.grid !== block.cell.grid) flushGrid()
      flush()
      grid.push(block)
      continue
    }
    flushGrid()
    if (block.kind !== 'control' || block.input) flush()
    if (block.kind === 'text') {
      if (block.tone === 'rule')
        put('text', 17, ['div', { style: `border-top:1px solid ${edge};margin:8px 0` }])
      else if (block.tone === 'code') {
        // Framed, with the language as a label inside. Every line of code is a line.
        const { text, language } = block
        const lines = (code: string, w: number) =>
          code
            .split('\n')
            .reduce((n, l) => n + Math.max(1, Math.ceil((l.length * 8.4) / Math.max(200, w - 32))), 0)
        // In a short dock, code taller than a column goes in pieces, so
        // PgUp and PgDn reach all of it. Only the first names the language.
        const half = Math.floor((width - 30) / 2)
        const pieces: string[] = []
        if (wide && 60 + 20 * lines(text, half) > room) {
          let piece: string[] = [],
            used = 0
          for (const l of text.split('\n')) {
            const h = lines(l, half)
            if (piece.length && 60 + 20 * (used + h) > room - 50) {
              pieces.push(piece.join('\n'))
              piece = []
              used = 0
            }
            piece.push(l)
            used += h
          }
          pieces.push(piece.join('\n'))
        } else pieces.push(text)
        pieces.forEach((code, i) => {
          const label = i ? undefined : language
          put('text', (w) => 40 + (label ? 20 : 0) + 20 * lines(code, w), [
            'div',
            { style: `${framed};font:14px ${mono};line-height:20px;white-space:pre-wrap` },
            ...(label
              ? [
                  [
                    'div',
                    { style: `color:${muted};font:12px ${mono};line-height:16px;padding-bottom:4px` },
                    label,
                  ] as JsonML,
                ]
              : []),
            code,
          ])
        })
      } else {
        const prefix = marks[block.tone] ?? ''
        const [plain, char] = metrics(block.tone)
        // A line with tag chips needs room for their borders.
        const line = block.runs?.some((r) => r.chip) ? 28 : plain
        const gap = block.gap ? 10 : 0
        const last = parts.at(-1)
        put(
          'text',
          (w) => gap + line * Math.ceil(((prefix + block.text).length * char) / Math.max(200, w)),
          (w) =>
            textNode(block, prefix, (tones[block.tone] ?? '') + (gap ? `;padding-top:${gap}px` : ''), w),
          {
            bind:
              block.tone === 'heading' ||
              block.tone === 'subheading' ||
              (block.tone === 'muted' && !!last?.bind),
          },
        )
      }
    } else if (block.kind === 'callout') {
      // A framed note: a left edge and a mark for the variant, the title in
      // bold on its own line and the description under it.
      const { title, lines, variant } = block
      const mark = calloutMark[variant] + '  '
      const rows = (text: string, char: number, w: number) =>
        Math.ceil((text.length * char) / Math.max(160, w - 36))
      put(
        'callout',
        (w) =>
          40 +
          (title ? 22 * rows(mark + title, 8.4, w) : 0) +
          lines.reduce((h, text) => h + 21 * rows(text, 7.6, w), 0),
        [
          'div',
          {
            style: `${framed};background:#1a1a1a;border-left:3px solid ${calloutEdge[variant]}`,
          },
          ...(title
            ? [
                [
                  'div',
                  { style: `font:${variant === 'error' ? 700 : 600} 15px ${sans};line-height:22px` },
                  mark + title,
                ] as JsonML,
              ]
            : []),
          ...lines.map((text, i): JsonML => [
            'div',
            { style: `color:#dedede;font:14px ${sans};line-height:21px` },
            (title || i ? '' : mark) + text,
          ]),
        ],
      )
    } else if (block.kind === 'row') {
      // Short siblings side by side: one table row, a cell each.
      const { cells } = block
      const n = cells.length
      put(
        'row',
        (w) =>
          16 +
          Math.max(
            ...cells.map((cell) =>
              cell.reduce((h, t) => {
                const [line, char] = metrics(t.tone)
                return h + line * Math.ceil((t.text.length * char) / Math.max(80, w / n - 32))
              }, 0),
            ),
          ),
        [
          'table',
          { style: 'border-collapse:collapse;margin:8px 0' },
          [
            'tr',
            {},
            ...cells.map((cell, j): JsonML => [
              'td',
              {
                style: `padding:0 ${j < n - 1 ? 24 : 0}px 0 ${j ? 24 : 0}px${j ? `;border-left:1px solid ${edge}` : ''}`,
              },
              ...cell.map((t): JsonML => [
                'div',
                { style: (tones[t.tone] ?? '').replace(/;?padding-top:\d+px/, '') },
                (marks[t.tone] ?? '') + t.text,
              ]),
            ]),
          ],
        ],
      )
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
        // Each chart has its own proportions (a `height` prop, a radar).
        const size = chartSize(block.svg)
        const ratio = size.height / size.width
        // With a known visible height, the whole chart, its margins, a heading
        // and subtitle above it and the Previous / Next row fit on one page,
        // so its bottom (x labels) is never cut off and its heading stays with it.
        // It takes at most about half the Console, so the table or buttons that
        // stream in after it fit beside it without the chart changing size.
        const fit = Number.isFinite(room)
          ? Math.max(110, Math.min(room - 146, Math.round(room * 0.55)))
          : wide
            ? 256
            : 360
        // Paging can take some of that back, so the headings around it and a
        // sentence after it share its page instead of spilling onto the next.
        let cut = 0
        const full = (w: number) => Math.max(110, Math.min(w * ratio, fit))
        const tall = (w: number) => Math.round(Math.max(110, full(w) - cut))
        const least = (w: number) => Math.round(Math.max(110, Math.min(full(w), 150, full(w) * 0.6)))
        put(
          'chart',
          (w) => tall(w) + 16,
          (w, column) => {
            // Shorter than its proportions: drawn wider, so it fills its column
            // instead of shrinking to the middle of it.
            const h = tall(w)
            const svg =
              Number.isFinite(room) && block.redraw && w * ratio > h * 1.08
                ? (block.redraw(Math.round((w * size.height) / h)) ?? block.svg)
                : block.svg
            return [
              'div',
              {
                style: `margin:8px 0;padding-top:max(110px, min(${Math.round(w * ratio)}px, ${Number.isFinite(room) ? `${h}px, ` : ''}${cap}));background:url("${svgDataUrl(svg)}") center / contain no-repeat`,
              },
              column ? strut(w) : '',
            ]
          },
          {
            // A chart in half a column is too small to read: the answer goes
            // full width and pages instead.
            needs: block.redraw ? width : undefined,
            spare: (w) => Math.max(0, tall(w) - least(w)),
            shrink: (by) => (cut = by < 0 ? 0 : cut + by),
          },
        )
      }
    } else if (block.kind === 'image') {
      put('image', 176, picture(block.url, block.alt, 150))
    } else if (block.kind === 'table' && block.rows.length) {
      const columns = Object.keys(block.rows[0])
      const rows = block.rows
      // Its natural width. Wider than its column, the cells wrap instead.
      const natural = columns.reduce(
        (sum, c) => sum + 27 + 8.5 * Math.max(c.length, ...rows.map((r) => String(r[c] ?? '').length)),
        0,
      )
      // Numbers line up on the right, under a header aligned the same way.
      const numeric = new Set(
        columns.filter(
          (c) =>
            rows.some((r) => typeof r[c] === 'number') &&
            rows.every((r) => r[c] === '' || typeof r[c] === 'number'),
        ),
      )
      const cell = (
        value: unknown,
        head: boolean,
        wrap: boolean,
        right = typeof value === 'number',
      ): JsonML => [
        'td',
        {
          style: `padding:${wrap ? '6px 10px 6px 8px' : '7px 16px 7px 11px'};border-bottom:1px solid #2a2a2a;font:${head ? 600 : 400} ${wrap ? 13 : 14}px ${mono};white-space:${wrap ? 'normal' : 'nowrap'};${head ? `color:${muted};background:#252525` : 'background:#181818'}${right ? ';text-align:right' : ''}`,
        },
        String(value ?? ''),
      ]
      const line = (w: number) => (natural > w ? 30 + 24 * Math.ceil(natural / w) : 34)
      // In a short dock, a table taller than a column goes in pieces, each
      // with its header, so its rows flow into columns and pages. A table
      // wider than half the answer is drawn full width (the answer stacks),
      // so its rows are measured at that width. Each page keeps room for its
      // header row, margins and the Previous / Next row.
      const half = Math.floor((width - 30) / 2)
      const row = line(natural > half ? width : half)
      const per =
        wide && row * (rows.length + 1) + 16 > room
          ? Math.max(3, Math.floor((room - 50 - 16) / row) - 1)
          : rows.length
      for (let start = 0; start < rows.length; start += per) {
        const piece = rows.slice(start, start + per)
        put(
          'table',
          (w) => line(w) * (piece.length + 1) + 16,
          (w) => {
            const wrap = natural > w
            return [
              'table',
              { style: 'border-collapse:collapse;margin:8px 0' },
              ['tr', {}, ...columns.map((c) => cell(c, true, wrap, numeric.has(c)))],
              ...piece.map((r): JsonML => ['tr', {}, ...columns.map((c) => cell(r[c], false, wrap))]),
            ]
          },
          { needs: natural },
        )
      }
    } else if (block.kind === 'control') {
      const i = index.get(block.id)
      const control = i === undefined ? undefined : s.frame.controls[i]
      if (!control) continue
      const focused = i === s.focus
      if (!control.field) {
        const look: ControlLook = {
          variant: block.variant,
          destructive: block.destructive,
          icon: block.icon,
        }
        actions.push(
          button(
            chip(
              block.label,
              focused,
              block.selected,
              s.hints?.['c:' + control.id],
              14,
              block.selected && block.mark ? block.mark + '  ' : undefined,
              look,
            ),
            () => on.control(control),
          ),
        )
        labels.push((block.icon ? block.icon + '  ' : '') + block.label)
        ids.push(i!)
        continue
      }
      const f = control.field
      const choices = f.slider ? [] : (f.choices ?? [])
      const name = caption(f, control.id)
      const words = [name, ...choices.map((c) => markOf(c) + c.label)]
      // Muted lines under the row: the hint, and the rest of a multi-line value.
      const chips = f.slider || (choices.length && choices.length <= 12)
      const hintLines = f.hint && chips ? f.hint.split('\n').length : 0
      const valueLines =
        !choices.length && !f.slider && s.editing !== control.id ? f.display.split('\n').length - 1 : 0
      put(
        'control',
        (w) =>
          (f.slider
            ? 50 * chipLines([name, '−', f.display, '+'], w, !!s.hints)
            : choices.length
              ? 50 * chipLines(words, w, !!s.hints)
              : s.editing === control.id
                ? 64
                : 50) +
          21 * (hintLines + valueLines),
        field(s, control, focused, on),
        { controls: [i!] },
      )
    }
  }
  flushGrid()
  flush()
  if (!wide) {
    for (const p of parts) add(p.make(width))
    return { page: 0, pages: 1, height: parts.reduce((sum, p) => sum + p.height(width), 0) }
  }
  const half = Math.floor((width - 30) / 2)
  const total = parts.reduce((sum, p) => sum + p.height(width), 0)
  // A chart that streams in before the rest of its program takes the column
  // it will have, so it does not shrink when its table arrives.
  const alone =
    parts.filter((p) => p.kind !== 'text').length === 1 &&
    parts.some((p) => p.kind === 'chart') &&
    s.frame.more
  // A little too tall: its charts give up some height before the answer
  // splits into narrow columns, where they would be smaller still.
  const spare = parts.reduce((sum, p) => sum + (p.spare?.(width) ?? 0), 0)
  if (!alone && total > room && total - spare <= room) {
    let over = total - room
    for (const p of parts) {
      const by = Math.min(over, p.spare?.(width) ?? 0)
      if (by > 0) p.shrink!(by)
      over -= by
    }
  }
  const fitted = parts.reduce((sum, p) => sum + p.height(width), 0)
  if (!alone && fitted <= room) {
    for (const p of parts) add(p.make(width))
    return { page: 0, pages: 1, height: fitted }
  }
  // A table wider than half the answer reads badly beside anything, and it
  // cannot shrink in DevTools. Then the answer is one full-width column, the
  // table below what comes before it, and pages hold one column each.
  const stacked = parts.some((p) => (p.needs ?? 0) > half)
  const across = stacked ? width : half
  const perPage = stacked ? 1 : 2
  // Fill a column to the visible height, then the next, in the order written.
  // A heading never ends a column: it moves to the next.
  const flow = (limit: number) => {
    for (const p of parts) p.shrink?.(-1)
    const columns: Part[][] = [[]]
    let used = 0
    for (const part of parts) {
      let h = part.height(across)
      const column = columns.at(-1)!
      // A chart in this column (or this part, if it is one) gives up room first.
      const over = used + h - limit
      const chart =
        over > 0 ? [...column, part].find((p) => p.spare && p.spare(across) >= over) : undefined
      if (chart && used) {
        chart.shrink!(over)
        used = column.reduce((sum, p) => sum + p.height(across), 0)
        h = part.height(across)
      }
      if (used && used + h > limit) {
        const moved: Part[] = []
        while (column.length > 1 && column.at(-1)!.bind) moved.unshift(column.pop()!)
        used = moved.reduce((sum, p) => sum + p.height(across), 0)
        // Unless the heading and what follows would not fit together either.
        if (used + h > limit) {
          column.push(...moved)
          moved.length = used = 0
        }
        columns.push(moved)
      }
      columns.at(-1)!.push(part)
      used += h
    }
    return columns
  }
  let columns = flow(room)
  if (columns.length > perPage) columns = flow(room - 50)
  const pages = Math.ceil(columns.length / perPage)
  const on_ = (c: Part[]) => c.some((p) => p.controls.includes(s.focus))
  const focused = s.focus >= 0 ? columns.findIndex(on_) : -1
  const page = s.frame.streaming
    ? pages - 1
    : focused >= 0
      ? Math.floor(focused / perPage)
      : Math.max(0, Math.min(s.page, pages - 1))
  const shown = columns.slice(page * perPage, page * perPage + perPage)
  if (stacked) for (const p of shown[0] ?? []) add(p.make(width))
  else {
    const make = (c: Part[] = []) => c.map((p) => p.make(half, true))
    add([
      'div',
      { style: `white-space:nowrap;margin-right:calc(100% - ${half}px)` },
      inline(strut(half), ...make(shown[0])),
      inline(['div', { style: 'margin-left:30px' }, strut(half), ...make(shown[1])]),
    ])
  }
  if (pages > 1) {
    const nav: (string | JsonML)[] = []
    if (page > 0)
      nav.push(button(chip('‹ Previous', false, false, undefined, 13), () => on.command('previous')))
    if (page < pages - 1)
      nav.push(button(chip('Next ›', false, false, undefined, 13), () => on.command('next')))
    nav.push([
      'span',
      { style: `color:${muted};font:13px ${mono}` },
      `Page ${page + 1} of ${pages}   PgUp / PgDn`,
    ])
    add(row(...nav))
  }
  const tallest = Math.max(0, ...shown.map((c) => c.reduce((sum, p) => sum + p.height(across), 0)))
  return { page, pages, height: tallest + (pages > 1 ? 50 : 0) }
}

function field(s: CardScreen, control: Control, focused: boolean, on: CardActions): JsonML {
  const f = control.field!
  const name: JsonML = [
    'span',
    {
      style: `color:${focused ? white : muted};font:${focused ? 600 : 500} 13px ${mono};padding-right:12px;white-space:nowrap`,
    },
    (focused ? '› ' : '') + caption(f, control.id),
  ]
  const key = s.hints?.['c:' + control.id]
  // A row, then muted lines for the field's hint under it.
  const withHint = (main: JsonML, ...more: JsonML[]): JsonML =>
    f.hint || more.length ? ['div', {}, main, ...more, ...(f.hint ? [under(f.hint)] : [])] : main
  // The text row: its value already says what a hint would.
  const plain = (main: JsonML, ...more: JsonML[]): JsonML =>
    more.length ? ['div', {}, main, ...more] : main
  if (f.slider) {
    const value = Number((Array.isArray(f.value) ? f.value[0] : f.value) ?? f.slider.min)
    const step = (delta: number) => () => on.control(control, value + delta * f.slider!.step)
    return withHint(
      row(
        keyBadge(key, false),
        name,
        button(chip('−', false), step(-1)),
        // The track, the range and the value, as the picture draws it.
        ['span', { style: `font:15px ${mono};color:#dedede;white-space:pre` }, f.display],
        button(chip('+', false), step(1)),
        ...(focused ? [['span', { style: `color:${muted};font:13px ${mono}` }, '← →'] as JsonML] : []),
      ),
    )
  }
  const choices = f.choices ?? []
  if (choices.length && choices.length <= 12)
    return withHint(
      row(
        name,
        ...choices.map((choice, k) =>
          choice.disabled
            ? unavailable(markOf(choice) + choice.label)
            : button(
                chip(
                  choice.label,
                  focused && k === s.choice,
                  choice.selected,
                  s.hints?.['o:' + control.id + ':' + k],
                  14,
                  markOf(choice),
                ),
                () => on.control(control, choice.value),
              ),
        ),
      ),
    )
  const editing = s.editing === control.id
  if (editing)
    return [
      'div',
      {},
      row(name, [
        'span',
        { style: `font:15px ${mono};color:${white};white-space:pre` },
        s.input.slice(0, s.cursor),
        s.active ? caret : '',
        s.input.slice(s.cursor),
      ]),
      [
        'div',
        { style: `color:${muted};font:13px ${mono};line-height:18px;margin:-10px 0 4px` },
        s.active ? 'Enter saves · Esc cancels' : 'Type on the page, or ask`value` in the Console',
      ],
    ]
  // A TextArea keeps its line breaks: the first line in the row, the rest under it.
  const [first, ...rest] = (f.display || '—').split('\n')
  return plain(
    row(
      name,
      ['span', { style: `font:15px ${mono};color:#dedede` }, first],
      button(chip('Edit', focused, false, key), () => on.edit(control)),
    ),
    ...(rest.length ? [under(rest.join('\n'), `font:15px ${mono};color:#dedede`)] : []),
  )
}

// A text caret that takes no room. A │ character sits mid-cell and looks like a space.
const caret: JsonML = ['span', { style: `border-left:2px solid ${white};margin-right:-2px` }, '']

function composer(s: CardScreen, boxWidth = 440): JsonML {
  // Without the keyboard the box stays, dimmed and without a caret. The page
  // itself says whether typing reaches it.
  const live = s.active
  // Characters that fit between the › and the send button, at 16px monospace.
  const room = Math.max(8, Math.floor((boxWidth - 30 - 52) / 9.7) - 3)
  const placeholder = s.editing
    ? clip('Enter ' + s.editing, room)
    : room >= 32
      ? 'Ask for a UI or type / to browse'
      : room >= 18
        ? 'Ask, or / to browse'
        : 'Ask…'
  // The box never grows. Like the picture, it shows the part around the cursor.
  const fit = Math.min(33, room)
  const start = Math.max(0, s.cursor - fit)
  const shown = s.input.slice(start, start + fit)
  const at = s.cursor - start
  const typed = !!s.input && !s.editing
  const before = typed ? (start ? '…' : '') + shown.slice(0, at) : ''
  const after = typed ? shown.slice(at) + (start + fit < s.input.length ? '…' : '') : placeholder
  return [
    'div',
    {
      style: `margin-top:14px;background:${live ? '#1c1c1c' : '#141414'};border:1px solid ${live ? '#a6a6a6' : '#3a3a3a'};border-radius:10px;padding:0 12px 0 18px;font:16px ${mono};line-height:58px;color:${typed && live ? white : muted};white-space:pre`,
    },
    '›  ' + before,
    live && !s.editing ? caret : '',
    after,
    right(58, '', [
      'span',
      {
        style: `background:${live ? white : '#3a3a3a'};color:${live ? ink : muted};border-radius:8px;padding:6px 11px;font:700 17px ${sans}`,
      },
      '↑',
    ]),
  ]
}

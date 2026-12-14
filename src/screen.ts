import { chartSize, svgDataUrl } from './charts'
import { calloutMark, type Frame } from './layout'
import { choiceMark, type Choice } from './fields'
import type { Mode } from './output'

export interface ScreenItem {
  label: string
  detail?: string
  glyph?: 'line' | 'bars' | 'ring' | 'form' | 'grid' | 'pulse'
}
export interface Screen {
  frame: Frame
  active: boolean
  prompt: string
  input: string
  cursor: number
  focus: number
  choice: number
  editing?: string
  status: string
  items?: ScreenItem[]
  title?: string
  previousPrompt: string
  sourceView: boolean
  page: number
  mode: Mode
  landscape: boolean
  /** Explain how to turn on clickable controls. */
  clickHint?: boolean
  /** Hint keys by target: `i:2` item, `c:id` control, `o:id:1` option. */
  hints?: Record<string, string>
  /** The first digit of a two-digit hint. */
  pendingHint?: string
}

// Everything, including the caret and the chart, is drawn in one coordinate
// system. DevTools scales one background when its message column changes size.
const white = '#f7f7f6',
  muted = '#afafaf',
  ink = '#101010',
  edge = '#353535'
const mono = 'ui-monospace,Consolas,Liberation Mono,monospace'
const escape = (s: string) =>
  s
    .replace(/[\ud800-\udfff]/gu, '�')
    .replace(/[\u0000-\u001f\ufffe\uffff]/g, ' ')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
export const clip = (s: string, n: number) => (s.length <= n ? s : s.slice(0, Math.max(1, n - 1)) + '…')
const rect = (x: number, y: number, w: number, h: number, color: string, r = 0, stroke = 'none') =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${color}" rx="${r}" stroke="${stroke}"/>`
const text = (
  x: number,
  y: number,
  value: string,
  size = 15,
  color = white,
  weight = 400,
  font = 'system-ui',
  align = 'start',
) =>
  `<text x="${x}" y="${y}" fill="${color}" font-family="${font}" font-weight="${weight}" font-size="${size}" text-anchor="${align}" xml:space="preserve">${escape(value)}</text>`
const path = (d: string, color = white, width = 2) =>
  `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linejoin="round" stroke-linecap="round"/>`
export function glyph(name: ScreenItem['glyph'], color: string) {
  switch (name) {
    case 'bars':
      return [11, 21, 15, 28].map((h, i) => rect(i * 9, 30 - h, 6, h, color, 1)).join('')
    case 'line':
      return path('M0 26L8 16L14 20L24 8L30 13L38 3', color, 2.5)
    case 'pulse':
      return path('M0 16H9L14 5L21 28L27 11L30 16H38', color, 2.5)
    case 'ring':
      return `<circle cx="17" cy="16" r="12" stroke="${color}" fill="none" stroke-width="6" stroke-dasharray="44 3 16 3 6 4"/>`
    case 'form':
      return rect(0, 1, 32, 28, 'none', 4, color) + path('M6 8H24M6 15H17M6 22H22', color)
    case 'grid':
      return rect(0, 2, 33, 27, 'none', 3, color) + path('M0 11H33M0 20H33M11 2V29', color, 1)
    default:
      return ''
  }
}
type Row = { height: number; svg: string; focus?: number; chart?: boolean }
// A thin ring around the keyboard focus, on top of the inverted fill.
const ring = (x: number, y: number, w: number, h: number, r: number) =>
  `<rect x="${x - 3.5}" y="${y - 3.5}" width="${w + 7}" height="${h + 7}" rx="${r + 3}" fill="none" stroke="${white}" stroke-width="1.5"/>`
const badge = (x: number, y: number, key: string, on: boolean) =>
  rect(x, y, key.length * 9 + 9, 19, on ? '#d4d4d4' : '#2c2c2c', 4) +
  text(x + 4.5, y + 14, key, 13, on ? ink : white, 600, mono)
/** The first of at most eight visible list items, keeping the focused one in view. */
export const listStart = (focus: number, count: number, rows = 8) =>
  Math.min(Math.max(0, focus - Math.floor(rows / 2) + 1), Math.max(0, count - rows))
/** How many list rows fit beside the conversation in a Console this tall. */
export const listRows = (consoleHeight?: number) =>
  consoleHeight ? Math.max(3, Math.min(8, Math.floor((consoleHeight - 130) / 42))) : 8
/** A choice's mark with its space, or ⊘ for one that cannot be picked. */
const markOf = (c: Choice) => (c.disabled ? '⊘ ' : choiceMark(c) ? choiceMark(c) + ' ' : '')
const width = 512,
  pad = 20,
  inner = width - 2 * pad
function rows(s: Screen) {
  const rows: Row[] = []
  const add = (height: number, svg: string, focus?: number) => rows.push({ height, svg, focus })
  const lines = (
    value: string,
    chars: number,
    size: number,
    color: string,
    font = 'system-ui',
    weight = 400,
  ) => {
    for (const part of value.slice(0, 6000).split('\n')) {
      let line = part
      do {
        const space = line.lastIndexOf(' ', chars)
        const n = line.length > chars && space > chars / 2 ? space + 1 : chars
        add(size + 8, text(0, size + 1, line.slice(0, n), size, color, weight, font))
        line = line.slice(n)
      } while (line)
    }
  }
  /** Frame the rows since `start`: a background, a left edge, and the content indented. */
  const frame = (start: number, background: string, left: string, indent: number) => {
    for (const row of rows.slice(start))
      row.svg =
        rect(0, 0, inner, row.height, background) +
        rect(0, 0, 3, row.height, left) +
        `<g transform="translate(${indent} 0)">${row.svg}</g>`
  }
  if (s.items) {
    if (!s.items.length && s.input.startsWith('/'))
      add(48, text(0, 28, 'No matches. Try another component name.', 16, muted))
    if (s.items[0]?.glyph && s.landscape) {
      for (const [i, item] of s.items.entries()) {
        const on = s.focus === i,
          fg = on ? ink : white
        add(
          76,
          (on ? ring(0, 0, inner, 66, 9) : '') +
            rect(0, 0, inner, 66, on ? white : '#1a1a1a', 9, edge) +
            `<g transform="translate(28 17)">${glyph(item.glyph, fg)}</g>` +
            text(84, 39, clip(item.label, 31), 18, fg, 550) +
            (s.hints?.['i:' + i]
              ? badge(inner - 38, 24, s.hints['i:' + i], on)
              : text(inner - 20, 39, String(i + 1), 15, on ? ink : muted, 400, mono, 'end')),
          i,
        )
      }
    } else if (s.items[0]?.glyph) {
      for (let i = 0; i < s.items.length; i += 2) {
        let pair = ''
        for (const [j, item] of s.items.slice(i, i + 2).entries()) {
          const x = j * 241,
            on = s.focus === i + j,
            fg = on ? ink : white
          if (on) pair += ring(x, 0, 231, 93, 10)
          pair += rect(x, 0, 231, 93, on ? white : '#1a1a1a', 10, on ? white : edge)
          pair += `<g transform="translate(${x + 15} 18)">${glyph(item.glyph, fg)}</g>`
          pair += text(x + 15, 75, clip(item.label, 21), 16, fg, 550)
          const key = s.hints?.['i:' + (i + j)]
          pair += key
            ? badge(x + 214 - key.length * 9 - 9, 12, key, on)
            : text(x + 214, 26, '0' + (i + j + 1), 12, on ? '#555' : '#898989', 500, mono, 'end')
        }
        add(103, pair, s.focus === i || s.focus === i + 1 ? s.focus : undefined)
      }
    } else {
      const start = listStart(s.focus, s.items.length)
      for (const [i, item] of s.items.slice(start, start + 8).entries()) {
        const on = start + i === s.focus
        const key = s.hints?.['i:' + (start + i)]
        add(
          41,
          rect(0, 0, inner, 37, on ? white : '#191919', 6) +
            (key ? badge(9, 9, key, on) : '') +
            text(
              key ? 22 + key.length * 9 : 12,
              24,
              clip(item.label, 31 - (key ? 2 : 0)),
              15,
              on ? ink : white,
              500,
            ) +
            text(inner - 12, 24, clip(item.detail ?? '', 19), 13, on ? '#555' : muted, 400, mono, 'end'),
        )
      }
    }
    return rows
  }
  // Before a reply's first line, the bars the card draws.
  if (s.frame.streaming && !s.frame.blocks.length) {
    add(8, '')
    for (const [share, tall, below] of [
      [0.45, 26, 16],
      [0.88, 14, 10],
      [0.7, 14, 10],
      [0.55, 14, 16],
    ])
      add(tall + below, rect(0, 0, Math.round(inner * share), tall, '#1c1c1c', 6))
  }
  const controls = new Map(s.frame.controls.map((control, i) => [control.id, i]))
  let actionWidth = 0
  for (const block of s.frame.blocks) {
    if (block.kind !== 'control' || block.input) actionWidth = 0
    if (block.kind === 'text') {
      const { tone, text: value } = block
      if (block.gap) add(10, '')
      if (tone === 'rule') add(13, rect(0, 6, inner, 1, edge))
      else if (tone === 'heading' || tone === 'metric') lines(value, 34, 23, white, 'system-ui', 600)
      else if (tone === 'large') lines(value, 38, 20, white)
      else if (tone === 'code') {
        const start = rows.length
        add(8, '')
        if (block.language) lines(block.language, 55, 12, muted, mono)
        lines(value, 51, 14, white, mono)
        add(8, '')
        frame(start, '#181818', '#2a2a2a', 12)
      } else if (tone === 'muted') lines(value, 55, 14, muted)
      else if (tone === 'url') lines(value, 55, 13, muted, mono)
      else if (tone === 'strong') lines(value, 55, 14, white, 'system-ui', 600)
      else if (['success', 'warning', 'error', 'accent', 'tag'].includes(tone)) {
        const prefix =
          tone === 'success' ? '✓  ' : tone === 'warning' ? '!  ' : tone === 'error' ? '✕  ' : ''
        lines(prefix + value, 48, 16, white, 'system-ui', tone === 'error' ? 700 : 550)
      } else lines(value, 48, 16, white, 'system-ui', tone === 'subheading' ? 600 : 400)
    } else if (block.kind === 'callout') {
      // A framed note: the variant's mark and the title, then the description.
      const start = rows.length
      const mark = calloutMark[block.variant] + '  '
      add(8, '')
      if (block.title) lines(mark + block.title, 45, 15, white, 'system-ui', 600)
      block.lines.forEach((value, i) => lines((block.title || i ? '' : mark) + value, 50, 14, '#dedede'))
      add(8, '')
      const edges = {
        error: white,
        warning: '#c8c8c8',
        success: '#9a9a9a',
        info: '#707070',
        neutral: '#4a4a4a',
      }
      frame(start, '#1a1a1a', edges[block.variant], 14)
    } else if (block.kind === 'row') {
      // Short siblings side by side, a column each.
      const w = inner / block.cells.length
      const chars = Math.max(4, Math.floor(w / 9) - 2)
      let svg = '',
        height = 0
      block.cells.forEach((cell, j) => {
        let y = 0
        for (const t of cell) {
          const big = t.tone === 'heading' || t.tone === 'metric' || t.tone === 'large'
          const size = big ? 21 : t.tone === 'muted' ? 13 : 15
          const weight = t.tone === 'large' || t.tone === 'muted' || t.tone === 'text' ? 400 : 600
          const limit = big ? Math.floor(chars * 0.7) : chars
          svg += text(
            j * w,
            y + size + 1,
            clip(t.text, limit),
            size,
            t.tone === 'muted' ? muted : white,
            weight,
          )
          y += size + 9
        }
        if (j) svg += rect(j * w - 8, 2, 1, Math.max(y - 4, 10), edge)
        height = Math.max(height, y)
      })
      add(height + 8, svg)
    } else if (block.kind === 'chart') {
      if (s.mode === 'compact') for (const line of block.lines) lines(line, 53, 14, muted, mono)
      else {
        // As tall as the chart's own proportions, so none is shrunk or padded.
        const size = chartSize(block.svg)
        const tall = Math.round(Math.min((inner * size.height) / size.width, 280))
        rows.push({
          height: tall + 17,
          chart: true,
          svg: `<image y="8" width="${inner}" height="${tall}" href="${svgDataUrl(block.svg)}"/>`,
        })
      }
    } else if (block.kind === 'image') {
      if (/^data:image\/(png|jpeg|webp|gif);base64,[a-z\d+/]+=*$/i.test(block.url))
        add(174, `<image y="5" width="${inner}" height="164" href="${block.url}"/>`)
      lines(block.alt, 54, 14, muted)
    } else if (block.kind === 'table' && block.rows.length) {
      const columns = Object.keys(block.rows[0])
      // Split wide tables into bands, keeping the row label in view.
      for (let i = 1; i < Math.max(2, columns.length); i += 3) {
        const group = [columns[0], ...columns.slice(i, i + 3)]
        const w = inner / group.length
        const line = (cells: string[], head = false) => {
          let svg =
            rect(0, 0, inner, 32, head ? '#252525' : '#181818') + rect(0, 31, inner, 1, '#2a2a2a')
          for (const [j, cell] of cells.entries())
            svg += text(
              j * w + 10,
              21,
              clip(cell, Math.floor((w - 18) / 8.6)),
              14,
              head ? muted : white,
              head ? 600 : 400,
              mono,
            )
          add(32, svg)
        }
        add(7, '')
        line(group, true)
        for (const row of block.rows) line(group.map((key) => String(row[key] ?? '')))
        add(7, '')
      }
    } else if (block.kind === 'control') {
      const i = controls.get(block.id)!
      const field = s.frame.controls[i].field
      const on = i === s.focus
      const bg = on ? white : '#1c1c1c',
        fg = on ? ink : white
      if (field) {
        const choices = field.slider ? [] : (field.choices ?? [])
        const optionKey = (k: number) => s.hints?.['o:' + block.id + ':' + k]
        // A TextArea keeps its line breaks: the first line in the row, the rest under it.
        const [first = '', ...rest] = choices.length ? [] : field.display.split('\n')
        const value = choices.length
          ? choices
              .map(
                (c, k) =>
                  (on && k === s.choice ? '› ' : markOf(c)) +
                  (optionKey(k) ? optionKey(k) + ' ' : '') +
                  c.label,
              )
              .join(optionKey(0) ? '   ' : '    ')
          : first
        const shown = on && choices.length ? choices[s.choice] : undefined
        const label =
          value.length > 34 && shown
            ? s.choice + 1 + '/' + choices.length + '   ' + markOf(shown) + shown.label
            : value
        const key = s.hints?.['c:' + block.id]
        add(
          49,
          (on ? ring(0, 4, inner, 40, 7) : '') +
            rect(0, 4, inner, 40, bg, 7, on ? white : edge) +
            (key ? badge(9, 14, key, on) : '') +
            text(
              key ? 22 + key.length * 9 : 12,
              29,
              clip(block.caption ?? block.id, key ? 13 : 15),
              13,
              on ? '#555' : muted,
              500,
              mono,
            ) +
            text(156, 29, clip(label, 35), 14, fg, 500, mono),
          i,
        )
        if (rest.length) lines(rest.join('\n'), 53, 14, white, mono)
        if (block.hint) lines(block.hint, 55, 14, muted)
      } else {
        const label =
          (block.selected ? (block.mark ?? '✓') + '  ' : '') +
          (block.icon ? block.icon + '  ' : '') +
          clip(block.label, 41)
        const key = s.hints?.['c:' + block.id]
        const extra = key ? key.length * 9 + 15 : 0
        const w = Math.min(inner, Math.max(78, label.length * 9 + 30 + extra))
        if (!actionWidth || actionWidth + w > inner) {
          add(50, '')
          actionWidth = 0
        }
        const row = rows.at(-1)!
        if (on) row.focus = i
        // Variants change only colour, border and weight, like the card.
        let stroke = on ? white : block.selected ? '#999' : edge
        let color = fg
        if (block.variant === 'primary' && !on) stroke = '#e4e4e4'
        else if (block.variant === 'tertiary' && !on && !block.selected) stroke = bg
        if (block.destructive) color = stroke = on ? '#b42318' : '#ff7b72'
        const weight = block.variant === 'primary' ? 700 : 550
        row.svg +=
          (on ? ring(actionWidth, 6, w, 37, 8) : '') +
          rect(actionWidth, 6, w, 37, bg, 8, stroke) +
          (key ? badge(actionWidth + 9, 15, key, on) : '') +
          text(actionWidth + (w + extra) / 2, 30, label, 15, color, weight, 'system-ui', 'middle')
        actionWidth += w + 9
      }
    }
  }
  return rows
}

const paletteKey = /Mac|iPhone|iPad/.test(globalThis.navigator?.platform ?? '') ? '⌘K' : 'Ctrl K'
export function keyboardHint(s: Screen) {
  if (!s.active) return 'Or type  ask`traffic`  at the Console prompt'
  if (s.pendingHint) return `${s.pendingHint}…  type the second digit    Esc  cancel`
  if (s.sourceView) return 'PgUp / PgDn  scroll    Esc  back'
  if (s.frame.streaming) return 'Esc  stop stream'
  if (s.editing) return 'Enter  save     Esc  cancel'
  const field = !s.items ? s.frame.controls[s.focus]?.field : undefined
  if (field?.slider) return '← →  adjust    Enter  edit    ↑ ↓  move'
  if (field?.choices?.length) return '← →  choose    Enter  apply    ↑ ↓  move'
  if (s.input && s.focus < 0) return 'Enter  send       Esc  cancel'
  const keys = s.hints && Object.keys(s.hints).length
  if (s.focus >= 0) return `Tab  move    Enter  select    ${keys ? '1–9  press    ' : ''}Esc  back`
  return keys
    ? `Tab  move    1–9  press    ${paletteKey}  actions    Esc  pause`
    : `Tab  move    /  browse    ${paletteKey}  actions    Esc  pause`
}

export function screen(s: Screen) {
  // A short dock has a composer on the left and two columns of output.
  // Keep a single chart beside its table instead of splitting the table.
  const content = rows(s)
  if (
    s.landscape &&
    content.filter((r) => r.chart).length === 1 &&
    content.reduce((sum, r) => sum + r.height, 0) <= 450
  ) {
    content.sort((a, b) => Number(!!a.chart) - Number(!!b.chart))
  }
  const columns = s.landscape ? 2 : 1
  const pages: Row[][] = [[]]
  let height = 0,
    selected = -1
  for (const row of content) {
    if (height + row.height > (s.landscape ? 246 : 458)) {
      pages.push([])
      height = 0
    }
    if (row.focus !== undefined && row.focus === s.focus) selected = pages.length - 1
    pages.at(-1)!.push(row)
    height += row.height
  }
  const count = Math.ceil(pages.length / columns)
  const index = selected >= 0 ? Math.floor(selected / columns) : Math.max(0, Math.min(s.page, count - 1))
  const label = s.frame.streaming
    ? 'Streaming…'
    : s.frame.loading
      ? 'Working…'
      : s.active
        ? 'Keyboard on'
        : 'DevTools'
  let svg = rect(20, 17, 29, 26, white, 6) + path('M26 24L32 30L26 36M35 35H42', ink, 2.3)
  svg +=
    text(60, 36, 'OpenUI Console', 18, white, 620) +
    text(492, 35, label, 14, muted, 500, mono, 'end') +
    rect(pad, 59, inner, 1, edge)
  let y = 79
  if (s.title) {
    svg += text(pad, y + 21, clip(s.title, 35), 23, white, 560)
    if (s.items && !s.items[0]?.glyph)
      svg += text(492, y + 20, String(s.items.length), 14, muted, 400, mono, 'end')
    y += 42
  } else if (s.prompt) {
    if (s.previousPrompt && s.previousPrompt !== s.prompt) {
      svg +=
        text(pad, y + 11, '↳  ' + clip(s.previousPrompt, 41), 13, muted) +
        text(492, y + 11, '/history', 12, muted, 400, mono, 'end')
      y += 25
    }
    const line = clip(s.prompt, 43)
    svg += text(pad, y + 16, 'YOU', 12, muted, 600, mono) + text(68, y + 17, line, 16, white, 450)
    y += 40
  }
  for (let col = 0; col < columns; col++) {
    const group = pages[index * columns + col] ?? []
    const x = pad + (s.landscape ? width * (col + 1) : 0)
    let top = s.landscape ? Math.max(12, (272 - group.reduce((sum, r) => sum + r.height, 0)) / 2) : y
    for (const row of group) {
      svg += `<g transform="translate(${x} ${top})">${row.svg}</g>`
      top += row.height
    }
    if (!s.landscape) y = top
  }
  if (count > 1) {
    svg += text(492, y + 18, `PgUp / PgDn    ${index + 1} of ${count}`, 13, muted, 500, mono, 'end')
    y += 25
  }
  if (s.status) {
    for (let rest = s.status.slice(0, 208); rest;) {
      const split = rest.length > 52 ? rest.lastIndexOf(' ', 52) : -1
      const n = split > 20 ? split + 1 : 52
      svg += text(pad, y + 19, rest.slice(0, n), 15, '#dedede')
      rest = rest.slice(n)
      y += 22
    }
  }
  y = s.landscape ? Math.max(y + 8, 164) : y + 14
  {
    // Without the keyboard the box stays, dimmed and without a caret. The page
    // itself says whether typing reaches it.
    const live = s.active
    svg +=
      rect(pad, y, inner, 59, live ? '#1c1c1c' : '#141414', 10, live ? '#a6a6a6' : '#3a3a3a') +
      path(`M36 ${y + 24}l6 6-6 6`, live ? white : muted)
    const placeholder = s.editing ? 'Enter ' + s.editing : 'Ask for a UI or type / to browse'
    const start = Math.max(0, s.cursor - 38)
    const shown = s.input ? s.input.slice(start, start + 39) : placeholder
    // The caret is placed by counting characters, 9.63px each. Monospace fonts
    // differ in width, so the typed text is stretched to that exact width;
    // otherwise the caret drifts away from the text as it grows.
    const typed = text(56, y + 35, shown, 16, s.input && live ? white : muted, 400, mono)
    svg += s.input
      ? typed.replace(
          '<text ',
          `<text textLength="${(Array.from(shown).length * 9.63).toFixed(1)}" lengthAdjust="spacingAndGlyphs" `,
        )
      : typed
    if (live) svg += rect(55 + (s.cursor - start) * 9.63, y + 19, 1.6, 21, white)
    svg +=
      rect(444, y + 12, 35, 35, live ? white : '#3a3a3a', 8) +
      path(`M461 ${y + 38}v-17m-7 7 7-7 7 7`, live ? ink : muted)
    y += 84
  }
  const hint = keyboardHint(s)
  svg += text(pad, y, hint, 14, muted, 400, mono)
  y += 21
  if (s.clickHint) {
    svg += text(
      pad,
      y + 2,
      'To click: F1 › Console › Enable custom formatters',
      13,
      '#8a8a8a',
      400,
      mono,
    )
    y += 23
  }
  const totalWidth = s.landscape ? width * 3 : width
  return {
    width: totalWidth,
    height: y,
    pages: count,
    index,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${totalWidth}" height="${y}" viewBox="0 0 ${totalWidth} ${y}">${rect(0.5, 0.5, totalWidth - 1, y - 1, ink, 14, edge)}${svg}</svg>`,
  }
}

/**
 * DevTools cannot edit a message, and console.clear() blanks the panel for a
 * few hundred milliseconds. So every frame is a new message: a transparent
 * spacer with the screen at its bottom, together as tall as the Console. The
 * Console stays scrolled to the newest message, which covers everything logged
 * before it, and scrolling up steps through earlier screens without gaps.
 * Chrome reports neither size to the page. The host's guess at the Console's
 * height sizes the spacer, erring short so the newest screen's bottom is never
 * cut off. Without a guess, such as before DevTools opens, `vh` is the only
 * measure, and inside DevTools it is the whole browser window, so half of it
 * stands in for the Console.
 */
export const spacerAbove = (content: string, consoleHeight?: number) =>
  consoleHeight
    ? `padding-top:max(0px, calc(${Math.round(consoleHeight) - 40}px - ${content}))`
    : `padding-top:max(0px, calc(50vh - ${content}))`
export function printScreen(
  out: Pick<Console, 'log'>,
  picture: ReturnType<typeof screen>,
  maxWidth: number,
  consoleHeight?: number,
) {
  const ratio = +(picture.height / picture.width).toFixed(4)
  // Never taller than the Console, so the spacer above it never runs out and
  // the two always add up to the same whole height. A picture taller than the
  // Console made each new frame land a pixel higher or lower than the last.
  const tallest = consoleHeight
    ? `${Math.floor((consoleHeight - 40) / ratio)}px`
    : `calc((50vh - 40px) / ${ratio})`
  const width = `min(${Math.round(maxWidth)}px, 98%, ${tallest})`
  out.log(
    '%c ',
    `${spacerAbove(`${width} * ${ratio}`, consoleHeight)};padding-right:calc(${width} / 2);padding-bottom:calc(${width} * ${ratio});padding-left:calc(${width} / 2);line-height:0;font-size:0;background:url("${svgDataUrl(picture.svg)}") center bottom / contain no-repeat`,
  )
}

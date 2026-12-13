import { svgDataUrl } from './charts'
import type { Frame } from './layout'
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
const clip = (s: string, n: number) => (s.length <= n ? s : s.slice(0, Math.max(1, n - 1)) + '…')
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
/** The first of at most eight visible list items, keeping the focused one in view. */
export const listStart = (focus: number, count: number) =>
  Math.min(Math.max(0, focus - 3), Math.max(0, count - 8))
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
  if (s.items) {
    if (!s.items.length && s.input.startsWith('/'))
      add(48, text(0, 28, 'No matches. Try another component name.', 16, muted))
    if (s.items[0]?.glyph && s.landscape) {
      for (const [i, item] of s.items.entries()) {
        const on = s.focus === i,
          fg = on ? ink : white
        add(
          76,
          rect(0, 0, inner, 66, on ? white : '#1a1a1a', 9, edge) +
            `<g transform="translate(18 17)">${glyph(item.glyph, fg)}</g>` +
            text(76, 39, clip(item.label, 31), 18, fg, 550) +
            text(inner - 20, 39, String(i + 1), 15, on ? ink : muted, 400, mono, 'end'),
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
          pair += rect(x, 0, 231, 87, on ? white : '#1a1a1a', 10, on ? white : edge)
          pair += `<g transform="translate(${x + 15} 12)">${glyph(item.glyph, fg)}</g>`
          pair += text(x + 15, 69, clip(item.label, 21), 16, fg, 550)
          pair += text(x + 214, 26, '0' + (i + j + 1), 12, on ? '#555' : '#898989', 500, mono, 'end')
        }
        add(97, pair, s.focus === i || s.focus === i + 1 ? s.focus : undefined)
      }
    } else {
      const start = listStart(s.focus, s.items.length)
      for (const [i, item] of s.items.slice(start, start + 8).entries()) {
        const on = start + i === s.focus
        add(
          41,
          rect(0, 0, inner, 37, on ? white : '#191919', 6) +
            text(12, 24, clip(item.label, 31), 15, on ? ink : white, 500) +
            text(inner - 12, 24, clip(item.detail ?? '', 19), 13, on ? '#555' : muted, 400, mono, 'end'),
        )
      }
    }
    return rows
  }
  const controls = new Map(s.frame.controls.map((control, i) => [control.id, i]))
  let actionWidth = 0
  for (const block of s.frame.blocks) {
    if (block.kind !== 'control' || block.input) actionWidth = 0
    if (block.kind === 'text') {
      const { tone, text: value } = block
      if (tone === 'rule') add(13, rect(0, 6, inner, 1, edge))
      else if (tone === 'heading' || tone === 'metric') lines(value, 34, 23, white, 'system-ui', 600)
      else if (tone === 'code') lines(value, 53, 14, white, mono)
      else if (tone === 'muted') lines(value, 55, 14, muted)
      else if (['success', 'warning', 'error', 'accent', 'tag'].includes(tone)) {
        const prefix = tone === 'success' ? '✓  ' : tone === 'warning' || tone === 'error' ? '!  ' : ''
        lines(prefix + value, 48, 16, white, 'system-ui', 550)
      } else lines(value, 48, 16, white, 'system-ui', tone === 'subheading' ? 600 : 400)
    } else if (block.kind === 'chart') {
      if (s.mode === 'compact') for (const line of block.lines) lines(line, 53, 14, muted, mono)
      else
        rows.push({
          height: 204,
          chart: true,
          svg: `<image y="8" width="${inner}" height="187" href="${svgDataUrl(block.svg)}"/>`,
        })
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
        const value = choices.length
          ? choices
              .map((c, k) => (on && k === s.choice ? '› ' : c.selected ? '✓ ' : '') + c.label)
              .join('    ')
          : field.display
        const shown = on && choices.length ? choices[s.choice] : undefined
        const label =
          value.length > 34 && shown
            ? s.choice + 1 + '/' + choices.length + '   ' + (shown.selected ? '✓ ' : '') + shown.label
            : value
        add(
          49,
          rect(0, 4, inner, 40, bg, 7, on ? white : edge) +
            text(12, 29, clip(block.id, 15), 13, on ? '#555' : muted, 500, mono) +
            text(156, 29, clip(label, 35), 14, fg, 500, mono),
          i,
        )
      } else {
        const label = (block.selected ? '✓  ' : '') + clip(block.label, 41)
        const w = Math.min(inner, Math.max(78, label.length * 9 + 30))
        if (!actionWidth || actionWidth + w > inner) {
          add(50, '')
          actionWidth = 0
        }
        const row = rows.at(-1)!
        if (on) row.focus = i
        row.svg +=
          rect(actionWidth, 6, w, 37, bg, 8, on ? white : block.selected ? '#999' : edge) +
          text(actionWidth + w / 2, 30, label, 15, fg, 550, 'system-ui', 'middle')
        actionWidth += w + 9
      }
    }
  }
  return rows
}

export function keyboardHint(s: Screen) {
  if (!s.active) return 'Or type  ask`traffic`  at the Console prompt'
  if (s.sourceView) return 'PgUp / PgDn  scroll    Esc  back'
  if (s.frame.streaming) return 'Esc  stop stream'
  if (s.editing) return 'Enter  save     Esc  cancel'
  const field = !s.items ? s.frame.controls[s.focus]?.field : undefined
  if (field?.slider) return '← →  adjust    Enter  edit    ↑ ↓  move'
  if (field?.choices?.length) return '← →  choose    Enter  apply    ↑ ↓  move'
  if (s.input && s.focus < 0) return 'Enter  send       Esc  cancel'
  if (s.focus >= 0) return '↑ ↓  move    Enter  select    Esc  back'
  return '↑ ↓  navigate    /  browse    Esc  pause'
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
  svg +=
    rect(pad, y, inner, 59, '#1c1c1c', 10, s.active ? '#a6a6a6' : '#505050') +
    path(`M36 ${y + 24}l6 6-6 6`, white)
  const placeholder = s.active
    ? s.editing
      ? 'Enter ' + s.editing
      : 'Ask for a UI or type / to browse'
    : 'Click the page to enable typing'
  const start = Math.max(0, s.cursor - 38)
  svg += text(
    56,
    y + 35,
    s.input ? s.input.slice(start, start + 39) : placeholder,
    16,
    s.input ? white : muted,
    400,
    mono,
  )
  if (s.active) svg += rect(55 + (s.cursor - start) * 9.63, y + 19, 1.6, 21, white)
  svg += rect(444, y + 12, 35, 35, white, 8) + path(`M461 ${y + 38}v-17m-7 7 7-7 7 7`, ink)
  y += 84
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
 * spacer one viewport tall with the picture at its bottom. The Console stays
 * scrolled to the newest message, which covers everything logged before it.
 * The picture also shrinks to fit the visible height. Chrome reports neither
 * size to the page, but CSS can use the DevTools viewport (`vh`) and the
 * message column (`%`).
 */
export const spacer = 'padding-top:100vh'
export function printScreen(
  out: Pick<Console, 'log'>,
  picture: ReturnType<typeof screen>,
  maxWidth: number,
) {
  const ratio = +(picture.height / picture.width).toFixed(4)
  const width = `min(${Math.round(maxWidth)}px, 98%, calc((100vh - 100px) / ${ratio}))`
  out.log(
    '%c ',
    `${spacer};padding-right:calc(${width} / 2);padding-bottom:calc(${width} * ${ratio});padding-left:calc(${width} / 2);line-height:0;font-size:0;background:url("${svgDataUrl(picture.svg)}") center bottom / contain no-repeat`,
  )
}

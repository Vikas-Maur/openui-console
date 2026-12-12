import type { Frame, Mode } from '../src'

// A short page can share the screen with bottom-docked DevTools. Keep controls
// within reach even if Chrome's formatter preference is off.
export function dock(
  frame: Frame,
  activate: (id: string) => void,
  fill: (id: string, value: unknown) => void,
  mode: (next: Mode) => void,
  current: Mode,
) {
  const host = document.querySelector<HTMLElement>('#dock-controls')!
  const fragment = document.createDocumentFragment()
  const add = (label: string, run: () => void, selected = false) => {
    const button = document.createElement('button')
    button.textContent = label
    button.disabled = frame.streaming
    button.setAttribute('aria-pressed', String(selected))
    button.onclick = run
    fragment.append(button)
  }
  const selected = new Set(
    frame.blocks.flatMap((b) => (b.kind === 'control' && b.selected ? [b.id] : [])),
  )
  for (const { id, label, field } of frame.controls) {
    const choices = field?.choices
    if (field?.slider && Array.isArray(field.value) && field.value.length === 1) {
      const range = document.createElement('input')
      const readout = document.createElement('span')
      range.type = 'range'
      range.name = id
      range.disabled = frame.streaming
      range.setAttribute('aria-label', id)
      const { min, max, step } = field.slider
      Object.assign(range, { min, max, step, value: field.value[0] })
      const update = () => (readout.textContent = id + ' ' + range.value)
      update()
      range.oninput = update
      range.onchange = () => fill(id, range.value)
      fragment.append(readout, range)
    } else if (choices?.length && choices.length <= 12 && !field?.slider) {
      for (const choice of choices) add(choice.label, () => fill(id, choice.value), choice.selected)
    } else add(field ? 'Edit ' + id : label, () => activate(id), selected.has(id))
  }
  if (frame.blocks.some((b) => b.kind === 'chart')) {
    const sizes = document.createElement('select')
    sizes.name = 'console-chart-size'
    sizes.setAttribute('aria-label', 'Console chart size')
    for (const [name, value] of [
      ['Fit chart', 'standard'],
      ['Large chart', 'wide'],
      ['Text only', 'compact'],
    ])
      sizes.add(new Option(name, value))
    sizes.value = current
    sizes.disabled = frame.streaming
    sizes.onchange = () => mode(sizes.value as Mode)
    fragment.append(sizes)
  }
  host.replaceChildren(fragment)
}

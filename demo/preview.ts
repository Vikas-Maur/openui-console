import type { Frame } from '../src'

export function preview(frame: Frame, activate: (id: string) => void) {
  const host = document.querySelector<HTMLElement>('#preview')!
  const focus = (document.activeElement as HTMLElement)?.dataset.action
  const fragment = document.createDocumentFragment()
  for (const b of frame.blocks) {
    if (b.kind === 'text') {
      const row = document.createElement('div')
      row.className = b.tone
      row.textContent = b.text
      fragment.append(row)
    } else if (b.kind === 'control') {
      const button = document.createElement('button')
      button.className = b.input ? 'input' : b.selected ? 'control selected' : 'control'
      button.disabled = frame.streaming
      button.dataset.action = b.id
      button.textContent = b.label
      button.title = b.id
      button.onclick = () => activate(b.id)
      fragment.append(button)
    } else if (b.kind === 'table') {
      const scroll = document.createElement('div')
      scroll.className = 'table'
      const table = document.createElement('table')
      const head = table.createTHead().insertRow()
      for (const label of Object.keys(b.rows[0])) head.insertCell().textContent = label
      const body = table.createTBody()
      for (const row of b.rows) {
        const tr = body.insertRow()
        for (const value of Object.values(row)) tr.insertCell().textContent = String(value)
      }
      scroll.append(table)
      fragment.append(scroll)
    } else {
      const image = new Image()
      image.className = b.kind
      image.alt = b.kind === 'image' ? b.alt : b.lines.join('\n')
      image.src =
        b.kind === 'image' ? b.url : 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(b.svg)
      if (b.kind === 'chart') {
        image.tabIndex = 0
        image.title = 'Enlarge chart and inspect values'
        image.setAttribute('role', 'button')
        image.setAttribute('aria-label', image.title)
        image.onclick = () => {
          const dialog = document.querySelector<HTMLDialogElement>('#zoom')!
          dialog.querySelector('img')!.src = image.src
          dialog.querySelector('pre')!.textContent = b.lines.join('\n')
          dialog.showModal()
        }
        image.onkeydown = (event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault()
            image.click()
          }
        }
      }
      fragment.append(image)
    }
  }
  host.replaceChildren(fragment)
  if (focus)
    Array.from(host.querySelectorAll('button'))
      .find((el) => el.dataset.action === focus)
      ?.focus({ preventScroll: true })
}

import { actionMenu } from '../src/formatters'
import type { Frame } from '../src'
import { matchRequest, type LocalRequest } from './requests'

const hint = document.querySelector<HTMLElement>('#prompt-hint')!
const input = document.querySelector<HTMLInputElement>('#prompt')!
const form = document.querySelector<HTMLFormElement>('#request')!
const button = document.querySelector<HTMLButtonElement>('#ask')!
const buttonLabel = button.querySelector('span')!
const preview = document.querySelector<HTMLElement>('#preview')!
const instructions = 'Type a request or use ↑ ↓ to select a control, then press Enter.'
const unknown = 'No local match. Try “compare laptops”, “book a workshop” or “RadarChart”.'

// DevTools owns its keyboard. Keep the page shortcuts on this one input so editing
// source, using the guide and filling a form still have normal browser behavior.
export function requestPrompt(
  activate: (id: string) => void,
  choose: (request: LocalRequest) => Promise<void>,
) {
  let selected: string | undefined
  let frame: Frame | undefined
  const placeholder = input.placeholder

  function refresh(next = frame) {
    frame = next
    const controls = frame?.controls ?? []
    const index = controls.findIndex((c) => c.id === selected)
    const current = controls[index]
    const match = input.value.trim() && matchRequest(input.value)
    preview.querySelector('[data-cursor]')?.removeAttribute('data-cursor')
    if (!current || frame?.streaming || input.value) selected = undefined
    input.placeholder = placeholder
    buttonLabel.textContent = 'Ask'
    hint.className = ''
    if (selected) {
      const element = Array.from(preview.querySelectorAll('button')).find(
        (b) => b.dataset.action === selected,
      )
      if (element) {
        element.setAttribute('data-cursor', '')
        // Scroll only the preview. The typing cursor must stay in view on a narrow page.
        const pane = preview.parentElement!
        const top = element.offsetTop
        const bottom = top + element.offsetHeight
        if (top < pane.scrollTop + 8) pane.scrollTop = top - 8
        else if (bottom > pane.scrollTop + pane.clientHeight - 8)
          pane.scrollTop = bottom - pane.clientHeight + 8
      }
      const label = current.field ? current.id : current.label
      input.placeholder = index + 1 + ' / ' + controls.length + '   ' + label
      buttonLabel.textContent = current.field && !current.field.activate ? 'Edit' : 'Use'
      hint.textContent = label + ' selected. Enter or Space activates it. Type to start another request.'
    } else if (match) {
      hint.textContent =
        'Press Enter to run ' + ('example' in match ? match.example : match.component) + ' locally.'
    } else if (frame?.streaming) hint.textContent = 'Streaming… You can type a new request at any time.'
    else
      hint.textContent = controls.length ? instructions : 'Try a demo name or any OpenUI component name.'
  }
  function reset() {
    selected = undefined
    frame = undefined
    refresh()
  }
  function keys(enabled = document.activeElement !== input) {
    if (enabled) input.focus()
    else input.blur()
  }
  input.oninput = () => {
    selected = undefined
    refresh()
  }
  input.onblur = () => {
    // The field dialog returns focus to the same selection when dismissed.
    if (document.querySelector('#field-dialog[open]')) return
    selected = undefined
    refresh()
  }
  input.onkeydown = (event) => {
    if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
    if (event.key === 'Escape') {
      event.preventDefault()
      keys(false)
      return
    }
    if (input.value || !frame || frame.streaming || !frame.controls.length) return
    const controls = frame.controls
    const index = controls.findIndex((c) => c.id === selected)
    const direction = ['ArrowUp', 'ArrowLeft'].includes(event.key)
      ? -1
      : ['ArrowDown', 'ArrowRight'].includes(event.key)
        ? 1
        : 0
    if (direction) {
      event.preventDefault()
      const start = index === -1 && direction < 0 ? 0 : index
      const next = controls[(start + direction + controls.length) % controls.length]
      selected = next.id
      refresh()
      console.log('%c› %s', 'color:#bba6ff;font-weight:bold', next.field ? next.id : next.label)
    } else if (selected && (event.key === ' ' || event.key === 'Enter')) {
      event.preventDefault()
      if (!event.repeat) activate(selected)
    }
  }
  function ask(text: string) {
    const request = matchRequest(text)
    if (!request) {
      hint.className = 'warning'
      hint.textContent = unknown
      console.info('%s', unknown)
      return
    }
    return choose(request)
  }
  // Clicking the submit button would normally blur the input and drop the selection.
  button.onmousedown = (event) => event.preventDefault()
  form.onsubmit = (event) => {
    event.preventDefault()
    input.focus()
    if (selected) return activate(selected)
    if (!input.value.trim()) return
    const result = ask(input.value)
    if (result) {
      input.value = ''
      refresh()
    } else input.select()
  }
  function offerInConsole() {
    console.log(
      '%cAsk · expand and click (…) %o',
      'color:#69dab1',
      actionMenu(
        [
          {
            key: 'request',
            label: 'Ask for another example',
            run() {
              // Let DevTools finish evaluating the getter before opening a modal dialog.
              setTimeout(() => {
                const text = window.prompt(
                  'Choose a local example or component. Try “compare laptops”, “book a workshop” or “RadarChart”.',
                )
                if (!text?.trim() || !ask(text)) offerInConsole()
              }, 0)
            },
          },
        ],
        true,
      ),
    )
  }
  refresh()
  return { ask, keys, refresh, reset, offerInConsole }
}

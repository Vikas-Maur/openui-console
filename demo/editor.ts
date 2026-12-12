// Match tokens for colour only. OpenUI's parser remains the source of truth.
export function editor() {
  const code = document.querySelector<HTMLTextAreaElement>('#code')!
  const highlight = document.querySelector<HTMLElement>('#highlight')!
  const numbers = document.querySelector<HTMLElement>('#numbers')!
  const position = document.querySelector<HTMLElement>('#position')!
  const info = document.querySelector<HTMLElement>('#source-info')!
  function cursor() {
    const lines = code.value.slice(0, code.selectionStart).split('\n')
    position.textContent = 'Ln ' + lines.length + ', Col ' + (lines.at(-1)!.length + 1)
  }
  function paint() {
    const text = code.value
    const lines = text.split('\n').length
    numbers.textContent = Array.from({ length: lines }, (_, i) => i + 1).join('\n')
    info.textContent = lines + ' lines'
    highlight.replaceChildren()
    const re =
      /"(?:[^"\\]|\\.)*"?|[@$]\w+|\b[A-Z]\w*(?=\()|\b(?:true|false|null|\d+(?:\.\d+)?)\b|\b\w+(?=\s*=(?!=))|[\[\]()]/g
    let index = 0
    for (const match of text.matchAll(re)) {
      const token = match[0]
      highlight.append(text.slice(index, match.index))
      const span = document.createElement('span')
      span.textContent = token
      span.className = token.startsWith('"')
        ? 'string'
        : /^[A-Z@]/.test(token)
          ? 'fn'
          : token.startsWith('$')
            ? 'binding'
            : /^[()[\]]/.test(token)
              ? 'bracket'
              : /^(\d|true|false|null)/.test(token)
                ? 'number'
                : 'var'
      highlight.append(span)
      index = match.index + token.length
    }
    highlight.append(text.slice(index) + '\n')
    cursor()
  }
  code.addEventListener('scroll', () => {
    highlight.style.transform = 'translate(' + -code.scrollLeft + 'px,' + -code.scrollTop + 'px)'
    numbers.style.transform = 'translateY(' + -code.scrollTop + 'px)'
  })
  code.addEventListener('input', paint)
  code.addEventListener('click', cursor)
  code.addEventListener('keyup', cursor)
  function set(value: string) {
    code.value = value
    code.setSelectionRange(0, 0)
    code.scrollTop = code.scrollLeft = 0
    paint()
  }
  return { code, set }
}

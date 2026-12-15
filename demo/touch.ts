// DevTools needs a computer. On a phone or tablet, say so and offer the demo
// instead of a shortcut nobody can press. Runs before the Console code, which
// keeps the headline it finds as the one for a closed Console.
export const touch = matchMedia('(hover: none) and (pointer: coarse)').matches

if (touch) {
  document.body.classList.add('touch')
  document.querySelector('h1')!.innerHTML = 'Open it on a <em>computer</em>'
  const keys = document.querySelector<HTMLElement>('.keys')!
  keys.removeAttribute('aria-label')
  keys.innerHTML =
    '<a class="watch" href="#demo">Watch the 1-minute demo</a>' +
    '<small>It runs inside Chrome DevTools, so it needs a desktop browser.</small>'
}

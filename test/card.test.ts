import { afterEach, expect, it, vi } from 'vitest'
import { card, type CardScreen } from '../src/card'
import { registerFormatter, type JsonML } from '../src/formatters'

afterEach(() => vi.unstubAllGlobals())

type Formatter = { header(object: object): JsonML | null }
function draw(change: Partial<CardScreen>) {
  const registry: Formatter[] = []
  vi.stubGlobal('devtoolsFormatters', registry)
  registerFormatter()
  const screen: CardScreen = {
    frame: {
      blocks: [{ kind: 'text', tone: 'heading', text: 'Answer' }],
      controls: [],
      streaming: false,
      loading: false,
    },
    active: true,
    prompt: 'Show me a site traffic dashboard',
    input: '',
    cursor: 0,
    focus: -1,
    choice: 0,
    status: '',
    previousPrompt: '',
    sourceView: false,
    page: 0,
    mode: 'standard',
    landscape: true,
    hasHistory: true,
    hasSource: true,
    home: false,
    maxWidth: 1200,
    ...change,
  }
  const noop = () => {}
  const panel = registry[0].header(
    card(screen, { item: noop, control: noop, edit: noop, command: noop }),
  )!
  // Expand nested objects so the test reads the whole tree.
  const expand = (node: JsonML | string): JsonML | string =>
    typeof node === 'string'
      ? node
      : node[0] === 'object'
        ? expand(registry[0].header(node[1].object as object)!)
        : [node[0], node[1], ...(node.slice(2) as (JsonML | string)[]).map(expand)]
  const tree = expand(panel) as JsonML
  const [answer, side] = tree.slice(-2) as JsonML[]
  const height = Number(String(side[1].style).match(/margin-top:-(\d+)px/)![1])
  const text = (node: JsonML | string): string =>
    typeof node === 'string' ? node : (node.slice(2) as (JsonML | string)[]).map(text).join('')
  return { answer, side, height, composer: text(side).match(/›  (.*?)↑/)![1], text }
}

it('keeps the conversation column one height while the prompt and the input grow', () => {
  const short = draw({})
  const typed = draw({
    input: 'Why does Jupiter have so many moons? Add a chart of moons per planet',
    cursor: 68,
  })
  expect(typed.height).toBe(short.height)
  // The input box shows the end of the text around the cursor and never grows.
  expect(typed.composer).toBe('…? Add a chart of moons per planet│')
  const long = draw({ prompt: 'Why does Jupiter have so many moons? Add a chart of moons per planet' })
  const longer = draw({ prompt: 'word '.repeat(80), previousPrompt: 'an earlier request '.repeat(9) })
  expect(long.height).toBe(short.height + 23)
  // Two prompt lines at most, and one line for the previous request.
  expect(longer.height).toBe(long.height + 19)
  for (const { side } of [short, long, longer])
    expect(JSON.stringify(side)).not.toMatch(/word( word){60}/)
})

it('starts the answer at the top beside a post as tall as the conversation', () => {
  const { answer, height } = draw({ status: 'Generated live with Gemini.' })
  expect(answer[1].style).toContain('margin-left:476px')
  const [post] = answer.slice(2) as JsonML[]
  expect(JSON.stringify(post)).toContain(`padding-top:${height - 1}px`)
})

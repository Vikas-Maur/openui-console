import { describe, expect, it, vi } from 'vitest'
import { createConsoleUI } from '../src'
import { markdown, type Block } from '../src/layout'
import { printer } from '../src/output'
import { screen, type Screen } from '../src/screen'

const draw = (source: string) => {
  const ui = createConsoleUI({ frameOnly: true })
  ui.render(source)
  return ui
}
const texts = (blocks: Block[]) => blocks.map((b) => ('text' in b ? b.text : b.kind))

describe('markdown', () => {
  it('keeps fenced code with its line breaks and language', () => {
    expect(markdown('Run this:\n\n```sh\nnpm install\n  npm test\n```\nDone.')).toEqual([
      { text: 'Run this:', heading: false, gap: false },
      { text: 'npm install\n  npm test', heading: false, gap: false, code: true, language: 'sh' },
      { text: 'Done.', heading: false, gap: false },
    ])
  })
  it('keeps the rest as code while the closing fence streams in', () => {
    expect(markdown('```\na = 1\nb = 2')).toEqual([
      { text: 'a = 1\nb = 2', heading: false, gap: false, code: true },
    ])
  })
  it('turns a pipe table into rows, without marks', () => {
    const [intro, table, after] = markdown(
      'Plans:\n| Plan | **Price** |\n|---|:--:|\n| Free | $0 |\n| Pro | `$9` |\nThat is all.',
    )
    expect(intro.text).toBe('Plans:')
    expect(table.rows).toEqual([
      { Plan: 'Free', Price: '$0' },
      { Plan: 'Pro', Price: '$9' },
    ])
    expect(after.text).toBe('That is all.')
  })
})

describe('layout and content', () => {
  it('renders TextContent as Markdown: paragraphs, lists and marks', () => {
    const ui = draw('root = TextContent("Two choices:\\n\\n- **npm**\\n- yarn")')
    expect(ui.frame.blocks).toEqual([
      { kind: 'text', tone: 'text', text: 'Two choices:' },
      { kind: 'text', tone: 'text', text: '•  npm', gap: true },
      { kind: 'text', tone: 'text', text: '•  yarn' },
    ])
  })
  it('maps every TextContent size to its own tone', () => {
    const tone = (size: string) => draw(`root = TextContent("Hi", "${size}")`).frame.blocks[0]
    expect(tone('large-heavy')).toMatchObject({ tone: 'metric' })
    expect(tone('large')).toMatchObject({ tone: 'large' })
    expect(tone('small-heavy')).toMatchObject({ tone: 'strong' })
    expect(tone('small')).toMatchObject({ tone: 'muted' })
    expect(tone('default')).toMatchObject({ tone: 'text' })
  })
  it('turns fenced code and pipe tables in MarkDownRenderer into code and table blocks', () => {
    const ui = draw(
      'root = MarkDownRenderer("Setup\\n\\n```js\\nconst a = 1\\nconst b = 2\\n```\\n\\n| Name | Value |\\n| --- | --- |\\n| a | 1 |")',
    )
    expect(ui.frame.blocks).toEqual([
      { kind: 'text', tone: 'text', text: 'Setup' },
      { kind: 'text', tone: 'code', text: 'const a = 1\nconst b = 2', language: 'js' },
      { kind: 'table', rows: [{ Name: 'a', Value: '1' }] },
    ])
  })
  it('renders Steps details as Markdown, not raw marks', () => {
    const ui = draw(
      'root = Steps([StepsItem("Install", "Run **npm** install"), StepsItem("Test", "- unit\\n- e2e")])',
    )
    expect(texts(ui.frame.blocks)).toEqual([
      '1.  Install',
      'Run npm install',
      '2.  Test',
      '•  unit',
      '•  e2e',
    ])
    expect(ui.frame.blocks[1]).toMatchObject({ tone: 'muted' })
  })
  it('draws a callout as a variant, a title and a Markdown description', () => {
    const ui = draw(
      'root = Callout("warning", "Heads up", "Check **two** things:\\n\\n- disk\\n- memory")',
    )
    expect(ui.frame.blocks).toEqual([
      {
        kind: 'callout',
        variant: 'warning',
        title: 'Heads up',
        lines: ['Check two things:', '•  disk', '•  memory'],
      },
    ])
    expect(draw('root = TextCallout("danger", "Failed")').frame.blocks[0]).toMatchObject({
      variant: 'error',
      title: 'Failed',
      lines: [],
    })
    expect(draw('root = TextCallout()').frame.blocks).toEqual([])
  })
  it('opens the first accordion item, keeps one open, and marks it with ▾ only', async () => {
    const ui = draw(
      [
        'root = Accordion([a, b])',
        'a = AccordionItem("price", "Price", [TextContent("$9")])',
        'b = AccordionItem("terms", "Terms", [TextContent("Monthly")])',
      ].join('\n'),
    )
    const chips = () =>
      ui.frame.blocks.flatMap((b) => (b.kind === 'control' ? [[b.label, b.selected]] : []))
    expect(chips()).toEqual([
      ['▾  Price', false],
      ['▸  Terms', false],
    ])
    expect(texts(ui.frame.blocks)).toContain('$9')
    await ui.click('terms')
    expect(chips()).toEqual([
      ['▸  Price', false],
      ['▾  Terms', false],
    ])
    expect(texts(ui.frame.blocks)).not.toContain('$9')
    expect(texts(ui.frame.blocks)).toContain('Monthly')
    await ui.click('terms')
    expect(chips()).toEqual([
      ['▸  Price', false],
      ['▸  Terms', false],
    ])
  })
  it('marks the open tab with ● rather than a checkbox tick', async () => {
    const ui = draw(
      [
        'root = Tabs([a, b])',
        'a = TabItem("one", "One", [TextContent("first")])',
        'b = TabItem("two", "Two", [TextContent("second")])',
      ].join('\n'),
    )
    const controls = ui.frame.blocks.filter((b) => b.kind === 'control')
    expect(controls).toEqual([
      { kind: 'control', id: 'one', label: 'One', selected: true, input: false, mark: '●' },
      { kind: 'control', id: 'two', label: 'Two', selected: false, input: false },
    ])
  })
  it('keeps a CodeBlock language with its code', () => {
    expect(draw('root = CodeBlock("ts", "let a = 1\\nlet b = 2")').frame.blocks).toEqual([
      { kind: 'text', tone: 'code', text: 'let a = 1\nlet b = 2', language: 'ts' },
    ])
  })
  it('puts a rule between sibling cards', () => {
    const ui = draw(
      'root = Stack([Card([TextContent("One")]), Card([TextContent("Two")]), TextContent("After")])',
    )
    expect(texts(ui.frame.blocks)).toEqual(['One', '────────────', 'Two', 'After'])
  })
  it('lays out short children of a row as cells, and long ones as usual', () => {
    const ui = draw(
      'root = Stack([Card([CardHeader("Visitors"), TextContent("8,320", "large-heavy")]), Card([CardHeader("Bounce"), TextContent("41%", "large-heavy")])], "row")',
    )
    expect(ui.frame.blocks).toEqual([
      {
        kind: 'row',
        cells: [
          [
            { text: 'Visitors', tone: 'heading' },
            { text: '8,320', tone: 'metric' },
          ],
          [
            { text: 'Bounce', tone: 'heading' },
            { text: '41%', tone: 'metric' },
          ],
        ],
      },
    ])
    const long = draw(
      `root = Stack([TextContent("${'word '.repeat(20)}"), TextContent("short")], "row")`,
    )
    expect(long.frame.blocks.map((b) => b.kind)).toEqual(['text', 'text'])
  })
  it('sets a modal apart with rules above and below', () => {
    const ui = draw('root = Modal("Confirm", true, [TextContent("Sure?")])')
    expect(texts(ui.frame.blocks)).toEqual([
      '────────────',
      'Confirm',
      'Sure?',
      'control',
      '────────────',
    ])
  })
})

describe('other renderers', () => {
  const blocks: Block[] = [
    { kind: 'callout', variant: 'error', title: 'Build failed', lines: ['Exit code 1'] },
    { kind: 'text', tone: 'code', text: 'a\nb', language: 'sh' },
    { kind: 'row', cells: [[{ text: 'A', tone: 'text' }], [{ text: 'B', tone: 'metric' }]] },
    { kind: 'control', id: 't', label: 'Tab', selected: true, mark: '●' },
  ]
  const frame = {
    blocks,
    controls: [{ id: 't', label: 'Tab', run() {} }],
    streaming: false,
    loading: false,
  }
  it('prints the callout title and description on separate lines with the mark', () => {
    const out = {
      log: vi.fn(),
      table: vi.fn(),
      warn: vi.fn(),
      groupCollapsed: vi.fn(),
      groupEnd: vi.fn(),
    }
    printer(out)(frame, 'standard', () => {})
    const lines = out.log.mock.calls.map((c) => c.at(-1))
    expect(lines.slice(0, 6)).toEqual([
      '✕  Build failed',
      'Exit code 1',
      'sh',
      'a\nb',
      'A   │   B',
      'Tab',
    ])
    expect(out.log.mock.calls[5].slice(1, 3)).toEqual([expect.any(String), '●'])
  })
  it('draws the callout, code, row and tab mark in the picture', () => {
    const s: Screen = {
      frame,
      active: true,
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
    }
    const { svg } = screen(s)
    for (const word of ['✕  Build failed', 'Exit code 1', '>sh<', '>B<', '●  Tab'])
      expect(svg).toContain(word)
    expect(svg).toContain('fill="#1a1a1a"')
  })
})

import { readFileSync, writeFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { library } from '../src/library'

// The serverless function ships the system prompt as a plain module, so it
// needs no JSON imports or OpenUI packages at runtime. This keeps it current.
// Regenerate with: UPDATE_PROMPT=1 npx vitest run test/prompt.test.ts
const console = `

## Where this renders

Your output is drawn inside the Chrome DevTools Console, in a dark monochrome panel about 600px wide. People operate it with clicks or the keyboard.
- Keep it compact and focused: a CardHeader, then at most one or two charts, one table, and a few Buttons or a short Form.
- Prefer at most 40 statements. Use realistic sample data when none is given.
- Arguments are positional. Follow each signature's order exactly, and stop after the last argument you need instead of filling optional ones with guesses.
- Card's second argument is its variant, not a direction: write Card([...]) or Card([...], "card", "row"), never Card([...], "column", "m").
- The answer streams onto the screen as you write it. Write statements in reading order, root first, and put explanations in a MarkDownRenderer with a blank line between paragraphs.
- Make it interactive where it helps: bind $variables to Buttons or choice fields so people can filter or switch views locally.
- If a current program is provided, return the complete updated program. Keep its $variable names and structure unless the request asks to change them.
- Output only openui-lang. Never wrap it in a code fence.`

const file = new URL('../api/_prompt.ts', import.meta.url)
const source = `// Generated from src/library.ts by test/prompt.test.ts. Do not edit.\nexport const systemPrompt = ${JSON.stringify(library.prompt() + console)}\n`

it('ships the current OpenUI system prompt to the live endpoint', () => {
  if (process.env.UPDATE_PROMPT) writeFileSync(file, source)
  expect(readFileSync(file, 'utf8')).toBe(source)
})

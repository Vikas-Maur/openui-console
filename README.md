<img src="assets/icon.svg" width="44" alt="">

# OpenUI Console

A browser DevTools renderer for [OpenUI Lang](https://www.openui.com/). Type a request, watch a table and chart stream into Chrome's Console, then change the filter or ask for a different chart. The page hosts the JavaScript. The entire interface, including the caret, renders in the Console.

[Try it live](https://openui-console.vercel.app) · [Watch the demo](assets/openui-console.mp4) · [Walkthrough](docs/learn.md) · [Conformance](conformance/README.md)

![An OpenUI table, chart, selection and prompt in Chrome DevTools beside the unchanged launch page](assets/console-chat.png)

## Run the demo

Use Node.js 24 and npm. The demo also works offline after the build.

```sh
git clone https://github.com/Vikas-Maur/openui-console.git
cd openui-console
npm ci
npm run dev
```

Open the local URL in Chrome, or use the [hosted demo](https://openui-console.vercel.app). Press **Ctrl Shift J** on Windows or Linux, or **Option Command J** on macOS. The screen updates in place without flicker. There are three ways to use it.

**Click.** Press **F1** in DevTools, check **Console → Enable custom formatters**, and reload the page. The whole screen becomes clickable inside the Console: template tiles, filters, options, slider steps, **Templates**, **History** and **Source**. Text fields have an **Edit** button. Click the page afterwards to type the value. Without the setting, the screen is a picture and the next two ways still work.

**Keep focus in DevTools.** Enter these expressions one at a time at Chrome's JavaScript prompt. Each prints a complete screen and preserves the log.

```js
ask`compare laptops`
ask`16 GB or more`
ask`make it a line chart`
```

**Use the live keyboard.** Click anywhere on the launch page. The page now receives keystrokes, while the prompt and results stay in DevTools. The Console notices the focus by itself: the prompt box appears, and every button shows a number. Press the number to press the button, use **Tab** to move, or press **Ctrl K** (**Command K** on macOS) to list every action on the screen and filter it by typing. Switching focus away pauses keyboard input and dims the prompt box. The launch page shows which it is: **Click here to type** or **Keyboard on**.

1. Type **compare laptops** and press Enter. Watch the heading, table, chart and controls arrive as the OpenUI program streams.
2. Press Down twice and Enter. Both the chart and the table now show only models with 16 GB or more.
3. Type **make it a line chart** and press Enter. The filter stays applied.
4. Type **/chart** to search the catalog, or **/history** to revisit a program. Select with Up or Down and press Enter.

![Chrome with a horizontal layout in a shallow bottom dock](assets/console-dock.png)

### Keyboard guide

| Key or request | Result |
| --- | --- |
| 1–9 | Press the button, tile or option with that number. With more than nine on screen, type two digits, such as 2 then 1. Digits after other text are ordinary input. |
| Ctrl K or Command K | List every action on the screen. Type to filter, then press Enter. |
| Up, Down, Tab, Shift Tab | Move between templates or controls. |
| Enter | Send a request, run a button, edit a field or save a value. |
| Left, Right | Move the caret, choose an option or adjust a slider. Press Enter to apply an option. |
| Page Up, Page Down | Read another page of output or source code. |
| Alt Left, `/back`, ‹ Back | Return to the previous answer as you left it, with its filters and typed values. |
| Escape | Stop a stream, cancel an edit or leave a selection. Press it with an empty prompt and no selection to pause. |
| `/` | Search commands, templates and 82 component names. |
| `/templates`, `/source`, `/history` | Browse examples, inspect the program or rerun one of the last 25 programs. History lives in memory and reruns start with initial values. |
| `/compact`, `/standard`, `/wide` | Switch to plain text, normal graphics or larger graphics. |
| `plot orders: Mon 12, Tue 25, Wed 19` | Build a table and chart from your own values. |
| `radar chart and table`, then `add a slider` | Combine examples, then patch the running program. |
| `book a workshop` | Try required fields, a choice, seat count and confirmation. No email is sent. |
| `edit inventory` | Edit a quantity, then save or discard the change. |
| `portfolio` | Switch tabs and open the fee details. |
| `api health` | Change the region to run a simulated latency check. |

<img src="assets/console-catalog.png" width="49%" alt="Keyboard search for charts"> <img src="assets/console-booking.png" width="49%" alt="Form with the seat slider selected">

The demo answers the six templates, component names and data plots locally, with fictional sample data. Anything else, such as **compare the planets by size and moons**, streams from Gemini on the hosted demo, and follow-ups such as **only the gas giants** edit that program. Offline copies and `npm run dev` have no model and keep the local answer. You can also paste a complete program starting with `root =` into the live prompt. Use sample data only. DevTools keeps command history and may retain logged values.

### Live data with Monid

On the hosted demo, some requests fetch real public data through [Monid](https://monid.ai), a pay-per-call data gateway. Gemini then draws only those rows as a chart and a table. Pick one in the page's **Live data** section, or **GitHub PRs by…** or **Trending repos** on the Console's start screen. A template that needs a name leaves its request in the Console's composer, so you type the handle or city and press Enter. You can also type one of these:

| Ask for | Monid endpoint | Price per call |
| --- | --- | --- |
| `my GitHub PRs`, `merged PRs by torvalds` | `anyapi /github.search_issues` (GitHub search `author:<user> is:pr`) | $0.0024 |
| `trending rust repos this week` | `anyapi /github.trending_repositories` | $0.0012 |
| `Hacker News`, `show HN` | `litescrape /hackernews/stories` | $0.00015 |
| `top posts on r/programming`, `r/rust this week` | `anyapi /reddit.subreddit_posts` | $0.00032 |
| `weather in Tokyo` | `crawl4ai /open-meteo/forecast` | $0.00095 |

[api/_tools.ts](api/_tools.ts) matches these requests with keyword rules and trims each answer to at most 30 rows of short fields. [api/_monid.ts](api/_monid.ts) makes the call, polls runs that answer 202 and turns failures such as a low balance (402) or a timeout into a short notice instead of an error. To protect the demo's credits, every call carries a `maxCost` that Monid enforces and a 20–25 second timeout. Each server instance starts at most 6 paid calls a minute and 60 an hour, and identical calls share one result for five minutes. Offline copies explain where to try live data.

### Deploy with a live model

The repository deploys to Vercel as is. [vercel.json](vercel.json) builds the site, and [api/generate.ts](api/generate.ts) streams OpenUI Lang from Gemini. The key stays on the server.

| Environment variable | Value |
| --- | --- |
| `GEMINI_API_KEY` | Required. A Google AI Studio key. Without it, free-form requests keep the local answer. |
| `GEMINI_MODEL` | Optional. Defaults to `gemini-3.1-flash-lite`, which starts streaming in about a second. A busy model is asked again twice, moving through the chosen model, the default and `gemini-3.5-flash-lite`. An answer the model stops in the middle of ends with a `# openui-console: the model stopped before finishing` comment line, which the page reports. |
| `MONID_API_KEY` | Optional. A [Monid API key](https://app.monid.ai/access/api-keys) for live data. Without it, live data requests answer with a short notice. |
| `MONID_GITHUB_USER` | Optional. The GitHub username for "my GitHub PRs". Without it, ask for "PRs by octocat" with a real username. |

The function sends the OpenUI system prompt from the reference library, plus a short note about the Console, and returns plain text. A test regenerates and checks that prompt.

## Install the renderer

Run `npm run build` and `npm pack` in this repository, then install the resulting tarball in your app. The package is not published to the npm registry.

```sh
npm install /path/to/openui-console-0.7.8.tgz
```

The following example runs in a browser ES module. It uses the same chat renderer as the demo, with a local OpenUI program that changes a counter. In the Console, run `await chat.ask('Counter')`, then `await chat.ask('Add one')`. To use the keyboard, click the document body once in this dedicated example page.

```js
import { createConsoleChat } from 'openui-console'

const chat = createConsoleChat({
  // Optional. Called before a request once 150 frames have piled up.
  clear: () => console.clear(),
  templates: [{ label: 'Counter', prompt: 'Counter' }],
  respond: () => ({
    source: `root = Card([title, Buttons([next])])
$n = 1
title = CardHeader("Count " + $n)
next = Button("Add one", @Set($n, $n + 1))`,
  }),
})
window.chat = chat
chat.attach(window)
document.addEventListener('click', chat.start)
chat.menu()
```

Each update appends one new message instead of clearing the Console. A clear blanks DevTools for 100 to 500 ms, which is the flicker. Every message starts with a transparent spacer that makes it about as tall as the Console, and the Console stays scrolled to the bottom, so the newest screen covers the earlier ones. Scroll up to step through them. The optional `clear` callback only releases old frames, and only between requests. Pass `clickable: false` to always draw the picture.

Use `chat.destroy()` to release the keyboard listeners and renderer. Remove the host's click listener with `document.removeEventListener('click', chat.start)`. For ordinary incremental logs, use `createConsoleUI()`. That adapter prints changed rows, tables and charts without taking over the keyboard or clearing the Console.

For a plain HTML host, use the browser build.

```html
<script src="./dist/openui-console.global.js"></script>
<script>
  const ui = OpenUIConsole.createConsoleUI()
  ui.render('root = TextContent("Hello from DevTools")')
</script>
```

### Stream from your own backend

Replace the example's `respond` callback with a function that returns an async iterable of OpenUI Lang. Keep provider keys on your server. Generate the model instructions there with `library.prompt({ bindings: true })`. Decode provider-specific JSON or SSE on the server and send plain UTF-8 OpenUI Lang.

```js
async function respond(text, previous, signal) {
  const response = await fetch('/api/openui', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, previous }),
    signal,
  })
  if (!response.ok || !response.body) throw Error('No OpenUI stream')
  return { source: response.body.pipeThrough(new TextDecoderStream()) }
}
```

Escape aborts the supplied signal. [api/generate.ts](api/generate.ts) is a complete Gemini version of this endpoint.

### Send errors back to the model

The renderer draws what it can and never guesses what a model meant. Instead, it can return the errors to the model that wrote the program. Add a `correct` callback. If an answer has errors, the chat calls it once with a request that lists each error, the statement it is in and the component's signature. The fixed statements you return are merged into the program by name, so the screen and its state stay. Return `{}` to keep the answer and show its errors.

```js
async function correct(request, program, signal) {
  const response = await fetch('/api/openui', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: request, previous: program, fix: true }),
    signal,
  })
  if (!response.ok) return {}
  return { patch: await response.text() }
}
```

If the fix has more errors than the answer, the chat keeps the answer.

## Renderer track

| Criterion | Evidence |
| --- | --- |
| Spec coverage | The official lang-core 1.3.0 runtime runs the [59 OpenUI 1.0 cases](conformance/README.md). All 12 interaction cases also run through the console adapter. A separate [catalog suite](test/catalog.test.ts) renders an example for each of the 82 components in the reference `openuiLibrary` 0.20.3. |
| Streaming quality | [Regression tests](test/console.test.ts) compare one-character streams with batch output. They check out-of-order references, multi-line calls, duplicate content, transport failure and stale streams. The [chat tests](test/chat.test.ts) check cancellation, keyboard input, source edits and output escaping. |
| Code quality | Strict TypeScript, a swappable console target, a standalone browser build, pinned fixtures with hashes, chart sanitization tests and an [offline Chromium check](scripts/smoke.mjs). CI runs the same commands on pushes and pull requests. |

### Boundaries

- Chrome accepts the renderer's SVG as a styled Console background. Other browsers may suppress it. Run `ui.mode("compact")` at the native prompt for plain text. The keyboard path uses ordinary key events and paste. For input methods that require composition, paste the finished text.
- DevTools owns mouse events and keyboard focus. Buttons are clickable only with custom formatters enabled. Chrome runs a formatter button by opening it and always paints its disclosure arrow on top, so each button shows a small arrow in its left padding. In picture mode, use the keyboard. The demo estimates the dock and Console width from the window size. Narrow panes may shrink text or wrap buttons. Widen the Console or switch to plain text.
- If you scroll up, DevTools stops following new messages. Scroll back to the bottom to see the current screen.
- Tabs and accordions expose selected content. Modals appear inline. Markdown supports basic headings and emphasis. Remote images appear as descriptions and URLs to avoid automatic network requests. Long labels may be shortened. Inspect `ui.frame` and `ui.source` for full values.
- Tool calls use the functions you supply. Treat generated programs as untrusted. Restrict tool permissions. Handle events such as `open_url` in your own `onAction` callback. No generated JavaScript runs.

## Verify the build

```sh
npm test
npm run build
npx playwright install chromium --only-shell
npm run smoke
npm pack
```

The build writes the browser script and typed ES module to `dist/`, the web app to `site/`, and a single-file offline copy to `site/openui-console.html`. Set `CHROMIUM_PATH` to use an existing Chromium executable for the smoke test.

[Read the walkthrough](docs/learn.md) for the event flow, stream algorithm and experiments. [MIT license](LICENSE). See [NOTICE](NOTICE) for upstream material.

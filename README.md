<img src="assets/icon.svg" width="44" alt="">

# OpenUI Console

Render OpenUI Lang inside the browser’s DevTools console. Stream a dashboard, change a filter, submit a form or run a tool without mounting a component on the page.

[Download the offline playground](https://github.com/Vikas-Maur/openui-console/releases/latest/download/openui-console.html) · [Browser script](https://github.com/Vikas-Maur/openui-console/releases/latest/download/openui-console.global.js) · [How it works](docs/learn.md) · [Conformance results](conformance/README.md)

## Try it in Chrome

1. Open the downloaded HTML file. No server, account, API key or extension is required.
2. Open the Console with **Ctrl Shift J** on Windows/Linux or **Option Command J** on macOS. Type `ui.replay()` to see the current frame.
3. Expand **Actions** and click the `(…)` next to **monthly**. Watch the chart and table change. The same action is available as `await ui.click("monthly")`.

These are captures of Chromium DevTools with the sidebar closed and open. The chart scales with the space available. Chrome may hide native table columns. Use `ui.mode("compact")` to read each row as labeled text.

<img src="assets/devtools.png" width="49%" alt="Chromium Console with a traffic chart, native table and expanded getter actions"> <img src="assets/sidebar.png" width="49%" alt="The same console with its sidebar open, a smaller chart, and fewer visible table columns">

### Run an example

Type these in the playground’s DevTools console.

```js
await ui.ask("compare laptops")
await ui.click("ram")
ui.help()
```

`ui.ask` matches keywords to six local examples with fictional data. It simulates model delivery by sending small chunks. The renderer accepts arbitrary OpenUI Lang via `ui.render` or `ui.stream`. The playground editor and mirror are optional. The standalone library works on an empty page.

| Playground command | What happens |
| --- | --- |
| `ui.demo("Traffic", true)` | Stream a dashboard. Switch between 7 and 30 days. |
| `ui.demo("Booking")` | Try `ui.fill("email","you@example.org")`, `ui.fill("topic","tools")`, then `await ui.click("submit")`. The booking stays local. |
| `ui.demo("Portfolio")` | Switch tabs with `ui.click("returns")` or open the fees accordion with `ui.click("fees")`. |
| `ui.demo("Inventory")` | Edit a cell with `ui.fill("stock.a.qty", 9)`, then `ui.click("stock.save")`. |
| `ui.demo("Queries")` | Change region with `ui.click("west")`. A local asynchronous tool returns the new latency. |
| `ui.component("RadarChart")` | Run a catalog example. The Guide has searchable signatures and examples for all 82 names. |
| `ui.keys()` | Focus the page and use arrow keys and Enter. Escape exits. Keys typed into DevTools stay in DevTools. |

## Install the renderer

Use the release tarball with an ESM project. The package has not been published to the npm registry.

```sh
npm install https://github.com/Vikas-Maur/openui-console/releases/download/v0.1.0/openui-console-0.1.0.tgz
```

```js
import { createConsoleUI } from 'openui-console'

const ui = createConsoleUI()
ui.render(`root = Card([title, Buttons([next])])
$n = 1
title = CardHeader("Count " + $n)
next = Button("Add one", @Set($n, $n + 1))`)
await ui.click("next")
```

For a plain HTML page, put the downloaded script beside your page and use its global export.

```html
<script src="./openui-console.global.js"></script>
<script>
  window.ui = OpenUIConsole.createConsoleUI()
  ui.render('root = TextContent("Hello from DevTools")')
</script>
```

### Stream from your own backend

Generate the model instructions with `library.prompt({bindings:true})` on the server. Keep provider keys there. Return a response body of plain UTF-8 OpenUI Lang. Decode provider-specific JSON or SSE envelopes on your server first.

```js
const response = await fetch("/api/openui")
if (!response.ok || !response.body) throw new Error("No OpenUI stream")
await ui.stream(response.body.pipeThrough(new TextDecoderStream()))
```

The URL above is an integration example. No model server ships with the playground.

## Renderer track

| Criterion | Evidence |
| --- | --- |
| Spec coverage | The official lang-core 1.3.0 runtime runs the [59 OpenUI 1.0 cases](conformance/README.md). All 12 interaction cases also run through the console adapter. A separate [catalog suite](test/catalog.test.ts) renders an example for each of the 82 components in the reference `openuiLibrary` 0.20.3. |
| Streaming quality | [Regression tests](test/console.test.ts) compare one-character streams with batch output. They check out-of-order references, multi-line calls, duplicate content, transport failure and stale streams. The renderer waits for a table’s columns and never clears the host console. |
| Code quality | Strict TypeScript, a swappable console target, a standalone browser build, pinned fixtures with hashes, chart sanitization tests and an [offline Chromium check](scripts/smoke.mjs). CI runs the same commands on pushes and pull requests. |

### Boundaries

- The console appends new messages. Updates print changed blocks. Previous output remains visible. `ui.replay()` prints the current frame together.
- Layout is linear. Tabs and accordions expose the selected content. Modals render inline. Markdown has basic headings and emphasis. Icon names appear as text. Remote images appear as descriptions and URLs to avoid automatic network requests. Local base64 PNG, JPEG, GIF and WebP images below the size cap can render inline.
- Chrome supports styled SVG backgrounds. Other consoles may only show text. Use `ui.mode("compact")` for a text-first display or `ui.mode("wide")` for larger charts. Numeric summaries are available under **Chart data**.
- Controls use commands or explicit getter invocation. A colored label itself has no DOM click handler. Browser prompts are for demo input only. Never enter secrets into a console. The runtime ignores model-provided regex rules and stores dates as ISO calendar strings.
- Tool calls use the functions you supply. Treat generated programs as untrusted. Restrict tool permissions. Handle events such as `open_url` in your own `onAction` callback. No generated JavaScript runs.

## Build from source

Use Node.js 24 and npm.

```sh
git clone https://github.com/Vikas-Maur/openui-console.git
cd openui-console
npm ci
npm run dev
```

```sh
npm test
npm run build
npx playwright install chromium --only-shell
npm run smoke
npm pack
```

The build writes the browser script and typed ES module to `dist/`, the web app to `site/`, and a single-file offline copy to `site/openui-console.html`. Set `CHROMIUM_PATH` to use an existing Chromium executable for the smoke test.

[Read the walkthrough](docs/learn.md) for the event flow, stream algorithm and experiments. [MIT license](LICENSE). See [NOTICE](NOTICE) for upstream material.

<img src="assets/icon.svg" width="44" alt="">

# OpenUI Console

Render OpenUI Lang inside the browser’s DevTools console. Stream a dashboard, change a filter, submit a form or run a tool without mounting a component on the page.

[Live playground](https://openui-console.vercel.app) · [Download the offline playground](https://github.com/Vikas-Maur/openui-console/releases/latest/download/openui-console.html) · [Browser script](https://github.com/Vikas-Maur/openui-console/releases/latest/download/openui-console.global.js) · [How it works](docs/learn.md) · [Conformance results](conformance/README.md)

![The monochrome landing page with a rotating ASCII knot and the Chrome shortcut](assets/landing.png)

## Try it in Chrome

1. Open the [live demo](https://openui-console.vercel.app) or the [offline file](https://github.com/Vikas-Maur/openui-console/releases/latest/download/openui-console.html). Press **Ctrl Shift J** on Windows or Linux, or **Option Command J** on macOS.
2. In the Console, expand the triangle beside **Examples**. Click the `(…)` beside **Laptops**. Chrome invokes a getter that runs the example. The three models and their prices appear in a table and chart.
3. Expand **Controls** and click the dots beside **16 GB or more**. The new table has two rows. If Chrome held your scroll position, scroll down to the latest output.
4. Open **Menu → Examples → Booking**. Use **Edit email**, pick a workshop, increase the seat count and confirm. Use a sample address. The form runs locally and sends no email.

For clickable cards, press **F1** in DevTools, choose **Preferences → Console → Enable custom formatters**, then reload the page. Now you can click the labels directly. Open **Chart data** or **Table** to inspect the numbers. Each action runs once per card. Use the latest card after each change.

![A filtered laptop comparison inside Chrome DevTools](assets/interactive.png)

<img src="assets/compare.png" width="49%" alt="Console with the table expanded above the chart"> <img src="assets/booking.png" width="49%" alt="The booking form with choices and seat controls inside DevTools">

### Explore the console

- **Explore → Ask** accepts requests such as “compare laptops” or “show me a radar chart”. It matches six demos by keyword and 82 component examples by name, then streams the program in small chunks. All sample data is fictional. No model, server or API key is involved.
- **Explore → Components** searches the catalog. Select a match to see its signature and run its example.
- **Menu → Source** prints the current program. Use **Edit statement** to replace a named statement or enter a new `root` to start over. **Stream** runs the program again with a **Stop** control.
- **Menu → Tools** offers larger charts and a text-only mode. **Clear on update** asks before enabling automatic clearing of the entire console. Chrome's **Preserve log** can prevent clearing.

You can use the menus without typing JavaScript. To recover the start menu after clearing the console, enter `ui.menu()` or reload the page.

| Playground command | What happens |
| --- | --- |
| `ui.demo("Traffic", true)` | Stream a dashboard. Switch between 7 and 30 days. |
| `ui.demo("Booking")` | Try `ui.fill("email","you@example.org")`, `ui.fill("topic","tools")`, then `await ui.click("submit")`. The booking stays local. |
| `ui.demo("Portfolio")` | Switch tabs with `ui.click("returns")` or open the fees accordion with `ui.click("fees")`. |
| `ui.demo("Inventory")` | Edit a cell with `ui.fill("stock.a.qty", 9)`, then `ui.click("stock.save")`. |
| `ui.demo("Queries")` | Change region with `ui.click("west")`. A local tool checks simulated p95 latency against a 50 ms target. |
| `ui.component("RadarChart")` | Run a catalog example. Use Explore → Components to search all 82 names. |
| `ui.menu()` | Print the examples and tools again. |

## Install the renderer

Use the release tarball with an ESM project. The package has not been published to the npm registry.

```sh
npm install https://github.com/Vikas-Maur/openui-console/releases/download/v0.4.0/openui-console-0.4.0.tgz
```

```js
import { createConsoleUI } from 'openui-console'

const ui = createConsoleUI({ interactive: true })
ui.render(`root = Card([title, Buttons([next])])
$n = 1
title = CardHeader("Count " + $n)
next = Button("Add one", @Set($n, $n + 1))`)
await ui.click("next")
```

The playground enables `interactive`. The standalone library defaults to plain console output. When enabled, the library registers a formatter that only recognizes objects it created. Use it for local actions. Treat opening a control as executing code. Keep irreversible operations behind separate confirmation in the host.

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

- The console appends new messages. Native output prints changed blocks. Interactive output prints a fresh card. The library leaves log history intact. `ui.replay()` prints the current frame together.
- Layout is linear. Tabs and accordions expose the selected content. Modals render inline. Markdown has basic headings and emphasis. Icon names appear as text. Remote images appear as descriptions and URLs to avoid automatic network requests. Local base64 PNG, JPEG, GIF and WebP images below the size cap can render inline.
- Chrome supports styled SVG backgrounds. Other consoles may only show text. Use `ui.mode("compact")` for a text-first display or `ui.mode("wide")` for larger charts. Numeric summaries are available under **Chart data**.
- Custom formatters use Chrome disclosures. The fallback supports commands and explicit getter invocation. Browser prompts are for demo input only. Never enter secrets into a console. The runtime ignores model-provided regex rules and stores dates as ISO calendar strings.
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

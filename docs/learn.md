# How OpenUI Console works

A renderer translates a description of an interface into something a person can see and use. Our input is OpenUI Lang. Our output is a sequence of browser console calls. A language model can write the input, but we can also write it ourselves. That makes the renderer easy to test.

Open the [demo](https://openui-console.vercel.app) in desktop Chrome and press **Ctrl Shift J** or **Option Command J**. The page runs the script that registers `window.ui` and prints the menus. Once you see the Console, you can work entirely there.

## Try one request without JavaScript

Open the triangle next to **Explore** and click the dots beside **Ask**. With custom formatters enabled, click **Ask** directly. Enter **compare laptops** in the browser prompt.

[console.ts](../demo/console.ts) receives the text. [requests.ts](../demo/requests.ts) first looks for a component name. For example, "show a radar chart" becomes `radarchart` and matches `RadarChart`. If that fails, [examples.ts](../demo/examples.ts) looks for keywords such as "laptops". An unmatched request leaves the current program in place. This local lookup cannot invent a new interface or fetch current prices.

Wait for the stream to finish. Choose **Menu → Source** to see the current OpenUI program. Find the following statements.

```text
$pro = false
ram = Button("16 GB or more", @Set($pro,true))
```

Open the latest **Controls** and select **16 GB or more**. The declaration supplies the initial value. The button changes the value in memory, so the source still says `false` after the click. You can inspect the current value with `ui.state.$pro`. The expressions for names, memory and prices read that same variable. The table and chart update together.

```text
"compare laptops" → Laptops example → OpenUI source → console table and chart
                                            ↑                    │
                                       $pro = true ← ram ← click filter
```

Chrome owns the DevTools keyboard and the settings for custom formatters. Page JavaScript cannot switch them on or capture DevTools keystrokes. That is why the demo logs objects with getters, offers optional formatted buttons and opens a browser prompt for free text. A getter is a JavaScript property that runs a function when read. Clicking its dots explicitly asks Chrome to read it.

<img src="../assets/sidebar.png" width="49%" alt="Native Chrome console showing expandable menus"> <img src="../assets/devtools.png" width="49%" alt="Chrome console with formatter buttons enabled">

### What draws the landing page?

The landing page has one decorative canvas. [knot.ts](../demo/knot.ts) samples a curve called a trefoil and sweeps a circle along it to create a tube. At each point, a surface normal gives the direction the tube faces. The animation rotates the points and their normals. When several points land in the same character cell, the one closest to you wins. The angle between the normal and a light source sets the brightness. A bright patch gets a dense character like `@`, and a dark one gets a dot. The page draws a still frame when reduced motion is enabled. This code runs independently of the renderer and never draws the OpenUI output.

## 1. Start with a string

```js
ui.render('root = CardHeader("Departures", "Platform 2")')
```

The text inside the quotes belongs to OpenUI Lang. JavaScript passes that string to the renderer. The parser reads `CardHeader` as a component name and looks up its arguments. The first one is the title and the second is the subtitle.

```text
CardHeader("Departures", "Platform 2")
                 ↓
{ typeName: "CardHeader", props: { title: "Departures", subtitle: "Platform 2" } }
```

That abbreviated object is an **element node**. A node can contain other nodes. The collection forms a tree. A card with a header and a table has a parent and two children.

The parser gets those argument names from [the component spec](../src/spec.json). We exported it once from OpenUI’s reference library with [a small script](../scripts/spec.mjs). The browser loads the data without importing React. [library.ts](../src/library.ts) also restores the binding annotations that JSON Schema drops. A bound input needs to know which variable it can write to, even if two variables currently have the same value.

## 2. Turn a tree into console output

Inspect `ui.frame.blocks`. The header produces two entries, one heading and one muted subtitle.

```text
OpenUI source → element tree → display blocks
```

[layout.ts](../src/layout.ts) walks the tree. It translates a header into text, combines column arrays into rows for a table, and asks [charts.ts](../src/charts.ts) for a chart. The resulting **frame** holds display blocks and a separate list of controls. Each control has an ID and a function to run.

```text
OpenUI source → element tree → display blocks → console.log / console.table
```

[output.ts](../src/output.ts) owns the native output. The demo reads the same frame to decide when to print the next console menu. You can remove the demo directory and still use the renderer on a blank page.

Try a console styling instruction directly.

```js
console.log("%c%s", "color:#a78bfa;font-weight:bold", "Departures")
```

The first argument is a format string. The browser reads `%c` as a CSS argument and `%s` as text. Passing the generated text separately means an accidental format code in a component label stays data.

## 3. Make it respond

```js
ui.render(`root = Card([title, Buttons([add, reset])])
$count = 1
title = CardHeader("Passengers " + $count)
add = Button("Add passenger", @Set($count, $count + 1))
reset = Button("Start over", @Reset($count))`)
await ui.click("add")
ui.state
```

You should see **Passengers 2**. Here is what changed.

```text
OpenUI source → element tree → display blocks → DevTools
                     ↑                             │
                  $count ← @Set ← ui.click("add") ─┘
```

- `add` names a statement. The renderer uses that name as the button ID. `ui.help()` lists the active IDs. You can also use a label or a one-based control number.
- `$count` is state. Its current value lives in a store owned by the OpenUI runtime. The declaration supplies the starting value. `@Reset` restores it.
- [index.ts](../src/index.ts) finds the control and calls its function. The runtime evaluates `@Set`, updates the store and notifies subscribers. A microtask groups notifications before the next paint.
- The initial paint reads the runtime again after mounting and committing. This gives the runtime time to seed declared defaults before our first log entry. Otherwise we could print a wrong value and have no way to remove just that line.

Run `ui.patch('title = CardHeader("Group size " + $count)')`. The label changes and the count stays at 2. A patch merges statements into the current program. A new `ui.render` starts a fresh session.

### Why the mouse works

A browser page cannot attach an HTML click listener to a line in DevTools. Chrome does let a page describe how to display a JavaScript object. This is called a **custom formatter**. Open DevTools, press **F1**, choose **Preferences → Console → Enable custom formatters**, then reload and select Laptops in the Console.

[formatters.ts](../src/formatters.ts) builds a card using JSONML, a tree of arrays. For example, `["span", {}, "All models"]` describes a text label. Chrome accepts a small set of tags and styles. It controls the actual layout. Each clickable control uses a separate nested object.

```text
Chrome asks for the card header → the formatter returns the visible layout
```

Chrome also asks if the nested object has a body. A yes lets you open that object by clicking its label. The formatter keeps a WeakMap of objects it created. For unrelated objects it returns null without reading their properties.

```text
Click "16 GB or more" → Chrome asks for its body → the formatter queues the filter
```

For a button the formatter consumes the callback once and schedules it after the inspector finishes reading. For a table, the body is just data. This is why expanding the table leaves the filter alone. Choice fields supply their values to the same field adapter as `ui.fill`. A slider supplies steps. Free text goes through a browser prompt.

```text
Click "16 GB or more" → open → run the filter → $pro becomes true → fresh card
```

Chrome caches the first expansion. The renderer prints a new card and retires the old controls. It checks both the current menu and the program revision. A late click cannot run a control in a replacement program. A script that reads an action property can also run it, so use sample data and keep real side effects behind host permission checks.

If Chrome skips the formatter, the renderer falls back to ordinary console calls and an object with **getters**. A getter is a property that runs a function when read. Expand **Controls** and click the dots beside an entry to read it. The demo checks whether Chrome formatted its previous menu. When it did, the renderer prepares a complete interactive card. Otherwise it prints the controls after the native chart or table so they stay within reach.

By default, old output stays in the Console. For a dedicated demo, **Clear on update** lets the playground call `console.clear()` before each completed update. This affects all console messages. The library never clears the console itself. Keep that option off when debugging other code.

## 4. Stream an answer in pieces

```js
async function* answer() {
  yield 'root = Card([h, t])\n'
  yield 'h = CardHeader("Seat'
  await new Promise(resolve => setTimeout(resolve, 500))
  yield 's")\nt = Table([names, prices])\n'
  yield 'names = Col("Seat", ["A", "B"])\n'
  await new Promise(resolve => setTimeout(resolve, 900))
  yield 'prices = Col("Price", [20, 25])'
}
await ui.stream(answer())
```

An async generator returns pieces over time. The first chunk names `h` and `t` before their definitions arrive. These are **forward references**. The next chunk ends inside a quoted word. Printing each chunk immediately would put broken syntax in the console.

The stream loop buffers text through a newline and checks whether the expression is balanced. The final pass accepts a last line without a newline. OpenUI’s streaming parser resolves the available references. [stream.ts](../src/stream.ts) also tracks which statements depend on missing values. The header can appear while the table is waiting for prices. Without this check the runtime could return a valid-looking one-column table, and the console would keep both versions.

During streaming the printer counts matching blocks from the previous frame. This matters when an earlier sibling arrives late. If the previous frame contained B and the next contains A, B, the printer adds A once. If the next contains A, B, B, it adds the second B. After the stream finishes, ordinary interactions compare blocks by their position. Use `ui.replay()` whenever you want a full snapshot in source order.

Controls stay locked during generation. Starting a new render supersedes stale chunks. If the iterator throws, the renderer discards the partial form. The host supplying a network stream still owns network cancellation.

## 5. Reproduce the narrow console problem

Run `ui.demo("Traffic")`. Open the console sidebar and resize DevTools. Page JavaScript cannot read the width of the DevTools message column. A picture assembled from carefully spaced text can wrap one row at a time when that column shrinks.

Our chart is one SVG image. The chart code calculates the axes and paths, escapes labels and encodes the SVG as UTF-8 bytes and then base64. We tested percent-encoded URLs too. Chromium stripped the percent-encoded image from its console CSS. Base64 worked.

The printer gives a single styled space percentage-based padding with a pixel ceiling. The background uses `contain`, which scales the image to fit. The DevTools layout engine knows the available width even though our page cannot measure it. Small panes still make labels hard to read.

```js
ui.mode("compact")
ui.mode("standard")
ui.mode("wide")
```

Compact mode prints chart summaries and labeled rows. The native fallback uses console tables for inspection and column sorting. A formatted card with a chart tucks its table behind a disclosure to save space. The tradeoff is that Chrome controls how many columns fit.

## 6. Follow a form and an asynchronous tool

```js
ui.demo("Booking")
await ui.click("submit") // expected to reject while required inputs are empty
```

Then run these lines separately.

```js
ui.fill("email", "reader@example.org")
ui.fill("topic", "tools")
await ui.click("submit")
ui.state
```

[fields.ts](../src/fields.ts) converts input into field values. A bound input writes to a state variable. An ordinary field writes under the form name. Submitting checks that form’s fields before calling the runtime. The booking action updates local state and emits an event to the host. The demo sends no email. Use sample data because browser console history can retain what you type.

Run `ui.demo("Queries")`, wait for the first result, then run `await ui.click("west")`. The [demo tool](../demo/console.ts) waits 350 ms and returns a simulated latency together with the region it measured. East meets the 50 ms target at 24 ms. West exceeds it at 61 ms.

The runtime can retain the previous response while it fetches the next one. That once made the new region appear to have the old latency. Look at the first line of the [example](../demo/examples.ts). It checks whether `data.region == $region`. While those differ, it only shows a loading message. This also prevents printing a redundant set of controls during loading. The [regression test](../test/console.test.ts) holds the response open and checks the intermediate frame before completing it.

## 7. Read the results like a reviewer

The [official fixture format](../conformance/fixtures/1.0/README.md) separates a program’s evaluated result from what happens when someone interacts with it. We check 59 upstream cases and replay the 12 with interactions through both a reference driver and this console adapter. Multiple checks use the same source case. The [conformance report](../conformance/README.md) explains the counts.

The upstream fixtures use a small test library. Our [catalog tests](../test/catalog.test.ts) instead run one example for every name in the 82-component reference catalog. Some names are helpers such as `Series` inside a chart. Passing these examples establishes a working rendering path for each name. It cannot establish every combination of props or pixel parity with a web layout.

To make a small change yourself, try `ui.component("PieChart")`. Open **Menu → Source**. Choose **Edit statement** and enter `root = RadialChart(["Direct","Search","Social"],[45,33,22])`. The data stays the same. The component name selects a different drawing algorithm.

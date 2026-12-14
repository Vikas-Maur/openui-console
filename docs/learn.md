# How OpenUI Console works

A renderer translates a description of an interface into something a person can see and use. Our input is OpenUI Lang. Our output is a sequence of browser console calls. A language model can write the input, but we can also write it ourselves. That makes the renderer easy to test.

Open the [demo](../README.md#run-the-demo) in desktop Chrome and press **Ctrl Shift J** or **Option Command J**. The script registers `window.ui` and `window.ask`. All generated output goes to the DevTools Console.

## Follow one request

Type `` ask`compare laptops` `` at Chrome's native prompt. To see the live keyboard experience, click the page once, type **compare laptops** and press Enter. That gives the host page keyboard focus. Chrome doesn't expose DevTools keystrokes to page scripts.

[console.ts](../demo/console.ts) wires the demo to [chat.ts](../src/chat.ts). The chat checks for a local command or a matching control, then asks the configured responder for a program. [requests.ts](../demo/requests.ts) can combine examples and create charts from supplied data. For laptops it selects the [comparison template](../demo/examples.ts). It streams the statements, whether you clicked a tile or used the keyboard.

Press Down twice, then Enter. Type **/source** to inspect the program.

```text
$pro = false
ram = Button("16 GB or more", @Set($pro,true))
```

The declaration supplies the initial value. The action changes the live store, so the source still says `false`. Inspect `ui.state.$pro` at the native prompt. The same value filters the arrays for laptop names, memory and prices. Both the table and chart change in one frame.

Type **make it a line chart**. The responder supplies a patch. The runtime merges the statements into the current program and retains the filter. Opening a program from **/history** instead starts a new runtime with the recorded source.

![An OpenUI response in Chrome DevTools](../assets/console-chat.png)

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

[output.ts](../src/output.ts) owns the native output. The keyboard renderer consumes the same frame through `onFrame`. You can remove the demo directory and still use the renderer on a blank page.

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

### How the keyboard reaches a control

[chat.ts](../src/chat.ts) tracks a control index, an option index and an input buffer. The host opts in with `attach(window)`. The page's own focus event turns the keyboard on, and blur pauses it, so a click anywhere on the page is enough. While the page has no focus, the input box is dimmed and has no caret. The page itself shows the state: it combines the window size, its own key presses and whether DevTools drew the last screen as a clickable card to tell whether the Console is open, then says **Click here to type** or **Keyboard on**. Moving the selection changes the highlight. Pressing Enter finds the current control and calls `ui.click` or `ui.fill`. An edit stays in the buffer until Enter commits it. Escape discards the draft.

Tab works, but it takes many presses on a busy screen. So the chat also lists everything pressable on the screen in reading order: tiles, buttons, each option of a choice, sliders and text fields. The same list numbers the hint badges and fills the **Ctrl K** palette. With nine or fewer targets a digit presses one directly. With more, every badge has two digits, so a single digit is never ambiguous. Badges appear only while the prompt is empty, so digits inside a request stay text.

[screen.ts](../src/screen.ts) lays out text, table cells, charts and controls in one SVG. Long responses get pages. Moving to a control selects the page that contains it. A shallow bottom dock puts the composer and two output columns side by side. Chrome scales the single background as the Console changes width. The clickable card pages too. In a bottom dock it fills two columns to the Console's height, keeps each heading with what follows it, and adds **Previous** and **Next**, so every button stays in view and a click never lands on a screen scrolled out of sight.

### Why the screen doesn't flicker

A Console message can't change after it's logged. The first version cleared the Console and logged a new picture on each keystroke. Recorded at 60 frames per second, each clear left DevTools blank for 130 to 500 ms. That was the flicker. Appending without clearing left no blank frames.

So every update appends one message: a transparent spacer with the screen at its bottom, together about as tall as the Console. The page estimates that height from how much of the window DevTools took, and the spacer errs a little tall. DevTools keeps the view scrolled to the newest message, so the new screen covers the old ones, and scrolling up steps through earlier screens with only a small gap. Without an estimate, the spacer falls back to `vh`, which inside DevTools is the whole window. Chrome doesn't tell the page how big the Console is, but CSS can use it. The picture width is `min(620px, 98%, (100vh - 100px) / ratio)`, so it fits the column and the visible height.

### How clicks reach a control

DevTools never sends mouse events to the page. Chrome's custom formatters are the exception. When that setting is on, Chrome asks the page to describe an object as limited HTML called JSONML. An object nested inside that output becomes a disclosure. Opening it asks the page for the object's body, and that request runs our code.

[card.ts](../src/card.ts) draws the same screen as JSONML, and every button is one of those objects. A click asks for the body. [formatters.ts](../src/formatters.ts) returns an empty body and queues the action. An empty body matters: if the clicked message grew, DevTools would stop following new messages. Click handlers act on the current program. If a control from an older screen no longer exists, the status line says so.

Chrome calls the formatter while the page logs, so the chat knows right away whether the setting is on. If it isn't, it logs the picture instead. If DevTools opens later and formats a stored message, the chat switches to buttons.

DevTools filters formatter styles. Probing it in Chrome showed that `width`, `height`, `display`, flex, `vertical-align`, `position`, `box-shadow`, `outline` and `opacity` are removed, while padding, margins, borders, backgrounds, fonts, `text-align` and `white-space` survive. So sizes come from struts: empty blocks with a fixed `padding-left`. A table cell or tile can't get narrower than its strut, which is how the template tiles get equal widths. A percentage `margin-right` caps the card's width. The page guesses the Console's width from the window, since DevTools takes the width or height the page lost when docked.

A button's header can be a whole block, so a tile is one large click target. Chrome paints the disclosure arrow on top of everything we draw, so the card places it inside each button's left padding, where it reads as a small marker. DevTools also floats each message's source link at the top right and squeezes formatter output beside it. A full-width `%c` spacer goes first, drops below the link, and leaves the whole column to the card.

### Where free-form answers come from

The local parser covers the templates and component names. On the hosted demo, anything else goes to [api/generate.ts](../api/generate.ts). The Vercel function sends the reference library's OpenUI system prompt to Gemini, turns its server-sent events into plain text and streams that back. The page treats it like any other OpenUI stream: the shell appears with the first line, then the chart and table fill in. A follow-up to a generated program sends that program along, and the model returns an edited version.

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

The chat goes one step further, because it redraws whole frames. When the unfinished statement is prose, such as a `TextContent` or a `MarkDownRenderer` inside a card, it draws that prose up to the last whole word, followed by a caret. Half-written numbers and lists still wait for their line. If a chunk ends between two arguments, the last drawable version stays on screen, so nothing blinks out. Models send text in bursts, so the chat also passes the stream through `smooth()`, which releases whole words on a steady 60 ms beat and speeds up whenever it falls behind. Blank lines in Markdown become paragraph gaps, and a paragraph that follows another one gets the same space.

Before the first chunk arrives, the screen already quotes the request and says it is thinking. Streaming no longer depends on keyboard focus, so a template clicked in DevTools streams too.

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

Compact mode prints chart summaries and labeled rows. For native tables with column sorting use the plain console adapter.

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

To make a small change yourself, try `ui.component("PieChart")`. Inspect `ui.source`, then run `ui.patch('root = RadialChart(["Direct","Search","Social"],[45,33,22])')`. The data stays the same. The component name selects a different drawing algorithm.

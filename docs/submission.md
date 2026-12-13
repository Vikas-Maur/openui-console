# Burn the Chat entry

| Field | Entry |
| --- | --- |
| Project | OpenUI Console |
| Track | Renderer |
| Stack | Browser DevTools Console, TypeScript, OpenUI Lang 1.0 |
| One line | OpenUI Console streams charts, forms and tables into Chrome DevTools and lets you update them from the keyboard. |
| Repository | https://github.com/Vikas-Maur/openui-console |
| Install and example | [README](../README.md#install-the-renderer) |
| Demo recording | [52 seconds, MP4, with captions](../assets/openui-console.mp4) |

## What the recording shows

The recording opens Chrome DevTools, streams a laptop comparison, filters both the table and chart, then changes the chart type while keeping the filter. It shows the component picker, form validation and a chart built from values typed at the prompt. The last screen shows its OpenUI source.

The renderer runs the OpenUI Lang runtime and draws one SVG per visible update using the Console's native styling support. The page receives keyboard events after a focus click. It displays none of the generated UI. The demo runs offline with sample programs. The package accepts live OpenUI streams.

## Evidence for judges

- [Spec coverage](../conformance/README.md) includes the 59 pinned OpenUI 1.0 cases and 12 interaction cases. A [separate suite](../test/catalog.test.ts) checks all 82 catalog examples.
- [Streaming tests](../test/console.test.ts) cover single-character chunks, forward references, missing columns, stale streams and transport failures.
- [Chat tests](../test/chat.test.ts) cover keyboard state, patching, pagination, escaping and cancellation. The [offline Chromium test](../scripts/smoke.mjs) drives all six templates and checks that no network request or input dialog is needed.

## Public post draft

I built OpenUI Console for @openuidev's Burn the Chat. Open Chrome DevTools, ask for a laptop comparison and filter the table and chart with the keyboard. The whole UI streams into the Console. No extension required.

https://github.com/Vikas-Maur/openui-console

## Publication

The [official rules](https://www.burnthechat.com/#panel-rules) require a YouTube or Loom URL. Publish the verified repository update and video before entering those links. Save the build, then share the public post with the project link and tag @openuidev on X or OpenUI on LinkedIn.

# Burn the Chat entry

| Field | Entry |
| --- | --- |
| Project | OpenUI Console |
| Track | Renderer |
| Stack | Browser DevTools Console, TypeScript, OpenUI Lang 1.0 |
| One line | OpenUI Console streams charts, forms and tables into Chrome DevTools, where you click or key through them without a single flicker. |
| Live demo | https://openui-console.vercel.app (open DevTools on the page) |
| Repository | https://github.com/Vikas-Maur/openui-console |
| Install and example | [README](../README.md#install-the-renderer) |
| Demo recording | [80 seconds, MP4, narrated, with captions](../assets/openui-console.mp4) |

## What the recording shows

Theme: is it practical to render a real interface inside the browser console? Honestly, probably not. The console has no layout and no buttons, and every update clears it. But dreams never start out practical, so we built it anyway, and each objection gets its answer on screen. The recording opens Chrome DevTools on the hosted page and clicks a template, which streams in. It changes a filter with no flicker, presses buttons with number keys and opens the Ctrl K palette. It asks Gemini why Jupiter has so many moons and the answer streams in word by word, then a follow-up narrows the chart to the gas giants. It ends on a booking form with validation. Everything is real Chrome with live Gemini answers, recorded in real time, with no zoom or speed-up on the answers. Narration by ElevenLabs.

The renderer runs the OpenUI Lang runtime and draws every update inside the Console. With Chrome's custom formatters on, the screen is real clickable DOM in DevTools. Otherwise it is a picture you drive with number keys, Tab or a Ctrl K action palette. Updates append instead of clearing, so the Console never blanks. The page displays none of the generated UI. Templates run offline with sample programs. Free-form requests on the hosted demo stream live from Gemini.

## Evidence for judges

- [Spec coverage](../conformance/README.md) includes the 59 pinned OpenUI 1.0 cases and 12 interaction cases. A [separate suite](../test/catalog.test.ts) checks all 82 catalog examples.
- [Streaming tests](../test/console.test.ts) cover single-character chunks, forward references, missing columns, stale streams and transport failures.
- [Chat tests](../test/chat.test.ts) cover keyboard state, patching, pagination, escaping and cancellation. The [offline Chromium test](../scripts/smoke.mjs) drives all six templates and checks that no network request or input dialog is needed.

## Public post draft

I built OpenUI Console for @openuidev's Burn the Chat. Open Chrome DevTools, ask for a laptop comparison and filter the table and chart with the keyboard. The whole UI streams into the Console. No extension required.

https://github.com/Vikas-Maur/openui-console

## Publication

The [official rules](https://www.burnthechat.com/#panel-rules) require a YouTube or Loom URL. Publish the verified repository update and video before entering those links. Save the build, then share the public post with the project link and tag @openuidev on X or OpenUI on LinkedIn.

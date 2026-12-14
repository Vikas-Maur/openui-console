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
| Demo recording | [75 seconds, MP4, narrated, with captions](../assets/openui-console.mp4) |

## What the recording shows

Theme: is it practical to render a real interface inside the browser console? Honestly, probably not. But dreams never start out practical, so we built it anyway. The recording is one continuous take at real speed. It opens Chrome DevTools on the hosted page and clicks a template, which streams in. It changes a filter with no flicker, presses buttons with number keys and opens the Ctrl K palette. It asks Gemini why Jupiter has so many moons and the answer streams in word by word beside its chart, then a follow-up turns the chart into a pie chart. The page above says whether typing reaches the Console. It ends on a booking form with validation. Everything is real Chrome with live Gemini answers, recorded in real time, with no zoom or speed-up on the answers. Narration by ElevenLabs.

The renderer runs the OpenUI Lang runtime and draws every update inside the Console. With Chrome's custom formatters on, the screen is real clickable DOM in DevTools. Otherwise it is a picture you drive with number keys, Tab or a Ctrl K action palette. Updates append instead of clearing, so the Console never blanks. The page displays none of the generated UI. Templates run offline with sample programs. Free-form requests on the hosted demo stream live from Gemini.

## Best Use of Monid

Live answers in the Console can use real public data. On the hosted demo, the **My GitHub PRs** tile fetches the author's public pull requests through [Monid](https://monid.ai), and Gemini draws them as a chart of PRs per repository and a table of titles, states and dates. The same path answers **trending rust repos**, **Hacker News**, **crypto prices** and **weather in Tokyo**. Each request is one Monid call that costs between $0.00015 and $0.0024.

- Routing: [api/_tools.ts](../api/_tools.ts) matches requests for live data with keyword rules, so no extra model call is needed. It picks the endpoint and arguments, such as the GitHub user, language or city.
- Data: [api/_monid.ts](../api/_monid.ts) calls `POST /v1/run` and polls `GET /v1/runs/{id}` when a run answers 202. The rows are trimmed to at most 30 and sent to Gemini as *Data (use only this)*, with instructions to draw a chart and a table from those values only.
- Failures: a low balance (402), a blocked or too expensive call, a provider error or a timeout becomes a short notice in the Console. Gemini is not called, so it cannot invent data.
- Credits: every call has a `maxCost` cap and a timeout. Each instance starts at most 6 paid calls a minute and 60 an hour, and identical calls share one cached result for five minutes.
- Tests: [test/monid.test.ts](../test/monid.test.ts) covers routing, trimming, polling, each failure mode, caching and the rate limit, with Monid mocked.

## Evidence for judges

- [Spec coverage](../conformance/README.md) includes the 59 pinned OpenUI 1.0 cases and 12 interaction cases. A [separate suite](../test/catalog.test.ts) checks all 82 catalog examples.
- [Streaming tests](../test/console.test.ts) cover single-character chunks, forward references, missing columns, stale streams and transport failures.
- [Chat tests](../test/chat.test.ts) cover keyboard state, patching, pagination, escaping and cancellation. The [offline Chromium test](../scripts/smoke.mjs) drives all six templates and checks that no network request or input dialog is needed.

## Public post draft

I built OpenUI Console for @openuidev's Burn the Chat. Open Chrome DevTools, ask for a laptop comparison and filter the table and chart with the keyboard. The whole UI streams into the Console. No extension required.

https://github.com/Vikas-Maur/openui-console

## Publication

The [official rules](https://www.burnthechat.com/#panel-rules) require a YouTube or Loom URL. Publish the verified repository update and video before entering those links. Save the build, then share the public post with the project link and tag @openuidev on X or OpenUI on LinkedIn.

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
| Demo recording | [62 seconds, MP4, narrated, captions burned in](../assets/openui-console.mp4) · [thumbnail](../assets/openui-console-thumbnail.png) |

## What the recording shows

It opens cold on the answer to *trending rust repos*: live GitHub data from Monid, drawn by Gemini as a chart and a full-width table inside Chrome DevTools, under the line "This is the Chrome DevTools console." A title card asks whether a real UI inside the console is practical. Probably not, so it was built anyway.

Then one continuous take at real speed: the landing page, Ctrl Shift J, and a dissolve while DevTools loads. A template streams in, a filter updates in place with no flicker, and the Ctrl K palette picks a button. A free-form question (*the five tallest buildings in the world*) streams from Gemini as text and a bar chart. *trending rust repos* comes back as a Monid chart, and Page Down shows its table. It closes on the 82-component gallery with the proof numbers, then the vote.

Everything is real Chrome with live Gemini answers, recorded in real time, with no speed-up or zoom. The Monid data was fetched moments before the take, so the 5-minute cache served it and the take shows Gemini drawing the rows. A fresh Monid fetch adds 8 to 20 seconds. The captions are burned in for muted autoplay. Narration is by ElevenLabs.

The renderer runs the OpenUI Lang runtime and draws every update inside the Console. With Chrome's custom formatters on, the screen is real clickable DOM in DevTools. Otherwise it is a picture you drive with number keys, Tab or a Ctrl K action palette. Updates append instead of clearing, so the Console never blanks. The page displays none of the generated UI. Templates run offline with sample programs. Free-form requests on the hosted demo stream live from Gemini.

## Best Use of Monid

Live answers in the Console can use real public data. On the hosted demo, the page's **Live data** section starts four Monid templates in the Console. **GitHub pull requests** leaves `Show GitHub pull requests by ` in the Console's composer; you type a handle, press Enter, and Gemini draws that person's public PRs, fetched through [Monid](https://monid.ai), as a chart of PRs per repository and a table. **Weather this week** asks for a city the same way, and **Trending repos today** and **Top of r/programming** stream in one click. Typed requests such as **trending rust repos** or **r/rust this week** take the same path. Each request is one Monid call that costs between $0.00015 and $0.0024.

- Routing: [api/_tools.ts](../api/_tools.ts) matches requests for live data with keyword rules, so no extra model call is needed. It picks the endpoint and arguments, such as the GitHub user, language or city.
- Data: [api/_monid.ts](../api/_monid.ts) calls `POST /v1/run` and polls `GET /v1/runs/{id}` when a run answers 202. The rows are trimmed to at most 30 and sent to Gemini as *Data (use only this)*, with instructions to draw a chart and a table from those values only.
- Failures: a low balance (402), a blocked or too expensive call, a provider error or a timeout becomes a short notice in the Console. Gemini is not called, so it cannot invent data.
- Credits: every call has a `maxCost` cap and a timeout. Each instance starts at most 6 paid calls a minute and 60 an hour, and identical calls share one cached result for five minutes.
- Tests: [test/monid.test.ts](../test/monid.test.ts) covers routing, trimming, polling, each failure mode, caching and the rate limit, with Monid mocked.

## Evidence for judges

- [Spec coverage](../conformance/README.md) includes the 59 pinned OpenUI 1.0 cases and 12 interaction cases. A [separate suite](../test/catalog.test.ts) checks all 82 catalog examples.
- [Streaming tests](../test/console.test.ts) cover single-character chunks, forward references, missing columns, stale streams and transport failures.
- [Chat tests](../test/chat.test.ts) cover keyboard state, patching, pagination, escaping and cancellation. The [offline Chromium test](../scripts/smoke.mjs) drives all six templates and checks that no network request or input dialog is needed.

## Posts

Ready-to-post copy for X, LinkedIn, Show HN, Reddit, Discord and dev.to is in [posts.md](posts.md).

## Publication

The [official rules](https://www.burnthechat.com/#panel-rules) require a YouTube or Loom URL. Publish the verified repository update and video before entering those links. Save the build, then share the public post with the project link and tag @openuidev on X or OpenUI on LinkedIn.

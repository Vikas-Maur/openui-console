# Launch posts

Copy for sharing the Burn the Chat entry. Votes need no sign-in, but votes from a VPN are refused, so say so when you ask.

Upload the video natively on X and LinkedIn: [assets/openui-console.mp4](../assets/openui-console.mp4) (62 s, captions burned in). Use [the thumbnail](../assets/openui-console-thumbnail.png) for YouTube.

## YouTube or Loom

**Title:** I put a real UI inside Chrome DevTools (OpenUI Console, Burn the Chat)

**Description:**

> OpenUI Console renders OpenUI Lang as real, clickable interfaces inside the Chrome DevTools Console. Templates stream in line by line, filters update in place with no flicker, Gemini answers stream live, and Monid brings in real data such as today's trending GitHub repos.
>
> Try it: https://openui-console.vercel.app (open DevTools on the page)
> Code: https://github.com/Vikas-Maur/openui-console
> Vote: https://www.burnthechat.com/leaderboard/?project=5e04e110-9ce6-416a-bb10-d0101e15d117&utm_source=x&utm_medium=social&utm_campaign=burn_the_chat&utm_content=5e04e110-9ce6-416a-bb10-d0101e15d117&entry=c593a0dd76f34166bfc6dd2de6ac9675
>
> 0:00 This is the DevTools console
> 0:10 Templates, no-flicker updates, keyboard, live Gemini
> 0:36 Live data through Monid
> 0:47 82 components, and how to try it
>
> Built for Burn the Chat by OpenUI. Renderer track. #BurnTheChat

## X

Post the video natively with the first post. Keep links in the replies, where they do not cost reach.

**Post 1 (with the video):**

> I burned the chat and put the UI in the Chrome DevTools console 🔥
>
> OpenUI Console streams OpenUI Lang into DevTools as real, clickable cards, charts and tables.
>
> ⚡ Live Gemini streaming
> 📊 Live data via Monid
> ✅ 59/59 spec cases, 82 components
>
> For @openuidev #BurnTheChat 👇

**Reply 1:**

> Try it: open DevTools on https://openui-console.vercel.app
>
> Code (MIT): https://github.com/Vikas-Maur/openui-console

**Reply 2:**

> How it works: Chrome's custom formatters turn a console.log into real DOM. Every update is appended, never cleared, so the Console never blanks. Without formatters it falls back to a picture you drive with number keys and Ctrl K.

**Reply 3:**

> If you like it, one tap to vote, no sign-in: https://www.burnthechat.com/leaderboard/?project=5e04e110-9ce6-416a-bb10-d0101e15d117&utm_source=x&utm_medium=social&utm_campaign=burn_the_chat&utm_content=5e04e110-9ce6-416a-bb10-d0101e15d117&entry=c593a0dd76f34166bfc6dd2de6ac9675

## LinkedIn

Type `@OpenUI` and pick the showcase page (linkedin.com/showcase/openui-com) so the tag links.

> Developers spend hours in the browser console reading plain text. What if it answered with a real interface?
>
> For OpenUI's Burn the Chat buildathon I built OpenUI Console. An AI writes OpenUI Lang and it renders live inside Chrome DevTools: cards, charts, forms and tables you can click or drive from the keyboard. Updates stream in without a single flicker, and real data comes in through Monid, like today's trending GitHub repositories.
>
> It passes all 59 OpenUI spec cases and renders all 82 components, with no UI framework.
>
> Try it (open DevTools on the page): https://openui-console.vercel.app
> Code: https://github.com/Vikas-Maur/openui-console
>
> If you like it, an upvote takes one click, no sign-in: https://www.burnthechat.com/leaderboard/?project=5e04e110-9ce6-416a-bb10-d0101e15d117&utm_source=x&utm_medium=social&utm_campaign=burn_the_chat&utm_content=5e04e110-9ce6-416a-bb10-d0101e15d117&entry=c593a0dd76f34166bfc6dd2de6ac9675
>
> #BurnTheChat @OpenUI

## Show HN

**Title:** Show HN: Rendering real UIs inside the Chrome DevTools console

**URL:** https://openui-console.vercel.app

**First comment:**

> I wanted to see how far the DevTools Console can go as a rendering target. OpenUI Console takes OpenUI Lang (a small language LLMs write to describe UI) and draws it inside the Console as clickable cards, charts, tables and forms.
>
> How it works: Chrome's custom formatters (an opt-in DevTools setting) let a logged object render as a restricted JsonML tree. Only some CSS survives, so buttons are disclosure triangles painted over, charts are SVG data URLs as backgrounds, and layout is tables and inline blocks. Every update is appended rather than cleared, so the Console never flickers. With formatters off it falls back to a picture you drive with number keys, Tab and a Ctrl K palette.
>
> It passes the 59 OpenUI 1.0 conformance cases and renders all 82 components. Free-form requests on the demo stream from Gemini, and data requests (GitHub trending, Hacker News, weather) go through Monid.
>
> Code: https://github.com/Vikas-Maur/openui-console. Happy to answer questions about the formatter tricks.

## Reddit (r/webdev, r/javascript)

Frame it as a curiosity. Do not ask for votes there.

**Title:** I made the Chrome DevTools console render real, clickable UIs (charts, tables, forms)

> Chrome has an opt-in DevTools setting called custom formatters that lets a logged object render as a small JsonML tree. I pushed it as far as I could: OpenUI Console draws streamed OpenUI Lang (a UI language LLMs write) as cards, charts, tables and forms, inside the Console, with keyboard navigation and no flicker.
>
> Some fun constraints: only a handful of CSS properties survive, so buttons are disclosure triangles painted over, and charts are SVG data URLs set as backgrounds.
>
> Demo (open DevTools on the page): https://openui-console.vercel.app
> Code: https://github.com/Vikas-Maur/openui-console

## OpenUI Discord

Post in the showcase or buildathon channel (discord.com/invite/Pbv5PsqUSv), with the video attached.

> OpenUI Console: OpenUI Lang rendered inside the Chrome DevTools Console 🔥 Renderer track. 59/59 spec cases, all 82 components, live Gemini streaming and Monid data. Demo: https://openui-console.vercel.app · Code: https://github.com/Vikas-Maur/openui-console · Vote: https://www.burnthechat.com/leaderboard/?project=5e04e110-9ce6-416a-bb10-d0101e15d117&utm_source=x&utm_medium=social&utm_campaign=burn_the_chat&utm_content=5e04e110-9ce6-416a-bb10-d0101e15d117&entry=c593a0dd76f34166bfc6dd2de6ac9675

## dev.to

**Title:** How I rendered a real UI inside the Chrome DevTools console

Outline:

1. The constraint: custom formatters, JsonML, the CSS that survives.
2. Clickable buttons from disclosure triangles.
3. Charts as SVG backgrounds, sized to an estimated Console height.
4. Streaming without flicker: append, never clear.
5. Paging when an answer is taller than the Console.
6. Live data: routing requests to Monid without an extra model call.

End with the demo, repo and vote links.

## When

- **Today or tomorrow (Dec 15–16):** submit the entry, Renderer track with Best Use of Monid selected, using the YouTube or Loom link.
- **Next weekday, 8–10 AM PT:** post on X and LinkedIn, then the Discord. Share the direct vote link with friends, classmates and groups. That is where most votes on the leaderboard come from.
- **Same day or the next:** Show HN, then Reddit and dev.to.
- **Dec 20–21:** a final reminder with the vote link. Entries close Dec 20, 11:59 PM PT, and voting closes Dec 21.

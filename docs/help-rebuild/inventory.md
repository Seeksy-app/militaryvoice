# Help center inventory: 22 Dec 2026

Graded against the help template (`client/src/lib/helpGuides.ts`): one task per article, up to 8 steps, a screenshot for each step with a click, up to 3 problems, 2 or 3 related links, 300 words at most outside the steps.

**Grades:** 5 = fits the template. 4 = one or two small misses. 3 = one task, but long or no pictures. 2 = several tasks, a wall of text, few pictures. 1 = a long reference page with many tasks, no pictures and jargon.

Word counts come from the live text Alex reads (`server/helpArticles.ts`). "Tasks" is the number of sections on the page; each one becomes its own article or folds into one.

| Page | Title today | Words | Shots | Tasks | Grade | Questions* |
|---|---|---|---|---|---|---|
| /help/podcast | Your podcast in Apple Podcasts, Spotify and every app | 2,034 | 0 | 8 | 1 | 1 |
| /help/studio | Your studio: record and go live with guests | 1,616 | 0 | 8 | 1 | 3 |
| /help/postify | Pōstify | 1,445 | 0 | 9 | 1 | 4 |
| /help/zoom | Connect Zoom | 1,090 | 0 | 4 | 1 | 0 |
| /help/smartlink | SmartLink | 1,076 | 0 | 5 | 1 | 0 |
| /help/account | Your account | 897 | 0 | 7 | 1 | 4 |
| /help/zoom-story | Turn a Zoom call into an episode | 893 | 0 | 7 | 1 | 0 |
| /help/library | Your Library | 844 | 0 | 6 | 2 | 1 |
| /help/guests | Guests: invite one, find one, or be one | 810 | 0 | 6 | 2 | 2 |
| /help/booth | Your Radio show: how to go on air | 772 | 4 | 6 | 2 | 0 |
| /help/credits | Credits | 700 | 0 | 7 | 2 | 0 |
| /help/stats | Bring your Spotify and Buzzsprout stats in | 519 | 0 | 5 | 2 | 0 |
| /help/youtube | YouTube | 423 | 1 | 4 | 3 | 5 |
| /help/facebook | Facebook | 252 | 0 | 1 | 3 | 0 |
| /help/send-a-recording | Send us a recording | 231 | 4 | 1 | 4 | 0 |
| /help (hub) | Help centre | — | 1 | — | hub | 0 |

\*Questions: the 23 questions people asked us from 15 Sep to 22 Dec (Ask Alex hand-offs to the team), matched to the page by hand. Page views aren't available: Vercel Web Analytics is off for the project.

**Totals:** 15 articles, 13,602 words, 10 screenshots. Average grade 1.8. Every page except Send a recording covers several tasks; about 60 one-task articles will replace them.

## Found while checking against the live app

- /help/guests says **Finish and send**. The button is **Send invite**.
- The finished clips have their own **Clips** page under Pōstify in the menu. No article says so.
- /help/booth is for Radio, which is off. Hold it until Radio is back.

## Batch order (after the pilot is approved)

The pages with the most questions go first. After those, pages follow by how many help-search entries point at them.

1. YouTube, the rest of Pōstify, Account (merge or move a show), Studio, the rest of Guests
2. The rest of Podcast, Library, SmartLink, Zoom, Stats
3. Credits, Zoom story, Send a recording, Facebook (and Booth when Radio is back)

Each batch is 5 articles. A page that splits into more than 5 continues into the next batch.

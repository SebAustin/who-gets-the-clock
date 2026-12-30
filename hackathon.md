# Hackathon log

- **Project:** Who Gets the Clock
- **Event:** Build Break
- **What it does:** Lets a family privately say what matters to them and opens one fair proposal for sharing out a home on every phone at once.
- **Live app:** https://flexible-bulldog-205.convex.site
- **Repo:** https://github.com/SebAustin/who-gets-the-clock
- **Frontend:** Convex static hosting
- **Convex deployment:** https://flexible-bulldog-205.convex.cloud
- **Components:** @convex-dev/static-hosting, @convex-dev/rate-limiter
- **Partner stack:** convex, assemblyai, sentry
- **Convex features:** schema, indexes, realtime queries, queries, mutations, actions, HTTP actions, scheduled functions, cron jobs, file storage
- **Auth:** Other (one-time invites that become private links, stored as hashes; no accounts)
- **AI models:** assemblyai-stt-3-7-realtime
- **Started:** 2026-12-28T12:59:17Z
- **Last updated:** 2026-12-30T15:25:04Z

## Partner evidence

- **Convex:** schema, live queries, mutations, HTTP actions, scheduled reveal, daily cron job, file storage, website hosting and rate limits (`convex/schema.ts`, `convex/points.ts`, `convex/proposals.ts`, `convex/http.ts`, `convex/crons.ts`, `convex/convex.config.ts`)
- **AssemblyAI:** live speech to text for the stories behind objects. The server swaps its key for a short-lived token, and the phone streams sound straight to AssemblyAI's European servers (`convex/voice.ts`, `convex/lib/voice.ts`, `src/lib/liveWords.ts`, `public/voice-chunks.js`)
- **Sentry:** our server passes on error reports built from a short list of harmless facts, through Sentry's envelope API. Wired in and tested against a local stand-in; it sends nothing until `SENTRY_DSN` is set, which is not done yet on the live app (`convex/lib/sentry.ts`, `convex/problems.ts`, `convex/lib/problems.ts`, `src/lib/reports.ts`)

## Log

### 2026-12-28
Families start without accounts: the starter gets a private link and everyone else a one-time invite. Photos of up to twelve objects appear live on every phone. Each person spreads 100 private points and seals them. The split is exact and was checked against brute force. Times come from file dates, because this day's work was not in Git yet (`convex/families.ts`, `convex/objects.ts`, `convex/points.ts`, `convex/lib/split.ts`).

### 2026-12-29 - 058c21f
Sealing the last points stores the proposal and schedules the reveal in one transaction, and Convex opens it on every phone. Put the first version online: website and server from one address, rate limits counted in bytes, and a Content-Security-Policy. On the live server, four connections sealed at once and the reveal reached them within a few milliseconds of each other, measured from one computer (`convex/proposals.ts`, `convex/convex.config.ts`, `convex/lib/rateLimits.ts`, `tools/contentSecurityPolicy.ts`).

### 2026-12-29 - 16dcca5
Each person can check the proposal against their own points, behind a button that looks the same on every phone. The family sees whether anyone would swap and what to talk about, never whose it is. The split now avoids swaps whenever that is possible, and says so only when a full search has ruled it out (`convex/proposals.ts`, `convex/lib/noSwaps.ts`, `src/ProposalCheck.tsx`).

### 2026-12-29 - 92382ac
Anyone can tell the story behind an object by speaking. Words appear live through AssemblyAI, can be corrected before anyone else sees them, and the family can play the voice back. If the words stop, the recording goes on, and typing always works. Tested against the real service with a computer voice: first words after about 1.5 seconds and the final text word for word. Not yet tried on real phones (`convex/stories.ts`, `convex/voice.ts`, `src/lib/storyDesk.ts`, `src/lib/liveWords.ts`, `src/TellStory.tsx`).

### 2026-12-29 - c32db2e
Each person accepts the proposal or asks to talk, live on every phone, and the family is settled when all have accepted. If someone asks to talk, the starter can let everyone choose again, once, each from their own earlier points. An answer names the proposal it is about, so a tap made offline can't land on a proposal nobody has read (`convex/answers.ts`, `src/AnswerProposal.tsx`).

### 2026-12-29 - c81ef6e
One click on the start page opens a sample family of the visitor's own. They are Ana, Ben and Cleo have already sealed, and they can switch seats. In a second sample everyone wants the clock, and a test proves that it always leaves something to talk about. Samples use the same functions and screens as real families and are deleted after 24 hours. A browser test at phone size runs from the first click to the reveal (`convex/samples.ts`, `src/TrySample.tsx`, `src/SampleBar.tsx`, `browser/sample.journey.ts`).

### 2026-12-29 - 81ef4d3
Anyone in the family can save every photo, story and voice as one web page that opens offline, without the app and without anybody's points. The person who started can delete the family for everyone at once, and a daily job removes families about 30 days after they were last used. Tests ask the schema for its tables, so a table added later can't be forgotten by deletion (`src/lib/memories.ts`, `src/KeepOrDelete.tsx`, `convex/cleanup.ts`, `convex/crons.ts`, `convex/lib/removeFamily.ts`).

### 2026-12-30 - abddebe
The whole journey now looks like a kitchen table: photos and handwritten luggage tags on a striped linen runner. At the reveal the tags turn over, one after another, to show who each thing is for. A browser test walks through 15 screens at phone and laptop size, checks each against WCAG 2.2 AA with axe, and makes sure nothing sticks out when text is twice as large (`src/styles/`, `browser/looks.journey.ts`).

### 2026-12-30 - e472d68
When something breaks on a phone we cannot see, we hear about it in Sentry, without learning anything about the family. Reports are not scrubbed but built from a short list of harmless facts, checked again on our server, which passes them on so that Sentry never sees anyone's network address. On a local stand-in for Sentry, a real error arrived with the right function and line and nothing the family had typed (`convex/lib/problems.ts`, `convex/lib/sentry.ts`, `src/lib/reports.ts`).

### 2026-12-30 - 25c7ce7
Prepared the Week 3 entry: a cover image and screens taken from the live app, and a README that says what was measured, how, and what was not (`README.md`, `docs/images/`).

### 2026-12-30 - 3fdfb4f
Ben and Cleo can be heard in the sample family, in synthetic voices, and the app says the voices are made up (`samples/`, `convex/lib/sampleFiles.ts`, `src/SampleBar.tsx`).

### 2026-12-30 - 8be9bb8
Made a demo video of the live app. While making it, an AI agent that knew nothing about the project walked through both samples, which is not the same as watching a person. From what it found: a voice now starts after one tap where the phone allows it, starting one voice stops another, and the private check says "Someone else would rather swap" instead of "This isn't about you". The README now says that the live words were exact in three of five takes, not always (`src/StoryCard.tsx`, `src/ProposalCheck.tsx`, `README.md`).

### 2026-12-30 - 9b8584f
GitHub now plays both sample families in a real browser on every push, against a Convex server made for that run. A copy with a deliberately broken phone layout passed the older checks and failed this one (`.github/workflows/check.yml`).

### 2026-12-30 - b2b44f8
The result can be seen at a glance: small prints side by side on a phone, one column per person on a laptop, with stories folded until someone opens them. On a phone the page went from about six screens to four. What the app found, your own check and your answer now share one sheet of paper. The plus and minus buttons move five points at a time, and the count says when points can be sealed (`src/Stories.tsx`, `src/ChoosePoints.tsx`, `src/ProposalPage.tsx`, `src/styles/`).

### 2026-12-30 - a87875d
Ticking an answer no longer moves the two answer buttons. The cover and the row of screens were taken again to show the new layout, and the demo video was filmed again with shorter narration (`src/styles/screens.css`, `docs/images/`).

### 2026-12-30 - 51c8666
The second sample now says at the top that everyone wants the clock, so it doesn't look the same as the first (`convex/samples.ts`, `src/SampleBar.tsx`).

### 2026-12-30 - 2f6c13e
The first screen now asks "Who gets the clock?", and three luggage tags turn over to answer it. In a sample, one tap fills in Ana's points, and a code opens Ben on a second phone, so one visitor can watch the reveal reach two screens together. A new browser test does the same with two separate browsers. The README opens with the reveal in motion and has a two-minute tour (`src/StartPage.tsx`, `src/SampleBar.tsx`, `src/PhoneCode.tsx`, `browser/sample.journey.ts`, `README.md`).

### 2026-12-30 - 9cc498e
GitHub now checks every screen on every push, for accessibility and for anything that sticks out, at three sizes. The new size, a phone 320 pixels wide, found six screens that ran off the side when text was twice as large, and they are fixed. One command puts the app online, and only a commit that GitHub has passed. Another asks for a key without showing it, and a check before each commit stops keys from going in (`.github/workflows/check.yml`, `playwright.config.ts`, `src/styles/`, `tools/release.ts`, `tools/setKey.ts`, `tools/findSecrets.ts`).

### 2026-12-30 - 3831d49
After every release, a browser now goes through the sample families on the live site: sealing, the reveal on two phones, and the voices. A linter looks for forgotten `await`s and wrongly used React hooks on every push. Its first run found no bug a visitor would have met (`tools/checkLive.ts`, `tools/release.ts`, `browser/sample.journey.ts`, `.oxlintrc.json`).

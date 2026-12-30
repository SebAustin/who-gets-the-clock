# Who Gets the Clock

[![Three phones count down together, then the tags turn over on all of them to show who each thing would be for](docs/images/reveal.gif)](https://youtu.be/0PQZGPnNxW4)

When a parent's home has to be emptied, somebody wants the clock that Dad wound every Sunday, and often the loudest person gets it. Who Gets the Clock lets each sibling say privately what matters to them, then opens the same proposal on every phone at the same moment. Nobody needs an account, and no money is involved.

**[Open the app](https://flexible-bulldog-205.convex.site)** or **[watch the film](https://youtu.be/0PQZGPnNxW4)** (2 min 26 s, with captions).

Built for [Build Break](https://buildbreak.sh). The build log is in [hackathon.md](hackathon.md).

## Try it in two minutes

You need no account and no second person. Start on a laptop, with your phone beside you if you can.

1. Open [the app](https://flexible-bulldog-205.convex.site) and choose **Try the sample**. You are Ana. Her brother Ben and sister Cleo have already sealed their points.
2. Scan the code with your phone. Now the phone is Ben.
3. On the laptop, tap **Fill in Ana's points for me**, then **Seal my points** and **Yes, seal them**. Both screens count down and open the same proposal.
4. Tap **Show my own check** on each. Ana and Ben see the same result, but each sees only what it is worth to them.
5. Go back and choose **Try one where everyone wants the clock**. No split can please all three, so the app says so and names what to talk about.

To hear the live words, tap **Tell a story** under anything on the table and speak.

| Partner | What it does here | Where to look |
|---|---|---|
| [Convex](https://convex.dev) | The whole backend: live queries, the seal, split and timed reveal in one transaction, photos and voices, the website itself | [`points.ts`](convex/points.ts), [`proposals.ts`](convex/proposals.ts), [`http.ts`](convex/http.ts) |
| [AssemblyAI](https://www.assemblyai.com) | Turns a spoken story into words while the person talks | [`voice.ts`](convex/voice.ts), [`liveWords.ts`](src/lib/liveWords.ts) |
| [Sentry](https://sentry.io) | Error reports without anything a family typed. Built and tested, but not switched on in the live app yet | [`sentry.ts`](convex/lib/sentry.ts), [`problems.ts`](convex/lib/problems.ts) |

## How it works

1. **Start.** One person names two to four people. They get their own place at once, and a one-time invite for everyone else.
2. **Gather.** Everyone adds photos of up to twelve things from their own phone, and tells the stories behind them. Stories are spoken, with the words appearing live, or typed.
3. **Choose.** Each person privately spreads 100 points over what matters to them, then seals them.
4. **Reveal.** When the last person seals, every phone counts down and opens the same proposal: who would receive each thing, and what nobody chose.
5. **Check.** Everyone sees whether anybody would rather have another person's share. Behind a button, each person can see what every share is worth to them, by their own points.
6. **Answer.** Each person accepts or asks to talk, and everyone sees the answers. When all have accepted, it is settled. If someone asks to talk, the person who started can let everyone choose again, once.

The proposal is a suggestion to accept or talk about, not a legal decision.

![Four screens: giving points, the countdown on a luggage tag, who each thing is for, and one person’s own check](docs/images/screens.png)

## How the sharing works

The app looks for a split where nobody would swap: by their own points, no one prefers another person's share. If there are several, it takes the one with the highest product of what each share is worth to its owner, which favours splits where everyone does reasonably well.

Sometimes no such split exists, because a clock cannot be cut in half. Then the app takes the highest product over all splits, says plainly that someone would swap, and names what to talk about without saying who it is.

Both answers are exact, which is why a family is limited to four people and twelve things. Tests compare them with trying every possible split. If several splits are equally good, a coin flip chooses, and the app says so. More in [the decision](docs/adr/0004-avoid-swaps-first.md).

## What we measured

| What | Result | How |
|---|---|---|
| The split is exact | The same answer as trying every possible split, on more than 2,000 made-up families | Automated tests and a longer search |
| The slowest split we could find | About 60 ms of processor time, for four people and twelve things | Searched for the hardest cases |
| The reveal reaches everyone together | Four connections heard within a few milliseconds of each other | Live server, measured from one computer |
| First words while telling a story | About 1 to 2.5 seconds | Live app, one sample sentence in a computer voice |
| Getting the words right | Word for word in three of five takes; one or two words wrong in the others. People can correct them before anyone else sees them | Live app, short sentences in computer voices |
| Everyone wants the clock | Always ends with something to talk about, for every choice of points tried (over 500) | Automated test |
| Accessibility | No WCAG 2.2 AA failure found on 15 screens, at phone and laptop size | axe in Chrome |

The families are made up and the numbers are small. They show that the app does what it says. Whether real families find it fair is still unknown: we have not tested it with a grieving family, with screen reader users, or widely on real phones.

## Privacy, and its limits

- **Points stay private, even after the reveal.** The server never sends one person's points to another. Before the reveal, tests check that nothing another family member can ask depends on your points. Afterwards everyone sees the proposal, which can hint at what others wanted. A second proposal hints at more, so choosing again is possible only once and everyone can see that it happened.
- **The starter cannot use your link.** An invite works once and turns into a personal link the starter never sees.
- **Photos need a working link.** They are checked on every request, and location details are removed on your phone first.
- **Voices go to AssemblyAI** while someone speaks, to be turned into words. The app asks first. It uses AssemblyAI's European servers, where AssemblyAI says audio is not used for training. The recording and words are kept in our own storage, and only the person who told a story can delete it.
- **Error reports say what broke, never what it said.** Errors can repeat what people typed, so nothing is scrubbed: a report is built from a short list of harmless facts, on the phone and checked again on our server. Our server passes it to [Sentry](https://sentry.io), which never sees anyone's network address.
- **You still have to trust the server.** Whoever runs it could read its database, points included.
- **There are no accounts.** Anyone who has your personal link can act as you. A starter could also accept someone else's invite and pass on the link; the app warns people about this but cannot prevent it.
- **Network addresses are stored as hashes** to limit how many families one place can start and how many photos it can send or load. A hash of an address can be guessed by whoever runs the server.
- **You can take everything with you and delete the rest.** Anyone in the family can save the photos, stories and voices as one file that opens without the app. The person who started can delete the whole family at once. Otherwise it is deleted about 30 days after it was last used, and samples after 24 hours. What was sent to AssemblyAI while someone spoke can't be taken back, and hosting backups or logs, if any, are outside the app's control.

## Built with

- **[Convex](https://convex.dev) is the whole backend.** Live queries keep every phone in step. Sealing the last points, working out the split and scheduling the reveal happen in one transaction, so there can never be two proposals. Scheduled functions open the reveal and end samples, a cron job removes unused families, file storage keeps photos and voices behind HTTP actions that check the link each time, and two components host the website and limit abuse.
- **[AssemblyAI](https://www.assemblyai.com) turns spoken stories into words, live.** Our server swaps its key for a token that lasts ten seconds, and the phone streams its sound straight to AssemblyAI's European servers. If that fails, the recording goes on.
- **[Sentry](https://sentry.io) can tell us when something breaks on a phone we cannot see.** Our server passes on reports that hold nothing a family typed. It sends nothing until a project address is set.

No AI makes any decision. The only model here turns speech into words. The screens use React, Vite and TypeScript, with the typefaces Atkinson Hyperlegible, made for people with poor sight, and Kalam for what a family would write by hand. Both are under the SIL Open Font License.

## Run it yourself

You need Node 24 or newer, and no account.

```bash
npm install
npx convex dev
```

In a second terminal:

```bash
npm run dev
```

Then open <http://localhost:5173>.

| Command | What it does |
|---|---|
| `npm test` | Runs all tests |
| `npm run test:browser` | Goes through every screen in Chrome on two phone sizes and a laptop, with an accessibility check (WCAG 2.2 AA). Needs both servers running, or `SITE=` and an address |
| `npm run lint` | Looks for mistakes, such as a forgotten `await` or a React hook used wrongly |
| `npm run check:live` | Goes through the samples on our live app in Chrome, at phone size |
| `npm run samples` | Packs the pictures and voices in `samples/` for the server |
| `npm run build` | Checks types and builds the website |
| `npm run deploy` | Puts the server and website online with your Convex account |
| `npm run release` | Puts our own live app online, but only a commit on `main` that GitHub has checked. Then makes sure the new page is the one being shown and that the samples work there |
| `npm run key -- NAME` | Asks for a key without showing it, for the server on this computer. Add `live` for the live app |

Live words need an AssemblyAI key: `npm run key -- ASSEMBLYAI_API_KEY`. Without one, stories can still be recorded and typed. Use an account without a payment card, because a token can be used more than once in the ten seconds it lasts.

Error reports need a Sentry project: `npm run key -- SENTRY_DSN`. Without one, nothing is sent.

A check before each commit stops keys from going in. `npm install` switches it on.

## Where things are

- `convex/`: the server. `lib/split.ts` does the sharing out, `points.ts` keeps points private, `proposals.ts` runs the reveal, `answers.ts` keeps what everyone said to it, `samples.ts` makes the sample families, `cleanup.ts` deletes what nobody uses any more, `lib/problems.ts` lists all that an error report may say.
- `src/`: the screens.
- `docs/adr/`: why the important decisions were made.
- `GLOSSARY.md`: the words we use.

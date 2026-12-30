# Working on this project

`CLAUDE.md` only imports this file, so notes for every agent go here.

## Testing

- When this computer is overloaded and tests time out, GitHub can run everything in about a minute and a half on a temporary branch (`gh run watch`). The repository is public, so ask before pushing unfinished work.
- To run tests in parts, use `npx vitest run --shard=1/3`. Picking folders by hand misses the tests in `tools/`.
- Browser tests need both servers running, `npm run dev:backend` and `npm run dev`.

## Putting it online

Use `npm run release`, from `main`, for our live app. It reinstalls `node_modules`, so stop the local servers first.

## Agent skills

### Issue tracker

Issues and specs are local markdown files under `.scratch/<feature-slug>/`. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default roles, recorded on each issue's `Status:` line: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

<!-- BEGIN:convex-agent-rules -->

## This is NOT the Convex you know

<!-- prettier-ignore -->
This version of Convex may differ from your training data: APIs, conventions and
recommended components may all have changed. Before writing any Convex code,
read `node_modules/convex/docs/what-to-use-when.md` first, then the relevant
guide in `node_modules/convex/docs/`. They match the installed version.

<!-- prettier-ignore -->
If your user has no Convex account, `npx convex dev` runs a backend on this
machine only. To put the app online without an account, follow
`node_modules/convex/docs/auth.md`.

`npx convex dev` adds this block back if it's removed, so commit it with your
work.

<!-- To turn this off, run npx convex ai-files disable. -->
<!-- END:convex-agent-rules -->

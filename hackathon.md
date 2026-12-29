# Hackathon log

- **Project:** Who Gets the Clock
- **Event:** Build Break
- **What it does:** Lets a family privately say what matters to them and opens one fair proposal for sharing out a home on every phone at once.
- **Live app:** https://flexible-bulldog-205.convex.site
- **Repo:** https://github.com/SebAustin/who-gets-the-clock
- **Frontend:** Convex static hosting
- **Convex deployment:** https://flexible-bulldog-205.convex.cloud
- **Components:** @convex-dev/static-hosting, @convex-dev/rate-limiter
- **Partner stack:** convex
- **Convex features:** schema, indexes, realtime queries, queries, mutations, HTTP actions, scheduled functions, file storage
- **Auth:** Other (one-time invites that become private links, stored as hashes; no accounts)
- **AI models:** none
- **Started:** 2026-12-28T12:59:17Z
- **Last updated:** 2026-12-29T11:36:44Z

## Partner evidence

- **Convex:** schema, queries, mutations, HTTP actions, scheduled reveal, file storage, website hosting and rate limits (`convex/schema.ts`, `convex/points.ts`, `convex/proposals.ts`, `convex/http.ts`, `convex/convex.config.ts`)

## Log

### 2026-12-28
Families start without accounts: the starter gets a private link and everyone else a one-time invite. Photos of up to twelve objects appear live on every phone. Each person spreads 100 private points and seals them. The split is exact and was checked against brute force. Times come from file dates, because this day's work was not in Git yet (`convex/families.ts`, `convex/objects.ts`, `convex/points.ts`, `convex/lib/split.ts`).

### 2026-12-29 - 058c21f
Sealing the last points stores the proposal and schedules the reveal in one transaction, and Convex opens it on every phone. Put the first version online: website and server from one address, rate limits counted in bytes, and a Content-Security-Policy. On the live server, four connections sealed at once and the reveal reached them within a few milliseconds of each other, measured from one computer (`convex/proposals.ts`, `convex/convex.config.ts`, `convex/lib/rateLimits.ts`, `tools/contentSecurityPolicy.ts`).

### 2026-12-29 - working tree
Each person can check the proposal against their own points, behind a button that looks the same on every phone. The family sees whether anyone would swap and what to talk about, never whose it is. The split now avoids swaps whenever that is possible, and says so only when a full search has ruled it out (`convex/proposals.ts`, `convex/lib/noSwaps.ts`, `src/ProposalCheck.tsx`).

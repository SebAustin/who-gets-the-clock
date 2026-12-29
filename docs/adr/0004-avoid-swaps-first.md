# Prefer a split where nobody would swap

If any split leaves every Sibling content with their own Share, by their own Points, we propose the best of those: the one with the highest product. Only when no such split exists do we fall back to the highest product over all splits (ADR-0001) and name what to talk about.

The highest product alone does not guarantee this. In made-up Families it often left someone wanting to swap when another split would have avoided it: all 55 Gaps with three Siblings, eight Objects and mildly similar tastes, and 226 of 302 with very similar tastes.

## Considered options

- **Highest product only:** gives slightly more in total, but the first thing a Family sees may be a complaint that could have been avoided.
- **Ask the Family which rule they prefer:** honest, but it is a hard question to answer in grief.

## Consequences

- When the app says that someone would swap, it has also proved that no split of these Objects avoids it. The screen says so.
- Averaged over a Family, avoiding a swap typically cost 1% to 4% of what the Shares are worth. The cost is not spread evenly: the Sibling who gave up the most typically lost about 20% compared with the highest product, and up to half. Even so, they prefer no other Share, and theirs is worth at least an equal part to them.
- Very rarely (about 1 Family in 1,000) someone receives an Object they gave no Points, although another Sibling did, because giving it to anyone else would make someone want to swap. The highest product alone never does this.
- With few Objects and similar tastes a swap is usually unavoidable: only 11 of 591 Gaps could be avoided with four Siblings and six Objects.
- The search is exact. It matches trying every split on more than 2,000 random Families, and the slowest Family we could find took about 60 ms of processor time.
- These numbers come from made-up Families, not real ones.

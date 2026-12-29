# Split by exact maximum product, and admit when envy remains

**Changed by ADR-0004:** the highest product now chooses among splits where nobody would swap, if there are any.

A Proposal is the split that maximises the product of what each Sibling's Share is worth to them by their own Points (maximum Nash welfare). We calculate it exactly, which limits a Family to four Siblings and twelve Objects. When the best split is not Envy-free, we show the Gap instead of hiding it.

## Considered options

- **Highest total Points:** simpler, but it can leave one Sibling with almost nothing.
- **Taking turns:** familiar, but the order decides who gets the clock.
- **Auction or cash top-ups:** can always remove envy, but turns grief into money, and Points have no cash value.
- **Approximate search:** allows bigger Families, but we could no longer say "this is the best split".

## Consequences

- This rule is known to give splits that are Envy-free to within one Object. Our own 200-family simulations at each size agreed.
- Full Envy-freeness is not always possible with indivisible Objects. In simulation, three Siblings who each put 50 Points on the same Object never reached it.
- Limits on Points make the product positive: at most 50 on one Object, spread over at least as many Objects as there are Siblings.
- Equal best splits are settled by a recorded coin flip.
- Trying splits one by one took up to 12 seconds when Siblings had similar Points. Solving Siblings in pairs over every subset of Objects is still exact, matched brute force on 240 test Families, and stayed under 50 ms in our worst cases.

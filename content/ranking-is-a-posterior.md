---
title: "A ranking is a posterior, not a sorted list"
---

Sorting entities by a point estimate pretends that #12 is measurably better than #18 when their credible intervals overlap completely. In hierarchical comparisons with uneven sample sizes and heavy tails, point ranks in the middle churn wildly from window to window — a small entity with two clean observations jumps to the top while a large one fluctuates six places on sampling noise alone. A ranking should be treated as a posterior over parameters relative to a well-defined reference: the population centre rather than the sample mean, which heavy tails drag off-centre. Publish credible intervals and discrete tiers (`better`, `worse`, `undecided`) where the interval clears the reference, and treat "undecided" as an honest finding rather than a failure to rank.

([[ranking-providers-crossed-random-effects|Ranking inference providers with a crossed random-effects model]] · [[bayesian_statistics|Bayesian statistics]] · [[vizualise_uncertainty|Vizualise uncertainty]])

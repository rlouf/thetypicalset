---
title: "A ranking is a posterior, not a sorted list"
---

Sorting estimates into an ordered list pretends that #12 is measurably better than #18 when their credible intervals overlap. Under uneven sample sizes and heavy tails, point ranks in the middle jump around from one window to the next on sampling noise alone, while the sample mean gets dragged off-centre by outliers. A ranking is a posterior over effects relative to the population centre. Reporting credible intervals and coarse tiers (`better`, `worse`, `undecided`) keeps the uncertainty visible — when most entries stay undecided, that is the result.

([[ranking-providers-crossed-random-effects|Ranking inference providers with a crossed random-effects model]] · [[bayesian_statistics|Bayesian statistics]] · [[vizualise_uncertainty|Vizualise uncertainty]])

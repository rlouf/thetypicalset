---
title: "Rasch model"
---

The Rasch model is the simplest Item Response Theory (IRT) model for binary or grouped outcomes across subjects $p$ and items $j$. It models the log-odds of success (or failure) as the sum of a subject parameter and an item parameter:

$$
k_{pj} \sim \operatorname{Binomial}\!\left(n_{pj},\, \operatorname{logistic}(\mu + a_j + b_p)\right)
$$

In educational testing, $a_j$ is item difficulty and $-b_p$ is test-taker ability. The same structure reappears wherever subjects are evaluated on overlapping subsets of items of uneven difficulty — inference providers serving different subsets of LLMs, hospitals treating different case mixes, or raters scoring overlapping papers. Because both terms enter additively on the log-odds scale, every subject is compared against peers evaluated on the same items.

# Hierarchical and crossed extensions

Treating $a_j$ and $b_p$ as random effects with shared priors turns the Rasch model into a crossed random-effects GLMM, giving partial pooling for subjects or items with few observations. Adding a `(subject, item)` interaction $c_{pj}$ absorbs isolated failures on a specific item without pulling down $b_p$, and adding an observation-level random effect $\delta$ turns it into an overdispersed [[logit_normal_binomial|Logit-Normal Binomial]] model (see [[ranking-providers-crossed-random-effects|Ranking inference providers with a crossed random-effects model]]).

# References

- Georg Rasch, *Probabilistic Models for Some Intelligence and Attainment Tests* (1960).
- Andrew Gelman & Jennifer Hill, *Data Analysis Using Regression and Multilevel/Hierarchical Models* (2007).

([[logit_normal_binomial|Logit-Normal Binomial]] · [[binomial_distribution|Binomial distribution]] · [[ranking-providers-crossed-random-effects|Ranking inference providers with a crossed random-effects model]] · [[ranking-is-a-posterior|A ranking is a posterior, not a sorted list]] · [[bayesian_statistics|Bayesian statistics]])

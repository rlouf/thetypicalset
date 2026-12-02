---
title: "Beta distribution"
---

The Beta distribution is defined on the unit interval $p \in (0, 1)$ with shape parameters $\alpha > 0$ and $\beta > 0$:

$$
p(x \mid \alpha, \beta) = \frac{1}{\operatorname{B}(\alpha, \beta)}\, x^{\alpha - 1} (1 - x)^{\beta - 1}, \qquad \operatorname{B}(\alpha, \beta) = \frac{\Gamma(\alpha)\Gamma(\beta)}{\Gamma(\alpha + \beta)}
$$

Its mean and variance are:

$$
\mathbb{E}[X] = \frac{\alpha}{\alpha + \beta}, \qquad \operatorname{Var}(X) = \frac{\alpha \beta}{(\alpha + \beta)^2 (\alpha + \beta + 1)}
$$

# Pseudo-count interpretation and conjugacy

The Beta distribution is the [[conjugate_distributions|conjugate prior]] for the probability parameter of the Bernoulli, [[binomial_distribution|Binomial]], Geometric, and [[negative_binomial_distribution|Negative Binomial]] distributions. Given a $\operatorname{Beta}(\alpha, \beta)$ prior and $k$ successes in $n$ trials:

$$
p \mid k, n \sim \operatorname{Beta}(\alpha + k,\, \beta + n - k)
$$

This makes $\alpha$ and $\beta$ directly interpretable as prior pseudo-counts of successes and failures, with $\alpha + \beta$ measuring prior strength:

- $\operatorname{Beta}(1, 1)$ is $\operatorname{Uniform}(0, 1)$.
- $\operatorname{Beta}(1/2, 1/2)$ is the Jeffreys prior.
- $\operatorname{Beta}(1, 9)$ expresses a prior mean of $0.10$ with the weight of $10$ observations — used, for example, as the daily changepoint hazard prior $\pi \sim \operatorname{Beta}(1, 9)$ in [[detecting-deployment-changepoints|deployment changepoint detection]], where the conjugate posterior simply counts realized regime breaks against eligible non-break days.

For $K > 2$ categories on the simplex, the Beta generalizes directly to [[the_dirichlet_distribution|the Dirichlet distribution]].

([[conjugate_distributions|Conjugate distributions]] · [[binomial_distribution|Binomial distribution]] · [[the_dirichlet_distribution|The Dirichlet distribution]] · [[detecting-deployment-changepoints|Detecting regressions and fixes with a Bayesian changepoint model]])

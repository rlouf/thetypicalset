---
title: "Inverse-gamma distribution"
date: 2022-02-14
lastmod: 2022-02-14
aliases:
  - 61967eb9-6a01-4d0c-a1e9-de25f68f5f4a
---

A positive random variable $X > 0$ follows an Inverse-Gamma distribution with shape $\alpha > 0$ and scale $\beta > 0$ if and only if its reciprocal $1/X$ follows a [[gamma_distribution|Gamma distribution]] with shape $\alpha$ and rate $\beta$:

$$
p(x \mid \alpha, \beta) = \frac{\beta^\alpha}{\Gamma(\alpha)}\, x^{-\alpha - 1} \exp\!\left(-\frac{\beta}{x}\right)
$$

Its moments exist only for sufficiently large shape:

$$
\mathbb{E}[X] = \frac{\beta}{\alpha - 1} \quad (\alpha > 1), \qquad \operatorname{Var}(X) = \frac{\beta^2}{(\alpha - 1)^2(\alpha - 2)} \quad (\alpha > 2)
$$

# Conjugacy for Normal variances

The Inverse-Gamma is the [[conjugate_distributions|conjugate prior]] for the variance $\sigma^2$ of a [[normal_distribution|Normal distribution]] with known mean $\mu$. Given $n$ observations $x_1, \dots, x_n$ with sum of squared deviations $S = \sum_{i=1}^n (x_i - \mu)^2$:

$$
\sigma^2 \mid x \sim \operatorname{InverseGamma}\!\left(\alpha + \frac{n}{2},\, \beta + \frac{S}{2}\right)
$$

Because $1/\sigma^2$ is Gamma-distributed, this is the exact counterpart of the Gamma prior on precision, and in hierarchical settings you can pool across group variances $\sigma_c^2 \sim \operatorname{InverseGamma}(\alpha, b)$ with a shared conjugate Gamma hyperprior on the scale $b$ (as in [[detecting-deployment-changepoints|deployment changepoint detection]]).

# Pitfalls as a vague scale prior

The factor $\exp(-\beta / x)$ forces the density to $0$ exponentially fast as $x \to 0^+$. Consequently, "non-informative" priors like $\operatorname{InverseGamma}(\epsilon, \epsilon)$ are not flat near zero: they actively repel variance components away from $0$ and inflate small hierarchical scales (Gelman 2006; see [[prior_choice|Prior choice]]).

Where the Inverse-Gamma *does* shine in modern samplers is as a **conditional auxiliary building block**: chaining two Inverse-Gamma distributions recovers the [[half_cauchy_distribution|Half-Cauchy distribution]] (and powers the [[horsehoe|Horseshoe prior]]), preserving conjugate [[gibbs_sampling|Gibbs]] updates while restoring nonzero density at zero.

([[gamma_distribution|Gamma distribution]] · [[half_cauchy_distribution|Half-Cauchy distribution]] · [[prior_choice|Prior choice]] · [[conjugate_distributions|Conjugate distributions]] · [[horsehoe|Horsehoe prior]] · [[detecting-deployment-changepoints|Detecting regressions and fixes with a Bayesian changepoint model]])

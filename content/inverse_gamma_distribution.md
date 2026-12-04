---
title: "Inverse-gamma distribution"
date: 2022-02-14
lastmod: 2022-02-14
aliases:
  - 61967eb9-6a01-4d0c-a1e9-de25f68f5f4a
---

A positive random variable $X$ follows an Inverse-Gamma distribution with shape $\alpha > 0$ and scale $\beta > 0$ if $1/X \sim \operatorname{Gamma}(\alpha, \beta)$ ([[gamma_distribution|Gamma distribution]]):

$$
p(x \mid \alpha, \beta) = \frac{\beta^\alpha}{\Gamma(\alpha)}\, x^{-\alpha - 1} \exp\!\left(-\frac{\beta}{x}\right)
$$

Its mean is $\frac{\beta}{\alpha - 1}$ for $\alpha > 1$, and its variance is $\frac{\beta^2}{(\alpha - 1)^2(\alpha - 2)}$ for $\alpha > 2$.

# Conjugacy and scale priors

The Inverse-Gamma is [[conjugate_distributions|conjugate]] to the variance $\sigma^2$ of a [[normal_distribution|Normal distribution]] with known mean $\mu$: given $n$ observations with sum of squares $S = \sum_{i=1}^n (x_i - \mu)^2$,

$$
\sigma^2 \mid x \sim \operatorname{InverseGamma}\!\left(\alpha + \frac{n}{2},\, \beta + \frac{S}{2}\right)
$$

When pooling group variances $\sigma_c^2 \sim \operatorname{InverseGamma}(\alpha, b)$, the scale $b$ also has a conjugate Gamma conditional (used in [[detecting-deployment-changepoints|deployment changepoint detection]]).

Because $\exp(-\beta / x)$ vanishes rapidly as $x \to 0^+$, $\operatorname{InverseGamma}(\epsilon, \epsilon)$ repels small hierarchical variance components away from zero ([[prior_choice|Prior choice]]). It is still useful as an auxiliary variable inside [[gibbs_sampling|Gibbs samplers]], since a hierarchy of two Inverse-Gammas yields a [[half_cauchy_distribution|Half-Cauchy]] prior (and the [[horsehoe|Horseshoe prior]]).

([[gamma_distribution|Gamma distribution]] · [[half_cauchy_distribution|Half-Cauchy distribution]] · [[prior_choice|Prior choice]] · [[conjugate_distributions|Conjugate distributions]] · [[horsehoe|Horsehoe prior]] · [[detecting-deployment-changepoints|Detecting regressions and fixes with a Bayesian changepoint model]])

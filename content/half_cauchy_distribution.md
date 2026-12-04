---
title: "Half-Cauchy distribution"
date: 2022-02-14
lastmod: 2022-08-31
aliases:
  - 45ccc897-f07c-4adc-9142-9ae8870fbddc
---

The Half-Cauchy is defined on $\mathbb{R}^+$ and is [[cauchy_distribution|Cauchy distributed]] on this domain:

$$
p(x \mid A) = \frac{2}{\pi A \left(1 + (x / A)^2\right)}, \qquad x > 0
$$

It has finite density $2 / (\pi A)$ at $x = 0$ and heavy tails, which makes it a better default prior for hierarchical standard deviations than an [[inverse_gamma_distribution|Inverse-Gamma]] (Gelman 2006; see [[prior_choice|Prior choice]]).

# Inverse-Gamma mixture

$\tau \sim \operatorname{HalfCauchy}(A)$ is equivalent to a mixture of two [[inverse_gamma_distribution|Inverse-Gamma]] distributions (Wand et al. 2011; Huang & Wand 2013):

$$
\begin{aligned}
\tau^2 \mid \xi &\sim \operatorname{InverseGamma}\!\left(\tfrac{1}{2},\, \xi^{-1}\right) \\
\xi &\sim \operatorname{InverseGamma}\!\left(\tfrac{1}{2},\, A^{-2}\right)
\end{aligned}
$$

Writing $u = \xi^{-1} \sim \operatorname{Gamma}(1/2, A^{-2})$, the conjugate [[gibbs_sampling|Gibbs]] conditionals for the variance $\tau^2$ of $m$ zero-mean Normal (or precision-weighted Student-$t$) effects with sum of squares $S$ are:

$$
\begin{aligned}
\tau^2 \mid S, u &\sim \operatorname{InverseGamma}\!\left(\frac{m + 1}{2},\, u + \frac{S}{2}\right) \\
u \mid \tau^2 &\sim \operatorname{Gamma}\!\left(1,\, \frac{1}{A^2} + \frac{1}{\tau^2}\right)
\end{aligned}
$$

This is used for the [[horsehoe|Horseshoe prior]] and for the scale parameters in [[ranking-providers-crossed-random-effects|provider ranking]].

# References

- Andrew Gelman, *Prior distributions for variance parameters in hierarchical models*, Bayesian Analysis 1(3) (2006), 515–534.
- Alan Huang & M. P. Wand, *Simple marginally noninformative prior distributions for covariance matrices*, Bayesian Analysis 8(2) (2013), 439–452.
- Enes Makalic & Daniel F. Schmidt, *High-Dimensional Bayesian Regularised Regression with the BayesReg Package* ([ArXiv](https://arxiv.org/abs/1611.06649)).

([[cauchy_distribution|Cauchy distribution]] · [[inverse_gamma_distribution|Inverse-gamma distribution]] · [[prior_choice|Prior choice]] · [[gibbs_sampling|Gibbs sampling]] · [[horsehoe|Horsehoe prior]] · [[ranking-providers-crossed-random-effects|Ranking inference providers with a crossed random-effects model]])

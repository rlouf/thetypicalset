---
title: "Half-Cauchy distribution"
date: 2022-02-14
lastmod: 2022-08-31
aliases:
  - 45ccc897-f07c-4adc-9142-9ae8870fbddc
---

The Half-Cauchy distribution $\operatorname{HalfCauchy}(A)$ with scale $A > 0$ is the positive half of the [[cauchy_distribution|Cauchy distribution]]:

$$
p(x \mid A) = \frac{2}{\pi A \left(1 + (x / A)^2\right)}, \qquad x > 0
$$

It has finite, positive density $2 / (\pi A)$ at $x = 0$ and heavy tails ($O(x^{-2})$), so its mean and variance are infinite. Those two properties make it a strong default prior for hierarchical standard deviations $\tau$ (Gelman 2006; see [[prior_choice|Prior choice]]): unlike an [[inverse_gamma_distribution|Inverse-Gamma]] prior, it lets near-zero variance components shrink cleanly to zero while still accommodating genuinely large group scales.

# Inverse-Gamma scale mixture

A Half-Cauchy prior on a standard deviation $\tau$ can be written as a scale mixture of [[inverse_gamma_distribution|Inverse-Gamma]] distributions (Wand et al. 2011; Huang & Wand 2013):

$$
\begin{aligned}
\tau^2 \mid \xi &\sim \operatorname{InverseGamma}\!\left(\tfrac{1}{2},\, \xi^{-1}\right) \\
\xi &\sim \operatorname{InverseGamma}\!\left(\tfrac{1}{2},\, A^{-2}\right)
\end{aligned}
\quad \Longleftrightarrow \quad \tau \sim \operatorname{HalfCauchy}(A)
$$

Writing $u = \xi^{-1} \sim \operatorname{Gamma}(1/2, A^{-2})$, this gives exact conjugate [[gibbs_sampling|Gibbs]] conditionals whenever $\tau^2$ is the variance of $m$ zero-mean Normal (or precision-weighted Student-$t$) effects with weighted sum of squares $S$:

$$
\begin{aligned}
\tau^2 \mid S, u &\sim \operatorname{InverseGamma}\!\left(\frac{m + 1}{2},\, u + \frac{S}{2}\right) \\
u \mid \tau^2 &\sim \operatorname{Gamma}\!\left(1,\, \frac{1}{A^2} + \frac{1}{\tau^2}\right)
\end{aligned}
$$

This trick powers both the [[horsehoe|Horseshoe prior]] and the hierarchical scale updates in [[ranking-providers-crossed-random-effects|provider ranking]].

# References

- Andrew Gelman, *Prior distributions for variance parameters in hierarchical models*, Bayesian Analysis 1(3) (2006), 515–534.
- Alan Huang & M. P. Wand, *Simple marginally noninformative prior distributions for covariance matrices*, Bayesian Analysis 8(2) (2013), 439–452.
- Enes Makalic & Daniel F. Schmidt, *High-Dimensional Bayesian Regularised Regression with the BayesReg Package* ([ArXiv](https://arxiv.org/abs/1611.06649)).

([[cauchy_distribution|Cauchy distribution]] · [[inverse_gamma_distribution|Inverse-gamma distribution]] · [[prior_choice|Prior choice]] · [[gibbs_sampling|Gibbs sampling]] · [[horsehoe|Horsehoe prior]] · [[ranking-providers-crossed-random-effects|Ranking inference providers with a crossed random-effects model]])

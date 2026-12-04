---
title: "Student t distribution"
date: 2022-02-14
lastmod: 2022-02-15
aliases:
  - 9f774e2f-c51c-443e-bab4-5bd2f831f862
---

The location-scale Student-$t$ distribution $t_\nu(\mu, \sigma^2)$ with degrees of freedom $\nu > 0$ has density:

$$
p(x \mid \nu, \mu, \sigma^2) = \frac{\Gamma\!\left(\frac{\nu + 1}{2}\right)}{\Gamma\!\left(\frac{\nu}{2}\right)\sqrt{\pi \nu \sigma^2}} \left(1 + \frac{(x - \mu)^2}{\nu \sigma^2}\right)^{-\frac{\nu + 1}{2}}
$$

Setting $\nu = 1$ gives the [[cauchy_distribution|Cauchy distribution]]; letting $\nu \to \infty$ recovers $\operatorname{Normal}(\mu, \sigma^2)$ ([[normal_distribution|Normal distribution]]). The mean $\mu$ exists for $\nu > 1$, and the variance $\frac{\nu}{\nu - 2}\sigma^2$ is finite only for $\nu > 2$.

# Normal-Gamma scale mixture

The Student-$t$ can be written as a [[gaussian_scale_mixture|Gaussian scale mixture]]:

$$
\begin{aligned}
X \mid \lambda &\sim \operatorname{Normal}\!\left(\mu,\, \frac{\sigma^2}{\lambda}\right) \\
\lambda &\sim \operatorname{Gamma}\!\left(\frac{\nu}{2},\, \frac{\nu}{2}\right)
\end{aligned}
\quad \Longleftrightarrow \quad X \sim t_\nu(\mu, \sigma^2)
$$

In a [[gibbs_sampling|Gibbs sampler]], conditioning on $\lambda$ makes $X$ Gaussian with precision $\lambda / \sigma^2$, and the full conditional of $\lambda$ is conjugate [[gamma_distribution|Gamma]]:

$$
\lambda \mid x, \mu, \sigma^2, \nu \sim \operatorname{Gamma}\!\left(\frac{\nu + 1}{2},\, \frac{\nu + (x - \mu)^2 / \sigma^2}{2}\right)
$$

Large residuals get small precision weights $\lambda$, which down-weights outliers instead of letting them inflate $\sigma^2$ or shift $\mu$. For priors on $\nu$, see [[prior_choice|Prior choice]].

([[gaussian_scale_mixture|Gaussian scale mixture]] · [[gamma_distribution|Gamma distribution]] · [[cauchy_distribution|Cauchy distribution]] · [[normal_distribution|Normal distribution]] · [[prior_choice|Prior choice]] · [[ranking-providers-crossed-random-effects|Ranking inference providers with a crossed random-effects model]] · [[detecting-deployment-changepoints|Detecting regressions and fixes with a Bayesian changepoint model]])

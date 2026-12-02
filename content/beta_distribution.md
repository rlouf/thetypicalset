---
title: "Beta distribution"
---

The Beta distribution is defined on $(0, 1)$ with shape parameters $\alpha > 0$ and $\beta > 0$:

$$
p(x \mid \alpha, \beta) = \frac{1}{\operatorname{B}(\alpha, \beta)}\, x^{\alpha - 1} (1 - x)^{\beta - 1}, \qquad \operatorname{B}(\alpha, \beta) = \frac{\Gamma(\alpha)\Gamma(\beta)}{\Gamma(\alpha + \beta)}
$$

Its mean is $\frac{\alpha}{\alpha + \beta}$ and its variance is $\frac{\alpha\beta}{(\alpha + \beta)^2(\alpha + \beta + 1)}$.

# Conjugacy

The Beta distribution is [[conjugate_distributions|conjugate]] to the Bernoulli, [[binomial_distribution|Binomial]], Geometric, and [[negative_binomial_distribution|Negative Binomial]] likelihoods. With a $\operatorname{Beta}(\alpha, \beta)$ prior and $k$ successes in $n$ trials:

$$
p \mid k, n \sim \operatorname{Beta}(\alpha + k,\, \beta + n - k)
$$

Here $\alpha$ and $\beta$ act as prior pseudo-counts of successes and failures: $\operatorname{Beta}(1, 1)$ is uniform on $(0, 1)$, $\operatorname{Beta}(1/2, 1/2)$ is Jeffreys' prior, and $\operatorname{Beta}(1, 9)$ sets a prior mean of $0.1$ with the weight of $10$ trials (used for the daily changepoint probability $\pi$ in [[detecting-deployment-changepoints|deployment changepoint detection]]).

For more than two categories on the simplex, it generalizes to [[the_dirichlet_distribution|the Dirichlet distribution]].

([[conjugate_distributions|Conjugate distributions]] · [[binomial_distribution|Binomial distribution]] · [[the_dirichlet_distribution|The Dirichlet distribution]] · [[detecting-deployment-changepoints|Detecting regressions and fixes with a Bayesian changepoint model]])

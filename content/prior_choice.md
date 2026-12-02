---
title: "Prior choice"
aliases:
  - 20e72445-506f-4bb1-a97c-a5b3fa24d625
---

# Negative Binomial

Generic priors often fail dramatically when used for the dispersion parameter of the [[negative_binomial_distribution|Negative Binomial Distribution]].

In PyMC3 the Negative binomial distribution can be parametrized in terms of the mean $\mu$ and the dispersion parameter $\alpha$ so that

```latex
\begin{equation}
  \sigma^{2} = \mu + \alpha \mu^{2}
\end{equation}
```

We typically want $\alpha$ to be small-ish, which can be problematic when $\mu$ is large. A typically prior choice would be to define $\gamma = 1 / \alpha$ and

```latex
\begin{equation}
  \gamma \sim \HalfCauchy(10e-2)
\end{equation}
```

So $\gamma$ can take arbitrarily large values. We can see it by rewriting the Negative binomial as:

```latex
\begin{align}
  X | z &\sim \operatorname{Poisson}(\mu \, z)\\
  z &\sim \operatorname{Gamma}(\gamma^{-1}, \gamma^{-1})
\end{align}
```

and the standard deviation of $z$ is $\sqrt{\gamma}$. This Gamma distribution has a mean of $1$ and a variance of $\gamma$. (simpson2018) suggests that the prior should be put on $\sqrt{\gamma}$, which can be seen as a deviation $d(\gamma)$ so that if $d(\gamma$)\$ is increased by one unit the square root of the information lost by replacing this model by the base model (Poisson, which occurs when $\Gamma$ =0) is increases by one. See (simpson2015) and (simpson2017) for more information.

## Numerically

Are there general numerical transformations on the computation graph that we can learn from this example?

### Model implementation in PyMC3

The original model is written:

```python
alpha = pm.HalfNormal("alpha", 10e-2)
Y = pm.NegativeBinomial("Y", mu, alpha)
```

While the reparametrized model is written:

```python
alpha = pm.HalfNormal("alpha", 10e-2)
phi = pm.Gamma("phi", tt.sqrt(alpha), tt.sqrt(alpha))
Y = pm.Poisson("Y", mu * phi)
```

Note that we introduced a new degree of liberty by expanding the Negative Binomial in its canonical form.

### The logpdf

The logpdf of the negative binomial of parameters $\mu$ and $\alpha$ is implemented as

```python
def logpdf_negativebinomial(x, mu, alpha):
    return (binomln(x + alpha -1, x)
            + logpow(mu, x)
            - logpow(mu+alpha, x)
            + logpow(alpha, alpha)
            - logpow(mu+alpha, alpha)
    )
```

While the Poisson is implemented as:

```python
def logpdf_poisson(x, mu, phi):
    return aet.log(aet.gammainc(X + 1, mu * phi))
```

And the Gamma distribution as:

```python
def logpdf_gamma(phi, alpha):
    return (-gmmaln(alpha)
            + logpow(alpha, alpha)
            - alpha * phi
            + logpow(phi, alpha - 1)
    )
```

So the logpdf of the re-parametrized negative binomial is given by:

```python
def logpdf_reparam(x, mu, alpha, phi):
    return (
        aet.log(aet.gammainc(X + 1, mu * phi))
        -gmmaln(alpha)
        + logpow(alpha, alpha)
        - alpha * phi
        + logpow(phi, alpha - 1)
    )
```

# Hierarchical scale parameters

Putting a weakly informative $\operatorname{InverseGamma}(\epsilon, \epsilon)$ prior on a variance component $\tau^2$ is a classic trap: the [[inverse_gamma_distribution|Inverse-Gamma]] density vanishes exponentially fast at $0$, so it actively repels small scale parameters away from zero. In hierarchical models where a variance component may genuinely be tiny (such as within-pair endpoint variation in [[ranking-providers-crossed-random-effects|provider ranking]]), $\operatorname{InverseGamma}(1, 1)$ inflates near-zero scales.

A [[half_cauchy_distribution|Half-Cauchy]] prior $\tau \sim \operatorname{HalfCauchy}(A)$ puts finite, nonzero density at $\tau = 0$ while retaining heavy tails for large scales (Gelman 2006). Through the Huang & Wand (2013) scale-mixture representation:

$$
\tau^2 \mid \xi \sim \operatorname{InverseGamma}\!\left(\tfrac{1}{2},\, \xi^{-1}\right), \qquad \xi \sim \operatorname{InverseGamma}\!\left(\tfrac{1}{2},\, A^{-2}\right)
$$

it stays fully conjugate inside a [[gibbs_sampling|Gibbs sampler]] without repelling small scales from zero.

# Student-t degrees of freedom

When placing a [[student_t_distribution|Student-t]] prior $a_j \sim t_\nu(0, \tau^2)$ on hierarchical effects (represented as a [[gaussian_scale_mixture|Normal-Gamma scale mixture]]), Juárez & Steel (2010) recommend $\nu \sim \operatorname{Gamma}(2, 0.1)$: it peaks around $\nu = 10$ and gives meaningful mass to both heavy-tailed ($\nu \approx 4$) and near-Normal ($\nu > 30$) regimes.

In Binomial-logit models with zero-failure groups (e.g. $0$ failures in millions of calls), allowing $\nu \le 2$ is dangerous because the Student-$t$ variance becomes infinite and one-sided observations can drift arbitrarily far into the tail. Restricting the prior to $\nu \ge 3$ preserves finite variance while keeping heavy tails. When sampling $\nu$ on a non-uniform discrete grid (such as $\{3, 4, 5, 7, 10, 15, 25, 50, 100\}$), weight each grid point by its exact [[gamma_distribution|Gamma]] Voronoi cell mass rather than raw point density so log-spaced grids do not distort the prior.

([[bayesian_statistics|Bayesian statistics]] · [[half_cauchy_distribution|Half-Cauchy distribution]] · [[inverse_gamma_distribution|Inverse-gamma distribution]] · [[student_t_distribution|Student t distribution]] · [[ranking-providers-crossed-random-effects|Ranking inference providers with a crossed random-effects model]])


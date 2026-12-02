---
title: "Ranking inference providers with a crossed random-effects model"
---

When dozens of inference providers serve overlapping subsets of open-weight models, raw broken tool-call rates are misleading. One provider may look worse only because it hosts harder models, another may fail badly on a single `(provider, model)` deployment while running everything else cleanly, and daily error rates swing far more than binomial sampling noise allows. This is the weekly ranking model behind [the .txt Tool-Call Index](https://providers.dottxt.ai) and [Your open model isn't bad at tool calling](https://blog.dottxt.ai/your-open-model-isnt-bad-at-tool-calling.html).

# Model

Over a seven-day window, each endpoint $e$ (a quantization, region, or serving tier) belongs to a `(provider, model)` cell $c = (p(e), j(e))$. On day $d$ we observe $k_{ed}$ broken tool calls out of $n_{ed}$ requests. We model the counts directly with a [[binomial_distribution|Binomial]] likelihood on the log-odds scale rather than a [[normal_distribution|Normal]] approximation on empirical log-odds, because a cell with zero failures in $50{,}000$ calls gives a one-sided upper bound on the error rate, not a point estimate set by a $1/2$ continuity correction:

$$
k_{ed} \sim \operatorname{Binomial}\!\left(n_{ed},\, \operatorname{logistic}(z_{ed})\right)
$$

Daily rates vary roughly $120\times$ more than pure binomial variance allows ($\tau_{\text{day}} \approx 0.8$ on the log-odds), so each day gets its own deviation around the endpoint's weekly level $\eta_e$:

$$
z_{ed} = \eta_e + \delta_{ed}, \qquad \delta_{ed} \sim \operatorname{Normal}(0, \tau_{\text{day}}^2)
$$

We then decompose each endpoint's level into a global intercept ($\mu$), a model effect ($a_j$), a provider effect ($b_p$), a `(provider, model)` pair effect ($c_{pj}$), and an endpoint offset within that pair ($u_e$):

$$
\eta_e = \mu + a_{j(e)} + b_{p(e)} + c_{(p,j)(e)} + u_e
$$

## Priors

### Global intercept

We put a flat prior on $\mu$. With hundreds of endpoints and thousands of calls per day, the overall log-odds baseline is tightly pinned by the data.

### Model and provider effects

$$
a_j \sim t_{\nu_a}(0, \tau_{\text{model}}^2), \qquad b_p \sim t_{\nu_b}(0, \tau_{\text{provider}}^2)
$$

A few providers sit far in the tail (excess kurtosis around $7$ under a Normal fit). Using a Normal prior lets those extremes inflate $\tau_{\text{provider}}$ and pull the mean off-centre, so $a_j$ and $b_p$ get heavy-tailed [[student_t_distribution|Student-t]] priors.

### Pair and endpoint effects

$$
c_{pj} \sim \operatorname{Normal}(0, \tau_{\text{pair}}^2), \qquad u_e \sim \operatorname{Normal}(0, \tau_{\text{endpoint}}^2)
$$

The pair effect $c_{pj}$ absorbs deployment-specific bugs (a broken parser or chat template on one model) so they do not drag down $b_p$, and $u_e$ separates serving tiers and quantizations within the same pair. Both stay Normal: fitting a Student-$t$ on $c_{pj}$ pushes its degrees of freedom straight to the top of the grid ($\nu = 100$) and lets $\nu$ trade off against $\tau_{\text{pair}}$.

### Scale parameters

$$
\tau_{\text{model}},\, \tau_{\text{provider}},\, \tau_{\text{pair}},\, \tau_{\text{endpoint}},\, \tau_{\text{day}} \sim \operatorname{HalfCauchy}(1)
$$

We use a [[half_cauchy_distribution|Half-Cauchy]] prior on every standard deviation rather than an [[inverse_gamma_distribution|Inverse-Gamma]] $\operatorname{InverseGamma}(1, 1)$, which vanishes at zero and repels small variance components like $\tau_{\text{endpoint}}$ away from zero (see [[prior_choice|Prior choice]]).

### Degrees of freedom

$$
\nu_a,\, \nu_b \sim \operatorname{Gamma}(2, 0.1)\;\mathbb{I}(\nu \ge 3)
$$

We use the Juárez & Steel (2010) [[gamma_distribution|Gamma]] prior truncated to $\nu \ge 3$ so every Student-$t$ component keeps a finite variance. Allowing $\nu \le 2$ gives infinite variance and lets zero-failure providers with millions of calls drift arbitrarily far into the tail.

# Sampling

We fit the model with Metropolis-within-[[gibbs_sampling|Gibbs sampling]] using two scale mixtures: the [[gaussian_scale_mixture|Normal-Gamma representation]] of the Student-$t$ effects and the [[half_cauchy_distribution|Inverse-Gamma representation]] of the Half-Cauchy scales (Huang & Wand 2013).

Each iteration updates $z_{ed}$ with a vectorized random-walk Metropolis step scaled to the local conditional precision, then draws $\eta_e$ conjugately. Because thousands of calls pin each cell's level, alternating between $b_p$ and $c_{pj}$ mixes slowly; we draw $(\mu, a, b)$ with $c_{pj}$ integrated out, then recover $c_{pj}$ from the residuals. Three extra moves keep the chains mixing across edge cases: joint $(\eta_e, z_{ed})$ and $(b_p, \eta_e, z_{ed})$ shifts for zero-failure cells, exact conditional centering shifts along the $(\mu, \bar{a}, \bar{b})$ ridge, and a non-centered ASIS interweaving step (Yu & Meng 2011) on $(\tau_{\text{day}}, z)$. Each $\nu$ is sampled on a discrete grid weighted by exact [[gamma_distribution|Gamma]] Voronoi cell masses.

# Tiers

We express each provider's effect as an odds multiplier $\exp(b_p)$ relative to the centre of the provider distribution rather than the empirical mean, which heavy tails drag upward. Because [[ranking-is-a-posterior|point ranks move around in the middle]] (a median of six places from week to week), we group providers into three tiers from the 95% credible interval of $\exp(b_p)$: `better` if the interval stays below $1$, `worse` if it stays above $1$, and `undecided` if it crosses $1$.

([[bayesian_statistics|Bayesian statistics]] · [[detecting-deployment-changepoints|Detecting regressions and fixes with a Bayesian changepoint model]] · [[ranking-is-a-posterior|A ranking is a posterior, not a sorted list]] · [[gibbs_sampling|Gibbs sampling]] · [[prior_choice|Prior choice]])

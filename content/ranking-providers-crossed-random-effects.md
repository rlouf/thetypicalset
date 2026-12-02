---
title: "Ranking inference providers with a crossed random-effects model"
---

When dozens of inference providers serve overlapping subsets of open-weight models, raw broken tool-call rates are misleading. One provider may look worse only because it hosts harder models, another may fail badly on a single `(provider, model)` deployment while running everything else cleanly, and daily error rates swing far more than binomial sampling noise allows. This is the weekly ranking model behind [the .txt Tool-Call Index](https://providers.dottxt.ai) and [Your open model isn't bad at tool calling](https://blog.dottxt.ai/your-open-model-isnt-bad-at-tool-calling.html).

# Model

Over a seven-day window, each endpoint $e$ (a quantization, region, or serving tier) belongs to a `(provider, model)` cell $c = (p(e), j(e))$. On day $d$ we observe $k_{ed}$ broken tool calls out of $n_{ed}$ requests. We model the counts directly with a [[binomial_distribution|Binomial]] likelihood on the log-odds scale rather than a [[normal_distribution|Normal]] approximation on empirical log-odds, because a cell with zero failures in $50{,}000$ calls gives a one-sided upper bound on the error rate, not a point estimate set by a $1/2$ continuity correction:

$$
k_{ed} \sim \operatorname{Binomial}\!\left(n_{ed},\, \operatorname{logistic}(z_{ed})\right)
$$

where $z_{ed}$ is the log-odds of a broken tool call on endpoint $e$ on day $d$. Daily rates vary roughly $120\times$ more than pure binomial variance allows ($\tau_{\text{day}} \approx 0.8$ on the log-odds), so $z_{ed}$ fluctuates around the endpoint's weekly log-odds level $\eta_e$ as a [[logit_normal_binomial|Logit-Normal Binomial]]:

$$
z_{ed} = \eta_e + \delta_{ed}, \qquad \delta_{ed} \sim \operatorname{Normal}(0, \tau_{\text{day}}^2)
$$

We then decompose each endpoint's level into a global intercept ($\mu$), a model effect ($a_j$), a provider effect ($b_p$), a `(provider, model)` pair effect ($c_{pj}$), and an endpoint offset within that pair ($u_e$) — a hierarchical extension of the [[rasch_model|Rasch model]]:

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

The input data are daily endpoint counts $(n_{ed}, k_{ed})$ — total tool-call requests and failed tool calls — aggregated over a seven-day window from OpenRouter's hourly telemetry. We keep `(provider, model)` cells averaging at least $1{,}000$ tool calls per day on models served by two or more providers (a model served by one provider cannot be separated from that provider), keep endpoints averaging at least $100$ calls per day within those cells, and exclude providers whose documentation does not cover tool calling. (For example, the November 24–30 window has $48$ models, $60$ providers, and $550$ endpoints.)

We fit the model with two chains of Metropolis-within-[[gibbs_sampling|Gibbs sampling]] using two scale mixtures: the [[gaussian_scale_mixture|Normal-Gamma representation]] of the Student-$t$ effects and the [[half_cauchy_distribution|Inverse-Gamma representation]] of the Half-Cauchy scales (Huang & Wand 2013).

Chains are initialized at each day's empirical log-odds $z_{ed}^{(0)} = \log\frac{k_{ed} + 1/2}{n_{ed} - k_{ed} + 1/2}$ with local sampling variance $s_{ed}^2 = (k_{ed} + 1/2)^{-1} + (n_{ed} - k_{ed} + 1/2)^{-1}$. Only the daily log-odds $z_{ed}$ touch the raw counts $(n_{ed}, k_{ed})$ directly through the Binomial log-likelihood $k_{ed} z_{ed} - n_{ed} \log(1 + e^{z_{ed}})$; every higher layer only sees the current latent $z_{ed}$. Each iteration runs:

- A vectorized random-walk Metropolis step on every $z_{ed}$ against $(n_{ed}, k_{ed})$ and $\eta_e$, with step size scaled to $(s_{ed}^{-2} + \tau_{\text{day}}^{-2})^{-1/2}$, followed by a conjugate Normal draw of $\eta_e$ given its days.
- Joint Metropolis shifts on $(\eta_e, z_{ed})$ and $(b_p, \eta_e, z_{ed})$ against the Binomial likelihood while holding residuals fixed, so zero-failure endpoints and providers mix freely, plus a non-centered ASIS interweaving step (Yu & Meng 2011) on $(\tau_{\text{day}}, z)$ along $z_{ed} = \eta_e + \tau_{\text{day}}\epsilon_{ed}$.
- Conjugate Normal draws of $(\mu, a, b)$ from the endpoint levels $\eta_e$ with the pair effects $c_{pj}$ integrated out (alternating between $b_p$ and $c_{pj}$ crawls when thousands of calls pin each cell), followed by exact conditional centering shifts along the $(\mu, \bar{a}, \bar{b})$ ridge and recovery of $c_{pj}$ and $u_e$ from the residuals.
- Conjugate updates of all variance components through their Huang–Wand auxiliary variables, Gamma draws for the Student-$t$ precision weights, and discrete draws of $\nu_a, \nu_b$ weighted by exact [[gamma_distribution|Gamma]] Voronoi cell masses.

We run $20{,}000$ iterations per chain ($5{,}000$ burn-in, thinned by $15$) and reject any fit whose worst split $\hat{R} > 1.05$ or minimum $\text{ESS} < 100$ across the variances, $\mu$, model effects, and provider effects.

# Tiers

We express each provider's effect as an odds multiplier $\exp(b_p)$ relative to the centre of the provider distribution rather than the empirical mean, which heavy tails drag upward. Because [[ranking-is-a-posterior|point ranks move around in the middle]] (a median of six places from week to week), we group providers into three tiers from the 95% credible interval of $\exp(b_p)$: `better` if the interval stays below $1$, `worse` if it stays above $1$, and `undecided` if it crosses $1$.

([[bayesian_statistics|Bayesian statistics]] · [[detecting-deployment-changepoints|Detecting regressions and fixes with a Bayesian changepoint model]] · [[ranking-is-a-posterior|A ranking is a posterior, not a sorted list]] · [[gibbs_sampling|Gibbs sampling]] · [[prior_choice|Prior choice]])

---
title: "Ranking inference providers with a crossed random-effects model"
---

Open-weight models are served by dozens of inference providers, and each provider serves a different subset of models across different quantizations, regions, and serving tiers. Comparing raw broken tool-call rates across providers mixes four distinct sources of variation: which models a provider hosts, how reliably the provider runs inference in general, isolated bugs on a specific `(provider, model)` deployment, and day-to-day traffic noise. This is the weekly ranking model behind [the .txt Tool-Call Index](https://providers.dottxt.ai) and [Your open model isn't bad at tool calling](https://blog.dottxt.ai/your-open-model-isnt-bad-at-tool-calling.html).

# Generative model

Over a seven-day window, let each endpoint $e$ belong to cell $c = (p(e), j(e))$ — provider $p$ serving model $j$ — and observe $k_{ed}$ failed tool calls out of $n_{ed}$ requests on day $d$. Working on the log-odds scale, the daily counts follow a [[binomial_distribution|Binomial]] likelihood around a latent daily log-odds $z_{ed} = \eta_e + \delta_{ed}$:

$$
\begin{aligned}
k_{ed} &\sim \operatorname{Binomial}\!\left(n_{ed},\, \operatorname{logistic}(\eta_e + \delta_{ed})\right) \\
\eta_e &= \mu + a_{j(e)} + b_{p(e)} + c_{(p,j)(e)} + u_e
\end{aligned}
$$

The five additive components decompose variation hierarchically:

$$
\begin{aligned}
a_j &\sim t_{\nu_a}\!\left(0,\, \tau_{\text{model}}^2\right) & b_p &\sim t_{\nu_b}\!\left(0,\, \tau_{\text{provider}}^2\right) \\
c_{pj} &\sim \operatorname{Normal}\!\left(0,\, \tau_{\text{pair}}^2\right) & u_e &\sim \operatorname{Normal}\!\left(0,\, \tau_{\text{endpoint}}^2\right) \\
\delta_{ed} &\sim \operatorname{Normal}\!\left(0,\, \tau_{\text{day}}^2\right)
\end{aligned}
$$

with weakly informative [[half_cauchy_distribution|Half-Cauchy]] priors on every standard deviation and a [[gamma_distribution|Gamma]] prior on the degrees of freedom (truncated to $\nu \ge 3$ on a discrete grid):

$$
\begin{aligned}
\tau_\bullet &\sim \operatorname{HalfCauchy}(1) \\
\nu_a, \nu_b &\sim \operatorname{Gamma}(2, 0.1)\;\mathbb{I}(\nu \ge 3)
\end{aligned}
$$

# Why each choice matters

- **Binomial likelihood instead of empirical log-odds.** A normal approximation on $\log\frac{k + 1/2}{n - k + 1/2}$ invents point estimates for zero-failure cells from the $1/2$ continuity correction. The exact [[binomial_distribution|Binomial]] likelihood knows that $0$ failures in $50{,}000$ calls bounds the rate from above without claiming how far below zero it sits.
- **Day-level overdispersion ($\delta_{ed}$).** Daily broken-call rates vary roughly $120\times$ more than pure binomial sampling noise allows ($\tau_{\text{day}} \approx 0.8$ on the log-odds). Leaving $\delta_{ed}$ out treats a week of correlated traffic as independent draws and makes every credible interval dramatically overconfident.
- **Heavy-tailed [[student_t_distribution|Student-t]] effects for models and providers, [[normal_distribution|Normal]] for pairs.** A handful of providers sit far into the tail (excess kurtosis around $7$ under a Normal fit). A Normal prior lets those outliers inflate $\tau_{\text{provider}}$ and drag the population mean; learned $\nu \approx 5$ keeps typical providers at the centre. Truncating the [[prior_choice|Juárez & Steel grid]] at $\nu \ge 3$ preserves finite variance so zero-failure providers with millions of calls cannot drift into an infinite-variance tail. Pair effects stay Normal because their $\nu$ saturates at the top of the grid ($\nu = 100$).
- **Separate pair ($c_{pj}$) and endpoint ($u_e$) levels.** A single broken deployment (such as one provider mishandling one model's wire format) is absorbed by $c_{pj}$ instead of pulling down the provider's global effect $b_p$. Splitting $u_e$ beneath $c_{pj}$ separates quantization and tier differences (standard vs fast vs flex) from the provider's handling of the model.
- **[[half_cauchy_distribution|Half-Cauchy(1)]] scale priors.** An [[inverse_gamma_distribution|Inverse-Gamma]] prior repels small variance components away from zero and inflates $\tau_{\text{endpoint}}$. Representing $\tau \sim \operatorname{HalfCauchy}(1)$ as an Inverse-Gamma scale mixture (Huang & Wand 2013) keeps exact conjugate updates while letting near-zero scales shrink cleanly.

# Inference

The model is fit with a two-chain Metropolis-within-[[gibbs_sampling|Gibbs sampler]] exploiting two [[gaussian_scale_mixture|scale-mixture]] representations:

1. **Daily log-odds ($z_{ed}$):** Vectorized random-walk Metropolis updates on the Binomial likelihood, scaled to the local conditional precision $(s_{ed}^{-2} + \tau_{\text{day}}^{-2})^{-1/2}$.
2. **Endpoint levels ($\eta_e$) and joint shifts:** Conjugate Normal draw given $z$, followed by joint $(\eta_e, z_{ed})$ and $(b_p, \eta_e, z_{ed})$ Metropolis shifts that hold residuals fixed so zero-failure cells and low-noise endpoints mix freely.
3. **Collapsed global effects ($\mu, a, b$):** Because thousands of calls tightly pin each cell's level, alternating between $b_p$ and $c_{pj}$ crawls. Drawing $\mu, a, b$ with the pair effects $c_{pj}$ analytically integrated out — followed by exact conditional centering shifts along the $(\mu, \bar{a}, \bar{b})$ ridge — breaks the autocorrelation.
4. **ASIS interweaving on $\tau_{\text{day}}$:** A non-centered Metropolis step (Yu & Meng 2011) moving $(\tau_{\text{day}}, z)$ jointly along $z = \eta + \tau_{\text{day}}\epsilon$ avoids the hierarchical funnel when day variance is small.
5. **Scale mixtures for Student-$t$ and Half-Cauchy:** Each $a_j, b_p$ carries a Gamma precision weight $\lambda$, each $\nu$ is drawn on a Voronoi-weighted grid given $\lambda$, and each $\tau^2$ is updated conjugately through its Huang–Wand auxiliary variable $\xi^{-1}$.

Fits are gated on split $\hat{R} \le 1.05$ and $\text{ESS} \ge 100$ across all variances, $\mu$, model effects, and provider effects.

# Posterior summaries and tiers

Each provider is reported by its odds multiplier $\exp(b_p)$ relative to the **population centre** (not the empirical mean, which heavy tails drag upward), along with its 95% credible interval, probability of being worse than typical $P(b_p > 0)$, and a 90% rank interval. Because [[ranking-is-a-posterior|point ranks churn in the crowded middle]], providers are grouped into three tiers:

- **Better:** entire 95% credible interval of $\exp(b_p)$ lies below $1$.
- **Worse:** entire 95% credible interval of $\exp(b_p)$ lies above $1$.
- **Undecided:** the 95% interval crosses $1$ (the expected outcome for providers hosting only a few models).

([[bayesian_statistics|Bayesian statistics]] · [[detecting-deployment-changepoints|Detecting regressions and fixes with a Bayesian changepoint model]] · [[ranking-is-a-posterior|A ranking is a posterior, not a sorted list]] · [[gibbs_sampling|Gibbs sampling]] · [[gaussian_scale_mixture|Gaussian scale mixture]] · [[prior_choice|Prior choice]])

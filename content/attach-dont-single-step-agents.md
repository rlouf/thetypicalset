---
title: "Attach to an agent's live shell instead of single-stepping it"
---

Sealing an agent inside an isolated sandbox fixes safety, but hits a control wall on the 5% of turns when it gets stuck on a noisy failure or an interactive CLI (`git rebase -i`, `cargo insta review`, `gdb`, `psql`). Coaching it over five turns of chat burns time and tokens, while killing the container destroys its shell state. Unix already settled this trade-off with `gdb -p`: let the process run quietly for the 95% of work that does not need you, attach directly to its live persistent shell when human muscle memory is faster, fix the snag, and hand control back (`Ctrl-]`).

([[ui-verbosity-compensates-for-missing-isolation|UI verbosity compensates for missing isolation]] · [[agent-is-not-the-workspace|The agent is not the workspace]] · [[every-os-is-shaped-by-its-user|Every operating system is shaped by its user]] · [[safety-lives-in-the-namespace|Agent safety should live in the namespace, not in permission modals]] · [[judgement-bottleneck|Judgement is now the bottleneck]] · [[blog/verbosity-is-about-trust|Verbosity Is About Trust]])

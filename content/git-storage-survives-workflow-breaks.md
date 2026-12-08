---
title: "Git's storage layer survives the agent era; its workflow layer does not"
---

Git was designed in 2005 for thousands of human kernel contributors coordinating over mailing lists. Its storage model (content-addressed snapshots, a commit DAG, cheap local clones, the reflog) holds up well when agents write code, because immutable hashes keep non-deterministic runs reproducible after the fact.

What breaks are the implicit assumptions about who writes commits and how they coordinate. Git assumes scarce human writers, minutes or hours between commits, a handful of branches per person, and out-of-band coordination over Slack or mailing lists. When parallel agents open dozens of speculative branches and treat commits as search steps rather than atomic human thoughts, `log`, `blame`, `bisect`, `Author: Name <email>`, and PR review stop matching the work. The plumbing stays useful, while the workflow layer above it needs a metadata layer for intent, session identity, and provenance.

([[semantic-conflicts-explode-at-agent-throughput|At agent throughput, textual conflicts shrink and semantic conflicts explode]] · [[diff-residue-thinking|The diff is the residue of thinking]] · [[code-without-reasoning|Code without reasoning is archeology]] · [[commit-msg-lossy-proxy|Commit messages are a lossy proxy for reasoning]] · [[session-traces-artifact|Agent traces are first-class artifact of software development]] · [[blog/thoughts-on-coding-agents|The bottleneck was never the code]] · [[blog/git-nix-bazel-for-prompts|Git, Nix and Bazel, and prompts]])

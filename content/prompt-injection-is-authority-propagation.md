---
title: "Prompt injection is an authority propagation problem"
---

Most prompt-injection defenses try to inspect inputs and flag malicious text. That turns security into an adversarial classification problem against arbitrary strings.

A better question is what authority untrusted content can cause the agent to exercise. Assume the model can be persuaded and restrict what it is allowed to do before it reads anything untrusted. Pre-commit a capability envelope from trusted context alone (permitted paths, command families, network access, argument schemas, not just tool names, since `bash` by itself is unbounded). Untrusted content can then inform data flow freely without ever steering control flow or expanding capability.

([[security-boundary-is-kv-cache-boundary|The prompt-injection boundary and the KV-cache boundary are the same boundary]] · [[safety-lives-in-the-namespace|Agent safety should live in the namespace, not in permission modals]] · [[blog/one-tool-everything-is-a-file|Everything Is a File: Building an Agent Harness on Plan 9]])

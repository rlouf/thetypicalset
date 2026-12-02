---
title: "Agent safety should live in the namespace, not in permission modals"
---

Asking a human to click Allow or Deny forty times a session is not security; it is an invitation to turn on `--dangerously-skip-permissions`. That false dichotomy only exists because the agent runs inside the host's namespace, with access to your network, files, and credentials. Plan 9 solved confinement structurally with per-process private namespaces and `factotum`-style secret isolation: credentials stay outside the application, and if a resource is not mounted in your tree, it does not exist to you. Put the agent inside a zero-network VM with host-brokered capabilities mounted as files, and safety stops being an interactive dialog and becomes a property of the environment.

([[every-os-is-shaped-by-its-user|Every operating system is shaped by its user]] · [[start_with_designing_the_api_you_want|Start with designing the API you want]] · [[blog/one-tool-everything-is-a-file|Everything Is a File: Building an Agent Harness on Plan 9]])

---
title: "Agent safety should live in the namespace, not in permission modals"
---

Asking a human to click Allow or Deny forty times a session invites `--dangerously-skip-permissions`, and layering agentic auto-approval classifiers on top only trades approval fatigue for probabilistic gatekeeping over a still-privileged host namespace. Both patches exist because the agent runs with access to your network, files, and credentials in the first place. Plan 9 solved confinement structurally with per-process private namespaces and `factotum`-style secret isolation: credentials stay outside the application, and if a resource is not mounted in your tree, it does not exist to you. Put the agent inside a zero-network VM with host-brokered capabilities mounted as files, and safety stops being a per-command judgment call and becomes a property of the environment.

([[every-os-is-shaped-by-its-user|Every operating system is shaped by its user]] · [[ui-verbosity-compensates-for-missing-isolation|UI verbosity compensates for missing isolation]] · [[start_with_designing_the_api_you_want|Start with designing the API you want]] · [[blog/one-tool-everything-is-a-file|Everything Is a File: Building an Agent Harness on Plan 9]] · [[blog/verbosity-is-about-trust|Verbosity Is About Trust]])

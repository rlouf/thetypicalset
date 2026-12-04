---
title: "CLIs need a --full help flag for agents"
---

`--help` was written for humans who already know most of a tool and just need a reminder of a flag name. Agents have the opposite need. They can map intent to a command easily, then burn several retries on undocumented flag formats, exit codes, resource ordering, and gotchas.

`llms.txt` solved the equivalent problem for noisy web pages. Adding a `help --full` flag (with `help <subcommand> --full` for slicing) solves it for CLI tools in plain text without a new registry or sidecar file that can drift out of sync. Every agent already runs `--help` first, so a single line pointing to `help --full` makes the complete manual discoverable on its own.

([[tool-sprawl-is-protocol-fragmentation|Tool sprawl is a symptom of protocol fragmentation]] · [[an_api_is_good_when_you_do_not_think_about_it|An API is good when you do not think about it]] · [[every-os-is-shaped-by-its-user|Every operating system is shaped by its user]] · [[blog/one-tool-everything-is-a-file|Everything Is a File: Building an Agent Harness on Plan 9]])

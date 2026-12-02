---
title: "The agent is not the workspace"
---

Most coding agents ask you to enter their TUI and let the agent mediate the rest of your machine. The shell, the editor, and Git become downstream of a chat loop.

That gets the layering backwards. The workspace already exists in the shell, the editor, the filesystem, the test runner, and Git. Developers rely on those tools because they compose, stay inspectable, and keep history. An agent should be a transient operator called from the shell that returns normal workspace artifacts: command candidates, patches in your diff tool, and plain session files on disk. When the source of truth stays in the filesystem and Git instead of a chat transcript, the agent remains one tool among many.

([[authority-should-be-legible-at-call-site|Agent authority should be legible at the call site]] · [[every-os-is-shaped-by-its-user|Every operating system is shaped by its user]] · [[blog/a-comma-and-a-question-mark|A comma and a question mark]] · [[blog/emacs-as-ceo-operating-system|I run my company from Emacs]])

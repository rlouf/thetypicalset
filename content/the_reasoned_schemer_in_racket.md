---
title: "The Reasoned Schemer in Racket"
date: 2022-06-22
lastmod: 2022-06-22
aliases:
  - 4e104b5d-8421-4cdd-94c9-12da63392b54
---

I have decided to learn Racket with Relational Programming as an excuse. To run *The Reasoned Schemer*'s examples you need to use an implementation of *minikanren* in Racket. There is a *minikanren* package available in raco, but it departs from the book's syntax too much for my taste. I prefer to install the canonical implementation in the following way:

```bash
raco pkg install github://github.com/miniKanren/Racket-miniKanren/master
```

Which you can then use by calling

```racket
(require "Racket-miniKanren/miniKanren/mk")
```

in the header.

([[minikanren|miniKanren]] · [[relational_programming|Relational programming]])


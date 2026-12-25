# 0001: Layers

`core` is pure. `sim` and `media` adapt the outside world and know only `core`. `recorder` and `server` use all three.
`web` knows only `core` and speaks to the server over HTTP. ESLint enforces it, so the page can never reach a file or a
process, and the cut's rules are the same on both sides.

# Local verification — v0.1.0

The final build was exercised in two independent test layers: pure Node model/CLI tests and real browser interaction tests. The browser uses the same embedded pure core as Node; a separate hand-calculated reference and permutation oracle supplement those checks. This is not a formal proof or an independently authored implementation.

## Commands and actual local output

```text
$ npm run build
> hookorder-lab@0.1.0 build
> node build.mjs

$ npm test
...
ℹ tests 22
ℹ suites 0
ℹ pass 22
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0

$ CHROMIUM_PATH=/path/to/chromium python browser_test.py
Chromium 158.0.8127.0
PASS desktop: preset changes, 3 modes, retry bounds, state and timeline, invalid input, file import/XSS-safe rendering, JSON export, reset/clear, no HTTP(S), no horizontal page overflow
PASS mobile-width: preset changes, 3 modes, retry bounds, state and timeline, invalid input, file import/XSS-safe rendering, JSON export, reset/clear, no HTTP(S), no horizontal page overflow
```

Tests cover failed-before-commit and lost-ACK behavior, duplicate effects, reordered snapshot divergence, retry exhaustion, same-timestamp ordering, per-entity revisions, missing events, malformed inputs, deterministic immutability, independently hand-calculated mixed examples, all 24 permutations of four deliveries with repeated IDs, aggregate attempt invariants, and CLI exit codes. Browser checks use desktop 1440×1000 and mobile-width 390×844 viewports; actual rendering, controls, upload, download, unsafe-string display and outbound HTTP(S) requests were checked. The README screenshot is a real desktop browser capture, not a mockup.

Not verified: native mobile devices, assistive technologies, Firefox, WebKit, actual provider delivery behavior or production transaction concurrency. The GitHub CI workflow is supplied but has not been run remotely at the time of this local verification.

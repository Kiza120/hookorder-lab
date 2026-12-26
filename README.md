# HookOrder Lab

**See what happens when webhooks arrive twice, arrive late, or lose their acknowledgement.**

An offline, deterministic lab for comparing three receiver policies against exactly the same synthetic delivery sequence. Learn why deduplication alone does not make an event-driven application safe from stale updates.

![HookOrder Lab running the mixed-failure scenario in a real Chromium browser](dashboard.png)

## Quick start

- Download or clone this repository and open `index.html` directly in a modern browser. No server, API key, account or installation needed.
- Pick a synthetic scenario, adjust retries, edit/import JSON, and select **Run comparison**. Inspect the event timeline, final state and delivery risks, or download a structured JSON report.
- For a reproducible CLI check, use Node.js 20+ (no npm dependencies):

```sh
node cli.mjs scenario.json --retries 1 --gate revision
node cli.mjs scenario.json --retries 1 --gate unguarded
```

The first command exits 0; the second exits 2 because the modeled receiver has unresolved risks. Invalid arguments/input exit 1. Without `--gate`, the CLI reports results without judging them. CLI defaults to zero automatic retries; the browser demo uses one.

## Why this matters

- [Stripe webhook documentation](https://docs.stripe.com/webhooks#event-ordering) explicitly tells integrators to expect unordered deliveries and account for duplicate events and retries.
- [GitHub webhook documentation](https://docs.github.com/en/webhooks/using-webhooks/handling-failed-webhook-deliveries) states that failed deliveries are not automatically redelivered. Real providers therefore have different delivery policies.
- [Open SaaS issue #748](https://github.com/wasp-lang/open-saas/issues/748) documents a 2026 report about stale Stripe updates overwriting a newer state even when event IDs are deduplicated. It was closed as a duplicate; this is evidence of a reported failure pattern, not proof the defect remains open or widespread.
- [Svix Play](https://docs.svix.com/play) offers webhook capture and fault testing. HookOrder Lab complements those tools with an offline, deterministic comparison of receiver-owned state semantics, rather than forwarding real requests. It does not claim to be the first simulator or a replacement for existing testing tools.

## Three strategies, same inputs

| Policy | Duplicate event ID | Old revision |
|---|---|---|
| Unguarded | Reapplies | Overwrites |
| ID deduplication | Suppresses after successful commit | Overwrites |
| Revision guard | Suppresses after successful commit | Skips stale snapshot |

Default mixed-failure example with one successful fixed-delay retry per failed chain:

| Metric | Unguarded | ID dedupe | Revision guard |
|---|---:|---:|---:|
| Attempts | 9 | 9 | 9 |
| Repeated effects | 2 | 0 | 0 |
| Stale writes | 2 | 2 | 0 |
| Diverged entities | 2 | 2 | 0 |

These are synthetic model outcomes, not provider performance benchmarks or proof of a fault-free production system.

## Scenario format

```json
{
  "events": [
    {"id":"e1","entity":"order-A","revision":1,"value":"paid"},
    {"id":"e2","entity":"order-A","revision":2,"value":"refunded"}
  ],
  "deliveries": [
    {"eventId":"e2","at":1,"result":"ack"},
    {"eventId":"e1","at":2,"result":"ack"}
  ]
}
```

- Events represent complete snapshots of an entity, with a unique nonnegative revision per entity. The latest intended state is the event with the highest revision. Identifiers are strict ASCII tokens; values are bounded single-line text.
- `at` is a synthetic nonnegative integer time. Ties are deterministic; arrivals are processed in sequence order. Any number of explicit deliveries may reference one event; missing events are permitted and surfaced as unresolved.
- `ack` models commit and acknowledgement; `fail_before` models no commit and no ACK; `commit_lost_ack` models a commit followed by missing ACK.
- One explicit delivery starts one retry chain. The optional fixed-delay scheduler repeats failed chains up to the configured per-chain limit (0–4); retry outcomes are configurable. A duplicate/stale snapshot under its guard is short-circuited and ACKed before business logic. This is an explicit modeling assumption.
- Input is limited to 256 KiB, 200 events and 500 explicit deliveries. Automatic attempts are bounded; invalid schema and inconsistent revisions are rejected. Gate failures cover state divergence, duplicate effects, unresolved events and unacknowledged chains.

## Architecture

```text
 JSON scenario + retry settings
             │
         core.mjs ── schema validation / deterministic scheduler
             │
         A / B / C ── receiver state + timeline + summary
        ╱         ╲
  CLI (Node)    browser UI (embedded same core)
        ╲         ╱
          local JSON report
```

`core.mjs` is pure, deterministic logic shared by both interfaces. `build.mjs` embeds it into `web.template.html` to generate the standalone `index.html`. The template is the editable UI source, not a second implementation. The browser does not fetch files, analytics, fonts or external services. It handles imported text without interpreting it as HTML. No data is sent from the application; downloaded reports and local memory may still contain entered values, so use synthetic/anonymized data and never paste credentials or secrets. Clearing the editor does not guarantee secure erasure.

## Quality checks

```sh
npm test
npm run build
python -m pip install playwright
python -m playwright install chromium
python browser_test.py
```

If Chromium is already installed in a custom path, set `CHROMIUM_PATH=/path/to/chromium`. See [verification](VERIFICATION.md) for actually executed test results and limitations. CI is configured to run the core and browser tests and check the standalone build.

## Model boundaries

This is an explanatory scenario lab, not a production receiver, real load test, delivery engine, provider-policy emulator, signature verifier or replay service. It never makes live requests or executes business effects. It assumes sequential atomic commits and trusted synthetic monotonic versions. Real systems need concurrency-safe transactions, durable idempotency records, reconciliation against authoritative state, provider-specific contracts, secure authentication and observability. Event timestamps are not necessarily safe unique revisions in real systems. Non-snapshot operations require different semantics. The ordering guard may safely skip old snapshots here only because later revisions replace state in full; it should not be applied blindly to deltas, accounting entries or independent side effects. Fixed-delay retries are illustrative, not backoff, jitter or real provider schedules.

**Status:** v0.1.0, educational portfolio prototype. Developed by Renata Golisz with AI assistance (ChatGPT assisted with research, design, code and testing). No production data was used.

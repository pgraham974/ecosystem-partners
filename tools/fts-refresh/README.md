# Find a Tender dry-run refresh (pilot)

Checks the accommodation contract forecast against public Find a Tender notices. It writes a **candidate** forecast and a change report for you to review. It never writes `forecast.json`, and it does not touch the workbook, Supabase, user notes or stages, or the Deals repo. It uses only the public Find a Tender OCDS API, with no login or key.

## Run it

From the repository root (Node 18 or later, no installs needed):

```bash
node tools/fts-refresh/refresh.js
```

Behind a corporate proxy, Node's `fetch` only uses `HTTPS_PROXY` when you also set `NODE_USE_ENV_PROXY=1` (Node 22.21 and later).

To try it offline against the bundled fixtures:

```bash
node tools/fts-refresh/refresh.js --forecast tools/fts-refresh/fixtures/forecast.json --fixtures tools/fts-refresh/fixtures/ok --today 2026-12-01
```

Output goes to `tools/fts-refresh/out/`, which git ignores:

| File | When |
|---|---|
| `change-report.md` / `change-report.json` | Every run, including failed ones |
| `forecast.candidate.json` | Only when the status is **OK**. Any older candidate is deleted when a run starts, so a candidate you find there always comes from the latest run. |

Exit codes: `0` OK, `3` INCOMPLETE, `2` FAILED.

Options: `--since YYYY-MM-DD` (start of the window for new notices; default is 14 days before the forecast's `updated` date), `--no-discover` (only re-check procurements already in the forecast), `--today`, `--forecast`, `--out`, `--delay-ms` (default 1000 between requests), `--max-retries` (default 3), `--max-pages` (default 40).

## What it does

1. It reads every Find a Tender procurement ID (OCID) and notice ID already in the forecast, from `ocid`, `fts` and Find a Tender source links. It fetches each one from `/api/1.0/ocdsRecordPackages/{ocid}`.
2. It lists notices updated since `--since` from `/api/1.0/ocdsReleasePackages`, keeps the accommodation-related ones (by CPV code or wording) and fetches their full records.
3. It compares those records with the forecast and writes the candidate and the report.

## Rules it follows

- **Official IDs only.** Rows are matched on the procurement ID, or failing that on the notice ID. Lots and awards keep their own IDs. A new procurement with the same buyer and a similar title as an existing row is **flagged for review**, never merged or added. The same applies when one procurement ID appears on two rows.
- **Distinct lots and awards stay distinct.** A new procurement with several lots becomes one row per lot (`FTS-<ocid tail>-L<lot>`). Each award is listed separately. An existing row is never split automatically. If its lots or awards end on different dates, the per-lot detail is attached as `fts_lots` and the row is flagged.
- **Links and IDs are stable.** Existing row IDs, `merged_ids`, BiP links (`bip_url`, `bip_urls`) and every source link are kept. New official links are only ever added. The run refuses to produce a candidate if any existing row or link would be lost. Saved property links in the asset register key on row ID, OCID, buyer reference, source URL and buyer + title. Rows stay matched because none of those is removed. Titles of existing rows are not changed.
- **Only factual fields change**: `kind`, `notice_type`, `published`, `deadline`, `start`, `end`, plus added `sources`, `ocid` (if missing), `fts_lots` and `checked`. Relevance, reason, accommodation type, Mack-named, values from other sources and extension text stay as they are. New rows come in as `Monitor` with `refresh.needs_triage: true`.
- **Signals are kept apart.**
  - **Open tender:** a UK4 or tender notice with a deadline still ahead.
  - **Early notice:** UK1, UK2 or UK3.
  - **Estimated renewal:** an award with a contract end date. It stays an estimate and is never shown as a re-tender.
  - **Closed tenders:** never added as live. A tender with no published deadline is flagged rather than marked open.
  - **Stages only move forward.** An earlier-stage notice, a cancellation or termination (UK12) and a row that combines several procurement IDs are all flagged instead of changed.
- **Failures are reported, never hidden.** Rate limiting (HTTP 429, honouring `Retry-After`), server errors, timeouts, truncated JSON, missing records and broken pagination are all reported. After 5 failures in a row the run stops. Any of these makes the run INCOMPLETE or FAILED. No candidate is written and the report says plainly that this is not a "no changes" result.

## Tests

```bash
node tools/fts-refresh/refresh.test.js
```

The fixtures in `fixtures/` are real rows copied from `forecast.json`. The Find a Tender responses beside them are **synthetic**, shaped like the OCDS API. The OCIDs `ocds-h6vhtk-07d101` to `07d106` and the notice IDs in those files are made up for the tests. `fixtures/rate-limited` and `fixtures/partial` simulate source failures.

## Known limits

- **Not yet checked against the live API.** The pilot was built and tested offline, where the network blocked Find a Tender. Field names follow the OCDS standard and Find a Tender's published API, but they have not been checked against live responses. Read the first live report carefully.
- When no notice type code is published, early-notice types are told apart from tags. That fallback can't tell UK1 from UK2 or UK3. All three show as an early notice either way.
- Region mapping uses ITL codes for the forecast's areas. Anything else comes in as `Unassigned` and is flagged.

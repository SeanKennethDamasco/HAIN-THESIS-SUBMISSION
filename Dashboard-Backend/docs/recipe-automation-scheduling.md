# Recipe automation scheduling

The recipe importer is triggered externally by GitHub Actions every six hours. It does not rely on an in-process timer, because a Render Free web service can sleep before that timer fires.

## Required GitHub Actions secrets

Configure these repository secrets before enabling the workflow:

- `RECIPE_AUTOMATION_URL`: the public Render API origin only, for example `https://your-admin-api.onrender.com` (no trailing slash).
- `RECIPE_AUTOMATION_CRON_TOKEN`: a long, random secret used only by GitHub Actions and Render.

The workflow is safe to merge before production activation. Scheduled executions are blocked unless the GitHub Actions repository variable `RECIPE_AUTOMATION_SCHEDULING_ENABLED` is explicitly set to `true`. Manual dispatch remains available for an authorized test.

## Required Render environment variables

- `RECIPE_AUTOMATION_CRON_TOKEN`: exactly the same value as the GitHub secret.
- `RECIPE_IMPORT_ENABLED`: `true` only if there is no database override. The Admin Dashboard's **Enable Automatic Recipe Ingestion** setting takes precedence when saved.
- `RECIPE_IMPORT_BATCH_SIZE`: optional; defaults to `5`, with an allowed range of `1` to `25`.

`RECIPE_IMPORT_INTERVAL_MINUTES` and `RECIPE_IMPORT_RUN_ON_START` are no longer used by the deployed scheduler. Do not use them to enable scheduled imports.

## Runtime behavior

1. GitHub Actions sends a token-protected `POST` request every six hours.
2. The request can wake a sleeping Render service; `curl` allows five minutes for cold start and import completion. It intentionally does not make automatic HTTP retries, because an ambiguous timeout after a completed import could otherwise start a second batch. A failed run is visible in GitHub Actions and can be manually dispatched after investigation.
3. The endpoint reads the persisted Admin Dashboard setting. If automatic ingestion is disabled, it safely responds without importing.
4. The existing PostgreSQL advisory lock prevents overlapping manual and scheduled imports.
5. Existing importer validation, deduplication, run records, event logs, and Pinecone queueing remain unchanged.

## Before enabling production scheduling

1. Deploy the backend containing this endpoint.
2. Add the identical cron token to Render and GitHub Actions.
3. Add the Render API origin as the GitHub URL secret.
4. Run the workflow manually once and inspect `recipe_import_runs` and `recipe_import_events`.
5. Enable the Admin Dashboard ingestion setting only after that test succeeds.
6. Set `RECIPE_AUTOMATION_SCHEDULING_ENABLED` to `true` only when production scheduling is approved.

The workflow can be manually dispatched for testing. Its schedule should remain disabled until the project owner approves production activation.

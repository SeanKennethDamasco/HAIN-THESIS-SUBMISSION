# AI metadata suggestions

The protected endpoint `POST /api/recipes/:recipeId/metadata-suggestions/generate` generates one recipe's suggestions per request. It requires the same active-session JWT and `admin` or `super_admin` role as other recipe review endpoints. Suggestions are saved as pending review; generation never updates `recipes`.

Server environment configuration:

- `METADATA_AI_ENABLED` — AI generation is disabled when unset or false. Set to the exact value `true` to allow paid Mistral generation.
- `MISTRAL_API_KEY` — required server-side API key. Never expose it to a browser or log it.
- `MISTRAL_MODEL` — optional chat model; defaults to `mistral-small-latest`.
- `MISTRAL_TIMEOUT_MS` — optional timeout in milliseconds; defaults to `20000`, bounded to 1–60 seconds.

Apply the Phase 4A migration and then the evidence migration before enabling the endpoint:

```sh
npm run migrate:recipe-metadata-suggestions
npm run migrate:recipe-metadata-suggestion-evidence
```

The endpoint uses Mistral chat completions JSON mode. It suggests only missing dietary tags, meal types, food categories, cuisine, region, and possible allergens. It validates categorical values against the repository taxonomy, stores per-field reasoning/evidence, and records the existing review history and audit trail. Allergen suggestions are possible warnings, never an allergen-free result; only a Super Admin can approve allergen metadata through the existing review API.

Upstream rate limits return HTTP 429; request timeout returns 504; upstream or invalid response returns 502; missing server configuration returns 503. No automatic retries are performed.

# Eve Intelligence: AI providers, identity and memory

Eve has one persistent persona and can use several interchangeable model providers. The current routing order is:

1. Google Gemini
2. xAI Grok
3. Cloudflare Workers AI
4. Cohere

The first configured provider that is not in cooldown is tried. Quota and rate-limit responses trigger a provider cooldown; transient network and server failures use a short cooldown. Eve then tries the next provider. If every provider is unavailable, the API uses Eve's local glossary when it has a matching entry and otherwise gives a transparent offline response. It does not fabricate an AI answer.

## Cloudflare setup

The Worker uses the native Workers AI binding named `AI`, configured in `wrangler.jsonc`. The `remote` development flag is kept off so clean CI builds do not need a Cloudflare login; the deployed Worker still receives the native binding. This provider does not require a separate model API key.

Add external provider credentials as **Worker secrets**, never as source-code values or browser-side settings:

- `GEMINI_API_KEY` — Google AI Studio / Gemini API key.
- `XAI_API_KEY` — xAI API key.
- `COHERE_API_KEY` — Cohere production API key.
- `COHERE_TRIAL_API_KEY` — Cohere trial key; preview/non-production only.

In Cloudflare Dashboard, open **Workers & Pages → node → Settings → Variables and Secrets** and add the credentials as encrypted secrets. The same can be done with Wrangler:

```sh
npx wrangler secret put GEMINI_API_KEY
npx wrangler secret put XAI_API_KEY
npx wrangler secret put COHERE_API_KEY
```

Set ordinary Worker variables only where needed:

- `EVE_GROK_ALLOW_BILLABLE=true` — explicit consent for the Grok fallback to make billable API calls. Without this, Grok stays disabled even when its key exists.
- `EVE_COHERE_PRODUCTION_KEY_CONFIRMED=true` — explicitly enable a Cohere production key on the production Worker.
- `EVE_COHERE_ALLOW_TRIAL=true` — enable a Cohere trial key outside production only.
- `EVE_AI_PROVIDER_ORDER=gemini,grok,cloudflare,cohere` — optional provider order override.
- `EVE_AI_PRIMARY_PROVIDER=gemini` — optional primary provider override.
- `EVE_GEMINI_MODEL`, `EVE_GROK_MODEL`, `EVE_CLOUDFLARE_AI_MODEL`, `EVE_COHERE_MODEL` — optional model ID overrides.

Default model IDs are configurable in `lib/eve-ai.mjs`. They can be changed without changing Eve's persona or saved memories.

## Apply the D1 migration

Migration `0009_eve_ai.sql` creates account-owned conversations, messages and memories, plus provider usage and cooldown records. Apply it to both D1 databases before serving the new chat route:

```sh
npx wrangler d1 migrations apply evechain-node-deployments --remote
npx wrangler d1 migrations apply evechain-node-deployments-preview --remote
```

Deploy the Worker after the production migration and required secrets/variables are configured. Do not copy secret values into this repository.

## Eve's identity and local personalisation

Every provider receives the same Eve persona prompt. Eve also loads the signed-in account's recent conversation history and explicitly saved preferences, so provider switching does not switch Eve's identity. Users can send:

- `Remember: ...` to save a preference to their account.
- `Forget: ...` to remove matching saved memory.

The saved data is scoped to the authenticated account and deleted with the account. Provider API keys are not stored in the D1 memory tables.

This is **local personalisation and memory, not foundation-model weight fine-tuning**. Gemini, Grok and Cohere expose hosted inference APIs; Eve cannot locally rewrite their model weights through those APIs. Actual weight fine-tuning would require a separately hosted open-weight model and a training pipeline such as LoRA/QLoRA, with independent compute, storage, evaluation and model-serving costs. The current architecture keeps Eve consistent without requiring that expensive and provider-specific training step.

## Quota and billing behaviour

- Provider response codes and error details are the authoritative signal for quota exhaustion. Google model/project quotas can vary, so Eve does not hard-code one Gemini daily quota.
- A 429 that indicates a short rate limit gets a short cooldown; a daily/monthly quota message gets a longer cooldown.
- Cloudflare Workers AI free Neuron allowances are account/plan-level and may change. Its own limit response controls failover.
- Grok is a metered API. It is disabled until `EVE_GROK_ALLOW_BILLABLE=true` is deliberately set.
- Cohere trial keys are not used by the production Worker. Production use requires a production key and `EVE_COHERE_PRODUCTION_KEY_CONFIRMED=true`.
- Local usage records are diagnostics, not a billing ledger. Always check the provider dashboards for authoritative usage, credits and invoices.

If all four engines are exhausted, Eve's existing local glossary remains available; general model-generated answers are unavailable until a provider recovers or its credentials/allowance are restored.

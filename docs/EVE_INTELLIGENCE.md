# Eve Intelligence: AI providers, identity and memory

Eve uses two interchangeable hosted engines with one persistent persona. Requests are routed in this order:

1. Google Gemini (primary)
2. Cloudflare Workers AI (automatic fallback)

The first configured provider that is not in cooldown is tried. Quota and rate-limit responses trigger a provider cooldown; credential, model-configuration and other provider errors are recorded with a short cooldown. If Gemini cannot answer, Eve attempts Cloudflare Workers AI. If both fail, the API gives a transparent offline response or uses a matching entry from Eve's local glossary. It does not fabricate an AI answer.

## Cloudflare setup

The Worker uses the native Workers AI binding named `AI`, configured in `wrangler.jsonc`. The deployed Worker receives this binding directly; it does not require a separate model API key.

Add the Gemini credential as an **encrypted Worker secret**, never as a plain-text variable, source-code value or browser-side setting:

- `GEMINI_API_KEY` — Google AI Studio / Gemini API key.

In Cloudflare Dashboard, open **Workers & Pages → node → Settings → Variables and Secrets**. Add `GEMINI_API_KEY` under **Secrets**, not **Variables**. If the key was previously stored as a plain-text variable, remove that variable after saving the secret.

The same can be done with Wrangler:

```sh
npx wrangler secret put GEMINI_API_KEY
```

Ordinary Worker variables are optional model/order overrides:

- `EVE_AI_PRIMARY_PROVIDER=gemini`
- `EVE_AI_PROVIDER_ORDER=gemini,cloudflare`
- `EVE_GEMINI_MODEL=gemini-3.8-flash`
- `EVE_CLOUDFLARE_AI_MODEL=@cf/openai/gpt-oss-120b`

The default model IDs are defined in `lib/eve-ai.mjs`. They can be changed without changing Eve's persona or saved memories.

## Apply the D1 migration

Migration `0009_eve_ai.sql` creates account-owned conversations, messages and memories, plus provider usage and cooldown records. Apply it to both D1 databases before serving the chat route:

```sh
npx wrangler d1 migrations apply evechain-node-deployments --remote
npx wrangler d1 migrations apply evechain-node-deployments-preview --remote
```

Deploy the Worker after the production migration and required secret/binding configuration. Do not copy secret values into this repository.

## Eve's identity and local personalisation

Both providers receive the same Eve persona prompt. Eve also loads the signed-in account's recent conversation history and explicitly saved preferences, so switching between Gemini and Cloudflare AI does not switch Eve's identity. Users can send:

- `Remember: ...` to save a preference to their account.
- `Forget: ...` to remove matching saved memory.

The saved data is scoped to the authenticated account and deleted with the account. Provider API keys are not stored in the D1 memory tables.

This is **local personalisation and memory, not foundation-model weight fine-tuning**. Hosted Gemini and Workers AI inference APIs do not let Eve locally rewrite their model weights. Actual weight fine-tuning would require a separately hosted open-weight model and a training pipeline such as LoRA/QLoRA, with independent compute, storage, evaluation and model-serving costs. The current architecture keeps Eve consistent without requiring that separate training infrastructure.

## Quota, diagnostics and billing behaviour

- Provider response codes and error details are the authoritative signal for quota exhaustion. Gemini model/project quotas can vary, so Eve does not hard-code a daily quota.
- A 429 that indicates a short rate limit gets a short cooldown; a daily/monthly quota message gets a longer cooldown.
- Cloudflare Workers AI limits are account/plan-level and can change. Its own response controls failover.
- The status line distinguishes configured engines from engines that have failed their last request. A configured indicator is not presented as proof that an inference call has already succeeded.
- Local usage records are diagnostics, not a billing ledger. Check provider dashboards for authoritative usage, credits and invoices.

If both engines are exhausted or unavailable, Eve's local glossary remains available for supported definitions; general model-generated answers are unavailable until an engine recovers or its credentials/allowance are restored.

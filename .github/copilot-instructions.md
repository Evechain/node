# GitHub Copilot instructions for Evechain Node

Evechain Node is an in-app node provisioning and operations product. Users should experience Eve as the operator. Do not design workflows that require end users to leave Evechain, open GitHub Codespaces, use a shell, or copy deployment commands unless a specific unavoidable security or account-authorization action is clearly explained.

## Product operating rules

- Prefer Evechain's server-side orchestration over user-operated GitHub workflows.
- Reuse the existing encrypted GitHub Codespaces OAuth connection and the helpers in \`lib/github-codespaces.mjs\`. Never send a GitHub OAuth access token to a Codespace, browser component, job log, or agent process.
- Create or resume at most one Evechain deployment workspace per account/job. Require explicit in-app acknowledgement before creating billable temporary compute or exposing public forwarded ports.
- A deployment agent must claim a queued job before any Core build starts. Distinguish workspace creation, provisioning, agent startup, Core build, node process start, health, sync, and peer connectivity. Never mark a stage successful without evidence from the relevant service.
- Keep the startup supervisor independent of the dashboard service. Report supervisor heartbeats and deployment-agent heartbeats separately.
- Prefer automatic retry, workspace recovery, and in-app status updates. Do not ask users to run shell commands or visit an external Codespaces page as a normal recovery step.
- If a provider action genuinely requires the user to authorize billing, accept a permission prompt, or complete an account security check, explain only that necessary action and return the user to the Evechain flow.

## Network safety and trust

- Rust Core remains the protocol source of truth. Do not fabricate network IDs, genesis commitments, bootstrap peers, signer identities, or readiness results.
- Shared Beta/Live network activation must fail closed until canonical trust configuration and required operator safeguards are verified.
- A temporary Codespace is not a persistent VPS. Preserve its lifetime and billing warnings, and never claim reliable inbound P2P reachability merely because a forwarded port exists.
- Never enable signing or validator duties from the Codespaces fallback runtime.

## Engineering expectations

- Preserve existing architecture, naming, migrations, API contracts, and current branch conventions. Do not create a branch unless explicitly requested.
- Add D1 migrations for schema changes and apply them to the correct environment before relying on new columns.
- Keep tests meaningful. Never delete, skip, weaken, or relabel failing checks to make CI green.
- Verify the production Worker version and D1 schema after deployment; a source commit or successful build is not proof of production deployment.
- Keep UI concise, professional, and plain-language. Eve Intelligence should explain actual actions and errors, not simulate activity or claim a build started before the agent confirms it.

## Copilot's role

Copilot is an optional coding and review assistant for maintainers. It may analyze code, propose implementation, add tests, and review changes. It is not the node runtime, Codespaces host, or a substitute for Evechain's deployment orchestrator. Do not require every Evechain end user to have a Copilot subscription to deploy a node.

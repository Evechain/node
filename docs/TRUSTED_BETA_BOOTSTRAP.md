# Trusted Evechain Beta bootstrap

This document describes the production trust ceremony and the exact Cloudflare Worker configuration that unlocks Beta activation in Evechain Node.

**Do not fill this configuration with local-lab values or invented placeholders.** The Node Console deliberately keeps Beta activation disabled until the canonical network identity, genesis and quorum-signed discovery manifest have been created and independently checked.

## Current state: genesis published; network activation remains gated

The Node release carries immutable source pins for the canonical Beta genesis. The genesis file is fetched from a specific Core commit and checked against its Core-computed BLAKE3 commitment. These values come from the published Core artifacts:

- Network ID: `evechain-beta-1`
- Genesis commitment: `9fbca912d3d2447df92d852f49e67a6c00bf1eeb58531b4213c1388fc027d3e2`
- Genesis source: [Core genesis at the pinned commit](https://github.com/Evechain/core/blob/9f61d2e5f9640f207b71b607a4d6e53dd8ccb277/networks/beta/genesis.json)
- Verification record: [Core genesis verification](https://github.com/Evechain/core/blob/9f61d2e5f9640f207b71b607a4d6e53dd8ccb277/networks/beta/genesis-verification.json)

The canonical genesis has already been assembled, independently verified by Core, and committed to `Evechain/core` at `9f61d2e5f9640f207b71b607a4d6e53dd8ccb277`. The [assembly workflow](https://github.com/Evechain/core/actions/runs/48690642727) completed successfully, publishing the genesis, operator metadata, ceremony, verification report and drain policy. This proves the genesis artifacts were assembled and validated; it does not prove that four independent organisations operate the signers or that a public Beta network is running.

The production Worker still requires these **three externally supplied variables**:

| Worker variable | Required content |
|---|---|
| `EVECHAIN_BETA_MANIFEST_URL` | HTTPS URL serving the quorum-signed NetworkManifest v2. |
| `EVECHAIN_BETA_MANIFEST_HASH` | Exact 64-character lowercase BLAKE3 hash of the approved signed manifest. |
| `EVECHAIN_BETA_MANIFEST_SEQUENCE` | Independently approved positive sequence number, initially `1`. |

The following optional overrides are source-pinned. They may be omitted; if supplied, the network ID and genesis commitment must exactly match the values above, and the genesis URL must serve byte-for-byte identical genesis content:

| Optional Worker variable | Source default |
|---|---|
| `EVECHAIN_BETA_NETWORK_ID` | `evechain-beta-1` |
| `EVECHAIN_BETA_GENESIS_URL` | Immutable raw URL for the pinned Core commit |
| `EVECHAIN_BETA_GENESIS_COMMITMENT` | The 64-character commitment above |
| `EVECHAIN_CORE_COMMIT` | `8ecbb32628cb4b69abbff043da7a252e528210e5` |
| `EVECHAIN_NODE_AGENT_COMMIT` | `10534eb4b2072b9443c070ffd269b3c88b6da921` |

Do not override any source pin with a different network identity, commitment or software revision. A genesis URL override is useful only as a mirror of the exact pinned bytes.

The Worker does not accept a standalone unsigned peer list. The bootstrap peer list is read only from the quorum-signed manifest after Core verifies the manifest against the exact genesis and signer set.

## Complete the independent signer ceremony first

1. Select at least four independent signer operators. Each one must control a separate operator account, infrastructure fault domain and signer key. Independence must be checked out of band; four key files created by one person or one CI job are not four independent operators.
2. Each operator provisions their own key material on their own machine with a compatible Core binary. Keep node/signer key envelopes, passphrases and backups on that operator's infrastructure. Share only the redacted, operator-signed public metadata file.
3. Collect and verify the public metadata, then assemble one shared genesis with Core's `evechain-node assemble-genesis` command. The assembler verifies the operator metadata signatures and unique signer, node and peer identities. The launch operators must independently verify the generated file and its BLAKE3 commitment.
4. Deploy the signers using that exact genesis. Also operate at least two distinct bootstrap seeds and two independently operated HTTPS RPC providers. Verify their real public endpoints, node IDs and libp2p peer IDs from outside their own hosts.
5. Create the unsigned NetworkManifest v2 from the canonical genesis, the two or more real RPC endpoint records and at least two real bootstrap multiaddresses using `evechain-node create-manifest`.
6. Have the authorised signers serially add signatures to the same manifest file with `evechain-node sign-manifest`. With the standard 6667-basis-point threshold and four equal-weight signers, at least three signer signatures are required. A signature is not a substitute for verifying each operator's real-world independence.
7. Verify the final artifact with `evechain-node verify-manifest --genesis-file ./genesis.json --manifest-file ./network-manifest.json`. Record the exact genesis commitment, signed manifest hash and sequence. Publish identical read-only artifact bytes to independently controlled HTTPS mirrors; do not host artifacts on a node endpoint that is being verified.

The full operator procedure, commands and acceptance requirements are maintained in Core's [Shared Beta bootstrap guide](https://github.com/Evechain/core/blob/main/docs/network/SHARED_BETA_BOOTSTRAP.md).

## Install the public trust pins on the production Worker

After the manifest signing and independent verification ceremony is complete, open the Cloudflare dashboard, select the production Worker named `node`, then open **Settings → Variables and Secrets**. Add only the three required manifest variables above. The genesis identity and software revisions are already pinned by the Node release. The genesis and manifest artifacts are public; signer secrets are not required by the Worker.

Use the exact values derived from the final launch artifacts. Never place private signer keys, encrypted key envelopes or passphrases in Cloudflare Worker variables, D1, the Node Console database or the repository.

Save the settings and deploy a new Worker version. The Node Console's authenticated `GET /api/deployment/capabilities` response should then report:

- `betaBootstrapReady: true`
- `nodeActivationEnabled: true` when the deployment database and a supported VM provider are also ready
- all `betaBootstrapChecks` as `configured: true`

If any check remains false, the Deploy page lists the exact missing or invalid input by name. A green configuration checklist does not replace runtime verification: the cloud host downloads the artifacts and Core verifies the genesis commitment, manifest hash, sequence, quorum signatures, signer set and signed bootstrap peers before it may start the node.

## Recovery and rotation

A manifest refresh is a signer-approved protocol operation. Increment the sequence by exactly one, include the previous signed manifest hash, collect a new quorum of signatures, verify the result offline and update the Worker pins as one reviewed release. Never lower the sequence, re-use an expired manifest, silently substitute a new genesis, or accept an endpoint merely because it returned the manifest.

If the canonical genesis, manifest, provider identities or independent signer quorum are not available, keep Beta activation blocked. VM provisioning may remain available, but no shared Beta node should be reported as deployed.

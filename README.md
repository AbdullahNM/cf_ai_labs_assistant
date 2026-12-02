# Lab Assistant

Browse sample labs at `/`, follow the beginner guide at `/guide`, or start the guided walkthrough at `/tour`. Runbooks put steps first and show technical details on request. Open the Lab Assistant from any lab page or visit `/assistant` directly. The [OKF v0.3 bundle](knowledge/index.md) is the catalog and runbook source. The Worker asks the configured model which published passages answer the question and renders them with source links. A Durable Object keeps the last six exchanges for each browser session so short follow-ups can reuse the last cited topic.

This repository is public. Keep private lab notes outside its checkout. To publish a reviewed, synthetic entry, add it to the OKF bundle and explicitly include it in the catalog in `src/index.ts`. The website serves rendered lab pages and the guide. The same published entries supply the assistant's reference material.

## See it in use

[![Merchant Infra Labs catalog with the beginner guide and list of sample labs](docs/demo/catalog.png)](docs/demo/labs-assistant-demo.mp4)

[Watch the 20-second walkthrough](docs/demo/labs-assistant-demo.mp4). The clip shows the guided tour, a runbook's technical details, and a source-backed answer in the chat popup. It uses the sample catalog in mock mode.

## Architecture

```mermaid
flowchart LR
    Browser["Browser · catalog and chat"] --> Worker["Cloudflare Worker"]
    Worker --> Session["Durable Object · session history"]
    Session --> Catalog["Read-only search and read · OKF bundle"]
    Session --> Provider["Configured inference provider"]
```

## Run locally

Use Node 22.23.1 or a supported version listed in `package.json`. This project requires npm 11.21.3 or a newer npm 11 release. If your Node installation bundles an older npm, update it once for that Node installation and confirm the version before installing project dependencies.

```sh
npm install --global npm@11.21.3 --ignore-scripts
npm --version
```

```sh
npm ci
npm run dev
```

Open http://127.0.0.1:8787, open Lab Assistant, and ask “How do I add a Worker?” Mock mode is the default and uses the same sample catalog as live inference. You can browse every page, ask questions, follow source links, and test session history without an account or API key.

```sh
npm test
npm run typecheck
npm run build
npm run smoke
```

Run the smoke check with the mock dev server running. Pass a different origin to smoke if you changed the port. The dev terminal emits JSON lines for completed chats, catalog misses, and failures. The logs include the model, duration, and relevant upstream status. They omit request and response content. Temporary inference failures return labeled sample excerpts when a topic matched. This covers timeouts, rate limits, service errors, transport failures and responses that explicitly reached the output limit without an answer. The assistant makes one inference attempt on the configured route.

### Dependency install policy

When npm resolves registry versions, it considers releases at least seven days old. If the requested range has no eligible version, wait for the release to age or select an older version that meets the project's needs. npm can reuse versions already pinned in a complete, matching lockfile, including releases newer than seven days. Use `npm ci` for reproducible installs and review lockfile changes when adding or updating dependencies.

npm is configured to disallow resolving dependencies from Git, direct tarball URLs, and local package sources. Install-time scripts require review. The two pinned `workerd` versions are approved to set up and validate native binaries for the local Cloudflare tooling. Scripts are explicitly denied for `fsevents@2.3.3` because its published tarball already includes the macOS binary. Review install hooks before updating a pinned script approval in `package.json`.

## Choose an inference provider

For your own deployment, choose OpenRouter, FastRouter, an OpenAI-compatible endpoint, or Cloudflare Workers AI. Hosted visitors use the provider and credentials configured by the operator.

For local use with an HTTP provider, set `LLM_API_KEY` in the ignored `.dev.vars` file. Supply your own provider key and keep it server-side.

| Setting | Local flag | Value or default |
| --- | --- | --- |
| `LLM_PROVIDER` | `--provider` | `mock` by default. Live options are `openrouter`, `fastrouter`, `compatible`, and `workers-ai`. |
| `LLM_MODEL` | `--model` | Defaults to `openai/gpt-oss-20b` for HTTP providers and `@cf/meta/llama-4-scout-17b-16e-instruct` for Workers AI. |
| `LLM_BASE_URL` | `--base-url` | Required for `compatible`. Use the HTTPS base URL before `/chat/completions`. OpenRouter and FastRouter have built-in URLs. |
| `LLM_ZDR` | `--zdr` | Defaults to `true` for strict routing through OpenRouter or FastRouter. Use `false` for `compatible` or `workers-ai`. |
| `LLM_AI_GATEWAY_ID` | `--ai-gateway-id` | Optional same-account AI Gateway for Workers AI. |

Local flags override environment variables. Use the model ID from your provider.

```sh
npm run dev -- --provider openrouter --model openai/gpt-oss-20b
npm run dev -- --provider compatible --base-url https://provider.example/v1 --model my-model --zdr false
npm run dev -- --provider workers-ai --zdr false
```

Workers AI uses your Cloudflare account. Authenticate the local CLI with `npm run cf -- auth login`.

The app keeps up to six exchanges for 24 hours after the last saved exchange. Use **Clear chat** to delete that history. Live inference sends messages and relevant sample catalog context to the configured provider.

See the [operator guide](docs/operator-guide.md) for self-hosting, provider privacy settings, and the optional owner-only DNS view.

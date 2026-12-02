# Lab Assistant

Browse sample lab documentation at `/`, take the guided tour, or open the Lab Assistant from any lab page. The beginner guide is at `/guide`. The [OKF v0.3 bundle](knowledge/index.md) is the catalog and runbook source. The Worker retrieves candidate passages from published pages and asks the configured model which passages answer the question. It renders the selected passages with source links. A Durable Object keeps the last six exchanges for each browser session so short follow-ups can reuse the last cited topic.

This repository is public. Keep private lab notes outside its checkout. To publish a reviewed, synthetic entry, add it to the OKF bundle and explicitly include it in the catalog in `src/index.ts`. The website serves rendered lab pages and the guide. The same published entries supply the assistant's reference material.

## See it in use

[![Merchant Infra Labs catalog with the beginner guide, access diagram and three lab entries](docs/demo/catalog.png)](docs/demo/labs-assistant-demo.mp4)

[Watch the 20-second walkthrough](docs/demo/labs-assistant-demo.mp4). The clip shows the guided tour, a runbook, and a source-backed answer in the chat popup. It uses the sample catalog in mock mode.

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

Run the smoke check with the mock dev server running. Pass a different origin to smoke if you changed the port. The dev terminal emits JSON lines for completed chats, catalog misses, and failures. The logs include the model, duration, and relevant upstream status. They omit request and response content. A temporary inference timeout, HTTP 429, or upstream HTTP 5xx returns labeled sample excerpts when a topic matched. The assistant makes one inference attempt on the configured route.

### Dependency install policy

When npm resolves registry versions, it considers releases at least seven days old. If the requested range has no eligible version, wait for the release to age or select an older version that meets the project's needs. npm can reuse versions already pinned in a complete, matching lockfile, including releases newer than seven days. Use `npm ci` for reproducible installs and review lockfile changes when adding or updating dependencies.

npm is configured to disallow resolving dependencies from Git, direct tarball URLs, and local package sources. Install-time scripts require review. The two pinned `workerd` versions are approved to set up and validate native binaries for the local Cloudflare tooling. Scripts are explicitly denied for `fsevents@2.3.3` because its published tarball already includes the macOS binary. Review install hooks before updating a pinned script approval in `package.json`.

## Enable live inference

Choose a provider and model below, then restart the dev server. OpenRouter, FastRouter and compatible endpoints use a local `.dev.vars` file with `LLM_API_KEY`. Keep this file local.

## Choose a model and provider

| Setting | Local flag | Default |
| --- | --- | --- |
| `LLM_PROVIDER` | `--provider` | `mock`. Also accepts `openrouter`, `fastrouter`, `compatible`, or `workers-ai`. |
| `LLM_MODEL` | `--model` | `@cf/meta/llama-4-scout-17b-16e-instruct` for Workers AI. `openai/gpt-oss-20b` for HTTP providers. |
| `LLM_BASE_URL` | `--base-url` | OpenRouter `https://openrouter.ai/api/v1` or FastRouter.ai `https://api.fastrouter.ai/api/v1`. Required for `compatible`. |
| `LLM_ZDR` | `--zdr` | `true`. Use `false` only if you intentionally allow the app to omit the routing constraint. |
| `LLM_API_KEY` | | Server-side secret for HTTP providers. Set it in a local, ignored `.dev.vars` file. |
| `LLM_AI_GATEWAY_ID` | `--ai-gateway-id` | Optional existing gateway ID in the same Cloudflare account. Applies only to Workers AI. |

Flags override environment variables for local startup. The base URL excludes `/chat/completions`. Strict mode requires the documented OpenRouter or FastRouter.ai base URL and a plain model ID. FastRouter also accepts the explicit :zdr suffix. A custom OpenAI-compatible endpoint can manage privacy separately with `--provider compatible --base-url <https-url> --zdr false`.

Use the key for the selected provider, then run one of the following.

```sh
npm run dev -- --provider openrouter --model openai/gpt-oss-20b
npm run dev -- --provider openrouter --model deepseek/deepseek-v4.1-flash-1017
npm run dev -- --provider fastrouter --model deepseek/deepseek-v4.1-flash
```

Use GPT-OSS 20B as the cheap baseline and try DeepSeek V4.1 Flash for more involved questions. Actual price and strict-route availability depend on the selected upstream. [OpenRouter GPT-OSS 20B](https://openrouter.ai/openai/gpt-oss-20b) · [OpenRouter DeepSeek V4.1 Flash 1017](https://openrouter.ai/deepseek/deepseek-v4.1-flash-1017)

### Workers AI

Authenticate the local CLI with `npm run cf -- auth login`, then run one of these commands. The `AI` binding uses your Cloudflare account even during local development. It needs neither `LLM_API_KEY` nor `LLM_BASE_URL`. [Workers AI bindings](https://developers.cloudflare.com/workers-ai/configuration/bindings/)

```sh
npm run dev -- --provider workers-ai --zdr false
npm run dev -- --provider workers-ai --zdr false --ai-gateway-id my-lab-gateway
```

Use an existing named gateway. If you set the reserved ID `default`, Cloudflare can create that gateway on the first authenticated inference request. [AI Gateway binding options](https://developers.cloudflare.com/ai-gateway/usage/worker-binding-methods/#gateway-options)

Use `--model` to choose a native `@cf/…` text-generation model that accepts chat messages and returns text in the non-streaming `response` field. Ask “How do I add a Worker?” and then “And what about that?” in the same chat. Check that the replies cite the Add a Worker runbook and that its source link opens. [Default Scout model](https://developers.cloudflare.com/workers-ai/models/llama-4-scout-17b-16e-instruct/)

Workers AI has a shared daily allocation of 10,000 Neurons. Inference above that allocation requires Workers Paid, and some models have separate billing requirements. Requests are subject to model rate limits. [Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/) · [Workers AI limits](https://developers.cloudflare.com/workers-ai/platform/limits/)

Workers AI requires explicit `LLM_ZDR=false` because this app's strict route enforcement is specific to OpenRouter and FastRouter. Cloudflare says it keeps standard stateless inference inputs and outputs only as long as necessary to provide the service, subject to its documented exceptions. Leave `LLM_AI_GATEWAY_ID` unset for direct inference. For gateway requests, the app sets `skipCache: true` and `collectLog: false`. Use a gateway with response caching and logging disabled, and review its billing configuration. App chat history follows the rules below. [Workers AI data usage](https://developers.cloudflare.com/workers-ai/platform/data-usage/) · [AI Gateway binding options](https://developers.cloudflare.com/ai-gateway/usage/worker-binding-methods/)

## Zero data retention

1. **FastRouter.ai.** Create a dedicated key with **Content Logging** disabled. Use the official FastRouter.ai URL and leave `LLM_ZDR=true`. The app appends `:zdr` to the model ID. Keep response caching and retention-prone plugins off for this key or route. Check that requests succeed and Activity Log shows no request or response content. [FastRouter ZDR and logging](https://fastrouter.ai/blog/posts/your-router-keeps-helping-by-sending-sensitive-prompts-to-the-wrong-provider) · [Activity Log](https://docs.fastrouter.ai/explore-features/quickstart)
2. **OpenRouter.** Create a dedicated key with a small credit cap. In account Privacy settings or the key’s guardrail, enable ZDR for the model group and choose **ZDR only** wherever Safety Retention is offered. Turn off opt-in prompt logging. Leave `LLM_ZDR=true` so the request adds `provider.zdr: true` and `provider.data_collection: "deny"`. If there is no eligible endpoint, select a different model or use mock mode. [OpenRouter ZDR](https://openrouter.ai/docs/guides/features/zdr)
3. **App storage.** Router ZDR governs inference routing. Chat history is stored by this app for up to 24 hours of inactivity. Clear chat deletes the stored conversation. Keep confidential account data out of this prototype.

## Demo access

This repository includes everything needed for a local demo with synthetic lab data. The hosted lab instance is intended for approved users through Cloudflare Access.

## Optional owner DNS view

The owner can open **View live DNS records** from Lab Assistant and load up to 25 records from one configured zone. The view shows names, types, and proxy status. The Worker verifies the Access application assertion against the team's signing keys and checks the configured owner email on every request to this page. DNS results and upstream errors stay out of chat, external inference, session storage, and Worker application logs. Cloudflare Access can still record portal activity. [Validate Access JWTs](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/) · [MCP server portals](https://developers.cloudflare.com/cloudflare-one/access-controls/ai-controls/mcp-portals/)

Use a dedicated portal with Code Mode disabled and the direct Cloudflare API MCP server at `https://mcp.cloudflare.com/mcp?codemode=false`. Register it as `labs-dns` and configure a default-deny tool allowlist with only `dns_records_list` enabled and no aliases. The portal exposes it as `labs-dns_dns_records_list`. Give the server a dedicated user API token with **Zone DNS Read** for the single configured zone. Apply the same dedicated Access service token policy to the portal and to the upstream MCP server's Access application, and turn off **Require user auth** for that server mapping. [Cloudflare API MCP direct mode](https://github.com/cloudflare/mcp?tab=readme-ov-file#disable-code-mode) · [Create an API token](https://developers.cloudflare.com/fundamentals/api/get-started/create-token/) · [Portal service authentication](https://developers.cloudflare.com/cloudflare-one/access-controls/ai-controls/mcp-portals/#connect-with-a-service-token)

| Worker setting | Value |
| --- | --- |
| `LABS_CUSTOM_DOMAIN` | Assistant hostname protected by Access. |
| `LABS_MCP_PORTAL_URL` | Portal endpoint, `https://<portal-host>/mcp`. |
| `LABS_MCP_ZONE_ID` | ID of the single allowed zone. |
| `LABS_MCP_ACCESS_ISSUER` | `https://<team>.cloudflareaccess.com` for the assistant's Access application. |
| `LABS_MCP_ACCESS_AUD` | Audience tag of the assistant's Access application. |
| `LABS_MCP_OWNER_EMAIL` | Owner email as it appears in the assistant's Access assertion. |
| `LABS_MCP_CLIENT_ID`, `LABS_MCP_CLIENT_SECRET` | Portal Access service-token credentials. Set as Worker secrets. |

Use these settings with the [private deployment](#private-deployment) configuration. The ignored secrets file passed to `--secrets-file` can contain the two portal credentials. Keep the Zone DNS Read API token on the portal only. Omit `LABS_MCP_PORTAL_URL` to disable the view. The local mock demo needs no portal or Access credentials.

Before relying on the live view, verify that signed-out users are blocked by Access, other authenticated users cannot open `/private/dns`, and the owner can load the expected records. Verify that the portal's namespaced tool is visible with the dedicated service token and that the portal denies unrelated tools. This repository tests the app with synthetic assertions and portal responses.

## Private deployment

The target is `assistant.labs.merchantinfra.dev`. Create a hostname-wide Access policy allowing the intended email addresses before attaching the domain. The Worker disables the default and preview URLs. Set `LABS_CUSTOM_DOMAIN` and your provider, model and ZDR settings in the environment used by `cf deploy`. Authenticate with the intended Cloudflare account. First deploy with mock mode and verify that signed-out requests to the UI and API go to Access. Enable live inference after that check. [Access for Workers](https://developers.cloudflare.com/workers/configuration/cloudflare-access/) · [Worker Custom Domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)

- **Workers AI** uses `npm run cf -- deploy` with `LLM_PROVIDER=workers-ai` and `LLM_ZDR=false`. Set `LLM_AI_GATEWAY_ID` if you want to route through an existing AI Gateway.
- **HTTP providers** use `npm run cf -- deploy --secrets-file .dev.vars` with an ignored file containing only `LLM_API_KEY`, or a secret set through the Cloudflare dashboard.

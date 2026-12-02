# Lab Assistant operator guide

Choose an inference provider and model using the [README settings](../README.md#choose-an-inference-provider).

## Self-host on Cloudflare

Set `LABS_CUSTOM_DOMAIN` to a hostname you control, such as `assistant.example.com`. Use a hostname-wide Cloudflare Access policy if you want to restrict visitors. The Worker disables its `workers.dev` and preview URLs. [Access for Workers](https://developers.cloudflare.com/workers/configuration/cloudflare-access/) · [Worker Custom Domains](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)

Authenticate with `npm run cf -- auth login` and deploy with `npm run cf -- deploy`, using the provider settings for your instance. For HTTP inference, set the Worker secret `LLM_API_KEY` in the dashboard or add `--secrets-file .dev.vars` with an ignored file. Workers AI authenticates through the binding.

## Provider privacy

Strict routing is enabled by default. With `LLM_ZDR=true`, use the provider's built-in API base URL and a plain model ID. Provider routing and the app's session storage have separate retention settings.

- **OpenRouter.** The Worker sends `provider.zdr: true` and `provider.data_collection: "deny"`. Enable ZDR in your account privacy settings or a key guardrail and keep opt-in prompt logging off. Choose an eligible model or use mock mode if strict routing fails. [OpenRouter ZDR](https://openrouter.ai/docs/guides/features/zdr)
- **FastRouter.** The Worker applies the `:zdr` model suffix. Disable Content Logging for the key and keep response caching and retention-prone plugins off. Confirm in Activity Log that successful requests omit request and response content. [FastRouter ZDR](https://fastrouter.ai/blog/posts/your-router-keeps-helping-by-sending-sensitive-prompts-to-the-wrong-provider) · [Activity Log](https://docs.fastrouter.ai/explore-features/quickstart)
- **OpenAI-compatible endpoints.** Set `LLM_ZDR=false`. Confirm privacy settings with the endpoint operator before use.
- **Workers AI.** Set `LLM_ZDR=false` and choose a native `@cf/…` chat model that returns a non-streaming `response` field. Local inference uses your Cloudflare account and counts against its limits. [Example model](https://developers.cloudflare.com/workers-ai/models/llama-4-scout-17b-16e-instruct/) · [Pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/) · [Limits](https://developers.cloudflare.com/workers-ai/platform/limits/) · [Retention policy](https://developers.cloudflare.com/workers-ai/platform/data-usage/)

Leave `LLM_AI_GATEWAY_ID` unset for direct Workers AI inference. For gateway routing, use an existing same-account gateway with response caching and logging disabled. The Worker sends `skipCache: true` and `collectLog: false` for every gateway call. Review the gateway's billing settings. The reserved ID `default` can create a gateway on the first authenticated inference request. [AI Gateway binding options](https://developers.cloudflare.com/ai-gateway/usage/worker-binding-methods/#gateway-options)

## Optional owner-only DNS view

**View live DNS records** shows the owner up to 25 record names, types, and proxy statuses from one configured zone. The Worker validates the Access assertion and configured owner email on each request. Results and upstream errors stay out of chat, inference, session storage, and Worker application logs. Cloudflare Access can record portal activity. [Validate Access JWTs](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/) · [MCP server portals](https://developers.cloudflare.com/cloudflare-one/access-controls/ai-controls/mcp-portals/)

This view requires a dedicated Access-protected MCP portal. Register the direct Cloudflare API MCP server as `labs-dns`, disable Code Mode, and allow only `dns_records_list` with no aliases. Use a dedicated user API token scoped to **Zone DNS Read** for your chosen zone and keep it on the portal. Use the same service-token identity for the portal and upstream mapping, with **Require user auth** off. [Cloudflare API MCP direct mode](https://github.com/cloudflare/mcp#disable-code-mode) · [Create an API token](https://developers.cloudflare.com/fundamentals/api/get-started/create-token/) · [Portal service authentication](https://developers.cloudflare.com/cloudflare-one/access-controls/ai-controls/mcp-portals/#connect-with-a-service-token)

The view is enabled by setting `LABS_MCP_PORTAL_URL` with the other settings below.

| Worker setting | Value |
| --- | --- |
| `LABS_CUSTOM_DOMAIN` | Assistant hostname protected by Access. |
| `LABS_MCP_PORTAL_URL` | Portal endpoint, such as `https://portal.example.com/mcp`. |
| `LABS_MCP_ZONE_ID` | ID of the single allowed zone. |
| `LABS_MCP_ACCESS_ISSUER` | `https://<team>.cloudflareaccess.com` for the assistant's Access application. |
| `LABS_MCP_ACCESS_AUD` | Audience tag of the assistant's Access application. |
| `LABS_MCP_OWNER_EMAIL` | Owner email as it appears in the assistant's Access assertion. |
| `LABS_MCP_CLIENT_ID`, `LABS_MCP_CLIENT_SECRET` | Portal Access service-token credentials. Set as Worker secrets. |

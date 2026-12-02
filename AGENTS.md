# Cloudflare Labs Assistant

- Track changes in a GitHub issue and use a feature branch and pull request. Link the issue in the PR. Leave merging and live deployment to the owner unless explicitly requested.
- Start with the [README](README.md) and the [OKF index](knowledge/index.md). Keep the sample catalog synthetic. Verify every relative link and use a `type` and `title` on each concept.
- Keep live Cloudflare data, provider API keys, private lab details, and development prompt history outside the repository. The Worker uses a server-side secret for inference.
- Treat ZDR as provider-specific. Keep strict routing enabled by default and test the actual request shape for each supported provider.
- Before opening a PR, run `npm test`, `npm run typecheck`, `npm run build`, and the local mock smoke check from the README.

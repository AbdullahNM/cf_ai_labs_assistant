---
type: Runbook
title: Add a Worker lab
description: Develop and test a new Worker-backed Cloudflare lab.
aliases: add a lab, add a new lab, deploy a Worker, Worker Custom Domain, local development server
---

Build the Worker locally, pick an unused lab hostname, and decide who should have access. For a private lab, configure Cloudflare Access before attaching the Worker Custom Domain. Verify both an allowed sign-in and a signed-out request.

1. Add the new lab to the catalog and link it from the index.
2. Run the local development server and test its main behavior.
3. Review the target account and domain, then deploy when approved.
4. Verify the hostname, TLS and access policy. Disable alternate public URLs for a private lab.

For an OCI-hosted example, see the [private access lab](./private-access.md).

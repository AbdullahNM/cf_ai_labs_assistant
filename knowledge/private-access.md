---
type: Lab
title: Private access lab
description: A sample private OCI service reached through Cloudflare Tunnel and WARP.
aliases: is there a private lab, private access, verify access, sign-in, log in, login, approved users, Cloudflare Access, WARP, Cloudflare Tunnel, OCI
---

The sample uses `connect.example.com` for a private service on OCI. An enrolled WARP device reaches the service through Cloudflare Tunnel. Access is restricted to approved users.

## Verify access

1. From an approved device with WARP connected, open the private hostname and check that HTTPS works.
2. From a device outside the approved network, check that the same hostname is inaccessible.
3. If both checks fail, verify the tunnel status, hostname routing and whether the service answers on the private origin.

For a new Worker with an identity-gated custom domain, see the [Worker lab runbook](./add-worker.md).

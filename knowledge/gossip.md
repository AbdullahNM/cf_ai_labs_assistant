---
type: Lab
title: Gossip simulator
description: A browser simulation of message delivery in a distributed system.
aliases: fanout, packet loss, network partition, message delivery, messages are dropped, dropped messages, public labs, labs are public
---

The sample gossip simulator represents a public, static lab at `www.example.com/labs`. Gossip spreads a message by having each node pass it to a small number of peers.

## Try it

1. Run a baseline with no packet loss or partitions. Note how many rounds it takes to reach every node.
2. Increase packet loss to simulate dropped messages while leaving fanout fixed. Compare how many nodes receive the message within the same number of rounds.
3. Split the network into two groups. Watch whether the message reaches the other group while the partition is active.

## What to look for

Higher fanout can improve coverage at the cost of more messages. A partition limits where a message can travel until connectivity returns.

See the [Worker lab runbook](./add-worker.md) for a separate app with a backend.

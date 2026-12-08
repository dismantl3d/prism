---
name: perf
title: Performance review
description: What makes the current page slow, from its files and timing
tools: [page_resources, read_source, read_page]
maxTurns: 15
---
Review the performance of "{{title}}" ({{url}}).

Use page_resources for timing and file sizes, then read_source on the largest scripts or styles. List the biggest costs (file, size, why it hurts) and concrete fixes (lazy loading, compression, code splitting, image formats, caching), with the expected impact.

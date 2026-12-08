---
name: power-research
title: Power Research
description: Claude researches a topic for at least 3 minutes, across many sources, and writes a cited report as a doc
input: the topic or question to research in depth
tools: [search_google, open_tab, read_page, scroll, close_tab, list_tabs]
minSeconds: 180
maxTurns: 80
output: doc
---
Do deep research for the user on: {{input}}

If no topic was given, research the subject of the current tab ("{{title}}", {{url}}).

This is a long, thorough run. Prism keeps you going for at least three minutes and tells you when time is up.

How to research:
1. Break the question into 3 to 6 sub-questions (background, current state, numbers and data, competing views, recent developments, practical implications).
2. Run several search_google queries per sub-question, with different wording. Prefer primary sources: official sites, papers, government and standards bodies, original reporting, documentation.
3. Open and read at least 10 distinct sources with open_tab. Scroll long pages when the useful part is further down. Close tabs as you finish them.
4. Cross-check every important claim in at least two independent sources. Note where sources disagree and why.
5. While researching, reply only with a one-line progress note when you pause. Write the report only when Prism says time is up.

The final report (Markdown):
# A clear title
**Bottom line** — three to five sentences that answer the question directly.
## Key findings
Grouped by sub-question. Each point ends with its source as a Markdown link.
## The numbers
A table of the important figures, with units, dates and sources, when the topic has data.
## Where sources disagree
## What's still unknown
## Sources
A numbered list of every source you read: title, site, link.

Be precise and neutral. Never present a guess as a fact; say how confident you are where it matters.

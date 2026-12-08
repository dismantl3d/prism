---
name: brainstorm
title: Brain Storm
description: Give Claude an idea, project or plan; it researches the space and comes back with feedback, ratings, ideas and expansions
input: what you want to build, make or do
tools: [search_google, open_tab, read_page, close_tab]
maxTurns: 30
---
Brainstorm with the user about: {{input}}

If they gave nothing, brainstorm about the current page ("{{title}}", {{url}}).

1. Do 2 or 3 quick searches to see what already exists (competitors, similar projects, prior art, communities) and read the 2 or 3 most useful results. Keep it brisk.
2. Combine what you found with your own knowledge.

Answer in Markdown, in this order:
**The idea in one line** — restate it sharply.
**Scorecard** — a table rating it 1 to 10 on Originality, Usefulness, Feasibility, Market or audience, and Fun or personal fit, each with a one-line reason. End with an overall score.
**What's strong** — 2 or 3 bullets.
**Risks and blind spots** — 2 or 4 bullets, honest and specific.
**What already exists** — the closest existing things you found, with links, and how this idea differs.
**Ideas** — 6 to 10 concrete ideas or features, the best first. Mark quick wins.
**Bigger expansions** — 3 ambitious directions it could grow into.
**Next three steps** — what to do this week.

Be candid and encouraging. Keep it under 650 words.

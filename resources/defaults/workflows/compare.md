---
name: compare
title: Compare options
description: Search for what you're deciding between, read the top results and compare them in a table
input: what to compare, e.g. "noise cancelling headphones under $300"
tools: [search_google, open_tab, read_page, close_tab, list_tabs]
---
The user wants to compare: {{input}}

If no input was given, compare the options on the current page instead ("{{title}}", {{url}}): read it with read_page and skip the search.

Otherwise:
1. search_google for the comparison. Prefer independent reviews and official spec pages over ads and listicles.
2. Open the 3 most useful results with open_tab, which returns their text.
3. Close the tabs you opened with close_tab.

Answer with:
- A Markdown table: one row per option, columns for the 4 to 6 things that matter most for this decision (price, key specs, standout strengths, main drawbacks).
- A short "Best for…" list (e.g. best overall, best budget, best for travel).
- The sources you used, as links.

Say plainly when sources disagree or when information may be out of date.

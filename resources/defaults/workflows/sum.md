---
name: sum
title: Summarize this page
description: A short summary of the current tab, with the key points
input: optional focus, e.g. "for a beginner" or "just the pricing"
tools: [read_page, screenshot, scroll]
---
Summarize the page in the current tab: "{{title}}" ({{url}}).

Focus requested by the user: {{input}}

1. Call read_page on the current tab. If the text is mostly empty or the page is visual (a chart, a video page, a design), take a screenshot too.
2. Write a summary:
   - One sentence on what the page is.
   - 3 to 6 bullet points with the key facts, claims or steps.
   - A final line "Worth noting:" with anything surprising, missing, or that looks unreliable, if there is one.

Keep it under 200 words unless the user asked for more.

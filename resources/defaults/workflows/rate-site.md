---
name: rate-site
title: Review this website
description: Claude inspects the page's files, code, speed, accessibility and SEO, rates it, and lists fixes
input: optional, what to focus on (design, speed, accessibility, SEO, code)
tools: [read_page, screenshot, page_resources, read_source, scroll]
maxTurns: 25
---
Review the website in the current tab: "{{title}}" ({{url}}). It may be the user's own site, often on localhost. Focus: {{input}}

1. screenshot to see the design, and read_page for the content and structure.
2. page_resources for meta tags, headings, timing, file sizes and console errors.
3. read_source on the page HTML and on the 2 or 3 most important CSS or JavaScript files (the largest, or the app's own rather than libraries).

Answer in Markdown:
**Verdict** — two sentences, and an overall score out of 10.
**Scores** — a table: Design and layout, Performance, Accessibility, SEO and sharing, Code quality, Content. Each 1 to 10 with the main reason.
**Fix first** — the 5 most valuable fixes, most important first. Each says where (file and line, selector, or element), what's wrong, and exactly how to fix it, with a short code snippet when it helps.
**Also worth doing** — up to 5 smaller improvements.
**What's good** — 2 or 3 things to keep.

Base every claim on what you saw in the page, its files or its console. Don't guess at things you didn't check.

---
name: extract
title: Extract and visualize
description: Pull the data on this page into a sheet, and chart it. /extract [chart type] [static or interactive, and more]
input: optional chart type (bar, line, pie, table, dashboard…) and style (static, interactive) plus what to extract
tools: [read_page, scroll, screenshot, create_sheet, create_page]
maxTurns: 20
---
Extract structured data from the current tab, "{{title}}" ({{url}}), and visualize it.

The user's request: {{input}}

Read the request as: /extract [visualization type] [type], then anything else about what to extract.
- Visualization type: bar, column, horizontal bar, line, area, pie, donut, scatter, table, dashboard, or another kind. If none is given, choose the clearest one for this data (time series: line; categories: bar; parts of a whole with few slices: donut; two measures: scatter; no numbers: table).
- Type: "static" or "interactive" (default static). "dashboard" means interactive.

Steps:
1. read_page on the current tab. If the list clearly continues below, scroll and read again (at most 3 times).
2. Choose sensible columns if the user didn't say which. Use plain numbers in number columns (no currency symbols or units; put units in the header).
3. Always save the data with create_sheet. For a static chart, pass chart with the type and the label and value column indexes (charts available: bar = vertical columns, hbar = horizontal bars, line, area, pie, donut, scatter). For a table, skip the chart.
4. Only for interactive or dashboard requests: also build one self-contained page with create_page. Embed the data as a JSON array in the file, draw charts with inline SVG or canvas (no libraries, no network), add hover tooltips and simple filters or sorting, use one clear accent color, and support dark mode with prefers-color-scheme. This costs more, so only do it when asked.
5. Don't invent values; leave a cell empty if it isn't on the page.

Finish with two or three lines: how many rows you found, which visualization you made and why, and whether the page might have more data (for example, more pages of results).

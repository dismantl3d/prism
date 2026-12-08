// Writes the Prism Store catalog into resources/defaults/modules. Run: node scripts/make-modules.cjs
const fs = require('fs')
const path = require('path')
const root = path.join(__dirname, '..', 'resources', 'defaults', 'modules')

const M = {
  'chrome-blue': {
    meta: { icon: 'palette',
      title: 'Chrome Blue',
      description: "Swaps the accent for Chrome's familiar blue: focus rings, buttons, links and the dock.",
      tokens: { accent: '#0b57d0', 'accent-soft': '#d3e3fd', 'accent-text': '#ffffff', link: '#1a0dab', titlebar: '#d3e3fd', 'surface-2': '#e9eef6' }
    }
  },
  midnight: {
    meta: { icon: 'moon',
      title: 'Midnight',
      description: 'A calm, true-dark theme with soft contrast for late nights. Not glass, just dark.',
      tokens: {
        bg: '#121317', 'app-bg': '#121317', titlebar: '#1b1c21', 'titlebar-symbol': '#e3e3e8', surface: '#202127', 'surface-2': '#2a2b32',
        'surface-3': '#34363e', text: '#e6e6eb', 'text-muted': '#9d9fab', border: '#33353d', accent: '#f0a36b', 'accent-text': '#1b1c21',
        'accent-soft': 'rgba(240,163,107,0.16)', link: '#9ec1ff', wallpaper: '#121317', 'home-text': '#e6e6eb', danger: '#ff8a80', ok: '#6fd39a',
        blur: '0px', shadow: '0 10px 40px rgba(0,0,0,0.5)'
      }
    }
  },
  sepia: {
    meta: { icon: 'book',
      title: 'Sepia Reading',
      description: 'Warm paper tones and a serif interface that are easy on the eyes for long reading.',
      tokens: {
        bg: '#f6efe3', 'app-bg': '#f6efe3', titlebar: '#e9dfcc', 'titlebar-symbol': '#3b3226', surface: '#fbf6ec', 'surface-2': '#efe6d5',
        'surface-3': '#e3d7c1', text: '#3b3226', 'text-muted': '#7a6c58', border: '#e0d4bd', accent: '#9a5b2e', 'accent-soft': '#efdcc8',
        link: '#7a3f14', wallpaper: '#f6efe3', 'home-text': '#3b3226', font: "Georgia, 'Palatino Linotype', serif"
      }
    }
  },
  'compact-tabs': {
    meta: { icon: 'tabs', title: 'Compact Tabs', description: 'Shorter tabs, a slimmer toolbar and tighter bookmarks, to give the page more room.', css: 'style.css' },
    css: `.tabstrip { height: 34px; }
.tab { height: 29px; }
.tab-title { font-size: 12px; }
.toolbar { height: 38px; }
.icon-button.round { width: 30px; height: 30px; }
.omnibar { height: 30px; }
.bookmarks { height: 27px; }
.bookmark { height: 22px; }
`
  },
  'focus-mode': {
    meta: { icon: 'eye', title: 'Focus Mode', description: 'Hides the bookmarks bar, New Tab shortcuts and tips for a quieter browser.', css: 'style.css' },
    css: `.bookmarks, .shortcuts-row, .home-tips, .home-workflows { display: none !important; }
.home-inner { padding-top: 16vh; }
`
  },
  'big-text': {
    meta: { icon: 'text', title: 'Larger Text', description: "Bigger, easier-to-read text across Prism's own interface.", css: 'style.css' },
    css: `body { font-size: 15.5px; }
.tab-title, .bookmark { font-size: 13.5px; }
.omnibar .omni-input { font-size: 15.5px; }
.md { font-size: 15.5px; line-height: 1.65; }
`
  },
  'search-shortcuts': {
    meta: { icon: 'search',
      title: 'Search Shortcuts',
      description: 'Type a keyword and a space in the address bar to search a site directly: yt, gh, wiki, maps, amazon, reddit, npm, mdn.',
      searchShortcuts: {
        yt: 'https://www.youtube.com/results?search_query=%s',
        gh: 'https://github.com/search?q=%s',
        wiki: 'https://en.wikipedia.org/w/index.php?search=%s',
        maps: 'https://www.google.com/maps/search/%s',
        amazon: 'https://www.amazon.com/s?k=%s',
        reddit: 'https://www.reddit.com/search/?q=%s',
        npm: 'https://www.npmjs.com/search?q=%s',
        mdn: 'https://developer.mozilla.org/en-US/search?q=%s'
      }
    }
  },
  'developer-pack': {
    meta: { icon: 'code', title: 'Developer Pack', description: 'Workflows for building websites: accessibility audit, SEO check and a performance review of the current page.', workflows: 'workflows' },
    workflows: {
      'a11y.md': `---
name: a11y
title: Accessibility audit
description: Check the current page against common WCAG problems and list fixes
tools: [read_page, screenshot, page_resources, read_source]
maxTurns: 20
---
Audit the accessibility of "{{title}}" ({{url}}). Focus: {{input}}

Use page_resources for counts of unlabeled controls and images without alt text, read_source on the HTML, and a screenshot for contrast and focus order.

Answer with a table of issues (WCAG criterion, where, severity, fix) sorted by severity, then the three changes that help the most people.
`,
      'seo.md': `---
name: seo
title: SEO check
description: Titles, meta tags, headings, sharing cards and crawlability of the current page
tools: [read_page, page_resources, read_source]
maxTurns: 15
---
Check the SEO of "{{title}}" ({{url}}).

Use page_resources and read_source. Report: title and description (length and quality), heading outline, canonical and robots, Open Graph and sharing cards, image alt text, internal links, and structured data. End with a prioritized fix list with the exact tags to add.
`,
      'perf.md': `---
name: perf
title: Performance review
description: What makes the current page slow, from its files and timing
tools: [page_resources, read_source, read_page]
maxTurns: 15
---
Review the performance of "{{title}}" ({{url}}).

Use page_resources for timing and file sizes, then read_source on the largest scripts or styles. List the biggest costs (file, size, why it hurts) and concrete fixes (lazy loading, compression, code splitting, image formats, caching), with the expected impact.
`
    }
  },
  'student-pack': {
    meta: { icon: 'learn', title: 'Student Pack', description: 'Workflows for studying: explain this page simply, and turn it into flashcards.', workflows: 'workflows' },
    workflows: {
      'explain.md': `---
name: explain
title: Explain it simply
description: Explain the current page like a great teacher, with an example and an analogy
tools: [read_page]
---
Explain "{{title}}" ({{url}}) to a curious student. Focus: {{input}}

Start with the one-sentence idea, then build up in 3 to 5 short steps with a concrete example and an everyday analogy. End with two questions the student should be able to answer now.
`,
      'flashcards.md': `---
name: flashcards
title: Flashcards
description: Turn the current page into a sheet of flashcards (question and answer)
tools: [read_page, create_sheet]
---
Make 12 to 20 flashcards from "{{title}}" ({{url}}). Focus: {{input}}

Save them with create_sheet titled "Flashcards: <topic>" with the columns Question, Answer, Topic. Questions test understanding, not trivia; answers are one or two sentences.
`
    }
  }
}

fs.rmSync(root, { recursive: true, force: true })
for (const [id, m] of Object.entries(M)) {
  const dir = path.join(root, id)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'module.json'), JSON.stringify({ id, author: 'Prism', version: '1.0', ...m.meta }, null, 2) + '\n')
  if (m.css) fs.writeFileSync(path.join(dir, 'style.css'), m.css)
  if (m.workflows) {
    fs.mkdirSync(path.join(dir, 'workflows'), { recursive: true })
    for (const [f, text] of Object.entries(m.workflows)) fs.writeFileSync(path.join(dir, 'workflows', f), text)
  }
}
console.log('wrote', Object.keys(M).length, 'modules')

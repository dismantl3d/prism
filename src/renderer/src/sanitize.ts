/** Keep doc HTML to plain formatting: no scripts, frames, event handlers or script URLs. */
export function sanitizeHtml(html: string): string {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html')
  doc.querySelectorAll('script, iframe, object, embed, link, meta, base, form, input, button, textarea, select').forEach((el) => el.remove())
  doc.body.querySelectorAll('*').forEach((el) => {
    for (const attr of [...el.attributes]) {
      const name = attr.name.toLowerCase()
      const value = attr.value.trim().toLowerCase()
      if (name.startsWith('on')) el.removeAttribute(attr.name)
      else if ((name === 'href' || name === 'src' || name === 'xlink:href') && !/^(https?:|data:image\/|#|mailto:)/.test(value)) el.removeAttribute(attr.name)
      else if (name === 'style' && /expression|url\s*\(\s*['"]?\s*javascript/.test(value)) el.removeAttribute(attr.name)
    }
  })
  return doc.body.innerHTML
}

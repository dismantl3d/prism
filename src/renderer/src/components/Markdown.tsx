import { Fragment, type ReactNode } from 'react'

/**
 * A small, safe Markdown renderer for Claude's answers: no raw HTML, links open in a Prism tab.
 * Handles headings, paragraphs, lists, code blocks, quotes, tables and inline formatting.
 */
export function Markdown({ text, cites, onCite }: { text: string; cites?: Cite[]; onCite?: (url: string, e: React.MouseEvent) => void }): ReactNode {
  // [^n] markers become source pills while this text renders (blocks() runs synchronously).
  citing = cites ? { list: cites, open: onCite } : null
  try {
    return <div className="md">{blocks(text)}</div>
  } finally {
    citing = null
  }
}

export interface Cite {
  title: string
  url: string
  /** The site's own name ("NASA", "Reddit"), when the link is a redirect. */
  site?: string
}
let citing: { list: Cite[]; open?: (url: string, e: React.MouseEvent) => void } | null = null

/** A source's short name for its pill: the site's name, not the page title. */
function pillName(c: Cite): string {
  if (c.site) {
    if (/\bon YouTube\b|^YouTube/i.test(c.site)) return 'YouTube'
    const s = c.site.replace(/'s\s+r\/.*$/i, '').replace(/\s*[·|].*$/, '').replace(/\s*\(\.\w+\)$/, '').trim()
    return s.length > 26 ? `${s.split(/\s+/).slice(0, 3).join(' ')}` : s
  }
  try {
    const host = new URL(c.url).hostname.replace(/^(www|m|en)\./, '')
    const base = host.split('.').slice(-2, -1)[0] ?? host
    return base.length <= 3 ? host : base.charAt(0).toUpperCase() + base.slice(1)
  } catch {
    return c.title.slice(0, 18)
  }
}

const openLink = (url: string) => (e: React.MouseEvent) => {
  e.preventDefault()
  void window.prism.tabs.create(url)
}

function blocks(src: string): ReactNode[] {
  const lines = src.replace(/\r\n/g, '\n').split('\n')
  const out: ReactNode[] = []
  let i = 0
  let key = 0
  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim()) {
      i++
      continue
    }
    const fence = /^```(\w*)/.exec(line)
    if (fence) {
      const code: string[] = []
      i++
      while (i < lines.length && !/^```/.test(lines[i])) code.push(lines[i++])
      i++
      out.push(
        <pre key={key++}>
          <code>{code.join('\n')}</code>
        </pre>
      )
      continue
    }
    const h = /^(#{1,4})\s+(.*)$/.exec(line)
    if (h) {
      const level = Math.min(h[1].length + 2, 6)
      const Tag = `h${level}` as 'h3'
      out.push(<Tag key={key++}>{inline(h[2])}</Tag>)
      i++
      continue
    }
    if (/^\s*\|/.test(line) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
      const rows: string[][] = []
      while (i < lines.length && /^\s*\|/.test(lines[i])) {
        if (!/^\s*\|?\s*:?-{2,}/.test(lines[i])) rows.push(splitRow(lines[i]))
        i++
      }
      const [head, ...body] = rows
      out.push(
        <div className="md-table" key={key++}>
          <table>
            <thead>
              <tr>{head.map((c, j) => <th key={j}>{inline(c)}</th>)}</tr>
            </thead>
            <tbody>
              {body.map((r, k) => (
                <tr key={k}>{r.map((c, j) => <td key={j}>{inline(c)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      )
      continue
    }
    if (/^\s*([-*+]|\d+[.)])\s+/.test(line)) {
      const ordered = /^\s*\d/.test(line)
      const items: string[] = []
      while (i < lines.length && /^\s*([-*+]|\d+[.)])\s+/.test(lines[i])) {
        let item = lines[i].replace(/^\s*([-*+]|\d+[.)])\s+/, '')
        i++
        while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !/^\s*([-*+]|\d+[.)])\s+/.test(lines[i])) {
          item += ' ' + lines[i].trim()
          i++
        }
        items.push(item)
      }
      const List = ordered ? 'ol' : 'ul'
      out.push(
        <List key={key++}>
          {items.map((it, j) => (
            <li key={j}>{inline(it)}</li>
          ))}
        </List>
      )
      continue
    }
    if (/^>\s?/.test(line)) {
      const quote: string[] = []
      while (i < lines.length && /^>\s?/.test(lines[i])) quote.push(lines[i++].replace(/^>\s?/, ''))
      out.push(<blockquote key={key++}>{inline(quote.join(' '))}</blockquote>)
      continue
    }
    const para: string[] = []
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(```|#{1,4}\s|>\s?|\s*([-*+]|\d+[.)])\s+|\s*\|)/.test(lines[i])
    ) {
      para.push(lines[i++])
    }
    if (!para.length) para.push(lines[i++])
    out.push(<p key={key++}>{inline(para.join('\n'))}</p>)
  }
  return out
}

function splitRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim())
}

const INLINE =
  /(`[^`]+`)|(\*\*[^*]+\*\*)|(\[([^\]]+)\]\((https?:\/\/[^)\s]+)\))|(https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"])|(\*[^*\s][^*]*\*)|(\n)|((?:\s*\[\^\d+\])+)/g

function inline(text: string): ReactNode {
  const parts: ReactNode[] = []
  let last = 0
  let key = 0
  for (const m of text.matchAll(INLINE)) {
    if (m.index > last) parts.push(text.slice(last, m.index))
    if (m[1]) parts.push(<code key={key++}>{m[1].slice(1, -1)}</code>)
    else if (m[2]) parts.push(<strong key={key++}>{inline(m[2].slice(2, -2))}</strong>)
    else if (m[3])
      parts.push(
        <a key={key++} href={m[5]} onClick={openLink(m[5])}>
          {m[4]}
        </a>
      )
    else if (m[6])
      parts.push(
        <a key={key++} href={m[6]} onClick={openLink(m[6])}>
          {m[6]}
        </a>
      )
    else if (m[7]) parts.push(<em key={key++}>{m[7].slice(1, -1)}</em>)
    else if (m[8]) parts.push(<br key={key++} />)
    else if (m[9]) {
      // Citation markers: one pill per sentence ("NASA +1" when it cites several sources).
      const nums = [...new Set([...m[9].matchAll(/\d+/g)].map((x) => Number(x[0])))].filter((n) => citing?.list[n - 1])
      if (nums.length && citing) {
        const list = citing.list
        const first = list[nums[0] - 1]
        const open = citing.open
        parts.push(
          <a
            key={key++}
            className="cite-pill"
            href={first.url}
            title={nums.map((n) => `${list[n - 1].title}\n${list[n - 1].url}`).join('\n\n')}
            onClick={(e) => {
              e.preventDefault()
              if (open) open(first.url, e)
              else void window.prism.tabs.create(first.url)
            }}
            onAuxClick={(e) => open?.(first.url, e)}
          >
            {pillName(first)}
            {nums.length > 1 && <span className="cite-more">+{nums.length - 1}</span>}
          </a>
        )
      }
    }
    last = m.index + m[0].length
  }
  if (last < text.length) parts.push(text.slice(last))
  return <Fragment>{parts}</Fragment>
}

export interface YamlLine {
  text: string
  /** lit: the part being explained. ref: something it points at. */
  tone?: 'lit' | 'ref' | 'dim'
  note?: string
}

/**
 * YAML that wraps on narrow screens without losing its shape: long lines continue under their own indent,
 * so a phone never has to scroll sideways or shrink the text.
 */
export function YamlLines({ lines }: { lines: YamlLine[] }) {
  return (
    <pre className="tl-yaml">
      {lines.map((line, i) => {
        const indent = line.text.length - line.text.trimStart().length
        const hang = line.text.trimStart().startsWith('- ') ? indent + 4 : indent + 2
        return (
          <span key={i} className={`tl-line${line.tone ? ` is-${line.tone}` : ''}`} style={{ paddingLeft: `calc(var(--tl-pad) + ${hang} * var(--tl-indent))`, textIndent: `calc(-${hang - indent} * var(--tl-indent))` }}>
            {split(line.text.trimStart())}
            {line.note && <span className="tl-line-note">{line.note}</span>}
            {'\n'}
          </span>
        )
      })}
    </pre>
  )
}

/** Keeps a key such as `certificate-authority-data:` on one line, so only its value wraps. */
function split(text: string) {
  const at = text.search(/: |:$/)
  if (at < 0) return text
  return (
    <>
      <span className="tl-key">{text.slice(0, at + 1)}</span>
      {text.slice(at + 1)}
    </>
  )
}

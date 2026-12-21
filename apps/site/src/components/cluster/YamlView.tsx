import { Fragment } from 'react'

/** A live YAML panel for figures whose spec changes as you click. Colours keys, values and comments with the code theme. */
export function YamlView({ title, source }: { title: string; source: string }) {
  return (
    <section className="cl-yaml" aria-label={title}>
      <div className="cl-panel-head">
        <span>{title}</span>
        <span className="cl-dim">yaml</span>
      </div>
      <pre>
        <code>
          {source.split('\n').map((line, i) => (
            <Fragment key={i}>
              {highlight(line)}
              {'\n'}
            </Fragment>
          ))}
        </code>
      </pre>
    </section>
  )
}

function highlight(line: string) {
  const comment = line.indexOf('#')
  if (comment >= 0 && line.slice(0, comment).trim() === '') {
    return <span className="cl-y-comment">{line}</span>
  }
  const m = /^(\s*(?:- )?)([\w./-]+)(:)(.*)$/.exec(line)
  if (!m) return <span className="cl-y-value">{line}</span>
  const [, indent, key, colon, rest] = m
  return (
    <>
      <span className="cl-y-punct">{indent}</span>
      <span className="cl-y-key">{key}</span>
      <span className="cl-y-punct">{colon}</span>
      <span className="cl-y-value">{rest}</span>
    </>
  )
}

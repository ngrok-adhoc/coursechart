import { useEffect, useRef, useState, type ComponentProps } from 'react'

type CodeBlockProps = ComponentProps<'pre'> & { 'data-language'?: string }

/** Names for language ids where uppercasing the id reads wrong. */
const names: Record<string, string> = {
  sh: 'Shell',
  bash: 'Shell',
  zsh: 'Shell',
  shell: 'Shell',
  shellscript: 'Shell',
  console: 'Terminal',
  shellsession: 'Terminal',
  dockerfile: 'Dockerfile',
  golang: 'Go',
  go: 'Go',
  js: 'JavaScript',
  javascript: 'JavaScript',
  ts: 'TypeScript',
  typescript: 'TypeScript',
  markdown: 'Markdown',
  python: 'Python',
  rust: 'Rust',
  nginx: 'Nginx',
}

/**
 * A fenced code block in a lesson, highlighted at build time, with its language and a copy button.
 * Lessons get it as their `pre`; pass your own `pre` in `components` to replace it.
 */
export function CodeBlock({ 'data-language': language, ...props }: CodeBlockProps) {
  const pre = useRef<HTMLPreElement>(null)
  const [copied, setCopied] = useState<'idle' | 'copied' | 'failed'>('idle')

  useEffect(() => {
    if (copied === 'idle') return
    const timer = setTimeout(() => setCopied('idle'), 1600)
    return () => clearTimeout(timer)
  }, [copied])

  const copy = () => {
    navigator.clipboard.writeText(pre.current?.textContent ?? '').then(
      () => setCopied('copied'),
      () => setCopied('failed'),
    )
  }

  const label = language && language !== 'text' ? (names[language] ?? language.toUpperCase()) : null

  return (
    <div className="cc-code">
      <div className="cc-code-head">
        <span className="cc-code-lang">{label}</span>
        <button type="button" className={`cc-code-copy${copied === 'copied' ? ' is-copied' : ''}`} onClick={copy} aria-label="Copy code">
          <span aria-live="polite">{copied === 'copied' ? 'Copied' : copied === 'failed' ? 'Copy failed' : 'Copy'}</span>
        </button>
      </div>
      <pre ref={pre} {...props} />
    </div>
  )
}

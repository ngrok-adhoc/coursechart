import type { ReactNode } from 'react'

interface FigureProps {
  /** A short name, shown above the figure next to its number. */
  title: string
  /** One or two sentences under the figure, such as what to try. */
  caption?: ReactNode
  children: ReactNode
}

/** A numbered frame for a diagram or animation in a lesson. Lessons use it as `<Figure title="…">…</Figure>`. */
export function Figure({ title, caption, children }: FigureProps) {
  return (
    <figure className="cc-figure" aria-label={title}>
      <div className="cc-figure-head">
        <span className="cc-figure-index" aria-hidden />
        {title}
      </div>
      <div className="cc-figure-body">{children}</div>
      {caption && <figcaption>{caption}</figcaption>}
    </figure>
  )
}

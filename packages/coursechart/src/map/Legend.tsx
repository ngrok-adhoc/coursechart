/** What the map's node states and edge styles mean. */
export function Legend({ className = '' }: { className?: string }) {
  return (
    <div className={`cc-legend ${className}`} aria-hidden>
      <span><i className="cc-key cc-key--completed" />Finished</span>
      <span><i className="cc-key cc-key--next" />Up next</span>
      <span><i className="cc-key cc-key--further" />Further out</span>
      <span>
        <svg className="cc-key-line" viewBox="0 0 28 10"><path d="M2 5H26M17 1.5L21 5L17 8.5" /></svg>
        Builds on
      </span>
      <span>
        <svg className="cc-key-line cc-key-line--related" viewBox="0 0 28 10"><path d="M3 5H25" /></svg>
        Related
      </span>
    </div>
  )
}

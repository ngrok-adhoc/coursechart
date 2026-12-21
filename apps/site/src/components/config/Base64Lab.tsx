import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const PRESETS = ['hunter2', 's3cr3t-p@ss', 'admin', 'Ünïcødé ✓']
const MAX_BYTES = 24

interface Block {
  bytes: number[]
  /** The four 6-bit numbers, null where the block ran out of input and = pads instead. */
  sextets: (number | null)[]
}

function blocks(bytes: number[]): Block[] {
  const out: Block[] = []
  for (let i = 0; i < bytes.length; i += 3) {
    const chunk = bytes.slice(i, i + 3)
    const n = (chunk[0] << 16) | ((chunk[1] ?? 0) << 8) | (chunk[2] ?? 0)
    const sextets = [18, 12, 6, 0].map((shift, j) => (j <= chunk.length ? (n >> shift) & 63 : null))
    out.push({ bytes: chunk, sextets })
  }
  return out
}

const bits = (n: number, width: number) => n.toString(2).padStart(width, '0')
const char = (s: number | null) => (s === null ? '=' : ALPHABET[s])
const show = (b: number) => (b >= 0x21 && b < 0x7f ? String.fromCharCode(b) : b === 0x20 ? '␠' : '·')

/**
 * Type a password and watch base64 regroup its bytes: three 8-bit bytes become four 6-bit numbers,
 * each looked up in a public 64-character table. Then decode it back with no key. Lessons use it as <Base64Lab />.
 */
export function Base64Lab() {
  const [text, setText] = useState(PRESETS[0])
  const [hover, setHover] = useState<number | null>(null)
  const all = [...new TextEncoder().encode(text)]
  const bytes = all.slice(0, MAX_BYTES)
  const list = blocks(bytes)
  const encoded = list.map((b) => b.sextets.map(char).join('')).join('')
  const used = new Set(list.flatMap((b, i) => (hover === null || hover === i ? b.sextets.filter((s): s is number => s !== null) : [])))
  const decoded = new TextDecoder().decode(new Uint8Array(bytes))

  return (
    <div className="dg cs cs-b64">
      <label className="cs-input">
        <span>value</span>
        <input value={text} maxLength={40} onChange={(e) => setText(e.target.value)} spellCheck={false} autoCapitalize="off" autoCorrect="off" aria-label="Secret value" />
      </label>
      <div className="cs-chips" aria-label="Example values">
        {PRESETS.map((p) => (
          <button key={p} type="button" className={p === text ? 'is-on' : undefined} onClick={() => setText(p)}>
            {p}
          </button>
        ))}
      </div>

      <div className="cs-legend" aria-hidden>
        <span>
          <i className="cs-k-byte" /> 8-bit bytes in
        </span>
        <span>
          <i className="cs-k-six" /> 6-bit groups
        </span>
        <span>
          <i className="cs-k-out" /> characters out
        </span>
      </div>

      <div className="cs-blocks" onMouseLeave={() => setHover(null)}>
        <AnimatePresence initial={false}>
          {list.map((b, i) => {
            const stream = b.bytes.map((x) => bits(x, 8)).join('')
            return (
              <motion.div
                key={i}
                layout
                className={`cs-block${hover === i ? ' is-on' : ''}`}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.9 }}
                transition={{ duration: 0.25 }}
                onMouseEnter={() => setHover(i)}
                onFocus={() => setHover(i)}
                tabIndex={0}
              >
                <div className="cs-bytes">
                  {[0, 1, 2].map((j) => (
                    <span key={j} className={b.bytes[j] === undefined ? 'is-pad' : undefined}>
                      <b>{b.bytes[j] === undefined ? '' : show(b.bytes[j])}</b>
                      <small>{b.bytes[j] === undefined ? 'none' : bits(b.bytes[j], 8)}</small>
                    </span>
                  ))}
                </div>
                <div className="cs-sextets">
                  {b.sextets.map((s, j) => (
                    <span key={j} className={s === null ? 'is-pad' : undefined}>
                      <small>{s === null ? '······' : (stream + '0000').slice(j * 6, j * 6 + 6)}</small>
                      <em>{s === null ? 'pad' : s}</em>
                      <motion.b key={`${i}-${j}-${char(s)}`} initial={{ scale: 1.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ duration: 0.3, delay: j * 0.05 }}>
                        {char(s)}
                      </motion.b>
                    </span>
                  ))}
                </div>
              </motion.div>
            )
          })}
        </AnimatePresence>
        {!list.length && <p className="cs-muted">Type something to encode.</p>}
      </div>
      {all.length > MAX_BYTES && <p className="cs-muted">Showing the first {MAX_BYTES} bytes.</p>}

      <div className="cs-alphabet" aria-label="The base64 alphabet">
        {[...ALPHABET].map((c, i) => (
          <span key={c} className={used.has(i) ? 'is-used' : undefined} title={`${i}`}>
            {c}
          </span>
        ))}
      </div>

      <div className="cs-pair">
        <div className="cs-panel">
          <div className="cs-caption">In the Secret</div>
          <pre>
            <code>
              <span className="cs-key">data:</span>
              {'\n  '}
              <span className="cs-key">password:</span> <span className="cs-val">{encoded || '""'}</span>
            </code>
          </pre>
        </div>
        <div className="cs-panel">
          <div className="cs-caption">Anyone who can read it</div>
          <pre>
            <code>
              <span className="cs-dim">$</span> echo {encoded || "''"} | base64 -d{'\n'}
              <span className="cs-good">{decoded}</span>
            </code>
          </pre>
        </div>
      </div>
      <p className="dg-note">
        {bytes.length} byte{bytes.length === 1 ? '' : 's'} in, {encoded.length} characters out. The table is public and there is no key, so decoding is a lookup, not a break-in.
      </p>
    </div>
  )
}

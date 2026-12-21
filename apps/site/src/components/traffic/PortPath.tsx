import { motion } from 'motion/react'
import { useEffect, useState } from 'react'
import { edgePath, useAnchors } from '../serviceAnchors'

type Policy = 'Cluster' | 'Local'

interface Hop {
  id: string
  kicker: string
  name: string
  port: string
  wire: 'tls' | 'http'
  /** The packet as this hop sends it on. The last hop sends nothing. */
  out?: { src: string; dst: string; header?: string }
  note: string
  setBy: string
}

function hops(policy: Policy): Hop[] {
  const local = policy === 'Local'
  const controller = local ? '10.244.1.4' : '10.244.3.4'
  const seen = local ? '203.0.113.7' : '10.0.1.5'
  return [
    {
      id: 'client',
      kicker: 'Client',
      name: '203.0.113.7',
      port: 'https',
      wire: 'tls',
      out: { src: '203.0.113.7:51234', dst: '198.51.100.10:443' },
      note: 'The browser looks up shop.example.com, gets the load balancer’s address, and connects to 443 because the URL says https.',
      setBy: 'https://shop.example.com/cart',
    },
    {
      id: 'lb',
      kicker: 'Load balancer',
      name: '198.51.100.10',
      port: '443',
      wire: 'tls',
      out: { src: '203.0.113.7:51234', dst: '10.0.1.5:31443' },
      note: local
        ? 'It health-checks every node on the healthCheckNodePort. Nodes without a controller pod fail, so traffic only goes to nodes that run one.'
        : 'It passes the packet to the node port on any healthy node. Every node accepts it, whether or not it runs a controller pod.',
      setBy: `kind: Service      # edge, in front of the controller\nspec:\n  type: LoadBalancer\n  ports:\n  - port: 443\n    nodePort: 31443`,
    },
    {
      id: 'node',
      kicker: 'Node',
      name: '10.0.1.5',
      port: '31443',
      wire: 'tls',
      out: {
        src: local ? '203.0.113.7:51234' : '10.0.1.5:62011',
        dst: `${controller}:8443`,
      },
      note: local
        ? 'kube-proxy only picks a controller pod on this node, so it rewrites the destination and leaves the source alone. The client’s address survives.'
        : 'kube-proxy rewrites the destination to a controller pod, maybe on another node, and the source to this node’s IP so replies come back the same way. The client’s address is gone.',
      setBy: `kind: Service      # edge\nspec:\n  externalTrafficPolicy: ${policy}\n  ports:\n  - port: 443\n    targetPort: 8443`,
    },
    {
      id: 'ingress',
      kicker: 'Ingress controller',
      name: controller,
      port: '8443',
      wire: 'http',
      out: {
        src: `${controller}:40122`,
        dst: '10.96.0.20:80',
        header: `X-Forwarded-For: ${seen}`,
      },
      note: 'TLS ends here. The controller matches Host and path to an Ingress rule and opens a new, plain HTTP connection to the backend. It writes the address it saw into X-Forwarded-For.',
      setBy: `backend:\n  service:\n    name: web\n    port:\n      number: 80`,
    },
    {
      id: 'svc',
      kicker: 'Service web',
      name: '10.96.0.20',
      port: '80',
      wire: 'http',
      out: {
        src: `${controller}:40122`,
        dst: '10.244.2.7:8080',
        header: `X-Forwarded-For: ${seen}`,
      },
      note: 'kube-proxy rewrites the destination to one web pod at its targetPort. Traffic to a cluster IP keeps its source address.',
      setBy: `kind: Service      # web\nspec:\n  ports:\n  - port: 80\n    targetPort: 8080`,
    },
    {
      id: 'app',
      kicker: 'web container',
      name: '10.244.2.7',
      port: '8080',
      wire: 'http',
      note: local
        ? `The app sees a connection from the controller pod. The real client, 203.0.113.7, is in X-Forwarded-For.`
        : `The app sees a connection from the controller pod, and X-Forwarded-For only holds the node’s address, 10.0.1.5. Nothing on this path still knows the client.`,
      setBy: `containers:\n- name: web\n  ports:\n  - containerPort: 8080`,
    },
  ]
}

/** Splits "ip:port" so the figure can highlight just the half that changed. */
function Addr({ value, was }: { value: string; was?: string }) {
  const [ip, port] = value.split(':')
  const [wasIp, wasPort] = (was ?? value).split(':')
  return (
    <span className="pp-addr">
      <span className={was !== undefined && ip !== wasIp ? 'is-changed' : undefined}>{ip}</span>:
      <span className={was !== undefined && port !== wasPort ? 'is-changed' : undefined}>{port}</span>
    </span>
  )
}

/**
 * One HTTPS request from a browser to a container listening on 8080, through a load balancer, a node port, an
 * ingress controller and a Service. Step through the hops to see which port and address each one rewrites, and flip
 * externalTrafficPolicy to see where the client's address is lost. Lessons use it as <PortPath />.
 */
export function PortPath() {
  const [policy, setPolicy] = useState<Policy>('Cluster')
  const [at, setAt] = useState(0)
  const [playing, setPlaying] = useState(false)
  const { stage, anchor, anchors } = useAnchors(policy)
  const list = hops(policy)
  const hop = list[at]
  const prev = list[at - 1]?.out

  useEffect(() => {
    if (!playing) return
    const id = window.setTimeout(() => {
      if (at >= list.length - 1) setPlaying(false)
      else setAt(at + 1)
    }, 900)
    return () => window.clearTimeout(id)
  }, [playing, at, list.length])

  const send = () => {
    setAt(0)
    setPlaying(true)
  }
  const dot = anchors[hop.id]

  return (
    <div className="dg tr pp">
      <div className="pp-controls">
        <div className="dg-field">
          <span>externalTrafficPolicy</span>
          <span className="dg-segment" role="radiogroup" aria-label="externalTrafficPolicy">
            {(['Cluster', 'Local'] as const).map((p) => (
              <button
                key={p}
                type="button"
                role="radio"
                aria-checked={policy === p}
                className={policy === p ? 'is-on' : undefined}
                onClick={() => setPolicy(p)}
              >
                {p}
              </button>
            ))}
          </span>
        </div>
        <div className="dg-actions">
          <button type="button" onClick={send} disabled={playing}>
            {playing ? 'Sending…' : 'Send a request'}
          </button>
        </div>
      </div>

      <div className="pp-body">
        <div className="pp-side">
          <div className="pp-rail" ref={stage}>
            <svg className="tr-wires" aria-hidden>
              {list.slice(1).map((h, i) => (
                <path key={h.id} d={edgePath(anchors[list[i].id], anchors[h.id])} className={`tr-wire pp-wire is-${list[i].wire}`} />
              ))}
            </svg>
            {list.map((h, i) => (
              <button
                key={h.id}
                type="button"
                ref={anchor(h.id)}
                className={`pp-hop${i === at ? ' is-on' : ''}${i < at ? ' is-past' : ''}`}
                onClick={() => {
                  setPlaying(false)
                  setAt(i)
                }}
                aria-pressed={i === at}
              >
                <span className="tr-kicker">{h.kicker}</span>
                <code className="pp-name">{h.name}</code>
                <span className={`pp-port is-${h.id === 'client' ? 'tls' : list[i - 1].wire}`}>:{h.port}</span>
              </button>
            ))}
            {dot && (
              <motion.span
                className={`tr-dot${at === 0 || list[at - 1].wire === 'tls' ? ' is-tls' : ''}`}
                animate={{ x: dot.x - dot.w / 2, y: dot.y }}
                transition={{ type: 'spring', stiffness: 160, damping: 22 }}
              />
            )}
          </div>
          <p className="pp-legend">
            <span className="pp-key is-tls">encrypted (TLS)</span>
            <span className="pp-key is-http">plain HTTP</span>
          </p>
        </div>

        <div className="pp-out">
          <div className="tr-panel pp-packet" aria-live="polite">
            <div className="tr-kicker">
              Hop {at + 1} of {list.length} · {hop.kicker}
            </div>
            <dl>
              <dt>arrives</dt>
              <dd>
                {prev ? (
                  <>
                    <Addr value={prev.src} /> → <Addr value={prev.dst} />
                  </>
                ) : (
                  <span className="tr-muted">starts here</span>
                )}
              </dd>
              <dt>leaves</dt>
              <dd>
                {hop.out ? (
                  <>
                    <Addr value={hop.out.src} was={prev?.src} /> → <Addr value={hop.out.dst} was={prev?.dst} />
                  </>
                ) : (
                  <span className="tr-muted">delivered to the app on :8080</span>
                )}
              </dd>
              {(hop.out?.header || prev?.header) && (
                <>
                  <dt>header</dt>
                  <dd>
                    <span className={hop.id === 'ingress' ? 'is-changed' : undefined}>{hop.out?.header ?? prev?.header}</span>
                  </dd>
                </>
              )}
            </dl>
            <p>{hop.note}</p>
          </div>
          <pre className="tr-code pp-yaml" aria-label="Configuration that sets this hop">
            <span className="c"># set by</span>
            {'\n'}
            {hop.setBy}
          </pre>
        </div>
      </div>
    </div>
  )
}

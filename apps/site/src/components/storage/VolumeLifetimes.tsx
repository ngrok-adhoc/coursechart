import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useState } from 'react'
import { EventLog, type LogEntry, suffix } from '../workloads/ui'

type Place = 'container' | 'emptyDir' | 'configMap' | 'pvc'

interface Mount {
  place: Place
  path: string
  kind: string
  lives: string
}

const MOUNTS: Mount[] = [
  { place: 'container', path: '/tmp', kind: 'container filesystem', lives: 'until the container restarts' },
  { place: 'emptyDir', path: '/scratch', kind: 'emptyDir', lives: 'until the pod leaves its node' },
  { place: 'configMap', path: '/etc/app', kind: 'configMap · read-only', lives: 'rebuilt from the ConfigMap' },
  { place: 'pvc', path: '/data', kind: 'persistent\u200bVolume\u200bClaim', lives: 'until you delete the claim' },
]

interface Sim {
  pod: string
  restarts: number
  files: Record<Place, string[]>
  config: number
  written: number
  wiped: Place[]
  events: LogEntry[]
  nextEvent: number
}

function initial(): Sim {
  return {
    pod: `web-${suffix()}`,
    restarts: 0,
    files: { container: [], emptyDir: [], configMap: ['app.yaml (v1)'], pvc: [] },
    config: 1,
    written: 0,
    wiped: [],
    events: [],
    nextEvent: 0,
  }
}

function log(sim: Sim, text: string, tone?: LogEntry['tone']): Sim {
  return { ...sim, events: [{ id: sim.nextEvent, text, tone }, ...sim.events].slice(0, 5), nextEvent: sim.nextEvent + 1 }
}

/**
 * One pod with four mounts that live for different lengths of time. Write files, crash the container, replace the pod
 * or edit the ConfigMap, and see which files survive. Lessons use it as <VolumeLifetimes />.
 */
export function VolumeLifetimes() {
  const [sim, setSim] = useState(initial)

  useEffect(() => {
    if (!sim.wiped.length) return
    const id = window.setTimeout(() => setSim((s) => ({ ...s, wiped: [] })), 900)
    return () => window.clearTimeout(id)
  }, [sim.wiped])

  const write = () =>
    setSim((s) => {
      const n = s.written + 1
      const name = `upload-${n}.txt`
      const files = { ...s.files, container: [...s.files.container, name], emptyDir: [...s.files.emptyDir, name], pvc: [...s.files.pvc, name] }
      const next = log({ ...s, files, written: n }, `app wrote ${name} to /tmp, /scratch and /data`, 'good')
      return log(next, `write to /etc/app/${name}: Read-only file system`, 'bad')
    })

  const crash = () =>
    setSim((s) => {
      const next = { ...s, restarts: s.restarts + 1, files: { ...s.files, container: [] }, wiped: ['container' as Place] }
      return log(next, `Container app exited with code 137. kubelet restarted it in the same pod (restarts: ${s.restarts + 1})`, 'warn')
    })

  const replace = () =>
    setSim((s) => {
      const pod = `web-${suffix()}`
      const files = { container: [], emptyDir: [], configMap: [`app.yaml (v${s.config})`], pvc: s.files.pvc }
      const next = log({ ...s, pod, restarts: 0, files, wiped: ['container', 'emptyDir'] as Place[] }, `Deleted ${s.pod}. Its emptyDir was removed with it`, 'bad')
      return log(next, `Created ${pod}: the same claim is mounted at /data again`, 'good')
    })

  const editConfig = () =>
    setSim((s) => {
      const config = s.config + 1
      const next = log({ ...s, config, files: { ...s.files, configMap: [`app.yaml (v${config})`] }, wiped: ['configMap'] as Place[] }, `ConfigMap web-config edited. kubelet updated /etc/app/app.yaml in place`)
      return next
    })

  return (
    <div className="dg sto">
      <div className="sto-podhead">
        <span className="sto-kind">Pod</span>
        <motion.span key={sim.pod} className="sto-mono" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }}>
          {sim.pod}
        </motion.span>
        <span className="sto-tag">container app · restarts {sim.restarts}</span>
      </div>

      <div className="sto-mounts">
        {MOUNTS.map((m) => {
          const files = sim.files[m.place]
          return (
            <section key={m.place} className={`sto-mount is-${m.place}${sim.wiped.includes(m.place) ? ' is-wiped' : ''}`}>
              <header>
                <span className="sto-mono sto-path">{m.path}</span>
                <span className="sto-muted sto-small">{m.kind}</span>
              </header>
              <ul className="sto-files">
                <AnimatePresence initial={false}>
                  {files.map((f) => (
                    <motion.li
                      key={f}
                      layout
                      initial={{ opacity: 0, x: -8 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, scale: 0.8, filter: 'blur(3px)' }}
                      transition={{ duration: 0.35 }}
                    >
                      {f}
                    </motion.li>
                  ))}
                </AnimatePresence>
                {!files.length && <li className="sto-empty">empty</li>}
              </ul>
              <footer className="sto-lives">{m.lives}</footer>
            </section>
          )
        })}
      </div>

      <div className="dg-actions">
        <button type="button" onClick={write}>
          Write a file
        </button>
        <button type="button" className="is-bad" onClick={crash}>
          Crash the container
        </button>
        <button type="button" className="is-bad" onClick={replace}>
          Replace the pod
        </button>
        <button type="button" onClick={editConfig}>
          Edit the ConfigMap
        </button>
        <button type="button" className="is-quiet" onClick={() => setSim(initial())}>
          Reset
        </button>
      </div>

      <EventLog events={sim.events} empty="Write a file, then crash the container or replace the pod." />
    </div>
  )
}

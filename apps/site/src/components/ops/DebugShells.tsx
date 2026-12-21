import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'
import { Chips } from './ui'

type Mode = 'exec' | 'ephemeral' | 'copy' | 'node'

const MODES: Record<Mode, string> = {
  exec: 'exec',
  ephemeral: 'debug pod',
  copy: 'debug --copy-to',
  node: 'debug node/',
}

const POD = 'web-7d9f-x2k4q'
const spring = { type: 'spring', stiffness: 320, damping: 30 } as const

/**
 * Four ways to get a shell: exec into a container, add an ephemeral container, debug a copy, or debug the node.
 * Shows where the new shell lands, what it shares and what it prints. Lessons use it as <DebugShells />.
 */
export function DebugShells() {
  const [mode, setMode] = useState<Mode>('exec')
  const [hasShell, setHasShell] = useState(false)
  const [target, setTarget] = useState(true)

  const execFails = mode === 'exec' && !hasShell
  const seesApp = mode === 'exec' ? !execFails : mode === 'ephemeral' ? target : true
  const inPod = mode === 'exec' || mode === 'ephemeral'
  const s = session(mode, hasShell, target)

  return (
    <div className="dg ops ops-shells">
      <Chips label="Method" value={mode} options={Object.keys(MODES) as Mode[]} onChange={setMode} format={(m) => MODES[m]} />

      <div className={`ops-stage is-${mode}`}>
        <div className={`ops-hostnode${mode === 'node' ? ' is-lit' : ''}`}>
          <div className="ops-hostnode-head">
            <span>node-b</span>
            <span className="ops-ns-tags">
              <i className={`ops-ns is-net${mode === 'node' ? ' is-on' : ''}`}>eth0 10.0.0.12</i>
              <i className={`ops-ns is-fs${mode === 'node' ? ' is-on' : ''}`}>/ → /host</i>
            </span>
          </div>

          <div className="ops-pods">
            <motion.div layout transition={spring} className={`ops-podbox${inPod ? ' is-target' : ''}`}>
              <div className="ops-podbox-head">
                <span>pod/{POD}</span>
                <i className={`ops-ns is-net${inPod && !execFails ? ' is-on' : ''}`}>10.244.1.7</i>
              </div>
              <div className="ops-ctrs">
                <motion.div layout transition={spring} className={`ops-ctrbox${mode === 'exec' && !execFails ? ' is-shell' : ''}`}>
                  <div className="ops-ctrbox-head">
                    app <span className="ops-img">{hasShell ? 'acme/web:2.4' : 'acme/web:2.4 · distroless'}</span>
                  </div>
                  <div className={`ops-proc${seesApp && mode !== 'copy' ? ' is-seen' : ''}`}>/app/server</div>
                  <AnimatePresence>
                    {mode === 'exec' && (
                      <motion.div key="sh" className={`ops-proc is-new${execFails ? ' is-fail' : ''}`} initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.8 }}>
                        {execFails ? 'sh: not found' : 'sh ▌'}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </motion.div>
                <AnimatePresence>
                  {mode === 'ephemeral' && (
                    <motion.div
                      key="eph"
                      layout
                      className="ops-ctrbox is-ephemeral is-shell"
                      initial={{ opacity: 0, x: 30, scale: 0.9 }}
                      animate={{ opacity: 1, x: 0, scale: 1 }}
                      exit={{ opacity: 0, x: 30, scale: 0.9 }}
                      transition={spring}
                    >
                      <div className="ops-ctrbox-head">
                        debugger-x7k2p <span className="ops-img">busybox · ephemeral</span>
                      </div>
                      <div className="ops-proc is-new">sh ▌</div>
                      {target && <div className="ops-link">shares app’s processes</div>}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </motion.div>

            <AnimatePresence>
              {mode === 'copy' && (
                <motion.div key="copy" layout className="ops-podbox is-target is-copy" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 20 }} transition={spring}>
                  <div className="ops-podbox-head">
                    <span>pod/web-debug</span>
                    <i className="ops-ns is-net is-on">10.244.1.9</i>
                  </div>
                  <div className="ops-ctrs">
                    <div className="ops-ctrbox">
                      <div className="ops-ctrbox-head">
                        app <span className="ops-img">copy</span>
                      </div>
                      <div className="ops-proc is-seen">/app/server</div>
                    </div>
                    <div className="ops-ctrbox is-shell">
                      <div className="ops-ctrbox-head">
                        debugger-m2v8c <span className="ops-img">busybox</span>
                      </div>
                      <div className="ops-proc is-new">sh ▌</div>
                    </div>
                  </div>
                  <div className="ops-link">--share-processes: one process namespace for the whole copy</div>
                </motion.div>
              )}
              {mode === 'node' && (
                <motion.div key="node" layout className="ops-podbox is-target is-nodepod" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 20 }} transition={spring}>
                  <div className="ops-podbox-head">
                    <span>pod/node-debugger-node-b-pdx84</span>
                  </div>
                  <div className="ops-ctrs">
                    <div className="ops-ctrbox is-shell">
                      <div className="ops-ctrbox-head">
                        debugger <span className="ops-img">busybox</span>
                      </div>
                      <div className="ops-proc is-new">sh ▌</div>
                    </div>
                  </div>
                  <div className="ops-link">hostNetwork · hostPID · hostIPC · node’s / mounted at /host</div>
                </motion.div>
              )}
            </AnimatePresence>

            <div className={`ops-podbox is-other${mode === 'node' ? ' is-seen-all' : ''}`}>
              <div className="ops-podbox-head">
                <span>pod/kube-proxy-9wq2d</span>
              </div>
              <div className={`ops-proc${mode === 'node' ? ' is-seen' : ''}`}>kube-proxy</div>
            </div>
          </div>
        </div>
      </div>

      <div className="ops-sees">
        {s.sees.map(([k, v]) => (
          <div key={k} className={`ops-see is-${k.toLowerCase()}`}>
            <span>{k}</span>
            <AnimatePresence mode="wait">
              <motion.b key={v} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.18 }}>
                {v}
              </motion.b>
            </AnimatePresence>
          </div>
        ))}
      </div>

      <div className="ops-term ops-shell-out" aria-live="polite">
        <AnimatePresence mode="wait">
          <motion.pre key={s.command + s.lines.join()} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}>
            <span className="ops-dollar">$</span> {s.command}
            {'\n'}
            {s.lines.map((l, i) => (
              <motion.span key={i} className={l.startsWith('!') ? 'ops-err' : l.startsWith('#') ? 'ops-muted' : undefined} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.15 + i * 0.06 }}>
                {l.replace(/^[!#]/, '')}
                {'\n'}
              </motion.span>
            ))}
          </motion.pre>
        </AnimatePresence>
      </div>

      <div className="dg-controls">
        {mode === 'exec' && (
          <label className="dg-field dg-check">
            <input type="checkbox" checked={hasShell} onChange={(e) => setHasShell(e.target.checked)} />
            <span>app’s image has a shell</span>
          </label>
        )}
        {mode === 'ephemeral' && (
          <label className="dg-field dg-check">
            <input type="checkbox" checked={target} onChange={(e) => setTarget(e.target.checked)} />
            <span>--target=app</span>
          </label>
        )}
        <p className="ops-mode-note">{s.note}</p>
      </div>
    </div>
  )
}

function session(mode: Mode, hasShell: boolean, target: boolean) {
  switch (mode) {
    case 'exec':
      return hasShell
        ? {
            command: `kubectl exec -it ${POD} -c app -- sh`,
            lines: ['/app $ ps', 'PID   USER     COMMAND', '    1 app      /app/server', '   14 app      sh', '   20 app      ps'],
            sees: seen('the pod’s', 'app’s', 'app’s image', 'nothing'),
            note: 'exec starts a new process inside a container that is already running. It only works if that image ships the program you ask for.',
          }
        : {
            command: `kubectl exec -it ${POD} -c app -- sh`,
            lines: ['!OCI runtime exec failed: exec failed: unable to start container process: exec: "sh": executable file not found in $PATH: unknown', '!command terminated with exit code 126'],
            sees: seen('—', '—', '—', 'nothing'),
            note: 'Distroless and scratch images have no shell, so there is nothing for exec to start. Tick the box, or switch to debug.',
          }
    case 'ephemeral':
      return {
        command: `kubectl debug -it ${POD} --image=busybox:1.36${target ? ' --target=app' : ''}`,
        lines: [
          ...(target ? ['#Targeting container "app". If you don\'t see processes from this container it may be because the container runtime doesn\'t support this feature.'] : []),
          '#Defaulting debug container name to debugger-x7k2p.',
          '/ # ps',
          'PID   USER     COMMAND',
          ...(target ? ['    1 1000     /app/server', '   12 root     sh', '   18 root     ps'] : ['    1 root     sh', '    7 root     ps']),
          '/ # wget -qO- localhost:8080/healthz',
          'ok',
        ],
        sees: seen('the pod’s', target ? 'app’s and its own' : 'only its own', 'busybox', 'adds a container'),
        note: 'The ephemeral container joins the running pod, so localhost is the app. Nothing restarts, but the container stays in the pod’s spec until the pod is deleted.',
      }
    case 'copy':
      return {
        command: `kubectl debug ${POD} -it --image=busybox:1.36 --copy-to=web-debug --share-processes`,
        lines: ['#Defaulting debug container name to debugger-m2v8c.', '/ # ps', 'PID   USER     COMMAND', '    1 65535    /pause', '    7 1000     /app/server', '   19 root     sh'],
        sees: seen('the copy’s', 'every container in the copy', 'busybox', 'nothing: new pod'),
        note: 'The copy is a new pod without the original’s labels, so Services don’t send it traffic. Use --set-image or a changed command to debug a pod that crashes on start. Delete the copy when you’re done.',
      }
    case 'node':
      return {
        command: 'kubectl debug node/node-b -it --image=busybox:1.36',
        lines: [
          '#Creating debugging pod node-debugger-node-b-pdx84 with container debugger on node node-b.',
          '/ # ps | grep -E "server|kube-proxy"',
          ' 4127 1000     /app/server',
          ' 2210 root     /usr/local/bin/kube-proxy --config=/var/lib/kube-proxy/config.conf',
          '/ # ls /host/var/log/pods',
          `default_${POD}_4f1c…  kube-system_kube-proxy-9wq2d_77ab…`,
        ],
        sees: seen('the node’s', 'every process on the node', 'the node’s, at /host', 'nothing: new pod'),
        note: 'A pod on that node, in the node’s network, PID and IPC namespaces, with the node’s filesystem at /host. It isn’t privileged unless you pass --profile=sysadmin.',
      }
  }
}

function seen(network: string, processes: string, files: string, pod: string): [string, string][] {
  return [
    ['Network', network],
    ['Processes', processes],
    ['Files', files],
    ['Changes', pod],
  ]
}

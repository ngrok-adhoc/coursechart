import { AnimatePresence, motion } from 'motion/react'
import { Fragment, useState } from 'react'

type Writer = 'you' | 'server' | 'controller'

interface Line {
  /** Indent depth, two spaces each. */
  d: number
  text: string
  /** Which note explains this line. Lines that share a note highlight together. */
  note: string
  w: Writer
}

interface Note {
  path: string
  text: string
}

const WRITERS: Record<Writer, string> = { you: 'You', server: 'API server', controller: 'Controller' }

const notes: Record<string, Note> = {
  apiVersion: {
    path: 'apiVersion',
    text: 'The API group and version this object belongs to. Deployments live in the apps group at version v1. Core types like Pod and Service have no group, so theirs is just v1.',
  },
  kind: {
    path: 'kind',
    text: 'Which type of object this is. Together with apiVersion it tells the API server which schema to check the rest against.',
  },
  name: {
    path: 'metadata.name',
    text: 'Unique among Deployments in this namespace, and fixed for the life of the object. A Pod and a Deployment may share a name, two Deployments may not.',
  },
  namespace: {
    path: 'metadata.namespace',
    text: 'The folder the object lives in. Leave it out and kubectl uses your current namespace, usually default.',
  },
  labels: {
    path: 'metadata.labels',
    text: 'Short key/value tags that other objects select on. They are how a Service or a ReplicaSet finds its pods.',
  },
  annotations: {
    path: 'metadata.annotations',
    text: 'Notes for tools, never used for selecting. Here the Deployment controller records which rollout revision is current.',
  },
  uid: {
    path: 'metadata.uid',
    text: 'Generated when the object is created and never reused. Delete web and create it again, and the new one gets a different uid.',
  },
  resourceVersion: {
    path: 'metadata.resourceVersion',
    text: 'Changes on every write to the object, including status updates. Clients send it back to say "only update if nobody changed it since I read it", and watches resume from it.',
  },
  generation: {
    path: 'metadata.generation',
    text: 'Goes up when the spec changes, and only then. Compare it with status.observedGeneration to tell whether the controller has seen your latest change.',
  },
  creationTimestamp: {
    path: 'metadata.creationTimestamp',
    text: 'When the API server stored the object, in UTC. kubectl shows it as AGE.',
  },
  replicas: {
    path: 'spec.replicas',
    text: 'Desired state: three copies of the pod. You never start pods yourself. The controller keeps working until three exist.',
  },
  selector: {
    path: 'spec.selector',
    text: 'Which pods count as this Deployment\'s. It must match the labels in the pod template, or the API server rejects the object.',
  },
  defaults: {
    path: 'spec.progressDeadlineSeconds',
    text: 'You didn\'t write this. The API server fills in defaults for fields you left out, so the stored spec is the complete desired state.',
  },
  template: {
    path: 'spec.template',
    text: 'A pod object without apiVersion and kind: the blueprint for every pod this Deployment creates. It has its own metadata and spec.',
  },
  status: {
    path: 'status',
    text: 'Current state, written by the Deployment controller through a separate status endpoint. Anything you put here in your manifest is ignored.',
  },
  observedGeneration: {
    path: 'status.observedGeneration',
    text: 'The generation the controller last acted on. Equal to metadata.generation means this status describes your latest spec.',
  },
  counts: {
    path: 'status.*Replicas',
    text: 'What the controller counted the last time it looked: pods that exist, are ready, and are available.',
  },
  conditions: {
    path: 'status.conditions',
    text: 'Short, standard verdicts that any tool can read without knowing what a Deployment is: a type, True/False/Unknown, and a reason.',
  },
}

const lines: Line[] = [
  { d: 0, text: 'apiVersion: apps/v1', note: 'apiVersion', w: 'you' },
  { d: 0, text: 'kind: Deployment', note: 'kind', w: 'you' },
  { d: 0, text: 'metadata:', note: 'name', w: 'you' },
  { d: 1, text: 'name: web', note: 'name', w: 'you' },
  { d: 1, text: 'namespace: shop', note: 'namespace', w: 'you' },
  { d: 1, text: 'labels:', note: 'labels', w: 'you' },
  { d: 2, text: 'app: web', note: 'labels', w: 'you' },
  { d: 1, text: 'annotations:', note: 'annotations', w: 'controller' },
  { d: 2, text: 'deployment.kubernetes.io/revision: "1"', note: 'annotations', w: 'controller' },
  { d: 1, text: 'uid: 7c1e9a52-3b0d-4f6e-9a41-2d8f0c6b1e77', note: 'uid', w: 'server' },
  { d: 1, text: 'resourceVersion: "48213"', note: 'resourceVersion', w: 'server' },
  { d: 1, text: 'generation: 1', note: 'generation', w: 'server' },
  { d: 1, text: 'creationTimestamp: "2026-12-21T09:14:02Z"', note: 'creationTimestamp', w: 'server' },
  { d: 0, text: 'spec:', note: 'replicas', w: 'you' },
  { d: 1, text: 'replicas: 3', note: 'replicas', w: 'you' },
  { d: 1, text: 'progressDeadlineSeconds: 600', note: 'defaults', w: 'server' },
  { d: 1, text: 'selector:', note: 'selector', w: 'you' },
  { d: 2, text: 'matchLabels:', note: 'selector', w: 'you' },
  { d: 3, text: 'app: web', note: 'selector', w: 'you' },
  { d: 1, text: 'template:', note: 'template', w: 'you' },
  { d: 2, text: 'metadata:', note: 'template', w: 'you' },
  { d: 3, text: 'labels:', note: 'template', w: 'you' },
  { d: 4, text: 'app: web', note: 'template', w: 'you' },
  { d: 2, text: 'spec:', note: 'template', w: 'you' },
  { d: 3, text: 'containers:', note: 'template', w: 'you' },
  { d: 3, text: '- name: web', note: 'template', w: 'you' },
  { d: 4, text: 'image: nginx:1.27', note: 'template', w: 'you' },
  { d: 0, text: 'status:', note: 'status', w: 'controller' },
  { d: 1, text: 'observedGeneration: 1', note: 'observedGeneration', w: 'controller' },
  { d: 1, text: 'replicas: 3', note: 'counts', w: 'controller' },
  { d: 1, text: 'readyReplicas: 3', note: 'counts', w: 'controller' },
  { d: 1, text: 'availableReplicas: 3', note: 'counts', w: 'controller' },
  { d: 1, text: 'conditions:', note: 'conditions', w: 'controller' },
  { d: 1, text: '- type: Available', note: 'conditions', w: 'controller' },
  { d: 2, text: 'status: "True"', note: 'conditions', w: 'controller' },
  { d: 2, text: 'reason: MinimumReplicasAvailable', note: 'conditions', w: 'controller' },
]

const SECTIONS = [
  { key: 'apiVersion', label: 'type' },
  { key: 'metadata:', label: 'metadata' },
  { key: 'spec:', label: 'spec' },
  { key: 'status:', label: 'status' },
]

function splitKey(text: string) {
  const m = /^(- )?([^:]+:)(.*)$/.exec(text)
  if (!m) return { dash: '', key: text, value: '' }
  return { dash: m[1] ?? '', key: m[2], value: m[3] }
}

/**
 * An annotated Deployment. Switch between the manifest you send and the object the cluster stores,
 * and tap any line to see what it means and who writes it. Lessons use it as <ObjectExplorer />.
 */
export function ObjectExplorer() {
  const [stored, setStored] = useState(false)
  const [selected, setSelected] = useState('apiVersion')
  const visible = lines.filter((l) => stored || l.w === 'you')
  const lastOfSelected = visible.map((l) => l.note).lastIndexOf(selected)
  const note = notes[selected]
  const selectedWriter = lines.find((l) => l.note === selected)!.w
  const counts = { you: 0, server: 0, controller: 0 }
  visible.forEach((l) => counts[l.w]++)

  return (
    <div className="dg ax">
      <div className="ax-bar">
        <div className="dg-tabs" role="tablist" aria-label="Which version of the object">
          <button type="button" role="tab" aria-selected={!stored} className={!stored ? 'is-on' : undefined} onClick={() => {
              setStored(false)
              if (lines.find((l) => l.note === selected)!.w !== 'you') setSelected('apiVersion')
            }}>
            You send
          </button>
          <button type="button" role="tab" aria-selected={stored} className={stored ? 'is-on' : undefined} onClick={() => {
              setStored(true)
              if (!stored) setSelected('uid')
            }}>
            Cluster stores
          </button>
        </div>
        <div className="ax-legend" aria-label="Who writes each line">
          {(Object.keys(WRITERS) as Writer[]).map((w) => (
            <span key={w} className={`ax-who is-${w}`}>
              <i />
              {WRITERS[w]}
              <b>{counts[w]}</b>
            </span>
          ))}
        </div>
      </div>

      <div className="ax-code" role="list">
        <AnimatePresence initial={false}>
          {visible.map((l, i) => {
            const { dash, key, value } = splitKey(l.text)
            const on = l.note === selected
            const section = SECTIONS.find((s) => l.d === 0 && l.text.startsWith(s.key))
            return (
              <Fragment key={l.text + l.d + l.note}>
                <motion.div
                  role="listitem"
                  className={`ax-line is-${l.w}${on ? ' is-on' : ''}${section ? ' is-section' : ''}`}
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
                >
                  <button type="button" aria-pressed={on} onClick={() => setSelected(l.note)} style={{ paddingLeft: `calc(${l.d * 2}ch + 22px)` }}>
                    <i className="ax-dot" aria-label={WRITERS[l.w]} />
                    {dash}
                    <span className="ax-key">{key}</span>
                    <span className="ax-val">{value}</span>
                    {section && <span className="ax-section">{section.label}</span>}
                  </button>
                </motion.div>
                <AnimatePresence initial={false}>
                  {i === lastOfSelected && (
                    <motion.div
                      key={`note-${selected}`}
                      className={`ax-note is-${selectedWriter}`}
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
                      aria-live="polite"
                    >
                      <div className="ax-note-inner">
                        <div className="ax-note-head">
                          <code>{note.path}</code>
                          <span>written by {WRITERS[selectedWriter]}</span>
                        </div>
                        {note.text}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </Fragment>
            )
          })}
        </AnimatePresence>
      </div>
    </div>
  )
}

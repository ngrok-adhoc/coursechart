import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'

type Owner = 'you' | 'generated' | 'scaffold'

interface CodeLine {
  text: string
  /** Generated output for a marker line, shown when it is picked. */
  makes?: { file: string; yaml: string }
}
interface File {
  path: string
  owner: Owner
  /** Which command writes or rewrites the file. */
  by: string
  about: string
  lang: string
  lines: CodeLine[]
}

const CRD = 'config/crd/bases/web.example.com_websites.yaml'
const ROLE = 'config/rbac/role.yaml'

const FILES: File[] = [
  {
    path: 'api/v1/website_types.go',
    owner: 'you',
    by: 'kubebuilder create api, then you',
    about: 'Your API as Go structs. The comments starting with + are markers: controller-gen reads them to write the CRD. Pick one to see what it generates.',
    lang: 'go',
    lines: [
      { text: 'type WebsiteSpec struct {' },
      { text: '  // +kubebuilder:validation:MinLength=1', makes: { file: CRD, yaml: 'image:\n  type: string\n  minLength: 1' } },
      { text: '  Image string `json:"image"`' },
      { text: '  // +kubebuilder:validation:Minimum=1', makes: { file: CRD, yaml: 'replicas:\n  type: integer\n  format: int32\n  minimum: 1' } },
      { text: '  // +kubebuilder:default=2', makes: { file: CRD, yaml: 'replicas:\n  default: 2' } },
      { text: '  Replicas int32 `json:"replicas,omitempty"`' },
      { text: '  Host string `json:"host"`' },
      { text: '}' },
      { text: '' },
      { text: 'type WebsiteStatus struct {' },
      { text: '  ObservedGeneration int64 `json:"observedGeneration,omitempty"`' },
      { text: '  // +listType=map', makes: { file: CRD, yaml: 'conditions:\n  type: array\n  x-kubernetes-list-type: map' } },
      { text: '  // +listMapKey=type', makes: { file: CRD, yaml: 'x-kubernetes-list-map-keys:\n  - type' } },
      { text: '  Conditions []metav1.Condition `json:"conditions,omitempty"`' },
      { text: '}' },
      { text: '' },
      { text: '// +kubebuilder:object:root=true', makes: { file: 'api/v1/zz_generated.deepcopy.go', yaml: 'func (in *Website) DeepCopyObject() runtime.Object {\n  …\n}' } },
      { text: '// +kubebuilder:subresource:status', makes: { file: CRD, yaml: 'subresources:\n  status: {}' } },
      {
        text: '// +kubebuilder:printcolumn:name="Host",type=string,JSONPath=`.spec.host`',
        makes: { file: CRD, yaml: 'additionalPrinterColumns:\n  - name: Host\n    type: string\n    jsonPath: .spec.host' },
      },
      { text: 'type Website struct {' },
      { text: '  metav1.TypeMeta   `json:",inline"`' },
      { text: '  metav1.ObjectMeta `json:"metadata,omitempty"`' },
      { text: '  Spec   WebsiteSpec   `json:"spec,omitempty"`' },
      { text: '  Status WebsiteStatus `json:"status,omitempty"`' },
      { text: '}' },
    ],
  },
  {
    path: 'internal/controller/website_controller.go',
    owner: 'you',
    by: 'kubebuilder create api, then you',
    about: 'Your Reconcile and the watches it needs. The rbac markers say what the controller may do; make manifests turns them into a ClusterRole.',
    lang: 'go',
    lines: [
      {
        text: '// +kubebuilder:rbac:groups=web.example.com,resources=websites,verbs=get;list;watch;update;patch',
        makes: { file: ROLE, yaml: '- apiGroups: [web.example.com]\n  resources: [websites]\n  verbs: [get, list, patch, update, watch]' },
      },
      {
        text: '// +kubebuilder:rbac:groups=web.example.com,resources=websites/status,verbs=get;update;patch',
        makes: { file: ROLE, yaml: '- apiGroups: [web.example.com]\n  resources: [websites/status]\n  verbs: [get, patch, update]' },
      },
      {
        text: '// +kubebuilder:rbac:groups=web.example.com,resources=websites/finalizers,verbs=update',
        makes: { file: ROLE, yaml: '- apiGroups: [web.example.com]\n  resources: [websites/finalizers]\n  verbs: [update]' },
      },
      {
        text: '// +kubebuilder:rbac:groups=apps,resources=deployments,verbs=get;list;watch;create;update;patch;delete',
        makes: { file: ROLE, yaml: '- apiGroups: [apps]\n  resources: [deployments]\n  verbs: [create, delete, get, list, patch, update, watch]' },
      },
      { text: 'func (r *WebsiteReconciler) Reconcile(ctx context.Context, req ctrl.Request) (ctrl.Result, error) {' },
      { text: '  // your logic' },
      { text: '}' },
      { text: '' },
      { text: 'func (r *WebsiteReconciler) SetupWithManager(mgr ctrl.Manager) error {' },
      { text: '  return ctrl.NewControllerManagedBy(mgr).' },
      { text: '    For(&webv1.Website{}).' },
      { text: '    Owns(&appsv1.Deployment{}).' },
      { text: '    Complete(r)' },
      { text: '}' },
    ],
  },
  {
    path: 'cmd/main.go',
    owner: 'scaffold',
    by: 'kubebuilder init',
    about: 'Builds the Manager with its scheme, cache, metrics, health probes and leader election, registers each controller, and starts them. You rarely touch it.',
    lang: 'go',
    lines: [
      { text: 'mgr, err := ctrl.NewManager(ctrl.GetConfigOrDie(), ctrl.Options{' },
      { text: '  Scheme:           scheme,' },
      { text: '  LeaderElection:   enableLeaderElection,' },
      { text: '  LeaderElectionID: "a1b2c3d4.example.com",' },
      { text: '})' },
      { text: '(&controller.WebsiteReconciler{' },
      { text: '  Client: mgr.GetClient(), Scheme: mgr.GetScheme(),' },
      { text: '}).SetupWithManager(mgr)' },
      { text: 'mgr.Start(ctrl.SetupSignalHandler())' },
    ],
  },
  {
    path: 'api/v1/zz_generated.deepcopy.go',
    owner: 'generated',
    by: 'make generate',
    about: 'DeepCopy methods for every type, so your structs satisfy runtime.Object. Rewritten on every make generate: never edit it.',
    lang: 'go',
    lines: [{ text: '// Code generated by controller-gen. DO NOT EDIT.' }, { text: 'func (in *Website) DeepCopyInto(out *Website) {' }, { text: '  …' }, { text: '}' }],
  },
  {
    path: CRD,
    owner: 'generated',
    by: 'make manifests',
    about: 'The CustomResourceDefinition, schema and all, generated from the Go types and their markers. make install applies it to your cluster.',
    lang: 'yaml',
    lines: [{ text: 'apiVersion: apiextensions.k8s.io/v1' }, { text: 'kind: CustomResourceDefinition' }, { text: 'metadata:' }, { text: '  name: websites.web.example.com' }, { text: 'spec:' }, { text: '  group: web.example.com' }, { text: '  …' }],
  },
  {
    path: ROLE,
    owner: 'generated',
    by: 'make manifests',
    about: 'A ClusterRole named manager-role with exactly the permissions from the rbac markers. Forget a marker and the controller gets 403 Forbidden at run time.',
    lang: 'yaml',
    lines: [{ text: 'apiVersion: rbac.authorization.k8s.io/v1' }, { text: 'kind: ClusterRole' }, { text: 'metadata:' }, { text: '  name: manager-role' }, { text: 'rules:' }, { text: '  …' }],
  },
  {
    path: 'config/samples/web_v1_website.yaml',
    owner: 'you',
    by: 'kubebuilder create api, then you',
    about: 'An example Website to apply while you develop.',
    lang: 'yaml',
    lines: [{ text: 'apiVersion: web.example.com/v1' }, { text: 'kind: Website' }, { text: 'metadata:' }, { text: '  name: website-sample' }, { text: 'spec:' }, { text: '  image: nginx:1.27' }, { text: '  host: shop.example.com' }],
  },
  {
    path: 'internal/controller/suite_test.go',
    owner: 'scaffold',
    by: 'kubebuilder create api',
    about: 'Starts envtest: a real etcd and kube-apiserver on your machine, with your CRDs installed, so tests talk to a real API instead of a fake.',
    lang: 'go',
    lines: [{ text: 'testEnv = &envtest.Environment{' }, { text: '  CRDDirectoryPaths: []string{filepath.Join("..", "..", "config", "crd", "bases")},' }, { text: '}' }, { text: 'cfg, err = testEnv.Start()' }],
  },
  {
    path: 'Makefile',
    owner: 'scaffold',
    by: 'kubebuilder init',
    about: 'The commands you run all day: manifests, generate, test, run, install, docker-build, deploy.',
    lang: 'makefile',
    lines: [{ text: 'manifests:  # CRDs, RBAC, webhooks from markers' }, { text: 'generate:   # DeepCopy methods' }, { text: 'test:       # unit and envtest tests' }, { text: 'run:        # run the controller on your machine' }, { text: 'install:    # apply the CRDs to the cluster' }, { text: 'deploy:     # run the controller in the cluster' }],
  },
]

const OWNER_LABEL: Record<Owner, string> = { you: 'you edit it', generated: 'generated, never edit', scaffold: 'scaffolded once' }

/** Tree of a Kubebuilder project: who writes each file, and what each marker generates. Lessons use it as <ScaffoldExplorer />. */
export function ScaffoldExplorer() {
  const [path, setPath] = useState(FILES[0].path)
  const [mark, setMark] = useState<number | null>(1)
  const file = FILES.find((f) => f.path === path)!

  return (
    <div className="dg ct ct-sx">
      <ul className="ct-sx-tree" role="tablist" aria-label="Project files">
        {FILES.map((f) => {
          const parts = f.path.split('/')
          return (
            <li key={f.path}>
              <button
                type="button"
                role="tab"
                aria-selected={f.path === path}
                className={`is-${f.owner}${f.path === path ? ' is-on' : ''}`}
                onClick={() => {
                  setPath(f.path)
                  setMark(f.lines.findIndex((l) => l.makes) >= 0 ? f.lines.findIndex((l) => l.makes) : null)
                }}
              >
                <span className="ct-sx-dir">{parts.slice(0, -1).join('/')}/</span>
                <span className="ct-sx-file">{parts[parts.length - 1]}</span>
              </button>
            </li>
          )
        })}
      </ul>

      <div className="ct-sx-view">
        <header className="ct-sx-head">
          <code>{file.path}</code>
          <span className={`ct-tag ct-sx-owner is-${file.owner}`}>{OWNER_LABEL[file.owner]}</span>
        </header>
        <p className="ct-sx-about">
          <span>{file.by}.</span> {file.about}
        </p>
        <div className="ct-code ct-sx-code" role="group" aria-label={file.path}>
          {file.lines.map((l, n) => {
            const text = l.text.trimStart()
            const indent = { paddingLeft: `calc(${(l.text.length - text.length) / 2} * 2ch + 14px)` }
            if (!l.makes) {
              return (
                <div key={`${path}-${n}`} className={`ct-code-line${text ? '' : ' is-blank'}`} style={indent}>
                  {text || ' '}
                </div>
              )
            }
            const on = mark === n
            return (
              <div key={`${path}-${n}`}>
                <button type="button" className={`ct-code-line ct-sx-marker${on ? ' is-on' : ''}`} style={indent} aria-expanded={on} onClick={() => setMark(on ? null : n)}>
                  {on && <motion.span layoutId="ct-sx-hl" className="ct-code-cursor" transition={{ type: 'spring', stiffness: 380, damping: 34 }} />}
                  {text}
                </button>
                <AnimatePresence initial={false}>
                  {on && (
                    <motion.div className="ct-sx-out" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}>
                      <div className="ct-sx-out-inner">
                        <div className="ct-head">
                          <span>{l.makes.file.endsWith('.go') ? 'make generate' : 'make manifests'} writes</span>
                          <small>{l.makes.file}</small>
                        </div>
                        <div className="ct-sx-yaml">{l.makes.yaml}</div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

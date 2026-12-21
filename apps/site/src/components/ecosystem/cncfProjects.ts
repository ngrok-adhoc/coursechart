/** CNCF projects by maturity level, from cncf.io/projects and cncf.io/sandbox-projects (December 2026). */
export type Level = 'graduated' | 'incubating' | 'sandbox'

export interface Project {
  name: string
  level: Level
  /** A broad area, grouping the CNCF's own categories. */
  area: string
  what: string
}

export const COUNTS: Record<Level, number> = { graduated: 41, incubating: 38, sandbox: 162 }

const g = (name: string, area: string, what: string): Project => ({ name, level: 'graduated', area, what })
const i = (name: string, area: string, what: string): Project => ({ name, level: 'incubating', area, what })
const s = (name: string, area: string, what: string): Project => ({ name, level: 'sandbox', area, what })

const ORCH = 'Scheduling & Orchestration'
const CICD = 'CI & Delivery'
const APP = 'App Definition & Build'
const SEC = 'Security & Compliance'
const OBS = 'Observability'
const NET = 'Network & Proxy'
const RUN = 'Runtime & Registry'
const STORE = 'Storage & Database'
const MSG = 'Messaging & RPC'
const AUTO = 'Automation & Configuration'

export const AREAS = [ORCH, CICD, APP, SEC, OBS, NET, RUN, STORE, MSG, AUTO]

export const PROJECTS: Project[] = [
  g('Kubernetes', ORCH, 'Runs and scales containers across a cluster of machines.'),
  g('Argo', CICD, 'GitOps delivery (Argo CD), workflows, progressive rollouts and events for Kubernetes.'),
  g('Flux', CICD, 'GitOps controllers that keep a cluster in sync with Git, OCI and Helm sources.'),
  g('Helm', APP, 'The package manager for Kubernetes: charts, values and releases.'),
  g('Buildpacks', APP, 'Turns source code into container images without a Dockerfile.'),
  g('Dapr', APP, 'APIs for state, pub/sub and service calls that apps use through a sidecar.'),
  g('KubeVirt', APP, 'Runs virtual machines as Kubernetes objects, next to containers.'),
  g('Crossplane', ORCH, 'Manages cloud infrastructure through Kubernetes custom resources.'),
  g('KEDA', ORCH, 'Scales workloads on events such as queue length, down to zero.'),
  g('Knative', ORCH, 'Serverless containers on Kubernetes: scale to zero and eventing.'),
  g('Karmada', ORCH, 'Schedules and manages workloads across many clusters.'),
  g('Kubeflow', ORCH, 'Machine learning pipelines, training and serving on Kubernetes.'),
  g('KubeEdge', AUTO, 'Extends Kubernetes to edge devices with unreliable networks.'),
  g('cert-manager', SEC, 'Requests and renews TLS certificates as Kubernetes objects.'),
  g('Falco', SEC, 'Detects suspicious behaviour at runtime from kernel events.'),
  g('in-toto', SEC, 'Records and verifies each step of a software supply chain.'),
  g('Kyverno', SEC, 'Policy engine whose policies are Kubernetes resources written in YAML.'),
  g('Open Policy Agent', SEC, 'General-purpose policy engine with its own language, Rego.'),
  g('The Update Framework', SEC, 'A specification for secure software update systems.'),
  g('SPIFFE', SEC, 'A standard for giving workloads cryptographic identities.'),
  g('SPIRE', SEC, 'The reference implementation of SPIFFE, issuing workload identities.'),
  g('Prometheus', OBS, 'Scrapes and stores metrics, and fires alerts from queries.'),
  g('OpenTelemetry', OBS, 'Vendor-neutral APIs, SDKs and a collector for traces, metrics and logs.'),
  g('Jaeger', OBS, 'Distributed tracing: follow one request across many services.'),
  g('Fluentd', OBS, 'Collects, transforms and forwards logs.'),
  g('Cilium', NET, 'eBPF-based networking, network policy and observability.'),
  g('Envoy', NET, 'A high-performance L4/L7 proxy, the data plane of many meshes and gateways.'),
  g('CoreDNS', NET, 'The DNS server behind cluster DNS in most Kubernetes clusters.'),
  g('Istio', NET, 'A service mesh: mutual TLS, traffic routing and telemetry.'),
  g('Linkerd', NET, 'A lightweight service mesh with its own Rust proxy.'),
  g('containerd', RUN, 'The container runtime most Kubernetes nodes use.'),
  g('CRI-O', RUN, 'A lightweight container runtime built just for Kubernetes.'),
  g('etcd', STORE, 'The consistent key-value store that holds Kubernetes state.'),
  g('Rook', STORE, 'Runs Ceph storage inside Kubernetes as an operator.'),
  g('Vitess', STORE, 'Scales MySQL by sharding it across many servers.'),
  g('TiKV', STORE, 'A distributed, transactional key-value database.'),
  g('CubeFS', STORE, 'A distributed file and object storage system.'),
  g('Harbor', RUN, 'A container registry with scanning, signing and replication.'),
  g('Dragonfly', RUN, 'Peer-to-peer distribution of images and files across a fleet.'),
  g('NATS', MSG, 'Lightweight messaging and streaming.'),
  g('CloudEvents', MSG, 'A common format for describing event data.'),

  i('Backstage', APP, 'A developer portal: software catalog, templates and docs.'),
  i('Artifact Hub', APP, 'Find and publish packages such as Helm charts and operators.'),
  i('Operator Framework', APP, 'Tools for building and distributing operators, such as the Operator SDK.'),
  i('KubeVela', APP, 'An application delivery platform built on the Open Application Model.'),
  i('Microcks', APP, 'Mocks and tests APIs from their specifications.'),
  i('Tekton', CICD, 'CI/CD pipelines defined as Kubernetes resources.'),
  i('OpenKruise', CICD, 'Extra workload controllers for advanced rollouts and in-place updates.'),
  i('Volcano', ORCH, 'Batch scheduling for AI, big data and HPC jobs.'),
  i('Open Cluster Management', ORCH, 'Manages fleets of clusters from a hub.'),
  i('wasmCloud', ORCH, 'Runs WebAssembly components across clouds and edges.'),
  i('Fluid', ORCH, 'Caches and orchestrates datasets for data-heavy workloads.'),
  i('HAMi', ORCH, 'Shares and slices GPUs and other accelerators between pods.'),
  i('KServe', ORCH, 'Serves machine learning models on Kubernetes.'),
  i('Thanos', OBS, 'Long-term storage and a global query view for Prometheus.'),
  i('Cortex', OBS, 'Horizontally scalable, multi-tenant storage for Prometheus metrics.'),
  i('Keycloak', SEC, 'Identity and access management with single sign-on.'),
  i('Kubescape', SEC, 'Scans clusters and manifests for security misconfigurations.'),
  i('Notary Project', SEC, 'Signs and verifies container images and other artifacts.'),
  i('OpenFGA', SEC, 'Fine-grained authorization based on relationships.'),
  i('Confidential Containers', SEC, 'Runs containers inside hardware trusted execution environments.'),
  i('Container Network Interface', NET, 'The plugin interface Kubernetes uses to wire up pod networking.'),
  i('Contour', NET, 'An Envoy-based ingress controller.'),
  i('Emissary-Ingress', NET, 'An Envoy-based API gateway.'),
  i('k8gb', NET, 'Global load balancing across clusters using DNS.'),
  i('gRPC', MSG, 'A high-performance RPC framework.'),
  i('Strimzi', MSG, 'Runs Apache Kafka on Kubernetes as an operator.'),
  i('Longhorn', STORE, 'Distributed block storage for Kubernetes.'),
  i('CloudNativePG', STORE, 'An operator that runs PostgreSQL on Kubernetes.'),
  i('Lima', RUN, 'Linux virtual machines, mostly for running containers on macOS.'),
  i('Flatcar Container Linux', RUN, 'A minimal, auto-updating OS for running containers.'),
  i('Cloud Custodian', AUTO, 'Rules for governing cloud accounts, such as cost and security.'),
  i('Meshery', AUTO, 'Designs and manages cloud native infrastructure visually.'),
  i('metal3-io', AUTO, 'Provisions bare-metal hosts for Kubernetes clusters.'),
  i('OpenYurt', AUTO, 'Extends Kubernetes to edge nodes.'),
  i('OpenCost', AUTO, 'Measures what each workload in a cluster costs.'),
  i('OpenFeature', AUTO, 'A vendor-neutral API for feature flags.'),
  i('Chaos Mesh', AUTO, 'Injects faults into Kubernetes workloads to test resilience.'),
  i('Litmus', AUTO, 'Chaos engineering experiments for Kubernetes.'),

  s('OpenTofu', AUTO, 'An open source fork of Terraform for infrastructure as code.'),
  s('Headlamp', OBS, 'A web and desktop UI for Kubernetes, extensible with plugins.'),
  s('k3s', ORCH, 'A small, single-binary Kubernetes distribution.'),
  s('k0s', ORCH, 'A zero-dependency Kubernetes distribution in one binary.'),
  s('SOPS', SEC, 'Encrypts values in YAML and JSON files so secrets can live in Git.'),
  s('external-secrets', SEC, 'Syncs secrets from external stores into Kubernetes Secrets.'),
  s('Dex', SEC, 'An OpenID Connect identity provider that connects to other logins.'),
  s('Velero', STORE, 'Backs up and restores cluster resources and volumes.'),
  s('OpenEBS', STORE, 'Container-attached storage for Kubernetes.'),
  s('MetalLB', NET, 'LoadBalancer Services for bare-metal clusters.'),
  s('Atlantis', AUTO, 'Runs Terraform plan and apply from pull request comments.'),
  s('kpt', AUTO, 'Packages and transforms Kubernetes configuration as data.'),
  s('OpenGitOps', CICD, 'The working group that defines the GitOps principles.'),
  s('Kured', ORCH, 'Reboots nodes safely, one at a time, after OS updates.'),
  s('Telepresence', APP, 'Connects a local process to a remote cluster for development.'),
  s('Podman Desktop', APP, 'A desktop app for containers and local Kubernetes.'),
]

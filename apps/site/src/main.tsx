import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Coursechart } from 'coursechart'
import 'coursechart/styles.css'
import course from 'virtual:coursechart/course'
import { DnsLookup } from './components/DnsLookup'
import { DnsNames } from './components/DnsNames'
import { PodAnatomy } from './components/PodAnatomy'
import { PodLifecycle } from './components/PodLifecycle'
import { PortChain } from './components/PortChain'
import { ServiceTraffic } from './components/ServiceTraffic'
import { ServicePorts } from './components/ServicePorts'
import { ServiceTypes } from './components/ServiceTypes'
import { KubeconfigAnatomy } from './components/tooling/KubeconfigAnatomy'
import { KubeconfigExplorer } from './components/tooling/KubeconfigExplorer'
import { KubeconfigMerge } from './components/tooling/KubeconfigMerge'
import { KubectlRoundTrip } from './components/tooling/KubectlRoundTrip'
import { OutputFormats } from './components/tooling/OutputFormats'
import './components/diagrams.css'
import './components/services.css'
import './components/tooling/tooling.css'
import * as workloads from './components/workloads'
import { ClusterFlow, ClusterMap } from './components/cluster/ClusterDiagram'
import { DrainPlayground } from './components/cluster/DrainPlayground'
import { NodeHeartbeat } from './components/cluster/NodeHeartbeat'
import { SchedulerPlayground } from './components/cluster/SchedulerPlayground'
import { TolerationMatcher } from './components/cluster/TolerationMatcher'
import './components/cluster/cluster.css'
import * as api from './components/api'
import * as rollouts from './components/rollouts'
import * as config from './components/config'
import * as ecosystem from './components/ecosystem'
import * as security from './components/security'
import * as ops from './components/ops'
import * as spinup from './components/spinup'
import * as resources from './components/resources'
import * as controllers from './components/controllers'
import * as traffic from './components/traffic'
import * as storage from './components/storage'
import * as core from './components/core'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Coursechart
      course={course}
      components={{
        DnsLookup,
        DnsNames,
        PodAnatomy,
        PodLifecycle,
        PortChain,
        ServicePorts,
        ServiceTraffic,
        ServiceTypes,
        KubectlRoundTrip,
        OutputFormats,
        KubeconfigAnatomy,
        KubeconfigExplorer,
        KubeconfigMerge,
        ...workloads,
        ClusterMap,
        ClusterFlow,
        NodeHeartbeat,
        SchedulerPlayground,
        TolerationMatcher,
        DrainPlayground,
        ...api,
        ...rollouts,
        ...config,
        ...ecosystem,
        ...security,
        ...ops,
        ...spinup,
        ...resources,
        ...controllers,
        ...traffic,
        ...storage,
        ...core,
      }}
      storageKey="coursechart-site:progress"
    />
  </StrictMode>,
)

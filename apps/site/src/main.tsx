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
import './components/diagrams.css'
import './components/services.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Coursechart course={course} components={{ DnsLookup, DnsNames, PodAnatomy, PodLifecycle, PortChain, ServicePorts, ServiceTraffic, ServiceTypes }} storageKey="coursechart-site:progress" />
  </StrictMode>,
)

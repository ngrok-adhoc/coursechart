import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Coursechart } from 'coursechart'
import 'coursechart/styles.css'
import course from 'virtual:coursechart/course'
import { PodAnatomy } from './components/PodAnatomy'
import { PodLifecycle } from './components/PodLifecycle'
import './components/diagrams.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Coursechart course={course} components={{ PodAnatomy, PodLifecycle }} storageKey="coursechart-site:progress" />
  </StrictMode>,
)

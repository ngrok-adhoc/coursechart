import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Coursechart } from 'coursechart'
import 'coursechart/styles.css'
import course from 'virtual:coursechart/course'
import { PodDiagram } from './components/PodDiagram'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Coursechart course={course} components={{ PodDiagram }} storageKey="coursechart-site:progress" />
  </StrictMode>,
)

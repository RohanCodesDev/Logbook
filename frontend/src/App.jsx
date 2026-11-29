import { Suspense, lazy } from 'react'
import { Routes, Route } from 'react-router-dom'
import AppLayout from './components/layout/AppLayout'

const Dashboard        = lazy(() => import('./pages/Dashboard'))
const Projects         = lazy(() => import('./pages/Projects'))
const ProjectWorkspace = lazy(() => import('./pages/ProjectWorkspace'))
const CrewDirectory    = lazy(() => import('./pages/CrewDirectory'))
const Agreements       = lazy(() => import('./pages/Agreements'))
const AgreementDetail  = lazy(() => import('./pages/AgreementDetail'))
const Reports          = lazy(() => import('./pages/Reports'))
const Settings         = lazy(() => import('./pages/Settings'))
const NotFound         = lazy(() => import('./pages/NotFound'))

function RouteFallback() {
  return (
    <div className="flex items-center justify-center min-h-[50vh]">
      <div className="flex items-center gap-2.5 text-sm font-medium text-zinc-500">
        <span className="w-4 h-4 rounded-full border-2 border-amber-500 border-t-transparent animate-spin" />
        <span>Loading view...</span>
      </div>
    </div>
  )
}

function App() {
  return (
    <AppLayout>
      <Suspense fallback={<RouteFallback />}>
        <Routes>
          <Route path="/"               element={<Dashboard />} />
          <Route path="/projects"       element={<Projects />} />
          <Route path="/projects/:id"   element={<ProjectWorkspace />} />
          <Route path="/crew"           element={<CrewDirectory />} />
          <Route path="/agreements"     element={<Agreements />} />
          <Route path="/agreements/:id" element={<AgreementDetail />} />
          <Route path="/reports"        element={<Reports />} />
          <Route path="/settings"       element={<Settings />} />
          <Route path="*"               element={<NotFound />} />
        </Routes>
      </Suspense>
    </AppLayout>
  )
}

export default App

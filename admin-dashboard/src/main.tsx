import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { StartupSplash } from './components/motion/StartupSplash'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
    <StartupSplash />
  </StrictMode>,
)

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// Fonts first: the @font-face rules must be registered before any rule that
// uses the families, or the first paint falls back to system-ui.
import './ui/styles/fonts.css'
import './ui/styles/tokens.css'
import { App } from './App'

const root = document.getElementById('root')
if (!root) throw new Error('#root missing from index.html')

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

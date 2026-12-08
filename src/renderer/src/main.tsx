import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import './styles.css'
import './chrome.css'
import './features.css'
import './search.css'
import './hub.css'
import './apps.css'
import './runnit.css'
import './smartbox.css'
import './polish.css'
import './prism-ai.css'
import './calendar.css'
import './pdf.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
)

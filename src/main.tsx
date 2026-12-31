import { createRoot } from 'react-dom/client'
import { watchForUpdates } from './services/updates'
import { App } from './ui/App'
import './ui/styles.css'

watchForUpdates()
createRoot(document.getElementById('root')!).render(<App />)

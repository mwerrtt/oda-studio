import '@fontsource/barlow/latin-ext-400.css'
import '@fontsource/barlow/latin-400.css'
import '@fontsource/barlow/latin-ext-500.css'
import '@fontsource/barlow/latin-500.css'
import '@fontsource/barlow/latin-ext-600.css'
import '@fontsource/barlow/latin-600.css'
import '@fontsource/barlow-semi-condensed/latin-ext-500.css'
import '@fontsource/barlow-semi-condensed/latin-500.css'
import '@fontsource/barlow-semi-condensed/latin-600.css'
import './ui/style.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import { App, Boundary } from './ui/App'

createRoot(document.getElementById('root')!).render(<StrictMode><Boundary><App /></Boundary></StrictMode>)
const update = registerSW({
  onNeedRefresh() {
    const b = document.createElement('div'); b.className = 'update'; b.setAttribute('role', 'status'); b.append('Yeni sürüm hazır.')
    const go = document.createElement('button'); go.className = 'btn small primary'; go.textContent = 'Yenile'; go.onclick = () => void update(true)
    const no = document.createElement('button'); no.className = 'btn small'; no.textContent = 'Sonra'; no.onclick = () => b.remove()
    b.append(go, no); document.body.append(b)
  },
})

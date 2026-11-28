import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import NewTabApp from './NewTabApp'
import './styles.css'

document.documentElement.dataset.view = 'newtab'
document.title = '新标签页 - LinkDeck'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <NewTabApp />
  </StrictMode>,
)

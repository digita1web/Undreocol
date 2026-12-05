import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './app/modoLiviano' // antes de pintar: apaga animaciones en equipos con poca memoria
import './index.css'
import App from './App.tsx'
import './app/pwa/instalarApp' // captura el aviso de «Instalar app» lo antes posible
import './app/pwa/actualizarApp' // avisa cuando hay una versión nueva de la app

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

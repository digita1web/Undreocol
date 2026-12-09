/// <reference types="vite-plugin-pwa/client" />
import { registerSW } from 'virtual:pwa-register'
import { esApp } from '../native/servidor'

/**
 * Mantiene la app al día: busca una versión nueva al abrir, al volver a la pestaña
 * y cada 30 minutos. Cuando la hay, muestra un aviso y recarga solo si el usuario
 * lo pide, así nunca se pierde lo que esté escribiendo. (Lo que el lector deja
 * en la cola sin señal está en IndexedDB y sobrevive a la recarga.)
 */
const CHECK_EVERY_MS = 30 * 60 * 1000

function showBanner(apply: () => void) {
  if (document.getElementById('undreocol-update-banner')) return
  const banner = document.createElement('div')
  banner.id = 'undreocol-update-banner'
  banner.setAttribute('role', 'status')
  banner.style.cssText = 'position:fixed;left:12px;right:12px;bottom:12px;z-index:100000;max-width:460px;margin:0 auto;display:flex;gap:12px;align-items:center;justify-content:space-between;padding:12px 14px;border-radius:12px;background:#064e3b;color:#fff;font:600 14px Outfit,system-ui,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.25)'
  const text = document.createElement('span')
  text.textContent = 'Hay una versión nueva de UndreoCol.'
  const button = document.createElement('button')
  button.type = 'button'
  button.textContent = 'Actualizar'
  button.style.cssText = 'border:0;border-radius:8px;padding:8px 14px;background:#fff;color:#064e3b;font:700 14px inherit;cursor:pointer'
  button.onclick = () => { button.disabled = true; button.textContent = 'Actualizando…'; apply() }
  banner.append(text, button)
  document.body.appendChild(banner)
}

// Dentro del APK la app va empaquetada (no hay service worker ni «versión nueva» en línea).
if ('serviceWorker' in navigator && !esApp()) {
  let registration: ServiceWorkerRegistration | undefined
  const updateSW = registerSW({
    immediate: true,
    onNeedRefresh() { showBanner(() => void updateSW(true)) },
    onRegisteredSW(_url, current) { registration = current },
  })
  const check = () => { if (navigator.onLine) void registration?.update().catch(() => undefined) }
  window.setInterval(check, CHECK_EVERY_MS)
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check() })
}

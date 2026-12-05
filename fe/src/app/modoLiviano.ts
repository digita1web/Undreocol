/**
 * Modo liviano para PC y celulares con poca memoria o procesador lento.
 *
 * Medido con Lighthouse (procesador 4× más lento): las animaciones de entrada con
 * desenfoque y los paneles de vidrio (backdrop-filter) bloqueaban el navegador varios
 * segundos. En este modo se apagan animaciones, transiciones y desenfoques; todo sigue
 * igual de visible y usable. Se enciende solo si el equipo informa 4 GB de memoria o
 * menos, 2 núcleos o menos, o si Windows pide reducir animaciones.
 *
 * Forzarlo para probar: localStorage 'undreocol.modoLiviano' = '1' (encendido) o '0' (apagado).
 */
const CLAVE = 'undreocol.modoLiviano'

export function debeUsarModoLiviano(): boolean {
  try {
    const forzado = window.localStorage.getItem(CLAVE)
    if (forzado === '1') return true
    if (forzado === '0') return false
  } catch { /* sin almacenamiento: se decide por el equipo */ }
  const memoria = (navigator as Navigator & { deviceMemory?: number }).deviceMemory
  const nucleos = navigator.hardwareConcurrency
  const pideMenosMovimiento = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  return (typeof memoria === 'number' && memoria <= 4) || (typeof nucleos === 'number' && nucleos > 0 && nucleos <= 2) || pideMenosMovimiento
}

if (debeUsarModoLiviano()) document.documentElement.classList.add('modo-liviano')

import { useEffect, useState } from 'react'

/**
 * «Instalar app» (PWA): Chrome avisa con `beforeinstallprompt` que la app se puede
 * instalar, muchas veces antes de que se dibuje la pantalla. Se captura apenas
 * carga este módulo (importado en main.tsx) y el botón lo usa después.
 */
type AvisoInstalacion = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }

let aviso: AvisoInstalacion | null = null
const oyentes = new Set<() => void>()
const avisar = () => oyentes.forEach((fn) => fn())

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (evento) => {
    evento.preventDefault()          // se muestra nuestro botón en vez del aviso de Chrome
    aviso = evento as AvisoInstalacion
    avisar()
  })
  window.addEventListener('appinstalled', () => { aviso = null; avisar() })
}

/** Devuelve si se puede instalar y la función que abre el aviso de instalación. */
export function useInstalarApp() {
  const [, refrescar] = useState(0)
  useEffect(() => {
    const fn = () => refrescar((n) => n + 1)
    oyentes.add(fn)
    return () => { oyentes.delete(fn) }
  }, [])
  const instalada = typeof window !== 'undefined' && window.matchMedia?.('(display-mode: standalone)').matches
  return {
    puedeInstalar: Boolean(aviso) && !instalada,
    instalar: async () => {
      if (!aviso) return
      await aviso.prompt()
      await aviso.userChoice
      aviso = null
      avisar()
    },
  }
}

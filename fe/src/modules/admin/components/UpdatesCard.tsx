import { useEffect, useState } from 'react'
import { Icon } from '../../../components/Icon'
import { applyUpdate, getUpdates, searchUpdates, setAutomaticUpdates, type UpdateStatus } from '../services/updateApi'

function fechaHora(iso: string | null | undefined) {
  if (!iso) return ''
  const fecha = new Date(iso)
  return Number.isNaN(fecha.getTime()) ? '' : fecha.toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' })
}

function megas(bytes: number) {
  return bytes > 0 ? `${Math.max(1, Math.round(bytes / 1048576))} MB` : ''
}

/**
 * Ajustes → Actualizaciones. «Actualizar ahora» lo deja pedido y la tarea de Windows lo
 * hace en los próximos minutos (copia de seguridad antes y vuelta atrás sola si falla).
 */
export function UpdatesCard({ notify }: { notify: (message: string) => void }) {
  const [status, setStatus] = useState<UpdateStatus | null>(null)
  const [error, setError] = useState('')
  const [isBusy, setIsBusy] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    const load = () => { void getUpdates(controller.signal).then(setStatus).catch(() => undefined) }
    load()
    // Mientras está pedida o en curso, se consulta cada 20 s para mostrar el resultado.
    const timer = window.setInterval(() => { if (status?.solicitada || status?.en_curso) load() }, 20000)
    return () => { controller.abort(); window.clearInterval(timer) }
  }, [status?.solicitada, status?.en_curso])

  async function run(action: () => Promise<UpdateStatus>, okMessage?: (s: UpdateStatus) => string) {
    setIsBusy(true)
    setError('')
    try {
      const nuevo = await action()
      setStatus(nuevo)
      if (okMessage) notify(okMessage(nuevo))
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : 'No se pudo completar.')
    } finally {
      setIsBusy(false)
    }
  }

  function confirmApply() {
    if (!window.confirm('Se hará una copia de seguridad y luego se instalará la versión nueva. El sistema queda sin servicio unos minutos: avise a los lectores que no envíen lecturas mientras tanto. ¿Continuar?')) return
    void run(applyUpdate, () => 'Actualización pedida: empezará en los próximos minutos.')
  }

  const pendiente = Boolean(status?.solicitada || status?.en_curso)

  return (
    <article className="panel setting-card" data-testid="updates-card">
      <span className="stat-icon"><Icon name="download" /></span>
      <h3>Actualizaciones</h3>
      {!status ? <p className="setting-card-note">Consultando...</p> : !status.activas ? (
        <p className="setting-card-note">Las actualizaciones automáticas están desactivadas en este PC.</p>
      ) : (
        <>
          <p className="setting-card-note">Versión instalada: <strong>{status.instalada}</strong></p>
          {status.disponible ? (
            <div className="update-available">
              <p><strong>Hay una versión nueva: {status.disponible.version}</strong>{status.disponible.tamano ? ` · ${megas(status.disponible.tamano)}` : ''}</p>
              {status.disponible.notas && <p className="setting-card-note">{status.disponible.notas}</p>}
            </div>
          ) : (
            <p className="setting-card-note">Está al día.{status.revisado ? ` Revisado: ${fechaHora(status.revisado)}.` : ''}</p>
          )}
          {pendiente && <p className="update-progress">{status.en_curso ? 'Actualizando: se está haciendo la copia de seguridad e instalando. El sistema puede quedar sin servicio unos minutos.' : 'Pedida: empezará en los próximos minutos.'}</p>}
          {status.resultado && !pendiente && (
            <p className={status.resultado.estado === 'ok' ? 'setting-card-note' : 'error-panel'}>
              Última actualización ({fechaHora(status.resultado.fecha)}): {status.resultado.mensaje}
            </p>
          )}
          {status.error && <p className="setting-card-note">Aviso: {status.error}</p>}
          {error && <p className="error-panel">{error}</p>}
          <div className="update-actions">
            {status.disponible && !pendiente && (
              <button className="primary small" disabled={isBusy} onClick={confirmApply} type="button">Actualizar ahora</button>
            )}
            <button className="ghost small" disabled={isBusy || pendiente} onClick={() => void run(searchUpdates)} type="button">{isBusy ? 'Buscando...' : 'Buscar ahora'}</button>
          </div>
          <label className="update-auto">
            <input checked={status.automatica} disabled={isBusy} onChange={(event) => void run(() => setAutomaticUpdates(event.target.checked), (s) => s.automatica ? `Se actualizará sola de noche (${s.ventana}) si el PC está encendido.` : 'Actualización automática desactivada.')} type="checkbox" />
            Actualizar sola de noche ({status.ventana}), con el PC encendido
          </label>
        </>
      )}
    </article>
  )
}

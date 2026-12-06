import { useEffect, useRef, useState } from 'react'
import { Icon } from '../../../components/Icon'
import { applyUpdate, downloadUpdateStep, getUpdates, searchUpdates, setAutomaticUpdates, type UpdateStatus } from '../services/updateApi'

function fechaHora(iso: string | null | undefined) {
  if (!iso) return ''
  const fecha = new Date(iso)
  return Number.isNaN(fecha.getTime()) ? '' : fecha.toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' })
}

function megas(bytes: number) {
  return bytes > 0 ? `${(bytes / 1048576).toFixed(bytes < 10 * 1048576 ? 1 : 0)} MB` : '0 MB'
}

function duracion(segundos: number) {
  if (!Number.isFinite(segundos) || segundos <= 0) return ''
  if (segundos < 60) return `${Math.ceil(segundos)} s`
  return `${Math.ceil(segundos / 60)} min`
}

type Fase = 'reposo' | 'descargando' | 'confirmar' | 'instalando'

/**
 * Ajustes → Actualizaciones, todo dentro del sistema:
 *  1. «Descargar versión nueva»: baja el paquete por pedazos con barra de avance (sigue donde
 *     iba si se corta) y comprueba la firma y la huella.
 *  2. «Instalar ahora»: arranca la instalación al momento (copia de seguridad antes y vuelta
 *     atrás sola si falla) y muestra cada etapa hasta «Listo».
 */
export function UpdatesCard({ notify }: { notify: (message: string) => void }) {
  const [status, setStatus] = useState<UpdateStatus | null>(null)
  const [error, setError] = useState('')
  const [isBusy, setIsBusy] = useState(false)
  const [fase, setFase] = useState<Fase>('reposo')
  const [velocidad, setVelocidad] = useState(0)
  const [servidorReiniciando, setServidorReiniciando] = useState(false)
  const [pedidaEn, setPedidaEn] = useState<number | null>(null)
  const detener = useRef(false)

  useEffect(() => {
    const controller = new AbortController()
    void getUpdates(controller.signal).then((s) => {
      setStatus(s)
      if (s.solicitada || s.en_curso) setFase('instalando')
    }).catch(() => undefined)
    return () => { controller.abort(); detener.current = true }
  }, [])

  // Durante la instalación: consulta cada 4 s. Mientras el servidor se reinicia no responde:
  // eso es normal y se muestra como una etapa más.
  useEffect(() => {
    if (fase !== 'instalando') return
    const timer = window.setInterval(() => {
      void getUpdates().then((s) => {
        setServidorReiniciando(false)
        setStatus(s)
        const terminada = s.resultado && (!pedidaEn || new Date(s.resultado.fecha).getTime() >= pedidaEn - 60_000) && !s.solicitada && !s.en_curso
        if (terminada) setFase('reposo')
      }).catch(() => setServidorReiniciando(true))
    }, 4000)
    return () => window.clearInterval(timer)
  }, [fase, pedidaEn])

  async function run(action: () => Promise<UpdateStatus>, okMessage?: (s: UpdateStatus) => string) {
    setIsBusy(true)
    setError('')
    try {
      const nuevo = await action()
      setStatus(nuevo)
      const mensaje = okMessage?.(nuevo)
      if (mensaje) notify(mensaje)
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : 'No se pudo completar.')
    } finally {
      setIsBusy(false)
    }
  }

  async function descargar() {
    setError('')
    setFase('descargando')
    detener.current = false
    let inicio = performance.now()
    let bytesInicio = status?.descarga?.descargados ?? 0
    try {
      for (;;) {
        const nuevo = await downloadUpdateStep()
        if (detener.current) return
        setStatus(nuevo)
        const hechos = nuevo.descarga?.descargados ?? 0
        const segundos = (performance.now() - inicio) / 1000
        if (segundos > 0.5) setVelocidad((hechos - bytesInicio) / segundos)
        if (segundos > 8) { inicio = performance.now(); bytesInicio = hechos }   // velocidad reciente
        if (!nuevo.descarga || nuevo.descarga.lista) break
      }
      setFase('reposo')
      notify('Versión nueva descargada y verificada. Ya se puede instalar.')
    } catch (downloadError) {
      setFase('reposo')
      setError(downloadError instanceof Error ? downloadError.message : 'Se cortó la descarga. Pulse «Continuar descarga».')
    }
  }

  async function instalar() {
    setError('')
    setIsBusy(true)
    try {
      const nuevo = await applyUpdate()
      setStatus(nuevo)
      setPedidaEn(Date.now())
      setFase('instalando')
    } catch (applyError) {
      setFase('reposo')
      setError(applyError instanceof Error ? applyError.message : 'No se pudo iniciar la instalación.')
    } finally {
      setIsBusy(false)
    }
  }

  const descarga = status?.descarga
  const porcentaje = descarga && descarga.total > 0 ? Math.min(100, Math.floor((descarga.descargados / descarga.total) * 100)) : 0
  const restante = descarga && velocidad > 0 ? (descarga.total - descarga.descargados) / velocidad : 0
  const instalando = fase === 'instalando'
  const resultadoReciente = status?.resultado && !instalando && (!pedidaEn || new Date(status.resultado.fecha).getTime() >= pedidaEn - 60_000)

  return (
    <article className="panel setting-card" data-testid="updates-card">
      <span className="stat-icon"><Icon name="download" /></span>
      <h3>Actualizaciones</h3>
      {!status ? <p className="setting-card-note">Consultando...</p> : !status.activas ? (
        <p className="setting-card-note">Las actualizaciones automáticas están desactivadas en este PC.</p>
      ) : (
        <>
          <p className="setting-card-note" data-testid="updates-versions">
            Versión instalada: <strong>{status.instalada}</strong>
            {status.ultima && <> · Última publicada: <strong>{status.ultima.version}</strong></>}
          </p>

          {status.disponible && !instalando ? (
            <div className="update-available">
              <p><strong>Hay una versión nueva: {status.disponible.version}</strong>{status.disponible.tamano ? ` · ${megas(status.disponible.tamano)}` : ''}</p>
              {status.disponible.notas && <p className="setting-card-note">{status.disponible.notas}</p>}

              {descarga && (descarga.descargados > 0 || fase === 'descargando') && (
                <div className="update-progress-box" role="status">
                  <div aria-label="Avance de la descarga" aria-valuemax={100} aria-valuemin={0} aria-valuenow={porcentaje} className="update-bar" role="progressbar">
                    <span style={{ width: `${descarga.lista ? 100 : porcentaje}%` }} />
                  </div>
                  <p className="setting-card-note">
                    {descarga.lista
                      ? <><Icon name="check" /> Descargada y verificada (firma y huella correctas). Lista para instalar.</>
                      : `${porcentaje} % · ${megas(descarga.descargados)} de ${megas(descarga.total)}${fase === 'descargando' && velocidad > 0 ? ` · ${megas(velocidad)}/s · faltan ${duracion(restante)}` : ''}`}
                  </p>
                </div>
              )}

              {fase === 'confirmar' && (
                <div className="update-confirm" role="alertdialog" aria-label="Confirmar instalación">
                  <p><strong>¿Instalar la versión {status.disponible.version} ahora?</strong></p>
                  <p className="setting-card-note">Primero se hace una copia de seguridad. El sistema queda sin servicio unos minutos: avise a los lectores que no envíen lecturas mientras tanto (lo que tengan en el celular se envía después). Si algo falla, vuelve solo a la versión actual.</p>
                  <div className="update-actions">
                    <button className="primary small" disabled={isBusy} onClick={() => void instalar()} type="button">{isBusy ? 'Iniciando...' : 'Sí, instalar ahora'}</button>
                    <button className="ghost small" disabled={isBusy} onClick={() => setFase('reposo')} type="button">Cancelar</button>
                  </div>
                </div>
              )}
            </div>
          ) : !instalando && !status.error && (
            <p className="update-uptodate" data-testid="updates-uptodate"><Icon name="check" /> Tiene la versión más reciente.{status.revisado ? ` Revisado: ${fechaHora(status.revisado)}.` : ''}</p>
          )}

          {instalando && (
            <div className="update-install-steps" role="status">
              <p><strong>Instalando la versión {status.disponible?.version ?? 'nueva'}…</strong> No apague el PC.</p>
              <ol>
                <li className="hecho">Instalación pedida</li>
                <li className={status.en_curso || servidorReiniciando ? 'hecho' : 'activo'}>{status.iniciada || status.en_curso || servidorReiniciando ? 'Comenzó la instalación' : 'Esperando a que Windows la empiece (máximo 10 minutos)'}</li>
                <li className={servidorReiniciando ? 'activo' : status.en_curso ? 'activo' : ''}>Copia de seguridad, programa nuevo y comprobación de los datos{servidorReiniciando ? ' (el sistema se está reiniciando: es normal que no responda unos minutos)' : ''}</li>
                <li>Listo</li>
              </ol>
            </div>
          )}

          {resultadoReciente && status.resultado && (
            <div className={status.resultado.estado === 'ok' ? 'update-done' : 'error-panel'}>
              <p>{status.resultado.estado === 'ok' ? '¡Listo! ' : ''}{status.resultado.mensaje} <small>({fechaHora(status.resultado.fecha)})</small></p>
              {status.resultado.estado === 'ok' && pedidaEn && (
                <button className="primary small" onClick={() => window.location.reload()} type="button">Recargar para usar la versión nueva</button>
              )}
            </div>
          )}
          {status.error && !instalando && (
            <div className="error-panel" data-testid="updates-error" role="alert">
              <p><strong>No se pudo revisar si hay una versión nueva.</strong> {status.error}</p>
              <p className="setting-card-note">Revise que este PC tenga internet y pulse «Buscar ahora». Sus datos no se afectan.</p>
            </div>
          )}
          {error && <p className="error-panel" role="alert">{error}</p>}

          {!instalando && (
            <div className="update-actions">
              {status.disponible && descarga && !descarga.lista && fase !== 'confirmar' && (
                <button className="primary small" disabled={isBusy || fase === 'descargando'} onClick={() => void descargar()} type="button">
                  <Icon name="download" />
                  {fase === 'descargando' ? `Descargando… ${porcentaje} %` : descarga.descargados > 0 ? 'Continuar descarga' : `Descargar versión nueva${status.disponible.tamano ? ` (${megas(status.disponible.tamano)})` : ''}`}
                </button>
              )}
              {status.disponible && descarga?.lista && fase === 'reposo' && (
                <button className="primary small" disabled={isBusy} onClick={() => setFase('confirmar')} type="button">Instalar ahora</button>
              )}
              <button className="ghost small" disabled={isBusy || fase === 'descargando'} onClick={() => void run(searchUpdates, (s) => s.error ? '' : s.disponible ? `Hay una versión nueva: ${s.disponible.version}. Pulse «Descargar versión nueva».` : `Ya tiene la versión más reciente${s.ultima ? ` (${s.ultima.version})` : ''}.`)} type="button">{isBusy && fase === 'reposo' ? 'Buscando...' : 'Buscar ahora'}</button>
            </div>
          )}
          <label className="update-auto">
            <input checked={status.automatica} disabled={isBusy} onChange={(event) => void run(() => setAutomaticUpdates(event.target.checked), (s) => s.automatica ? `Se actualizará sola de noche (${s.ventana}) si el PC está encendido.` : 'Actualización automática de noche desactivada.')} type="checkbox" />
            Actualizar sola de noche ({status.ventana}), con el PC encendido
          </label>
        </>
      )}
    </article>
  )
}

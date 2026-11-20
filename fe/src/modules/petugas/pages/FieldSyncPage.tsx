import { useCallback, useEffect, useState } from 'react'
import { PageHeader } from '../../../components/PageHeader'
import { TableCard } from '../../../components/TableCard'
import { discardReading, listQueue, QUEUE_CHANGED_EVENT, retryReading } from '../../../app/offline/syncEngine'
import { useSyncStatus } from '../../../app/offline/useSyncStatus'
import type { QueuedReading } from '../../../app/offline/offlineDb'
import { routeSavedAt } from '../../../app/services/fieldRepository'
import { formatDateTime, formatMonthYear } from '../../../utils/locale'

const STATUS_TEXT: Record<QueuedReading['status'], string> = {
  conflict: 'En revisión',
  pending: 'Por enviar',
  rejected: 'Rechazada',
}

/** Readings stored on this phone that the server has not confirmed yet. */
export function FieldSyncPage({ notify }: { notify: (message: string) => void }) {
  const sync = useSyncStatus()
  const [queue, setQueue] = useState<QueuedReading[]>([])
  const [savedAt, setSavedAt] = useState<string | null>(null)

  const reload = useCallback(() => {
    void listQueue().then(setQueue).catch(() => setQueue([]))
    void routeSavedAt().then(setSavedAt).catch(() => setSavedAt(null))
  }, [])

  useEffect(() => {
    reload()
    window.addEventListener(QUEUE_CHANGED_EVENT, reload)
    return () => window.removeEventListener(QUEUE_CHANGED_EVENT, reload)
  }, [reload])

  async function syncAll() {
    const summary = await sync.syncNow()
    if (!summary) return notify('No se pudo sincronizar.')
    if (summary.offline) return notify('Sin conexión. Las lecturas siguen guardadas en el celular.')
    notify(`Enviadas: ${summary.synced}. En revisión: ${summary.conflicts}. Rechazadas: ${summary.rejected}.`)
  }

  async function correct(item: QueuedReading) {
    const value = window.prompt(`Lectura correcta para ${item.customerName} (m³):`, String(item.currentMeter))
    if (value === null) return
    const number = Number(value)
    if (!Number.isInteger(number) || number < 0) return notify('Escriba un número entero válido.')
    await retryReading(item.clientUuid, number)
    void syncAll()
  }

  async function remove(item: QueuedReading) {
    const warning = item.status === 'conflict'
      ? 'La administración ya recibió esta lectura para revisarla. ¿Quitarla de este celular?'
      : `¿Descartar la lectura de ${item.customerName}? No se enviará.`
    if (!window.confirm(warning)) return
    await discardReading(item.clientUuid)
  }

  const pending = queue.filter((item) => item.status === 'pending').length

  return (
    <>
      <PageHeader
        action={<button className="primary" disabled={sync.isSyncing || pending === 0} onClick={() => void syncAll()} type="button">{sync.isSyncing ? 'Sincronizando...' : 'Sincronizar ahora'}</button>}
        subtitle="Lecturas guardadas en este celular. Se envían solas cuando hay conexión (por ejemplo, el Wi-Fi de la oficina)."
        title="Sincronización"
      />
      <section className="panel">
        <p><strong>Conexión:</strong> {sync.isOnline ? 'Con conexión' : 'Sin conexión — puede seguir registrando lecturas'}</p>
        <p><strong>Ruta descargada:</strong> {savedAt ? formatDateTime(savedAt) : 'Todavía no; conéctese una vez para descargarla'}</p>
        {sync.lastSyncAt && <p><strong>Última sincronización:</strong> {formatDateTime(sync.lastSyncAt)}</p>}
      </section>
      <TableCard footer={`${queue.length} lecturas en el celular`} title="Lecturas por sincronizar">
        <thead><tr><th>Suscriptor</th><th>Periodo</th><th>Lectura</th><th>Tomada</th><th>Estado</th><th>Detalle</th><th>Acciones</th></tr></thead>
        <tbody>
          {queue.length === 0 && <tr><td colSpan={7}>No hay lecturas pendientes: todo está en el servidor.</td></tr>}
          {queue.map((item) => (
            <tr key={item.clientUuid}>
              <td>{item.customerName}</td>
              <td>{formatMonthYear(item.periodYear, item.periodMonth)}</td>
              <td><strong>{item.currentMeter} m³</strong></td>
              <td>{formatDateTime(item.recordedAt)}</td>
              <td>{STATUS_TEXT[item.status]}</td>
              <td>
                {item.message ?? (item.status === 'pending' ? 'Se enviará al tener conexión.' : '')}
                {item.existing && <><br /><small className="muted">Registrada en el servidor: {item.existing.currentMeter} m³</small></>}
              </td>
              <td className="action-cell-center">
                {item.status === 'rejected' && <button className="primary small" onClick={() => void correct(item)} type="button">Corregir y enviar</button>}
                {item.status !== 'pending' && <button className="ghost small" onClick={() => void remove(item)} type="button">Quitar</button>}
              </td>
            </tr>
          ))}
        </tbody>
      </TableCard>
    </>
  )
}

import { useEffect, useEffectEvent, useState } from 'react'
import { PageHeader } from '../../../components/PageHeader'
import { TableCard } from '../../../components/TableCard'
import { formatDate, formatDateTime, formatPeriod } from '../../../utils/locale'
import { listMeterConflicts, openMeterPhoto, resolveMeterConflict, type MeterConflict } from '../services/conflictsApi'

const STATUS_TEXT: Record<MeterConflict['status'], string> = { accepted: 'Se aplicó la del celular', discarded: 'Se conservó la registrada', open: 'Pendiente' }

/**
 * Readings synchronised from a phone for a customer and month that already
 * had a reading. Nothing was overwritten: the admin decides.
 */
export function MeterConflictsPage({ notify }: { notify: (message: string) => void }) {
  const [status, setStatus] = useState<'open' | 'all'>('open')
  const [conflicts, setConflicts] = useState<MeterConflict[]>([])
  const [reloadKey, setReloadKey] = useState(0)
  const notifyEvent = useEffectEvent(notify)

  useEffect(() => {
    const controller = new AbortController()
    void listMeterConflicts(status, controller.signal).then(setConflicts).catch((error: unknown) => {
      if (error instanceof DOMException && error.name === 'AbortError') return
      notifyEvent(error instanceof Error ? error.message : 'No se pudieron cargar los conflictos.')
    })
    return () => controller.abort()
  }, [status, reloadKey])

  async function resolve(conflict: MeterConflict, action: 'accept' | 'discard') {
    const question = action === 'accept'
      ? `¿Aplicar la lectura del celular (${conflict.phone.currentMeter} m³) a ${conflict.customerName}? La factura se recalcula y el recibo debe reimprimirse.`
      : `¿Conservar la lectura registrada (${conflict.existing?.currentMeter ?? '-'} m³) y descartar la del celular?`
    const note = window.prompt(`${question}\n\nNota (opcional):`, '')
    if (note === null) return
    try {
      await resolveMeterConflict(conflict.id, action, note.trim())
      notify(action === 'accept' ? 'Se aplicó la lectura del celular.' : 'Se conservó la lectura registrada.')
      setReloadKey((key) => key + 1)
    } catch (error) {
      notify(error instanceof Error ? error.message : 'No se pudo resolver el conflicto.')
    }
  }

  function showPhoto(kind: 'conflict' | 'reading', id: number) {
    void openMeterPhoto(kind, id).catch((error: unknown) => notify(error instanceof Error ? error.message : 'No se pudo abrir la foto.'))
  }

  return (
    <>
      <PageHeader
        subtitle="Lecturas que llegaron desde un celular para un suscriptor y mes que ya tenían lectura. Nada se sobrescribió: usted decide."
        title="Conflictos de lecturas"
      />
      <section className="panel filter-bar">
        <label>
          Mostrar
          <select className="input-select compact-select" onChange={(event) => setStatus(event.target.value as 'open' | 'all')} value={status}>
            <option value="open">Pendientes</option>
            <option value="all">Todos</option>
          </select>
        </label>
      </section>
      <TableCard footer={`${conflicts.length} conflictos`} title="Conflictos">
        <thead><tr><th>Suscriptor</th><th>Periodo</th><th>Registrada en el sistema</th><th>Del celular</th><th>Lector</th><th>Estado</th><th>Acciones</th></tr></thead>
        <tbody>
          {conflicts.length === 0 && <tr><td colSpan={7}>No hay conflictos {status === 'open' ? 'pendientes' : ''}.</td></tr>}
          {conflicts.map((conflict) => (
            <tr key={conflict.id}>
              <td>{conflict.customerCode} — {conflict.customerName}</td>
              <td>{formatPeriod(conflict.period)}</td>
              <td>{conflict.existing ? <><strong>{conflict.existing.currentMeter} m³</strong><br /><small className="muted">{formatDate(conflict.existing.recordedAt)}{conflict.existing.billPaid ? ' · factura pagada' : ''}</small>{conflict.existingHasPhoto && conflict.existingReadingId && <><br /><button className="link" onClick={() => showPhoto('reading', conflict.existingReadingId!)} type="button">Ver foto</button></>}</> : '-'}</td>
              <td><strong>{conflict.phone.currentMeter} m³</strong><br /><small className="muted">{formatDateTime(conflict.phone.recordedAt)}{conflict.ocrValue !== null ? ` · OCR sugirió ${conflict.ocrValue}` : ''}</small>{conflict.hasPhoto ? <><br /><button className="link" onClick={() => showPhoto('conflict', conflict.id)} type="button">Ver foto</button></> : <><br /><small className="muted">Foto pendiente</small></>}</td>
              <td>{conflict.officerName}</td>
              <td>{STATUS_TEXT[conflict.status]}{conflict.resolutionNote ? <><br /><small className="muted">{conflict.resolutionNote}</small></> : null}</td>
              <td className="action-cell-center">
                {conflict.status === 'open' && (
                  <>
                    <button className="primary small" disabled={conflict.existing?.billPaid} onClick={() => void resolve(conflict, 'accept')} title={conflict.existing?.billPaid ? 'La factura está pagada: anule el pago primero' : undefined} type="button">Usar la del celular</button>
                    <button className="ghost small" onClick={() => void resolve(conflict, 'discard')} type="button">Conservar registrada</button>
                  </>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </TableCard>
    </>
  )
}

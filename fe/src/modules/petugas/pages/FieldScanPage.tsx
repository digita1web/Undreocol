import { useMemo, useRef, useState } from 'react'
import { discardRegistration, enqueueAssignment, enqueueRegistration, listRegistrations, syncNow } from '../../../app/offline/syncEngine'
import type { ConsentMethod } from '../../../app/offline/offlineDb'
import { formatSerial } from '../../../app/ocr/meterSerial'
import { Icon } from '../../../components/Icon'
import type { SetPage } from '../../../types'
import { normalizeColombianPhone } from '../../../utils/locale'
import { SerialPhotoCapture } from '../components/SerialPhotoCapture'
import { SignaturePad, type SignaturePadHandle } from '../components/SignaturePad'
import { CONSENT_TEXT_VERSION, consentText } from '../data/consentText'
import type { FieldCustomer, FieldProfile } from '../data/petugasData'

type Props = {
  activePeriod?: string
  customers: FieldCustomer[]
  /** Mientras la ruta no está cargada no se busca: diría «no registrado» a un medidor que sí existe. */
  isLoading?: boolean
  notify: (message: string) => void
  onCustomersChanged: (updated: FieldCustomer[]) => void
  onSelectCustomer: (customerId: string) => void
  organizationName?: string
  profile: FieldProfile
  setPage: SetPage
}

type Paso = 'serie' | 'encontrado' | 'nuevo' | 'asignar' | 'registro'
const soloDigitos = (v: string) => v.replace(/\D+/g, '')

/**
 * «Escanear medidor»: foto + serie (leída o escrita). Si la serie está en la ruta, abre la
 * lectura de ese suscriptor; si no, se asigna a un suscriptor existente o se registra uno nuevo
 * (cédula, celular WhatsApp, manzana, lote, autorización con firma y primera lectura).
 * Todo queda primero en el celular y se envía solo al volver la señal.
 */
export function FieldScanPage({ activePeriod, customers, isLoading = false, notify, onCustomersChanged, onSelectCustomer, organizationName, profile, setPage }: Props) {
  const [paso, setPaso] = useState<Paso>('serie')
  const [serie, setSerie] = useState('')
  const [fecha, setFecha] = useState('')
  const [foto, setFoto] = useState<Blob | null>(null)
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [buscar, setBuscar] = useState('')
  const [reemplazar, setReemplazar] = useState<FieldCustomer | null>(null)
  const [form, setForm] = useState({ documento: '', email: '', lectura: '', lote: '', metodo: 'signature' as ConsentMethod, nombre: '', rtId: '', telefono: '', testigo: '', acepta: false })
  const [tinta, setTinta] = useState(false)
  const firmaRef = useRef<SignaturePadHandle>(null)
  const serieLimpia = soloDigitos(serie)
  const encontrado = useMemo(() => customers.find((c) => c.meterSerial && soloDigitos(c.meterSerial) === serieLimpia) ?? null, [customers, serieLimpia])
  const candidatos = useMemo(() => {
    const q = buscar.trim().toLowerCase()
    return customers.filter((c) => !q || `${c.name} ${c.id} ${c.address}`.toLowerCase().includes(q))
      .sort((a, b) => Number(Boolean(a.meterSerial)) - Number(Boolean(b.meterSerial))).slice(0, 30)
  }, [buscar, customers])
  const manzanas = profile.regions ?? []
  // Si la serie no existe pero hay una que difiere en UN dígito, se pregunta antes de registrar:
  // la lectura automática o el dedo pudieron confundir un número.
  const parecidos = useMemo(() => encontrado ? [] : customers.filter((c) => {
    const otra = soloDigitos(c.meterSerial ?? '')
    if (otra.length !== serieLimpia.length || otra.length === 0) return false
    let distintos = 0
    for (let i = 0; i < otra.length; i++) if (otra[i] !== serieLimpia[i]) distintos++
    return distintos === 1
  }), [customers, encontrado, serieLimpia])

  function buscarSerie() {
    setError('')
    if (!/^\d{6,14}$/.test(serieLimpia)) return setError('La serie debe tener de 6 a 14 dígitos (ej.: 26 012680).')
    setPaso(encontrado ? 'encontrado' : 'nuevo')
  }

  function irALectura(customer: FieldCustomer) {
    onSelectCustomer(customer.id)
    setPage('field-meter')
  }

  async function asignar(customer: FieldCustomer, confirmarReemplazo: boolean) {
    setError('')
    if (customer.meterSerial && !confirmarReemplazo) { setReemplazar(customer); return }
    setGuardando(true)
    try {
      await enqueueAssignment({ customer, meterManufacturedOn: fecha || null, meterSerial: serieLimpia, replace: confirmarReemplazo })
      const resumen = await syncNow().catch(() => null)
      const confirmado = resumen?.customers.find((c) => c.backendId === customer.backendId && c.meterSerial === serieLimpia)
      onCustomersChanged([confirmado ?? { ...customer, meterSerial: serieLimpia }])
      notify(confirmado ? `Medidor ${formatSerial(serieLimpia)} asignado a ${customer.name}.` : `Medidor guardado en el celular para ${customer.name}. Se enviará cuando haya señal.`)
      irALectura(confirmado ?? customer)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'No se pudo asignar el medidor.')
    } finally {
      setGuardando(false)
    }
  }

  async function registrar() {
    setError('')
    const documento = soloDigitos(form.documento)
    const telefono = normalizeColombianPhone(form.telefono)
    const email = form.email.trim().toLowerCase()
    const lectura = form.lectura.trim() === '' ? null : Number(form.lectura)
    if (form.nombre.trim().length < 3) return setError('Escriba el nombre completo.')
    if (!/^\d{5,11}$/.test(documento)) return setError('La cédula debe tener de 5 a 11 dígitos.')
    if (!telefono) return setError('El celular WhatsApp debe tener 10 dígitos y empezar por 3.')
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return setError('El correo no es válido.')
    if (!form.rtId) return setError('Elija la manzana.')
    if (lectura !== null && (!Number.isInteger(lectura) || lectura < 0)) return setError('La lectura debe ser un número entero.')
    if (lectura !== null && !foto) return setError('Para guardar la primera lectura tome la foto del medidor.')
    if (!form.acepta) return setError('Confirme que el suscriptor escuchó el texto y acepta.')
    if (form.metodo === 'verbal' && !form.testigo.trim()) return setError('Escriba el nombre del testigo.')
    setGuardando(true)
    try {
      const firma = form.metodo === 'signature' ? await firmaRef.current?.toBlob() ?? null : null
      if (form.metodo === 'signature' && !firma) { setGuardando(false); return setError('Falta la firma del suscriptor.') }
      const [anio, mes] = (activePeriod ?? '').split('-').map(Number)
      const item = await enqueueRegistration({
        consentMethod: form.metodo, currentMeter: lectura, documentNumber: documento, email: email || null, lote: form.lote.trim(),
        meterManufacturedOn: fecha || null, meterSerial: serieLimpia, name: form.nombre.trim(), periodMonth: lectura !== null ? (mes || new Date().getMonth() + 1) : null,
        periodYear: lectura !== null ? (anio || new Date().getFullYear()) : null, phone: telefono, photo: lectura !== null ? foto : null,
        rtId: Number(form.rtId), signature: firma, textVersion: CONSENT_TEXT_VERSION, witnessName: form.metodo === 'verbal' ? form.testigo.trim() : null,
      })
      const resumen = await syncNow().catch(() => null)
      const pendiente = (await listRegistrations().catch(() => [])).find((r) => r.clientUuid === item.clientUuid)
      if (pendiente?.message && !resumen?.offline) {
        // El servidor lo rechazó con el suscriptor presente: se corrige ahora (no queda atascado).
        await discardRegistration(item.clientUuid)
        setGuardando(false)
        return setError(pendiente.message)
      }
      const nuevo = resumen?.customers.find((c) => c.meterSerial === serieLimpia)
      if (nuevo) onCustomersChanged([nuevo])
      notify(nuevo ? `Suscriptor ${nuevo.name} (${nuevo.id}) registrado con el medidor ${formatSerial(serieLimpia)}.` : 'Suscriptor guardado en el celular. Se enviará a la oficina cuando haya señal.')
      setPaso('serie'); setSerie(''); setFecha(''); setFoto(null)
      setForm({ documento: '', email: '', lectura: '', lote: '', metodo: 'signature', nombre: '', rtId: '', telefono: '', testigo: '', acepta: false })
      if (nuevo) irALectura(nuevo)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'No se pudo guardar el suscriptor.')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <>
      <div className="page-header simple-header"><div><h1>Escanear medidor</h1><p className="muted">Tome la foto, escriba la serie del medidor y el sistema busca al suscriptor.</p></div></div>
      <section className="panel scan-panel">
        <SerialPhotoCapture onPhoto={setFoto} />
        <div className="scan-fields">
          <label>
            Serie del medidor
            <input data-testid="scan-serial" inputMode="numeric" onChange={(e) => { setSerie(e.target.value); setPaso('serie') }} placeholder="26 012680" value={serie} />
          </label>
          <label>
            Fecha de fabricación (opcional)
            <input max={new Date().toISOString().slice(0, 10)} onChange={(e) => setFecha(e.target.value)} type="date" value={fecha} />
          </label>
          <button className="primary" data-testid="scan-search" disabled={isLoading} onClick={buscarSerie} type="button"><Icon name="search" />{isLoading ? 'Cargando su ruta…' : 'Buscar suscriptor'}</button>
        </div>
      </section>

      {paso === 'encontrado' && encontrado && (
        <section className="panel scan-result" data-testid="scan-found">
          <h3>{encontrado.name}</h3>
          <p className="muted">{encontrado.id} · {encontrado.address} · medidor {formatSerial(encontrado.meterSerial)}</p>
          <button className="primary block" onClick={() => irALectura(encontrado)} type="button">Registrar lectura de este suscriptor</button>
        </section>
      )}

      {paso === 'nuevo' && (
        <section className="panel scan-result" data-testid="scan-new">
          <h3>El medidor {formatSerial(serieLimpia)} no está registrado</h3>
          {parecidos.map((c) => (
            <div className="update-confirm" data-testid="scan-similar" key={c.id} role="alertdialog">
              <p><strong>¿Es el medidor {formatSerial(c.meterSerial)} de {c.name}?</strong> Difiere en un solo número: revíselo en el medidor.</p>
              <div className="update-actions">
                <button className="primary small" onClick={() => { setSerie(formatSerial(c.meterSerial)); irALectura(c) }} type="button">Sí, es {formatSerial(c.meterSerial)}</button>
              </div>
            </div>
          ))}
          <div className="scan-choices">
            <button className="ghost block" onClick={() => setPaso('asignar')} type="button">Es de un suscriptor que ya existe</button>
            <button className="primary block" onClick={() => setPaso('registro')} type="button">Registrar suscriptor nuevo</button>
          </div>
        </section>
      )}

      {paso === 'asignar' && (
        <section className="panel scan-result" data-testid="scan-assign">
          <h3>¿De quién es el medidor {formatSerial(serieLimpia)}?</h3>
          <input onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar por nombre, código o dirección" value={buscar} />
          <ul className="scan-list">
            {candidatos.map((c) => (
              <li key={c.id}>
                <span><strong>{c.name}</strong><small>{c.id} · {c.address}{c.meterSerial ? ` · ya tiene ${formatSerial(c.meterSerial)}` : ''}</small></span>
                <button className="ghost small" disabled={guardando} onClick={() => void asignar(c, false)} type="button">Elegir</button>
              </li>
            ))}
          </ul>
          {reemplazar && (
            <div className="update-confirm" role="alertdialog">
              <p><strong>{reemplazar.name} ya tiene el medidor {formatSerial(reemplazar.meterSerial)}.</strong> ¿Lo cambiaron por el {formatSerial(serieLimpia)}?</p>
              <div className="update-actions">
                <button className="primary small" onClick={() => { const c = reemplazar; setReemplazar(null); void asignar(c, true) }} type="button">Sí, se cambió el medidor</button>
                <button className="ghost small" onClick={() => setReemplazar(null)} type="button">No</button>
              </div>
            </div>
          )}
        </section>
      )}

      {paso === 'registro' && (
        <section className="panel scan-result consent-modal" data-testid="scan-register">
          <h3>Suscriptor nuevo · medidor {formatSerial(serieLimpia)}</h3>
          <div className="scan-form">
            <label>Nombre completo<input autoComplete="off" onChange={(e) => setForm({ ...form, nombre: e.target.value })} value={form.nombre} /></label>
            <label>Cédula<input inputMode="numeric" onChange={(e) => setForm({ ...form, documento: e.target.value })} placeholder="1.023.456.789" value={form.documento} /></label>
            <label>Celular WhatsApp<input inputMode="tel" onChange={(e) => setForm({ ...form, telefono: e.target.value })} placeholder="300 123 4567" type="tel" value={form.telefono} /></label>
            <label>Correo (opcional)<input inputMode="email" onChange={(e) => setForm({ ...form, email: e.target.value })} type="email" value={form.email} /></label>
            <label>
              Manzana y barrio
              <select className="input-select" onChange={(e) => setForm({ ...form, rtId: e.target.value })} value={form.rtId}>
                <option value="">Elija la manzana</option>
                {manzanas.map((m) => <option key={m.id} value={m.id}>{m.rt}{m.kampung ? ` · Barrio ${m.kampung}` : ''}</option>)}
              </select>
            </label>
            <label>Lote<input onChange={(e) => setForm({ ...form, lote: e.target.value })} placeholder="Ej.: 7" value={form.lote} /></label>
            <label>Primera lectura (m³, opcional)<input inputMode="numeric" onChange={(e) => setForm({ ...form, lectura: e.target.value })} placeholder="Ej.: 0" value={form.lectura} /></label>
          </div>
          {manzanas.length === 0 && <p className="field-error">No hay manzanas guardadas en este celular. Conéctese una vez para descargar su ruta.</p>}
          <blockquote className="consent-text">{consentText(form.nombre.trim() || 'el suscriptor', organizationName).map((p) => <p key={p}>{p}</p>)}</blockquote>
          <fieldset className="consent-method">
            <legend>¿Cómo autoriza?</legend>
            <label className="consent-radio"><input checked={form.metodo === 'signature'} onChange={() => setForm({ ...form, metodo: 'signature' })} type="radio" />Firma en pantalla</label>
            <label className="consent-radio"><input checked={form.metodo === 'verbal'} onChange={() => setForm({ ...form, metodo: 'verbal' })} type="radio" />De palabra, con testigo</label>
          </fieldset>
          {form.metodo === 'signature'
            ? <SignaturePad onChange={setTinta} ref={firmaRef} />
            : <label>Nombre del testigo<input onChange={(e) => setForm({ ...form, testigo: e.target.value })} placeholder="Nombre completo" value={form.testigo} /></label>}
          <label className="consent-radio"><input checked={form.acepta} onChange={(e) => setForm({ ...form, acepta: e.target.checked })} type="checkbox" />El suscriptor escuchó el texto y acepta.</label>
          <button className="primary block" data-testid="scan-register-save" disabled={guardando || (form.metodo === 'signature' && !tinta)} onClick={() => void registrar()} type="button">{guardando ? 'Guardando…' : 'Registrar suscriptor'}</button>
        </section>
      )}

      {error && <p className="error-panel" role="alert">{error}</p>}
    </>
  )
}

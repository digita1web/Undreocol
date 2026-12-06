import { useMemo, useRef, useState } from 'react'
import { discardRegistration, enqueueAssignment, enqueueRegistration, listRegistrations, syncNow } from '../../../app/offline/syncEngine'
import type { ConsentMethod } from '../../../app/offline/offlineDb'
import { formatSerial } from '../../../app/ocr/meterSerial'
import { Icon } from '../../../components/Icon'
import type { SetPage } from '../../../types'
import { normalizeColombianPhone } from '../../../utils/locale'
import { CameraCapture } from '../components/CameraCapture'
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
  const FORM_VACIO = { documento: '', email: '', lectura: '', lote: '', metodo: 'signature' as ConsentMethod, nombre: '', rtId: '', telefono: '', testigo: '', acepta: false, nueva: false, barrio: '', zonaId: '' }
  const [form, setForm] = useState(FORM_VACIO)
  const [tinta, setTinta] = useState(false)
  const firmaRef = useRef<SignaturePadHandle>(null)
  const serieLimpia = soloDigitos(serie)
  const encontrado = useMemo(() => customers.find((c) => c.meterSerial && soloDigitos(c.meterSerial) === serieLimpia) ?? null, [customers, serieLimpia])
  const candidatos = useMemo(() => {
    const q = buscar.trim().toLowerCase()
    return customers.filter((c) => !q || `${c.name} ${c.id} ${c.address}`.toLowerCase().includes(q))
      .sort((a, b) => Number(Boolean(a.meterSerial)) - Number(Boolean(b.meterSerial))).slice(0, 30)
  }, [buscar, customers])
  const manzanas = useMemo(() => profile.regions ?? [], [profile.regions])
  // Manzana escrita: «4», «manzana 4» o «prado» encuentran «Manzana 4 · El Prado».
  const [manzanaTexto, setManzanaTexto] = useState('')
  const normalizar = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\bmanzana\b|\bmz\.?\b/g, ' ').replace(/\s+/g, ' ').trim()
  const etiquetaManzana = (m: { kampung: string | null; rt: string }) => {
    const barrio = m.kampung
    return barrio ? `${m.rt} · ${barrio}` : m.rt
  }
  const manzanasQueCoinciden = useMemo(() => {
    const q = normalizar(manzanaTexto)
    if (!q) return manzanas.slice(0, 8)
    return manzanas.filter((m) => {
      const rt = normalizar(m.rt)
      return rt === q || rt.split(' ').includes(q) || `${rt} ${normalizar(m.kampung ?? '')}`.includes(q)
    }).slice(0, 8)
  }, [manzanaTexto, manzanas])
  const manzanaElegida = manzanas.find((m) => String(m.id) === form.rtId) ?? null
  // Manzana nueva: si no está en la ruta, el lector la crea (con su barrio) en una de sus zonas.
  const coincideExacta = manzanas.some((m) => normalizar(m.rt) === normalizar(manzanaTexto))
  const zonas = useMemo(() => {
    const vistas = new Map<number, string>()
    for (const m of manzanas) if (m.rw_id) vistas.set(m.rw_id, m.rw ?? `Zona ${m.rw_id}`)
    return [...vistas].map(([id, nombre]) => ({ id, nombre }))
  }, [manzanas])
  const nombreManzanaNueva = (t: string) => {
    const limpio = t.trim().replace(/\s+/g, ' ').replace(/^(manzana|mz\.?)\s*/i, '')
    return /^\d/.test(limpio) || /^(manzana|mz)/i.test(t.trim()) ? `Manzana ${limpio}` : limpio
  }
  const pasoActual = paso === 'serie' ? (foto ? 2 : 1) : 3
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
    if (!form.rtId && !form.nueva) return setError('Elija la manzana o créela si es nueva.')
    if (form.nueva && form.barrio.trim().length < 2) return setError('Escriba el barrio de la manzana nueva.')
    if (form.nueva && zonas.length > 1 && !form.zonaId) return setError('Elija en cuál de sus zonas queda la manzana nueva.')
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
        rtId: form.nueva ? null : Number(form.rtId), newManzana: form.nueva ? nombreManzanaNueva(manzanaTexto) : null,
        newBarrio: form.nueva ? form.barrio.trim() : null, newZonaId: form.nueva ? (Number(form.zonaId) || zonas[0]?.id || null) : null, signature: firma, textVersion: CONSENT_TEXT_VERSION, witnessName: form.metodo === 'verbal' ? form.testigo.trim() : null,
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
      setForm(FORM_VACIO); setManzanaTexto('')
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
      <ol className="scan-steps" aria-label="Pasos">
        {['Foto del medidor', 'Escriba la serie', 'Suscriptor'].map((nombre, i) => (
          <li className={i + 1 < pasoActual ? 'hecho' : i + 1 === pasoActual ? 'activo' : ''} key={nombre}><span>{i + 1 < pasoActual ? '✔' : i + 1}</span>{nombre}</li>
        ))}
      </ol>
      <details className="panel scan-guide" open={!foto && paso === 'serie'}>
        <summary>¿Cómo se hace?</summary>
        <div className="scan-guide-body">
          <svg aria-label="Dónde está la serie en el medidor" className="scan-guide-dial" role="img" viewBox="0 0 120 120">
            <circle cx="60" cy="60" fill="#e0f2fe" r="56" stroke="#2563eb" strokeWidth="5" />
            <circle cx="60" cy="60" fill="#fff" r="46" />
            <rect fill="#f1f5f9" height="12" rx="2" stroke="#94a3b8" width="62" x="29" y="30" />
            {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => <rect fill={i < 5 ? '#334155' : '#ef4444'} height="8" key={i} rx="1" width="6" x={31 + i * 7.4} y="32" />)}
            <text fill="#475569" fontSize="5" x="26" y="56">Medidor de Agua</text>
            <text fill="#475569" fontSize="5" x="26" y="63">LXSG-13D4</text>
            <circle cx="88" cy="62" fill="none" r="7" stroke="#ef4444" strokeWidth="1" />
            <rect fill="#fef3c7" height="17" rx="2" stroke="#f59e0b" strokeWidth="1.5" width="38" x="52" y="74" />
            <text fill="#92400e" fontSize="5.2" fontWeight="700" x="55" y="81">2026.08.10</text>
            <text fill="#92400e" fontSize="5.2" fontWeight="700" x="55" y="88">26 012680</text>
          </svg>
          <ol>
            <li>Abra la tapa y limpie el vidrio con la mano o un trapo.</li>
            <li>Tome la foto <strong>de frente</strong>, sin reflejo del sol (tápelo con la mano si hace falta).</li>
            <li>La <strong>serie</strong> está abajo, en el recuadro naranja del dibujo: el renglón de abajo (ej.: <strong>26 012680</strong>). El de arriba es la fecha de fabricación.</li>
            <li>Escríbala y pulse <strong>Buscar suscriptor</strong>.</li>
          </ol>
        </div>
      </details>
      <section className="panel scan-panel">
        <CameraCapture onPhoto={setFoto} />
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
            <div className="manzana-buscador">
              <label>
                Manzana y barrio
                <input
                  autoComplete="off"
                  data-testid="scan-manzana"
                  onChange={(e) => { setManzanaTexto(e.target.value); setForm({ ...form, nueva: false, rtId: '' }) }}
                  placeholder="Escriba el número o el barrio (ej.: 4)"
                  value={manzanaElegida ? etiquetaManzana(manzanaElegida) : manzanaTexto}
                />
              </label>
              {!manzanaElegida && !form.nueva && (manzanasQueCoinciden.length > 0 || (manzanaTexto.trim() !== '' && !coincideExacta)) && (
                <ul className="manzana-sugerencias" role="listbox">
                  {manzanasQueCoinciden.map((m) => (
                    <li key={m.id}><button onClick={() => { setForm({ ...form, nueva: false, rtId: String(m.id) }); setManzanaTexto('') }} role="option" type="button"><strong>{m.rt}</strong>{m.kampung ? <small>Barrio {m.kampung}</small> : null}</button></li>
                  ))}
                  {manzanaTexto.trim() !== '' && !coincideExacta && zonas.length > 0 && (
                    <li><button className="manzana-crear" data-testid="scan-manzana-nueva" onClick={() => setForm({ ...form, nueva: true, rtId: '' })} role="option" type="button"><strong>+ Crear «{nombreManzanaNueva(manzanaTexto)}»</strong><small>No está en su ruta: se agrega a su zona</small></button></li>
                  )}
                </ul>
              )}
              {!manzanaElegida && !form.nueva && manzanaTexto.trim() !== '' && !coincideExacta && zonas.length === 0 && (
                <p className="field-error">Usted todavía no tiene una zona asignada. Pida a la oficina que le asigne una.</p>
              )}
              {form.nueva && (
                <div className="manzana-nueva" data-testid="scan-manzana-nueva-datos">
                  <p><strong>Manzana nueva: {nombreManzanaNueva(manzanaTexto)}</strong><br /><small>Se crea en la oficina al sincronizar y queda en su ruta.</small></p>
                  <label>Barrio<input data-testid="scan-barrio" onChange={(e) => setForm({ ...form, barrio: e.target.value })} placeholder="Ej.: El Prado" value={form.barrio} /></label>
                  {zonas.length > 1 && (
                    <label>Zona
                      <select data-testid="scan-zona" onChange={(e) => setForm({ ...form, zonaId: e.target.value })} value={form.zonaId}>
                        <option value="">Elija la zona</option>
                        {zonas.map((z) => <option key={z.id} value={z.id}>{z.nombre}</option>)}
                      </select>
                    </label>
                  )}
                  <button className="link" onClick={() => setForm({ ...form, nueva: false })} type="button">Cancelar manzana nueva</button>
                </div>
              )}
              {manzanaElegida && <button className="link" onClick={() => setForm({ ...form, rtId: '' })} type="button">Cambiar manzana</button>}
            </div>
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

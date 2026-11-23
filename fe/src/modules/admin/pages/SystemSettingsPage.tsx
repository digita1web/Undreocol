import { useEffect, useEffectEvent, useState, type ChangeEvent } from 'react'
import genericLogo from '../../../assets/logo-undreocol.png'
import { Icon } from '../../../components/Icon'
import { PageHeader } from '../../../components/PageHeader'
import {
  DEFAULT_RECEIPT_LAYOUT,
  getSystemSettings,
  RECEIPT_LAYOUT_MAX_NOTES,
  removeReceiptLogo,
  renderReceiptNote,
  saveSystemSettings,
  uploadReceiptLogo,
  type ReceiptLayout,
  type SystemSettings,
  contrastOnWhite,
  RECEIPT_DEFAULT_COLOR,
  RECEIPT_MIN_CONTRAST,
} from '../services/adminApi'
import { MONTH_NAMES_ES } from '../../../utils/locale'
import { LicenseCard } from '../components/LicenseCard'
import { UpdatesCard } from '../components/UpdatesCard'


function getDefaultSystemSettings(): SystemSettings {
  const today = new Date()
  return {
    activeMonth: MONTH_NAMES_ES[today.getMonth()] ?? MONTH_NAMES_ES[0],
    activeYear: String(today.getFullYear()),
    adminFee: '5000',
    dueDate: '25',
    lateFee: '2000',
    meterDrums: '5',
    paymentMethods: [],
    receiptLayout: DEFAULT_RECEIPT_LAYOUT,
    receiptLogoIsCustom: false,
    receiptLogoUrl: '',
    signatoryName: '',
    signatoryTitle: '',
    waterRate: '3000',
  }
}

function buildYearOptions(activeYear: string) {
  const currentYear = new Date().getFullYear()
  const selectedYear = Number(activeYear)
  const years = new Set<number>()
  for (let year = currentYear - 1; year <= currentYear + 3; year += 1) years.add(year)
  if (Number.isFinite(selectedYear)) years.add(selectedYear)
  return Array.from(years).sort((a, b) => a - b).map(String)
}

export function SystemSettingsPage({ notify }: { notify: (message: string) => void }) {
  const [settings, setSettings] = useState<SystemSettings>(() => getDefaultSystemSettings())
  const [isSaving, setIsSaving] = useState(false)
  const notifySettings = useEffectEvent(notify)
  const yearOptions = buildYearOptions(settings.activeYear)
  const layout = settings.receiptLayout

  useEffect(() => {
    const controller = new AbortController()
    void getSystemSettings(controller.signal).then(setSettings).catch((error) => {
      if (error instanceof DOMException && error.name === 'AbortError') return
      notifySettings(error instanceof Error ? error.message : 'No se pudieron cargar los ajustes.')
    })
    return () => controller.abort()
  }, [])

  async function saveSettings(section: string) {
    setIsSaving(true)
    try {
      setSettings(await saveSystemSettings(settings))
      notify(`${section}: guardado.`)
    } catch (error) {
      notify(error instanceof Error ? error.message : `${section}: no se pudo guardar.`)
    } finally {
      setIsSaving(false)
    }
  }

  async function changeLogo(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setIsSaving(true)
    try {
      // Only the logo fields come back from the server: keep unsaved edits
      // of the other cards.
      const fresh = await uploadReceiptLogo(file)
      setSettings((current) => ({ ...current, receiptLogoIsCustom: fresh.receiptLogoIsCustom, receiptLogoUrl: fresh.receiptLogoUrl }))
      notify('Logo del recibo: guardado.')
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Logo del recibo: no se pudo guardar.')
    } finally {
      setIsSaving(false)
    }
  }

  async function resetLogo() {
    setIsSaving(true)
    try {
      const fresh = await removeReceiptLogo()
      setSettings((current) => ({ ...current, receiptLogoIsCustom: fresh.receiptLogoIsCustom, receiptLogoUrl: fresh.receiptLogoUrl }))
      notify('Logo del recibo: se usa el logo genérico.')
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Logo del recibo: no se pudo restablecer.')
    } finally {
      setIsSaving(false)
    }
  }

  function togglePaymentMethod(code: string, enabled: boolean) {
    const next = settings.paymentMethods.map((method) => (method.code === code ? { ...method, enabled } : method))
    if (!next.some((method) => method.enabled)) {
      notify('Debe dejar al menos un medio de pago activo.')
      return
    }
    setSettings({ ...settings, paymentMethods: next })
  }

  function setLayout(patch: Partial<ReceiptLayout>) {
    setSettings({ ...settings, receiptLayout: { ...layout, ...patch } })
  }

  function setNote(index: number, value: string) {
    setLayout({ notes: layout.notes.map((note, i) => (i === index ? value : note)) })
  }

  const dueDay = Number(settings.dueDate) || 0
  const lateFee = Number(settings.lateFee) || 0

  return (
    <>
      <PageHeader subtitle="Periodo de cobro, tarifa del agua, cargo fijo, recargo por mora y formato del recibo." title="Ajustes del sistema" />
      <section className="settings-grid admin-settings-grid">
        <article className="panel setting-card">
          <span className="stat-icon"><Icon name="receipt" /></span>
          <h3>Periodo de cobro</h3>
          <p className="setting-card-note">Por defecto es el mes actual; puede moverlo si cambia el ciclo de facturación.</p>
          <label>Mes activo<select className="input-select" onChange={(e) => setSettings({ ...settings, activeMonth: e.target.value })} value={settings.activeMonth}>{MONTH_NAMES_ES.map((m) => <option key={m}>{m}</option>)}</select></label>
          <label>Año<select className="input-select" onChange={(e) => setSettings({ ...settings, activeYear: e.target.value })} value={settings.activeYear}>{yearOptions.map((y) => <option key={y}>{y}</option>)}</select></label>
          <label>Día de vencimiento<input max={31} min={1} onChange={(e) => setSettings({ ...settings, dueDate: e.target.value })} type="number" value={settings.dueDate} /></label>
          <button className="primary small" disabled={isSaving} onClick={() => void saveSettings('Periodo de cobro')}>Guardar periodo</button>
        </article>
        <article className="panel setting-card">
          <span className="stat-icon"><Icon name="money" /></span>
          <h3>Tarifa</h3>
          <p className="setting-card-note">Total = consumo (m³) × valor del m³ + cargo fijo. Los recibos ya generados conservan la tarifa con la que se calcularon.</p>
          <label>Valor del m³ de agua (COP)<input min={0} onChange={(e) => setSettings({ ...settings, waterRate: e.target.value })} type="number" value={settings.waterRate} /></label>
          <label>{layout.fixedFeeLabel || 'Cargo fijo'} (COP)<input min={0} onChange={(e) => setSettings({ ...settings, adminFee: e.target.value })} type="number" value={settings.adminFee} /></label>
          <label>Recargo por mora (COP)<input min={0} onChange={(e) => setSettings({ ...settings, lateFee: e.target.value })} type="number" value={settings.lateFee} /></label>
          <button className="primary small" disabled={isSaving} onClick={() => void saveSettings('Tarifa')}>Guardar tarifa</button>
        </article>
        <article className="panel setting-card">
          <span className="stat-icon"><Icon name="drop" /></span>
          <h3>Medidor</h3>
          <p className="setting-card-note">Cantidad de rodillos negros (m³ enteros) del modelo de medidor. La app del lector divide la foto en esa cantidad de números. El Rain Meter LXSG-13D1 tiene 5.</p>
          <label>Rodillos enteros (negros) del medidor<input max={8} min={3} onChange={(e) => setSettings({ ...settings, meterDrums: e.target.value })} type="number" value={settings.meterDrums} /></label>
          <button className="primary small" disabled={isSaving} onClick={() => void saveSettings('Medidor')}>Guardar medidor</button>
        </article>
        <LicenseCard notify={notify} />
        <UpdatesCard notify={notify} />
        <article className="panel setting-card">
          <span className="stat-icon"><Icon name="wallet" /></span>
          <h3>Medios de pago</h3>
          <p className="setting-card-note">Los suscriptores pagan en la oficina. Solo los medios activos aparecen al registrar un pago. En Nequi, Daviplata y transferencia se exige el número de comprobante.</p>
          {settings.paymentMethods.length === 0 && <p className="setting-card-note">Cargando medios de pago...</p>}
          {settings.paymentMethods.map((method) => (
            <label className="checkbox-row" key={method.code}>
              <input checked={method.enabled} onChange={(e) => togglePaymentMethod(method.code, e.target.checked)} type="checkbox" />
              {method.label}
            </label>
          ))}
          <button className="primary small" disabled={isSaving || settings.paymentMethods.length === 0} onClick={() => void saveSettings('Medios de pago')}>Guardar medios de pago</button>
        </article>
        <article className="panel setting-card">
          <span className="stat-icon"><Icon name="receipt" /></span>
          <h3>Firma del recibo</h3>
          <p className="setting-card-note">Aparece en el bloque de firma del recibo impreso. Los recibos ya impresos no cambian.</p>
          <label>Nombre de quien firma<input onChange={(e) => setSettings({ ...settings, signatoryName: e.target.value })} value={settings.signatoryName} /></label>
          <label>Cargo<input onChange={(e) => setSettings({ ...settings, signatoryTitle: e.target.value })} value={settings.signatoryTitle} /></label>
          <button className="primary small" disabled={isSaving} onClick={() => void saveSettings('Firma del recibo')}>Guardar firma</button>
        </article>
        <article className="panel setting-card">
          <span className="stat-icon"><Icon name="receipt" /></span>
          <h3>Formato del recibo</h3>
          <p className="setting-card-note">Cada acueducto personaliza aquí su recibo. En las notas puede usar <code>{'{dia_vencimiento}'}</code> y <code>{'{recargo}'}</code>.</p>
          <div className="setting-card-note">
            <strong>Logo</strong>
            <img alt="Logo del recibo" src={settings.receiptLogoUrl || genericLogo} style={{ display: 'block', height: 72, margin: '8px 0', objectFit: 'contain', width: 72 }} />
            <label>Cambiar logo (PNG o JPG, máx. 1 MB)<input accept="image/png,image/jpeg" disabled={isSaving} onChange={(e) => void changeLogo(e)} type="file" /></label>
            {settings.receiptLogoIsCustom && <button className="ghost small" disabled={isSaving} onClick={() => void resetLogo()} type="button">Usar logo genérico</button>}
          </div>
          <label>Nombre del acueducto<input maxLength={120} onChange={(e) => setLayout({ orgName: e.target.value })} value={layout.orgName} /></label>
          <label>Línea 1 (tipo de organización)<input maxLength={160} onChange={(e) => setLayout({ orgLine1: e.target.value })} value={layout.orgLine1} /></label>
          <label>Línea 2 (NIT o dirección)<input maxLength={160} onChange={(e) => setLayout({ orgLine2: e.target.value })} placeholder="NIT 900.000.000-0" value={layout.orgLine2} /></label>
          <label>Teléfono<input inputMode="tel" maxLength={40} onChange={(e) => setLayout({ orgPhone: e.target.value })} placeholder="300 000 0000" value={layout.orgPhone} /></label>
          <label>Correo<input maxLength={120} onChange={(e) => setLayout({ orgEmail: e.target.value })} placeholder="acueducto@correo.com" type="email" value={layout.orgEmail} /></label>
          <label>Página web (opcional)<input maxLength={120} onChange={(e) => setLayout({ orgWeb: e.target.value })} placeholder="www.acueducto.com" value={layout.orgWeb} /></label>
          <label>Ciudad / municipio<input maxLength={80} onChange={(e) => setLayout({ city: e.target.value })} value={layout.city} /></label>
          <label>Facturas por hoja (carta)
            <select className="input-select" onChange={(e) => setLayout({ perPage: Number(e.target.value) as ReceiptLayout['perPage'] })} value={layout.perPage}>
              <option value={1}>1 por hoja: grande</option>
              <option value={2}>2 por hoja: normal (recomendado)</option>
              <option value={4}>4 por hoja: compactas, ahorran papel</option>
            </select>
          </label>
          <div className="setting-card-note color-factura">
            <label>Color de la factura
              <span className="color-factura-fila">
                <input aria-label="Elegir color" onChange={(e) => setLayout({ accentColor: e.target.value.toUpperCase() })} type="color" value={/^#[0-9a-f]{6}$/i.test(layout.accentColor) ? layout.accentColor : RECEIPT_DEFAULT_COLOR} />
                <input aria-label="Código del color" maxLength={7} onChange={(e) => setLayout({ accentColor: e.target.value.trim() })} placeholder="#007A55" value={layout.accentColor} />
              </span>
            </label>
            {contrastOnWhite(layout.accentColor) < RECEIPT_MIN_CONTRAST
              ? <p className="error-panel">Ese color es muy claro: no se leería bien impreso ni en blanco y negro. Elija uno más oscuro.</p>
              : <p className="color-factura-muestra"><span style={{ color: layout.accentColor }}>FACTURA</span><span className="color-factura-total" style={{ background: layout.accentColor }}>TOTAL A PAGAR</span></p>}
            <button className="ghost small" onClick={() => setLayout({ accentColor: RECEIPT_DEFAULT_COLOR })} type="button">Usar el color de UndreoCol</button>
          </div>
          <label>Nombre del cargo fijo<input maxLength={60} onChange={(e) => setLayout({ fixedFeeLabel: e.target.value })} value={layout.fixedFeeLabel} /></label>
          <label>Texto del recuadro de sello<input maxLength={40} onChange={(e) => setLayout({ stampLabel: e.target.value })} value={layout.stampLabel} /></label>
          <label>Símbolo de moneda<input maxLength={5} onChange={(e) => setLayout({ currencySymbol: e.target.value })} value={layout.currencySymbol} /></label>
          {layout.notes.map((note, index) => (
            <label key={index}>
              Nota {index + 1}
              <textarea maxLength={300} onChange={(e) => setNote(index, e.target.value)} rows={2} value={note} />
              <button className="ghost small" onClick={() => setLayout({ notes: layout.notes.filter((_, i) => i !== index) })} type="button">Quitar nota</button>
            </label>
          ))}
          {layout.notes.length < RECEIPT_LAYOUT_MAX_NOTES && (
            <button className="ghost small" onClick={() => setLayout({ notes: [...layout.notes, ''] })} type="button">Agregar nota</button>
          )}
          <div className="setting-card-note" aria-label="Vista previa de las notas">
            <strong>Vista previa:</strong>
            <ol>{layout.notes.filter((n) => n.trim()).map((note, i) => <li key={i}>{renderReceiptNote(note, dueDay, lateFee, layout)}</li>)}</ol>
          </div>
          <button className="ghost small" onClick={() => setLayout(DEFAULT_RECEIPT_LAYOUT)} type="button">Restaurar formato por defecto</button>
          <button className="primary small" disabled={isSaving || contrastOnWhite(layout.accentColor) < RECEIPT_MIN_CONTRAST} onClick={() => void saveSettings('Formato del recibo')}>Guardar formato</button>
        </article>
      </section>
    </>
  )
}

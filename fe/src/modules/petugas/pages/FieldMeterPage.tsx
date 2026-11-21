import { useEffect, useRef, useState } from 'react'
import { Badge } from '../../../components/Badge'
import { Icon } from '../../../components/Icon'
import { PageHeader } from '../../../components/PageHeader'
import type { SetPage } from '../../../types'
import type { FieldCustomer } from '../data/petugasData'
import { getFieldBillingSettings } from '../data/petugasData'
import { buildPeriodOptions, formatPeriodLabel, toPeriodValue } from '../../../utils/periods'
import { APP_LOCALE, APP_TIME_ZONE, formatMoney } from '../../../utils/locale'
import { MeterPhotoCapture } from '../components/MeterPhotoCapture'
import type { MeterReadingExtras } from '../../../app/services/fieldRepository'

type FieldMeterPageProps = {
  activePeriod?: string
  billing?: { adminFee: number; waterRate: number } | null
  customers: FieldCustomer[]
  isLoading?: boolean
  /** Black (integer m³) drums of the meter model, for the photo OCR. */
  meterDrums?: number
  onSaveMeter: (customerId: string, previousMeter: number, currentMeter: number, billAmount: number, submittedAt: string, billingPeriod: string, extras: MeterReadingExtras) => Promise<void>
  selectedCustomerId: string
  setPage: SetPage
}

export function FieldMeterPage({ activePeriod, billing, customers, isLoading = false, meterDrums = 5, onSaveMeter, selectedCustomerId, setPage }: FieldMeterPageProps) {
  if (customers.length === 0) {
    return (
      <>
        <PageHeader
          subtitle="Registre la lectura del medidor para generar la factura del mes."
          title="Lectura de medidor"
        />
        <section className="panel stacked-panel meter-search-panel" aria-live="polite">
          <strong>{isLoading ? 'Cargando suscriptores...' : 'No hay suscriptores en su zona'}</strong>
          <p className="helper">
            {isLoading
              ? 'Cargando los datos de su zona.'
              : 'Pida a la administración que registre suscriptores y le asigne una zona.'}
          </p>
          {!isLoading && <button className="ghost" onClick={() => setPage('field-dashboard')} type="button">Volver al inicio</button>}
        </section>
      </>
    )
  }

  return (
    <FieldMeterForm
      meterDrums={meterDrums}
      customers={customers}
      activePeriod={activePeriod}
      billing={billing}
      onSaveMeter={onSaveMeter}
      selectedCustomerId={selectedCustomerId}
      setPage={setPage}
    />
  )
}

function FieldMeterForm({ activePeriod, billing, customers, meterDrums = 5, onSaveMeter, selectedCustomerId, setPage }: FieldMeterPageProps) {
  const knownPeriods = customers.flatMap((customer) => customer.meterHistory?.map((reading) => reading.period) ?? [])
  const periodOptions = buildPeriodOptions({ anchorPeriod: activePeriod, includeKnown: knownPeriods })
  const defaultPeriod = activePeriod && /^\d{4}-\d{2}$/.test(activePeriod) ? activePeriod : toPeriodValue(new Date())
  const [billingPeriod, setBillingPeriod] = useState(defaultPeriod)
  const billingMonth = formatPeriodLabel(billingPeriod)
  const firstAvailableCustomer = customers.find((customer) =>
    !customer.meterHistory?.some((reading) => reading.period === billingPeriod),
  ) ?? customers[0]
  const selectedCustomer = customers.find((customer) => customer.id === selectedCustomerId) ?? firstAvailableCustomer
  const [customerId, setCustomerId] = useState(selectedCustomer.id)
  const customer = customers.find((item) => item.id === customerId) ?? selectedCustomer
  const readingForPeriod = customer.meterHistory?.find((reading) => reading.period === billingPeriod)
  const latestPreviousReading = customer.meterHistory
    ?.filter((reading) => reading.period < billingPeriod)
    .sort((left, right) => right.period.localeCompare(left.period))[0]
  const isFirstReading = !latestPreviousReading
  const defaultPreviousMeter = readingForPeriod?.previousMeter ?? latestPreviousReading?.currentMeter ?? (isFirstReading ? 0 : undefined)
  const [currentMeter, setCurrentMeter] = useState('')
  const [previousMeter, setPreviousMeter] = useState(defaultPreviousMeter === undefined ? '' : String(defaultPreviousMeter))
  const [meterNote, setMeterNote] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const [savedMessage, setSavedMessage] = useState('')
  // Mandatory photo evidence and the OCR suggestion the reader accepted.
  const [photo, setPhoto] = useState<Blob | null>(null)
  const [ocr, setOcr] = useState<{ confidence: number; value: number } | null>(null)
  const [photoKey, setPhotoKey] = useState(0)
  const submittedAt = new Intl.DateTimeFormat(APP_LOCALE, { dateStyle: 'full', timeStyle: 'short', timeZone: APP_TIME_ZONE }).format(new Date())
  const numericPreviousMeter = Number(previousMeter) || 0
  const numericMeter = currentMeter ? Number(currentMeter) : null
  const usage = numericMeter !== null ? Math.max(numericMeter - numericPreviousMeter, 0) : 0
  const billingSettings = billing ?? getFieldBillingSettings()
  const total = numericMeter !== null ? usage * billingSettings.waterRate + billingSettings.adminFee : 0
  const hasRecordedThisMonth = Boolean(readingForPeriod)

  // Adopt the active billing period once it arrives from the dashboard
  // summary (which loads asynchronously), but only before the petugas has
  // picked a month themselves — otherwise this would snap their selection
  // back to the current period on every change, locking the dropdown.
  const hasSyncedInitialPeriod = useRef(Boolean(activePeriod))
  useEffect(() => {
    if (activePeriod && !hasSyncedInitialPeriod.current) {
      hasSyncedInitialPeriod.current = true
      setBillingPeriod(activePeriod)
    }
  }, [activePeriod])

  useEffect(() => {
    setPreviousMeter(defaultPreviousMeter === undefined ? '' : String(defaultPreviousMeter))
    setCurrentMeter('')
  }, [billingPeriod, customer.id, defaultPreviousMeter])

  function changeCustomer(nextCustomerId: string) {
    const nextCustomer = customers.find((item) => item.id === nextCustomerId)
    setCustomerId(nextCustomerId)
    const nextLatestReading = nextCustomer?.meterHistory
      ?.filter((reading) => reading.period < billingPeriod)
      .sort((left, right) => right.period.localeCompare(left.period))[0]
    setPreviousMeter(String(nextLatestReading?.currentMeter ?? 0))
    setCurrentMeter('')
    setMeterNote('')
    setPhoto(null)
    setOcr(null)
    setPhotoKey((key) => key + 1)
  }

  async function saveMeter() {
    if (!previousMeter || numericMeter === null || numericMeter < numericPreviousMeter) {
      return
    }
    if (!photo) {
      setSaveError('Tome la foto del medidor antes de guardar.')
      return
    }

    setIsSaving(true)
    setSaveError('')
    try {
      await onSaveMeter(customer.id, numericPreviousMeter, numericMeter, total, submittedAt, billingPeriod, { ocrConfidence: ocr?.confidence ?? null, ocrValue: ocr?.value ?? null, photo })
      // The reader only reads meters now (payments are made at the office):
      // move straight to the next subscriber still without a reading.
      const nextPending = customers.find((item) => item.id !== customer.id
        && !item.meterHistory?.some((reading) => reading.period === billingPeriod))
      if (nextPending) {
        setSavedMessage(`Lectura de ${customer.name} guardada. Siguiente: ${nextPending.name}.`)
        changeCustomer(nextPending.id)
      } else {
        setPage('field-dashboard')
      }
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'No se pudo guardar la lectura; intente de nuevo.')
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <>
      <PageHeader
        subtitle="Registre la lectura del medidor para generar la factura del mes."
        title="Lectura de medidor"
      />

      <section className="panel stacked-panel meter-search-panel">
        <label>
          Suscriptor
          <select className={hasRecordedThisMonth ? 'input-select recorded-select' : 'input-select'} onChange={(event) => changeCustomer(event.target.value)} value={customer.id}>
            {customers.map((item) => (
              <option disabled={item.meterHistory?.some((reading) => reading.period === billingPeriod)} key={item.id} value={item.id}>
                {item.name} - {item.kampung}{item.meterHistory?.some((reading) => reading.period === billingPeriod) ? ' (ya registrado)' : ''}
              </option>
            ))}
          </select>
        </label>
        <label>
          Mes facturado
          <select className="input-select" onChange={(event) => setBillingPeriod(event.target.value)} value={billingPeriod}>
            {periodOptions.map((period) => <option key={period.value} value={period.value}>{period.label}</option>)}
          </select>
        </label>
        {hasRecordedThisMonth && <p className="helper danger-helper">Este suscriptor ya tiene lectura este mes; elija otro.</p>}
      </section>

      <section className="panel customer-strip field-meter-strip">
        <div className="avatar bright-avatar field-meter-avatar">{customer.name.slice(0, 2).toUpperCase()}</div>
        <div className="field-meter-main-info">
          <small>Datos del suscriptor</small>
          <h2>{customer.name}</h2>
          <p><span>{customer.id}</span><span>{customer.address}</span><Badge status="Aktif" /></p>
        </div>
          <div className="meter-info-grid">
            <span><small>Zona</small><b>{customer.rt} / {customer.kampung}</b></span>
            <span><small>Última lectura</small><b>{numericPreviousMeter} m3</b></span>
            <span><small>Fecha de registro</small><b>{submittedAt}</b></span>
          </div>
        </section>

      <div className="field-meter-grid">
        <section className="panel meter-input-panel">
          <h3>Lectura del medidor</h3>
          <label>
            Lectura anterior (m³)
            <input
              disabled={!isFirstReading}
              min={0}
              onChange={(event) => setPreviousMeter(event.target.value)}
              type="number"
              placeholder={isFirstReading ? 'Lectura inicial del medidor' : undefined}
              value={previousMeter}
            />
            <small>{isFirstReading ? 'Primera lectura: por defecto 0; cámbiela si el medidor arrancó en otro número.' : 'Se toma de la lectura del periodo anterior.'}</small>
          </label>
          <MeterPhotoCapture
            drums={meterDrums}
            key={`${customer.id}-${photoKey}`}
            onPhoto={(blob) => { setPhoto(blob); setOcr(null) }}
            onUseSuggestion={(value, confidence) => { setCurrentMeter(String(value)); setOcr({ confidence, value }) }}
            previousMeter={isFirstReading ? null : numericPreviousMeter}
          />
          <label>
            Lectura actual (m³)
            <input
              min={numericPreviousMeter}
              onChange={(event) => setCurrentMeter(event.target.value)}
              type="number"
              placeholder="Número que marca el medidor"
              value={currentMeter}
            />
          </label>
          <label>
            Nota sobre la lectura anterior
            <textarea onChange={(event) => setMeterNote(event.target.value)} placeholder="Agregue una nota si la lectura anterior tuvo alguna novedad." value={meterNote} />
          </label>
          <p className="helper">Consumo: <strong>{usage} m³</strong></p>
        </section>

        <section className="panel invoice-summary-panel">
          <h3><Icon name="receipt" />Resumen de la factura</h3>
          <div className="invoice-summary-grid">
            <span><small>Lectura anterior</small><b>{numericPreviousMeter} m3</b></span>
            <span><small>Lectura actual</small><b>{numericMeter === null ? '-' : `${numericMeter} m3`}</b></span>
            <span><small>Consumo total</small><b>{usage} m3</b></span>
            <span><small>Mes facturado</small><b>{billingMonth}</b></span>
            <span><small>Valor del m³</small><b>{formatMoney(billingSettings.waterRate)} / m3</b></span>
            <span><small>Cargo fijo</small><b>{formatMoney(billingSettings.adminFee)}</b></span>
          </div>
          <div className="total-box">
            <span>Total</span>
            <strong>{formatMoney(total)}</strong>
          </div>
          <div className="button-group align-right">
            <button className="ghost small" onClick={() => setPage('field-dashboard')}>Cancelar</button>
            <button className="primary small" disabled={isSaving || hasRecordedThisMonth || !photo || numericMeter === null || numericMeter < numericPreviousMeter} onClick={() => void saveMeter()}>
              <Icon name="wallet" />
              {isSaving ? 'Guardando...' : 'Guardar y generar factura'}
            </button>
          </div>
          {!photo && !hasRecordedThisMonth && <p className="helper">Falta la foto del medidor: es obligatoria para guardar.</p>}
          {saveError && <p className="error-panel">{saveError}</p>}
          {savedMessage && !saveError && <p className="muted" role="status">{savedMessage}</p>}
        </section>
      </div>
    </>
  )
}

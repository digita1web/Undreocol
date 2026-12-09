import { useDeferredValue, useEffect, useState, type FormEvent } from 'react'
import { todayInColombia } from '../../../utils/locale'
import { Badge } from '../../../components/Badge'
import { Icon } from '../../../components/Icon'
import { PageHeader } from '../../../components/PageHeader'
import { StatCard } from '../../../components/StatCard'
import { TableCard } from '../../../components/TableCard'
import type { Customer, SetPage } from '../../../types'
import { MUNICIPIO_POR_DEFECTO, SECTOR_POR_DEFECTO } from '../../../utils/ubicacion'
import { createAdminCustomer, createWilayah, deleteAdminCustomer, getAdminCustomerPage, getAdminRegions, updateAdminCustomer, type ApiRegion } from '../services/adminApi'

type CustomersPageProps = {
  customers: Customer[]
  notify: (message: string) => void
  onAddCustomer: (customer: Customer) => void
  onDeleteCustomer: (customerId: string) => void
  onUpdateCustomer: (customer: Customer) => void
  setPage: SetPage
}

type CustomerForm = {
  id: string
  name: string
  address: string
  area: string
  dusunId?: number
  rtId?: number
  status: Customer['status']
  documentNumber?: string | null
  lote?: string | null
  meterSerial?: string | null
  meterManufacturedOn?: string | null
  contactPhone?: string | null
  contactEmail?: string | null
  contactConsentAt?: string | null
  officeConsent?: boolean
}

const defaultForm: CustomerForm = {
  id: '',
  name: '',
  address: '',
  area: '',
  dusunId: undefined,
  rtId: undefined,
  status: 'Aktif' as Customer['status'],
  documentNumber: '',
  lote: '',
  meterSerial: '',
  meterManufacturedOn: '',
  contactPhone: '',
  contactEmail: '',
  officeConsent: false,
}

export function CustomersPage({ notify, onAddCustomer, onDeleteCustomer, onUpdateCustomer, setPage }: CustomersPageProps) {
  const [isAddModalOpen, setIsAddModalOpen] = useState(false)
  const [editingCustomerId, setEditingCustomerId] = useState<string | null>(null)
  const [form, setForm] = useState(defaultForm)
  const [query, setQuery] = useState('')
  const [filters, setFilters] = useState({ dusun: '', status: '' })
  const [draftFilters, setDraftFilters] = useState(filters)
  const [apiError, setApiError] = useState<string | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  const [regions, setRegions] = useState<ApiRegion[]>([])
  const [pageNumber, setPageNumber] = useState(1)
  const [pageCustomers, setPageCustomers] = useState<Customer[]>([])
  const [totalCustomers, setTotalCustomers] = useState(0)
  const [summary, setSummary] = useState({ active: 0, attention: 0, total: 0 })
  const [reloadNonce, setReloadNonce] = useState(0)
  const [isWilayahModalOpen, setIsWilayahModalOpen] = useState(false)
  const [wilayahForm, setWilayahForm] = useState({ dusun: SECTOR_POR_DEFECTO, kampung: '', rt: '', rw: '' })
  const [isSavingWilayah, setIsSavingWilayah] = useState(false)
  const pageSize = 15
  const deferredQuery = useDeferredValue(query)
  const regionSource = regions
  const paginatedCustomers = pageCustomers
  const selectedDusun = form.area && !form.area.includes('/') ? form.area : parseCustomerArea(form.area).dusun
  const selectedRw = form.address.match(/^\[rw:([^\]]+)\]/)?.[1] ?? ''
  const selectedDusunRegions = regionSource.filter((region) => region.dusun === selectedDusun)
  const selectedRwOptions = Array.from(new Set(selectedDusunRegions.map((region) => region.rw)))
  const selectedRtRegions = selectedRw ? selectedDusunRegions.filter((region) => region.rw === selectedRw) : selectedDusunRegions

  useEffect(() => {
    const controller = new AbortController()

    async function loadRegions() {
      try {
        setRegions(await getAdminRegions(controller.signal))
        setApiError(null)
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') {
          return
        }

        setApiError(error instanceof Error ? error.message : 'No se pudieron cargar los suscriptores desde el servidor.')
      }
    }

    void loadRegions()

    return () => controller.abort()
  }, [reloadNonce])

  useEffect(() => {
    const controller = new AbortController()
    const selectedRegion = regions.find((region) => region.dusun === filters.dusun)
    void getAdminCustomerPage({
      dusunId: selectedRegion?.dusunId ?? selectedRegion?.dusun_id,
      page: pageNumber,
      perPage: pageSize,
      search: deferredQuery,
      status: filters.status as Customer['status'] | '',
    }, controller.signal).then((result) => {
      setPageCustomers(result.data)
      setTotalCustomers(result.total)
      setSummary(result.summary)
      setApiError(null)
    }).catch((error) => {
      if (error instanceof DOMException && error.name === 'AbortError') return
      setApiError(error instanceof Error ? error.message : 'No se pudieron cargar los suscriptores.')
    })

    return () => controller.abort()
  }, [deferredQuery, filters, pageNumber, regions, reloadNonce])

  function updateField<K extends keyof CustomerForm>(field: K, value: CustomerForm[K]) {
    setForm((currentForm) => ({ ...currentForm, [field]: value }))
  }

  async function submitCustomer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if (!form.dusunId || !selectedRw || !form.rtId) {
      notify('Seleccione sector, zona y manzana antes de guardar el suscriptor.')
      return
    }

    const original = editingCustomerId ? pageCustomers.find((item) => item.id === editingCustomerId) : undefined
    const cambioContacto = (form.contactPhone ?? '').trim() !== (original?.contactPhone ?? '') || (form.contactEmail ?? '').trim() !== (original?.contactEmail ?? '')
    if (cambioContacto && ((form.contactPhone ?? '').trim() || (form.contactEmail ?? '').trim()) && !form.officeConsent) {
      setApiError('Para guardar el celular o el correo, marque que el suscriptor lo autorizó (Ley 1581).')
      return
    }

    setIsSaving(true)
    setApiError(null)

    const nextCustomer = {
      id: form.id.trim() || `SUS-${String(summary.total + 1).padStart(3, '0')}`,
      name: form.name.trim(),
      address: form.address.replace(/^\[rw:[^\]]+\]\s*/, '').trim(),
      area: formatCustomerAreaFromForm(form, regionSource),
      dusunId: form.dusunId,
      rtId: form.rtId,
      status: form.status,
      documentNumber: (form.documentNumber ?? '').replace(/\D+/g, ''),
      lote: (form.lote ?? '').trim(),
      meterSerial: (form.meterSerial ?? '').replace(/\D+/g, ''),
      meterManufacturedOn: form.meterManufacturedOn || null,
      contactPhone: (form.contactPhone ?? '').trim(),
      contactEmail: (form.contactEmail ?? '').trim(),
      officeConsent: Boolean(form.officeConsent),
    }

    try {
      const savedCustomer = editingCustomerId
        ? await updateAdminCustomer(nextCustomer)
        : await createAdminCustomer(nextCustomer)

      if (editingCustomerId) {
        onUpdateCustomer(savedCustomer)
      } else {
        onAddCustomer(savedCustomer)
      }

      setForm(defaultForm)
      setEditingCustomerId(null)
      setIsAddModalOpen(false)
      setReloadNonce((value) => value + 1)
    } catch (error) {
      setApiError(error instanceof Error ? error.message : 'No se pudo guardar el suscriptor en el servidor.')
    } finally {
      setIsSaving(false)
    }
  }

  async function submitWilayah(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if (!wilayahForm.dusun.trim() || !wilayahForm.rw.trim() || !wilayahForm.rt.trim() || !wilayahForm.kampung.trim()) {
      notify('Complete sector, zona, manzana y barrio.')
      return
    }

    setIsSavingWilayah(true)
    try {
      await createWilayah(wilayahForm)
      notify('Zona agregada.')
      setWilayahForm({ dusun: SECTOR_POR_DEFECTO, kampung: '', rt: '', rw: '' })
      setIsWilayahModalOpen(false)
      setReloadNonce((value) => value + 1)
    } catch (error) {
      notify(error instanceof Error ? error.message : 'No se pudo guardar la zona.')
    } finally {
      setIsSavingWilayah(false)
    }
  }

  async function removeCustomer(customer: Customer) {
    setApiError(null)

    try {
      await deleteAdminCustomer(customer.id)
      onDeleteCustomer(customer.id)
      setReloadNonce((value) => value + 1)
    } catch (error) {
      setApiError(error instanceof Error ? error.message : 'No se pudo eliminar el suscriptor en el servidor.')
    }
  }

  function openEditCustomer(customer: Customer) {
    const area = parseCustomerArea(customer.area)
    setEditingCustomerId(customer.id)
    setForm({
      ...customer,
      address: `[rw:${area.rw}] ${customer.address.replace(/^\[rw:[^\]]+\]\s*/, '')}`,
      dusunId: customer.dusunId,
      rtId: customer.rtId,
      officeConsent: false,
    })
    setApiError(null)
    setIsAddModalOpen(true)
  }

  return (
    <>
      <PageHeader
        action={
          <div className="button-group">
            <button className="ghost" onClick={() => setIsWilayahModalOpen(true)} type="button">
              <Icon name="map" />
              Zonas
            </button>
            <button className="primary" onClick={() => { setEditingCustomerId(null); setForm(defaultForm); setApiError(null); setIsAddModalOpen(true) }}>
              <Icon name="plus" />
              Agregar suscriptor
            </button>
          </div>
        }
        subtitle="Administre los suscriptores del acueducto"
        title="Suscriptores"
      />
      <section className="stat-grid three compact-summary-cards">
        <StatCard stat={{ label: 'Total de suscriptores', value: String(summary.total), tone: 'blue' }} />
        <StatCard stat={{ label: 'Suscriptores activos', value: String(summary.active), tone: 'green' }} />
        <StatCard stat={{ label: 'Requieren atención', value: String(summary.attention), tone: 'orange' }} />
      </section>
      {apiError && !isAddModalOpen && (
        <section className="error-panel compact-error" role="alert">
          <strong>No se pudo completar</strong>
          <p>{apiError}</p>
        </section>
      )}
      <section className="filter-bar compact-filter">
        <label className="search-field full-search">
          <Icon name="search" />
          <input onChange={(event) => setQuery(event.target.value)} placeholder="Buscar por código, nombre, dirección o zona..." value={query} />
        </label>
        <select className="input-select compact-select" onChange={(event) => setDraftFilters({ ...draftFilters, dusun: event.target.value })} value={draftFilters.dusun}>
          <option value="">Todos los sectores</option>
          {Array.from(new Set(regions.map((unit) => unit.dusun))).map((dusun) => <option key={dusun}>{dusun}</option>)}
        </select>
        <select className="input-select compact-select" onChange={(event) => setDraftFilters({ ...draftFilters, status: event.target.value })} value={draftFilters.status}>
          <option value="">Todos los estados</option>
          <option value="Aktif">Activo</option>
          <option value="Menunggak">En mora</option>
          <option value="Nonaktif">Inactivo</option>
        </select>
        <button className="primary small" onClick={() => { setFilters(draftFilters); setPageNumber(1) }}>Aplicar filtro</button>
      </section>
      <TableCard
        footer={`Mostrando ${paginatedCustomers.length} de ${totalCustomers} suscriptores`}
        pagination={{ onPageChange: setPageNumber, page: pageNumber, pageSize, total: totalCustomers }}
      >
        <thead>
          <tr>
            <th>Código</th>
            <th>Nombre</th>
            <th>Sector</th>
            <th>Manzana</th>
            <th>Barrio</th>
            <th>Estado</th>
            <th>Acciones</th>
            <th>Detalle</th>
          </tr>
        </thead>
        <tbody>
          {paginatedCustomers.map((customer) => {
            const area = parseCustomerArea(customer.area)

            return (
              <tr key={customer.id}>
                <td><strong>{customer.id}</strong></td>
                <td>{customer.name}</td>
                <td>{area.dusun}</td>
                <td>{area.rt}</td>
                <td>{area.kampung}</td>
                <td><Badge status={customer.status} /></td>
                <td className="icon-action-cell">
                  <button aria-label={`Editar ${customer.name}`} className="icon-btn table-icon-action" onClick={() => openEditCustomer(customer)} type="button">
                    <Icon name="edit" />
                  </button>
                  <button aria-label={`Eliminar ${customer.name}`} className="icon-btn table-icon-action danger-icon-action" onClick={() => void removeCustomer(customer)} type="button">
                    <Icon name="trash" />
                  </button>
                </td>
                <td>
                  <button
                    className="link detail-link"
                    onClick={() => {
                      sessionStorage.setItem('pamsimas-selected-customer', JSON.stringify(customer))
                      setPage('customer-detail')
                    }}
                  >
                    Ver detalle
                  </button>
                </td>
              </tr>
            )
          })}
        </tbody>
      </TableCard>
      {isAddModalOpen && (
        <div className="modal-backdrop" role="presentation">
          <form className="modal customer-modal" onSubmit={submitCustomer}>
            {/* El motivo del rechazo se muestra AQUÍ: con la ventana abierta, lo de atrás no se lee. */}
            <div className="modal-head">
              <div>
                <h2>{editingCustomerId ? 'Editar suscriptor' : 'Agregar suscriptor'}</h2>
                <p>{editingCustomerId ? 'Escriba los datos del suscriptor.' : 'El código del suscriptor se asigna automáticamente al guardar.'}</p>
              </div>
              <button className="icon-btn" onClick={() => { setIsAddModalOpen(false); setEditingCustomerId(null); setForm(defaultForm); setApiError(null) }} type="button">
                <Icon name="close" />
              </button>
            </div>
            {apiError && <p className="error-panel" data-testid="customer-form-error" role="alert">{apiError}</p>}
            <div className="modal-grid">
              {editingCustomerId && (
                <label>
                  Código
                  <input disabled value={form.id} />
                </label>
              )}
              <label>
                Nombre
                <input
                  onChange={(event) => updateField('name', event.target.value)}
                  placeholder="Nombre completo del suscriptor"
                  required
                  value={form.name}
                />
              </label>
              <label>
                Cédula{editingCustomerId ? '' : ' (obligatoria)'}
                <input
                  inputMode="numeric"
                  onChange={(event) => updateField('documentNumber', event.target.value)}
                  pattern="[0-9 .]{5,15}"
                  placeholder="Ej.: 1.023.456.789"
                  required={!editingCustomerId}
                  title="De 5 a 11 dígitos"
                  value={form.documentNumber ?? ''}
                />
              </label>
              <label>
                Dirección
                <input
                  onChange={(event) => updateField('address', `${selectedRw ? `[rw:${selectedRw}] ` : ''}${event.target.value}`)}
                  placeholder="Número de casa / referencia"
                  required
                  value={form.address.replace(/^\[rw:[^\]]+\]\s*/, '')}
                />
              </label>
              <label>
                Sector
                <select
                  className="input-select"
                  onChange={(event) => {
                    setForm((currentForm) => ({
                      ...currentForm,
                      address: currentForm.address.replace(/^\[rw:[^\]]+\]\s*/, ''),
                      area: event.target.value,
                      dusunId: undefined,
                      rtId: undefined,
                    }))
                  }}
                  required
                  value={selectedDusun === '-' ? '' : selectedDusun}
                >
                  <option value="">Seleccione sector</option>
                  {Array.from(new Set(regionSource.map((region) => region.dusun))).map((dusun) => <option key={dusun}>{dusun}</option>)}
                </select>
              </label>
              <label>
                Zona
                <select
                  className="input-select"
                  disabled={!selectedDusun || selectedDusun === '-'}
                  onChange={(event) => {
                    setForm((currentForm) => ({
                      ...currentForm,
                      address: `[rw:${event.target.value}] ${currentForm.address.replace(/^\[rw:[^\]]+\]\s*/, '')}`,
                      rtId: undefined,
                    }))
                  }}
                  required
                  value={selectedRw}
                >
                  <option value="">Seleccione zona</option>
                  {selectedRwOptions.map((rw) => <option key={rw}>{rw}</option>)}
                </select>
              </label>
              <label>
                Manzana / barrio
                <select
                  className="input-select"
                  disabled={!selectedRw}
                  onChange={(event) => {
                    const region = regionSource.find((item) => item.id === Number(event.target.value))
                    updateField('rtId', region?.id)
                    updateField('dusunId', region ? getDusunIdForRegion(region, regionSource) : undefined)
                    updateField('area', region ? formatRegionLabel(region) : selectedDusun)
                  }}
                  required
                  value={form.rtId ?? ''}
                >
                  <option value="">Seleccione manzana / barrio</option>
                  {selectedRtRegions.map((region) => (
                    <option key={region.id} value={region.id}>
                      {region.rt} - {region.kampung} - {region.households} casas
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Estado
                <select
                  className="input-select"
                  onChange={(event) => updateField('status', event.target.value as Customer['status'])}
                  value={form.status}
                >
                  <option value="Aktif">Activo</option>
                  <option value="Menunggak">En mora</option>
                  <option value="Nonaktif">Inactivo</option>
                </select>
              </label>
              <label>
                Lote
                <input maxLength={30} onChange={(event) => updateField('lote', event.target.value)} placeholder="Ej.: 7" value={form.lote ?? ''} />
              </label>
              <label>
                Serie del medidor
                <input inputMode="numeric" onChange={(event) => updateField('meterSerial', event.target.value)} pattern="[0-9 ]{6,17}" placeholder="Ej.: 26 012680" title="La que está impresa debajo de la fecha, en la carátula del medidor" value={form.meterSerial ?? ''} />
              </label>
              <label>
                Fecha de fabricación del medidor
                <input max={todayInColombia()} onChange={(event) => updateField('meterManufacturedOn', event.target.value)} type="date" value={form.meterManufacturedOn ?? ''} />
              </label>
              <label>
                Celular WhatsApp
                <input inputMode="tel" onChange={(event) => updateField('contactPhone', event.target.value)} placeholder="300 123 4567" type="tel" value={form.contactPhone ?? ''} />
              </label>
              <label>
                Correo (opcional)
                <input inputMode="email" onChange={(event) => updateField('contactEmail', event.target.value)} placeholder="usuario@correo.com" type="email" value={form.contactEmail ?? ''} />
              </label>
              <label className="checkbox-line">
                <input checked={Boolean(form.officeConsent)} onChange={(event) => updateField('officeConsent', event.target.checked)} type="checkbox" />
                {form.contactConsentAt && !form.officeConsent
                  ? 'Ya autorizó sus datos. Marque solo si cambió el celular o el correo y volvió a autorizar.'
                  : 'El suscriptor autorizó guardar su celular o correo para enviarle el recibo (Ley 1581).'}
              </label>
            </div>
            <div className="modal-foot">
              <span className="helper">Los datos se guardan en el servidor. Si no hay conexión, verá un mensaje de error.</span>
              <button className="ghost" onClick={() => { setIsAddModalOpen(false); setEditingCustomerId(null); setForm(defaultForm); setApiError(null) }} type="button">
                Cancelar
              </button>
              <button className="primary" disabled={isSaving} type="submit">
                {isSaving ? 'Guardando...' : 'Guardar suscriptor'}
              </button>
            </div>
          </form>
        </div>
      )}

      {isWilayahModalOpen && (
        <div className="modal-backdrop" role="presentation">
          <form className="modal" onSubmit={submitWilayah}>
            <div className="modal-head">
              <div>
                <h2>Zonas</h2>
                <p>Agregue sectores, zonas, manzanas y barrios para usarlos en el formulario de suscriptores.</p>
              </div>
              <button className="icon-btn" onClick={() => setIsWilayahModalOpen(false)} type="button">
                <Icon name="close" />
              </button>
            </div>
            <div className="modal-grid">
              <label>
                Sector
                <input
                  list="wilayah-dusun-options"
                  onChange={(event) => setWilayahForm((current) => ({ ...current, dusun: event.target.value }))}
                  placeholder={`Ejemplo: ${SECTOR_POR_DEFECTO}`}
                  required
                  value={wilayahForm.dusun}
                />
                <datalist id="wilayah-dusun-options">
                  {Array.from(new Set(regionSource.map((region) => region.dusun))).map((dusun) => <option key={dusun} value={dusun} />)}
                </datalist>
              </label>
              <label>
                Zona
                <input
                  onChange={(event) => setWilayahForm((current) => ({ ...current, rw: event.target.value }))}
                  placeholder="Ejemplo: Zona 1"
                  required
                  value={wilayahForm.rw}
                />
              </label>
              <label>
                Manzana
                <input
                  onChange={(event) => setWilayahForm((current) => ({ ...current, rt: event.target.value }))}
                  placeholder="Ejemplo: Manzana 1"
                  required
                  value={wilayahForm.rt}
                />
              </label>
              <label>
                Barrio
                <input
                  onChange={(event) => setWilayahForm((current) => ({ ...current, kampung: event.target.value }))}
                  placeholder="Nombre del barrio"
                  required
                  value={wilayahForm.kampung}
                />
              </label>
            </div>
            <div className="modal-foot">
              <span className="helper">Ubicación: {MUNICIPIO_POR_DEFECTO}. Si el sector o la zona ya existe, escriba exactamente el mismo nombre para no duplicarlo.</span>
              <button className="ghost" onClick={() => setIsWilayahModalOpen(false)} type="button">
                Cancelar
              </button>
              <button className="primary" disabled={isSavingWilayah} type="submit">
                {isSavingWilayah ? 'Guardando...' : 'Guardar zona'}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  )
}

function parseCustomerArea(area: string) {
  const [location = '', kampung = '-'] = area.split(' - ')
  const parts = location.split('/').map((part) => part.trim())

  return {
    dusun: parts[0] || '-',
    kampung: kampung || '-',
    rt: parts[2] || '-',
    rw: parts[1] || '',
  }
}

function formatRegionLabel(region: ApiRegion) {
  return `${region.dusun} / ${region.rw} / ${region.rt} - ${region.kampung}`
}

function formatCustomerAreaFromForm(form: CustomerForm, regions: ApiRegion[]) {
  const region = regions.find((item) => item.id === form.rtId)

  if (!region) {
    return form.area.trim()
  }

  return formatRegionLabel(region)
}

function getDusunIdForRegion(region: ApiRegion, regions: ApiRegion[]) {
  const sameDusun = regions.find((item) => item.dusun === region.dusun)

  return sameDusun?.dusunId ?? sameDusun?.dusun_id ?? region.dusunId ?? region.dusun_id ?? undefined
}

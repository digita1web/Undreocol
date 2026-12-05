import { useEffect, useEffectEvent, useMemo, useState, type FormEvent } from 'react'
import { Badge } from '../../../components/Badge'
import { Icon } from '../../../components/Icon'
import { PageHeader } from '../../../components/PageHeader'
import { PhotoCropModal } from '../../../components/PhotoCropModal'
import { PhotoPicker } from '../../../components/PhotoPicker'
import { StatCard } from '../../../components/StatCard'
import { TableCard } from '../../../components/TableCard'
import type { Officer, SetPage } from '../../../types'
import { MUNICIPIO_POR_DEFECTO, SECTOR_POR_DEFECTO } from '../../../utils/ubicacion'
import {
  createAdminOfficer,
  getAdminOfficers,
  createWilayah,
getAdminRegions,
  updateAdminOfficer,
  type ApiRegion,
} from '../services/adminApi'
import { buildPaginationSummary } from '../../../utils/pagination'
import { TemporaryPasswordModal } from '../../../components/TemporaryPasswordModal'

type OfficersPageProps = {
  onAddOfficer: (officer: Officer) => void
  officers: Officer[]
  onSelectOfficer: (officerId: string) => void
  setPage: SetPage
}

type OfficerForm = {
  backendId?: number
  id: string
  name: string
  phone: string
  photoUrl?: string
  regionIds: number[]
  status: Officer['status']
  username: string
}

const defaultOfficerForm: OfficerForm = {
  id: '',
  name: '',
  phone: '',
  regionIds: [],
  status: 'Aktif',
  username: '',
}

export function OfficersPage({ officers, onAddOfficer, onSelectOfficer, setPage }: OfficersPageProps) {
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [editingOfficerId, setEditingOfficerId] = useState<string | null>(null)
  const [form, setForm] = useState(defaultOfficerForm)
  const [query, setQuery] = useState('')
  const [filters, setFilters] = useState({ dusun: '', status: '' })
  const [draftFilters, setDraftFilters] = useState(filters)
  const [regions, setRegions] = useState<ApiRegion[]>([])
  const [apiError, setApiError] = useState<string | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  const [photoDraftUrl, setPhotoDraftUrl] = useState<string | null>(null)
  const [croppedPhoto, setCroppedPhoto] = useState<Blob | null>(null)
  const [createdCredentials, setCreatedCredentials] = useState<{ name: string; password: string; username: string } | null>(null)
  const [selectedDusun, setSelectedDusun] = useState('')
  const [selectedRw, setSelectedRw] = useState('')
  const [selectedRtId, setSelectedRtId] = useState('')
  const [pageNumber, setPageNumber] = useState(1)
  const [reloadTick, setReloadTick] = useState(0)
  const [isNewZoneOpen, setIsNewZoneOpen] = useState(false)
  const [newZone, setNewZone] = useState({ dusun: SECTOR_POR_DEFECTO, kampung: '', rt: '', rw: '' })
  const [isCreatingZone, setIsCreatingZone] = useState(false)
  const pageSize = 15
  const regionSource = regions
  const availableDusun = Array.from(new Set(regionSource.map((region) => region.dusun)))
  const selectedRegions = regionSource.filter((region) => form.regionIds.includes(region.id))
  const assignedCustomers = selectedRegions.reduce((total, region) => total + region.households, 0)
  const assignedRegionIds = useMemo(() => collectAssignedRegionIds(officers, editingOfficerId), [editingOfficerId, officers])

  const filteredOfficers = useMemo(() => {
    const loweredQuery = query.toLowerCase()

    return officers.filter((officer) => {
      const officerAreas = officer.areas?.length ? officer.areas : [officer.area]
      const queryMatches = [officer.name, officer.username, officer.phone, ...officerAreas].join(' ').toLowerCase().includes(loweredQuery)
      const dusunMatches = filters.dusun ? officerAreas.some((area) => area.includes(filters.dusun)) : true
      const statusMatches = filters.status ? officer.status === filters.status : true

      return queryMatches && dusunMatches && statusMatches
    })
  }, [filters, officers, query])
  const paginatedOfficers = filteredOfficers.slice((pageNumber - 1) * pageSize, pageNumber * pageSize)
  const selectedDusunRegions = regionSource.filter((region) => region.dusun === selectedDusun)
  const availableRw = Array.from(new Set(selectedDusunRegions.map((region) => region.rw)))
  const selectedRwRegions = selectedRw ? selectedDusunRegions.filter((region) => region.rw === selectedRw) : []

  const addLoadedOfficer = useEffectEvent(onAddOfficer)

  useEffect(() => {
    const controller = new AbortController()

    async function loadOfficers() {
      try {
        const [apiRegions, apiOfficers] = await Promise.all([
          getAdminRegions(controller.signal),
          getAdminOfficers(controller.signal),
        ])

        setRegions(apiRegions)
        apiOfficers.forEach(addLoadedOfficer)
        setApiError(null)
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') {
          return
        }

        setApiError(error instanceof Error ? error.message : 'No se pudieron cargar los lectores desde el servidor.')
      }
    }

    void loadOfficers()

    return () => controller.abort()
  }, [reloadTick])

  function openCreateModal() {
    setIsModalOpen(true)
    setEditingOfficerId(null)
    setCroppedPhoto(null)
    setPhotoDraftUrl(null)
    setForm({ ...defaultOfficerForm, regionIds: [] })
    setSelectedDusun('')
    setSelectedRw('')
    setSelectedRtId('')
  }

  function openEditModal(officer: Officer) {
    setIsModalOpen(true)
    setEditingOfficerId(officer.id)
    setCroppedPhoto(null)
    setPhotoDraftUrl(null)
    setForm({
      backendId: officer.backendId,
      id: officer.id,
      name: officer.name,
      phone: officer.phone,
      photoUrl: officer.photoUrl,
      regionIds: officer.regionIds ?? [],
      status: officer.status,
      username: officer.username,
    })
    setSelectedDusun('')
    setSelectedRw('')
    setSelectedRtId('')
  }

  function updateField<K extends keyof OfficerForm>(field: K, value: OfficerForm[K]) {
    setForm((currentForm) => ({ ...currentForm, [field]: value }))
  }

  function toggleRegion(region: ApiRegion) {
    if (assignedRegionIds.has(region.id) && !form.regionIds.includes(region.id)) {
      return
    }

    setForm((currentForm) => {
      const exists = currentForm.regionIds.includes(region.id)
      const nextRegionIds = exists
        ? currentForm.regionIds.filter((regionId) => regionId !== region.id)
        : [...currentForm.regionIds, region.id]

      return { ...currentForm, regionIds: nextRegionIds }
    })
  }

  function addSelectedRegion() {
    const region = regionSource.find((item) => item.id === Number(selectedRtId))

    if (!region) {
      return
    }

    toggleRegion(region)
    setSelectedRtId('')
  }

  async function createAndAddZone() {
    const zone = { dusun: newZone.dusun.trim(), kampung: newZone.kampung.trim(), rt: newZone.rt.trim(), rw: newZone.rw.trim() }

    if (!zone.dusun || !zone.rw || !zone.rt || !zone.kampung) {
      setApiError('Escriba el sector, la zona, la manzana y el barrio para crear la zona nueva.')
      return
    }

    setIsCreatingZone(true)
    setApiError(null)

    try {
      await createWilayah(zone)
      const freshRegions = await getAdminRegions()
      const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
      const created = freshRegions.find((region) => same(region.dusun, zone.dusun) && same(region.rw, zone.rw) && same(region.rt, zone.rt) && same(region.kampung, zone.kampung))

      setRegions(freshRegions)
      if (created && !assignedRegionIds.has(created.id) && !form.regionIds.includes(created.id)) {
        setForm((currentForm) => ({ ...currentForm, regionIds: [...currentForm.regionIds, created.id] }))
      }
      setNewZone({ dusun: zone.dusun, kampung: '', rt: '', rw: zone.rw })
      setIsNewZoneOpen(false)
    } catch (error) {
      setApiError(error instanceof Error ? error.message : 'No se pudo crear la zona.')
    } finally {
      setIsCreatingZone(false)
    }
  }

  async function submitOfficer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setIsSaving(true)
    setApiError(null)

    // Si eligió la manzana pero olvidó pulsar «Agregar», se agrega sola al guardar.
    const pendingRegion = regionSource.find((region) => region.id === Number(selectedRtId))
    const canAddPending = pendingRegion && !form.regionIds.includes(pendingRegion.id) && !assignedRegionIds.has(pendingRegion.id)
    const finalRegions = canAddPending ? [...selectedRegions, pendingRegion] : selectedRegions

    const nextOfficer: Officer = {
      area: finalRegions.map(formatRegionArea)[0] ?? '-',
      areas: finalRegions.map(formatRegionArea),
      backendId: form.backendId,
      customers: finalRegions.reduce((total, region) => total + region.households, 0),
      dusun: Array.from(new Set(finalRegions.map((region) => region.dusun))).join(', '),
      id: form.id,
      kampung: finalRegions.map((region) => region.kampung).join(', '),
      name: form.name,
      phone: form.phone,
      photoUrl: form.photoUrl,
      regionIds: finalRegions.map((region) => region.id),
      rt: finalRegions.map((region) => region.rt).join(', '),
      rw: Array.from(new Set(finalRegions.map((region) => region.rw))).join(', '),
      status: form.status,
      username: form.username,
    }

    try {
      const savedOfficer = editingOfficerId
        ? await updateAdminOfficer(nextOfficer, croppedPhoto)
        : await createAdminOfficer(nextOfficer, croppedPhoto)

      onAddOfficer(savedOfficer)
      if (savedOfficer.temporaryPassword) {
        setCreatedCredentials({ name: savedOfficer.name, password: savedOfficer.temporaryPassword, username: savedOfficer.username })
      }
      setEditingOfficerId(null)
      setIsModalOpen(false)
      setForm(defaultOfficerForm)
      setReloadTick((tick) => tick + 1) // vuelve a pedir lectores y zonas al servidor
    } catch (error) {
      setApiError(error instanceof Error ? error.message : 'No se pudo guardar el lector en el servidor.')
    } finally {
      setIsSaving(false)
    }
  }

  function handlePhotoSelected(file?: File) {
    if (!file) {
      return
    }

    if (file.size > 2 * 1024 * 1024) {
      setApiError('La foto del lector puede pesar máximo 2 MB.')
      return
    }

    setPhotoDraftUrl(URL.createObjectURL(file))
  }

  return (
    <>
      <PageHeader
        action={<button className="primary" onClick={openCreateModal}><Icon name="plus" />Agregar lector</button>}
        subtitle="Administre las cuentas de los lectores y sus zonas; los suscriptores de esas zonas se les asignan automáticamente."
        title="Lectores"
      />
      <section className="stat-grid three compact-summary-cards tiny-summary-cards">
        <StatCard stat={{ label: 'Total de lectores', value: String(officers.length), tone: 'blue' }} />
        <StatCard stat={{ label: 'Lectores activos', value: String(officers.filter((officer) => officer.status === 'Aktif').length), tone: 'green' }} />
        <StatCard stat={{ label: 'Zonas asignadas', value: String(regionSource.length), tone: 'orange' }} />
      </section>
      {apiError && (
        <section className="error-panel compact-error">
          <strong>El servidor no está sincronizado por completo</strong>
          <p>{apiError}</p>
        </section>
      )}
      <section className="filter-bar compact-filter">
        <label className="search-field full-search">
          <Icon name="search" />
          <input onChange={(event) => setQuery(event.target.value)} placeholder="Buscar lector, usuario, celular, sector, manzana o barrio..." value={query} />
        </label>
        <select className="input-select compact-select" onChange={(event) => setDraftFilters({ ...draftFilters, dusun: event.target.value })} value={draftFilters.dusun}>
          <option value="">Todos los sectores</option>
          {availableDusun.map((dusun) => <option key={dusun}>{dusun}</option>)}
        </select>
        <select className="input-select compact-select" onChange={(event) => setDraftFilters({ ...draftFilters, status: event.target.value })} value={draftFilters.status}>
          <option value="">Todos los estados</option>
          <option value="Aktif">Activo</option>
          <option value="Nonaktif">Inactivo</option>
        </select>
        <button className="primary small" onClick={() => { setFilters(draftFilters); setPageNumber(1) }}>Aplicar filtro</button>
      </section>
      <TableCard
        className="officers-table"
        footer={buildPaginationSummary(pageNumber, pageSize, filteredOfficers.length, 'lectores')}
        pagination={{ onPageChange: setPageNumber, page: pageNumber, pageSize, total: filteredOfficers.length }}
      >
        <thead>
          <tr><th>Lector</th><th>Cuenta</th><th>Sector</th><th>Zona/Manzana</th><th>Barrio</th><th>Suscriptores</th><th>Estado</th><th>Acciones</th></tr>
        </thead>
        <tbody>
          {paginatedOfficers.map((officer) => (
            <tr key={officer.id}>
              <td>
                <div className="officer-mini">
                  {officer.photoUrl ? <img alt={officer.name} className="tiny-avatar image-avatar" src={officer.photoUrl} /> : <span className="avatar tiny-avatar">{officer.name.slice(0, 2).toUpperCase()}</span>}
                  <span><strong>{officer.name}</strong><small>ID: {officer.id}</small></span>
                </div>
              </td>
              <td>{officer.username}</td>
              <td>{officer.dusun || '-'}</td>
              <td>{officer.rw || '-'} / {officer.rt || '-'}</td>
              <td>{officer.kampung || '-'}</td>
              <td>{officer.customers} casas</td>
              <td><Badge status={officer.status} /></td>
              <td className="action-cell officer-actions">
                <button className="link" onClick={() => openEditModal(officer)}>Editar</button>
                <button className="link" onClick={() => { onSelectOfficer(officer.id); setPage('officer-detail') }}>Detalle</button>
              </td>
            </tr>
          ))}
        </tbody>
      </TableCard>
      {isModalOpen && (
        <div className="modal-backdrop" role="presentation">
          <form className="modal customer-modal" onSubmit={submitOfficer}>
            <div className="modal-head">
              <div>
                <h2>{editingOfficerId ? 'Editar zonas del lector' : 'Agregar lector'}</h2>
                <p>Al crear el lector se genera una contraseña temporal que se muestra una sola vez; el lector la cambia al ingresar. El celular ya no es la contraseña.</p>
              </div>
              <button className="icon-btn" onClick={() => { setIsModalOpen(false); setEditingOfficerId(null); setForm(defaultOfficerForm) }} type="button">
                <Icon name="close" />
              </button>
            </div>
            <div className="modal-grid officer-modal-grid">
              <label>Nombre<input required onChange={(event) => updateField('name', event.target.value)} value={form.name} /></label>
              <label>Usuario<input required onChange={(event) => updateField('username', event.target.value)} value={form.username} /></label>
              <label>Celular<input required onChange={(event) => updateField('phone', event.target.value)} value={form.phone} /></label>
              <label>
                Estado
                <select className="input-select" onChange={(event) => updateField('status', event.target.value as Officer['status'])} value={form.status}>
                  <option value="Aktif">Activo</option>
                  <option value="Nonaktif">Inactivo</option>
                </select>
              </label>
              <PhotoPicker
                hint="JPG/PNG, máx. 2 MB"
                id="officer-photo"
                label="Foto del lector"
                onSelect={(file) => void handlePhotoSelected(file)}
                placeholder={form.name.slice(0, 2).toUpperCase() || 'PT'}
                previewSrc={form.photoUrl}
              />
              <div className="assignment-preview assignment-checklist">
                <b>Zonas asignadas</b>
                <div className="assignment-picker">
                  <label>
                    Sector
                    <select className="input-select" onChange={(event) => { setSelectedDusun(event.target.value); setSelectedRw(''); setSelectedRtId('') }} value={selectedDusun}>
                      <option value="">Seleccione sector</option>
                      {availableDusun.map((dusun) => <option key={dusun}>{dusun}</option>)}
                    </select>
                  </label>
                  <label>
                    Zona
                    <select className="input-select" disabled={!selectedDusun} onChange={(event) => { setSelectedRw(event.target.value); setSelectedRtId('') }} value={selectedRw}>
                      <option value="">Seleccione zona</option>
                      {availableRw.map((rw) => <option key={rw}>{rw}</option>)}
                    </select>
                  </label>
                  <label>
                    Manzana / barrio
                    <select className="input-select" disabled={!selectedRw} onChange={(event) => setSelectedRtId(event.target.value)} value={selectedRtId}>
                      <option value="">Seleccione manzana / barrio</option>
                      {selectedRwRegions.map((region) => {
                        const isTaken = assignedRegionIds.has(region.id) && !form.regionIds.includes(region.id)

                        return (
                          <option disabled={isTaken} key={region.id} value={region.id}>
                            {region.rt} - {region.kampung} - {isTaken ? 'ya asignada' : `${region.households} casas`}
                          </option>
                        )
                      })}
                    </select>
                  </label>
                  <button className="ghost small" disabled={!selectedRtId} onClick={addSelectedRegion} type="button">
                    <Icon name="plus" />
                    Agregar
                  </button>
                </div>
                <div className="new-zone-box">
                  <button className="ghost small" onClick={() => setIsNewZoneOpen((open) => !open)} type="button">
                    <Icon name="plus" />
                    {isNewZoneOpen ? 'Cerrar' : 'Crear zona nueva (escribirla)'}
                  </button>
                  {isNewZoneOpen && (
                    <div className="assignment-picker">
                      <label>
                        Sector
                        <input list="officer-new-sector" onChange={(event) => setNewZone((current) => ({ ...current, dusun: event.target.value }))} placeholder={`Ejemplo: ${SECTOR_POR_DEFECTO}`} value={newZone.dusun} />
                        <datalist id="officer-new-sector">
                          {availableDusun.map((dusun) => <option key={dusun} value={dusun} />)}
                        </datalist>
                      </label>
                      <label>
                        Zona
                        <input onChange={(event) => setNewZone((current) => ({ ...current, rw: event.target.value }))} placeholder="Ejemplo: Zona 1" value={newZone.rw} />
                      </label>
                      <label>
                        Manzana
                        <input onChange={(event) => setNewZone((current) => ({ ...current, rt: event.target.value }))} placeholder="Ejemplo: Manzana 1" value={newZone.rt} />
                      </label>
                      <label>
                        Barrio
                        <input onChange={(event) => setNewZone((current) => ({ ...current, kampung: event.target.value }))} placeholder="Nombre del barrio" value={newZone.kampung} />
                      </label>
                      <button className="primary small" disabled={isCreatingZone} onClick={() => void createAndAddZone()} type="button">
                        {isCreatingZone ? 'Creando...' : 'Crear y agregar'}
                      </button>
                      <small>Ubicación: {MUNICIPIO_POR_DEFECTO}. Si el sector o la zona ya existe, escriba el mismo nombre para no duplicarla.</small>
                    </div>
                  )}
                </div>
                <div className="selected-area-list">
                  {selectedRegions.length === 0 && <small>{selectedRtId ? 'Pulse «Agregar» para asignar esta manzana (o guarde: se agrega sola).' : 'Falta una zona: elija sector, zona y manzana, y pulse «Agregar».'}</small>}
                  {selectedRegions.map((region) => (
                    <span className="area-chip selected-area-chip" key={region.id}>
                      {region.dusun} / {region.rw} / {region.rt} - {region.kampung}
                      <button onClick={() => toggleRegion(region)} type="button">x</button>
                    </span>
                  ))}
                </div>
                <strong>Total: {assignedCustomers} casas</strong>
              </div>
            </div>
            {apiError && <p className="field-error" role="alert">{apiError}</p>}
            <div className="modal-foot">
              <span className="helper">Las zonas en gris no se pueden elegir porque ya están asignadas a otro lector activo.</span>
              <button className="ghost" onClick={() => { setIsModalOpen(false); setEditingOfficerId(null); setForm(defaultOfficerForm) }} type="button">Cancelar</button>
              <button className="primary" disabled={isSaving || (form.regionIds.length === 0 && !selectedRtId)} title={form.regionIds.length === 0 && !selectedRtId ? 'Primero asigne al menos una zona' : undefined} type="submit">{isSaving ? 'Guardando...' : 'Guardar lector'}</button>
            </div>
          </form>
        </div>
      )}
      {photoDraftUrl && (
        <PhotoCropModal
          description="Arrastre la foto para ubicarla; use la rueda del mouse para acercar o alejar."
          imageUrl={photoDraftUrl}
          onApply={({ blob, dataUrl }) => {
            setCroppedPhoto(blob)
            updateField('photoUrl', dataUrl)
            setPhotoDraftUrl(null)
          }}
          onCancel={() => setPhotoDraftUrl(null)}
          title="Recortar foto"
        />
      )}
      {createdCredentials && <TemporaryPasswordModal name={createdCredentials.name} onClose={() => setCreatedCredentials(null)} password={createdCredentials.password} username={createdCredentials.username} />}
    </>
  )
}

function collectAssignedRegionIds(officers: Officer[], editingOfficerId: string | null) {
  const regionIds = new Set<number>()

  officers
    .filter((officer) => officer.status === 'Aktif' && officer.id !== editingOfficerId)
    .forEach((officer) => officer.regionIds?.forEach((regionId) => regionIds.add(regionId)))

  return regionIds
}

function formatRegionArea(region: ApiRegion) {
  return `${region.dusun} / ${region.rw} / ${region.rt} - ${region.kampung}`
}

import { useEffect, useRef, useState } from 'react'
import { Icon } from '../../../components/Icon'
import { PageHeader } from '../../../components/PageHeader'
import type { SetPage } from '../../../types'
import type { PublicMapSettings } from '../../publik/data/publicData'
import { PublicMapGuideSection } from '../../publik/components/PublicMapGuideSection'

export function PublicMapSettingsPage({
  mapSettings,
  notify,
  onSave,
  setPage,
}: {
  mapSettings: PublicMapSettings
  notify: (message: string) => void
  onSave: (settings: PublicMapSettings, imageFile?: File | null) => Promise<void>
  setPage: SetPage
}) {
  const [draft, setDraftState] = useState(mapSettings)
  const [pendingImageFile, setPendingImageFile] = useState<File | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  // Same rationale as PamsimasProfilePage: keep adopting fresh prop data
  // until the admin edits, then stop so a background refresh can't wipe out
  // unsaved changes.
  const isEditing = useRef(false)
  const setDraft: typeof setDraftState = (value) => { isEditing.current = true; setDraftState(value) }

  useEffect(() => {
    if (!isEditing.current) setDraftState(mapSettings)
  }, [mapSettings])

  return (
    <>
      <button className="back-link" onClick={() => setPage('public-home')} type="button">
        <Icon name="back" />
        Ver sitio público
      </button>
      <PageHeader
        action={
          <div className="button-group">
            <button
              className="ghost"
              onClick={() => {
                isEditing.current = false
                setDraftState(mapSettings)
                setPendingImageFile(null)
                notify('Se descartaron los cambios sin guardar.')
              }}
              type="button"
            >
              Descartar cambios
            </button>
            <button
              className="primary"
              disabled={isSaving}
              onClick={async () => {
                setIsSaving(true)
                try {
                  await onSave(draft, pendingImageFile)
                  setPendingImageFile(null)
                  notify('Sitio público actualizado.')
                } catch (error) {
                  notify(error instanceof Error ? error.message : 'No se pudo guardar el sitio público.')
                } finally {
                  setIsSaving(false)
                }
              }}
              type="button"
            >
              {isSaving ? 'Guardando...' : 'Guardar'}
            </button>
          </div>
        }
        subtitle="Administre la imagen del mapa, la guía y el contacto de WhatsApp para los usuarios."
        title="Mapa público de la red"
      />

      <div className="public-map-admin-page">
        <section className="panel map-preview-admin">
          <div className="map-preview-admin__header">
            <h3>Vista previa del sitio público</h3>
            <p>Así se verá antes de guardar y publicar.</p>
          </div>
          <PublicMapGuideSection mapSettings={draft} previewMode />
        </section>

        <div className="detail-grid public-map-admin-grid">
          <section className="panel">
            <div className="panel-title">
              <h3 className="strong-section-title">Imagen del mapa</h3>
              <Icon name="map" />
            </div>
            <div className="form-grid settings-form public-map-settings-form">
              <label>
                Título de la sección
                <input value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} />
              </label>
              <label>
                Descripción de la sección
                <textarea rows={4} value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} />
              </label>
              <label>
                Cobertura del servicio
                <textarea rows={3} value={draft.coverage} onChange={(event) => setDraft({ ...draft, coverage: event.target.value })} />
              </label>
              <label>
                Subir imagen del mapa
                <input
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(event) => {
                  const file = event.target.files?.[0]
                  if (!file) return
                  setPendingImageFile(file)

                  const reader = new FileReader()
                    reader.onload = () => {
                      const uploadedImage = reader.result

                      if (typeof uploadedImage === 'string') {
                        setDraft((current) => ({ ...current, image: uploadedImage }))
                      }
                    }
                    reader.readAsDataURL(file)
                  }}
                  type="file"
                />
              </label>
              <label>
                Nota bajo el mapa
                <textarea rows={3} value={draft.mapNote} onChange={(event) => setDraft({ ...draft, mapNote: event.target.value })} />
              </label>
            </div>
            <div className="button-group">
              <button
                className="ghost"
                onClick={() => {
                  setDraft((current) => ({ ...current, image: mapSettings.image }))
                  setPendingImageFile(null)
                }}
                type="button"
              >
                Descartar imagen nueva
              </button>
            </div>
          </section>

          <section className="panel">
            <div className="panel-title">
              <h3>Guía y contacto</h3>
              <Icon name="phone" />
            </div>
            <div className="form-grid settings-form public-map-settings-form">
              <label>
                Título de la guía
                <input value={draft.guideTitle} onChange={(event) => setDraft({ ...draft, guideTitle: event.target.value })} />
              </label>
              <label>
                Descripción de la guía
                <textarea rows={3} value={draft.guideDescription} onChange={(event) => setDraft({ ...draft, guideDescription: event.target.value })} />
              </label>
              <label>
                Texto de contacto
                <input value={draft.contactLabel} onChange={(event) => setDraft({ ...draft, contactLabel: event.target.value })} />
              </label>
              <label>
                Número o enlace de WhatsApp
                <input value={draft.contactWhatsapp} onChange={(event) => setDraft({ ...draft, contactWhatsapp: event.target.value })} />
              </label>
            </div>
            <div className="public-map-guide-editor">
              <div className="public-map-guide-editor__head">
                <div>
                  <h4>Pasos numerados</h4>
                  <p>Cada paso se muestra en orden en el sitio público.</p>
                </div>
                <button
                  className="ghost small"
                  onClick={() =>
                    setDraft((current) => ({
                      ...current,
                      guideSteps: [...current.guideSteps, ''],
                    }))
                  }
                  type="button"
                >
                  Agregar paso
                </button>
              </div>
              <div className="public-map-guide-editor__list">
                {draft.guideSteps.map((step, index) => (
                  <div className="public-map-guide-editor__item" key={`guide-step-${index + 1}`}>
                    <span className="public-map-guide-editor__number">{index + 1}</span>
                    <input
                      onChange={(event) =>
                        setDraft((current) => ({
                          ...current,
                          guideSteps: current.guideSteps.map((item, itemIndex) => (itemIndex === index ? event.target.value : item)),
                        }))
                      }
                      placeholder={`Paso ${index + 1}`}
                      value={step}
                    />
                    <button
                      className="icon-btn"
                      disabled={draft.guideSteps.length <= 1}
                      onClick={() =>
                        setDraft((current) => ({
                          ...current,
                          guideSteps: current.guideSteps.filter((_, itemIndex) => itemIndex !== index),
                        }))
                      }
                      type="button"
                    >
                      <Icon name="close" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </section>
        </div>
      </div>
    </>
  )
}

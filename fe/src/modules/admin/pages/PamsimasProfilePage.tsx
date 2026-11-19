import { useEffect, useRef, useState } from 'react'
import { Icon } from '../../../components/Icon'
import { PageHeader } from '../../../components/PageHeader'
import {
  type PublicMember,
  type PublicProfileContent,
  type PublicServiceCard,
} from '../../publik/data/publicData'
import { type PublicFaqItem } from '../services/adminApi'

type AdminCropState = {
  imageUrl: string
  offsetX: number
  offsetY: number
  scale: number
}

async function renderCrop(crop: AdminCropState, canvas: HTMLCanvasElement) {
  const image = await loadImage(crop.imageUrl)
  const context = canvas.getContext('2d')
  const size = Math.min(canvas.width, canvas.height)

  if (!context) return

  context.clearRect(0, 0, canvas.width, canvas.height)
  context.save()
  context.beginPath()
  context.rect(0, 0, size, size)
  context.clip()
  context.fillStyle = '#e9f4fb'
  context.fillRect(0, 0, size, size)

  const baseSize = Math.max(size, size * (image.height / image.width)) * crop.scale
  const drawWidth = image.width >= image.height ? baseSize * (image.width / image.height) : baseSize
  const drawHeight = image.height > image.width ? baseSize * (image.height / image.width) : baseSize
  const x = (size - drawWidth) / 2 + crop.offsetX
  const y = (size - drawHeight) / 2 + crop.offsetY

  context.drawImage(image, x, y, drawWidth, drawHeight)
  context.restore()
}

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = reject
    image.src = src
  })
}

function normalizeServiceCards(cards: PublicServiceCard[]) {
  const fallbackCards: PublicServiceCard[] = [
    { desc: 'Mapa de la red, suscriptores y novedades del servicio a la vista de todos.', icon: 'drop', title: 'Servicio transparente' },
    { desc: 'Facturas, entregas y gastos registrados en orden para vigilar la caja.', icon: 'money', title: 'Caja bajo control' },
    { desc: 'Administración y lectores trabajan con los mismos datos.', icon: 'shield', title: 'Operación ordenada' },
  ]
  return Array.from({ length: 3 }, (_, index) => cards[index] ?? fallbackCards[index])
}

export function PamsimasProfilePage({
  faqs: initialFaqs,
  members: initialMembers,
  notify,
  onSave,
  onSaveFaqs,
  profile: initialProfile,
  serviceCards: initialServiceCards,
}: {
  faqs: PublicFaqItem[]
  members: PublicMember[]
  notify: (message: string) => void
  onSave: (payload: { members: PublicMember[]; profile: PublicProfileContent; serviceCards: PublicServiceCard[] }) => Promise<void>
  onSaveFaqs: (faqs: PublicFaqItem[]) => Promise<void>
  profile: PublicProfileContent
  serviceCards: PublicServiceCard[]
}) {
  const [profile, setProfileState] = useState<PublicProfileContent>(initialProfile)
  const [whyCards, setWhyCardsState] = useState<PublicServiceCard[]>(() => normalizeServiceCards(initialServiceCards))
  const [members, setMembersState] = useState<PublicMember[]>(initialMembers)
  const [faqs, setFaqsState] = useState<PublicFaqItem[]>(initialFaqs)
  const [isProfileSaving, setIsProfileSaving] = useState(false)
  const [memberCrop, setMemberCrop] = useState<{ crop: AdminCropState; memberIndex: number } | null>(null)
  const memberCropCanvasRef = useRef<HTMLCanvasElement | null>(null)

  const isEditing = useRef(false)
  const setProfile: typeof setProfileState = (value) => { isEditing.current = true; setProfileState(value) }
  const setWhyCards: typeof setWhyCardsState = (value) => { isEditing.current = true; setWhyCardsState(value) }
  const setMembers: typeof setMembersState = (value) => { isEditing.current = true; setMembersState(value) }
  const setFaqs: typeof setFaqsState = (value) => { isEditing.current = true; setFaqsState(value) }

  useEffect(() => { if (!isEditing.current) setProfileState(initialProfile) }, [initialProfile])
  useEffect(() => { if (!isEditing.current) setWhyCardsState(normalizeServiceCards(initialServiceCards)) }, [initialServiceCards])
  useEffect(() => { if (!isEditing.current) setMembersState(initialMembers) }, [initialMembers])
  useEffect(() => { if (!isEditing.current) setFaqsState(initialFaqs) }, [initialFaqs])
  useEffect(() => { if (memberCrop && memberCropCanvasRef.current) void renderCrop(memberCrop.crop, memberCropCanvasRef.current) }, [memberCrop])

  return (
    <>
      <PageHeader
        action={
          <button
            className="primary"
            onClick={async () => {
              setIsProfileSaving(true)
              try {
                await Promise.all([
                  onSave({ members, profile, serviceCards: normalizeServiceCards(whyCards) }),
                  onSaveFaqs(faqs),
                ])
                notify('Perfil público guardado.')
              } catch (error) {
                notify(error instanceof Error ? error.message : 'No se pudo guardar el perfil público.')
              } finally {
                setIsProfileSaving(false)
              }
            }}
            disabled={isProfileSaving}
            type="button"
          >
            {isProfileSaving ? 'Guardando...' : 'Guardar perfil público'}
          </button>
        }
        subtitle="Esta información es la que se muestra en el sitio público."
        title="Perfil público"
      />
      <section className="profile-editor-layout profile-public-admin-layout profile-editor-single">
        <div className="profile-edit-panel profile-public-admin-form">
          <article className="panel">
            <div className="panel-title">
              <div>
                <h3>Perfil del acueducto</h3>
                <p>Textos principales del perfil público y del pie de página.</p>
              </div>
            </div>
            <div className="form-grid two-columns profile-admin-form-grid">
              <label>Título de la página<input onChange={(e) => setProfile({ ...profile, title: e.target.value })} value={profile.title} /></label>
              <label>Año de fundación<input onChange={(e) => setProfile({ ...profile, established: e.target.value })} value={profile.established} /></label>
              <label className="profile-admin-span-full">Descripción<textarea onChange={(e) => setProfile({ ...profile, description: e.target.value })} rows={5} value={profile.description} /></label>
              <label>Nombre de la organización<input onChange={(e) => setProfile({ ...profile, name: e.target.value })} value={profile.name} /></label>
              <label>Dirección de la oficina<input onChange={(e) => setProfile({ ...profile, address: e.target.value })} value={profile.address} /></label>
              <label>Horario de atención<input onChange={(e) => setProfile({ ...profile, officeHoursTime: e.target.value })} value={profile.officeHoursTime} /></label>
              <label>Días de atención<input onChange={(e) => setProfile({ ...profile, officeHoursDays: e.target.value })} value={profile.officeHoursDays} /></label>
              <label>Texto de contacto (pie de página)<input onChange={(e) => setProfile({ ...profile, contactLabel: e.target.value })} value={profile.contactLabel} /></label>
              <label>WhatsApp (pie de página)<input onChange={(e) => setProfile({ ...profile, contactWhatsapp: e.target.value })} value={profile.contactWhatsapp} /></label>
            </div>
          </article>

          <article className="panel faq-admin-panel">
            <div className="panel-title">
              <div>
                <h3>Preguntas frecuentes</h3>
                <p>Preguntas y respuestas que ven los usuarios.</p>
              </div>
              <button className="ghost small" onClick={() => setFaqs((current) => [...current, { answer: '', id: `faq-${Date.now()}`, question: '' }])} type="button">
                <Icon name="plus" /> Agregar pregunta
              </button>
            </div>
            <div className="faq-admin-list">
              {faqs.map((faq, index) => (
                <article className="faq-admin-item" key={faq.id}>
                  <label>Pregunta<input onChange={(e) => setFaqs((current) => current.map((item, i) => i === index ? { ...item, question: e.target.value } : item))} value={faq.question} /></label>
                  <label>Respuesta<textarea onChange={(e) => setFaqs((current) => current.map((item, i) => i === index ? { ...item, answer: e.target.value } : item))} rows={4} value={faq.answer} /></label>
                  <button className="danger-link" onClick={() => setFaqs((current) => current.filter((item) => item.id !== faq.id))} type="button">Eliminar pregunta</button>
                </article>
              ))}
            </div>
          </article>

          <article className="panel">
            <div className="panel-title">
              <div>
                <h3>¿Por qué nuestro servicio?</h3>
                <p>Siempre son tres tarjetas para no cambiar el diseño.</p>
              </div>
            </div>
            <div className="profile-admin-card-list">
              {whyCards.map((card, index) => (
                <div className="faq-admin-item profile-admin-soft-field" key={`service-card-${index}`}>
                  <label>Judul Card {index + 1}<input onChange={(e) => setWhyCards((current) => current.map((item, i) => i === index ? { ...item, title: e.target.value } : item))} value={card.title} /></label>
                  <label>Deskripsi Card {index + 1}<textarea onChange={(e) => setWhyCards((current) => current.map((item, i) => i === index ? { ...item, desc: e.target.value } : item))} rows={4} value={card.desc} /></label>
                </div>
              ))}
            </div>
          </article>

          <article className="panel">
            <div className="panel-title">
              <div>
                <h3>Junta directiva</h3>
                <p>Puede agregar o quitar integrantes según lo que quiera mostrar.</p>
              </div>
              <button className="ghost small" onClick={() => setMembers([...members, { description: '', id: `member-${Date.now()}`, name: '', role: '' }])} type="button">
                <Icon name="plus" /> Agregar integrante
              </button>
            </div>
            <div className="profile-admin-member-list">
              {members.map((member, index) => (
                <div className="faq-admin-item profile-admin-soft-field" key={`${member.id}-${index}`}>
                  <div className="profile-admin-member-head">
                    <strong>Pengurus {index + 1}</strong>
                    <button className="danger-link" onClick={() => setMembers((current) => current.filter((_, i) => i !== index))} type="button">Eliminar</button>
                  </div>
                  <label>
                    Foto
                    {member.image && <img className="member-upload-preview" alt={`Preview ${member.name || `pengurus ${index + 1}`}`} src={member.image} />}
                    <input accept="image/*" onChange={(event) => {
                      const file = event.target.files?.[0]
                      if (!file) return
                      if (file.size > 2 * 1024 * 1024) { notify('La foto puede pesar máximo 2 MB.'); return }
                      setMemberCrop({ crop: { imageUrl: URL.createObjectURL(file), offsetX: 0, offsetY: 0, scale: 1 }, memberIndex: index })
                    }} type="file" />
                  </label>
                  <label>Nombre<input onChange={(e) => setMembers((current) => current.map((item, i) => i === index ? { ...item, name: e.target.value } : item))} placeholder="Nombre del integrante" value={member.name} /></label>
                  <label>Cargo<input onChange={(e) => setMembers((current) => current.map((item, i) => i === index ? { ...item, role: e.target.value } : item))} placeholder="Jabatan" value={member.role} /></label>
                  <label>Funciones<textarea onChange={(e) => setMembers((current) => current.map((item, i) => i === index ? { ...item, description: e.target.value } : item))} placeholder="Descripción breve de sus funciones" rows={4} value={member.description} /></label>
                </div>
              ))}
            </div>
          </article>
        </div>
      </section>
      {memberCrop && (
        <div className="modal-backdrop" role="presentation">
          <div className="modal compact-modal crop-modal">
            <div className="modal-head">
              <div><h2>Ajustar foto</h2><p>Mueva y acerque hasta que la cara quede en el centro.</p></div>
              <button className="icon-btn" onClick={() => setMemberCrop(null)} type="button"><Icon name="close" /></button>
            </div>
            <div className="modal-grid one-column">
              <canvas className="crop-canvas square-canvas" height={260} ref={memberCropCanvasRef} width={260} />
              <label>Zoom<input max="2.2" min="0.7" onChange={(e) => setMemberCrop({ ...memberCrop, crop: { ...memberCrop.crop, scale: Number(e.target.value) } })} step="0.05" type="range" value={memberCrop.crop.scale} /></label>
              <label>Mover horizontal<input max="100" min="-100" onChange={(e) => setMemberCrop({ ...memberCrop, crop: { ...memberCrop.crop, offsetX: Number(e.target.value) } })} type="range" value={memberCrop.crop.offsetX} /></label>
              <label>Mover vertical<input max="100" min="-100" onChange={(e) => setMemberCrop({ ...memberCrop, crop: { ...memberCrop.crop, offsetY: Number(e.target.value) } })} type="range" value={memberCrop.crop.offsetY} /></label>
            </div>
            <div className="modal-foot">
              <button className="ghost" onClick={() => setMemberCrop(null)} type="button">Cancelar</button>
              <button className="primary" onClick={() => {
                const canvas = document.createElement('canvas')
                canvas.height = 480
                canvas.width = 480
                void renderCrop(memberCrop.crop, canvas).then(() => {
                  const image = canvas.toDataURL('image/jpeg', 0.88)
                  setMembers((current) => current.map((item, i) => i === memberCrop.memberIndex ? { ...item, image } : item))
                  setMemberCrop(null)
                })
              }} type="button">Usar foto</button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
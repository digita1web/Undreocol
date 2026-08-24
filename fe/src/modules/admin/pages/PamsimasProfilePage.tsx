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
    { desc: 'Peta jalur, data pelanggan, dan catatan layanan ditampilkan agar warga mudah memahami kondisi PAMSIMAS.', icon: 'drop', title: 'Layanan air terbaca jelas' },
    { desc: 'Pencatatan tagihan, setoran, dan pengeluaran dibuat rapi supaya kas lebih mudah diawasi.', icon: 'money', title: 'Kas mudah diawasi' },
    { desc: 'Admin dan petugas memakai data yang sama sehingga proses lapangan lebih tertib.', icon: 'shield', title: 'Operasional lebih tertib' },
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
                notify('Profil publik berhasil disimpan.')
              } catch (error) {
                notify(error instanceof Error ? error.message : 'Profil publik gagal disimpan.')
              } finally {
                setIsProfileSaving(false)
              }
            }}
            disabled={isProfileSaving}
            type="button"
          >
            {isProfileSaving ? 'Menyimpan...' : 'Simpan Profil Publik'}
          </button>
        }
        subtitle="Profil ini menjadi sumber informasi yang ditampilkan di website publik."
        title="Profile Publik"
      />
      <section className="profile-editor-layout profile-public-admin-layout profile-editor-single">
        <div className="profile-edit-panel profile-public-admin-form">
          <article className="panel">
            <div className="panel-title">
              <div>
                <h3>Section Profil Publik</h3>
                <p>Bagian ini mengatur teks utama yang tampil pada halaman profil publik dan footer.</p>
              </div>
            </div>
            <div className="form-grid two-columns profile-admin-form-grid">
              <label>Judul Halaman Publik<input onChange={(e) => setProfile({ ...profile, title: e.target.value })} value={profile.title} /></label>
              <label>Tahun Berdiri<input onChange={(e) => setProfile({ ...profile, established: e.target.value })} value={profile.established} /></label>
              <label className="profile-admin-span-full">Deskripsi Profil<textarea onChange={(e) => setProfile({ ...profile, description: e.target.value })} rows={5} value={profile.description} /></label>
              <label>Nama Lembaga<input onChange={(e) => setProfile({ ...profile, name: e.target.value })} value={profile.name} /></label>
              <label>Alamat Kantor<input onChange={(e) => setProfile({ ...profile, address: e.target.value })} value={profile.address} /></label>
              <label>Jam Operasional<input onChange={(e) => setProfile({ ...profile, officeHoursTime: e.target.value })} value={profile.officeHoursTime} /></label>
              <label>Hari Operasional<input onChange={(e) => setProfile({ ...profile, officeHoursDays: e.target.value })} value={profile.officeHoursDays} /></label>
              <label>Label Kontak Footer<input onChange={(e) => setProfile({ ...profile, contactLabel: e.target.value })} value={profile.contactLabel} /></label>
              <label>Nomor WhatsApp Footer<input onChange={(e) => setProfile({ ...profile, contactWhatsapp: e.target.value })} value={profile.contactWhatsapp} /></label>
            </div>
          </article>

          <article className="panel faq-admin-panel">
            <div className="panel-title">
              <div>
                <h3>FAQ Website Publik</h3>
                <p>Kelola pertanyaan dan jawaban yang ditampilkan kepada warga.</p>
              </div>
              <button className="ghost small" onClick={() => setFaqs((current) => [...current, { answer: '', id: `faq-${Date.now()}`, question: '' }])} type="button">
                <Icon name="plus" /> Tambah FAQ
              </button>
            </div>
            <div className="faq-admin-list">
              {faqs.map((faq, index) => (
                <article className="faq-admin-item" key={faq.id}>
                  <label>Pertanyaan<input onChange={(e) => setFaqs((current) => current.map((item, i) => i === index ? { ...item, question: e.target.value } : item))} value={faq.question} /></label>
                  <label>Jawaban<textarea onChange={(e) => setFaqs((current) => current.map((item, i) => i === index ? { ...item, answer: e.target.value } : item))} rows={4} value={faq.answer} /></label>
                  <button className="danger-link" onClick={() => setFaqs((current) => current.filter((item) => item.id !== faq.id))} type="button">Hapus FAQ</button>
                </article>
              ))}
            </div>
          </article>

          <article className="panel">
            <div className="panel-title">
              <div>
                <h3>Kenapa harus layanan kami?</h3>
                <p>Tetap tiga card agar struktur section publik tidak berubah.</p>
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
                <h3>Pengurus Publik</h3>
                <p>Jumlah pengurus fleksibel, bisa dikurangi atau ditambah sesuai kebutuhan tampilan publik.</p>
              </div>
              <button className="ghost small" onClick={() => setMembers([...members, { description: '', id: `member-${Date.now()}`, name: '', role: '' }])} type="button">
                <Icon name="plus" /> Tambah Pengurus
              </button>
            </div>
            <div className="profile-admin-member-list">
              {members.map((member, index) => (
                <div className="faq-admin-item profile-admin-soft-field" key={`${member.id}-${index}`}>
                  <div className="profile-admin-member-head">
                    <strong>Pengurus {index + 1}</strong>
                    <button className="danger-link" onClick={() => setMembers((current) => current.filter((_, i) => i !== index))} type="button">Hapus</button>
                  </div>
                  <label>
                    Foto Pengurus
                    {member.image && <img className="member-upload-preview" alt={`Preview ${member.name || `pengurus ${index + 1}`}`} src={member.image} />}
                    <input accept="image/*" onChange={(event) => {
                      const file = event.target.files?.[0]
                      if (!file) return
                      if (file.size > 2 * 1024 * 1024) { notify('Ukuran foto pengurus maksimal 2MB.'); return }
                      setMemberCrop({ crop: { imageUrl: URL.createObjectURL(file), offsetX: 0, offsetY: 0, scale: 1 }, memberIndex: index })
                    }} type="file" />
                  </label>
                  <label>Nama Pengurus<input onChange={(e) => setMembers((current) => current.map((item, i) => i === index ? { ...item, name: e.target.value } : item))} placeholder="Nama pengurus" value={member.name} /></label>
                  <label>Jabatan<input onChange={(e) => setMembers((current) => current.map((item, i) => i === index ? { ...item, role: e.target.value } : item))} placeholder="Jabatan" value={member.role} /></label>
                  <label>Deskripsi Tugas<textarea onChange={(e) => setMembers((current) => current.map((item, i) => i === index ? { ...item, description: e.target.value } : item))} placeholder="Deskripsi singkat tugas pengurus" rows={4} value={member.description} /></label>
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
              <div><h2>Atur Foto Pengurus</h2><p>Geser dan zoom sampai wajah berada di tengah kotak.</p></div>
              <button className="icon-btn" onClick={() => setMemberCrop(null)} type="button"><Icon name="close" /></button>
            </div>
            <div className="modal-grid one-column">
              <canvas className="crop-canvas square-canvas" height={260} ref={memberCropCanvasRef} width={260} />
              <label>Zoom<input max="2.2" min="0.7" onChange={(e) => setMemberCrop({ ...memberCrop, crop: { ...memberCrop.crop, scale: Number(e.target.value) } })} step="0.05" type="range" value={memberCrop.crop.scale} /></label>
              <label>Geser Horizontal<input max="100" min="-100" onChange={(e) => setMemberCrop({ ...memberCrop, crop: { ...memberCrop.crop, offsetX: Number(e.target.value) } })} type="range" value={memberCrop.crop.offsetX} /></label>
              <label>Geser Vertikal<input max="100" min="-100" onChange={(e) => setMemberCrop({ ...memberCrop, crop: { ...memberCrop.crop, offsetY: Number(e.target.value) } })} type="range" value={memberCrop.crop.offsetY} /></label>
            </div>
            <div className="modal-foot">
              <button className="ghost" onClick={() => setMemberCrop(null)} type="button">Batal</button>
              <button className="primary" onClick={() => {
                const canvas = document.createElement('canvas')
                canvas.height = 480
                canvas.width = 480
                void renderCrop(memberCrop.crop, canvas).then(() => {
                  const image = canvas.toDataURL('image/jpeg', 0.88)
                  setMembers((current) => current.map((item, i) => i === memberCrop.memberIndex ? { ...item, image } : item))
                  setMemberCrop(null)
                })
              }} type="button">Gunakan Foto</button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { Icon } from '../../../components/Icon'
import { PageHeader } from '../../../components/PageHeader'
import { PasswordInput } from '../../../components/PasswordInput'
import { getAdminAccount, saveAdminAccount } from '../services/adminApi'
import { requestOtp, resetPasswordWithOtp } from '../../../app/services/authService'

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

export function AdminAccountPage({ notify }: { notify: (message: string) => void }) {
  const storedAccount = { avatar: 'AU', email: 'admin@pamsimas.local', gender: 'Perempuan', name: 'Admin Utama', photo: '', username: 'admin' }
  const [name, setName] = useState(storedAccount.name)
  const [username, setUsername] = useState(storedAccount.username)
  const [email, setEmail] = useState(storedAccount.email)
  const [gender, setGender] = useState(storedAccount.gender)
  const [avatar, setAvatar] = useState(storedAccount.avatar)
  const [photo, setPhoto] = useState(storedAccount.photo)
  const [isPasswordPanelOpen, setIsPasswordPanelOpen] = useState(false)
  const [otpStep, setOtpStep] = useState<'request' | 'reset'>('request')
  const [otpCode, setOtpCode] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [passwordConfirmation, setPasswordConfirmation] = useState('')
  const [isOtpBusy, setIsOtpBusy] = useState(false)
  const [otpInfo, setOtpInfo] = useState('')
  const [photoDraft, setPhotoDraft] = useState<AdminCropState | null>(null)
  const cropCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const avatarOptions = ['AU', 'ADM', 'OPS', 'AIR']
  const notifyAccount = useEffectEvent(notify)

  useEffect(() => {
    const controller = new AbortController()
    void getAdminAccount(controller.signal).then((account) => {
      setAvatar(account.avatar)
      setEmail(account.email)
      setGender(account.gender)
      setName(account.name)
      setPhoto(account.photo)
      setUsername(account.username)
    }).catch((error) => {
      if (error instanceof DOMException && error.name === 'AbortError') return
      notifyAccount(error instanceof Error ? error.message : 'Akun admin gagal dimuat.')
    })
    return () => controller.abort()
  }, [])

  useEffect(() => {
    if (!photoDraft || !cropCanvasRef.current) return
    renderCrop(photoDraft, cropCanvasRef.current)
  }, [photoDraft])

  async function saveAccount() {
    try {
      const savedAccount = await saveAdminAccount({ avatar, email, gender, name, photo, username })
      setAvatar(savedAccount.avatar)
      setEmail(savedAccount.email)
      setGender(savedAccount.gender)
      setName(savedAccount.name)
      setPhoto(savedAccount.photo)
      setUsername(savedAccount.username)
      notify('Akun admin berhasil diperbarui.')
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Akun admin gagal diperbarui.')
    }
  }

  function openPasswordPanel() {
    setIsPasswordPanelOpen(true)
    setOtpStep('request')
    setOtpCode('')
    setNewPassword('')
    setPasswordConfirmation('')
    setOtpInfo('')
  }

  async function sendPasswordOtp() {
    if (!email.trim()) {
      notify('Lengkapi email akun terlebih dahulu sebelum mengganti password.')
      return
    }
    setIsOtpBusy(true)
    try {
      const message = await requestOtp(email.trim())
      setOtpInfo(message)
      setOtpStep('reset')
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Kode OTP gagal dikirim.')
    } finally {
      setIsOtpBusy(false)
    }
  }

  async function submitPasswordOtp() {
    if (newPassword.length < 8) {
      notify('Password baru minimal 8 karakter.')
      return
    }
    if (newPassword !== passwordConfirmation) {
      notify('Konfirmasi password baru tidak sesuai.')
      return
    }
    setIsOtpBusy(true)
    try {
      const message = await resetPasswordWithOtp(email.trim(), otpCode.trim(), newPassword, passwordConfirmation)
      notify(message)
      setIsPasswordPanelOpen(false)
      setOtpCode('')
      setNewPassword('')
      setPasswordConfirmation('')
      setOtpInfo('')
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Password gagal diperbarui.')
    } finally {
      setIsOtpBusy(false)
    }
  }

  return (
    <>
      <PageHeader subtitle="Kelola identitas akun yang sedang login." title="Akun Admin" />
      <section className="field-profile-clean">
        <article className="panel field-profile-summary">
          <div className="field-profile-photo">
            {photo ? <img alt={name} src={photo} /> : <span>{avatar}</span>}
            <input accept="image/*" onChange={(event) => {
              const file = event.target.files?.[0]
              if (!file) return
              if (file.size > 2 * 1024 * 1024) { notify('Ukuran foto maksimal 2MB.'); return }
              setPhotoDraft({ imageUrl: URL.createObjectURL(file), offsetX: 0, offsetY: 0, scale: 1 })
            }} type="file" />
          </div>
          <div>
            <h2>{name}</h2>
            <p>Administrator PAMSIMAS</p>
            <div className="profile-chip-row">
              <span>Aktif</span>
              <span>{gender}</span>
              <span>Pengelola Sistem</span>
            </div>
          </div>
        </article>
        <article className="panel account-edit-form">
          <label>Nama Lengkap<input onChange={(e) => setName(e.target.value)} value={name} /></label>
          <label>Username<input onChange={(e) => setUsername(e.target.value)} value={username} /></label>
          <label>Email<input onChange={(e) => setEmail(e.target.value)} value={email} /></label>
          <label>
            Jenis Kelamin
            <select className="input-select" onChange={(e) => setGender(e.target.value)} value={gender}>
              <option>Perempuan</option>
              <option>Laki-laki</option>
            </select>
          </label>
          <div className="avatar-picker">
            <span>Avatar Bawaan</span>
            <div>
              {avatarOptions.map((option) => (
                <button className={avatar === option ? 'avatar-option active' : 'avatar-option'} key={option} onClick={() => setAvatar(option)} type="button">
                  {option}
                </button>
              ))}
            </div>
          </div>
          <button className="primary" onClick={() => void saveAccount()} type="button">Simpan Akun</button>
          {!isPasswordPanelOpen ? (
            <button className="ghost" onClick={openPasswordPanel} type="button">Ganti Password via OTP Email</button>
          ) : (
            <>
              <p className="muted">Kode OTP akan dikirim ke <strong>{email || 'email akun ini'}</strong>.</p>
              {otpStep === 'request' ? (
                <button className="primary" disabled={isOtpBusy} onClick={() => void sendPasswordOtp()} type="button">
                  {isOtpBusy ? 'Mengirim...' : 'Kirim Kode OTP'}
                </button>
              ) : (
                <>
                  {otpInfo && <p className="muted">{otpInfo}</p>}
                  <label>Kode OTP<input maxLength={6} onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))} placeholder="123456" value={otpCode} /></label>
                  <label>Password Baru<PasswordInput onChange={setNewPassword} placeholder="Minimal 8 karakter" value={newPassword} /></label>
                  <label>Konfirmasi Password<PasswordInput onChange={setPasswordConfirmation} placeholder="Ulangi password baru" value={passwordConfirmation} /></label>
                  <button className="ghost" disabled={isOtpBusy} onClick={() => void sendPasswordOtp()} type="button">Kirim Ulang Kode</button>
                  <button className="primary" disabled={isOtpBusy} onClick={() => void submitPasswordOtp()} type="button">
                    {isOtpBusy ? 'Menyimpan...' : 'Simpan Password Baru'}
                  </button>
                </>
              )}
              <button className="ghost" onClick={() => setIsPasswordPanelOpen(false)} type="button">Batal</button>
            </>
          )}
        </article>
      </section>
      {photoDraft && (
        <div className="modal-backdrop" role="presentation">
          <div className="modal compact-modal crop-modal">
            <div className="modal-head">
              <div><h2>Crop Avatar Admin</h2><p>Atur posisi gambar agar avatar tampil kotak dan rapi.</p></div>
              <button className="icon-btn" onClick={() => setPhotoDraft(null)} type="button"><Icon name="close" /></button>
            </div>
            <canvas className="crop-canvas square-canvas" height={220} ref={cropCanvasRef} width={220} />
            <label>Zoom<input max="2.2" min="0.7" onChange={(e) => setPhotoDraft({ ...photoDraft, scale: Number(e.target.value) })} step="0.05" type="range" value={photoDraft.scale} /></label>
            <label>Geser X<input max="80" min="-80" onChange={(e) => setPhotoDraft({ ...photoDraft, offsetX: Number(e.target.value) })} step="1" type="range" value={photoDraft.offsetX} /></label>
            <label>Geser Y<input max="80" min="-80" onChange={(e) => setPhotoDraft({ ...photoDraft, offsetY: Number(e.target.value) })} step="1" type="range" value={photoDraft.offsetY} /></label>
            <div className="modal-foot">
              <button className="ghost" onClick={() => setPhotoDraft(null)} type="button">Batal</button>
              <button className="primary" onClick={() => {
                const canvas = document.createElement('canvas')
                renderCrop(photoDraft, canvas).then(() => {
                  canvas.toBlob((blob) => {
                    if (!blob) return
                    setPhoto(canvas.toDataURL('image/png'))
                    setPhotoDraft(null)
                  }, 'image/png')
                })
              }} type="button">Gunakan Foto</button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
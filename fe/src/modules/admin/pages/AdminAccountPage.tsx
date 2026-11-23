import { useEffect, useEffectEvent, useState } from 'react'
import { PageHeader } from '../../../components/PageHeader'
import { PasswordInput } from '../../../components/PasswordInput'
import { PhotoCropModal } from '../../../components/PhotoCropModal'
import { getAdminAccount, saveAdminAccount } from '../services/adminApi'
import { changePassword } from '../../../app/services/authService'
import { statusLabel } from '../../../utils/locale'

export function AdminAccountPage({ notify }: { notify: (message: string) => void }) {
  const storedAccount = { avatar: 'AU', email: 'admin@acueducto.local', gender: 'Perempuan', name: 'Administrador', photo: '', username: 'admin' }
  const [name, setName] = useState(storedAccount.name)
  const [username, setUsername] = useState(storedAccount.username)
  const [email, setEmail] = useState(storedAccount.email)
  const [gender, setGender] = useState(storedAccount.gender)
  const [avatar, setAvatar] = useState(storedAccount.avatar)
  const [photo, setPhoto] = useState(storedAccount.photo)
  const [isPasswordPanelOpen, setIsPasswordPanelOpen] = useState(false)
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [passwordConfirmation, setPasswordConfirmation] = useState('')
  const [isPasswordBusy, setIsPasswordBusy] = useState(false)
  const [photoDraftUrl, setPhotoDraftUrl] = useState<string | null>(null)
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
      notifyAccount(error instanceof Error ? error.message : 'No se pudo cargar la cuenta.')
    })
    return () => controller.abort()
  }, [])

  async function saveAccount() {
    try {
      const savedAccount = await saveAdminAccount({ avatar, email, gender, name, photo, username })
      setAvatar(savedAccount.avatar)
      setEmail(savedAccount.email)
      setGender(savedAccount.gender)
      setName(savedAccount.name)
      setPhoto(savedAccount.photo)
      setUsername(savedAccount.username)
      notify('Cuenta actualizada.')
    } catch (error) {
      notify(error instanceof Error ? error.message : 'No se pudo actualizar la cuenta.')
    }
  }

  function openPasswordPanel() {
    setIsPasswordPanelOpen(true)
    setCurrentPassword('')
    setNewPassword('')
    setPasswordConfirmation('')
  }

  async function submitPasswordChange() {
    if (newPassword !== passwordConfirmation) {
      notify('La confirmación de la nueva contraseña no coincide.')
      return
    }
    setIsPasswordBusy(true)
    try {
      await changePassword(currentPassword, newPassword, passwordConfirmation)
      notify('Contraseña cambiada.')
      setIsPasswordPanelOpen(false)
      setCurrentPassword('')
      setNewPassword('')
      setPasswordConfirmation('')
    } catch (error) {
      notify(error instanceof Error ? error.message : 'No se pudo cambiar la contraseña.')
    } finally {
      setIsPasswordBusy(false)
    }
  }

  return (
    <>
      <PageHeader subtitle="Datos de la cuenta con la que inició sesión." title="Mi cuenta" />
      <section className="field-profile-clean">
        <article className="panel field-profile-summary">
          <div className="field-profile-photo">
            {photo ? <img alt={name} src={photo} /> : <span>{avatar}</span>}
            <input accept="image/*" onChange={(event) => {
              const file = event.target.files?.[0]
              if (!file) return
              if (file.size > 2 * 1024 * 1024) { notify('La foto puede pesar máximo 2 MB.'); return }
              setPhotoDraftUrl(URL.createObjectURL(file))
            }} type="file" />
          </div>
          <div>
            <h2>{name}</h2>
            <p>Administrador del acueducto</p>
            <div className="profile-chip-row">
              <span>Activo</span>
              <span>{statusLabel(gender)}</span>
              <span>Administra el sistema</span>
            </div>
          </div>
        </article>
        <article className="panel account-edit-form">
          <label>Nombre completo<input onChange={(e) => setName(e.target.value)} value={name} /></label>
          <label>Usuario<input onChange={(e) => setUsername(e.target.value)} value={username} /></label>
          <label>Correo<input onChange={(e) => setEmail(e.target.value)} value={email} /></label>
          <label>
            Género
            <select className="input-select" onChange={(e) => setGender(e.target.value)} value={gender}>
              <option value="Perempuan">Mujer</option>
              <option value="Laki-laki">Hombre</option>
            </select>
          </label>
          <div className="avatar-picker">
            <span>Avatar predeterminado</span>
            <div>
              {avatarOptions.map((option) => (
                <button className={avatar === option ? 'avatar-option active' : 'avatar-option'} key={option} onClick={() => setAvatar(option)} type="button">
                  {option}
                </button>
              ))}
            </div>
          </div>
          <button className="primary" onClick={() => void saveAccount()} type="button">Guardar cuenta</button>
          {!isPasswordPanelOpen ? (
            <button className="ghost" onClick={openPasswordPanel} type="button">Cambiar contraseña</button>
          ) : (
            <>
              <label>Contraseña actual<PasswordInput onChange={setCurrentPassword} placeholder="La que usa para entrar" value={currentPassword} /></label>
              <label>Nueva contraseña<PasswordInput onChange={setNewPassword} placeholder="Mínimo 8 caracteres, con letras y números" value={newPassword} /></label>
              <label>Confirmar contraseña<PasswordInput onChange={setPasswordConfirmation} placeholder="Repita la nueva contraseña" value={passwordConfirmation} /></label>
              <button className="primary" disabled={isPasswordBusy || !currentPassword || newPassword.length < 8} onClick={() => void submitPasswordChange()} type="button">
                {isPasswordBusy ? 'Guardando...' : 'Guardar nueva contraseña'}
              </button>
              <button className="ghost" onClick={() => setIsPasswordPanelOpen(false)} type="button">Cancelar</button>
            </>
          )}
        </article>
      </section>
      {photoDraftUrl && (
        <PhotoCropModal
          description="Ajuste la imagen para que el avatar quede centrado."
          imageUrl={photoDraftUrl}
          onApply={(data) => {
            setPhoto(data.dataUrl)
            setPhotoDraftUrl(null)
          }}
          onCancel={() => setPhotoDraftUrl(null)}
          title="Recortar avatar"
        />
      )}
    </>
  )
}

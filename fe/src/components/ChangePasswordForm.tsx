import { useState, type FormEvent } from 'react'
import { changePassword } from '../app/services/authService'

/** Same rules as be/app/Support/PasswordPolicy.php (checked again on the server). */
function localPasswordError(password: string, confirmation: string) {
  if (password.length < 8) return 'La contraseña debe tener al menos 8 caracteres.'
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) return 'Use letras y números.'
  if (password !== confirmation) return 'La confirmación no coincide.'
  return ''
}

export function ChangePasswordForm({ onChanged, submitLabel = 'Cambiar contraseña' }: { onChanged: () => void; submitLabel?: string }) {
  const [current, setCurrent] = useState('')
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [error, setError] = useState('')
  const [isSaving, setIsSaving] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    const localError = localPasswordError(password, confirmation)
    if (localError) {
      setError(localError)
      return
    }
    setError('')
    setIsSaving(true)
    try {
      await changePassword(current, password, confirmation)
      setCurrent('')
      setPassword('')
      setConfirmation('')
      onChanged()
    } catch (changeError) {
      setError(changeError instanceof Error ? changeError.message : 'No se pudo cambiar la contraseña.')
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <form className="modal-grid one-column" onSubmit={(event) => void submit(event)}>
      <label>Contraseña actual (o temporal)<input autoComplete="current-password" onChange={(event) => setCurrent(event.target.value)} required type="password" value={current} /></label>
      <label>Nueva contraseña<input autoComplete="new-password" minLength={8} onChange={(event) => setPassword(event.target.value)} required type="password" value={password} /></label>
      <label>Repita la nueva contraseña<input autoComplete="new-password" onChange={(event) => setConfirmation(event.target.value)} required type="password" value={confirmation} /></label>
      <small className="muted">Mínimo 8 caracteres, con letras y números. No puede ser su usuario ni su celular.</small>
      {error && <p className="error-panel">{error}</p>}
      <button className="primary" disabled={isSaving} type="submit">{isSaving ? 'Guardando...' : submitLabel}</button>
    </form>
  )
}

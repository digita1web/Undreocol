import { useState } from 'react'
import { Icon } from '../../../components/Icon'
import { login, requestOtp, resetPasswordWithOtp, type AppRole } from '../../../app/services/authService'

type LoginPageProps = {
  onLogin: (role: AppRole) => void
}

export function LoginPage({ onLogin }: LoginPageProps) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [isForgotOpen, setIsForgotOpen] = useState(false)
  const [isPasswordVisible, setIsPasswordVisible] = useState(false)

  async function submitLogin() {
    setIsLoading(true)
    setError('')
    try {
      const session = await login(email, password)
      onLogin(session.role)
    } catch (loginError) {
      setError(loginError instanceof Error ? loginError.message : 'No se pudo iniciar sesión.')
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[var(--page)] px-4 py-10 font-sans">
      <section className="login-card w-full max-w-md p-8 sm:p-10">
        <div className="mb-8 flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-[var(--radius-md)] bg-[#0070A8] text-white">
            <Icon name="drop" />
          </span>
          <div>
            <h1 className="text-lg font-black text-[#0070A8]">Undrecol</h1>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-slate-400">Acueducto comunitario</p>
          </div>
        </div>

        <h2 className="text-2xl font-black tracking-tight text-slate-800">Ingresar al sistema</h2>
        <p className="mt-2 text-sm font-medium leading-relaxed text-slate-500">
          Use su cuenta de administrador o de lector para entrar al panel de trabajo.
        </p>

        <form
          className="mt-8 grid gap-5"
          onSubmit={(event) => {
            event.preventDefault()
            void submitLogin()
          }}
        >
          <label className="grid gap-2 text-sm font-bold text-slate-700">
            Correo o usuario
            <input
              autoComplete="username"
              className="h-11 rounded-[var(--radius-sm)] border border-[var(--border)] bg-white px-4 text-sm font-medium text-slate-800 outline-none transition-colors placeholder:text-slate-400 focus:border-[#0070A8]"
              onChange={(event) => setEmail(event.target.value)}
              placeholder="admin o nombre@acueducto.local"
              type="text"
              value={email}
            />
          </label>

          <div className="grid gap-2 text-sm font-bold text-slate-700">
            <span className="flex items-center justify-between gap-3">
              <label htmlFor="login-password">Contraseña</label>
              <button className="text-xs font-bold text-[#0070A8] hover:underline" onClick={() => setIsForgotOpen(true)} type="button">
                ¿Olvidó su contraseña?
              </button>
            </span>
            <div className="relative">
              <input
                autoComplete="current-password"
                className="h-11 w-full rounded-[var(--radius-sm)] border border-[var(--border)] bg-white px-4 pr-11 text-sm font-medium text-slate-800 outline-none transition-colors placeholder:text-slate-400 focus:border-[#0070A8]"
                id="login-password"
                onChange={(event) => setPassword(event.target.value)}
                placeholder="Escriba su contraseña"
                type={isPasswordVisible ? 'text' : 'password'}
                value={password}
              />
              <button
                aria-label={isPasswordVisible ? 'Ocultar contraseña' : 'Ver contraseña'}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                onClick={() => setIsPasswordVisible((current) => !current)}
                tabIndex={-1}
                type="button"
              >
                <Icon name={isPasswordVisible ? 'eye-off' : 'eye'} />
              </button>
            </div>
            <small className="font-medium text-slate-500">La primera vez se ingresa con la contraseña temporal que entrega la administración; el sistema pide cambiarla.</small>
          </div>

          {error && (
            <p className="rounded-[var(--radius-sm)] bg-[var(--tone-danger-bg)] px-4 py-3 text-sm font-semibold text-[var(--tone-danger-fg)]">
              {error}
            </p>
          )}

          <button
            className="mt-1 inline-flex h-11 items-center justify-center gap-2 rounded-[var(--radius-sm)] bg-[#0070A8] px-6 text-sm font-bold text-white transition-colors hover:bg-[#005e8c] disabled:opacity-70"
            disabled={isLoading}
            type="submit"
          >
            {isLoading && (
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" aria-hidden="true" />
            )}
            {isLoading ? 'Verificando...' : 'Ingresar'}
          </button>
        </form>
      </section>
      {isForgotOpen && <ForgotPasswordModal onClose={() => setIsForgotOpen(false)} />}
    </main>
  )
}

function ForgotPasswordModal({ onClose }: { onClose: () => void }) {
  const [step, setStep] = useState<'request' | 'reset'>('request')
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [info, setInfo] = useState('')
  const [error, setError] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isPasswordVisible, setIsPasswordVisible] = useState(false)

  async function sendCode() {
    if (!email.trim()) {
      setError('Escriba el correo registrado de la cuenta.')
      return
    }
    setIsSubmitting(true)
    setError('')
    try {
      const message = await requestOtp(email.trim())
      setInfo(message)
      setStep('reset')
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'No se pudo enviar el código.')
    } finally {
      setIsSubmitting(false)
    }
  }

  async function submitReset() {
    if (newPassword.length < 8) {
      setError('La nueva contraseña debe tener al menos 8 caracteres.')
      return
    }
    if (newPassword !== confirmation) {
      setError('La confirmación de la nueva contraseña no coincide.')
      return
    }
    setIsSubmitting(true)
    setError('')
    try {
      const message = await resetPasswordWithOtp(email.trim(), code.trim(), newPassword, confirmation)
      setInfo(message)
      setStep('request')
      setCode('')
      setNewPassword('')
      setConfirmation('')
    } catch (resetError) {
      setError(resetError instanceof Error ? resetError.message : 'No se pudo actualizar la contraseña.')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <div className="modal compact-modal">
        <div className="modal-head">
          <div>
            <h2>Recuperar contraseña</h2>
            <p>{step === 'request' ? 'Escriba el correo de la cuenta para recibir un código.' : 'Escriba el código recibido y su nueva contraseña.'}</p>
          </div>
          <button className="icon-btn" onClick={onClose} type="button"><Icon name="close" /></button>
        </div>
        <div className="modal-body grid gap-4">
          <label className="grid gap-2 text-sm font-bold text-slate-700">
            Correo
            <input
              className="h-11 rounded-[var(--radius-sm)] border border-[var(--border)] bg-white px-4 text-sm font-medium text-slate-800 outline-none focus:border-[#0070A8] disabled:bg-slate-100"
              disabled={step === 'reset'}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="nombre@acueducto.local"
              type="email"
              value={email}
            />
          </label>

          {step === 'reset' && (
            <>
              <label className="grid gap-2 text-sm font-bold text-slate-700">
                Código recibido
                <input
                  className="h-11 rounded-[var(--radius-sm)] border border-[var(--border)] bg-white px-4 text-sm font-medium tracking-[0.3em] text-slate-800 outline-none focus:border-[#0070A8]"
                  inputMode="numeric"
                  maxLength={6}
                  onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))}
                  placeholder="123456"
                  value={code}
                />
              </label>
              <label className="grid gap-2 text-sm font-bold text-slate-700">
                Nueva contraseña
                <div className="relative">
                  <input
                    className="h-11 w-full rounded-[var(--radius-sm)] border border-[var(--border)] bg-white px-4 pr-11 text-sm font-medium text-slate-800 outline-none focus:border-[#0070A8]"
                    onChange={(event) => setNewPassword(event.target.value)}
                    placeholder="Mínimo 8 caracteres"
                    type={isPasswordVisible ? 'text' : 'password'}
                    value={newPassword}
                  />
                  <button
                    aria-label={isPasswordVisible ? 'Ocultar contraseña' : 'Ver contraseña'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    onClick={() => setIsPasswordVisible((current) => !current)}
                    tabIndex={-1}
                    type="button"
                  >
                    <Icon name={isPasswordVisible ? 'eye-off' : 'eye'} />
                  </button>
                </div>
              </label>
              <label className="grid gap-2 text-sm font-bold text-slate-700">
                Confirmar contraseña
                <input
                  className="h-11 rounded-[var(--radius-sm)] border border-[var(--border)] bg-white px-4 text-sm font-medium text-slate-800 outline-none focus:border-[#0070A8]"
                  onChange={(event) => setConfirmation(event.target.value)}
                  placeholder="Repita la nueva contraseña"
                  type={isPasswordVisible ? 'text' : 'password'}
                  value={confirmation}
                />
              </label>
              <button className="text-xs font-bold text-[#0070A8] hover:underline" disabled={isSubmitting} onClick={() => void sendCode()} type="button">
                Reenviar código
              </button>
            </>
          )}

          {info && <p className="rounded-[var(--radius-sm)] bg-[var(--tone-success-bg)] px-4 py-3 text-sm font-semibold text-[var(--tone-success-fg)]">{info}</p>}
          {error && <p className="rounded-[var(--radius-sm)] bg-[var(--tone-danger-bg)] px-4 py-3 text-sm font-semibold text-[var(--tone-danger-fg)]">{error}</p>}

          <button
            className="mt-1 inline-flex h-11 items-center justify-center gap-2 rounded-[var(--radius-sm)] bg-[#0070A8] px-6 text-sm font-bold text-white transition-colors hover:bg-[#005e8c] disabled:opacity-70"
            disabled={isSubmitting}
            onClick={() => void (step === 'request' ? sendCode() : submitReset())}
            type="button"
          >
            {step === 'request' ? 'Enviar código' : 'Guardar nueva contraseña'}
          </button>
        </div>
      </div>
    </div>
  )
}

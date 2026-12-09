import { useState } from 'react'
import { BrandName, BrandSymbol } from '../../../components/BrandMark'
import { Icon } from '../../../components/Icon'
import { login, recoverAccount, type AppRole } from '../../../app/services/authService'
import { esApp, olvidarServidor, pluginConfianza } from '../../../app/native/servidor'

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
          <BrandSymbol size={48} />
          <div>
            <h1 className="text-lg font-black text-[#0F172A]"><BrandName /></h1>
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
              className="h-11 rounded-[var(--radius-sm)] border border-[var(--border)] bg-white px-4 text-sm font-medium text-slate-800 outline-none transition-colors placeholder:text-slate-400 focus:border-[#007A55]"
              onChange={(event) => setEmail(event.target.value)}
              placeholder="admin o nombre@acueducto.local"
              type="text"
              value={email}
            />
          </label>

          <div className="grid gap-2 text-sm font-bold text-slate-700">
            <span className="flex items-center justify-between gap-3">
              <label htmlFor="login-password">Contraseña</label>
              <button className="text-xs font-bold text-[#007A55] hover:underline" onClick={() => setIsForgotOpen(true)} type="button">
                ¿Olvidó su contraseña?
              </button>
            </span>
            <div className="relative">
              <input
                autoComplete="current-password"
                className="h-11 w-full rounded-[var(--radius-sm)] border border-[var(--border)] bg-white px-4 pr-11 text-sm font-medium text-slate-800 outline-none transition-colors placeholder:text-slate-400 focus:border-[#007A55]"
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
            className="mt-1 inline-flex h-11 items-center justify-center gap-2 rounded-[var(--radius-sm)] bg-[#007A55] px-6 text-sm font-bold text-white transition-colors hover:bg-[#005e8c] disabled:opacity-70"
            disabled={isLoading}
            type="submit"
          >
            {isLoading && (
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" aria-hidden="true" />
            )}
            {isLoading ? 'Verificando...' : 'Ingresar'}
          </button>
        </form>
        {esApp() && (
          <button
            className="mt-5 text-sm font-bold text-[#007A55] hover:underline"
            onClick={() => { olvidarServidor(); void pluginConfianza()?.olvidar().finally(() => window.location.replace('/')) }}
            type="button"
          >
            Conectar de nuevo con un código QR
          </button>
        )}
      </section>
      {isForgotOpen && <ForgotPasswordModal onClose={() => setIsForgotOpen(false)} />}
    </main>
  )
}

/**
 * «¿Olvidó su contraseña?»: el administrador recupera el acceso con el correo de la cuenta
 * del acueducto y una contraseña NUEVA que le entrega Mateo Castro (panel de licencias).
 * Los lectores le piden al administrador que les asigne una contraseña nueva.
 */
function ForgotPasswordModal({ onClose }: { onClose: () => void }) {
  const [correo, setCorreo] = useState('')
  const [contrasena, setContrasena] = useState('')
  const [info, setInfo] = useState('')
  const [error, setError] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)

  async function submit() {
    setIsSubmitting(true)
    setError('')
    try {
      setInfo(await recoverAccount(correo.trim(), contrasena))
      setContrasena('')
    } catch (recoverError) {
      setError(recoverError instanceof Error ? recoverError.message : 'No se pudo recuperar el acceso.')
    } finally {
      setIsSubmitting(false)
    }
  }

  const campo = 'h-11 rounded-[var(--radius-sm)] border border-[var(--border)] bg-white px-4 text-sm font-medium text-slate-800 outline-none focus:border-[#007A55]'
  return (
    <div className="modal-backdrop" role="presentation">
      <div className="modal compact-modal">
        <div className="modal-head">
          <div>
            <h2>Recuperar contraseña</h2>
            <p>Administrador: pídale a Mateo Castro una <b>contraseña nueva</b> y escríbala aquí con el correo del acueducto. El PC necesita internet.</p>
          </div>
          <button className="icon-btn" onClick={onClose} type="button"><Icon name="close" /></button>
        </div>
        <form className="modal-body grid gap-4" onSubmit={(event) => { event.preventDefault(); void submit() }}>
          <label className="grid gap-2 text-sm font-bold text-slate-700">
            Correo del acueducto
            <input autoComplete="username" className={campo} onChange={(event) => setCorreo(event.target.value)} type="email" value={correo} />
          </label>
          <label className="grid gap-2 text-sm font-bold text-slate-700">
            Contraseña nueva que le entregó Mateo Castro
            <input autoComplete="one-time-code" className={campo} onChange={(event) => setContrasena(event.target.value)} placeholder="xxxx-xxxx-xxxx" type="text" value={contrasena} />
          </label>
          {info && <p className="rounded-[var(--radius-sm)] bg-[var(--tone-success-bg)] px-4 py-3 text-sm font-semibold text-[var(--tone-success-fg)]">{info}</p>}
          {error && <p className="rounded-[var(--radius-sm)] bg-[var(--tone-danger-bg)] px-4 py-3 text-sm font-semibold text-[var(--tone-danger-fg)]">{error}</p>}
          <button
            className="mt-1 inline-flex h-11 items-center justify-center gap-2 rounded-[var(--radius-sm)] bg-[#007A55] px-6 text-sm font-bold text-white transition-colors hover:bg-[#005e8c] disabled:opacity-70"
            disabled={isSubmitting || !correo.includes('@') || contrasena.trim().length < 4}
            type="submit"
          >
            {isSubmitting ? 'Verificando...' : 'Recuperar acceso'}
          </button>
          <p className="text-xs font-medium text-slate-500">¿Es lector? Pídale al administrador que le asigne una contraseña nueva.</p>
        </form>
      </div>
    </div>
  )
}

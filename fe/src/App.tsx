import { Suspense, lazy, useEffect, useEffectEvent, useState, type Dispatch, type SetStateAction } from 'react'
import './App.css'
import { useAppRouter } from './app/hooks/useAppRouter'
import { getSession, logout, PASSWORD_CHANGE_EVENT, SessionInvalidError, touchSession, validateSession, type AppRole } from './app/services/authService'
import { ChangePasswordForm } from './components/ChangePasswordForm'
import { SYNCED_EVENT } from './app/offline/useSyncStatus'
import { apiService } from './app/services/apiService'
import { appEnvironment } from './app/config/environment'
import { esApp, servidorGuardado } from './app/native/servidor'
import { readMockCustomers } from './app/services/mockApiService'
import { subscribeToRealtimeUpdates } from './app/services/realtimeService'
import { expenseRows as initialExpenseRows, fallbackData } from './modules/admin/data/mockData'
import { AdminLayout } from './modules/admin/layout/AdminLayout'
import {
  getPublicMapSettings,
  getPublicFaqs,
  getPublicProfileContent,
  getPublicSummary,
  savePublicFaqs,
  savePublicMapSettings,
  savePublicProfileContent,
  type PublicFaqItem,
  type PublicSummary,
} from './modules/admin/services/adminApi'
const ExpensesPage = lazy(() => import('./modules/admin/pages/ExpensesPage').then((module) => ({ default: module.ExpensesPage })))
import { fieldCustomersSeed, fieldProfileSeed, setLiveFieldBillingSettings, type FieldCustomer } from './modules/petugas/data/petugasData'
import type { FieldDashboardSummary } from './app/services/fieldRepository'
import { PetugasLayout } from './modules/petugas/layout/PetugasLayout'
import { PublicLandingPage } from './modules/publik/pages/PublicLandingPage'
import {
  defaultPublicMapSettings,
  defaultPublicMembers,
  defaultPublicProfile,
  defaultPublicServiceCards,
  publicFaq,
  type PublicMapSettings,
  type PublicMember,
  type PublicProfileContent,
  type PublicServiceCard,
} from './modules/publik/data/publicData'
import type { Customer, Officer, Page } from './types'

const CashPage = lazy(() => import('./modules/admin/pages/CashPage').then((module) => ({ default: module.CashPage })))
const CustomerDetailPage = lazy(() => import('./modules/admin/pages/CustomerDetailPage').then((module) => ({ default: module.CustomerDetailPage })))
const CustomersPage = lazy(() => import('./modules/admin/pages/CustomersPage').then((module) => ({ default: module.CustomersPage })))
const DashboardPage = lazy(() => import('./modules/admin/pages/DashboardPage').then((module) => ({ default: module.DashboardPage })))
const DepositDetailPage = lazy(() => import('./modules/admin/pages/DepositDetailPage').then((module) => ({ default: module.DepositDetailPage })))
const DusunDetailPage = lazy(() => import('./modules/admin/pages/DusunDetailPage').then((module) => ({ default: module.DusunDetailPage })))
const LoginPage = lazy(() => import('./modules/admin/pages/LoginPage').then((module) => ({ default: module.LoginPage })))
const OfficerDetailPage = lazy(() => import('./modules/admin/pages/OfficerDetailPage').then((module) => ({ default: module.OfficerDetailPage })))
const OfficersPage = lazy(() => import('./modules/admin/pages/OfficersPage').then((module) => ({ default: module.OfficersPage })))
const ReceiptBulkPage = lazy(() => import('./modules/admin/pages/ReceiptBulkPage').then((module) => ({ default: module.ReceiptBulkPage })))
const ReceiptsPage = lazy(() => import('./modules/admin/pages/ReceiptsPage').then((module) => ({ default: module.ReceiptsPage })))
const PaymentsPage = lazy(() => import('./modules/admin/pages/PaymentsPage').then((module) => ({ default: module.PaymentsPage })))
const ConnectPhonePage = lazy(() => import('./modules/admin/pages/ConnectPhonePage').then((module) => ({ default: module.ConnectPhonePage })))
const MeterConflictsPage = lazy(() => import('./modules/admin/pages/MeterConflictsPage').then((module) => ({ default: module.MeterConflictsPage })))
const ReportsPage = lazy(() => import('./modules/admin/pages/ReportsPage').then((module) => ({ default: module.ReportsPage })))
const ReportPrintPage = lazy(() => import('./modules/admin/pages/ReportPrintPage').then((module) => ({ default: module.ReportPrintPage })))
const RtDetailPage = lazy(() => import('./modules/admin/pages/RtDetailPage').then((module) => ({ default: module.RtDetailPage })))
const TransparencyPage = lazy(() => import('./modules/admin/pages/TransparencyPage').then((module) => ({ default: module.TransparencyPage })))
const VerificationPage = lazy(() => import('./modules/admin/pages/VerificationPage').then((module) => ({ default: module.VerificationPage })))
const PublicMapSettingsPage = lazy(() => import('./modules/admin/pages/PublicMapSettingsPage').then((module) => ({ default: module.PublicMapSettingsPage })))
const AdminAccountPage = lazy(() => import('./modules/admin/pages/AdminAccountPage').then((module) => ({ default: module.AdminAccountPage })))
const AdminHelpPage = lazy(() => import('./modules/admin/pages/AdminHelpPage').then((module) => ({ default: module.AdminHelpPage })))
const PamsimasProfilePage = lazy(() => import('./modules/admin/pages/PamsimasProfilePage').then((module) => ({ default: module.PamsimasProfilePage })))
const SystemSettingsPage = lazy(() => import('./modules/admin/pages/SystemSettingsPage').then((module) => ({ default: module.SystemSettingsPage })))
const EmparejarPage = lazy(() => import('./modules/petugas/pages/EmparejarPage').then((module) => ({ default: module.EmparejarPage })))
const FieldCustomerDetailPage = lazy(() => import('./modules/petugas/pages/FieldCustomerDetailPage').then((module) => ({ default: module.FieldCustomerDetailPage })))
const FieldCustomersPage = lazy(() => import('./modules/petugas/pages/FieldCustomersPage').then((module) => ({ default: module.FieldCustomersPage })))
const FieldDashboardPage = lazy(() => import('./modules/petugas/pages/FieldDashboardPage').then((module) => ({ default: module.FieldDashboardPage })))
const FieldHelpPage = lazy(() => import('./modules/petugas/pages/FieldHelpPage').then((module) => ({ default: module.FieldHelpPage })))
const FieldMeterPage = lazy(() => import('./modules/petugas/pages/FieldMeterPage').then((module) => ({ default: module.FieldMeterPage })))
const FieldScanPage = lazy(() => import('./modules/petugas/pages/FieldScanPage').then((module) => ({ default: module.FieldScanPage })))
const FieldProfilePage = lazy(() => import('./modules/petugas/pages/FieldProfilePage').then((module) => ({ default: module.FieldProfilePage })))
const FieldSyncPage = lazy(() => import('./modules/petugas/pages/FieldSyncPage').then((module) => ({ default: module.FieldSyncPage })))
const emptyRealPublicMap: PublicMapSettings = {
  contactLabel: 'Contacto aún no disponible',
  contactWhatsapp: '',
  coverage: '',
  description: 'La información de la red aún no se ha publicado.',
  guideDescription: '',
  guideSteps: [],
  guideTitle: 'Guía aún no publicada',
  image: '',
  mapNote: 'Sin notas del mapa.',
  status: 'Sistem Normal',
  title: 'Red de acueducto',
}

const emptyRealPublicProfile: PublicProfileContent = {
  address: '',
  contactLabel: 'Contacto aún no disponible',
  contactWhatsapp: '',
  description: 'La información pública aún no se ha publicado.',
  established: '',
  name: 'Acueducto comunitario',
  officeHoursDays: '',
  officeHoursTime: '',
  title: 'Perfil del acueducto',
}

function AppPrincipal() {
  const { navigate, page } = useAppRouter()
  const [role, setRole] = useState<AppRole | null>(() => getSession()?.role ?? null)
  // Temporary/default password: nothing else is shown until it is replaced.
  const [mustChangePassword, setMustChangePassword] = useState(() => Boolean(getSession()?.mustChangePassword))
  const [customers, setCustomers] = useState<Customer[]>(() => appEnvironment.useMockApi ? readMockCustomers() : [])
  const [officers, setOfficers] = useState<Officer[]>(() => appEnvironment.useMockApi ? fallbackData.officers : [])
  const [expenses] = useState<string[][]>(initialExpenseRows)
  const [fieldCustomers, setFieldCustomers] = useState<FieldCustomer[]>(() => appEnvironment.useMockApi ? loadStoredFieldCustomers() : [])
  const [fieldCustomersLoaded, setFieldCustomersLoaded] = useState(appEnvironment.useMockApi)
  // Real mode: never show the demo profile while the real one loads.
  const [fieldProfile, setFieldProfile] = useState(() => appEnvironment.useMockApi ? fieldProfileSeed : placeholderFieldProfile())
  const [fieldDashboardSummary, setFieldDashboardSummary] = useState<FieldDashboardSummary | null>(null)
  const [publicMapSettings, setPublicMapSettings] = useState<PublicMapSettings>(() => appEnvironment.useMockApi ? defaultPublicMapSettings : emptyRealPublicMap)
  const [publicProfileContent, setPublicProfileContent] = useState<PublicProfileContent>(() => appEnvironment.useMockApi ? defaultPublicProfile : emptyRealPublicProfile)
  const [publicServiceCardsState, setPublicServiceCardsState] = useState<PublicServiceCard[]>(() => appEnvironment.useMockApi ? defaultPublicServiceCards : [])
  const [publicMembersState, setPublicMembersState] = useState<PublicMember[]>(() => appEnvironment.useMockApi ? defaultPublicMembers : [])
  const [publicFaqsState, setPublicFaqsState] = useState<PublicFaqItem[]>(() => appEnvironment.useMockApi
    ? publicFaq.flatMap((group) => group.items).map((faq, index) => ({ ...faq, id: `default-${index + 1}` }))
    : [])
  const [publicSummaryState, setPublicSummaryState] = useState<PublicSummary>({ activeCustomers: 0, overduePercentage: 0, servedAreas: [] })
  const [selectedOfficerId, setSelectedOfficerId] = useState<string | null>(fallbackData.officers[0]?.id ?? null)
  const [selectedFieldCustomerId, setSelectedFieldCustomerId] = useState(() => appEnvironment.useMockApi ? fieldCustomersSeed[0].id : '')
  const [flashMessage, setFlashMessage] = useState('')
  const needsPublicContent = isPublicPage(page) || page === 'map-settings' || page === 'pamsimas-profile'
  const navigateToLogin = useEffectEvent(() => navigate('login'))

  function reportFieldLoadError(error: unknown) {
    setFlashMessage(error instanceof Error ? error.message : 'No se pudieron cargar los datos del lector.')
    window.setTimeout(() => setFlashMessage(''), 4000)
  }

  useEffect(() => {
    if (!needsPublicContent) return
    const abortController = new AbortController()

    async function loadPublicContent() {
      const [mapResult, profileResult, faqResult, summaryResult] = await Promise.allSettled([
        getPublicMapSettings(abortController.signal),
        getPublicProfileContent(abortController.signal),
        getPublicFaqs(abortController.signal),
        getPublicSummary(abortController.signal),
      ])

      if (abortController.signal.aborted) return
      if (mapResult.status === 'fulfilled') setPublicMapSettings(mapResult.value)
      if (profileResult.status === 'fulfilled') {
        setPublicProfileContent(profileResult.value.profile)
        setPublicServiceCardsState(profileResult.value.serviceCards)
        setPublicMembersState(profileResult.value.members)
      }
      if (faqResult.status === 'fulfilled') setPublicFaqsState(faqResult.value)
      if (summaryResult.status === 'fulfilled') setPublicSummaryState(summaryResult.value)
    }

    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') void loadPublicContent()
    }

    void loadPublicContent()
    const refreshTimer = appEnvironment.useMockApi ? window.setInterval(() => void loadPublicContent(), 5000) : undefined
    const unsubscribeRealtime = subscribeToRealtimeUpdates(
      ['dashboard', 'finance', 'public-content', 'public-summary', 'public-transparency'],
      () => void loadPublicContent(),
    )
    window.addEventListener('focus', refreshWhenVisible)
    document.addEventListener('visibilitychange', refreshWhenVisible)

    return () => {
      abortController.abort()
      if (refreshTimer) window.clearInterval(refreshTimer)
      unsubscribeRealtime()
      window.removeEventListener('focus', refreshWhenVisible)
      document.removeEventListener('visibilitychange', refreshWhenVisible)
    }
  }, [needsPublicContent])

  useEffect(() => {
    if (!role || appEnvironment.useMockApi) return
    let active = true

    void validateSession().then((session) => {
      if (!active) return
      setRole(session.role)
      setMustChangePassword(Boolean(session.mustChangePassword))
    }).catch((error: unknown) => {
      if (!active) return
      // Network/API errors must not log the user out. Only an expired session
      // should return to login; this prevents logout during brief backend drops.
      if (error instanceof SessionInvalidError) {
        logout()
        setRole(null)
        navigateToLogin()
      }
    })

    return () => { active = false }
  }, [role])

  // Offline readings confirmed by the server: refresh those customers.
  useEffect(() => {
    const onSynced = (event: Event) => {
      const synced = (event as CustomEvent<FieldCustomer[]>).detail ?? []
      if (synced.length === 0) return
      setFieldCustomers((current) => current.map((customer) => synced.find((item) => item.backendId === customer.backendId) ?? customer))
    }
    window.addEventListener(SYNCED_EVENT, onSynced)
    return () => window.removeEventListener(SYNCED_EVENT, onSynced)
  }, [])

  useEffect(() => {
    const requireChange = () => setMustChangePassword(true)
    window.addEventListener(PASSWORD_CHANGE_EVENT, requireChange)
    return () => window.removeEventListener(PASSWORD_CHANGE_EVENT, requireChange)
  }, [])

  useEffect(() => {
    if (!role) return
    const refreshSession = () => touchSession()
    const events = ['click', 'keydown', 'pointerdown', 'scroll'] as const
    events.forEach((event) => window.addEventListener(event, refreshSession, { passive: true }))
    return () => events.forEach((event) => window.removeEventListener(event, refreshSession))
  }, [role])

  useEffect(() => {
    if (role !== 'petugas') return
    let active = true
    const load = <T,>(request: Promise<T>, apply: (data: T) => void) => {
      void request.then((data) => {
        if (active) apply(data)
      }).catch((error: unknown) => {
        if (active) reportFieldLoadError(error)
      })
    }
    const loadDashboard = () => load(apiService.field.getDashboard(), (data) => {
      setFieldDashboardSummary(data)
      setLiveFieldBillingSettings({ adminFee: data.adminFee, dueDay: data.dueDay, lateFee: data.lateFee, waterRate: data.waterRate })
    })

    // Dashboard dan profil tidak perlu menunggu seluruh halaman pelanggan selesai.
    loadDashboard()
    load(apiService.field.getProfile(), setFieldProfile)
    setFieldCustomersLoaded(false)
    void apiService.field.listCustomers().then((data) => {
      if (active) setFieldCustomers(data)
    }).catch((error: unknown) => {
      if (active) reportFieldLoadError(error)
    }).finally(() => {
      if (active) setFieldCustomersLoaded(true)
    })

    const unsubscribeRealtime = subscribeToRealtimeUpdates(['field', 'settings'], loadDashboard)

    return () => { active = false; unsubscribeRealtime() }
  }, [role])

  useEffect(() => {
    if (!appEnvironment.useMockApi || role !== 'petugas') return

    const refreshSharedMockData = () => {
      void Promise.all([
        apiService.field.listCustomers(),
        apiService.field.getDashboard(),
        apiService.field.getProfile(),
      ]).then(([nextCustomers, nextDashboard, nextProfile]) => {
        setFieldCustomers(nextCustomers)
        setFieldDashboardSummary(nextDashboard)
        setFieldProfile(nextProfile)
      })
    }

    window.addEventListener('storage', refreshSharedMockData)
    return () => window.removeEventListener('storage', refreshSharedMockData)
  }, [role])

  function notify(message: string) {
    setFlashMessage(message)
    window.setTimeout(() => setFlashMessage(''), 2400)
  }

  function goToLogin() {
    logout()
    setRole(null)
    navigate('login')
  }

  const handleSessionInvalid = useEffectEvent((event: Event) => {
    const message = event instanceof CustomEvent && typeof event.detail === 'string' ? event.detail : 'La sesión terminó. Inicie sesión de nuevo.'
    goToLogin()
    notify(message)
  })

  useEffect(() => {
    window.addEventListener('pamsimas:session-invalid', handleSessionInvalid)
    return () => window.removeEventListener('pamsimas:session-invalid', handleSessionInvalid)
  }, [])

  function syncAdminCustomerFromField(fieldCustomer: FieldCustomer) {
    setCustomers((currentCustomers) => currentCustomers.map((customer) => customer.id === fieldCustomer.id ? {
      ...customer,
      billAmount: fieldCustomer.billAmount,
      meterEnd: fieldCustomer.currentMeter,
      meterStart: fieldCustomer.lastMeter,
      meterUsage: Math.max(fieldCustomer.currentMeter - fieldCustomer.lastMeter, 0),
      paymentMethod: fieldCustomer.paymentMethod,
      paymentStatus: fieldCustomer.billStatus === 'Lunas' ? 'Lunas' : fieldCustomer.billStatus === 'Sudah Membayar' ? 'Sudah Membayar' : 'Belum Membayar',
      status: fieldCustomer.billStatus === 'Lunas' ? 'Aktif' : 'Menunggak',
    } : customer))
  }

  if (page === 'login' || (!role && !isPublicPage(page))) {
    return (
      <Suspense fallback={<AppPageFallback />}>
        <LoginPage onLogin={(nextRole) => {
          setRole(nextRole)
          setMustChangePassword(Boolean(getSession()?.mustChangePassword))
          if (appEnvironment.useMockApi) setCustomers(readMockCustomers())
          navigate(nextRole === 'petugas' ? 'field-dashboard' : 'dashboard')
        }} />
      </Suspense>
    )
  }

  if (role && mustChangePassword && !isPublicPage(page)) {
    return (
      <ForcedPasswordChangePage
        onChanged={() => {
          setMustChangePassword(false)
          navigate(role === 'petugas' ? 'field-dashboard' : 'dashboard')
          window.location.reload()
        }}
        onLogout={goToLogin}
      />
    )
  }

  if (isPublicPage(page)) {
    return (
      <Suspense fallback={<AppPageFallback />}>
        <PublicLandingPage
          customers={customers}
          expenses={expenses}
          mapSettings={publicMapSettings}
          members={publicMembersState}
          onLogin={goToLogin}
          profile={publicProfileContent}
          faqs={publicFaqsState}
          serviceCards={publicServiceCardsState}
          summary={publicSummaryState}
        />
        {flashMessage && <div className="toast-message">{flashMessage}</div>}
      </Suspense>
    )
  }

  if (isFieldPage(page)) {
    if (role === 'admin') return <AccessDeniedPage onGoToLogin={goToLogin} />

    return (
      <PetugasLayout page={page} profile={fieldProfile} setPage={navigate}>
        <Suspense fallback={<AppPageFallback compact />}>
          {renderFieldPage({
            customers: fieldCustomers,
            customersLoaded: fieldCustomersLoaded,
            dashboardSummary: fieldDashboardSummary,
            notify,
            onError: reportFieldLoadError,
            page,
            profile: fieldProfile,
            selectedCustomerId: selectedFieldCustomerId,
            setPage: navigate,
            setSelectedCustomerId: setSelectedFieldCustomerId,
            syncAdminCustomerFromField,
            updateCustomers: (updater) => setFieldCustomers((current) => { const next = typeof updater === 'function' ? updater(current) : updater; persistFieldCustomers(next); return next }),
          })}
        </Suspense>
        {flashMessage && <div className="toast-message">{flashMessage}</div>}
      </PetugasLayout>
    )
  }

  if (role === 'petugas') return <AccessDeniedPage onGoToLogin={goToLogin} />

  return (
    <AdminLayout page={page} setPage={navigate}>
      <Suspense fallback={<AppPageFallback compact />}>
        {renderPage({
          addCustomer: (customer) => {
            setCustomers((currentCustomers) => [customer, ...currentCustomers])
            notify('Suscriptor agregado.')
          },
          addOfficer: (officer) => {
            setOfficers((currentOfficers) => {
              const isExistingOfficer = currentOfficers.some((currentOfficer) => currentOfficer.id === officer.id)

              return isExistingOfficer
                ? currentOfficers.map((currentOfficer) => (currentOfficer.id === officer.id ? officer : currentOfficer))
                : [officer, ...currentOfficers]
            })
            notify('Datos del lector guardados.')
          },
          customers,
          deleteCustomer: (customerId) => {
            setCustomers((currentCustomers) => currentCustomers.filter((customer) => customer.id !== customerId))
            notify('Suscriptor eliminado.')
          },
          notify,
          officers,
          page,
          publicMapSettings,
          publicFaqs: publicFaqsState,
          publicMembers: publicMembersState,
          publicProfile: publicProfileContent,
          publicServiceCards: publicServiceCardsState,
          setPage: navigate,
          updatePublicMapSettings: async (settings, imageFile) => {
            const savedSettings = await savePublicMapSettings(settings, imageFile)
            setPublicMapSettings(savedSettings)
          },
          updatePublicProfileContent: async (payload) => {
            const savedProfile = await savePublicProfileContent(payload)
            setPublicProfileContent(savedProfile.profile)
            setPublicServiceCardsState(savedProfile.serviceCards)
            setPublicMembersState(savedProfile.members)
          },
          updatePublicFaqs: async (faqs) => {
            const savedFaqs = await savePublicFaqs(faqs)
            setPublicFaqsState(savedFaqs)
          },
          updateCustomer: (customer) => {
            setCustomers((currentCustomers) => currentCustomers.map((currentCustomer) => currentCustomer.id === customer.id ? customer : currentCustomer))
            notify('Datos del suscriptor actualizados.')
          },
          selectedOfficerId,
          setSelectedOfficerId,
        })}
      </Suspense>
      {flashMessage && <div className="toast-message">{flashMessage}</div>}
    </AdminLayout>
  )
}

function AppPageFallback({ compact = false }: { compact?: boolean }) {
  return (
    <div className={compact ? 'panel' : 'min-h-[40vh] px-4 py-10 sm:px-6 lg:px-8'}>
      <div className="mx-auto flex w-full max-w-5xl items-center justify-center rounded-[1.75rem] border border-emerald-100/90 bg-white/88 px-6 py-10 text-center shadow-[0_20px_48px_rgba(6,169,111,0.08)] backdrop-blur">
        <div>
          <p className="text-sm font-bold uppercase tracking-[0.18em] text-emerald-600">Cargando</p>
          <h2 className="mt-3 text-2xl font-black tracking-tight text-slate-800">Preparando la sección</h2>
          <p className="mt-2 text-sm font-medium leading-relaxed text-slate-500">Solo se carga la sección abierta para que la aplicación sea liviana.</p>
        </div>
      </div>
    </div>
  )
}

function ForcedPasswordChangePage({ onChanged, onLogout }: { onChanged: () => void; onLogout: () => void }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-100 px-6">
      <section className="w-full max-w-md rounded-3xl bg-white p-8 shadow-xl">
        <h1 className="text-2xl font-black text-slate-800">Cambie su contraseña</h1>
        <p className="mt-2 text-sm text-slate-500">Está usando una contraseña temporal. Por seguridad, elija una nueva antes de continuar.</p>
        <div className="mt-6">
          <ChangePasswordForm onChanged={onChanged} submitLabel="Guardar y continuar" />
        </div>
        <button className="mt-4 text-sm font-bold text-[#007A55] hover:underline" onClick={onLogout} type="button">Cerrar sesión</button>
      </section>
    </main>
  )
}

function AccessDeniedPage({ onGoToLogin }: { onGoToLogin: () => void }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-100 px-6 text-center">
      <section className="rounded-3xl bg-white p-10 shadow-xl">
        <h1 className="text-2xl font-black text-slate-800">Acceso no disponible</h1>
        <p className="mt-3 text-slate-500">Esta cuenta no tiene permiso para esta sección.</p>
        <button
          className="mt-6 rounded-xl bg-[#007A55] px-6 py-3 text-sm font-bold text-white transition-transform hover:scale-[0.98] active:scale-95"
          onClick={onGoToLogin}
          type="button"
        >
          Volver al inicio de sesión
        </button>
      </section>
    </main>
  )
}

function placeholderFieldProfile(): typeof fieldProfileSeed {
  const user = getSession()?.user as { name?: string; username?: string } | undefined
  const name = user?.name ?? 'Lector'
  return { area: '-', avatar: name.slice(0, 2).toUpperCase(), gender: '', name, phone: '-', role: 'Lector de medidores', status: 'Aktif', username: user?.username ?? '-' }
}

function isFieldPage(page: Page) {
  return page.startsWith('field-')
}

function isPublicPage(page: Page) {
  return page.startsWith('public-')
}

function renderPage({
  addCustomer,
  addOfficer,
  customers,
  deleteCustomer,
  notify,
  officers,
  page,
  publicFaqs,
  publicMapSettings,
  publicMembers,
  publicProfile,
  publicServiceCards,
  setPage,
  updatePublicMapSettings,
  updatePublicFaqs,
  updatePublicProfileContent,
  updateCustomer,
  selectedOfficerId,
  setSelectedOfficerId,
}: {
  addCustomer: (customer: Customer) => void
  addOfficer: (officer: Officer) => void
  customers: Customer[]
  deleteCustomer: (customerId: string) => void
  notify: (message: string) => void
  officers: Officer[]
  page: Page
  publicFaqs: PublicFaqItem[]
  publicMapSettings: PublicMapSettings
  publicMembers: PublicMember[]
  publicProfile: PublicProfileContent
  publicServiceCards: PublicServiceCard[]
  setPage: (page: Page) => void
  updatePublicMapSettings: (settings: PublicMapSettings, imageFile?: File | null) => Promise<void>
  updatePublicFaqs: (faqs: PublicFaqItem[]) => Promise<void>
  updatePublicProfileContent: (payload: {
    members: PublicMember[]
    profile: PublicProfileContent
    serviceCards: PublicServiceCard[]
  }) => Promise<void>
  updateCustomer: (customer: Customer) => void
  selectedOfficerId: string | null
  setSelectedOfficerId: (officerId: string) => void
}) {
  switch (page) {
    case 'dashboard':
      return <DashboardPage setPage={setPage} />
    case 'customers':
      return <CustomersPage customers={customers} notify={notify} onAddCustomer={addCustomer} onDeleteCustomer={deleteCustomer} onUpdateCustomer={updateCustomer} setPage={setPage} />
    case 'customer-detail':
      return <CustomerDetailPage setPage={setPage} />
    case 'officers':
      return <OfficersPage officers={officers} onAddOfficer={addOfficer} onSelectOfficer={setSelectedOfficerId} setPage={setPage} />
    case 'officer-detail':
      return <OfficerDetailPage officer={officers.find((officer) => officer.id === selectedOfficerId) ?? officers[0]} setPage={setPage} />
    case 'meter-conflicts':
      return <MeterConflictsPage notify={notify} />
    case 'connect-phone':
      return <ConnectPhonePage />
    case 'payments':
      return <PaymentsPage notify={notify} />
    case 'receipts':
      return <ReceiptsPage notify={notify} setPage={setPage} />
    case 'receipt-bulk':
      return <ReceiptBulkPage notify={notify} setPage={setPage} />
    case 'verification':
      return <VerificationPage notify={notify} setPage={setPage} />
    case 'deposit-detail':
      return <DepositDetailPage notify={notify} setPage={setPage} />
    case 'cash':
      return <CashPage notify={notify} />
    case 'expenses':
      return <ExpensesPage notify={notify} />
    case 'map-settings':
      return <PublicMapSettingsPage mapSettings={publicMapSettings} notify={notify} onSave={updatePublicMapSettings} setPage={setPage} />
    case 'transparency':
      return <TransparencyPage setPage={setPage} />
    case 'dusun-detail':
      return <DusunDetailPage setPage={setPage} />
    case 'rt-detail':
      return <RtDetailPage setPage={setPage} />
    case 'reports':
      return <ReportsPage notify={notify} setPage={setPage} />
    case 'report-print':
      return <ReportPrintPage notify={notify} setPage={setPage} />
    case 'system-settings':
      return <SystemSettingsPage notify={notify} />
    case 'pamsimas-profile':
      return (
        <PamsimasProfilePage
          faqs={publicFaqs}
          members={publicMembers}
          notify={notify}
          onSaveFaqs={updatePublicFaqs}
          onSave={updatePublicProfileContent}
          profile={publicProfile}
          serviceCards={publicServiceCards}
        />
      )
    case 'admin-account':
      return <AdminAccountPage notify={notify} />
    case 'admin-help':
      return <AdminHelpPage />
    default:
      return <DashboardPage setPage={setPage} />
  }
}

function renderFieldPage({
  customers,
  customersLoaded,
  dashboardSummary,
  notify,
  onError,
  page,
  profile,
  selectedCustomerId,
  setPage,
  setSelectedCustomerId,
  syncAdminCustomerFromField,
  updateCustomers,
}: {
  customers: FieldCustomer[]
  customersLoaded: boolean
  dashboardSummary: FieldDashboardSummary | null
  notify: (message: string) => void
  onError: (error: unknown) => void
  page: Page
  profile: typeof fieldProfileSeed
  selectedCustomerId: string
  setPage: (page: Page) => void
  setSelectedCustomerId: (customerId: string) => void
  syncAdminCustomerFromField: (customer: FieldCustomer) => void
  updateCustomers: Dispatch<SetStateAction<FieldCustomer[]>>
}) {
  const selectedCustomer = customers.find((customer) => customer.id === selectedCustomerId) ?? customers[0]

  switch (page) {
    case 'field-dashboard':
      return <FieldDashboardPage customers={customers} setPage={setPage} summary={dashboardSummary} />
    case 'field-customers':
      return <FieldCustomersPage customers={customers} onSelectCustomer={setSelectedCustomerId} setPage={setPage} />
    case 'field-customer-detail':
      return selectedCustomer
        ? <FieldCustomerDetailPage
            customer={selectedCustomer}
            notify={notify}
            onCustomerUpdated={(updated) => updateCustomers((current) => current.map((item) => item.id === updated.id ? updated : item))}
            receiptSettings={dashboardSummary}
            setPage={setPage}
          />
        : <FieldCustomersPage customers={customers} onSelectCustomer={setSelectedCustomerId} setPage={setPage} />
    case 'field-meter':
      return (
        <FieldMeterPage
          activePeriod={dashboardSummary?.period}
          billing={dashboardSummary ? { adminFee: dashboardSummary.adminFee, waterRate: dashboardSummary.waterRate } : null}
          customers={customers}
          isLoading={!customersLoaded}
          meterDrums={dashboardSummary?.meterDrums}
          onSaveMeter={(customerId, previousMeter, currentMeter, billAmount, meterSubmittedAt, billingPeriod, extras) =>
            apiService.field.saveMeter(customerId, previousMeter, currentMeter, billAmount, meterSubmittedAt, billingPeriod, extras).then((savedCustomer) => {
              updateCustomers((currentCustomers) => currentCustomers.map((customer) => customer.id === savedCustomer.id ? savedCustomer : customer))
              syncAdminCustomerFromField(savedCustomer)
            }).catch((error: unknown) => {
              onError(error)
              throw error
            })
          }
          selectedCustomerId={selectedCustomerId}
          setPage={setPage}
        />
      )
    case 'field-scan':
      return (
        <FieldScanPage
          activePeriod={dashboardSummary?.period}
          customers={customers}
          isLoading={!customersLoaded}
          notify={notify}
          onCustomersChanged={(changed) => updateCustomers((current) => {
            const ids = new Set(current.map((item) => item.id))
            return [...current.map((item) => changed.find((c) => c.id === item.id) ?? item), ...changed.filter((c) => !ids.has(c.id))]
          })}
          onSelectCustomer={setSelectedCustomerId}
          organizationName={dashboardSummary?.organizationName}
          profile={profile}
          setPage={setPage}
        />
      )
    case 'field-sync':
      return <FieldSyncPage notify={notify} />
    case 'field-profile':
      return <FieldProfilePage profile={profile} />
    case 'field-help':
      return <FieldHelpPage />
    default:
      return <FieldDashboardPage customers={customers} setPage={setPage} summary={dashboardSummary} />
  }
}

function loadStoredFieldCustomers() {
  try {
    const stored = window.localStorage.getItem('pamsimas.mock.field.customers.v1')
    return stored ? JSON.parse(stored) as FieldCustomer[] : fieldCustomersSeed
  } catch {
    return fieldCustomersSeed
  }
}

function persistFieldCustomers(customers: FieldCustomer[]) {
  window.localStorage.setItem('pamsimas.mock.field.customers.v1', JSON.stringify(customers))
}

/**
 * Dentro del APK del lector: sin PC emparejado se muestra solo la pantalla de emparejamiento
 * (QR); con PC emparejado, la app de siempre, que abre en el inicio del lector.
 */
function App() {
  const [emparejado, setEmparejado] = useState(() => !esApp() || Boolean(servidorGuardado()))
  useState(() => {
    if (esApp() && ['/', '/index.html'].includes(window.location.pathname)) window.history.replaceState(null, '', '/lector/inicio')
    return null
  })
  if (!emparejado) {
    return (
      <Suspense fallback={<AppPageFallback />}>
        <EmparejarPage onListo={() => setEmparejado(true)} />
      </Suspense>
    )
  }
  return <AppPrincipal />
}

export default App

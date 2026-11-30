import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { BrandSymbol } from '../../../components/BrandMark'
import { Icon } from '../../../components/Icon'
import heroImage from '../../../assets/portada-agua.jpg'
import type { Customer } from '../../../types'
import { getPublicTransparency } from '../../../app/services/transparencyRepository'
import { appEnvironment } from '../../../app/config/environment'
import { subscribeToRealtimeUpdates } from '../../../app/services/realtimeService'
import type { RegionMonthlyStat } from '../../../utils/regionStats'
import {
  defaultPublicMapSettings,
  defaultPublicMembers,
  defaultPublicProfile,
  defaultPublicServiceCards,
  publicFaq,
  type PublicMember,
  type PublicMapSettings,
  type PublicProfileContent,
  type PublicServiceCard,
} from '../data/publicData'
import '../styles/public.css'
import { PublicMapGuideSection } from '../components/PublicMapGuideSection'
import { PublicProfileSection } from '../components/PublicProfileSection'
import { PublicFooterSection } from '../components/PublicFooterSection'
import { MONTH_NAMES_ES, formatDate, formatMoney, toWhatsappNumber } from '../../../utils/locale'

type PublicLandingPageProps = {
  customers?: Customer[]
  expenses?: string[][]
  faqs?: Array<{ answer: string; id: string; question: string }>
  mapSettings?: PublicMapSettings
  members?: PublicMember[]
  onLogin?: () => void
  profile?: PublicProfileContent
  serviceCards?: PublicServiceCard[]
  summary?: { activeCustomers: number; overduePercentage: number; servedAreas: string[] }
}

const navItems = [
  { id: 'beranda', label: 'Inicio' },
  { id: 'peta-air', label: 'Red de agua' },
  { id: 'pemasukan', label: 'Recaudo' },
  { id: 'pengeluaran', label: 'Gastos' },
  { id: 'tentang-kami', label: 'Nosotros' },
  { id: 'faq', label: 'Preguntas' },
]

type PublicNavSection = typeof navItems[number]['id']

const monthNames = MONTH_NAMES_ES

export function PublicLandingPage({
  customers = [],
  faqs = publicFaq.flatMap((group) => group.items).map((faq, index) => ({ ...faq, id: `default-${index + 1}` })),
  mapSettings = defaultPublicMapSettings,
  members = defaultPublicMembers,
  onLogin,
  profile = defaultPublicProfile,
  serviceCards = defaultPublicServiceCards,
  summary,
}: PublicLandingPageProps) {
  const today = new Date()
  const defaultMonth = monthNames[today.getMonth()]
  const defaultYear = String(today.getFullYear())
  const [activeSection, setActiveSection] = useState('beranda')
  const [isAtTop, setIsAtTop] = useState(true)
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const [incomeMonth, setIncomeMonth] = useState(defaultMonth)
  const [incomeYear, setIncomeYear] = useState(defaultYear)
  const [expenseMonth, setExpenseMonth] = useState(defaultMonth)
  const [expenseYear, setExpenseYear] = useState(defaultYear)
  const [incomeRows, setIncomeRows] = useState<RegionMonthlyStat[]>([])
  const [filteredExpenses, setFilteredExpenses] = useState<string[][]>([])
  const [openFaq, setOpenFaq] = useState<string | null>(faqs[0]?.question ?? null)
  const [refreshRevision, setRefreshRevision] = useState(0)
  const isClickScrollingRef = useRef(false)
  const clickScrollTimeoutRef = useRef<number | undefined>(undefined)

  const activeCustomers = useMemo(() => customers.filter((customer) => customer.status !== 'Nonaktif'), [customers])
  const overdueCustomers = useMemo(() => activeCustomers.filter((customer) => customer.status === 'Menunggak'), [activeCustomers])
  const fallbackServedAreas = useMemo(() => {
    const dusunNames = Array.from(new Set(activeCustomers.map((customer) => extractDusun(customer.area)).filter(Boolean))).sort()

    return dusunNames.length > 0 ? dusunNames.join(', ') : mapSettings.coverage
  }, [activeCustomers, mapSettings.coverage])
  const activeCustomerCount = summary?.activeCustomers ?? activeCustomers.length
  const servedAreas = summary
    ? (summary.servedAreas.length ? summary.servedAreas.join(', ') : 'Aún no hay zonas atendidas')
    : fallbackServedAreas
  const overduePercentage = summary?.overduePercentage ?? (activeCustomers.length > 0 ? Math.round((overdueCustomers.length / activeCustomers.length) * 100) : 0)
  const statCards = [
    { icon: 'team', label: 'Suscriptores', note: 'Suscriptores activos', value: String(activeCustomerCount) },
    { icon: 'map', label: 'Zonas atendidas', note: 'Zonas con servicio activo', value: servedAreas },
    { icon: 'money', label: 'Porcentaje en mora', note: 'Suscriptores con pagos atrasados', value: `${overduePercentage}%` },
  ]
  const isCurrentIncomePeriod = incomeMonth === defaultMonth && incomeYear === defaultYear
  const expenseTotal = useMemo(() => filteredExpenses.reduce((total, expense) => total + parseMoney(expense[7] ?? expense[6] ?? ''), 0), [filteredExpenses])
  const activeNavId = activeSection
  const isTransparentNav = isAtTop && !isMenuOpen
  const whatsappNumber = toWhatsappNumber(mapSettings.contactWhatsapp)
  const fieldOfficerWhatsappUrl = whatsappNumber ? `https://wa.me/${whatsappNumber}` : ''

  useEffect(() => {
    const month = String(monthNames.indexOf(incomeMonth) + 1).padStart(2, '0')
    void getPublicTransparency(month, incomeYear).then((data) => setIncomeRows(data.rows)).catch(() => setIncomeRows([]))
  }, [incomeMonth, incomeYear, refreshRevision])

  useEffect(() => {
    const month = String(monthNames.indexOf(expenseMonth) + 1).padStart(2, '0')
    void getPublicTransparency(month, expenseYear).then((data) => {
      setFilteredExpenses(data.expenses.map((expense) => [
        formatPublicExpenseDate(expense.expense_date),
        expense.category,
        'Caja del acueducto',
        expense.description,
        '1',
        'transaksi',
        formatMoney(expense.amount),
        formatMoney(expense.amount),
      ]))
    }).catch(() => setFilteredExpenses([]))
  }, [expenseMonth, expenseYear, refreshRevision])

  useEffect(() => {
    const requestRefresh = () => setRefreshRevision((revision) => revision + 1)
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') requestRefresh()
    }
    const refreshTimer = appEnvironment.useMockApi ? window.setInterval(requestRefresh, 5000) : undefined
    const unsubscribeRealtime = subscribeToRealtimeUpdates(
      ['finance', 'public-content', 'public-summary', 'public-transparency'],
      requestRefresh,
    )

    window.addEventListener('focus', refreshWhenVisible)
    window.addEventListener('storage', requestRefresh)
    document.addEventListener('visibilitychange', refreshWhenVisible)

    return () => {
      if (refreshTimer) window.clearInterval(refreshTimer)
      unsubscribeRealtime()
      window.removeEventListener('focus', refreshWhenVisible)
      window.removeEventListener('storage', requestRefresh)
      document.removeEventListener('visibilitychange', refreshWhenVisible)
    }
  }, [])

  useEffect(() => {
    const handleScroll = () => setIsAtTop(window.scrollY <= 4)

    handleScroll()
    window.addEventListener('scroll', handleScroll, { passive: true })
    return () => window.removeEventListener('scroll', handleScroll)
  }, [])

  useEffect(() => {
    const sectionIds = navItems.map((item) => item.id)
    const sections = sectionIds
      .map((id) => document.getElementById(id))
      .filter((section): section is HTMLElement => section !== null)

    const latestRatios = new Map<string, number>()

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          latestRatios.set(entry.target.id, entry.isIntersecting ? entry.intersectionRatio : 0)
        })

        if (isClickScrollingRef.current) {
          return
        }

        let winnerId: string | undefined
        let winnerRatio = 0

        sectionIds.forEach((id) => {
          const ratio = latestRatios.get(id) ?? 0
          if (ratio > winnerRatio) {
            winnerRatio = ratio
            winnerId = id
          }
        })

        if (winnerId) {
          setActiveSection(winnerId)
        }
      },
      { rootMargin: '-22% 0px -58% 0px', threshold: [0, 0.12, 0.28, 0.46] },
    )

    sections.forEach((section) => observer.observe(section))
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const routeSectionMap: Record<string, string> = {
      '/sitio/preguntas-frecuentes': 'faq',
      '/sitio/red-de-agua': 'peta-air',
      '/sitio/nosotros': 'tentang-kami',
      '/sitio/transparencia': 'pemasukan',
    }
    const requestedSection = window.location.hash.replace(/^#/, '') || routeSectionMap[window.location.pathname]
    const sectionId = navItems.some((item) => item.id === requestedSection)
      ? requestedSection as PublicNavSection
      : undefined

    if (sectionId) {
      // Set the active menu immediately so a direct URL such as /website/public#faq
      // does not briefly show Beranda as selected while the smooth scroll runs.
      setActiveSection(sectionId)
      window.setTimeout(() => scrollTo(sectionId), 180)
    }
  }, [])

  useEffect(() => {
    const revealNodes = Array.from(document.querySelectorAll<HTMLElement>('.public-reveal'))

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('public-reveal-visible')
          } else {
            entry.target.classList.remove('public-reveal-visible')
          }
        })
      },
      { rootMargin: '0px 0px -10% 0px', threshold: 0.16 },
    )

    revealNodes.forEach((node) => observer.observe(node))
    return () => observer.disconnect()
  }, [])

  function scrollTo(id: string) {
    setIsMenuOpen(false)
    const element = document.getElementById(id)

    if (element) {
      setActiveSection(id)
      isClickScrollingRef.current = true
      window.clearTimeout(clickScrollTimeoutRef.current)
      clickScrollTimeoutRef.current = window.setTimeout(() => {
        isClickScrollingRef.current = false
      }, 900)

      const targetTop = element.getBoundingClientRect().top + window.scrollY - 86
      window.scrollTo({ behavior: 'smooth', top: targetTop })
      window.history.replaceState(null, '', id === 'beranda' ? '/sitio' : `/sitio#${id}`)
    }
  }

  return (
    <div className="min-h-screen overflow-x-hidden bg-[radial-gradient(circle_at_12%_12%,rgba(0,122,85,0.10),transparent_30rem),radial-gradient(circle_at_88%_20%,rgba(6,169,111,0.075),transparent_32rem),radial-gradient(circle_at_16%_56%,rgba(6,169,111,0.08),transparent_34rem),radial-gradient(circle_at_86%_78%,rgba(6,169,111,0.055),transparent_34rem),linear-gradient(180deg,#f7fcff_0%,#eef8ff_15%,#ffffff_32%,#f5fbff_50%,#edf8ff_68%,#ffffff_86%,#f8fcff_100%)] font-sans text-slate-700 selection:bg-emerald-200">
      <nav
        className={`fixed left-0 right-0 top-0 z-50 rounded-b-2xl transition-all duration-500 ${isTransparentNav
          ? 'border-b border-white/10 bg-gradient-to-r from-[#00402c]/34 via-[#007A55]/28 to-[#06A96F]/18 text-white shadow-none backdrop-blur-xl'
          : 'border-b border-emerald-100/80 bg-white/92 text-[#007A55] shadow-[0_14px_36px_rgba(0,122,85,0.12)] backdrop-blur-xl'
          }`}
      >
        <div className="mx-auto flex min-h-[72px] w-full max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <button className="flex items-center gap-3 text-left" onClick={() => scrollTo('beranda')} type="button">
            <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-white shadow-sm ring-1 ring-black/5">
              <BrandSymbol size={30} />
            </span>
            <span className="leading-none">
              <span className={`block text-lg font-black tracking-tight transition-colors duration-500 sm:text-xl ${isTransparentNav ? 'text-white' : 'text-[#007A55]'}`}>{profile.name || 'Acueducto'}</span>
              <span className={`block text-[11px] font-bold uppercase tracking-[0.16em] transition-colors duration-500 ${isTransparentNav ? 'text-white/75' : 'text-emerald-700/70'}`}>UndreoCol</span>
            </span>
          </button>

          <div className="hidden items-center gap-1 md:flex">
            {navItems.map((item) => (
              <button
                className={`rounded-xl px-4 py-2.5 text-sm font-extrabold transition-all duration-300 hover:-translate-y-0.5 ${activeNavId === item.id
                  ? isTransparentNav
                    ? 'bg-white/90 text-[#007A55] shadow-sm shadow-white/20'
                    : 'bg-[#007A55] text-white shadow-sm shadow-emerald-700/18'
                  : isTransparentNav
                    ? 'text-white/72 drop-shadow-[0_2px_12px_rgba(0,0,0,0.45)] hover:bg-white/12 hover:text-white'
                    : 'text-emerald-800/70 hover:bg-emerald-50 hover:text-[#007A55]'
                  }`}
                key={item.id}
                onClick={() => scrollTo(item.id)}
                type="button"
              >
                {item.label}
              </button>
            ))}
            {onLogin && (
              <button
                className="ml-2 rounded-xl bg-white px-5 py-2.5 text-sm font-extrabold text-[#007A55] shadow-sm ring-1 ring-emerald-200 transition-all duration-300 hover:-translate-y-0.5 hover:bg-emerald-50"
                onClick={onLogin}
                type="button"
              >
                Ingresar
              </button>
            )}
          </div>

          <button
            className={`flex h-10 w-10 items-center justify-center rounded-xl transition-all duration-500 md:hidden ${isTransparentNav ? 'bg-white/15 text-white ring-1 ring-white/25 backdrop-blur' : 'bg-[#007A55] text-white ring-1 ring-emerald-100'}`}
            onClick={() => setIsMenuOpen((current) => !current)}
            type="button"
          >
            <Icon name={isMenuOpen ? 'close' : 'menu'} />
          </button>
        </div>

        {isMenuOpen && (
          <div className="mx-4 mb-4 grid gap-2 rounded-2xl border border-slate-100 bg-white p-3 shadow-lg md:hidden">
            {navItems.map((item) => (
              <button
                className={`rounded-xl px-4 py-3 text-left text-sm font-extrabold ${activeNavId === item.id ? 'bg-[#007A55] text-white' : 'text-slate-600 hover:bg-emerald-50'
                  }`}
                key={item.id}
                onClick={() => scrollTo(item.id)}
                type="button"
              >
                {item.label}
              </button>
            ))}
            {onLogin && (
              <button className="rounded-xl bg-[#007A55] px-4 py-3 text-sm font-extrabold text-white" onClick={onLogin} type="button">
                Ingresar
              </button>
            )}
          </div>
        )}
      </nav>

      <main className="w-full max-w-full overflow-x-hidden">
        <section className="relative flex min-h-[88vh] flex-col items-center justify-center overflow-hidden bg-slate-950 px-4 pb-56 pt-28 text-center sm:px-6 sm:pt-32 lg:px-8" id="beranda">
          <img alt="Río de agua limpia en un bosque verde" className="public-hero-zoom absolute inset-0 h-full w-full object-cover" src={heroImage} />
          <div className="absolute inset-0 bg-gradient-to-b from-slate-950/18 via-emerald-950/10 to-slate-950/52" />
          <div className="absolute inset-0 bg-white/12" />
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_34%,rgba(255,255,255,0.16),rgba(6,169,111,0.08)_34%,rgba(6,169,111,0.035)_62%,transparent_78%)]" />
          <div className="pointer-events-none absolute -left-40 -top-40 z-[1] h-[500px] w-[500px] rounded-full bg-[#007A55]/15 blur-[100px]" />
          <div className="pointer-events-none absolute -right-20 top-10 z-[1] h-[400px] w-[400px] rounded-full bg-emerald-400/20 blur-[100px]" />
          <div className="pointer-events-none absolute -bottom-32 left-1/4 z-[1] h-[300px] w-[300px] rounded-full bg-emerald-300/20 blur-[100px]" />

          <div className="relative z-10 flex w-full max-w-6xl flex-col items-center gap-6">
            <h1 className="hero-copy hero-copy-1 max-w-5xl font-black leading-[1.05] tracking-tight text-white drop-shadow-[0_26px_56px_rgba(0,0,0,0.68)]">
              {/* Título principal */}
              <span className="hero-title-ink block text-3xl sm:text-5xl md:text-6xl">
                Servicio de agua para cada hogar
              </span>

              {/* Nombre del acueducto en tamaño medio */}
              <span className="hero-title-brand block text-2xl sm:text-4xl md:text-5xl bg-gradient-to-r from-white via-emerald-100 to-emerald-300 bg-clip-text text-transparent mt-1">
                {profile.name || 'Acueducto comunitario'}
              </span>
            </h1>
            <p className="hero-copy hero-copy-2 max-w-3xl text-base font-semibold leading-relaxed text-white drop-shadow-[0_12px_30px_rgba(0,0,0,0.45)] md:text-xl">
              Consulte la red de agua, el estado de los pagos, los gastos de operación y la junta directiva en un solo lugar.
            </p>
            <div className="hero-copy hero-copy-3 mt-2 flex w-full flex-col justify-center gap-3 sm:w-auto sm:flex-row">
              {fieldOfficerWhatsappUrl && (
                <a className="rounded-full bg-[#007A55] px-7 py-3.5 text-sm font-black text-white shadow-lg shadow-emerald-700/25 transition-all duration-300 hover:-translate-y-1.5 hover:bg-[#06A96F] hover:shadow-2xl hover:shadow-emerald-700/25" href={fieldOfficerWhatsappUrl} rel="noreferrer" target="_blank">
                  Solicitar el servicio
                </a>
              )}
              <button className="rounded-full border border-white/30 bg-white/15 px-7 py-3.5 text-sm font-black text-white backdrop-blur-md transition-all duration-300 hover:-translate-y-1.5 hover:bg-white/25" onClick={() => scrollTo('peta-air')} type="button">
                Ver la red de agua
              </button>
            </div>
          </div>

          <div className="hero-wave-ellipse" aria-hidden="true" />
        </section>

        <section className="relative z-20 -mt-36 bg-transparent pb-16">
          <div className="mx-auto w-full max-w-4xl px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              {statCards.map((stat, index) => (
                <article
                  className="glass-card stat-load group cursor-pointer rounded-[1.25rem] p-3 shadow-glass-glow transition-all duration-500 hover:-translate-y-1.5 hover:shadow-card-elevated active:scale-95 sm:p-3.5"
                  key={stat.label}
                  tabIndex={0}
                  style={{ animationDelay: `${1280 + index * 220}ms` }}
                >
                  <div className="mb-2.5 flex items-center gap-2.5">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-sm text-[#007A55] transition-transform duration-300 group-hover:scale-110 group-hover:bg-emerald-50 group-hover:text-[#06A96F]">
                      <Icon name={stat.icon} />
                    </span>
                    <p className="text-[10px] font-black uppercase tracking-[0.11em] text-slate-400">{stat.label}</p>
                  </div>
                  <strong className={`block min-h-6 font-black leading-tight text-[#007A55] ${stat.label === 'Porcentaje en mora' ? 'text-base sm:text-lg' : 'text-base sm:text-lg md:text-xl'}`}>{stat.value}</strong>
                  <span className="mt-1.5 block text-[11px] font-semibold leading-relaxed text-slate-500 sm:text-xs">{stat.note}</span>
                  {stat.label === 'Porcentaje en mora' && (
                    <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-100">
                      <div className="animated-progress h-full rounded-full bg-gradient-to-r from-[#007A55] to-[#06A96F]" style={{ '--target-width': `${overduePercentage}%` } as CSSProperties} />
                    </div>
                  )}
                </article>
              ))}
            </div>
          </div>
        </section>

        <div className="relative overflow-hidden border-t border-emerald-100/80 bg-[radial-gradient(circle_at_8%_18%,rgba(6,169,111,0.12),transparent_28rem),radial-gradient(circle_at_92%_34%,rgba(0,122,85,0.13),transparent_32rem),radial-gradient(circle_at_16%_72%,rgba(45,212,191,0.10),transparent_30rem),linear-gradient(180deg,#ffffff_0%,rgba(240,253,250,0.58)_30%,rgba(240,250,245,0.72)_62%,rgba(255,255,255,0.92)_100%)] pt-6">
          <div className="pointer-events-none relative z-10 mx-auto h-px w-4/5 max-w-4xl bg-gradient-to-r from-transparent via-emerald-300/70 to-transparent" aria-hidden="true" />
          <div className="pointer-events-none absolute left-[-10rem] top-20 h-[38rem] w-[38rem] animate-ambient-drift rounded-full bg-[#007A55]/25 blur-[130px]" />
          <div className="pointer-events-none absolute right-[-8rem] top-[28rem] h-[35rem] w-[35rem] animate-ambient-drift rounded-full bg-emerald-400/30 blur-[130px] [animation-delay:1.8s]" />
          <div className="pointer-events-none absolute left-[15%] top-[60rem] h-[30rem] w-[30rem] animate-ambient-drift rounded-full bg-emerald-400/28 blur-[120px] [animation-delay:3.2s]" />
          <div className="pointer-events-none absolute right-[8%] bottom-24 h-[34rem] w-[34rem] animate-ambient-drift rounded-full bg-[#007A55]/18 blur-[140px] [animation-delay:4.4s]" />
          <PublicMapGuideSection mapSettings={mapSettings} />

          <section className="public-section-flow public-section-income relative mx-auto w-full max-w-7xl overflow-hidden px-4 py-24 sm:px-6 lg:px-8" id="pemasukan">
            <SectionHeader
              title={`Recaudo de ${incomeMonth} ${incomeYear}`}
              text="Resumen del pago por sector, sin tablas largas."
            />
            <div className="glass-panel public-reveal mt-8 rounded-[2rem] p-5 shadow-card-elevated sm:p-7">
              <p className="mb-2 text-xs font-semibold text-slate-400">Las cifras por sector usan los suscriptores activos (los mismos datos de la administración).</p>
              <PeriodFilter month={incomeMonth} onMonthChange={setIncomeMonth} onYearChange={setIncomeYear} year={incomeYear} />
              {isCurrentIncomePeriod && (
                <p className="transparency-live-note public-transparency-period-note">
                  Los datos de {incomeMonth} {incomeYear} no son definitivos: el porcentaje se actualiza hasta fin de mes con los pagos verificados.
                </p>
              )}
              <div className="mt-8 grid gap-7">
                {incomeRows.length === 0 && (
                  <div className="public-empty-period">
                    No hay información para {incomeMonth} {incomeYear}.
                  </div>
                )}
                {incomeRows.map((row, index) => (
                  <div className="glass-card public-reveal rounded-2xl p-5 transition-all duration-300 hover:scale-[1.015] hover:bg-white/60 hover:shadow-card-elevated" key={row.name} style={{ transitionDelay: `${index * 80}ms` }}>
                    <div className="mb-4 flex items-end justify-between gap-5">
                      <div>
                        <h3 className="text-xl font-black text-[#007A55]">{row.name}</h3>
                        <p className="mt-1 text-sm font-semibold text-slate-500">{row.paid} de {row.total} suscriptores han pagado</p>
                      </div>
                      <strong className="text-3xl font-black text-[#007A55]">{row.progress}%</strong>
                    </div>
                    <div className="h-5 overflow-hidden rounded-full bg-white shadow-inner">
                      <div
                        className="animated-progress h-full rounded-full shadow-[0_0_26px_rgba(6,169,111,0.20)]"
                        style={{ '--target-width': `${row.progress}%`, ...getProgressSpectrumStyle(row.progress) } as CSSProperties}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>

          <section className="public-section-flow public-section-expense relative overflow-hidden">
            <div className="mx-auto grid w-full max-w-7xl grid-cols-1 gap-6 px-4 py-24 sm:px-6 lg:grid-cols-[1fr_3fr] lg:px-8" id="pengeluaran">
              <aside className="public-reveal lg:sticky lg:top-28 lg:self-start">
                <div className="glass-panel public-expense-summary-card rounded-[2rem] p-6 shadow-card-elevated transition-all duration-300 hover:-translate-y-1 hover:shadow-glass-glow sm:p-7">
                  <h2 className="public-gradient-heading text-3xl font-black leading-tight tracking-tight md:text-4xl">Gastos de {expenseMonth} {expenseYear}</h2>
                  <p className="mt-4 text-base font-semibold leading-relaxed text-slate-500">Elija el periodo para ver el total de gastos de operación.</p>
                  <PeriodFilter month={expenseMonth} onMonthChange={setExpenseMonth} onYearChange={setExpenseYear} year={expenseYear} />
                  <div className="mt-6 rounded-2xl bg-gradient-to-br from-[#007A55] via-emerald-700 to-[#06A96F] p-6 text-white shadow-lg shadow-emerald-700/20 transition-all duration-300 hover:scale-[1.025] hover:shadow-2xl hover:shadow-emerald-700/25">
                    <p className="text-xs font-black uppercase tracking-[0.14em] text-white/70">Total de gastos</p>
                    <strong className="mt-2 block text-3xl font-black sm:text-4xl">{formatMoney(expenseTotal)}</strong>
                    <span className="mt-3 block text-sm font-semibold text-white/78">{filteredExpenses.length} movimientos en el periodo</span>
                  </div>
                </div>
              </aside>

              <div className="glass-panel public-reveal public-expense-card overflow-hidden rounded-[2rem] shadow-card-elevated">
                <div className="flex flex-col gap-2 border-b border-emerald-50 px-6 py-6 sm:flex-row sm:items-end sm:justify-between">
                  <div>
                    <h3 className="text-xl font-black text-slate-800">Gastos</h3>
                    <p className="mt-1 text-sm font-semibold text-slate-500">Gastos de operación publicados.</p>
                  </div>
                  <span className="w-max rounded-full bg-emerald-50 px-4 py-2 text-xs font-black uppercase tracking-[0.12em] text-[#007A55]">Desplace verticalmente</span>
                </div>
                <div className="public-expense-table-wrap">
                  <table className="expense-clean-table w-full">
                    <thead>
                      <tr>
                        <th className="w-[140px]">Fecha</th>
                        <th className="min-w-[300px]">Descripción</th>
                        <th className="w-[150px]">Categoría</th>
                        <th className="w-[160px] text-right">Valor</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredExpenses.length > 0 ? (
                        filteredExpenses.map((expense, index) => (
                          <tr className="transition-all duration-200 hover:scale-[1.006] hover:bg-emerald-50/70 hover:shadow-[0_12px_30px_rgba(0,122,85,0.10)]" key={`${expense[0]}-${expense[3]}-${index}`}>
                            <td className="font-bold text-slate-500">{expense[0]}</td>
                            <td>
                              <p className="font-black text-slate-800">{expense[3] ?? expense[1]}</p>
                            </td>
                            <td>
                              <span className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-black text-slate-500">{expense[1] ?? 'Operación'}</span>
                            </td>
                            <td className="text-right font-black text-rose-500">{expense[7] ?? expense[6]}</td>
                          </tr>
                        ))
                       ) : (
                         <tr>
                           <td className="text-center font-semibold text-slate-500" colSpan={4}>No hay gastos en {expenseMonth} {expenseYear}.</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
                <div className="flex flex-col gap-3 border-t border-slate-100 px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-sm font-semibold text-slate-500">
                    Mostrando {filteredExpenses.length} gastos del periodo
                  </p>
                  <span className="rounded-full bg-slate-100 px-4 py-2 text-xs font-black uppercase tracking-[0.12em] text-slate-500">Desplace la tabla</span>
                </div>
              </div>
            </div>
          </section>

          <PublicProfileSection members={members} profile={profile} serviceCards={serviceCards} />

          <section className="public-section-flow public-section-faq relative mx-auto w-full max-w-6xl overflow-hidden px-4 py-24 sm:px-6 lg:px-8" id="faq">
            <div className="public-reveal max-w-4xl">
              <h2 className="public-gradient-heading text-4xl font-black tracking-tight md:text-6xl">Preguntas frecuentes</h2>
              <p className="mt-5 text-base font-semibold leading-relaxed text-slate-600 md:text-lg">
                Preguntas comunes sobre el servicio, los pagos, las conexiones nuevas y el reporte de fallas.
              </p>
            </div>
            <div className="public-faq-list public-reveal mt-10">
              {faqs.length === 0 && (
                <p className="rounded-3xl border border-emerald-100 bg-white/80 px-6 py-8 text-sm font-semibold text-slate-500">
                  Aún no hay preguntas publicadas.
                </p>
              )}
              {faqs.map((faq, index) => {
                const isOpen = openFaq === faq.question

                return (
                  <button
                    className={isOpen ? 'open' : ''}
                    key={faq.question}
                    onClick={() => setOpenFaq(isOpen ? null : faq.question)}
                    style={{ transitionDelay: `${index * 70}ms` }}
                    type="button"
                  >
                    <b>{faq.question}</b>
                    <strong>+</strong>
                    <i>{faq.answer}</i>
                  </button>
                )
              })}
            </div>
          </section>
        </div>
      </main>

      <PublicFooterSection onMapClick={() => scrollTo('peta-air')} onTransparencyClick={() => scrollTo('pemasukan')} profile={profile} />
      {fieldOfficerWhatsappUrl && (
        <a className="public-wa-float" href={fieldOfficerWhatsappUrl} rel="noreferrer" target="_blank" aria-label="Escríbanos por WhatsApp">
          <Icon name="whatsapp" />
        </a>
      )}
    </div>
  )
}

function SectionHeader({ text, title }: { text: string; title: string }) {
  return (
    <div className="public-reveal max-w-4xl">
      <h2 className="public-gradient-heading text-4xl font-black tracking-tight md:text-6xl">{title}</h2>
      <p className="mt-5 text-base font-semibold leading-relaxed text-slate-600 md:text-lg">{text}</p>
    </div>
  )
}

function PeriodFilter({
  month,
  onMonthChange,
  onYearChange,
  year,
}: {
  month: string
  onMonthChange: (month: string) => void
  onYearChange: (year: string) => void
  year: string
}) {
  const years = ['2026', '2025', '2024']

  return (
    <div className="public-period-filter glass-panel public-reveal mt-6">
      <label className="public-period-field">
        <span>Mes</span>
        <select onChange={(event) => onMonthChange(event.target.value)} value={month}>
          {monthNames.map((monthName) => <option key={monthName}>{monthName}</option>)}
        </select>
      </label>
      <label className="public-period-field">
        <span>Año</span>
        <select onChange={(event) => onYearChange(event.target.value)} value={year}>
          {years.map((yearValue) => <option key={yearValue}>{yearValue}</option>)}
        </select>
      </label>
    </div>
  )
}


function extractDusun(area: string) {
  return area.split('/')[0]?.trim() ?? ''
}

function parseMoney(value: string) {
  return Number(value.replace(/[^\d]/g, '')) || 0
}

function formatPublicExpenseDate(value: string) {
  return formatDate(value)
}

const PROGRESS_SPECTRUM = 'linear-gradient(90deg, #ef4444 0%, #eab308 33%, #f97316 66%, #007A55 100%)'

function getProgressSpectrumStyle(progress: number): CSSProperties {
  const clamped = Math.min(Math.max(progress, 1), 100)

  return {
    backgroundImage: PROGRESS_SPECTRUM,
    backgroundPosition: '0 0',
    backgroundSize: `${(100 / clamped) * 100}% 100%`,
  }
}


import { useState, type ReactNode } from 'react'
import { BrandName, BrandSymbol } from '../../../components/BrandMark'
import { Icon } from '../../../components/Icon'
import { resolvePath } from '../../../app/router/routeConfig'
import type { Page, SetPage } from '../../../types'
import { logout } from '../../../app/services/authService'
import type { FieldProfile } from '../data/petugasData'
import { useSyncStatus } from '../../../app/offline/useSyncStatus'
import { useInstalarApp } from '../../../app/pwa/instalarApp'

const petugasNav: Array<{ icon: string; label: string; page: Page }> = [
  { icon: 'grid', label: 'Inicio', page: 'field-dashboard' },
  { icon: 'user', label: 'Suscriptores', page: 'field-customers' },
  { icon: 'search', label: 'Escanear', page: 'field-scan' },
  { icon: 'chart', label: 'Lectura', page: 'field-meter' },
  { icon: 'upload', label: 'Sincronización', page: 'field-sync' },
]

type PetugasLayoutProps = {
  children: ReactNode
  page: Page
  profile: FieldProfile
  setPage: SetPage
}

export function PetugasLayout({ children, page, profile, setPage }: PetugasLayoutProps) {
  const [isSidebarOpen, setIsSidebarOpen] = useState(false)
  const sync = useSyncStatus()
  const app = useInstalarApp()
  const needsAttention = sync.rejected + sync.conflicts
  const syncLabel = !sync.isOnline
    ? `Sin conexión${sync.pending ? ` · ${sync.pending} por enviar` : ''}`
    : sync.isSyncing
      ? 'Sincronizando...'
      : sync.pending
        ? `${sync.pending} por enviar`
        : sync.photosPending
          ? `${sync.photosPending} fotos por enviar`
          : needsAttention
          ? `${needsAttention} por revisar`
          : 'Al día'

  function navigate(nextPage: Page) {
    setPage(nextPage)
    setIsSidebarOpen(false)
  }

  return (
    <div className={`app-shell petugas-shell ${isSidebarOpen ? 'sidebar-open' : ''}`}>
      <aside className="sidebar">
        <div className="brand">
          <BrandSymbol />
          <div>
            <strong><BrandName /></strong>
            <span>Acueducto comunitario</span>
          </div>
        </div>
        <nav>
          {petugasNav.map((item) => (
            <a
              className={isActive(page, item.page) ? 'active' : ''}
              href={resolvePath(item.page)}
              key={item.page}
              onClick={(event) => {
                event.preventDefault()
                navigate(item.page)
              }}
            >
              <Icon name={item.icon} />
              {item.label}
            </a>
          ))}
        </nav>
        <div className="sidebar-footer">
          <a
            className={page === 'field-help' ? 'active' : ''}
            href={resolvePath('field-help')}
            onClick={(event) => {
              event.preventDefault()
              navigate('field-help')
            }}
          >
            <Icon name="help" />
            Ayuda
          </a>
          <a
            className={page === 'field-profile' ? 'active' : ''}
            href={resolvePath('field-profile')}
            onClick={(event) => {
              event.preventDefault()
              navigate('field-profile')
            }}
          >
            <Icon name="user" />
            Mi perfil
          </a>
          <a
            className="danger"
            href={resolvePath('login')}
            onClick={(event) => {
              event.preventDefault()
              logout()
              navigate('login')
            }}
          >
            Cerrar sesión
          </a>
        </div>
      </aside>
      <button
        aria-label="Cerrar menú"
        className="sidebar-backdrop"
        onClick={() => setIsSidebarOpen(false)}
        type="button"
      />
      <main className="main-panel">
        <header className="topbar">
          <button aria-label="Abrir menú" className="mobile-menu-button" onClick={() => setIsSidebarOpen(true)} type="button">
            <Icon name="menu" />
          </button>
          <div className="topbar-actions">
            <button
              aria-live="polite"
              className="topbar-help"
              onClick={() => navigate('field-sync')}
              style={{ borderColor: !sync.isOnline || needsAttention ? '#f59e0b' : undefined }}
              title="Lecturas guardadas en este celular"
              type="button"
            >
              <Icon name="upload" />{syncLabel}
            </button>
            {app.puedeInstalar && (
              <button className="topbar-help topbar-instalar" onClick={() => void app.instalar()} type="button"><Icon name="download" />Instalar app</button>
            )}
            <button className="topbar-help" onClick={() => navigate('field-help')} type="button"><Icon name="help" />Ayuda</button>
            <div className="admin-pill">
              <div>
                <strong>{profile.name}</strong>
                <span>{profile.role}</span>
              </div>
              <div className="avatar">{profile.photo ? <img alt={profile.name} src={profile.photo} /> : profile.avatar}</div>
            </div>
          </div>
        </header>
        <div className="content-area">{children}</div>
      </main>
    </div>
  )
}

function isActive(page: Page, navPage: Page) {
  const childPages: Partial<Record<Page, Page[]>> = {
    'field-customers': ['field-customer-detail'],
  }

  return page === navPage || childPages[navPage]?.includes(page) === true
}

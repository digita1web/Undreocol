import { useState, type ReactNode } from 'react'
import { BrandName, BrandSymbol } from '../../../components/BrandMark'
import { Icon } from '../../../components/Icon'
import type { Page, SetPage } from '../../../types'
import { scrollToPublicSection, usePublicScrollSpy, type PublicSectionId } from '../hooks/usePublicScrollSpy'
import '../styles/public.css'

const publicNav: { id: PublicSectionId; label: string }[] = [
  { id: 'home', label: 'Inicio' },
  { id: 'map', label: 'Red de agua' },
  { id: 'transparency', label: 'Transparencia' },
  { id: 'about', label: 'Nosotros' },
  { id: 'faq', label: 'Preguntas' },
]

export function PublicLayout({ children, setPage }: { children: ReactNode; page: Page; setPage: SetPage }) {
  const [menuOpen, setMenuOpen] = useState(false)
  const activeSection = usePublicScrollSpy()

  function goToSection(sectionId: PublicSectionId) {
    setMenuOpen(false)
    setPage('public-home')
    window.history.replaceState(null, '', sectionId === 'home' ? '/sitio' : `/sitio#${sectionId}`)
    requestAnimationFrame(() => scrollToPublicSection(sectionId))
  }

  function goToLogin() {
    setMenuOpen(false)
    setPage('login')
  }

  return (
    <div className="public-shell">
      <header className="public-header-spa">
        <div className="public-header-inner">
          <button className="public-brand" onClick={() => goToSection('home')} type="button">
            <BrandSymbol size={36} />
            <span><BrandName /></span>
          </button>

          <nav className="public-nav-spa" aria-label="Navegación">
            {publicNav.map((item) => (
              <button
                className={activeSection === item.id ? 'active' : ''}
                key={item.id}
                onClick={() => goToSection(item.id)}
                type="button"
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="public-header-actions">
            <button className="public-login-button" onClick={goToLogin} type="button">Ingresar</button>
            <button className="public-menu-button" onClick={() => setMenuOpen((isOpen) => !isOpen)} type="button" aria-label="Abrir menú">
              <Icon name="menu" />
            </button>
          </div>
        </div>

        {menuOpen && (
          <nav className="public-mobile-nav" aria-label="Navegación móvil">
            {publicNav.map((item) => (
              <button
                className={activeSection === item.id ? 'active' : ''}
                key={item.id}
                onClick={() => goToSection(item.id)}
                type="button"
              >
                {item.label}
              </button>
            ))}
            <button className="public-login-button mobile" onClick={goToLogin} type="button">Ingreso de lectores</button>
          </nav>
        )}
      </header>

      <main className="public-main">{children}</main>

      <footer className="public-footer-spa">
        <div>
          <strong><BrandName /></strong>
          <p>Información del servicio de agua, red de acueducto, transparencia de cobros y guía para los usuarios.</p>
        </div>
        <div>
          <span>Contacto</span>
          <b>+62 812-3456-7890</b>
        </div>
      </footer>
    </div>
  )
}

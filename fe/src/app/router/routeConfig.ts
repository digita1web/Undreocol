import type { Page } from '../../types'

export const pageRoutes: Record<Page, string> = {
  login: '/login',
  'public-home': '/sitio',
  'public-map': '/sitio/red-de-agua',
  'public-transparency': '/sitio/transparencia',
  'public-issues': '/sitio/historial-de-fallas',
  'public-complaint': '/sitio/reclamos',
  'public-faq': '/sitio/preguntas-frecuentes',
  'public-about': '/sitio/nosotros',
  'public-contact': '/sitio/contacto',
  dashboard: '/admin/inicio',
  customers: '/admin/suscriptores',
  'customer-detail': '/admin/suscriptores/detalle',
  officers: '/admin/lectores',
  'officer-detail': '/admin/lectores/detalle',
  receipts: '/admin/recibos',
  'receipt-bulk': '/admin/recibos/impresion',
  payments: '/admin/pagos',
  'meter-conflicts': '/admin/conflictos-lecturas',
  'connect-phone': '/admin/conectar-celular',
  verification: '/admin/verificar-entregas',
  'deposit-detail': '/admin/verificar-entregas/detalle',
  cash: '/admin/caja',
  expenses: '/admin/gastos',
  'map-settings': '/admin/mapa-publico',
  transparency: '/admin/transparencia-por-zona',
  'dusun-detail': '/admin/transparencia-por-zona/sector',
  'rt-detail': '/admin/transparencia-por-zona/manzana',
  reports: '/admin/reportes',
  'report-print': '/admin/reportes/imprimir',
  'system-settings': '/admin/ajustes',
  'pamsimas-profile': '/admin/perfil-acueducto',
  'admin-account': '/admin/mi-cuenta',
  'admin-help': '/admin/ayuda',
  'field-dashboard': '/lector/inicio',
  'field-customers': '/lector/suscriptores',
  'field-customer-detail': '/lector/suscriptores/detalle',
  'field-meter': '/lector/lectura',
  'field-scan': '/lector/escanear',
  'field-sync': '/lector/sincronizacion',
  'field-profile': '/lector/perfil',
  'field-help': '/lector/ayuda',
}

const routePages = Object.entries(pageRoutes).reduce<Record<string, Page>>((routes, [page, path]) => {
  routes[path] = page as Page
  return routes
}, {})

export function resolvePage(pathname: string): Page {
  if (pathname === '/lector' || pathname === '/petugas') {
    return 'field-dashboard'
  }

  if (pathname === '/' || pathname === '/sitio' || pathname === '/website') {
    return 'public-home'
  }

  return routePages[pathname] ?? 'dashboard'
}

export function resolvePath(page: Page) {
  return pageRoutes[page]
}

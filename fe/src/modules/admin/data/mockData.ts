import type { AppData, NavEntry } from '../../../types'
import {
  presentationBills,
  presentationDashboard,
  presentationExpenses,
  presentationCustomers,
  presentationOfficers,
} from './presentationData'

export const fallbackData: AppData = {
  dashboard: presentationDashboard,
  customers: presentationCustomers,
  officers: presentationOfficers,
}

export const navGroups: NavEntry[] = [
  { type: 'link', page: 'dashboard', label: 'Inicio', icon: 'grid' },
  {
    type: 'group',
    id: 'data',
    label: 'Registros',
    icon: 'team',
    items: [
      { page: 'customers', label: 'Suscriptores' },
      { page: 'officers', label: 'Lectores' },
      { page: 'connect-phone', label: 'Conectar un celular' },
    ],
  },
  {
    type: 'group',
    id: 'tagihan',
    label: 'Facturación',
    icon: 'receipt',
    items: [
      { page: 'receipts', label: 'Imprimir recibos' },
      { page: 'payments', label: 'Registrar pagos' },
      { page: 'meter-conflicts', label: 'Conflictos de lecturas' },
    ],
  },
  {
    type: 'group',
    id: 'transparansi',
    label: 'Caja y transparencia',
    icon: 'wallet',
    items: [
      { page: 'cash', label: 'Caja' },
      { page: 'expenses', label: 'Gastos' },
      { page: 'transparency', label: 'Transparencia por zona' },
    ],
  },
  {
    type: 'group',
    id: 'publik',
    label: 'Sitio público',
    icon: 'drop',
    items: [
      { page: 'pamsimas-profile', label: 'Perfil público' },
      { page: 'map-settings', label: 'Mapa de la red' },
    ],
  },
  { type: 'link', page: 'reports', label: 'Informes', icon: 'chart' },
]

export const billRows = presentationBills.map((row) => [
  row.invoice,
  row.customerId,
  row.customerName,
  row.wilayah,
  row.officer,
  row.usage,
  row.total,
  row.status,
])

export const customerBillHistory = [
  ['November 2023', '124', '140', '16', 'Rp 48.000', 'Belum Lunas'],
  ['Oktober 2023', '110', '124', '14', 'Rp 42.000', 'Lunas'],
  ['September 2023', '95', '110', '15', 'Rp 45.000', 'Lunas'],
  ['Agustus 2023', '82', '95', '13', 'Rp 39.000', 'Lunas'],
]

export const officerDepositHistory = [
  ['25 Jan 2026', 'Jan 2026', '5', 'Rp200.000', 'Rp50.000', 'Rp250.000', 'Menunggu Verifikasi', 'Lihat Detail'],
  ['20 Jan 2026', 'Jan 2026', '45', 'Rp1.500.000', 'Rp500.000', 'Rp2.000.000', 'Sudah Diverifikasi', 'Lihat Detail'],
  ['15 Jan 2026', 'Jan 2026', '40', 'Rp1.250.000', 'Rp500.000', 'Rp1.750.000', 'Sudah Diverifikasi', 'Lihat Detail'],
]

export const expenseRows = presentationExpenses

export { presentationBills }

export const regionRows = [
  ['Sector 1', '90%', '135 / 150 KK telah membayar', 'blue'],
  ['Sector 2', '85%', '102 / 120 KK telah membayar', 'blue'],
  ['Sector 3', '82%', '139 / 170 KK telah membayar', 'orange'],
]

export const rtRows = [
  ['Manzana 1', '25', '23', '2', '92%'],
  ['Manzana 2', '30', '23', '7', '76%'],
  ['Manzana 3', '20', '18', '2', '90%'],
  ['Manzana 4', '25', '18', '7', '72%'],
]

export const unpaidCustomerRows = [
  ['PAM-2608-002', 'Budi Santoso', 'Jl. Mawar No. 12', 'Rp 45.000'],
  ['PAM-2608-006', 'Citra', 'Jl. Melati No. 5', 'Rp 32.500'],
  ['PAM-2608-009', 'Deni', 'Gg. Kenanga No. 2', 'Rp 50.000'],
  ['PAM-2608-013', 'Eka', 'Jl. Mawar No. 18', 'Rp 28.000'],
]

export const reportIncomeRows = [
  ['Tagihan Air Reguler', '142', '3.550.000'],
  ['Pasang Baru', '1', '500.000'],
  ['Denda Keterlambatan', '8', '200.000'],
]

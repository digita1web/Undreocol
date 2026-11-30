import type { Customer, Officer } from '../../../types'
import { makeAvatarPhoto } from '../../../utils/avatar'
import { areaUnits, findAreaByKampung, formatArea, type AreaUnit } from './regionData'
import { formatMoney } from '../../../utils/locale'

type CustomerSeed = {
  name: string
  kampung: string
  note?: string
}

export type BillingRow = {
  customerId: string
  customerName: string
  invoice: string
  meterEnd: number
  meterStart: number
  month: 'Juli 2026' | 'Agustus 2026'
  officer: string
  status: 'Belum Dicetak' | 'Sudah Dicetak'
  total: string
  usage: string
  wilayah: string
}

export type DepositRecord = {
  cash: string
  customerCount: string
  id: string
  officer: string
  period: 'Juli 2026' | 'Agustus 2026'
  qris: string
  status: 'Menunggu' | 'Diverifikasi' | 'Ditolak'
  total: string
  transactionAt: string
}

export type DepositCustomerRecord = {
  amount: string
  customerId: string
  method: 'Tunai' | 'QRIS'
  name: string
  status: 'Pending' | 'Lunas' | 'Ditolak'
}

const realDusun3Seeds: CustomerSeed[] = [
  { name: 'Kamaludin', kampung: 'Villa Rosa', note: 'No awal - no baru' },
  { name: 'Asep Sopian', kampung: 'Villa Rosa' },
  { name: 'Wiwin', kampung: 'Villa Rosa' },
  { name: 'Hasanah', kampung: 'Villa Rosa' },
  { name: 'Odah', kampung: 'Villa Rosa', note: 'Kilo meter tidak jalan' },
  { name: 'Agus Suherman', kampung: 'Villa Rosa' },
  { name: 'Siti Aijah', kampung: 'Villa Rosa' },
  { name: 'Ajat Sudrajat', kampung: 'Villa Rosa' },
  { name: 'Yani Mulyana', kampung: 'Villa Rosa' },
  { name: 'Abdulah', kampung: 'Villa Rosa', note: 'Kilo meter tidak jalan' },
  { name: 'Sariah', kampung: 'Villa Rosa' },
  { name: 'Devia Mars', kampung: 'Villa Rosa' },
  { name: 'Asep Hardiman', kampung: 'Villa Rosa' },
  { name: 'Uti', kampung: 'Villa Rosa', note: 'Kilo meter tidak jalan' },
  { name: 'Uloh', kampung: 'Villa Rosa', note: 'Kilo meter tidak jalan' },
  { name: 'Fauzi', kampung: 'Villa Rosa' },
  { name: 'Siti Sopiah', kampung: 'Villa Rosa' },
  { name: 'Ahmad Yani', kampung: 'Villa Rosa' },
  { name: 'Suherman', kampung: 'Villa Rosa' },
  { name: 'Angela', kampung: 'Villa Rosa' },
  { name: 'Saprudin', kampung: 'Villa Rosa' },
  { name: 'Rohimat', kampung: 'Villa Rosa' },
  { name: 'Solihin', kampung: 'Villa Rosa' },
  { name: 'Opi Novitasari', kampung: 'Villa Rosa' },
  { name: 'Ani', kampung: 'Villa Rosa' },
  { name: 'Susan', kampung: 'Villa Rosa' },
  { name: 'Anita', kampung: 'Villa Rosa' },
  { name: 'Ahmad', kampung: 'Villa Rosa' },
  { name: 'Nyai Nasad', kampung: 'Villa Rosa' },
  { name: 'Rezaldy', kampung: 'Villa Rosa' },
  { name: 'Anjar', kampung: 'Villa Rosa' },
  { name: 'Saepul', kampung: 'Villa Rosa' },
  { name: 'Sri Resida', kampung: 'Villa Rosa' },
  { name: 'Mulyani', kampung: 'Villa Rosa' },
  { name: 'Nunung N.', kampung: 'Villa Rosa', note: 'Kilo meter tidak jalan' },
  { name: 'A. Sarkosyah', kampung: 'Villa Rosa' },
  { name: 'Dede Rodiah', kampung: 'Villa Rosa' },
  { name: 'Rohman S.', kampung: 'Villa Rosa', note: 'Kilo meter tidak jalan' },
  { name: 'Irpan Yusuf', kampung: 'Villa Rosa', note: 'Kilo meter tunggak/tak jalan' },
  { name: 'Isop Nurhasan', kampung: 'Villa Rosa' },
  { name: 'Usep Solihin', kampung: 'Villa Rosa' },
  { name: 'U. Sambas', kampung: 'Villa Rosa', note: 'Kilo meter tidak jalan' },
  { name: 'Siti Masitoh', kampung: 'Villa Rosa' },
  { name: 'Ade Rohiyah', kampung: 'Villa Rosa' },
  { name: 'Dede', kampung: 'Villa Rosa', note: 'Kilo meter tidak jalan' },
  { name: 'Lulu Budiarsih', kampung: 'Villa Rosa', note: 'Kilo meter rusak' },
  { name: 'Latina', kampung: 'Villa Rosa' },
  { name: 'Ajat Sudrajat II', kampung: 'Villa Rosa' },
  { name: 'Ahmad J.', kampung: 'Bobojong' },
  { name: 'Winda', kampung: 'Santa Ana' },
  { name: 'Eleng Susilawati', kampung: 'Santa Ana' },
  { name: 'Eneng', kampung: 'Santa Ana' },
  { name: 'Cahya', kampung: 'Santa Ana' },
  { name: 'Bos Dipan', kampung: 'Santa Ana' },
  { name: 'Kuraesih', kampung: 'Santa Ana' },
  { name: 'Mae Munah', kampung: 'Santa Ana', note: 'Kilo meter tidak jalan' },
  { name: 'Usup', kampung: 'Santa Ana' },
  { name: 'Usmas', kampung: 'Santa Ana' },
  { name: 'Hendrik', kampung: 'Santa Ana' },
  { name: 'Titi', kampung: 'Santa Ana', note: 'Kilo meter tidak jalan' },
  { name: 'Rijan', kampung: 'Santa Ana' },
  { name: 'Rendi', kampung: 'Santa Ana' },
  { name: 'Sani', kampung: 'Santa Ana' },
  { name: 'Pian', kampung: 'Santa Ana' },
  { name: 'Enyin', kampung: 'Santa Ana' },
  { name: 'Yoyom', kampung: 'Santa Ana' },
  { name: 'Mara', kampung: 'Santa Ana' },
  { name: 'Lilis R.', kampung: 'Santa Ana' },
  { name: 'Bos Endang', kampung: 'Santa Ana' },
  { name: 'Nur', kampung: 'Santa Ana' },
  { name: 'Euis', kampung: 'Santa Ana' },
  { name: 'Bahar', kampung: 'Santa Ana', note: 'Kilo meter tidak jalan' },
  { name: 'Yana', kampung: 'Santa Ana' },
  { name: 'Ayi', kampung: 'Santa Ana' },
  { name: 'Mira', kampung: 'Santa Ana' },
  { name: 'Agus', kampung: 'Santa Ana' },
  { name: 'Aji', kampung: 'Santa Ana' },
  { name: 'Imas', kampung: 'Santa Ana' },
  { name: 'Ayu', kampung: 'Santa Ana' },
  { name: 'Supriyanto', kampung: 'Santa Ana' },
  { name: 'Ajang A.', kampung: 'Santa Ana' },
  { name: 'Dede M.', kampung: 'Santa Ana' },
  { name: 'H. Saman', kampung: 'El Mirador' },
  { name: 'H. Asep Ahmad', kampung: 'El Mirador' },
  { name: 'Mardiyah', kampung: 'El Mirador' },
  { name: 'Aep Komaludin', kampung: 'El Mirador' },
  { name: 'Abidin', kampung: 'El Mirador' },
  { name: 'Wa Jeje', kampung: 'El Mirador', note: 'SR rusak' },
  { name: 'H. Aip', kampung: 'El Mirador', note: 'SR rusak/tak jalan' },
  { name: 'Acep Somanti', kampung: 'El Mirador', note: 'SR rusak' },
  { name: 'Abdul', kampung: 'El Mirador' },
  { name: 'Suherman P.', kampung: 'El Mirador' },
  { name: 'Uyun', kampung: 'El Mirador' },
  { name: 'Usep Suganda', kampung: 'El Mirador' },
  { name: 'Ateng Sumirat', kampung: 'El Mirador' },
  { name: 'Sudarya', kampung: 'El Mirador' },
  { name: 'Taufik H.', kampung: 'El Mirador' },
  { name: 'Lamah', kampung: 'San Jorge' },
  { name: 'Iyoy', kampung: 'San Jorge' },
  { name: 'Nair', kampung: 'San Jorge' },
  { name: 'Wa Rizal', kampung: 'San Jorge' },
  { name: 'Agung', kampung: 'San Jorge' },
  { name: 'Pa Darul', kampung: 'La Esperanza' },
  { name: 'Soni', kampung: 'Santa Ana', note: 'SR rusak' },
]

const dusun1Names = [
  'Neng Fitri',
  'Yanto Saputra',
  'Ibu Rukmini',
  'Dadan Ramdani',
  'Tatang Surya',
  'Euis Kartini',
  'Nanang Hidayat',
  'Maman Suparman',
  'Eni Nuraeni',
  'Rudi Hermawan',
  'Heni Marlina',
  'Asep Mulyadi',
  'Dewi Kurnia',
  'Iwan Setiawan',
  'Kokom Komariah',
  'Tati Rohayati',
  'Deni Firmansyah',
  'Lilis Suryani',
  'Ujang Wawan',
  'Titin Kartika',
  'Agus Rahmat',
  'Yayah Rokayah',
  'Solehudin',
  'Mimin Aminah',
  'Hendra Wijaya',
  'Nia Kurniasih',
  'Dede Saputra',
  'Rina Herlina',
  'Jajang Nurjaman',
  'Susi Susanti',
  'Aang Kusnadi',
  'Oom Rohmah',
  'Imam Fauzi',
  'Tuti Alawiyah',
  'Dadang Koswara',
  'Maya Sari',
  'Cecep Hidayat',
  'Rohayati',
  'Wawan Gunawan',
  'Neneng Hasanah',
  'Aep Saepudin',
  'Cucu Cahyati',
  'Eman Sulaeman',
  'Lina Marlina',
  'Asep Sukmana',
  'Nining Yuningsih',
  'Pipit Fitriani',
  'Samsudin',
  'Iis Aisyah',
  'Tedi Permana',
  'Oman Suhendar',
  'Yanti Sulastri',
  'Heru Maulana',
  'Rini Astuti',
  'Rahmat Hidayat',
  'Diah Anggraeni',
  'Uus Rusmana',
  'Dedeh Hamidah',
  'Ade Gunawan',
  'Rohimah',
  'Sopyan',
  'Mira Lestari',
  'Apipudin',
  'Sari Nurlaila',
]

export const presentationCustomers: Customer[] = [
  ...buildCustomers(realDusun3Seeds, 1),
  ...buildDusun1Customers(),
]

export const presentationOfficers: Officer[] = [
  {
    area: 'Sector 1 / Zona 5 / Semua RT',
    areas: areaUnits.filter((area) => area.dusun === 'Sector 1').map(formatArea),
    customers: 64,
    dusun: 'Sector 1',
    id: 'PTG-001',
    kampung: 'La Esperanza, El Prado, Los Pinos',
    name: 'Asep Rahmat',
    phone: '0812-6405-0101',
    photoUrl: makeAvatarPhoto('Asep Rahmat'),
    regionIds: [1, 2, 3],
    rt: 'Manzana 1, Manzana 2, Manzana 3',
    rw: 'Zona 5',
    status: 'Aktif',
    username: 'asep.rahmat',
  },
  {
    area: 'Sector 3 / Zona 6 / Semua RT',
    areas: areaUnits.filter((area) => area.dusun === 'Sector 3').map(formatArea),
    customers: 104,
    dusun: 'Sector 3',
    id: 'PTG-002',
    kampung: 'San Jorge, El Mirador, Villa Rosa, Santa Ana',
    name: 'Budi Santoso',
    phone: '0877-6543-2109',
    photoUrl: makeAvatarPhoto('Budi Santoso'),
    regionIds: [4, 5, 6, 7],
    rt: 'Manzana 1, Manzana 2, Manzana 4, Manzana 5',
    rw: 'Zona 6',
    status: 'Aktif',
    username: 'budi.santoso',
  },
]

export const presentationBills: BillingRow[] = presentationCustomers.slice(0, 42).map((customer, index) => {
  const meterStart = 74 + (index % 38)
  const usage = 10 + (index % 18)
  const amount = usage * 3000 + 5000
  const month = index % 5 === 0 ? 'Juli 2026' : 'Agustus 2026'
  const officer = customer.area.includes('Sector 1') ? 'Asep Rahmat' : 'Budi Santoso'

  return {
    customerId: customer.id,
    customerName: customer.name,
    invoice: `INV-${month === 'Agustus 2026' ? '2608' : '2607'}-${String(index + 1).padStart(3, '0')}`,
    meterEnd: meterStart + usage,
    meterStart,
    month,
    officer,
    status: index % 3 === 0 ? 'Sudah Dicetak' : 'Belum Dicetak',
    total: formatMoney(amount),
    usage: `${usage} m3`,
    wilayah: customer.area,
  }
})

export const presentationDeposits: DepositRecord[] = [
  createDeposit('SET-2608-001', '12 Agustus 2026, 13:40', 'Budi Santoso', 'Agustus 2026', 28, 925000, 410000, 'Menunggu'),
  createDeposit('SET-2608-002', '10 Agustus 2026, 15:15', 'Asep Rahmat', 'Agustus 2026', 18, 610000, 180000, 'Diverifikasi'),
  createDeposit('SET-2607-001', '29 Juli 2026, 16:05', 'Budi Santoso', 'Juli 2026', 24, 820000, 260000, 'Diverifikasi'),
  createDeposit('SET-2607-002', '27 Juli 2026, 10:20', 'Asep Rahmat', 'Juli 2026', 12, 410000, 0, 'Ditolak'),
]

export const presentationDepositCustomers: Record<string, DepositCustomerRecord[]> = {
  'SET-2608-001': presentationBills.slice(0, 8).map((bill, index) => ({
    amount: bill.total,
    customerId: bill.customerId,
    method: index % 3 === 0 ? 'QRIS' : 'Tunai',
    name: bill.customerName,
    status: 'Pending',
  })),
  'SET-2608-002': presentationBills.filter((bill) => bill.officer === 'Asep Rahmat').slice(0, 6).map((bill, index) => ({
    amount: bill.total,
    customerId: bill.customerId,
    method: index % 2 === 0 ? 'Tunai' : 'QRIS',
    name: bill.customerName,
    status: 'Lunas',
  })),
}

export const presentationExpenses = [
  ['02 Ags 2026', 'Listrik', 'Kas QRIS', 'Token listrik pompa utama Sector 3', '1', 'Bulan', 'Rp850.000', 'Rp850.000', 'Lihat', 'YA', '...'],
  ['05 Ags 2026', 'Perbaikan Pipa', 'Kas Tunai', 'Sambungan pipa PVC 2 inch Manzana 2 El Mirador', '6', 'Pcs', 'Rp85.000', 'Rp510.000', 'Lihat', 'YA', '...'],
  ['08 Ags 2026', 'Transport', 'Kas Tunai', 'Transport pengecekan jalur air San Jorge dan Santa Ana', '2', 'Trip', 'Rp75.000', 'Rp150.000', 'Lihat', 'TIDAK', '...'],
  ['11 Ags 2026', 'Perawatan', 'Kas QRIS', 'Service ringan pompa dan pengecekan tekanan air', '1', 'Paket', 'Rp475.000', 'Rp475.000', 'Lihat', 'YA', '...'],
  ['15 Jul 2026', 'Honor', 'Kas Tunai', 'Honor petugas catat meter bulan Juli', '2', 'Orang', 'Rp500.000', 'Rp1.000.000', 'Lihat', 'TIDAK', '...'],
  ['22 Jul 2026', 'Operasional', 'Kas Tunai', 'ATK administrasi dan tinta kwitansi', '1', 'Paket', 'Rp185.000', 'Rp185.000', 'Lihat', 'TIDAK', '...'],
]

export const presentationDashboard = {
  cash: [
    { label: 'Kas Tunai', value: 'Rp7.850.000' },
    { label: 'Kas QRIS', value: 'Rp4.240.000' },
  ],
  stats: [
    { label: 'Total Pelanggan Aktif', note: 'Sector 1 dan Sector 3', tone: 'blue' as const, value: String(presentationCustomers.filter((customer) => customer.status !== 'Nonaktif').length) },
    { label: 'Setoran Menunggu Verifikasi', note: 'Perlu diperiksa admin', tone: 'orange' as const, value: String(presentationDeposits.filter((deposit) => deposit.status === 'Menunggu').length) },
    { label: 'Total Pengeluaran Bulan Ini', tone: 'muted' as const, value: 'Rp1.985.000' },
  ],
}

function buildCustomers(seeds: CustomerSeed[], startIndex: number) {
  return seeds.map((seed, index) => {
    const area = resolveArea(seed.kampung)
    const isBrokenMeter = seed.note?.toLowerCase().includes('tidak jalan') || seed.note?.toLowerCase().includes('rusak')
    const isOverdue = isBrokenMeter || index % 6 === 0

    return {
      address: `Kp. ${area.kampung} No. ${String(index + 1).padStart(2, '0')}`,
      area: formatArea(area),
      id: `PAM-2608-${String(startIndex + index).padStart(3, '0')}`,
      name: seed.name,
      status: isOverdue ? 'Menunggak' : 'Aktif',
    } satisfies Customer
  })
}

function buildDusun1Customers() {
  const dusun1Areas = areaUnits.filter((area) => area.dusun === 'Sector 1')
  return dusun1Names.map((name, index) => {
    const area = dusun1Areas[index % dusun1Areas.length]

    return {
      address: `Kp. ${area.kampung} No. ${String(index + 1).padStart(2, '0')}`,
      area: formatArea(area),
      id: `PAM-2608-${String(105 + index).padStart(3, '0')}`,
      name,
      status: index % 9 === 0 ? 'Menunggak' : 'Aktif',
    } satisfies Customer
  })
}

function resolveArea(kampung: string): AreaUnit {
  if (kampung === 'Bobojong') {
    return { dusun: 'Sector 3', households: 1, kampung: 'Bobojong', rt: 'Manzana 3', rw: 'Zona 6' }
  }

  return findAreaByKampung(kampung) ?? areaUnits[0]
}

function createDeposit(
  id: string,
  transactionAt: string,
  officer: string,
  period: 'Juli 2026' | 'Agustus 2026',
  customerCount: number,
  cash: number,
  qris: number,
  status: DepositRecord['status'],
): DepositRecord {
  return {
    cash: cash.toLocaleString('id-ID'),
    customerCount: String(customerCount),
    id,
    officer,
    period,
    qris: qris.toLocaleString('id-ID'),
    status,
    total: (cash + qris).toLocaleString('id-ID'),
    transactionAt,
  }
}


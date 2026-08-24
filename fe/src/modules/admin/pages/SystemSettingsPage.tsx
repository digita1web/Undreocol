import { useEffect, useEffectEvent, useState } from 'react'
import { Icon } from '../../../components/Icon'
import { PageHeader } from '../../../components/PageHeader'
import {
  getSystemSettings,
  saveSystemSettings,
  type SystemSettings,
} from '../services/adminApi'

const MONTH_NAMES = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember']

function getDefaultSystemSettings(): SystemSettings {
  const today = new Date()
  return {
    activeMonth: MONTH_NAMES[today.getMonth()] ?? 'Januari',
    activeYear: String(today.getFullYear()),
    adminFee: '5000',
    dueDate: '25',
    lateFee: '2000',
    signatoryName: 'ADE SOPIAN',
    signatoryTitle: 'Ketua KPSPAMS TIRTA SARI',
    waterRate: '3000',
  }
}

function buildYearOptions(activeYear: string) {
  const currentYear = new Date().getFullYear()
  const selectedYear = Number(activeYear)
  const years = new Set<number>()
  for (let year = currentYear - 1; year <= currentYear + 3; year += 1) years.add(year)
  if (Number.isFinite(selectedYear)) years.add(selectedYear)
  return Array.from(years).sort((a, b) => a - b).map(String)
}

export function SystemSettingsPage({ notify }: { notify: (message: string) => void }) {
  const [settings, setSettings] = useState<SystemSettings>(() => getDefaultSystemSettings())
  const [isSaving, setIsSaving] = useState(false)
  const notifySettings = useEffectEvent(notify)
  const yearOptions = buildYearOptions(settings.activeYear)

  useEffect(() => {
    const controller = new AbortController()
    void getSystemSettings(controller.signal).then(setSettings).catch((error) => {
      if (error instanceof DOMException && error.name === 'AbortError') return
      notifySettings(error instanceof Error ? error.message : 'Pengaturan gagal dimuat.')
    })
    return () => controller.abort()
  }, [])

  async function saveSettings(section: string) {
    setIsSaving(true)
    try {
      setSettings(await saveSystemSettings(settings))
      notify(`${section} berhasil disimpan.`)
    } catch (error) {
      notify(error instanceof Error ? error.message : `${section} gagal disimpan.`)
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <>
      <PageHeader subtitle="Konfigurasi periode tagihan, tarif air, biaya admin, dan denda keterlambatan." title="Pengaturan Sistem" />
      <section className="settings-grid admin-settings-grid">
        <article className="panel setting-card">
          <span className="stat-icon"><Icon name="receipt" /></span>
          <h3>Periode Tagihan</h3>
          <p className="setting-card-note">Default mengikuti bulan saat ini, tetapi Admin bisa memindahkan periode aktif jika siklus tagihan berubah.</p>
          <label>Bulan Aktif<select className="input-select" onChange={(e) => setSettings({ ...settings, activeMonth: e.target.value })} value={settings.activeMonth}>{MONTH_NAMES.map((m) => <option key={m}>{m}</option>)}</select></label>
          <label>Tahun<select className="input-select" onChange={(e) => setSettings({ ...settings, activeYear: e.target.value })} value={settings.activeYear}>{yearOptions.map((y) => <option key={y}>{y}</option>)}</select></label>
          <label>Tanggal Jatuh Tempo<input onChange={(e) => setSettings({ ...settings, dueDate: e.target.value })} type="number" value={settings.dueDate} /></label>
          <button className="primary small" disabled={isSaving} onClick={() => void saveSettings('Periode tagihan')}>Simpan Periode</button>
        </article>
        <article className="panel setting-card">
          <span className="stat-icon"><Icon name="money" /></span>
          <h3>Tarif Air & Biaya</h3>
          <label>Tarif Air per m3<input onChange={(e) => setSettings({ ...settings, waterRate: e.target.value })} type="number" value={settings.waterRate} /></label>
          <label>Biaya Beban/Admin<input onChange={(e) => setSettings({ ...settings, adminFee: e.target.value })} type="number" value={settings.adminFee} /></label>
          <label>Denda Keterlambatan<input onChange={(e) => setSettings({ ...settings, lateFee: e.target.value })} type="number" value={settings.lateFee} /></label>
          <button className="primary small" disabled={isSaving} onClick={() => void saveSettings('Tarif air dan biaya admin')}>Simpan Tarif</button>
        </article>
        <article className="panel setting-card">
          <span className="stat-icon"><Icon name="receipt" /></span>
          <h3>Penandatangan Kwitansi</h3>
          <p className="setting-card-note">Nama dan jabatan ini tampil di blok tanda tangan pada kwitansi fisik yang dicetak. Kwitansi yang sudah dicetak sebelumnya tidak ikut berubah.</p>
          <label>Nama Penandatangan<input onChange={(e) => setSettings({ ...settings, signatoryName: e.target.value })} value={settings.signatoryName} /></label>
          <label>Jabatan<input onChange={(e) => setSettings({ ...settings, signatoryTitle: e.target.value })} value={settings.signatoryTitle} /></label>
          <button className="primary small" disabled={isSaving} onClick={() => void saveSettings('Penandatangan kwitansi')}>Simpan Penandatangan</button>
        </article>
      </section>
    </>
  )
}
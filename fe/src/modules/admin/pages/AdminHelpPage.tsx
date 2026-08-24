import { Icon } from '../../../components/Icon'
import { PageHeader } from '../../../components/PageHeader'

export function AdminHelpPage() {
  const adminGuides = [
    ['Dashboard', ['Pantau metrik utama dan aktivitas login.', 'Periksa setoran yang menunggu tindak lanjut.', 'Gunakan tombol akun kas untuk membuka transaksi.'], 'Metrik mengikuti data tersimpan dan berubah setelah transaksi diposting atau diverifikasi.'],
    ['Data Pelanggan', ['Cari pelanggan berdasarkan ID, nama, atau wilayah.', 'Gunakan Tambah/Edit untuk memperbarui identitas dan wilayah.', 'Buka Detail untuk melihat meter dan riwayat tagihan.'], 'Hapus hanya data yang salah input karena pelanggan berhubungan dengan meter, kwitansi, dan pembayaran.'],
    ['Data Petugas', ['Tambah petugas untuk membuat akun lapangan.', 'Pilih dusun, RW, dan RT yang masih tersedia.', 'Gunakan Detail/Edit untuk memindahkan wilayah tugas.'], 'Wilayah berwarna abu-abu berarti sudah ditugaskan kepada petugas lain.'],
    ['Cetak Kwitansi', ['Pilih petugas dan periode.', 'Centang kwitansi yang belum dicetak.', 'Periksa preview lalu cetak maksimal empat kwitansi per halaman.'], 'Jika angka meter diedit, kwitansi harus dicetak ulang.'],
    ['Verifikasi Setoran', ['Pilih periode dan buka Detail setoran.', 'Cocokkan uang fisik, QRIS, dan bukti tiap pelanggan.', 'Verifikasi, pending, atau tolak per pelanggan lalu selesaikan setoran.'], 'Jika ada pelanggan ditolak, setoran tetap pending sampai seluruh baris aman.'],
    ['Akun Kas & Pengeluaran', ['Tambah pemasukan atau pindahkan dana antar-akun.', 'Catat pengeluaran beserta nota internal.', 'Posting transaksi agar saldo dan ringkasan berubah.'], 'Nota hanya untuk Admin dan tidak pernah ditampilkan di website publik.'],
    ['Laporan Bulanan', ['Pilih periode bulanan, triwulan, atau tahunan.', 'Pilih pemasukan, pengeluaran, atau mutasi campur.', 'Unduh laporan sesuai tabel yang sedang ditampilkan.'], 'Pastikan transaksi sudah diposting sebelum laporan final dibuat.'],
  ]

  return (
    <>
      <PageHeader subtitle="Pusat panduan internal untuk admin dan petugas." title="Panduan Admin" />
      <section className="help-hero panel">
        <div>
          <span className="stat-icon"><Icon name="help" /></span>
          <h2>Pusat Panduan Operasional</h2>
          <p>Gunakan halaman ini saat admin perlu bantuan teknis, panduan penggunaan fitur, atau ingin mencatat perubahan sebelum backend Laravel diaktifkan.</p>
        </div>
        <div className="developer-card">
          <small>Developer</small>
          <strong>Ratu Qurratul Aini</strong>
          <span>WhatsApp: 0857-2389-1658</span>
          <span>Email: ratuquratul@gmail.com</span>
          <span>Jam: Senin-Jumat, 09.00-17.00 WIB</span>
        </div>
      </section>
      <section className="help-guide-list">
        {adminGuides.map(([title, points, note]) => (
          <article className="panel help-guide-card" key={title as string}>
            <span className="stat-icon"><Icon name="receipt" /></span>
            <div>
              <h3>{title as string}</h3>
              <ol>
                {(points as string[]).map((point) => <li key={point}>{point}</li>)}
              </ol>
              <p className="help-note"><strong>Catatan:</strong> {note as string}</p>
            </div>
          </article>
        ))}
      </section>
    </>
  )
}
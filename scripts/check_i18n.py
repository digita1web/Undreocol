#!/usr/bin/env python3
"""Fails if user-visible text in UndreoCol still contains Indonesian words.

Scans the frontend (fe/src, excluding mock/demo data) and backend user-facing
code (be/app, be/resources/views, be/lang). It looks only at visible text:
JSX text, string literals and Blade text — not identifiers.

Internal status codes inherited from PAMSIMAS ('lunas', 'Sudah Dicatat',
'Menunggu Verifikasi', ...) are part of the API/DB contract and are ALLOWED;
they are translated on display by statusLabel() (fe/src/utils/locale.ts).

Usage:  python3 scripts/check_i18n.py        (exit 1 if something is found)
"""
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent

# Common Indonesian UI words. Kept to words that are not Spanish/English.
INDONESIAN = set("""
yang dan tidak belum sudah pelanggan petugas setoran kwitansi tagihan gagal berhasil
silakan simpan pilih tambah tambahkan hapus lihat kembali wilayah kampung bulan tahun
cetak bayar bukti catatan memuat desa warga halaman menampilkan dengan untuk atau
panduan aktif nonaktif laporan pengaturan terapkan tutup buka beranda akun kas
pengeluaran pemasukan lunas menunggak dicatat meteran pemakaian keterangan tanggal
jumlah nama alamat semua cari ubah batal kirim unduh daftar riwayat aksi ringkasan
bantuan keluar masuk baru tunai denda tarif biaya rumah orang hari minggu sukses
jika telah dikirim terdaftar karakter kode lokal simulasi gunakan sedang akan harus
bisa sebelum setelah anda dari pada ini itu ke di wajib harap pesan lupa sandi kata
diperbarui dihapus ditambahkan dibuat diverifikasi ditolak menunggu terverifikasi
selesai diproses perlu perhatian geser ukuran maksimal opsional penandatangan
jabatan pengurus lembaga kantor operasional layanan jaringan peta jalur pipa air
lalu itu
""".split())

# Status / enum codes that are allowed as values (never shown untranslated).
ALLOWED_CODES = re.compile(
    r"'(Aktif|Nonaktif|Menunggak|Lunas|Belum Lunas|Belum Membayar|Sudah Membayar|Belum Ada Tagihan|"
    r"Sudah Dicatat|Belum Dicatat|Terinput Meter|Belum Input Meter|Belum Disetorkan|Belum Diserahkan|"
    r"Menunggu Verifikasi|Menunggu|Terverifikasi|Sudah Diverifikasi|Diverifikasi|Ditolak|Pending|"
    r"Sudah Dicetak|Belum Dicetak|Tunai|Perempuan|Laki-laki|Sistem Normal|Perlu Perhatian|Baru|Diproses|"
    r"Selesai|Semua RT|Belum Bayar|aktif|nonaktif|menunggak|lunas|belum_lunas|tunai|ditolak|"
    r"sudah_input_meter|menunggu_verifikasi|sudah_dicetak|laki-laki|perempuan|perhatian|dusun)'"
)

# Short words that are unambiguous enough on their own ("Meter Ini").
STRONG_SHORT = {'ini', 'itu', 'dan', 'ke'}

FE_SKIP = re.compile(r"/(data|__mocks__)/|Mock|mock")


def visible_segments(line: str, suffix: str):
    s = line.strip()
    if not s or s.startswith(("//", "*", "/*", "import ", "} from", "#", "use ")):
        return []
    s = ALLOWED_CODES.sub("''", s)
    # Attribute values that are never visible text.
    s = re.sub(r"\b(className|value|key|href|src|type|id|htmlFor)=(\"[^\"]*\"|\{`[^`]*`\}|\{'[^']*'\})", "", s)
    # Texto visible entre etiquetas y también pegado a un valor calculado: «>Saldo Saat Ini {x}<».
    # Antes solo se leía «>texto<» y se escapaba el texto seguido de {…} (auditoría 2026-12-08).
    segs = [g for g in re.findall(r"[>}]([^<>{}]*[A-Za-z][^<>{}]*)[<{]", s) if not re.search(r"[('=`]", g)]
    # Quoted strings: only phrases (with a space). Single tokens are
    # identifiers / enum codes ('petugas' role, 'kampung' column...).
    quoted = re.findall(r"'([^'\\]*)'", s) + re.findall(r'"([^"\\]*)"', s) + re.findall(r"`([^`]*)`", s)
    # ${...} interpolations are code, not text.
    quoted = [re.sub(r"\$\{[^}]*\}", " ", q) for q in quoted]
    segs += [q for q in quoted if " " in q.strip() and not q.lstrip().startswith("/")]
    if suffix == ".tsx" and re.fullmatch(r"[A-Z][^<>{}=;()\[\]'\"]*", s):
        segs.append(s)
    if suffix == ".php" and s.startswith("<") is False and re.fullmatch(r"[A-Z][^<>{}=;$()]*", s):
        segs.append(s)
    return segs


def scan(paths, suffixes, skip=None):
    hits = []
    for base in paths:
        for f in sorted((ROOT / base).rglob("*")):
            if f.suffix not in suffixes or (skip and skip.search(str(f))):
                continue
            for n, line in enumerate(f.read_text(encoding="utf-8").splitlines(), 1):
                for seg in visible_segments(line, f.suffix):
                    words = {w.lower() for w in re.findall(r"[A-Za-z]{2,}", seg)}
                    bad = sorted(words & INDONESIAN)
                    # Single words like "di"/"ke" alone are too ambiguous; need 1 strong word.
                    if bad and any(len(w) > 3 or w in STRONG_SHORT for w in bad):
                        hits.append(f"{f.relative_to(ROOT)}:{n}: {', '.join(bad)} | {line.strip()[:120]}")
                        break
    return hits


# Etiquetas indonesias que el detector de palabras no ve (siglas, nombres propios, mezcla con inglés).
ETIQUETAS = re.compile(r"^\s*(RW|RT|Dusun|Kampung)\s*$|\bNo\. HP\b|Password Login|Tanjungsari|PAMSIMAS Tanjungsari")


def scan_etiquetas():
    hits = []
    for base, suffixes in (("fe/src", {".ts", ".tsx"}), ("be/app", {".php"})):
        for f in sorted((ROOT / base).rglob("*")):
            if f.suffix not in suffixes or FE_SKIP.search(str(f)):
                continue
            for n, line in enumerate(f.read_text(encoding="utf-8").splitlines(), 1):
                if ETIQUETAS.search(line):
                    hits.append(f"{f.relative_to(ROOT)}:{n}: etiqueta indonesia | {line.strip()[:120]}")
    return hits


def main():
    hits = scan(["fe/src"], {".ts", ".tsx"}, FE_SKIP)
    hits += scan_etiquetas()
    hits += scan(["be/app", "be/resources/views", "be/lang"], {".php"})
    for h in hits:
        print(h)
    print(f"\n{len(hits)} línea(s) con posible texto en indonesio.")
    return 1 if hits else 0


if __name__ == "__main__":
    sys.exit(main())

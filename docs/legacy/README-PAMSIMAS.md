# 💧 PAMSIMAS — Digital Rural Water Utility & Smart Metering Platform

[![Pamsimas CI](https://github.com/luminariadev/pamsimas/actions/workflows/ci.yml/badge.svg)](https://github.com/luminariadev/pamsimas/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Laravel](https://img.shields.io/badge/Laravel-12.x-FF2D20?logo=laravel&logoColor=white)](https://laravel.com/)
[![React](https://img.shields.io/badge/React-19.x-61DAFB?logo=react&logoColor=white)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![PWA](https://img.shields.io/badge/PWA-Offline_First-5A0FC8?logo=pwa&logoColor=white)](https://web.dev/progressive-web-apps/)
[![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)](https://www.docker.com/)

**PAMSIMAS Tanjungsari** adalah sistem informasi utilitas air perdesaan terintegrasi yang mendigitalkan pencatatan meteran air warga secara *offline-first* (PWA), kalkulasi tarif air bertingkat otomatis, pencetakan kwitansi digital (PDF), rekonsiliasi kas setoran petugas lapangan, serta portal transparansi publik berbasis WebSocket realtime.

---

## 🏛️ Arsitektur Sistem

```mermaid
graph TD
    subgraph Field ["Petugas Lapangan (PWA Mobile)"]
        PWA["Offline-First React PWA"]
        ServiceWorker["Service Worker / Cache Storage"]
        MeterInput["Input Angka Meter & Foto Bukti"]
        PWA --> ServiceWorker
        PWA --> MeterInput
    end

    subgraph Backend ["Backend API Layer (Laravel 12 + Reverb)"]
        API["REST API Controller (Sanctum Auth)"]
        TariffEngine["Automated Water Tariff Calculator"]
        PDFGen["PDF Receipt Generator (DomPDF)"]
        Reverb["Laravel Reverb Real-Time WebSocket"]
    end

    subgraph Data ["Penyimpanan Data"]
        DB[("MySQL 8.4")]
    end

    subgraph PublicPortal ["Portal Transparansi Publik & Admin"]
        AdminDesk["Admin Operations & Cash Verification"]
        TransparencyView["Public Transparency Dashboard"]
    end

    MeterInput -->|Sinkronisasi Online| API
    API --> TariffEngine
    TariffEngine --> DB
    API --> PDFGen
    API --> Reverb
    Reverb -->|Live Broadcast Tagihan & Setoran| AdminDesk
    DB --> TransparencyView
```

---

## 🌟 Fitur Utama

1. **PWA Offline-First untuk Petugas Lapangan**
   - Petugas dapat mencatat angka meter air dan mengambil foto meteran di lokasi dusun tanpa koneksi internet. Data disimpan secara lokal di browser dan otomatis tersinkronisasi saat perangkat terhubung kembali ke jaringan.

2. **Automated Tiered Water Tariff Engine**
   - Penghitungan pemakaian air kubikasi otomatis berdasarkan selisih meteran bulan lalu dan bulan ini dengan struktur tarif bertingkat desa (beban tetap + tarif per $m^3$).

3. **Verifikasi Setoran & Rekonsiliasi Kas**
   - Petugas menyerahkan setoran hasil tagihan yang diverifikasi oleh Admin. Sistem memblokir periode pembukuan yang telah diselesaikan untuk integritas laporan keuangan desa.

4. **Kwitansi Digital & Ekspor Laporan PDF**
   - Penerbitan kwitansi pembayaran instan berformat PDF dengan layout rapi untuk dibagikan kepada pelanggan melalui WhatsApp atau dicetak via thermal printer.

---

## 📁 Struktur Repositori

```text
pamsimas/
├── .github/
│   └── workflows/
│       └── ci.yml               # GitHub Actions CI automated pipeline
├── be/                          # Backend API: Laravel 12 + Sanctum + Laravel Reverb
│   ├── app/                     # Controller, Model, Middleware, Event Broadcast
│   ├── database/                # Skema migrasi & seeder master pelanggan
│   └── routes/                  # Definisi rute API & channel broadcast
├── fe/                          # Frontend App: React 19 + TypeScript + Vite + PWA
│   ├── src/                     # Komponen modul Publik, Petugas Lapangan, dan Admin
│   ├── public/                  # Aset statis & manifest PWA
│   └── vite.config.ts           # Konfigurasi Vite & PWA Service Worker
├── docs/                        # Dokumentasi spesifikasi bisnis & arsitektur
├── docker-compose.yml           # Orkestras MySQL 8.4, Laravel API, dan Reverb
├── LICENSE                      # Lisensi MIT
└── README.md                    # Dokumentasi utama proyek
```

---

## 🚀 Panduan Menjalankan Sistem

### Opsi 1: Menggunakan Docker Compose (Direkomendasikan)

Prasyarat: Terinstal Docker dan Docker Compose.

```bash
# 1. Clone repository
git clone https://github.com/luminariadev/pamsimas.git
cd pamsimas

# 2. Jalankan seluruh layanan
docker compose up -d --build

# Layanan aktif:
# - Backend API: http://localhost:8000
# - Frontend Web: http://localhost:5173
# - Reverb WebSocket: http://localhost:8080
# - Database MySQL: localhost:3306
```

---

### Opsi 2: Menjalankan di Lingkungan Lokal

#### 1. Persiapan Backend (Laravel)
```bash
cd be
composer install
cp .env.example .env
php artisan key:generate
# Sesuaikan parameter DB_DATABASE, DB_USERNAME, DB_PASSWORD di .env
php artisan migrate --seed
php artisan serve
```

#### 2. Persiapan Frontend (React + Vite)
```bash
cd ../fe
npm install
npm run dev
```

Frontend aktif di `http://127.0.0.1:5173`. Secara default `VITE_USE_MOCK_API=true` sehingga dapat langsung dicoba tanpa harus menyalakan database.

---

## 🔑 Kredensial Pengujian Bawaan

| Role | Username / Nomor HP | Password | Akses Portal |
| :--- | :--- | :--- | :--- |
| **Admin Pengelola** | `admin` | `password` | Dashboard Admin & Verifikasi |
| **Petugas Lapangan**| `petugas1` | `password` | Input Meter PWA |

---

## 🧪 Pipeline CI/CD

Repository ini dipantau secara otomatis oleh **GitHub Actions** (`.github/workflows/ci.yml`):
- Verifikasi kompilasi TypeScript dan bundling PWA frontend via Vite.
- Validasi sintaks seluruh file PHP backend Laravel.
- Validasi sintaks konfigurasi `docker-compose.yml`.

---

## 📄 Lisensi

Didistribusikan di bawah lisensi **MIT**. Silakan tinjau file [`LICENSE`](LICENSE) untuk informasi lebih lanjut.

---

## 👤 Pembuat

**luminariadev**  
- GitHub: [@luminariadev](https://github.com/luminariadev)  
- Email: rizkianuari83@gmail.com

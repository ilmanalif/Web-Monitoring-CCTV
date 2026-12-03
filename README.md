# WebMonitorCCTV

**WebMonitorCCTV** adalah aplikasi pemantauan kamera CCTV berbasis web untuk jaringan lokal maupun lintas subnet (LAN/VPN/Tailscale). Aplikasi ini menggabungkan **ONVIF Auto-Discovery**, **streaming video latensi rendah melalui `go2rtc`** (WebRTC, MSE, dan fallback player), **kontrol PTZ**, manajemen kredensial kamera/NVR langsung dari browser, serta kontrol akses berbasis peran (`admin` dan `user`).

---

## Fitur Utama

- **Live Streaming Multi-Kamera**: Mendukung pemutaran WebRTC secara prioritas, lalu otomatis fallback ke MSE (WebSocket MP4) dan iframe player bawaan `go2rtc`.
- **ONVIF Auto-Discovery & Fallback RTSP**: Memindai perangkat ONVIF via multicast maupun target IP/CIDR di `.env` setiap 60 detik, dengan fallback pengecekan port RTSP `554` untuk perangkat yang menolak ONVIF sebelum kredensial diisi.
- **Dukungan NVR Multi-Channel**: Mendeteksi NVR pada IP target dan mengelompokkan channel-channel analognya agar mudah dikelola.
- **Transcoding Otomatis H.265 -> H.264**: Kamera pada segmen tertentu (seperti seri EZVIZ `192.168.33.x` yang memakai H.265) otomatis diarahkan melalui `ffmpeg.exe` agar kompatibel di browser.
- **Editor Kredensial di Web UI**: Admin dapat mengubah nama, port, username, password, dan URL RTSP tiap kamera atau sekaligus untuk seluruh channel NVR dalam satu IP melalui menu **Settings -> Camera & NVR Credentials** maupun tombol **Edit** di kartu kamera.
- **Kontrol PTZ (Pan / Tilt / Zoom)**: Joystick interaktif, tombol arah, slider zoom, dan preset home untuk kamera yang mendukung ONVIF PTZ (khusus admin).
- **Manajemen Pengguna & Keamanan JWT**: Role `admin` (kelola kamera, kredensial, scan, PTZ, dan user) serta `user` (hanya melihat live view).

---

## Arsitektur Sistem

```mermaid
flowchart LR
    Browser["Browser (Dashboard Web)"] -->|HTTP & REST API :3000| Express["Node.js / Express (src/server.js)"]
    Browser -->|WebRTC :8555 / WS MSE :1984| Go2RTC["go2rtc Media Server"]
    Express -->|SQL Pool :3306| DB[("MySQL / MariaDB")]
    Express -->|Generate go2rtc.yaml & Restart| Go2RTC
    Express -->|ONVIF Probe / PTZ :80| Cam["Kamera IP / NVR"]
    Go2RTC -->|RTSP Pull :554| Cam
    Go2RTC -->|Transcode H.265 -> H.264| FFmpeg["ffmpeg.exe"]
    FFmpeg -->|RTSP| Cam
```

### Struktur Direktori Utama

| Path | Fungsi |
|---|---|
| [src/server.js](src/server.js) | Entry point server Express, inisialisasi database, `go2rtc`, dan auto-discovery |
| [src/database/init.js](src/database/init.js) | Pembuatan otomatis database `webmonitorcctv`, tabel `users`, `cameras`, dan akun admin default |
| [src/routes/auth.js](src/routes/auth.js) | Endpoint login JWT, profil (`/me`), manajemen user, dan ganti password |
| [src/routes/cameras.js](src/routes/cameras.js) | Endpoint daftar kamera, scan manual, tambah kamera, edit kredensial tunggal/massal per IP, hapus, dan PTZ |
| [src/services/onvif-discovery.js](src/services/onvif-discovery.js) | Pemindaian jaringan multicast & CIDR/IP, koneksi ONVIF, serta fallback RTSP |
| [src/services/go2rtc-manager.js](src/services/go2rtc-manager.js) | Pembentukan `go2rtc.yaml` otomatis dari database dan manajemen proses `go2rtc.exe` |
| [src/services/ptz-controller.js](src/services/ptz-controller.js) | Pengendali ONVIF PTZ (`continuousMove`, `stop`, `gotoHome`, preset) |
| [public/index.html](public/index.html) | Antarmuka SPA login, grid kamera, modal Settings, User Management, Add/Edit Camera, dan overlay PTZ |
| [public/css/style.css](public/css/style.css) | Stylesheet antarmuka dark VMS |
| [public/js/](public/js/) | Modul client-side (`app.js`, `auth.js`, `dashboard.js`, `ptz-control.js`, `settings.js`) |
| `go2rtc.exe` / `ffmpeg.exe` | Binary media server dan transcoder (diletakkan di root proyek) |

---

## Prasyarat Sistem

1. **Node.js** (disarankan v18 ke atas; teruji di v22).
2. **MySQL atau MariaDB** (misalnya melalui Laragon di Windows pada port `3306`).
3. **`go2rtc.exe`** di root folder proyek (jika belum ada, server akan mencoba mengunduh otomatis dari GitHub Releases saat startup).
4. **`ffmpeg.exe`** di root folder proyek (diperlukan jika menggunakan kamera ber-codec H.265 agar bisa diputar di browser).
5. Akses jaringan ke IP kamera/NVR (LAN langsung atau VPN/Tailscale subnet router).

---

## Cara Penerapan (Instalasi & Konfigurasi)

### 1. Instalasi Dependensi
Masuk ke direktori proyek dan pasang seluruh paket Node.js:

```powershell
cd c:\laragon\www\webmonitorcctv
npm install
```

### 2. Menjalankan Database MySQL / MariaDB
Pastikan layanan MySQL/MariaDB aktif (misalnya dengan menjalankan **Laragon -> Start All** atau menyalakan service MySQL).
Anda tidak perlu membuat tabel secara manual—saat server dijalankan pertama kali, `initDatabase()` di `src/database/init.js` otomatis membuat:
- Database sesuai `DB_NAME` (default: `webmonitorcctv`)
- Tabel `users` dan `cameras`
- Akun admin awal berdasarkan `DEFAULT_ADMIN_USER` dan `DEFAULT_ADMIN_PASS`

### 3. Konfigurasi File `.env`
Sesuaikan variabel di file `.env` pada root folder proyek:

```env
# Server Configuration
PORT=3000
NODE_ENV=development

# Database (MySQL / MariaDB)
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=root
DB_PASSWORD=password_mysql_anda
DB_NAME=webmonitorcctv

# JWT Authentication
JWT_SECRET=ganti-dengan-secret-acak-yang-aman
JWT_EXPIRES_IN=24h

# Akun Admin Awal (dibuat otomatis jika tabel users masih kosong)
DEFAULT_ADMIN_USER=admin
DEFAULT_ADMIN_PASS=admin123

# Kredensial Default untuk Scan Kamera Baru
ONVIF_DEFAULT_USER=admin
ONVIF_DEFAULT_PASS=

# Target Scan ONVIF (pisahkan dengan koma: IP spesifik atau subnet CIDR)
ONVIF_SCAN_TARGETS=192.168.2.2,192.168.33.0/24

# Port ONVIF yang dicek saat scan
ONVIF_SCAN_PORTS=80,8080,8899

# Port go2rtc
GO2RTC_API_PORT=1984
GO2RTC_WEBRTC_PORT=8555
```

> **Tips Keamanan:** Segera ubah `JWT_SECRET` dan password akun admin setelah login pertama kali melalui menu **Settings -> Change Password**.

### 4. Menjalankan Aplikasi
Untuk mode normal:
```powershell
npm start
```

Untuk mode development (auto-reload menggunakan `nodemon`):
```powershell
npm run dev
```

Jika startup berhasil, terminal akan menampilkan ringkasan port aktif:
- **Dashboard Web**: `http://localhost:3000`
- **API go2rtc**: `http://localhost:1984`

---

## Panduan Penggunaan

### 1. Login ke Dashboard
1. Buka `http://localhost:3000` di browser.
2. Masuk dengan akun admin (default: `admin` / `admin123`).

### 2. Memindai Kamera di Jaringan
- Aplikasi otomatis menjalankan scan setiap **60 detik**.
- Anda dapat memicu pemindaian manual kapan saja dengan menekan ikon **Radar (Scan Network)** di bilah atas.
- Jika kamera/NVR memiliki password yang berbeda dengan `ONVIF_DEFAULT_PASS`, perangkat mungkin terdeteksi awal sebagai `Online` namun layar video masih hitam (`401 Unauthorized` / `wrong user/pass`). Lanjutkan ke langkah berikutnya untuk mengisi kredensialnya.

### 3. Mengatur Kredensial Kamera & NVR (Tanpa Mengubah Kode)
Ada dua cara mengatur username, password, dan RTSP URL kamera/NVR langsung dari web:
1. **Melalui Menu Settings (disarankan untuk NVR multi-channel):**
   - Klik menu profil di pojok kanan atas -> **Settings**.
   - Pada bagian **Camera & NVR Credentials**, klik tombol **Edit** pada kamera atau grup NVR (contoh: `NVR 192.168.2.2 (8 channels)`).
   - Isi **Username** dan **Password** perangkat.
   - Centang **"Terapkan username & password ke semua channel pada IP ini"** jika ingin memperbarui seluruh channel NVR sekaligus.
   - Klik **Save & Reconnect**. Sistem otomatis memperbarui database, men-generate ulang `go2rtc.yaml`, me-restart `go2rtc`, dan menyambungkan ulang video.
2. **Langsung dari Kartu Kamera:**
   - Arahkan kursor ke video kamera -> klik ikon **Edit (pensil)** di pojok kanan bawah video.
   - Perbarui nama, port ONVIF, username, password, atau RTSP URL, lalu klik **Save & Reconnect**.

### 4. Menambah Kamera Secara Manual
- Buka menu profil -> **Add Camera**, lalu masukkan Nama, IP Address, Port ONVIF, Username, Password, dan RTSP URL (opsional).

### 5. Kontrol Tampilan & PTZ
- **Grid Layout**: Klik ikon kotak (`grid_view`) di bilah atas untuk mengganti tata letak (*Auto*, *1 Column*, *2 Columns*, *3 Columns*, *4 Columns*).
- **Fullscreen**: Klik ikon fullscreen atau klik dua kali pada area video; tekan `Esc` untuk keluar.
- **PTZ Control**: Pada kamera yang mendukung PTZ, klik ikon joystick di pojok kanan bawah video untuk mengarahkan kamera, mengatur zoom, atau kembali ke posisi *Home*.

### 6. Manajemen User (Admin)
- Buka menu profil -> **User Management** untuk menambah pengguna baru dengan role `user` (hanya lihat) atau `admin` (akses penuh), serta menghapus akun yang tidak diperlukan.

---

## Ringkasan Endpoint API

| Method | Endpoint | Akses | Keterangan |
|---|---|---|---|
| `POST` | `/api/auth/login` | Publik | Login dan mendapatkan JWT token |
| `GET` | `/api/auth/me` | Login | Informasi user yang sedang login |
| `PUT` | `/api/auth/change-password` | Login | Ubah password akun sendiri |
| `GET/POST/DELETE` | `/api/auth/users` | Admin | Lihat, tambah, dan hapus user |
| `GET` | `/api/cameras` | Login | Daftar semua kamera (beserta status password) |
| `GET` | `/api/cameras/:id` | Login/Admin | Detail kamera (field sensitif disembunyikan untuk non-admin) |
| `POST` | `/api/cameras/scan` | Admin | Memicu scan ONVIF jaringan |
| `POST` | `/api/cameras/add` | Admin | Menambah kamera secara manual |
| `PUT` | `/api/cameras/:id` | Admin | Update info & kredensial kamera (mendukung `applyToSameIp`) |
| `DELETE` | `/api/cameras/:id` | Admin | Menghapus kamera |
| `POST` | `/api/cameras/:id/ptz` | Admin | Mengirim perintah PTZ (`move`, `stop`, `home`, `absolute`, `relative`) |
| `GET` | `/api/go2rtc/health` | Publik | Cek status aktif `go2rtc` |
| `POST` | `/api/go2rtc/restart` | Internal | Regenerate `go2rtc.yaml` dan restart `go2rtc` |

---

## Pemecahan Masalah (Troubleshooting)

1. **`Error: connect ETIMEDOUT` atau `Access denied` saat start server**
   - Pastikan MySQL/MariaDB sudah berjalan dan `DB_HOST`, `DB_PORT`, `DB_USER`, serta `DB_PASSWORD` di `.env` sudah sesuai.
2. **Kamera berstatus `Online` namun tampilan video hitam**
   - Umumnya disebabkan password kamera/NVR belum sesuai di database (misalnya setelah hapus & scan ulang dengan `ONVIF_DEFAULT_PASS` kosong).
   - Buka **Settings -> Camera & NVR Credentials** -> **Edit**, masukkan username & password yang benar, lalu klik **Save & Reconnect**.
3. **Kamera H.265 (misal EZVIZ) gagal diputar di browser**
   - Pastikan file `ffmpeg.exe` berada di root direktori proyek (`c:\laragon\www\webmonitorcctv\ffmpeg.exe`) agar `go2rtc` dapat melakukan transcoding ke H.264.
4. **Isi `go2rtc.yaml` berubah setelah menjalankan server Node.js**
   - Ini perilaku normal: `go2rtc-manager.js` selalu membentuk ulang `go2rtc.yaml` dari tabel `cameras` di database setiap kali server start atau saat scan menemukan perubahan. Pastikan kredensial yang benar tersimpan di database melalui menu Settings web.
5. **Port `3000` atau `1984` bentrok (`EADDRINUSE` / `Only one usage of each socket address`)**
   - Pastikan tidak ada instance `node` atau `go2rtc.exe` lain yang masih berjalan di background sebelum menyalakan ulang server.


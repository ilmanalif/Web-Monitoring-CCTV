# WebMonitorCCTV

**WebMonitorCCTV** adalah aplikasi pemantauan kamera CCTV dan NVR berbasis web yang dirancang untuk memantau banyak kamera secara bersamaan melalui browser, baik di jaringan LAN lokal maupun lintas subnet (via VPN / Tailscale).

Aplikasi ini menggabungkan:
- **Deteksi Otomatis (ONVIF Auto-Discovery & RTSP Fallback)** untuk menemukan kamera dan channel NVR di jaringan.
- **Streaming Video Latensi Rendah (`go2rtc`)** menggunakan WebRTC, MSE (WebSocket MP4), dan iframe fallback.
- **Transcoding Otomatis (`ffmpeg`)** untuk kamera ber-codec H.265 (seperti EZVIZ) agar bisa diputar mulus di browser.
- **Manajemen Kredensial Langsung dari Web** tanpa perlu mengedit kode atau file konfigurasi secara manual.
- **Kontrol PTZ (Pan / Tilt / Zoom)** dan **Manajemen User (`admin` & `user`)** berbasis JWT.

---

## Daftar Isi

1. [Cara Kerja Aplikasi (Gambaran Sederhana)](#cara-kerja-aplikasi-gambaran-sederhana)
2. [Fitur Utama](#fitur-utama)
3. [Struktur Proyek](#struktur-proyek)
4. [Prasyarat Sistem](#prasyarat-sistem)
5. [Cara Instalasi & Penerapan Lengkap (Dari Awal)](#cara-instalasi--penerapan-lengkap-dari-awal)
6. [Panduan Penerapan Berdasarkan Kondisi Jaringan](#panduan-penerapan-berdasarkan-kondisi-jaringan)
7. [Panduan Penggunaan Halaman Web](#panduan-penggunaan-halaman-web)
8. [Struktur Database & Endpoint API](#struktur-database--endpoint-api)
9. [Pemecahan Masalah (Troubleshooting)](#pemecahan-masalah-troubleshooting)

---

## Cara Kerja Aplikasi (Gambaran Sederhana)

```mermaid
flowchart LR
    Browser["Browser (http://localhost:3000)"] -->|"Login, Daftar Kamera, Edit, PTZ"| Express["Server Node.js / Express (Port 3000)"]
    Browser -->|"Streaming Video WebRTC / MSE"| Go2RTC["go2rtc Media Server (Port 1984 / 8555)"]
    Express -->|"Simpan Data User & Kamera"| DB[("MySQL / MariaDB (Port 3306)")]
    Express -->|"Buat go2rtc.yaml Otomatis & Restart"| Go2RTC
    Express -->|"Scan ONVIF & Perintah PTZ"| Cam["Kamera IP / NVR"]
    Go2RTC -->|"Tarik Video RTSP Port 554"| Cam
    Go2RTC -->|"Transcode H.265 ke H.264"| FFmpeg["ffmpeg.exe"]
    FFmpeg -->|"Tarik RTSP"| Cam
```

Secara singkat, alur kerja sistem berjalan sebagai berikut:
1. Saat server dijalankan (`npm start`), Node.js otomatis terhubung ke MySQL/MariaDB, membuat database & tabel jika belum ada, lalu menyalakan `go2rtc.exe`.
2. Sistem memindai jaringan setiap **60 detik** untuk mencari kamera ONVIF atau NVR berdasarkan daftar IP/subnet di `.env`.
3. Daftar kamera yang ditemukan disimpan ke database, lalu file `go2rtc.yaml` otomatis dibuat ulang dari data database tersebut.
4. Saat Anda membuka dashboard di browser, browser mengambil daftar kamera dari Node.js lalu memutar video langsung melalui `go2rtc`.
5. Jika ada kamera/NVR yang memerlukan username & password berbeda dari default, Anda cukup mengeditnya melalui menu **Settings** di web—database, `go2rtc.yaml`, dan stream video akan langsung diperbarui otomatis.

---

## Fitur Utama

- **Live Monitoring Multi-Kamera**: Mendukung pemutaran WebRTC (prioritas utama), MSE via WebSocket, dan fallback iframe player `go2rtc`.
- **Auto-Discovery Lintas Subnet**: Mendukung multicast ONVIF (satu LAN) sekaligus pemindaian IP spesifik & subnet CIDR (lintas router/VPN/Tailscale).
- **Deteksi NVR Multi-Channel**: Mengenali NVR dan mengelompokkan seluruh channel-nya di tampilan Settings.
- **Editor Kredensial di Browser**: Admin dapat mengubah nama, port ONVIF, username, password, dan RTSP URL per kamera—atau memperbarui seluruh channel dalam satu IP NVR sekaligus dengan satu klik.
- **Kontrol PTZ Interaktif**: Joystick geser, tombol arah, slider zoom, dan tombol *Home* untuk kamera yang mendukung ONVIF PTZ.
- **Hak Akses Berbasis Role**:
  - **Admin**: Akses penuh (lihat live stream, scan, tambah/edit/hapus kamera, kontrol PTZ, kelola user).
  - **User**: Hanya melihat live stream dan mengganti password akun sendiri.

---

## Struktur Proyek

```text
webmonitorcctv/
├── public/                     # Halaman web (Frontend)
│   ├── css/style.css           # Stylesheet antarmuka dashboard VMS
│   ├── js/
│   │   ├── app.js              # Inti aplikasi SPA, request API, modal, toast
│   │   ├── auth.js             # Proses login & penyimpanan token JWT
│   │   ├── dashboard.js        # Grid kamera, WebRTC/MSE player, fullscreen, layout
│   │   ├── ptz-control.js      # Kontrol joystick & zoom PTZ
│   │   └── settings.js         # Edit kredensial kamera/NVR, manajemen user, ganti password
│   └── index.html              # Halaman HTML utama
├── src/                        # Server & logika backend
│   ├── database/init.js        # Inisialisasi otomatis DB, tabel users/cameras, admin awal
│   ├── middleware/auth.js      # Verifikasi JWT & pembatasan role admin
│   ├── routes/
│   │   ├── auth.js             # API login, profil, manajemen user, ganti password
│   │   └── cameras.js          # API daftar kamera, scan, tambah, edit kredensial, hapus, PTZ
│   ├── services/
│   │   ├── go2rtc-manager.js   # Pembuat go2rtc.yaml otomatis & pengelola proses go2rtc.exe
│   │   ├── onvif-discovery.js  # Pemindaian ONVIF + fallback RTSP port 554
│   │   └── ptz-controller.js   # Pengirim perintah PTZ ke kamera ONVIF
│   └── server.js               # Entry point utama aplikasi
├── .env.example                # Template konfigurasi environment
├── .gitignore                  # Daftar file sensitif/binary yang diabaikan Git
├── package.json                # Daftar dependensi & skrip npm
└── README.md                   # Dokumentasi ini
```

---

## Prasyarat Sistem

Siapkan komponen berikut di komputer/server yang akan menjalankan aplikasi:

| Komponen | Keterangan | Wajib? |
|---|---|---|
| **Node.js** | Versi **18 atau lebih baru** (teruji di v22) | Wajib |
| **MySQL / MariaDB** | Bisa memakai **Laragon**, XAMPP, atau MySQL Server mandiri pada port `3306` | Wajib |
| **`go2rtc.exe`** | Media server streaming. Jika belum ada di folder proyek, aplikasi akan mencoba mengunduh otomatis dari GitHub saat pertama dijalankan | Wajib |
| **`ffmpeg.exe`** | Diperlukan jika ada kamera ber-codec **H.265** (misal EZVIZ) agar video bisa tampil di browser | Sangat Disarankan |
| **Koneksi Jaringan** | Terhubung ke segmen IP kamera/NVR (LAN langsung atau via Tailscale/VPN) | Wajib |

---

## Cara Instalasi & Penerapan Lengkap (Dari Awal)

Ikuti langkah-langkah berikut secara berurutan.

### Langkah 1: Unduh Proyek & Masuk ke Folder

```powershell
git clone https://github.com/ilmanalif/Web-Monitoring-CCTV.git
cd Web-Monitoring-CCTV
```

*(Jika Anda sudah memiliki foldernya di komputer, cukup buka terminal/PowerShell di dalam folder proyek tersebut.)*

### Langkah 2: Install Dependensi Node.js

Jalankan perintah berikut untuk mengunduh seluruh library yang dibutuhkan (`express`, `mysql2`, `onvif`, `jsonwebtoken`, dll.):

```powershell
npm install
```

### Langkah 3: Siapkan `go2rtc.exe` dan `ffmpeg.exe`

1. **`go2rtc.exe`**:
   - Anda bisa melewati langkah manual ini karena saat `npm start` dijalankan, server akan mengecek keberadaan `go2rtc.exe` dan otomatis mengunduhnya jika belum ada.
   - Jika server tidak punya akses internet, unduh `go2rtc_win64.zip` secara manual dari [GitHub Releases AlexxIT/go2rtc](https://github.com/AlexxIT/go2rtc/releases), ekstrak `go2rtc.exe`, lalu taruh di root folder proyek (sejajar dengan `package.json`).
2. **`ffmpeg.exe`** *(untuk kamera H.265 seperti EZVIZ)*:
   - Unduh build Windows (`ffmpeg-release-essentials.zip`) dari [gyan.dev/ffmpeg/builds](https://www.gyan.dev/ffmpeg/builds/).
   - Ekstrak file `bin\ffmpeg.exe` ke root folder proyek (sejajar dengan `package.json`).

### Langkah 4: Jalankan Database MySQL / MariaDB

1. Buka **Laragon** (atau service MySQL/MariaDB Anda) dan pastikan layanan **MySQL** dalam status berjalan (*Started*).
2. Catat **host**, **port**, **username**, dan **password** MySQL Anda (misalnya host `127.0.0.1`, port `3306`, user `root`).
3. **Anda tidak perlu membuat database atau tabel secara manual.** Aplikasi akan membuatnya otomatis saat dijalankan pertama kali.

### Langkah 5: Buat dan Atur File `.env`

Salin file contoh `.env.example` menjadi `.env`:

```powershell
copy .env.example .env
```

Lalu buka file `.env` dan sesuaikan isinya. Berikut penjelasan lengkap setiap barisnya:

```env
# Port web dashboard (buka di browser: http://localhost:3000)
PORT=3000
NODE_ENV=development

# Pengaturan Koneksi Database MySQL / MariaDB
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=root
DB_PASSWORD=isi_password_mysql_anda
DB_NAME=webmonitorcctv

# Kunci rahasia JWT (ganti dengan teks acak yang panjang untuk keamanan)
JWT_SECRET=ganti-dengan-string-acak-yang-aman
JWT_EXPIRES_IN=24h

# Akun admin pertama (dibuat otomatis saat tabel users masih kosong)
DEFAULT_ADMIN_USER=admin
DEFAULT_ADMIN_PASS=admin123

# Kredensial default saat pertama kali scan kamera baru
# Jika kamera Anda memiliki password berbeda, kosongkan saja lalu atur nanti lewat menu Settings di web
ONVIF_DEFAULT_USER=admin
ONVIF_DEFAULT_PASS=

# Daftar IP atau subnet jaringan kamera yang akan dipindai (pisahkan dengan koma)
# Contoh 1 subnet LAN: 192.168.1.0/24
# Contoh multi-target (NVR + segmen kamera): 192.168.2.2,192.168.33.0/24
ONVIF_SCAN_TARGETS=192.168.1.0/24

# Port ONVIF yang dicek saat scan (pisahkan dengan koma)
ONVIF_SCAN_PORTS=80,8080,8899

# Port internal go2rtc (biarkan default kecuali bentrok dengan aplikasi lain)
GO2RTC_API_PORT=1984
GO2RTC_WEBRTC_PORT=8555
```

### Langkah 6: Jalankan Aplikasi

Jalankan perintah berikut di terminal:

```powershell
npm start
```

*(Untuk pengembangan kode agar server otomatis restart saat file diubah, gunakan `npm run dev`.)*

Jika berhasil, di terminal akan muncul log seperti ini:

```text
📦 Initializing database...
✅ Default admin account created (admin / admin123)
✅ Database initialized successfully
🎥 Starting go2rtc media server...
✅ go2rtc started
🔍 Starting ONVIF auto-discovery...
🌐 Server running on port 3000
📺 Dashboard: http://localhost:3000
🔌 go2rtc:    http://localhost:1984
```

Buka browser dan akses **`http://localhost:3000`**.

---

## Panduan Penerapan Berdasarkan Kondisi Jaringan

### Skenario 1: Kamera Berada di LAN yang Sama dengan Server
1. Cek segmen IP komputer server (misalnya `192.168.1.10`).
2. Isi `ONVIF_SCAN_TARGETS=192.168.1.0/24` di `.env`.
3. Jalankan aplikasi—kamera akan terdeteksi otomatis dalam 5–30 detik.

### Skenario 2: Kamera Berada di Lokasi / Subnet Berbeda (via VPN / Tailscale)
1. Multicast ONVIF tidak bisa melewati router atau VPN, sehingga Anda **wajib** menuliskan IP atau subnet tujuan di `ONVIF_SCAN_TARGETS` pada file `.env`, contoh:
   ```env
   ONVIF_SCAN_TARGETS=192.168.2.2,192.168.33.0/24
   ```
2. Pastikan komputer server bisa melakukan ping / mengakses port `80` dan `554` kamera melalui VPN/Tailscale tersebut.

### Skenario 3: Menggunakan NVR / DVR Analog Multi-Channel
1. Masukkan IP NVR di `ONVIF_SCAN_TARGETS` (misal `192.168.2.2`).
2. Setelah channel NVR muncul di web, buka **Settings -> Camera & NVR Credentials**, klik **Edit** pada grup NVR tersebut.
3. Masukkan **Username** dan **Password** NVR, centang **"Terapkan username & password ke semua channel pada IP ini"**, lalu klik **Save & Reconnect**.

### Skenario 4: Menjalankan Terus-Menerus di Background (Server / Produksi)
Agar aplikasi tidak berhenti saat jendela terminal ditutup, Anda dapat menjalankannya dengan **PM2**:

```powershell
npm install -g pm2
pm2 start src/server.js --name webmonitorcctv
pm2 save
```

Untuk menghentikan atau melihat log:
```powershell
pm2 logs webmonitorcctv
pm2 restart webmonitorcctv
pm2 stop webmonitorcctv
```

---

## Panduan Penggunaan Halaman Web

### 1. Login & Amankan Akun Admin
1. Buka `http://localhost:3000`.
2. Login memakai akun default (`admin` / `admin123` sesuai `.env`).
3. Klik nama akun di pojok kanan atas -> **Settings** -> bagian **Change Password** untuk segera mengganti password admin.

### 2. Memindai Ulang Jaringan
- Klik ikon **Radar** di bilah navigasi atas untuk memulai scan jaringan secara manual.
- Indikator di tengah bilah atas menampilkan jumlah kamera **Online**, **Offline**, dan status layanan **Streaming** (`go2rtc`).

### 3. Mengatur Kredensial Kamera & NVR (Mengatasi Layar Hitam / Unauthorized)
Jika kamera terdeteksi `Online` namun video masih hitam karena belum memiliki username/password yang benar:
1. **Cara Cepat via Settings (Cocok untuk banyak kamera / NVR):**
   - Klik menu profil (pojok kanan atas) -> **Settings**.
   - Pada bagian **Camera & NVR Credentials**, lihat status tiap perangkat:
     - Badge hijau **`Password Set`**: password sudah terisi.
     - Badge merah **`No Password`**: password masih kosong.
   - Klik **Edit** pada kamera atau grup NVR.
   - Isi **Username** dan **Password** (gunakan ikon mata untuk memastikan ketikan benar).
   - Untuk NVR dengan banyak channel, pastikan opsi **"Terapkan username & password ke semua channel pada IP ini"** tercentang.
   - Klik **Save & Reconnect**.
2. **Cara Langsung dari Kartu Kamera:**
   - Arahkan kursor mouse ke kotak video kamera -> klik ikon **Edit (pensil)** di pojok kanan bawah video -> ubah kredensial -> klik **Save & Reconnect**.

> **Catatan:** Saat Anda mengubah Username/Password pada form Edit, bagian kredensial di dalam **RTSP URL** otomatis diperbarui oleh backend dan `go2rtc` langsung di-restart agar stream segera tersambung ulang.

### 4. Menambah Kamera Secara Manual
Jika kamera tidak terdeteksi oleh ONVIF (misal port RTSP non-standar atau URL khusus):
1. Klik menu profil -> **Add Camera**.
2. Isi Nama Kamera, IP Address, Port ONVIF, Username, Password, dan RTSP URL lengkap (contoh format umum):
   - Hikvision / HiLook / EZVIZ: `rtsp://username:password@IP:554/Streaming/Channels/101`
   - Dahua / Imou: `rtsp://username:password@IP:554/cam/realmonitor?channel=1&subtype=0`
3. Klik **Add Camera**.

### 5. Mengatur Tampilan Grid, Fullscreen, & PTZ
- **Ubah Tata Letak Grid**: Klik ikon kotak (`grid_view`) di pojok kanan atas untuk berpindah antara *Auto*, *1 Kolom*, *2 Kolom*, *3 Kolom*, dan *4 Kolom*.
- **Fullscreen**: Klik ikon fullscreen pada kartu kamera atau **klik dua kali** area video. Tekan tombol `Esc` atau klik `X` untuk keluar.
- **Kontrol PTZ**: Jika kamera memiliki badge `PTZ`, klik ikon joystick pada kartu kamera untuk menggerakkan arah kamera, zoom in/out, atau kembali ke posisi *Home*.

### 6. Menambah & Menghapus User
1. Klik menu profil -> **User Management** (khusus `admin`).
2. Isi Username, Password, dan pilih Role (`user` untuk operator/penonton saja, `admin` untuk pengelola penuh), lalu klik **Add**.

---

## Struktur Database & Endpoint API

### Tabel Database (Dibuat Otomatis)
- **`users`**: `id`, `username`, `password` (hash bcrypt), `display_name`, `role` (`admin`/`user`), `created_at`, `updated_at`.
- **`cameras`**: `id`, `name`, `ip`, `onvif_port`, `onvif_username`, `onvif_password`, `rtsp_url`, `manufacturer`, `model`, `firmware`, `ptz_supported`, `status` (`online`/`offline`/`unknown`), `discovered_at`, `updated_at`.

### Ringkasan REST API

| Method | Endpoint | Hak Akses | Fungsi |
|---|---|---|---|
| `POST` | `/api/auth/login` | Publik | Autentikasi dan mendapatkan JWT token |
| `GET` | `/api/auth/me` | Login | Mengecek profil user yang sedang aktif |
| `PUT` | `/api/auth/change-password` | Login | Mengganti password akun sendiri |
| `GET/POST/DELETE` | `/api/auth/users` | Admin | Melihat daftar, menambah, dan menghapus user |
| `GET` | `/api/cameras` | Login | Daftar kamera beserta username & status password |
| `GET` | `/api/cameras/:id` | Login/Admin | Detail kamera (password & RTSP URL hanya untuk admin) |
| `POST` | `/api/cameras/scan` | Admin | Memicu scan jaringan secara manual |
| `POST` | `/api/cameras/add` | Admin | Menambah kamera secara manual |
| `PUT` | `/api/cameras/:id` | Admin | Mengubah info & kredensial (opsi `applyToSameIp`) + restart `go2rtc` |
| `DELETE` | `/api/cameras/:id` | Admin | Menghapus kamera dari database |
| `POST` | `/api/cameras/:id/ptz` | Admin | Kontrol PTZ (`move`, `stop`, `home`, `absolute`, `relative`) |
| `GET` | `/api/go2rtc/health` | Publik | Mengecek apakah `go2rtc` berjalan normal |
| `POST` | `/api/go2rtc/restart` | Internal | Menulis ulang `go2rtc.yaml` dan me-restart `go2rtc` |

---

## Pemecahan Masalah (Troubleshooting)

1. **Server gagal start dengan error `ETIMEDOUT` atau `Access denied`**
   - Pastikan service MySQL/MariaDB sudah aktif.
   - Periksa kembali `DB_HOST`, `DB_PORT`, `DB_USER`, dan `DB_PASSWORD` pada file `.env`.
2. **Kamera berstatus `Online`, tapi kotak video hitam polos**
   - Penyebab paling umum: password kamera/NVR di database belum benar atau masih kosong (misalnya setelah Anda menghapus kamera lalu scan ulang saat `ONVIF_DEFAULT_PASS` di `.env` kosong).
   - Solusi: Buka **Settings -> Camera & NVR Credentials -> Edit**, masukkan username & password perangkat yang benar, lalu klik **Save & Reconnect**.
3. **NVR memutus koneksi (`EOF` / `Connection closed`) setelah beberapa kali gagal password**
   - NVR (seperti Hikvision/HiLook) memiliki fitur *Illegal Login Lock* yang mengunci akses sementara jika menerima beberapa percobaan password salah secara beruntun.
   - Solusi: Pastikan password yang dimasukkan di **Settings** sudah benar, lalu tunggu beberapa menit (umumnya 15–30 menit) atau restart NVR jika terkunci.
4. **Video kamera H.265 (misal EZVIZ) tidak muncul di browser**
   - Browser pada umumnya belum mendukung pemutaran H.265 langsung via WebRTC/MSE. Pastikan `ffmpeg.exe` sudah diletakkan di root folder proyek agar `go2rtc` bisa melakukan transcoding ke H.264.
5. **Perubahan manual di `go2rtc.yaml` selalu tertimpa saat server dijalankan**
   - File `go2rtc.yaml` memang dikelola otomatis oleh `src/services/go2rtc-manager.js` berdasarkan isi tabel `cameras` di database. Selalu lakukan perubahan konfigurasi kamera melalui halaman web (**Settings** / **Edit Camera**) agar tersimpan permanen di database.
6. **Error port `3000`, `1984`, atau `8554` sudah dipakai (`EADDRINUSE`)**
   - Pastikan tidak ada proses `node.exe` atau `go2rtc.exe` lain yang masih berjalan di background (cek melalui Task Manager) sebelum menjalankan `npm start`.

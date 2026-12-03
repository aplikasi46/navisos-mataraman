# Panduan Lengkap Deploy Frontend NaviSos ke GitHub Pages

Panduan langkah demi langkah (ramah pemula) untuk men-deploy frontend statis aplikasi **NaviSos (Navigasi Sosial)** ke **GitHub Pages** menggunakan terminal PowerShell / Git Bash di Windows, lengkap dengan integrasi backend Google Apps Script (`GAS-PRO-API`), autentikasi Personal Access Token (PAT), dan solusi error umum.

---

## 📋 Prasyarat Sebelum Mulai

Sebelum melakukan upload ke GitHub, pastikan 2 hal berikut sudah beres:

### 1. Backend Google Apps Script Sudah Di-deploy
1. Buka [script.google.com](https://script.google.com) dan buat project baru.
2. Salin seluruh kode dari `gas-backend/Kode.gs` ke editor Apps Script, lalu simpan (`Ctrl + S`).
3. Jalankan fungsi `setupAppEnvironment` **satu kali saja** dan setujui izin akses Google Sheets & Drive.
4. Klik **Deploy → New deployment → Web app**:
   - **Execute as:** `Me`
   - **Who has access:** `Anyone`
5. Salin **Web App URL** (`https://script.google.com/macros/s/.../exec`).

### 2. URL Backend Sudah Diisi di `js/config.js`
Buka file `js/config.js`, lalu ganti bagian `GAS_URL` dengan URL Web App GAS milik Anda:

```javascript
window.NAVISOS_CONFIG = {
  GAS_URL: 'https://script.google.com/macros/s/PASTE_ID_DEPLOYMENT_ANDA/exec',
  // ...
};
```

> [!IMPORTANT]
> **Jangan pernah mengunggah folder `gas-backend/` atau file `.gs` ke repositori publik GitHub.**  
> File `.gitignore` di proyek ini sudah dikonfigurasi untuk otomatis mengabaikan `gas-backend/` dan `*.gs` saat Anda menjalankan perintah Git lewat terminal.  
> **Wajib gunakan Terminal Git** — jangan memakai tombol *"Upload files"* di web GitHub karena dapat merusak struktur folder `css/` dan `js/` (menyebabkan halaman tampil polos tanpa gaya / error 404).

---

## 🧭 Alur Lengkap Deployment ke GitHub Pages

### Tahap 1 — Cek & Install Git (Jika Belum Terpasang)

Buka **PowerShell** (klik Start → ketik `PowerShell`), lalu cek apakah Git sudah terpasang:

```powershell
git --version
```

- Jika muncul versi Git (misalnya `git version 2.47.0.windows.1`), lanjut ke **Tahap 2**.
- Jika muncul error *command not found / not recognized*:
  1. Unduh **Git for Windows** di: [https://git-scm.com/download/win](https://git-scm.com/download/win)
  2. Jalankan installer dan klik **Next** terus dengan pengaturan bawaan (*default*) sampai selesai.
  3. **Tutup PowerShell lama dan buka PowerShell baru**, lalu jalankan lagi `git --version` untuk memastikan berhasil.

---

### Tahap 2 — Buat Akun & Repositori Baru di GitHub

1. Buka [https://github.com](https://github.com) lalu login (atau daftar akun gratis jika belum punya).
2. Klik ikon **+** di pojok kanan atas → pilih **New repository**.
3. Isi detail repositori:
   - **Repository name:** `navisos-mataraman` *(atau nama lain dengan huruf kecil & tanda hubung)*
   - **Visibility:** Pilih **Public** *(wajib Public agar GitHub Pages gratis)*
   - **PENTING:** **JANGAN** centang *"Add a README file"*, **JANGAN** pilih `.gitignore`, dan **JANGAN** pilih license (biarkan repositori kosong total).
4. Klik tombol hijau **Create repository**.
5. Salin URL repositori Anda yang tampil (formatnya seperti: `https://github.com/USERNAME/navisos-mataraman.git`).

---

### Tahap 3 — Setup Identitas Git (Cukup Sekali di Komputer)

Jalankan perintah berikut di PowerShell (ganti nama dan email sesuai akun GitHub Anda):

```powershell
git config --global user.name "Nama Lengkap Anda"
git config --global user.email "email-akun-github@example.com"
```

---

### Tahap 4 — Masuk ke Folder Proyek & Verifikasi Struktur

Arahkan terminal ke folder proyek `NaviSos_github`:

```powershell
cd "d:\ANTIGARVITY\APLIKASI ANTIGRAVITY\NaviSos_github"
```

Cek daftar file di dalam folder:

```powershell
dir
```

Pastikan struktur folder frontend utama tetap rapi seperti berikut:

```text
NaviSos_github/
├── index.html
├── css/
│   └── style.css
├── js/
│   ├── config.js    (pastikan GAS_URL sudah terisi)
│   └── app.js
└── .gitignore       (otomatis melindungi agar gas-backend/*.gs tidak ikut ter-push)
```

---

### Tahap 5 — Inisialisasi Git & Push Pertama Kali

Jalankan perintah berikut **satu per satu secara berurutan**:

1. Inisialisasi repositori Git lokal:
   ```powershell
   git init
   ```
2. Tambahkan seluruh file frontend ke daftar commit (perhatikan tanda titik `.` di akhir):
   ```powershell
   git add .
   ```
   *(Opsional: jalankan `git status` untuk memastikan `gas-backend/Kode.gs` tidak masuk dalam daftar file yang akan di-upload).*
3. Buat commit pertama:
   ```powershell
   git commit -m "Initial commit NaviSos frontend"
   ```
4. Ubah nama branch utama menjadi `main`:
   ```powershell
   git branch -M main
   ```
5. Hubungkan folder lokal ke repositori GitHub Anda *(ganti `USERNAME` dan `NAMA-REPO` sesuai milik Anda)*:
   ```powershell
   git remote add origin https://github.com/USERNAME/NAMA-REPO.git
   ```
6. Kirim seluruh file ke GitHub:
   ```powershell
   git push -u origin main
   ```

---

### Tahap 6 — Autentikasi Menggunakan Personal Access Token (PAT)

Saat menjalankan `git push` pertama kali, Git akan meminta login.  
> **Catatan Penting:** Saat mengetik atau mem-paste token/password di terminal, layar memang tampak kosong/tidak memunculkan karakter atau bintang (`*`). Ini perilaku keamanan yang normal — lanjutkan saja lalu tekan **Enter**.

Jika muncul jendela browser GitHub Sign-in, Anda bisa langsung klik **Authorize**.  
Namun jika terminal meminta **Username & Password** (atau muncul pesan `Password authentication is not supported`), Anda **wajib** memakai **Personal Access Token (PAT)** sebagai password:

1. Buka [https://github.com/settings/tokens](https://github.com/settings/tokens).
2. Klik **Generate new token → Generate new token (classic)**.
3. Isi **Note** bebas (misal: `navisos-deploy`).
4. Pilih **Expiration** (misal: `90 days` atau `No expiration`).
5. Centang kotak **`repo`** (akses penuh ke repositori).
6. Gulir ke bawah dan klik **Generate token**.
7. **Salin** string token yang muncul (diawali `ghp_...`).
8. Kembali ke PowerShell saat diminta kredensial:
   - **Username:** ketik username GitHub Anda → **Enter**.
   - **Password:** paste token `ghp_...` (klik kanan di PowerShell lalu tekan **Enter**).

---

### Tahap 7 — Aktifkan GitHub Pages

Setelah `git push` sukses tanpa error:

1. Buka halaman repositori Anda di browser (`https://github.com/USERNAME/NAMA-REPO`).
2. Pastikan folder `css/` dan `js/` tampak utuh bersama `index.html`.
3. Buka tab **Settings** (ikon roda gigi di menu atas repo) → klik menu **Pages** di bilah kiri.
4. Pada bagian **Build and deployment**:
   - **Source:** pilih `Deploy from a branch`
   - **Branch:** pilih `main` dan folder `/ (root)`
   - Klik **Save**.
5. Centang opsi **Enforce HTTPS** (jika sudah aktif).
6. Tunggu **1–3 menit**, lalu *refresh* halaman **Settings → Pages** sampai muncul kotak hijau bertuliskan:
   > `Your site is live at https://USERNAME.github.io/NAMA-REPO/`
7. Klik tautan tersebut untuk membuka aplikasi **NaviSos** secara online!

---

### Tahap 8 — Cara Update / Redeploy Aplikasi di Masa Depan

Setiap kali Anda mengubah `index.html`, `css/style.css`, `js/config.js`, atau `js/app.js`, cukup jalankan 3 perintah berikut di folder proyek:

```powershell
git add .
git commit -m "Update tampilan atau perbaikan fitur"
git push
```

GitHub Pages akan otomatis memperbarui situs live Anda dalam 1–2 menit.

---

## 🛠️ Panduan Perbaikan: Jika Halaman Tampil Polos (CSS/JS 404)

Jika sebelumnya Anda sempat mengunggah file lewat menu *"Upload files"* di web GitHub sehingga file `style.css` dan `app.js` rata di root (bukan di dalam folder `css/` dan `js/`), perbaiki lewat terminal dengan langkah berikut:

```powershell
mkdir css, js
git mv style.css css/style.css
git mv app.js js/app.js
git mv config.js js/config.js
```

Jika file `Kode.gs` sempat terlanjur terunggah ke GitHub, hapus dari tracking Git (tanpa menghapus file di komputer jika memakai `--cached`):

```powershell
git rm --cached Kode.gs
```

Lalu commit dan push ulang:

```powershell
git add .
git commit -m "Fix project folder structure"
git push
```

---

## 🚨 Troubleshooting Error Umum

| Pesan Error / Gejala | Penyebab | Solusi |
| :--- | :--- | :--- |
| `git: The term 'git' is not recognized` | Git belum terpasang atau PowerShell belum di-restart setelah instalasi | Install Git dari `git-scm.com/download/win`, lalu tutup & buka PowerShell baru. |
| `fatal: not a git repository` | Terminal belum berada di folder proyek atau belum menjalankan `git init` | Jalankan `cd "d:\ANTIGARVITY\APLIKASI ANTIGRAVITY\NaviSos_github"` lalu `git init`. |
| `Password authentication is not supported` | Memasukkan password akun GitHub, bukan Personal Access Token (PAT) | Buat PAT (`classic`, centang `repo`) di `github.com/settings/tokens` dan gunakan token `ghp_...` sebagai password. |
| `remote origin already exists` | Alamat `origin` sudah pernah didaftarkan sebelumnya | Jalankan `git remote set-url origin https://github.com/USERNAME/NAMA-REPO.git` lalu ulangi `git push -u origin main`. |
| `error: src refspec main does not match any` | Belum ada `commit` yang dibuat sebelum `push` | Jalankan `git add .` dan `git commit -m "Initial commit"` terlebih dahulu. |
| `Updates were rejected because the remote contains work` | Repositori di GitHub dibuat dengan mencentang `README.md` atau `.gitignore` | Jalankan `git pull --rebase origin main`, selesaikan jika ada konflik, lalu jalankan `git push -u origin main`. |
| Tampilan web tidak berubah setelah `git push` | Cache browser masih menyimpan versi lama | Tekan `Ctrl + Shift + R` (hard reload) atau buka URL GitHub Pages lewat jendela **Incognito**. |
| Error `GAS_URL belum diisi` saat login di web live | `js/config.js` masih berisi placeholder `PASTE_URL_WEB_APP_GAS_ANDA_DI_SINI` | Isi `GAS_URL` dengan URL `/exec` dari Google Apps Script, lalu jalankan langkah **Tahap 8** (`git add .`, `git commit`, `git push`). |

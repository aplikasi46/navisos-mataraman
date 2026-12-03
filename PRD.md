# Product Requirements Document (PRD): NaviSos (Navigasi Sosial)

**Versi Dokumen:** 2.1 (Aktual Sesuai Implementasi Terkini)  
**Tanggal Pembaruan:** 3 Desember 2026  
**Wilayah Sasaran:** Kecamatan Mataraman (15 Desa), Kabupaten Banjar  
**Platform Target:** Google Apps Script (GAS) Web App (SPA 4-File Modular) + Google Sheets + Google Drive

---

## 1. Ringkasan Eksekutif

**NaviSos (Navigasi Sosial)** adalah aplikasi web full-stack berbasis Google Apps Script (GAS) untuk mendata, memetakan, menganalisis, dan menavigasikan lokasi warga Pemerlu Pelayanan Kesejahteraan Sosial (**PPKS**) di **15 Desa wilayah Kecamatan Mataraman**.

Aplikasi dibangun dengan arsitektur **Single Page Application (SPA) 4-file modular** (`Kode.gs`, `Index.html`, `Stylesheet.html`, `JavaScript.html`) yang aman dijalankan di dalam `<iframe>` (Blogger atau situs eksternal) tanpa reload/redirect URL, mendukung **Zero-Latency Instant UX** (client-side SPA 0 ms, Optimistic UI + `localStorage` dengan *in-memory fallback*, `CacheService` ber-chunking, dan operasi *batch* Google Sheets), serta mendukung **Light Mode & Dark Mode** secara menyeluruh dan konsisten.

---

## 2. Pembaruan Utama Versi 2.1 (Sesuai Perubahan Terkini)

1. **Isolasi Data Ketat untuk Akun Desa (`ADMIN_DESA`):**
   - Akun Admin Desa **hanya dapat melihat dan mengelola data desanya sendiri** — ditegakkan berlapis di backend (`buildBootstrapPayload_()` memfilter `Data_PPKS`, `Master_Desa`, dan `Log_Aktivitas` khusus desanya) maupun di frontend (cakupan wilayah di Topbar, Peta Sebaran, Tabel Data, Master Referensi, dan Form Input terkunci ke desa petugas).
   - Grafik ke-3 pada Dashboard otomatis menyesuaikan konteks: **Admin Kecamatan** melihat *Sebaran per 15 Desa*, sedangkan **Admin Desa** melihat *Sebaran per RT* di desanya sendiri.
2. **Penghapusan Menu & Akses Pengaturan bagi Akun Desa:**
   - Menu **Pengaturan** pada sidebar kiri, tombol **Pengaturan** di kartu profil footer sidebar, menu **Pengaturan & Akun** pada drawer mobile (`Lainnya`), akses klik chip profil di topbar, serta `#section-pengaturan` dihilangkan/disembunyikan penuh untuk akun `ADMIN_DESA` dan dijaga oleh proteksi router `navigateTo()`.
3. **Halaman Login Bersih & Rapi:**
   - Desain *split-card* minimalis tanpa blok *Info Kredensial Bawaan (UAT)* di bawah tombol **LOGIN** dan tanpa badge *Privasi NIK Terlindungi • 26 Kategori PPKS* pada panel ilustrasi kanan, dengan proporsi kartu `1fr 1fr` yang seimbang.
4. **Konsistensi Tema Gelap (*Dark Mode*) Menyeluruh:**
   - Sinkronisasi atribut `data-theme` dan `data-bs-theme` pada elemen `<html>`, override variabel tabel Bootstrap 5 (`--bs-table-bg: transparent`) untuk `.navisos-table`, penyesuaian warna placeholder input, badge/alert privasi, `<code>`, `.nav-pills`, popup/kontrol peta Leaflet, dan `color-scheme: dark` untuk scrollbar serta kontrol native browser.

---

## 3. Tujuan Produk & Nilai Bisnis

1. **Integrasi Data PPKS Terpusat:** Menyatukan pendataan 26 jenis PPKS dan 7 program bantuan di 15 desa Kecamatan Mataraman ke dalam satu basis data Google Sheets terstruktur.
2. **Pemetaan Geospasial & Navigasi Lapangan:** Memetakan titik lokasi warga dengan *marker clustering* (Leaflet.js) beserta layer Peta Jalan (OSM) dan Satelit, serta tautan langsung rute perjalanan ke Google Maps.
3. **Pemantauan Cakupan Program Bantuan:** Menampilkan ringkasan KPI, analisis tekstual otomatis (*insight*), serta 3 grafik interaktif (Donut 4 Kelompok PPKS, Bar 7 Program Bantuan, dan Area Sebaran per Desa/RT).
4. **Perlindungan Privasi Data Kependudukan (NIK):** Menyimpan NIK 16 digit dalam format teks (`@`), melakukan validasi anti-duplikasi dengan hash **SHA-256** (`NIK_Hash`), dan memastikan **NIK mentah tidak pernah dikirim ke browser maupun muncul di tabel, popup peta, detail modal, log aktivitas, atau file ekspor**.

---

## 4. Pengguna Target & Matriks Hak Akses (RBAC)

| Peran (`Role`) | Cakupan Wilayah | Hak Akses & Wewenang |
| :--- | :--- | :--- |
| **`ADMIN_KECAMATAN`** *(Kecamatan Mataraman)* | Seluruh 15 Desa | - Melihat Dashboard statistik, AI insight, grafik 15 Desa, dan **Peta Sebaran mode Kecamatan vs Per Desa**.<br>- Menambah, mengedit, menghapus, memfilter, dan mencari data PPKS lintas 15 desa.<br>- Mengelola **Master Referensi** (15 Desa, 26 PPKS, 7 Bantuan).<br>- Mengakses menu **Pengaturan** (identitas aplikasi, koordinat pusat peta, ID Workspace, kode embed iframe Blogger, serta CRUD akun Admin Kecamatan & 15 Admin Desa).<br>- Mengunduh laporan **Excel (`.xlsx`)**, **CSV**, dan **PDF** (unduh & pratinjau modal) tanpa kolom NIK.<br>- Memantau **Log Aktivitas** lintas desa. |
| **`ADMIN_DESA`** *(Petugas 15 Desa)* | Khusus Desanya Sendiri | - **Hanya melihat data, peta, grafik (per RT), tabel, dan log aktivitas milik desanya sendiri** (data desa lain tidak dikirim dari server).<br>- Peta otomatis *zoom-in* ke pusat desanya; filter wilayah terkunci ke desanya.<br>- Menambah, mengedit, dan menghapus data PPKS khusus di wilayah desanya, mengambil titik GPS lapangan/peta mini, serta mengunggah foto dokumentasi ke subfolder desanya di Google Drive.<br>- Mengunduh laporan Excel (`.xlsx`), CSV, dan PDF khusus data desanya (tanpa kolom NIK).<br>- **Tidak memiliki akses dan tidak melihat menu Pengaturan.** |

### Cakupan Wilayah: 15 Desa Kecamatan Mataraman
1. Baru (`6303062001`)
2. Bawahan Pasar (`6303062002`)
3. Bawahan Seberang (`6303062003`)
4. Bawahan Selan (`6303062004`)
5. Gunung Ulin (`6303062005`)
6. Lok Tamu (`6303062006`)
7. Mangkalawat (`6303062007`)
8. Mataraman (`6303062008`)
9. Pasiraman (`6303062009`)
10. Pematang Danau (`6303062010`)
11. Simpang Tiga (`6303062011`)
12. Sungai Jati (`6303062012`)
13. Surian (`6303062013`)
14. Takuti (`6303062014`)
15. Tanah Abang (`6303062015`)

---

## 5. Arsitektur Aplikasi & Ekosistem Google Workspace

### 5.1 Struktur 4 File Modular GAS
| File | Peran & Tanggung Jawab |
| :--- | :--- |
| `Kode.gs` | Entry point tunggal `doGet()` (`XFrameOptionsMode.ALLOWALL`), `include()`, `setupAppEnvironment()`, autentikasi & sesi (`CacheService`), chunked caching, `LockService`, operasi batch Sheets CRUD, sanitasi privasi NIK, dan upload foto ke Drive. |
| `Index.html` | Kerangka SPA tunggal: halaman Login *split-card*, Shell aplikasi (Sidebar, Topbar, 7 section SPA, Mobile Bottom Navigation), modal Preview Foto/PDF, modal Detail PPKS, modal CRUD Master/User, serta referensi CDN. |
| `Stylesheet.html` | Sistem desain berbasis CSS Custom Properties, Light Mode & Dark Mode konsisten (`data-theme` + `data-bs-theme` + `color-scheme`), responsive mobile-first, touch target min. 44px, aksesibilitas WCAG AA, dan styling peta Leaflet. |
| `JavaScript.html` | Router SPA 0 ms (`navigateTo`), manajemen `AppState`, Optimistic UI + `localStorage` (dengan *in-memory fallback* aman untuk iframe), sinkronisasi latar belakang, peta Leaflet + MarkerCluster, 3 grafik Chart.js, kompresi foto `<canvas>`, dan ekspor Excel/CSV/PDF. |

### 5.2 Skema Database (Google Sheets — 6 Tab)

1. **`Data_PPKS`** (20 kolom):
   `ID_PPKS` (`NVS-0001`, dst.), `No`, `Timestamp`, `Desa`, `Nama`, `NIK` (wajib format teks `@`), `NIK_Hash` (SHA-256), `Tempat_Lahir`, `Tanggal_Lahir` (`YYYY-MM-DD`), `Alamat`, `RT` (format teks `@`, misal `001`), `Kelompok_PPKS`, `Jenis_PPKS`, `Bantuan_Diterima` (dipisah koma), `Bantuan_Lainnya` (wajib jika opsi `Lain-lain` dipilih), `Latitude`, `Longitude`, `Foto_URL`, `Diinput_Oleh`, `Updated_At`.
2. **`Master_Desa`**:
   `Kode_Desa`, `Nama_Desa`, `Lat_Pusat`, `Lng_Pusat` (digunakan untuk *auto-zoom* `flyTo` peta per desa).
3. **`Master_Referensi`**:
   `Kode_Ref`, `Tipe` (`PPKS` / `BANTUAN`), `Kelompok`, `Nama_Item`, `Urutan`, `Status_Aktif` (`AKTIF` / `NONAKTIF`).
4. **`Users`**:
   `User_ID`, `Username`, `Password_Hash` (SHA-256 + salt `NAVISOS_MATARAMAN_2026_SALT`), `Nama_Petugas`, `Role` (`ADMIN_KECAMATAN` / `ADMIN_DESA`), `Desa_Binaan`, `Status_Aktif`.
5. **`Log_Aktivitas`**:
   `Timestamp`, `Username`, `Desa`, `Aksi` (`SETUP` / `TAMBAH` / `EDIT` / `HAPUS` / `EKSPOR` / `ADMIN_USER`), `ID_PPKS`, `Keterangan` (tanpa nilai NIK mentah).
6. **`AppConfig`**:
   `Key`, `Value`, `Description` (menyimpan `APP_NAME`, `APP_SUBTITLE`, `LOGO_URL`, `ROOT_FOLDER_ID`, `SPREADSHEET_ID`, `KECAMATAN_LAT`, `KECAMATAN_LNG`).

### 5.3 Integrasi Google Drive & Layanan Peta
- **Google Drive:** `setupAppEnvironment()` membuat folder induk `NaviSos_Dokumentasi` beserta 15 subfolder sesuai nama desa. Foto yang diunggah dikompresi di browser (lebar maks. 800 px, JPEG kualitas 0.75) lalu disimpan ke subfolder desa terkait dan disajikan via tautan thumbnail Drive (`https://drive.google.com/thumbnail?id=...&sz=w1000`).
- **Peta & Navigasi:** Menggunakan *Leaflet.js* + *Leaflet.markercluster* (layer *OpenStreetMap* dan *Esri World Imagery* Satelit) serta tombol tautan **Navigasi ke Lokasi** ke `https://www.google.com/maps/dir/?api=1&destination={Latitude},{Longitude}`.

---

## 6. Persyaratan Fungsional & Klasifikasi Baku

### 6.1 Daftar Baku 26 Jenis PPKS (4 Kelompok)
1. **Kelompok Anak (7):** Anak balita telantar; Anak telantar; Anak yang berhadapan dengan hukum; Anak jalanan; Anak dengan kedisabilitasan; Anak yang menjadi korban tindak kekerasan atau diperlakukan salah; Anak yang memerlukan perlindungan khusus.
2. **Kelompok Lanjut Usia & Disabilitas (2):** Lanjut usia telantar; Penyandang disabilitas.
3. **Kelompok Ketunaan Sosial & Penyimpangan Perilaku (11):** Tuna susila; Gelandangan; Pengemis; Pemulung; Kelompok minoritas; Bekas warga binaan lembaga pemasyarakatan (BWBLP); Orang dengan HIV/AIDS (ODHA); Korban penyalahgunaan NAPZA; Korban trafficking (perdagangan orang); Korban tindak kekerasan; Pekerja migran bermasalah sosial (PMBS).
4. **Kelompok Kerentanan Sosial, Keluarga & Bencana (6):** Perempuan rawan sosial ekonomi; Fakir miskin; Keluarga bermasalah sosial psikologis; Keluarga yang berumah tidak layak huni; Komunitas adat terpencil; Korban bencana (alam maupun sosial).

### 6.2 Daftar Baku 7 Program Penerima Bantuan
1. `PKH`
2. `BPNT`
3. `BPJS (APBN)`
4. `BPJS (APBD)`
5. `Rumah Tidak Layak Huni (RTLH)`
6. `Sembako (APBD)`
7. `Lain-lain` *(mengaktifkan input teks wajib `Bantuan_Lainnya` saat dicentang)*

---

## 7. Standar Performa, Keamanan & Iframe

1. **Iframe-Safe SPA:** Tidak menggunakan `e.parameter.page`, `window.location`, `window.open()`, maupun `google.script.host.close()`. Token sesi disimpan di memori JavaScript (`AppState.sessionToken`) dan `localStorage` (*fallback* memori).
2. **Chunked Server Cache (`CacheService`):** Data master & config di-cache 1 jam (`3600` detik), data PPKS & log 10 menit (`600` detik), dan sesi 6 jam (`21600` detik). Payload besar dipecah otomatis per chunk `85.000` karakter agar aman dari batas 100 KB per key.
3. **Optimistic UI & Rollback:** Aksi Tambah, Edit, dan Hapus PPKS memperbarui UI, statistik, grafik, peta, dan tabel secara instan (0 ms), lalu menyinkronkan ke `Kode.gs` di latar belakang (dengan *rollback* otomatis apabila validasi server menolak, misalnya duplikasi NIK).
4. **Concurrency & Batch Sheets:** Seluruh tulis data dilindungi `LockService.getScriptLock()`, menggunakan `getValues()` / `setValues()` batch tanpa loop API Sheets.
5. **Validasi Edit NIK:** Saat mengedit data warga, field NIK bersifat opsional (kosongkan jika tidak diubah agar NIK eksisting di Google Sheets tetap terjaga tanpa perlu mengirim NIK mentah ke klien).

---

## 8. Dependensi Frontend (CDN)

- **Bootstrap** `5.3.3` (dengan dukungan `data-bs-theme`)
- **Google Fonts:** `Plus Jakarta Sans` & `Inter`
- **Leaflet** `1.9.4` + **Leaflet.markercluster** `1.5.3`
- **Chart.js** `4.4.4`
- **SheetJS (`xlsx`)** `0.18.5` (ekspor `.xlsx`)
- **jsPDF** `2.5.1` + **jsPDF-AutoTable** `3.8.2` (ekspor & pratinjau modal `.pdf`)
- **Lucide Icons** `0.460.0`

---

## 9. Checklist Pengujian (UAT) Terkini

- [ ] **Uji Login Bersih:** Pastikan halaman login tampil rapi tanpa blok *Info Kredensial Bawaan (UAT)* dan tanpa badge *Privasi NIK Terlindungi • 26 Kategori PPKS*.
- [ ] **Uji Isolasi Akun Desa:** Login sebagai salah satu `ADMIN_DESA`, pastikan hanya data desanya yang muncul di Dashboard, Grafik (tampil per RT), Peta, Tabel, Master Desa, dan Log Aktivitas; serta menu/halaman **Pengaturan** tidak tampil dan tidak dapat diakses.
- [ ] **Uji Akses Admin Kecamatan:** Login sebagai `admin_kecamatan`, pastikan seluruh 15 Desa dapat dilihat, difilter (Kecamatan vs Per Desa), dan menu **Pengaturan** berfungsi penuh.
- [ ] **Uji Konsistensi Dark Mode:** Aktifkan tema gelap dan periksa seluruh halaman (Dashboard, Peta + popup Leaflet, Input Form, Tabel Data PPKS, Master Referensi, Log Aktivitas, Pengaturan, serta Modal Detail/Preview) memiliki kontras teks yang jelas tanpa latar putih tersisa.
- [ ] **Uji Privasi & Format NIK:** Pastikan NIK berawalan `0` tersimpan utuh sebagai teks (`@`) di Sheets, duplikasi NIK ditolak via `NIK_Hash`, dan NIK tidak muncul di UI maupun file ekspor Excel/CSV/PDF.

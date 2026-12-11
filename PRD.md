# Product Requirements Document (PRD): NaviSos (Navigasi Sosial)

**Versi Dokumen:** 3.0 (Aktual Sesuai Implementasi Terkini)  
**Tanggal Pembaruan:** 8 Desember 2026  
**Wilayah Sasaran:** Kecamatan Mataraman (15 Desa), Kabupaten Banjar, Kalimantan Selatan  
**Arsitektur:** Frontend Statis (GitHub Pages) + Backend Pure JSON REST API (Google Apps Script / `GAS-PRO-API`) + Google Sheets & Google Drive

---

## 1. Ringkasan Eksekutif

**NaviSos (Navigasi Sosial)** adalah aplikasi web terpadu untuk pendataan, pemetaan geospasial, analisis cakupan bantuan sosial, dan penerbitan dokumen laporan resmi Pemerlu Pelayanan Kesejahteraan Sosial (**PPKS**) di **15 Desa wilayah Kecamatan Mataraman**.

Aplikasi menggunakan arsitektur terpisah (*decoupled*):
- **Frontend Statis** di-host di GitHub Pages (`index.html`, `css/style.css`, `js/config.js`, `js/app.js`, `assets/login-bg.jpg`) dengan desain *responsive mobile-first*, **Light Mode & Dark Mode** konsisten, dan navigasi SPA 0 ms.
- **Backend REST API JSON murni** (`gas-backend/`) di Google Apps Script (`doGet`/`doPost` tanpa `HtmlService`/iframe, bebas preflight CORS dengan `Content-Type: text/plain;charset=utf-8`), dilengkapi **GAS Doc Engine (`DE_*`)** untuk pencetakan laporan resmi berbasis template Google Docs/Sheets/Slides dengan otorisasi PIN pejabat dan ekspor PDF otomatis.

---

## 2. Pembaruan Utama Versi 3.0 (Kondisi Aktual)

1. **Migrasi ke Arsitektur Decoupled (`GAS-PRO-API` + GitHub Pages):**
   - Frontend dan backend dipisah sepenuhnya; komunikasi memakai `fetch()` ke `GAS_URL` pada [js/config.js](js/config.js).
   - Folder `gas-backend/` dilindungi oleh `.gitignore` agar skrip backend `.gs` tidak ikut terunggah ke repositori publik GitHub.
2. **Pembaruan Tampilan Login & Tema Visual:**
   - Latar penuh halaman login menggunakan `assets/login-bg.jpg` dengan lapisan overlay gelap profesional dan kartu *split-card* 1:1 (panel kanan gambar penuh tanpa bingkai atas/bawah).
   - Halaman login bersih tanpa blok info kredensial bawaan dan mendukung tombol pengalih Light/Dark Mode.
3. **Penyempurnaan Peta Sebaran (`#section-peta`):**
   - Peta *Leaflet.js* + *MarkerCluster* dengan layer Jalan (OSM) & Satelit (Esri World Imagery), dilengkapi kontrol *layer*, tombol toggle visibilitas atribut peta (tampilan bersih tanpa keterangan toko/depo/pertokoan), tombol fokus titik utama, kontrol zoom `+`/`-`, dan mode **Layar Penuh** dengan ukuran tombol kontrol tetap proporsional serta tombol **Kembali**.
4. **Fokus Menu Data Warga PPKS (`#section-data`) & Menu Dokumen (`#section-dokumen`):**
   - Menu **Data PPKS** difokuskan pada pencarian cepat, filter (Desa, Kelompok, 26 Jenis PPKS, Program Bantuan), Detail, Edit, Hapus, Rute Google Maps, Lihat Foto, dan tombol **+ Tambah Data** (tanpa tombol cetak/ekspor ganda di header tabel; pencetakan laporan dipusatkan di menu **Dokumen & Laporan**).
5. **GAS Doc Engine — Cetak Laporan Resmi (`#section-dokumen`):**
   - Mendukung pembuatan draf dan penerbitan PDF resmi berdasarkan **Wilayah (Kecamatan Mataraman atau per Desa)** serta filter **Kelompok PPKS** dan **Per Jenis PPKS** (`KELOMPOK_PPKS`, `JENIS_PPKS`, `FILTER_PPKS_LABEL`).
   - Dilengkapi 3 tab: **Buat & Cetak Dokumen**, **Arsip & Terbit** (Edit, Setujui TTD PIN 6 digit / Bypass, Terbitkan PDF, Buka PDF, Tarik ke Draf, dan tombol **Hapus** laporan beserta berkas & riwayat TTD), serta **Kelola Template & Pejabat TTD** (khusus `ADMIN_KECAMATAN`).
   - Tampilan bersih tanpa panel Kop Otomatis Wilayah dan tanpa menu/kolom Verifikasi QR manual pada toolbar & tabel arsip (kode QR tetap disematkan pada PDF terbit oleh engine backend).

---

## 3. Tujuan Produk & Perlindungan Privasi

1. **Integrasi Data PPKS Terpusat:** Menghimpun pendataan 26 jenis PPKS (4 kelompok) dan 7 program bantuan di 15 desa Kecamatan Mataraman ke dalam basis data Google Sheets terstruktur.
2. **Pemetaan Geospasial & Navigasi:** Memetakan sebaran warga beserta pin kantor desa/kecamatan dan rute navigasi langsung ke Google Maps.
3. **Pencetakan Laporan Resmi Terkontrol:** Menghasilkan laporan PDF ber-template Google Docs/Sheets/Slides sesuai wilayah dan jenis PPKS lengkap dengan penomoran otomatis dan otorisasi PIN pejabat penanda tangan.
4. **Perlindungan Privasi NIK Mutlak:** NIK 16 digit disimpan sebagai teks (`@`) dan divalidasi anti-duplikasi menggunakan hash **SHA-256** (`NIK_Hash`). **NIK mentah tidak pernah dikirim ke browser maupun ditampilkan di UI, tabel, log aktivitas, popup peta, atau dokumen PDF laporan.**

---

## 4. Pengguna Target & Matriks Hak Akses (RBAC)

| Peran (`Role`) | Cakupan Wilayah | Hak Akses & Wewenang |
| :--- | :--- | :--- |
| **`ADMIN_KECAMATAN`** *(Kecamatan Mataraman)* | Seluruh 15 Desa | - Akses penuh Dashboard statistik, 3 grafik (termasuk sebaran 15 Desa), dan Peta Sebaran.<br>- CRUD data PPKS lintas 15 desa, kelola **Master Referensi**, **Log Aktivitas**, dan menu **Pengaturan** (identitas aplikasi, koordinat pusat peta, gambar panel login, manajemen user).<br>- Kelola penuh **Dokumen & Laporan** (Buat/Edit/Terbitkan/Tarik Draf/Hapus laporan, Buat Template Contoh, CRUD Template & Pejabat TTD, Bypass TTD). |
| **`ADMIN_DESA`** *(Petugas 15 Desa)* | Khusus Desanya Sendiri | - **Isolasi data ketat:** server hanya mengirim data PPKS, master desa, log aktivitas, dokumen, dan template milik/relevan desanya.<br>- Dashboard otomatis menampilkan grafik **sebaran per RT** di desanya; peta otomatis fokus ke desanya.<br>- CRUD data PPKS, unggah foto dokumentasi (dikompresi di browser lalu masuk subfolder desa di Drive), serta buat/ajukan/setujui/terbitkan/hapus laporan untuk desanya.<br>- **Tidak melihat dan tidak dapat mengakses menu Pengaturan maupun tab Kelola Template.** |
| **`TAMU`** *(Peninjau)* | Read-Only (Dashboard & Peta) | - Hanya dapat melihat **Dashboard** dan **Peta Sebaran**. Seluruh menu dan endpoint tulis/data sensitif (`data-no-tamu="true"`) disembunyikan di frontend dan ditolak di backend (`requireEditor_()`). |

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

## 5. Arsitektur File & Skema Database

### 5.1 Struktur Proyek
| Komponen | Lokasi & Peran |
| :--- | :--- |
| **Frontend Statis** *(GitHub Pages)* | - `index.html`: Kerangka SPA (Login + 8 section: Dashboard, Peta, Data PPKS, Input Data, Master Referensi, Dokumen & Laporan, Log Aktivitas, Pengaturan).<br>- `css/style.css`: Design system CSS Custom Properties, Light/Dark theme (`data-theme`), layout responsif, modal, dan kontrol peta Leaflet.<br>- `js/config.js`: Konfigurasi `GAS_URL`, `STORAGE_PREFIX`, `DEFAULT_CENTER`, dan `DEFAULT_BRAND`.<br>- `js/app.js`: Router SPA 0 ms, state `AppState`, `apiPost()` REST client, peta Leaflet, 3 grafik Chart.js, kompresi foto `<canvas>`, serta logika UI GAS Doc Engine.<br>- `assets/login-bg.jpg`: Latar belakang halaman login. |
| **Backend GAS** *(di `gas-backend/`, tidak di-push ke GitHub)* | - `Kode.gs`: Entry point `doGet`/`doPost`, `setupAppEnvironment()`, autentikasi & token sesi (`CacheService`), chunked cache, `LockService`, batch CRUD Sheets, upload foto Drive, dan sanitasi privasi NIK.<br>- `DE_Setup.gs`: Inisialisasi & migrasi 7 tab sheet `DE_*` serta folder Drive (`NaviSos_Template_Dokumen`, `NaviSos_Dokumen_Resmi`).<br>- `DE_Template.gs`: Pemindai placeholder template (Google Docs/Sheets/Slides), pembangun skema form dinamis, dan generator template contoh bawaan.<br>- `DE_Ttd.gs`: Manajemen pejabat penanda tangan, hash PIN 6 digit (lockout 15 menit setelah 5x salah), persetujuan TTD, dan audit bypass.<br>- `DE_Render.gs`: Perhitungan ringkasan wilayah + filter kelompok/jenis PPKS, baris berulang `{{ #DAFTAR_PPKS }}`, modifier teks/angka/tanggal, ekspor PDF, dan penghapusan dokumen.<br>- `DE_QrLib.gs`: Generator QR Code PNG murni (ISO/IEC 18004 Byte Mode, ECC-M) dan penandatanganan verifikasi HMAC SHA-256. |

### 5.2 Skema Database (Google Sheets — 6 Tab Inti + 7 Tab Doc Engine)

**Tab Inti (`SHEET_NAMES` di `Kode.gs`):**
1. **`Data_PPKS`** (20 kolom): `ID_PPKS`, `No`, `Timestamp`, `Desa`, `Nama`, `NIK` (`@`), `NIK_Hash` (SHA-256), `Tempat_Lahir`, `Tanggal_Lahir`, `Alamat`, `RT` (`@`), `Kelompok_PPKS`, `Jenis_PPKS`, `Bantuan_Diterima`, `Bantuan_Lainnya`, `Latitude`, `Longitude`, `Foto_URL`, `Diinput_Oleh`, `Updated_At`.
2. **`Master_Desa`**: `Kode_Desa`, `Nama_Desa`, `Lat_Pusat`, `Lng_Pusat`.
3. **`Master_Referensi`**: `Kode_Ref`, `Tipe` (`PPKS` / `BANTUAN`), `Kelompok`, `Nama_Item`, `Urutan`, `Status_Aktif`.
4. **`Users`**: `User_ID`, `Username`, `Password_Hash` (SHA-256 + salt), `Nama_Petugas`, `Role` (`ADMIN_KECAMATAN` / `ADMIN_DESA` / `TAMU`), `Desa_Binaan`, `Status_Aktif`, serta koordinat pusat opsional.
5. **`Log_Aktivitas`**: `Timestamp`, `Username`, `Desa`, `Aksi`, `ID_PPKS`, `Keterangan` (tanpa NIK mentah).
6. **`AppConfig`**: `Key`, `Value`, `Description`.

**Tab GAS Doc Engine (`DE_SHEETS` di `DE_Setup.gs`):**
7. **`DE_Template`**: Master template dokumen (`id`, `kode`, `nama`, `cakupan`, `desaTarget`, `modul`, `engine`, `fileId`, `bidang`, `slotTtd`, `keluaran`, `qrPerPenandatangan`, `versi`, `aktif`, `diperbarui`).
8. **`DE_Template_Versi`**: Riwayat versi hasil pemindaian template.
9. **`DE_Pejabat`**: Data pejabat penanda tangan, hash PIN + salt, dan ID spesimen TTD.
10. **`DE_Dokumen`**: Arsip draf & dokumen terbit (`id`, `templateId`, `versi`, `desa`, `nomor`, `status`, `dataIsian`, `penandatangan`, `kodeVerifikasi`, `hashPdf`, `berkas`, `dibuat`, `terbit`, `oleh`).
11. **`DE_Persetujuan`**: Riwayat persetujuan slot TTD per dokumen.
12. **`DE_Antrean`**: Log antrean pemrosesan dokumen batch.
13. **`DE_Nomor`**: Penomoran surat otomatis per kode template & tahun.

---

## 6. Klasifikasi Baku Data PPKS & Program Bantuan

### 6.1 26 Jenis PPKS (4 Kelompok)
1. **Kelompok Anak (7):** Anak balita telantar; Anak telantar; Anak yang berhadapan dengan hukum; Anak jalanan; Anak dengan kedisabilitasan; Anak yang menjadi korban tindak kekerasan atau diperlakukan salah; Anak yang memerlukan perlindungan khusus.
2. **Kelompok Lanjut Usia & Disabilitas (2):** Lanjut usia telantar; Penyandang disabilitas.
3. **Kelompok Ketunaan Sosial & Penyimpangan Perilaku (11):** Tuna susila; Gelandangan; Pengemis; Pemulung; Kelompok minoritas; Bekas warga binaan lembaga pemasyarakatan (BWBLP); Orang dengan HIV/AIDS (ODHA); Korban penyalahgunaan NAPZA; Korban trafficking (perdagangan orang); Korban tindak kekerasan; Pekerja migran bermasalah sosial (PMBS).
4. **Kelompok Kerentanan Sosial, Keluarga & Bencana (6):** Perempuan rawan sosial ekonomi; Fakir miskin; Keluarga bermasalah sosial psikologis; Keluarga yang berumah tidak layak huni; Komunitas adat terpencil; Korban bencana (alam maupun sosial).

### 6.2 7 Program Penerima Bantuan
`PKH`, `BPNT`, `BPJS (APBN)`, `BPJS (APBD)`, `Rumah Tidak Layak Huni (RTLH)`, `Sembako (APBD)`, dan `Lain-lain` *(mengaktifkan input teks `Bantuan_Lainnya`)*.

---

## 7. Standar Performa, Keamanan & Dependensi

1. **Bebas CORS Preflight:** Request `POST` memakai `Content-Type: text/plain;charset=utf-8` agar berjalan mulus dari GitHub Pages ke endpoint `/exec` Google Apps Script.
2. **Chunked Cache & Locking:** Cache master/config (`3600` dtk), data PPKS/log (`600` dtk), dan sesi (`21600` dtk) dipecah otomatis per `85.000` karakter; operasi tulis dijaga `LockService.getScriptLock()`.
3. **Prinsip Doc Engine ("Template = Skema, Terbit = Beku"):** Template induk di Drive tidak pernah dimodifikasi saat cetak (selalu `makeCopy`), nomor surat & PDF dibuat saat penerbitan final, dan laporan yang dihapus ikut memindahkan berkas Drive ke *Trash* serta membersihkan riwayat persetujuannya.
4. **Dependensi CDN Frontend:** Google Fonts (`Inter`, `Plus Jakarta Sans`), `Lucide Icons` `0.460.0`, `Leaflet` `1.9.4`, `Leaflet.markercluster` `1.5.3`, `Chart.js` `4.4.4`, `SheetJS (xlsx)` `0.18.5`, `jsPDF` `2.5.1`, dan `jsPDF-AutoTable` `3.8.2`.

---

## 8. Checklist Verifikasi (UAT)

- [ ] **Login & Tampilan:** Latar belakang `assets/login-bg.jpg` tampil proporsional dengan panel kanan penuh, dan mode Terang/Gelap berjalan konsisten di seluruh halaman.
- [ ] **Isolasi RBAC:** `ADMIN_DESA` hanya mengakses data, peta, grafik RT, log, dan dokumen desanya tanpa menu Pengaturan; `TAMU` hanya dapat melihat Dashboard dan Peta Sebaran.
- [ ] **Peta Sebaran:** Kontrol zoom dan tombol **Kembali** tetap berukuran normal saat mode **Layar Penuh**; pengalih atribut peta dapat menyembunyikan keterangan tambahan dengan rapi.
- [ ] **Dokumen & Laporan:** Filter **Kelompok PPKS** & **Per Jenis PPKS** menyaring ringkasan dan isi tabel `{{ #DAFTAR_PPKS }}` pada PDF terbit, tombol **Hapus** di tab *Arsip & Terbit* menghapus laporan beserta riwayatnya, serta form bebas dari Kop Otomatis Wilayah dan Verifikasi QR manual.
- [ ] **Privasi NIK:** NIK tersimpan aman sebagai teks + `NIK_Hash` SHA-256 dan tidak pernah tampil di UI, log, maupun file laporan PDF.

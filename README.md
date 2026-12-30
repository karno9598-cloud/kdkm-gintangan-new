# KDKMP Desa Gintangan

**Sistem Operasional Terpadu Koperasi Desa Merah Putih — Desa Gintangan, Banyuwangi**

Aplikasi web dan PWA (Progressive Web App) terintegrasi yang dirancang khusus untuk mempermudah operasional harian, pengelolaan stok, transaksi, keuangan, absensi karyawan, pengawasan aset, hingga pelaporan otomatis dalam satu pintu. Dapat dijalankan di **Android, iOS, maupun Windows PC/Laptop** tanpa perlu instalasi rumit.

---

## 🎯 Manfaat Utama Aplikasi

1. **Satu Aplikasi untuk Seluruh Operasional Koperasi**
   Menyatukan 10 modul penting dalam satu sistem: **Dashboard, POS (Kasir), Simpan Pinjam, Barang Subsidi, Absensi Karyawan, Gudang FEFO, Keuangan & Open/Close Shift, Sarpras, Kendaraan, serta Laporan Otomatis**.

2. **Transparansi & Akuntabilitas Kas / Shift**
   Setiap buka dan tutup shift tercatat rapi lengkap dengan foto bukti, rincian saldo (Retail, Simpan Pinjam, Subsidi), serta audit log setiap perubahan penting seperti penyesuaian stok dan **perubahan harga barang khusus Admin/Manager**.

3. **Kontrol Stok & Harga yang Lebih Akurat**
   - Sistem gudang berbasis **FEFO (First Expired, First Out)** membantu meminimalkan barang kedaluwarsa.
   - Admin/Manager dapat mengubah **Harga Beli** dan **Harga Jual** secara langsung dengan perhitungan margin otomatis, peringatan jika margin minus, dan pembaruan otomatis ke keranjang POS di semua perangkat.

4. **Absensi & Verifikasi Lokasi yang Terpercaya**
   Dilengkapi kamera GPS live dan unggah galeri dengan **verifikasi wajah**, **watermark lokasi/waktu/peta kecil otomatis**, serta fitur **Edit Lokasi Geolocation** sebelum maupun sesudah pengambilan foto untuk seluruh posisi.

5. **Keamanan Akun & Kendali Penuh Admin/Manager**
   - Kebijakan **1 akun hanya untuk 1 perangkat aktif** pada waktu bersamaan sehingga mencegah penyalahgunaan atau login ganda.
   - **Hak prioritas Admin/Manager** untuk menutup shift atau mengeluarkan akun dari perangkat lain secara langsung.
   - Perlindungan hak akses berbasis peran (Admin/Manager, Assistant Manager, Kasir, Pramuniaga, Driver, dan Pengawas).

6. **Laporan Otomatis & Analisis Cerdas**
   Menyediakan **ekspor otomatis laporan mingguan, bulanan, dan tahunan** (jika belum diekspor manual oleh Admin) ke format **PDF** dan **Excel**, lengkap dengan ringkasan analisis penjualan, absensi, sarpras, kendaraan, serta rekomendasi solusi berbasis AI dari data yang ada.

7. **Sinkronisasi Otomatis Antar Perangkat & Cloud**
   Perubahan transaksi, stok, harga, dan absensi langsung tersinkronisasi secara real-time ke seluruh perangkat yang terhubung serta **terhubung otomatis ke database Google Drive dan Google Spreadsheet** untuk pencadangan data yang aman.

---

## ✨ Kemudahan Penggunaan

- **Lintas Perangkat & Bisa Dipasang Seperti Aplikasi Native (PWA)**
  Berjalan lancar di browser maupun dipasang langsung ke layar utama HP **Android**, **iPhone/iOS**, dan **Windows PC/Laptop**.
- **Tetap Siap Dipakai Saat Sinyal Kurang Stabil**
  Dilengkapi indikator status koneksi dan antrean sinkronisasi otomatis saat perangkat kembali online.
- **Berbagi Laporan Instan ke WhatsApp & Telegram**
  - Laporan tutup shift dapat dibagikan ke **WhatsApp** dengan **4 foto terpisah** agar jelas dan mudah diperiksa.
  - Admin/Manager dapat membagikan bukti foto absensi **Open Shift** dan **Close Shift** karyawan langsung ke WhatsApp maupun Telegram.
- **Pindai Dokumen Cepat (OCR KTP/KK)**
  Mempercepat pencatatan data penerima pada modul **Barang Subsidi** tanpa mengetik seluruh data secara manual.
- **Penerimaan Barang & Cetak Struk Praktis**
  Dilengkapi pencatatan penerimaan barang gudang, struk transaksi digital yang siap cetak/bagikan, serta tampilan tabel dan tombol yang ramah layar sentuh.
- **Tampilan Bersih, Fokus, & Mudah Dipelajari**
  Antarmuka ringkas dalam Bahasa Indonesia dengan alur kerja yang disesuaikan dengan rutinitas harian staf koperasi.

---

## 📦 Ringkasan Modul

| Modul | Fungsi Utama |
| :--- | :--- |
| **Dashboard** | Ringkasan operasional harian, stok, keuangan, dan aktivitas terbaru |
| **POS (Kasir)** | Transaksi cepat, keranjang otomatis mengikuti harga terbaru, cetak/bagikan struk |
| **Simpan Pinjam** | Pengelolaan anggota, pinjaman, angsuran, dan riwayat keuangan anggota |
| **Barang Subsidi** | Penyaluran subsidi dengan dukungan pemindaian dokumen OCR KTP/KK |
| **Gudang (FEFO)** | Monitoring stok, tanggal kedaluwarsa, barang masuk, dan ubah harga barang (Admin/Manager) |
| **Absensi & Portal Login** | Login berbasis peran, verifikasi wajah, foto GPS watermark, serta fitur Edit Lokasi |
| **Keuangan & Shift** | Buku kas Retail/Simpin/Subsidi, Open Shift & Close Shift, serta berbagi foto ke WA |
| **Sarpras** | Pencatatan dan pemeliharaan sarana & prasarana koperasi |
| **Kendaraan** | Pengelolaan kondisi, log penggunaan, dan operasional kendaraan |
| **Laporan & Cloud Sync** | Ekspor otomatis/manual PDF & Excel, analisis AI, serta sinkronisasi Google Drive/Sheets |

---

## 📘 Dokumentasi Aturan & Alur Pengguna

Seluruh aturan peran, alur harian 5 langkah, SOP rinci langkah demi langkah, kebijakan 1 akun 1 perangkat, serta riwayat pembaruan terbaru tersusun rapi di:

- **[SOP_RINCIAN_ALUR_PENTING.md](./SOP_RINCIAN_ALUR_PENTING.md)** — Rincian langkah demi langkah alur penting (ubah harga barang, edit lokasi GPS, login/shift termasuk Driver, akun terkunci, POS/subsidi/gudang, berbagi WA/Telegram, laporan otomatis, & solusi cepat kendala).
- **[PANDUAN_ATURAN_DAN_ALUR.md](./PANDUAN_ATURAN_DAN_ALUR.md)** — Ringkasan aturan peran, keamanan sesi, dan riwayat pembaruan aplikasi.

---

## 🔄 Pembaruan Terbaru

- **Akses Penuh Shift untuk Driver:** Driver kini ikut absensi, **Login Open Shift**, dan **Close Shift**.

- **Panduan Harian (Mode Mudah), Serah Terima Shift & Deteksi Anomali Admin** di Dashboard.
- **Tombol "Minta Admin Keluarkan Akun"** di layar login terkunci, **Auto-Logout Idle** (45 menit non-Admin / pengingat 2 jam pemegang shift / pembersihan sesi >12 jam), **Peringatan Absen Ganda**, dan **Peringatan Lupa Close Shift**.
- **Perbaikan Anti-Bentrok 30 Hari** untuk penggunaan bersamaan & bergantian (stok/harga terpisah atomik, shift aktif tidak tertimpa, sesi dilepas saat Absen Pulang, dan perlindungan multi-tab).
- **Perluasan Kapasitas Riwayat Langsung** hingga 3.000 transaksi, 1.500 absensi, 1.500 log login, 2.000 mutasi stok/subsidi/kas/kendaraan, dan 3.000 audit log.
- **Ubah Harga Barang khusus Admin/Manager** dengan hitung margin otomatis & sinkronisasi POS langsung.
- **Edit Lokasi Geolocation Watermark** pada kamera live maupun unggah foto galeri untuk semua posisi.

---

*Dikembangkan untuk mendukung digitalisasi dan transparansi operasional Koperasi Desa Merah Putih (KDKMP) Desa Gintangan, Banyuwangi.*

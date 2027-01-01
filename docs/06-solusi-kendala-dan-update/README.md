# 06 · Solusi Kendala di Lapangan & Riwayat Pembaruan

---

## A. Tabel Solusi Cepat Kendala di Lapangan

| Kendala yang Muncul | Penyebab Umum | Solusi Langsung |
| :--- | :--- | :--- |
| Muncul *Akun sedang aktif di perangkat lain* | Lupa logout di HP/PC sebelumnya | Tekan **`Minta Admin Keluarkan Akun`** → tunggu Admin menyetujui |
| Opsi *Open Shift saat Login* tidak bisa dicentang | Shift sebelumnya masih terbuka | Tetap login tanpa buka shift baru, lalu selesaikan **Close Shift** shift lama |
| Tombol *Keluar Akun* memunculkan peringatan | Shift Anda masih aktif | Klik **`Tutup Shift Sekarang`** dan selesaikan form Close Shift |
| Muncul peringatan *Sudah Absen hari ini* | Salah tekan dua kali / sinyal lambat | Tidak perlu absen ulang jika catatan sebelumnya sudah tersimpan |
| Lokasi GPS di watermark meleset / tidak terbaca | Sinyal GPS di dalam ruangan lemah | Klik **`Edit Lokasi`** → ubah manual / **`Preset Gintangan`** → **`Terapkan ke Watermark`** |
| Harga di keranjang POS berbeda dengan harga baru | Baru saja diubah Admin/Manager | Harga otomatis diperbarui; pastikan perangkat online lalu periksa keranjang kembali |
| Tidak menemukan tombol **`Ubah Harga`** | Login bukan sebagai Admin/Manager | Minta **Manager (Admin)** login untuk mengubah harga barang |
| Data belum terlihat di Spreadsheet saat sinyal mati | Perangkat sedang offline | Data aman di antrean lokal dan otomatis terkirim saat kembali online |

---

## B. Riwayat Pembaruan Terbaru

### Terbaru · Import Data Lama (Excel/CSV & Gambar) Khusus Admin/Manager + Simulasi Massal
- **Wizard 3 Langkah Import Data Lama:** Khusus **Admin / Manager** (tersembunyi & terlindungi di tampilan maupun server) untuk mengunggah file **Excel/CSV** berantakan maupun **1–5 foto** buku/catatan/tabel lama, otomatis dirapikan oleh **AI di server** atau **mode lokal tanpa AI** untuk seluruh **13 kategori** aplikasi, lalu disinkronkan ke aplikasi, **Google Spreadsheet**, dan arsip file asli di **Google Drive** (`arsip/import-lama/`).
- **Hardening Hasil Simulasi 100 Jenis Excel & 1.000 Data Gambar:** Perbaikan parsing angka/tanggal Indonesia (`2.5jt`, `(50.000)`, `Rp 12.500 /pcs`, `12-Des-25`, penolakan tanggal mustahil `31/02/2026`), urutan deteksi kategori otomatis (`Absensi`, `Karyawan`, `Subsidi`, `Buku Kas`), dukungan alias kolom singkat (`Nm Brg`, `Inventaris`, `Warga/Tabung`), pemindaian judul tabel hingga 20 baris & 80 kolom, penolakan file Excel rusak, batas ukuran aman **12 MB/file**, serta deteksi **duplikat di dalam satu file maupun satu kumpulan foto**.
- **Perluasan Kapasitas Arsip Lokal:** Batas simpan impor ditingkatkan (POS **5.000**, Shift **2.000**, Subsidi/Kas/Absensi/Mutasi/Log Kendaraan **3.000**) lengkap dengan peringatan otomatis jika batas lokal tercapai.

### Sebelumnya · Simulasi Menyeluruh, Sinkronisasi STB/Faktur & Perlindungan Timeout
- **Dokumen Terima Barang (STB/Faktur) ke Cloud:** Pengiriman otomatis ke sheet baru **`Terima_Barang_STB`** dan folder Google Drive **`terima_barang/`** lengkap dengan pemulihan saat tarik data dari Sheets.
- **Pemulihan Mutasi Gudang & Akurasi KPI:** Tarik data dari Sheets kini turut memulihkan riwayat mutasi **`Gudang`**, serta perbaikan kolom referensi KPI **Permintaan Admin** pada **`Ringkasan_Eksekutif`**.
- **Anti-Timeout & Pesan Jelas:** Pengiriman Cloud Sync otomatis memecah antrean foto dan batch teks kecil dengan melewati hitung ulang ringkasan di batch tengah (`skipSummaryRefresh`), ditambah batas waktu lebih longgar dan pesan bahasa Indonesia jika koneksi/OCR melebihi batas waktu.
- **Ketahanan Data Lama:** Pencocokan nama karyawan pada absensi dan log login aman terhadap data kosong/lama agar tidak memicu error saat sinkronisasi.

### Optimasi Skala 1 Tahun & Pembersihan Riwayat/Cache
- Validasi simulasi penuh **365 hari** (semua posisi termasuk **Driver** & karyawan gaptek, aplikasi + Spreadsheet + Google Drive) dengan hasil 0 salah jalur, 0 error rumus, dan 0 foto tanpa keterangan.
- Optimasi skrip **`Code.gs v9.0`**: penyimpanan permanen `PropertiesService` dibatasi hanya **11 folder utama** (mencegah batas 500 KB di pemakaian 1 tahun+), serta pemformatan ulang Spreadsheet dilakukan **1x per sheet per sinkronisasi** untuk mencegah lambat/timeout.
- Penyelarasan batas riwayat saat **force logout / tutup shift paksa** di server menjadi **600 shift** dan **3.000 audit**.
- Pembersihan riwayat operasional, cache browser, sesi aktif, dan antrean offline (`cleanLaunchV2`) dengan seluruh fitur terbaru & data utama tetap utuh.

### Penataan Spreadsheet & Google Drive v9.0
- Skrip **`Code.gs v9.0`** memperbarui penataan Google Spreadsheet dengan **variasi warna per bidang**, **pewarnaan status otomatis** (Hijau/Biru/Kuning/Merah), **catatan keterangan pada judul kolom**, sheet baru **`Panduan_Sheet_dan_Drive`**, serta rumus KPI dinamis di **`Ringkasan_Eksekutif`** (termasuk perbaikan akurasi kolom Subsidi & Simpan Pinjam).
- Penambahan kolom operasional terbaru: **Jenis_Penutupan** & **Nama_Shift** (`Open_Shift`, `Tutup_Shift`), **Status_Selisih** & **Keterangan_Foto**, **Margin_Rp** / **Margin_Persen** / **Status_Stok** (`Stok_Barang_Gudang`), dan **Label_Aksi** (`Request_Admin`).
- Penataan **Google Drive** menambahkan **deskripsi folder utama**, **metadata keterangan otomatis pada setiap foto** (kategori, petugas, waktu WIB, shift, ID, keterangan, lokasi), serta penamaan folder/file shift yang mencantumkan **`OPEN`/`CLOSE` + Nama Shift + Petugas**.

### Pemisahan Serah Terima Shift Pagi (Manual) & Close Shift 17:00 WIB
- **Close Shift lengkap (dengan upload foto & berbagi 4 foto WA terpisah)** kini **khusus** untuk shift yang pulang jam **17:00 WIB** (`Shift Siang`, `Shift Siang 8J`, `Shift Full`).
- **Shift Pagi** (`Shift Pagi`, `Shift Pagi 8J`) kini menggunakan **Serah Terima Shift Pagi (Manual · Tanpa Upload Foto)**: cukup mengisi uang fisik terakhir di laci, data transaksi tunai, QRIS, transfer bank, dan catatan untuk shift berikutnya di hari yang sama.
- Data serah terima Shift Pagi otomatis tersinkron ke **Dashboard (Ringkasan Serah Terima Shift)**, **bagian atas formulir Close Shift Shift Siang**, dan **Riwayat Close Shift** tanpa memicu popup 4 foto WA maupun laporan foto Telegram.

### Pengelompokan Dokumentasi per Bidang di GitHub
- Seluruh benefit, aturan, hak akses, SOP langkah demi langkah, dan solusi kendala dirapikan ke folder **`docs/`** bernomor **`01`–`06`** sesuai bidang aplikasi & operasional.

### Akses Penuh Shift untuk Driver
- Posisi **Driver** kini ikut melakukan absensi penuh termasuk **Login Open Shift** dan **Close Shift**.

### Penguatan Operasional 30 Hari & Ramah Pengguna Baru
- Penambahan **Panduan Harian (Mode Mudah)**, **Ringkasan Serah Terima Shift**, dan **Peringatan Anomali Otomatis** di Dashboard.
- Penambahan tombol **`Minta Admin Keluarkan Akun`** di layar login terkunci, **Auto-Logout Idle** (45 menit non-Admin / pengingat 2 jam pemegang shift / pembersihan sesi server >12 jam), peringatan absen ganda, peringatan lupa Close Shift, dan dialog **`Tutup Shift Sekarang`**.
- Perluasan kapasitas riwayat langsung (hingga **3.000 transaksi**, **1.500 absensi**, **1.500 log login**, **2.000 stok/subsidi/kas/kendaraan**, **600 shift/penerimaan**, **3.000 audit**).
- Perbaikan anti-bentrok untuk pemakaian bersamaan & bergantian (stok & harga terpisah atomik, shift aktif tidak tertimpa tanpa izin Admin, sesi dilepas saat Absen Pulang, dan perlindungan multi-tab).

### Ubah Harga Barang & Edit Lokasi Geolocation Watermark
- Fitur ubah **Harga Beli / Harga Jual** khusus Admin/Manager dengan perhitungan margin otomatis, peringatan margin minus, log audit, dan sinkronisasi langsung ke keranjang POS semua perangkat.
- Fitur **`Edit Lokasi`** pada watermark foto GPS baik di **Kamera Live** maupun **Upload Foto Galeri** untuk seluruh posisi (termasuk *Cari Alamat*, *Preset Gintangan*, dan *Pakai GPS Asli*).

### Kesiapan Launching
- Pembersihan data riwayat (menyisakan data primer bersih siap pakai), koneksi otomatis Google Drive & Google Spreadsheet untuk semua perangkat, laporan otomatis mingguan/bulanan/tahunan **PDF & Excel + AI**, berbagi WA **4 gambar terpisah** untuk Close Shift, serta berbagi WA/Telegram absensi khusus Admin/Manager.

---

[← 05 · Laporan, AI & Cloud Sync](../05-laporan-cloud-dan-admin/README.md) · [Kembali ke Daftar Isi Utama](../README.md)

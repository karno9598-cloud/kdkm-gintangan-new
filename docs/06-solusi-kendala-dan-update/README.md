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

### Terbaru · Pemisahan Serah Terima Shift Pagi (Manual) & Close Shift 17:00 WIB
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

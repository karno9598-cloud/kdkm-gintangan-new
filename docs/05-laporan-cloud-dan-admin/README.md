# 05 · Laporan Otomatis, AI, Cloud Sync & Monitoring Admin

Bidang ini mengatur **ekspor laporan berkala otomatis, analisis AI, sinkronisasi Google Drive & Spreadsheet, pemantauan anomali, dan kapasitas data**.

---

## A. Laporan Otomatis & Analisis AI *(Mingguan, Bulanan, Tahunan)*

1. Buka menu **Laporan**.
2. Pilih periode **Mingguan**, **Bulanan**, atau **Tahunan** untuk membuat atau mengunduh laporan secara manual.
3. **Otomatisasi Tanpa Terlewat:** Jika Admin/Manager belum melakukan ekspor manual saat periode berakhir, sistem **otomatis menjalankan ekspor** secara terjadwal dan menyimpannya ke arsip laporan.
4. Setiap laporan menyajikan data rapi dalam format **PDF** dan **Excel**, berisi:
   - Analisis penjualan POS, subsidi, dan kas.
   - Analisis absensi karyawan.
   - Kondisi sarpras, kendaraan, dan operasional pendukung.
   - **Analisis & rekomendasi solusi berbasis AI** dari data aktual.

---

## B. Sinkronisasi Otomatis Google Drive & Spreadsheet *(v9.0)*

- **Terhubung Otomatis untuk Semua Perangkat:** Seluruh pengguna otomatis terhubung ke database **Google Drive** dan **Google Spreadsheet** tanpa perlu pengaturan ulang di tiap HP/PC.
- **Penataan Spreadsheet Rapi & Berwarna:**
  - Tab dan header diberi **variasi warna sesuai bidang** (Ringkasan & Panduan, Penjualan & Kas, Program Subsidi, Simpan Pinjam, Gudang & Stok, Armada & Sarpras, SDM/Absensi/Akses, serta Arsip & Audit).
  - Tersedia sheet otomatis **`Panduan_Sheet_dan_Drive`** berisi penjelasan tiap sheet, struktur folder Drive, pola nama file, serta legenda warna status (**Hijau** = aman/selesai/Close Shift 17:00, **Biru** = Serah Terima Shift Pagi manual, **Kuning** = menunggu/stok menipis, **Merah** = selisih kas/margin minus/habis/ditolak).
  - Dilengkapi **catatan keterangan (hover note)** di judul kolom penting, rumus KPI dinamis di **`Ringkasan_Eksekutif`** (termasuk hitungan **Serah Terima Shift Pagi**, **Close Shift 17:00 WIB**, **Stok Menipis/Habis**, dan **Permintaan Admin Menunggu**), serta kolom **Margin_Rp**, **Margin_Persen**, **Status_Stok**, **Jenis_Penutupan**, **Nama_Shift**, dan **Label_Aksi**.
- **Identifikasi Foto Mudah di Google Drive:**
  - Setiap folder utama memiliki **deskripsi bahasa Indonesia**, dan setiap foto yang diunggah diberi **keterangan metadata otomatis** (Kategori, Petugas/Sumber, ID, Waktu WIB, Shift, Ringkasan, Lokasi/Alamat) agar mudah dicari dan dikenali langsung di Info/Detail Google Drive.
  - Folder & nama file shift menyertakan label **`OPEN` / `CLOSE`**, **Nama Shift**, dan **Nama Petugas** (sedangkan Serah Terima Shift Pagi dicatat manual tanpa upload foto).
- **Tahan Gangguan Sinyal:** Saat internet terputus, perubahan tetap aman tersimpan di antrean lokal dan otomatis dikirim begitu koneksi pulih atau aplikasi kembali dibuka.
- **Pengaturan Admin:** Hanya **Admin/Manager** yang dapat membuka panel **Cloud Sync** untuk menyalin skrip **`Code.gs v9.0`**, memperbarui koneksi, atau memantau antrean pending.

---

## C. Pemantauan Anomali & Ringkasan Serah Terima (Dashboard)

Khusus **Admin / Manager**, Dashboard menampilkan:
- **Peringatan Anomali Otomatis:**
  - Shift terbuka terlalu lama (**`>= 10 jam`**).
  - Selisih kas besar pada tutup shift terakhir (**`>= Rp 10.000`**).
  - Permintaan **`Keluarkan Akun`** dari karyawan yang menunggu tindakan Admin.
  - Karyawan belum **Absen Pulang** lebih dari **10 jam** sejak Absen Masuk.
- **Ringkasan Serah Terima Shift:** Menampilkan kas fisik & selisih terakhir, catatan penting sebelumnya, dan barang dengan stok menipis (`stok <= batas minimum`).
- **Monitoring Sesi & Aktivitas Live:** Menampilkan perangkat online, audit log seluruh aksi user, dan kontrol prioritas **`Force Logout Akun`** / **`Tutup Shift Paksa`**.

---

## D. Kapasitas Penyimpanan Riwayat Langsung

Untuk mendukung operasional penuh multi-karyawan dalam satu bulan atau lebih tanpa memotong data awal bulan:

| Jenis Data | Batas Riwayat Langsung di Aplikasi | Arsip Permanen |
| :--- | :---: | :---: |
| **Transaksi POS** | **3.000** catatan | Google Spreadsheet |
| **Log Audit** | **3.000** catatan | Google Spreadsheet |
| **Mutasi Stok / Subsidi / Kas / Kendaraan** | **2.000** catatan | Google Spreadsheet |
| **Absensi & Log Login** | **1.500** catatan | Google Spreadsheet |
| **Tutup Shift & Penerimaan Barang** | **600** catatan | Google Spreadsheet |

---

[← 04 · Simpin, Sarpras & Kendaraan](../04-simpin-sarpras-dan-kendaraan/README.md) · [Daftar Isi](../README.md) · [Lanjut ke 06 · Solusi Kendala & Riwayat Update →](../06-solusi-kendala-dan-update/README.md)

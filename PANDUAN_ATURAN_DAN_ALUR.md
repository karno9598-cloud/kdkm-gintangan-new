# Panduan Aturan & Alur Operasional Pengguna
**KDKMP Desa Gintangan, Blimbingsari — Banyuwangi**

Dokumen ini merangkum seluruh **aturan main**, **hak akses per peran**, **alur harian pengguna**, serta **pembaruan terbaru** agar operasional koperasi berjalan tertib, efisien, aman, dan tanpa tumpang tindih — baik untuk penggunaan **bersamaan** maupun **bergantian (rotasi shift)** di **Android, iOS, dan Windows PC/Laptop**.

> Untuk panduan langkah demi langkah setiap alur penting (misal tata cara mengubah harga barang, edit lokasi watermark GPS, penanganan akun terkunci, Close Shift 4 foto WA, laporan otomatis, dan solusi kendala lapangan), baca **[SOP_RINCIAN_ALUR_PENTING.md](./SOP_RINCIAN_ALUR_PENTING.md)**.

---

## 1. Peran & Hak Akses Pengguna

| Peran | Akses Menu Utama | Buka Shift saat Login | Ubah Harga & Akses Admin |
| :--- | :--- | :---: | :---: |
| **Manager (Admin)** | Semua menu & submenu, log absensi/login portal, jadwal karyawan, aktivitas user, Cloud Sync, ekspor & arsip | Ya | **Ya (Penuh)** — perlu verifikasi username & password Admin |
| **Assistant Manager** | Dashboard, POS, Subsidi, Open/Close Shift, Simpan Pinjam, Gudang (FEFO), Sarpras, Kendaraan, Buku Kas, Laporan, Jadwal Shift | Ya | Tidak |
| **Pramuniaga** | Dashboard, Open/Close Shift, POS, Subsidi, Gudang (FEFO), Jadwal Shift & Request Admin | Ya | Tidak |
| **Kasir** | Dashboard, Open/Close Shift, POS, Subsidi, Jadwal Shift & Request Admin | Ya | Tidak |
| **Driver** | Dashboard, Open/Close Shift, Gudang (FEFO), Sarpras, Kendaraan & BBM, Jadwal Shift & Request Admin | Ya | Tidak |
| **Pengawas** | Melihat hampir seluruh modul operasional & laporan dalam mode **baca saja (Read-Only)** | Tidak | Tidak |

---

## 2. Alur Harian 5 Langkah (Panduan Mudah)

Tersedia panel **Panduan Harian (Mode Mudah)** langsung di Dashboard agar seluruh karyawan (termasuk yang baru menggunakan aplikasi) mengikuti urutan yang benar:

1. **Absen Masuk (Portal Login)**
   - Pilih nama, jabatan, dan shift kerja.
   - Ambil foto selfie lewat **Kamera Live** atau unggah dari **Galeri**.
   - Jika foto wajah sudah terdaftar, sistem melakukan **verifikasi scan wajah**.
   - Lokasi GPS, waktu WIB, dan peta kecil tampil otomatis di watermark foto. Tersedia tombol **Edit Lokasi** apabila koordinat atau alamat pada watermark perlu disesuaikan (tanpa mengubah jam foto asli maupun membatalkan status scan wajah).
2. **Buka Shift (Open Shift)**
   - Tersedia untuk seluruh posisi operasional: **Manager, Assistant Manager, Pramuniaga, Kasir, dan Driver**.
   - Catat **Modal Awal Kas Laci** dan **Catatan Penting Open Shift**.
   - **Aturan Anti-Tumpang Tindih:** Jika masih ada shift sebelumnya yang belum ditutup, sistem otomatis mengunci opsi *Open Shift* agar data kas shift sebelumnya tidak tertimpa.
3. **Menjalankan Tugas Harian**
   - **POS (Kasir):** Transaksi penjualan tunai/QRIS/transfer, cetak/bagikan struk. Keranjang otomatis mengikuti harga terbaru dari Admin/Manager.
   - **Subsidi:** Catat penyaluran barang bersubsidi dengan bantuan **OCR KTP/KK**.
   - **Gudang (FEFO):** Catat barang masuk, keluar, rusak, penerimaan barang (STB/Faktur), dan opname.
   - **Simpan Pinjam / Sarpras / Kendaraan:** Sesuai hak akses masing-masing posisi.
4. **Tutup Shift (Close Shift)**
   - Wajib diselesaikan sebelum keluar akun bagi pemegang shift.
   - Isi rincian kas fisik, struk, QRIS, omset, transfer, sisa token listrik, serta 4 foto bukti terpisah (untuk dibagikan ke **WhatsApp** sebagai **4 gambar terpisah**, bukan digabung menjadi 1 gambar).
   - **Pengingat Ramah:** Jika karyawan menekan tombol keluar saat shift masih terbuka, muncul dialog dengan tombol **Tutup Shift Sekarang**.
5. **Absen Pulang (Portal Login)**
   - Setelah shift ditutup, buka mode **Absen Pulang**, ambil foto GPS watermark, dan simpan.
   - Sistem otomatis menampilkan struk kehadiran dan **melepas sesi perangkat di server** agar akun tidak terkunci keesokan harinya.

---

## 3. Aturan Keamanan Akun & Sesi Perangkat

1. **Satu Akun = Satu Perangkat Aktif**
   - Satu akun karyawan tidak bisa login di dua perangkat (HP/PC) berbeda secara bersamaan.
   - Jika mencoba login saat sesi masih aktif di perangkat lain, sistem menampilkan pesan perangkat aktif beserta jam login.
2. **Tombol "Minta Admin Keluarkan Akun" (Untuk Karyawan)**
   - Pada layar login yang terkunci, karyawan cukup menekan **Minta Admin Keluarkan Akun**.
   - Permintaan otomatis masuk ke panel **Request Admin** & **Peringatan Anomali** milik Manager/Admin (dilengkapi pencegahan spam dan duplikat).
   - Begitu Admin menyetujui permintaan tersebut, sesi lama otomatis langsung dilepas.
3. **Hak Prioritas Admin / Manager**
   - Admin/Manager dapat melakukan **Ambil Alih Sesi**, **Force Logout Akun**, atau **Tutup Shift Paksa** kapan saja untuk menjaga kelancaran rotasi shift.
4. **Pelepasan Sesi Otomatis (Auto-Logout)**
   - **Non-Admin tanpa shift aktif:** otomatis keluar setelah **45 menit** tidak ada aktivitas.
   - **Pemegang shift aktif:** mendapat pengingat halus setelah **2 jam** tidak ada aktivitas (shift tidak ditutup sepihak agar catatan kas tetap aman).
   - **Pembersihan sesi menggantung di server:** sesi yang tidak aktif lebih dari **12 jam** otomatis dibersihkan agar tidak mengunci login di hari kerja berikutnya.
5. **Perlindungan Multi-Tab pada Satu Perangkat**
   - Tab lama di browser yang sama tidak dapat menimpa atau mengeluarkan sesi login terbaru ketika pengguna berganti shift atau memuat ulang halaman.

---

## 4. Aturan Absensi, Harga Barang & Berbagi Laporan

### Absensi & Pencegahan Duplikat
- **Peringatan Absen Ganda:** Jika karyawan mencoba mencatat jenis absen yang sama dua kali di hari yang sama (WIB), sistem menampilkan waktu catatan sebelumnya dan meminta centang konfirmasi sebelum menyimpan ulang.
- **Peringatan Lupa Close Shift:** Jika pemegang shift langsung memilih **Absen Pulang** di portal sebelum menutup shift, muncul peringatan tegas dengan centang konfirmasi agar tidak ada kas menggantung.
- **Berbagi Foto Absensi ke WA & Telegram:** Fitur berbagi bukti foto absensi **Open Shift** dan **Close Shift** ke WhatsApp maupun Telegram hanya dapat dijalankan oleh **Admin/Manager**.

### Perubahan Harga Barang
- Hanya **Admin/Manager terverifikasi** yang dapat mengubah **Harga Beli** dan **Harga Jual** barang (melalui menu **Gudang** atau pintas **Ubah Harga** di **POS**).
- Dilengkapi tampilan harga lama, selisih perubahan, **perhitungan margin otomatis**, peringatan jika **margin minus**, serta catatan/alasan.
- **Sinkronisasi Anti-Bentrok:** Perubahan harga hanya memperbarui kolom harga (tidak pernah menimpa perubahan stok dari transaksi Kasir yang berjalan bersamaan), tercatat di log audit, dan langsung berlaku di keranjang POS semua perangkat.

### Stok & Sinkronisasi Cloud
- Mutasi stok gudang (Masuk/Keluar/Rusak) menerapkan penambahan/pengurangan atomik sehingga penjualan Kasir bersamaan tidak pernah tertimpa.
- **Database Cloud Otomatis:** Seluruh perangkat terhubung otomatis ke **Google Drive** dan **Google Spreadsheet**. Saat sinyal terputus, perubahan masuk antrean lokal dan otomatis dikirim kembali saat online.
- **Kapasitas Riwayat Langsung Diperluas:** Sistem menyimpan hingga **3.000 transaksi**, **1.500 absensi**, **1.500 log login**, **2.000 catatan stok/subsidi/kas/kendaraan**, **600 tutup shift/penerimaan barang**, dan **3.000 audit log** (arsip jangka panjang tetap tersimpan di Google Sheets).

---

## 5. Peringatan Anomali Otomatis (Khusus Admin / Manager)

Dashboard Admin/Manager otomatis menampilkan peringatan apabila terdeteksi:
- **Shift terbuka terlalu lama** (`>= 10 jam`).
- **Selisih kas besar** pada tutup shift terakhir (`>= Rp 10.000`).
- **Permintaan keluarkan akun** dari karyawan yang menunggu persetujuan.
- **Absen pulang terlewat** (`>= 10 jam` sejak Absen Masuk tanpa tercatat Pulang).

---

## 6. Laporan Otomatis & Analisis AI

- Sistem mendukung **ekspor laporan mingguan, bulanan, dan tahunan** ke format **PDF** dan **Excel**.
- Jika Admin/Manager belum melakukan ekspor manual saat periode berakhir, sistem **otomatis menjalankan ekspor** secara terjadwal.
- Laporan mencakup ringkasan & analisis **penjualan, absensi karyawan, sarpras, kendaraan**, serta **rekomendasi solusi berbasis AI** dari data operasional yang tersedia.

---

## 7. Riwayat Pembaruan Terbaru

- **Akses Penuh Shift untuk Driver:** Posisi **Driver** kini ikut melakukan absensi penuh termasuk **Login Open Shift** dan **Close Shift** (termasuk pengingat lupa tutup shift dan tombol cepat di Dashboard).
- **Pembaruan Panduan & Aturan Operasional:** Dokumentasi lengkap aturan peran, alur harian, keamanan sesi, serta panduan gangguan siap disinkronkan ke GitHub.
- **Penguatan Operasional 30 Hari & Ramah Pengguna Baru:**
  - Penambahan **Panduan Harian (Mode Mudah)**, **Ringkasan Serah Terima Shift**, dan **Peringatan Anomali Otomatis** di Dashboard.
  - Penambahan tombol **Minta Admin Keluarkan Akun** di layar login terkunci, auto-logout idle (45 menit / pengingat 2 jam / bersihkan server >12 jam), peringatan absen ganda, peringatan lupa Close Shift, serta dialog ramah saat keluar akun.
  - Perluasan kapasitas riwayat langsung agar aman untuk operasional bulanan seluruh staf.
  - Perbaikan anti-bentrok untuk penggunaan bersamaan & rotasi shift: stok tidak tertimpa saat ubah harga/stok serentak, shift aktif tidak tertimpa tanpa izin Admin, sesi dilepas otomatis saat Absen Pulang, dan tab lama tidak lagi menghapus sesi baru.
- **Ubah Harga Barang & Edit Lokasi Geolocation:**
  - Fitur ubah Harga Beli/Jual khusus Admin/Manager dengan hitung margin otomatis dan sinkronisasi POS langsung.
  - Fitur **Edit Lokasi** pada watermark GPS foto baik di **Kamera Live** maupun **Upload Galeri** untuk seluruh posisi (termasuk *Cari Alamat*, *Preset Gintangan*, dan *Pakai GPS Asli*).
- **Kesiapan Launching:**
  - Pembersihan data riwayat (menyisakan data primer siap pakai), koneksi otomatis Google Drive & Spreadsheet untuk semua perangkat, laporan otomatis PDF/Excel + AI, berbagi WA 4 gambar terpisah untuk Close Shift, serta berbagi WA/Telegram absensi khusus Admin/Manager.

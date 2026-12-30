# SOP Rincian Alur Penting Operasional
**KDKMP Desa Gintangan, Blimbingsari — Banyuwangi**

Panduan langkah demi langkah (SOP praktis) untuk menjalankan seluruh alur penting di aplikasi KDKMP Desa Gintangan dengan jelas, cepat, aman, dan tanpa salah langkah — dapat digunakan oleh **Admin/Manager, Assistant Manager, Pramuniaga, Kasir, Driver, dan Pengawas** di **Android, iOS, maupun Windows PC/Laptop**.

---

## 1. Tata Cara Mengubah Harga Barang *(Khusus Admin / Manager)*

> **Siapa yang bisa?** Hanya akun **Manager (Admin)** yang sudah login dan terverifikasi. Akun non-Admin dapat melihat harga tetapi tidak dapat mengubahnya (dilindungi juga di sisi server).

### Langkah-langkah:
1. **Login sebagai Manager (Admin)** menggunakan username & password Admin.
2. Buka menu **Gudang** — atau dari menu **POS** klik tombol pintas **`Ubah Harga`**.
3. Pada tabel **Stok & Barang**, cari barang yang ingin diubah lalu klik tombol **`Ubah Harga`** di baris barang tersebut.
4. Pada jendela **`Ubah Harga Barang (Admin / Manager)`**:
   - Isi **`Harga Beli (Rp) *`** baru (jika berubah).
   - Isi **`Harga Jual (Rp) *`** baru.
   - Periksa tampilan otomatis **harga sebelumnya**, **selisih perubahan**, dan **perhitungan margin** secara langsung.
   - Jika muncul **peringatan margin minus** (harga jual lebih rendah dari harga beli), periksa kembali angka sebelum menyimpan.
   - Isi kolom **catatan/alasan perubahan** (opsional tetapi sangat disarankan untuk jejak audit, misal: *"Penyesuaian harga pemasok baru"*).
5. Klik **Simpan Harga**.

### Dampak Otomatis:
- Perubahan langsung tercatat di **Log Audit** (`Ubah Harga Barang`).
- Harga di **keranjang POS semua perangkat** otomatis terbarui secara real-time.
- Stok barang **tidak pernah tertimpa** meskipun Kasir sedang melakukan penjualan di detik yang sama.
- Data otomatis masuk antrean sinkronisasi ke **Google Spreadsheet**.

---

## 2. Tata Cara Login, Absen Masuk & Scan Wajah *(Semua Posisi termasuk Driver)*

1. Buka aplikasi **KDKMP Desa Gintangan** (browser atau ikon aplikasi PWA di layar utama).
2. Pilih mode **`Absen Masuk`**.
3. Pilih **Nama**, **Jabatan** (`Manager`, `Assistant Manager`, `Pramuniaga`, `Kasir`, atau `Driver`), dan **Shift Kerja**.
   - Jika memilih **Manager**, masukkan **username & password Admin**.
4. Ambil foto selfie:
   - Tekan **`Buka Kamera Live`** untuk memotret langsung, **atau**
   - Tekan **`Galeri`** untuk mengunggah foto dari perangkat.
5. Jika foto wajah karyawan sudah terdaftar di sistem, tunggu proses **verifikasi scan wajah** selesai sampai berstatus terverifikasi.
6. *(Opsional)* Centang **`Sekaligus Open Shift saat Login`** jika Anda memulai shift dan **belum ada shift lain yang masih terbuka**.
   - Jika muncul kotak kuning **"Shift saat ini masih terbuka"**, Anda tetap bisa langsung login tanpa menimpa kas shift sebelumnya.
7. *(Khusus jika muncul peringatan kuning absen ganda)* Artinya nama Anda sudah tercatat absen di hari yang sama. Jika tidak perlu mengulang, batalkan; jika memang perlu mencatat ulang, centang konfirmasi terlebih dahulu.
8. Klik tombol **Masuk / Simpan** dan tunggu hingga halaman Dashboard terbuka.

---

## 3. Tata Cara Edit Lokasi Geolocation Watermark Foto GPS

> **Tersedia di:** Portal Login (Masuk, Pulang, Izin/Sakit), Open Shift, Close Shift, Sarpras, Kendaraan, dan seluruh kamera GPS aplikasi — **baik pada Kamera Live maupun setelah Upload Foto dari Galeri**.

### Langkah-langkah:
1. Pada kotak kamera GPS, klik tombol **`Edit Lokasi`**:
   - Bisa dilakukan **sebelum memotret** (di bilah status GPS kamera live), **atau**
   - **Setelah memotret / memilih foto dari Galeri** (tombol **`Edit Lokasi`** di bawah pratinjau foto).
2. Pada panel **`Edit Lokasi Geolocation Watermark`**, ubah sesuai kebutuhan:
   - **Wilayah / Kecamatan & Kota**
   - **Negara**
   - **Alamat lengkap**
   - **Koordinat Latitude & Longitude**
3. Gunakan tombol bantu cepat bila diperlukan:
   - **`Cari Alamat`** — mengisi alamat otomatis dari koordinat Lat/Long.
   - **`Preset Gintangan`** — mengisi cepat lokasi standar KDKMP Desa Gintangan.
   - **`Pakai GPS Asli`** — mengembalikan ke pembacaan GPS perangkat sebenarnya.
4. Klik **`Terapkan ke Watermark`**.

### Hal Penting:
- Jam asli pengambilan foto **tetap dipertahankan** dan tidak berubah saat lokasi diperbarui.
- Jika foto sebelumnya sudah lolos **verifikasi scan wajah**, status terverifikasi **tidak akan hilang** saat mengedit lokasi watermark.
- Setelah foto diedit manual, pembaruan GPS otomatis di latar belakang tidak akan menimpa lokasi pilihan Anda sampai menekan **`Pakai GPS Asli`**.

---

## 4. Tata Cara Open Shift & Close Shift *(Semua Posisi termasuk Driver)*

### A. Open Shift (Membuka Shift)
1. Dapat dilakukan **saat login** atau melalui menu **`Open Shift`** di Dashboard.
2. Pastikan tidak ada shift lain yang masih terbuka. Jika masih ada, selesaikan Close Shift shift lama terlebih dahulu (atau minta Admin menutup paksa bila darurat).
3. Masukkan **Modal Awal Kas Laci (Rp)** dan **Catatan Penting Open Shift** (misal kondisi laci, kembalian, barang pesanan datang).
4. Ambil foto selfie GPS (bisa gunakan **`Edit Lokasi`** bila perlu).
5. Simpan — status shift langsung aktif dan tampil di Dashboard semua perangkat.

### B. Close Shift (Menutup Shift & Berbagi 4 Foto WA)
1. Sebelum pulang atau ganti shift, buka menu **`Close Shift`** (jika menekan keluar akun saat shift masih terbuka, akan muncul dialog dengan tombol **`Tutup Shift Sekarang`**).
2. Lengkapi data penutupan:
   - **Uang fisik di laci**, **nilai struk close shift**, **total kas**, **total QRIS**, **total omset**, **nominal transfer**, dan **sisa token listrik**.
   - **Catatan Penting / Alasan selisih** (jika ada selisih kas atau kendala operasional).
3. Lengkapi **4 foto bukti wajib** (selfie close shift, foto struk, foto token listrik, foto CCTV / bukti transfer sesuai form).
4. Simpan tutup shift.
5. Untuk mengirim laporan ke grup: klik tombol **Bagikan WA** — sistem mengirim **4 gambar sendiri-sendiri (terpisah)** agar mudah dibaca dan diperiksa, **bukan digabung menjadi satu kolase gambar**.
6. Setelah Close Shift selesai, lanjutkan **Absen Pulang** di Portal Login agar sesi perangkat resmi dilepas.

---

## 5. Tata Cara Menangani Akun Terkunci, Lupa Logout & Ganti Perangkat

> Aturan sistem: **1 akun hanya boleh aktif di 1 perangkat pada waktu bersamaan.**

### Untuk Karyawan (Jika Muncul "Akun Sedang Login di Perangkat Lain")
1. Jangan panik dan jangan membuka akun karyawan lain.
2. Tekan tombol **`Minta Admin Keluarkan Akun`** langsung di bawah pesan error.
3. Tunggu beberapa saat sampai Admin/Manager menyetujui permintaan Anda (sistem menampilkan pemberitahuan bila permintaan sudah terkirim).
4. Setelah Admin mengeluarkan sesi lama, tekan login kembali dari perangkat baru Anda.

### Untuk Admin / Manager (Prioritas Manajemen)
- **Dari Request Admin / Peringatan Anomali di Dashboard:** klik **`Tindak Lanjuti`** → setujui permintaan **`Keluarkan Akun (Sesi Perangkat)`** → sesi perangkat lama otomatis langsung dilepas.
- **Secara Langsung (Monitoring Sesi Aktif):**
  - Gunakan **`Ambil Alih Sesi`** saat login Admin dari perangkat baru.
  - Gunakan **`Force Logout Akun`** untuk mengeluarkan akun karyawan dari perangkat yang lupa logout.
  - Gunakan **`Tutup Shift Paksa`** jika shift karyawan menggantung dan harus segera diganti shift berikutnya.

### Pengaman Otomatis (Auto-Logout)
- Karyawan non-Admin **tanpa shift aktif**: otomatis keluar setelah **45 menit** tidak aktif.
- Pemegang **shift aktif**: mendapat pengingat halus setelah **2 jam** tidak aktif (shift tetap aman agar kas tidak kacau).
- Sesi di server yang tidak aktif lebih dari **12 jam** otomatis dibersihkan semalaman.

---

## 6. Tata Cara Transaksi POS, Subsidi & Mutasi Gudang (FEFO)

### A. Transaksi POS (Kasir)
1. Buka menu **POS**.
2. Pilih barang ke keranjang; jika Admin mengubah harga secara live, harga di keranjang **otomatis menyesuaikan**.
3. Pilih metode pembayaran (**Tunai / QRIS / Transfer**), masukkan nominal bayar/bukti transfer bila perlu.
4. Selesaikan transaksi → cetak atau bagikan struk digital.

### B. Penyaluran Barang Subsidi (OCR KTP / KK)
1. Buka menu **Subsidi**.
2. Gunakan kamera untuk memindai **KTP** dan **KK** penerima agar data terbaca cepat (OCR).
3. Verifikasi NIK, KK, nama, barang subsidi, dan jumlah unit sebelum menyimpan.

### C. Mutasi & Penerimaan Barang Gudang (FEFO)
1. Buka menu **Gudang**.
2. Untuk kedatangan barang dari pemasok, gunakan bagian **Penerimaan Barang (STB / Faktur)** agar nomor dokumen, foto, batch, dan tanggal kedaluwarsa tercatat rapi.
3. Untuk koreksi stok harian, pilih mutasi **`Masuk`**, **`Keluar`**, **`Rusak`**, atau **`Opname`**, lalu catat jumlah, batch, dan alasan.
4. Utamakan pengeluaran barang dengan tanggal kedaluwarsa terdekat (**FEFO**).
5. Saat Kasir menjual bersamaan dengan input stok gudang, sistem menggabungkan perubahan secara **atomik** sehingga stok tidak pernah hilang atau tertimpa.

---

## 7. Tata Cara Berbagi Bukti Absensi ke WA & Telegram *(Khusus Admin / Manager)*

1. Buka menu **Absensi**.
2. Cari data absensi karyawan untuk **Open Shift** maupun **Close Shift**.
3. Klik tombol **Bagikan WA** atau **Telegram** pada catatan tersebut.
4. Periksa caption otomatis dan foto bukti yang ikut terlampir, lalu kirim ke grup/kontak tujuan.
   - *Catatan:* Tombol berbagi bukti absensi ini hanya muncul untuk akun **Admin / Manager**.

---

## 8. Tata Cara Ekspor Laporan Otomatis (Mingguan, Bulanan, Tahunan) + AI & Cloud Sync

### A. Laporan Manual & Otomatis
1. Buka menu **Laporan**.
2. Pilih periode **Mingguan**, **Bulanan**, atau **Tahunan**.
3. Klik buat/ekspor laporan untuk mendapatkan:
   - Ringkasan & analisis **penjualan, absensi karyawan, sarpras, kendaraan**, dan modul operasional lainnya.
   - **Analisis & rekomendasi solusi berbasis AI** dari data aktual.
   - File siap pakai dalam format **PDF** dan **Excel**.
4. Jika Admin/Manager **belum mengekspor secara manual** saat periode berakhir, sistem **otomatis menjalankan ekspor terjadwal** dan menyimpannya di arsip laporan.

### B. Sinkronisasi Google Drive & Google Spreadsheet
- Semua perangkat pengguna **terhubung otomatis** ke database Google Drive & Google Spreadsheet.
- Jika sinyal internet lemah atau terputus, transaksi tetap tersimpan lokal dan masuk **antrean sinkronisasi**.
- Begitu perangkat kembali online (atau layar dibuka kembali), antrean dikirim otomatis ke server dan Cloud.

---

## 9. Pemantauan Dashboard (Mode Mudah, Serah Terima & Anomali)

- **Panduan Harian (Mode Mudah):** Checklist visual 5 langkah berurutan (*1. Absen Masuk → 2. Buka Shift → 3. Tugas/Kasir → 4. Tutup Shift → 5. Absen Pulang*) dengan tanda centang otomatis agar karyawan baru tidak salah urutan.
- **Ringkasan Serah Terima Shift:** Menampilkan saldo fisik & selisih shift terakhir, catatan penting sebelumnya, dan daftar barang dengan stok menipis (`stok <= batas minimum`).
- **Peringatan Anomali Otomatis *(Admin / Manager)*:** Memunculkan peringatan langsung bila ada:
  - Shift terbuka **>= 10 jam**.
  - Selisih kas tutup shift terakhir **>= Rp 10.000**.
  - Permintaan **Keluarkan Akun** yang menunggu persetujuan.
  - Karyawan belum **Absen Pulang** lebih dari **10 jam** sejak Absen Masuk.

---

## 10. Solusi Cepat Kendala di Lapangan

| Kendala yang Muncul | Penyebab Umum | Solusi Cepat |
| :--- | :--- | :--- |
| Muncul *Akun sedang aktif di perangkat lain* | Lupa logout di HP/PC sebelumnya | Tekan **`Minta Admin Keluarkan Akun`** → Admin setujui |
| Opsi *Open Shift saat Login* tidak bisa dicentang | Shift sebelumnya masih terbuka | Login saja tanpa membuka shift baru, lalu selesaikan **Close Shift** shift lama |
| Tombol *Keluar Akun* memunculkan peringatan | Shift Anda masih aktif | Klik **`Tutup Shift Sekarang`** dan selesaikan form Close Shift |
| Muncul peringatan *Sudah Absen hari ini* | Salah tekan dua kali / sinyal lambat | Tidak perlu absen ulang jika tadi sudah berhasil tersimpan |
| Lokasi GPS di watermark kurang pas / meleset | Sinyal GPS dalam ruangan lemah | Klik **`Edit Lokasi`** → ubah manual atau klik **`Preset Gintangan`** → **`Terapkan ke Watermark`** |
| Harga di keranjang POS tidak sama dengan label baru | Baru saja diubah Admin | Sistem memperbarui otomatis; pastikan perangkat online lalu cek kembali keranjang |
| Tidak ada tombol *Ubah Harga* | Login bukan sebagai Admin / Manager | Minta **Manager (Admin)** login untuk mengubah harga barang |
| Data belum masuk ke Spreadsheet saat sinyal mati | Perangkat sedang offline | Biarkan tetap tersimpan; otomatis terkirim begitu kembali online |

---

*SOP ini diperbarui mengikuti kondisi terbaru aplikasi **KDKMP Desa Gintangan, Blimbingsari, Banyuwangi**.*

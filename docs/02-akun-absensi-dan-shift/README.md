# 02 · Akun, Absensi, GPS & Shift

Bidang ini mengatur **login portal, absensi harian, edit lokasi watermark GPS, kebijakan 1 akun 1 perangkat, Open Shift, Close Shift, serta berbagi foto absensi**.

---

## A. Tata Cara Login & Absen Masuk *(Semua Posisi termasuk Driver)*

1. Buka aplikasi lalu pilih mode **`Absen Masuk`**.
2. Pilih **Nama**, **Jabatan** (`Manager`, `Assistant Manager`, `Pramuniaga`, `Kasir`, atau `Driver`), dan **Shift Kerja**.
   - Jika memilih **Manager**, masukkan **username & password Admin**.
3. Ambil foto selfie melalui **`Buka Kamera Live`** atau unggah melalui **`Galeri`**.
4. Jika foto wajah sudah terdaftar, tunggu proses **verifikasi scan wajah** sampai berstatus terverifikasi.
5. *(Opsional)* Centang **`Sekaligus Open Shift saat Login`** bila Anda memulai shift baru dan **belum ada shift lain yang masih terbuka**.
   - Jika muncul peringatan kuning **"Shift saat ini masih terbuka"**, Anda tetap bisa login bekerja tanpa menimpa kas shift sebelumnya.
6. Bila muncul peringatan kuning **absen ganda** (nama Anda sudah tercatat absen di hari yang sama), tidak perlu absen ulang jika tadi sudah tersimpan — atau centang konfirmasi bila memang perlu mencatat ulang.
7. Klik tombol **Masuk / Simpan**.

---

## B. Tata Cara Edit Lokasi Geolocation Watermark Foto GPS

> Berlaku di **Portal Login (Masuk, Pulang, Izin/Sakit), Open Shift, Close Shift, Sarpras, Kendaraan**, dan seluruh kamera GPS — baik pada **Kamera Live** maupun **Upload Foto dari Galeri**.

1. Klik tombol **`Edit Lokasi`** pada bilah status GPS (sebelum memotret) **atau** di bawah pratinjau foto (setelah memotret / memilih dari Galeri).
2. Ubah data sesuai kebutuhan:
   - **Wilayah / Kecamatan & Kota**
   - **Negara**
   - **Alamat lengkap**
   - **Koordinat Latitude & Longitude**
3. Gunakan tombol bantu cepat:
   - **`Cari Alamat`** — mengisi alamat otomatis dari koordinat Lat/Long.
   - **`Preset Gintangan`** — mengisi lokasi standar KDKMP Desa Gintangan.
   - **`Pakai GPS Asli`** — mengembalikan ke pembacaan GPS perangkat sebenarnya.
4. Klik **`Terapkan ke Watermark`**.

**Aturan Penting:**
- Jam asli pengambilan foto **tetap dipertahankan**.
- Status **scan wajah terverifikasi tidak hilang** saat mengedit lokasi watermark.
- Lokasi manual tidak tertimpa oleh GPS otomatis latar belakang sampai Anda menekan **`Pakai GPS Asli`**.

---

## C. Aturan Keamanan Akun (1 Akun 1 Perangkat) & Auto-Logout

| Aturan | Ketentuan |
| :--- | :--- |
| **Login Ganda** | 1 akun hanya bisa aktif di **1 perangkat** pada waktu bersamaan. |
| **Minta Admin Keluarkan Akun** | Jika muncul *Akun Sedang Login di Perangkat Lain*, karyawan cukup menekan tombol **`Minta Admin Keluarkan Akun`** langsung dari layar login (terlindungi dari spam & duplikat). |
| **Persetujuan Admin** | Saat Admin menyetujui permintaan **`Keluarkan Akun (Sesi Perangkat)`**, sesi perangkat lama otomatis langsung dilepas. |
| **Prioritas Admin / Manager** | Admin dapat melakukan **`Ambil Alih Sesi`**, **`Force Logout Akun`**, atau **`Tutup Shift Paksa`** bila diperlukan. |
| **Auto-Logout Idle (Non-Admin tanpa shift)** | Otomatis keluar setelah **45 menit** tidak ada aktivitas. |
| **Pengingat Pemegang Shift Aktif** | Muncul pengingat halus setelah **2 jam** tidak aktif (shift tetap aman agar kas tidak terganggu). |
| **Pembersihan Sesi Server** | Sesi yang tidak aktif lebih dari **12 jam** otomatis dibersihkan semalaman. |
| **Perlindungan Multi-Tab** | Tab lama di browser yang sama tidak dapat menimpa atau menghapus sesi login terbaru. |

---

## D. Tata Cara Open Shift & Close Shift

### Open Shift *(Manager, Ass. Manager, Pramuniaga, Kasir, Driver)*
1. Dapat dilakukan saat **Login** atau lewat menu **`Open Shift`**.
2. Jika shift sebelumnya masih terbuka, sistem melarang penimpaan shift secara tidak sengaja (tutup shift lama dulu atau hubungi Admin).
3. Isi **Modal Awal Kas Laci (Rp)**, **Catatan Penting Open Shift**, dan ambil foto GPS watermark.

### Serah Terima Shift Pagi *(Manual · Tanpa Upload Foto)*
> Berlaku untuk **Shift Pagi** (`07:00–12:00`) dan **Shift Pagi 8J** (`07:00–15:00`) yang selesai sebelum jam 17:00 WIB.

1. Sebelum pulang, buka menu **`Close Shift`** — aplikasi otomatis menampilkan formulir ringkas **Serah Terima Shift Pagi (Manual)**.
2. **Tidak perlu upload foto / file** dan tidak memicu pengiriman 4 foto WA.
3. Cukup isi manual:
   - **Uang fisik terakhir di laci**
   - **Data transaksi tunai**
   - **Data transaksi QRIS**
   - **Data transaksi transfer bank**
   - **Catatan-catatan tertentu** untuk shift berikutnya di hari yang sama
4. Simpan serah terima — data langsung tampil otomatis pada **Ringkasan Serah Terima Shift** di Dashboard dan di bagian atas form Close Shift **Shift Siang**.

### Close Shift Lengkap *(Khusus Shift Siang / Pulang 17:00 WIB)*
> Berlaku **khusus** untuk **Shift Siang** (`12:00–17:00`), **Shift Siang 8J** (`09:00–17:00`), dan **Shift Full** (`07:00–17:00`).

1. Sebelum pulang, buka menu **`Close Shift`**. Jika Anda menekan keluar akun saat shift masih aktif, akan muncul dialog dengan tombol **`Tutup Shift Sekarang`**.
2. Periksa ringkasan **Serah Terima Shift Pagi Hari Ini** (jika ada), lalu isi nominal fisik uang laci, nilai struk close shift, total kas, QRIS, omset, transfer, sisa token listrik, serta catatan/alasan selisih.
3. Lengkapi foto bukti (selfie close shift, foto struk, foto token listrik, foto CCTV / bukti transfer).
4. Simpan tutup shift, lalu klik **Bagikan WA** — ke-4 gambar dibagikan **sendiri-sendiri (terpisah)** agar mudah diperiksa, bukan digabung menjadi satu gambar.

---

## E. Absen Pulang & Berbagi Bukti Absensi

1. Setelah shift ditutup, buka Portal Login mode **`Absen Pulang`**, ambil foto GPS watermark, dan simpan.
2. Sistem otomatis **melepas sesi perangkat di server** agar akun siap dipakai kembali keesokan harinya atau di perangkat lain.
3. Jika pemegang shift langsung memilih **Absen Pulang** tanpa menutup shift, muncul peringatan tegas dengan centang konfirmasi agar tidak ada kas menggantung.
4. **Berbagi Bukti Absensi ke WhatsApp / Telegram** (baik **Open Shift** maupun **Close Shift**) **hanya dapat dilakukan oleh Admin / Manager**.

---

[← 01 · Umum, Peran & Hak Akses](../01-benefit-dan-umum/README.md) · [Daftar Isi](../README.md) · [Lanjut ke 03 · POS, Subsidi & Gudang →](../03-kasir-subsidi-dan-gudang/README.md)

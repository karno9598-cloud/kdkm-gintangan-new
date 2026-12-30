# 03 · Kasir (POS), Barang Subsidi & Gudang (FEFO)

Bidang ini mengatur **perubahan harga barang, transaksi kasir POS, penyaluran subsidi dengan OCR KTP/KK, serta penerimaan & mutasi stok gudang**.

---

## A. Tata Cara Mengubah Harga Barang *(Khusus Admin / Manager)*

> **Hak Akses:** Hanya akun **Manager (Admin)** terverifikasi. Non-Admin dapat melihat harga tetapi tidak dapat mengubahnya (dijaga di sisi aplikasi maupun server).

1. Login sebagai **Manager (Admin)**.
2. Buka menu **Gudang** — atau klik tombol pintas **`Ubah Harga`** di menu **POS**.
3. Pada tabel **Stok & Barang**, klik tombol **`Ubah Harga`** pada barang yang ingin diperbarui.
4. Pada jendela **`Ubah Harga Barang (Admin / Manager)`**:
   - Masukkan **`Harga Beli (Rp) *`** baru (jika berubah).
   - Masukkan **`Harga Jual (Rp) *`** baru.
   - Periksa **harga sebelumnya**, **selisih**, serta **perhitungan margin otomatis**.
   - Perhatikan **peringatan margin minus** apabila harga jual lebih rendah dari harga beli.
   - Tambahkan **catatan / alasan perubahan** (opsional, dianjurkan untuk jejak audit).
5. Klik **Simpan Harga**.

**Jaminan Sinkronisasi & Anti-Bentrok:**
- Tercatat otomatis di **Log Audit** (`Ubah Harga Barang`).
- Harga di **keranjang POS seluruh perangkat** otomatis menyesuaikan secara real-time.
- Perubahan harga **tidak menimpa stok** meskipun Kasir sedang menjual barang tersebut di waktu bersamaan.
- Tersinkronisasi otomatis ke **Google Spreadsheet**.

---

## B. Alur Transaksi Kasir (POS)

1. Buka menu **POS**.
2. Pilih barang ke keranjang; harga selalu mengikuti pembaruan terbaru dari Admin/Manager.
3. Pilih metode pembayaran (**Tunai / QRIS / Transfer**), masukkan nominal bayar (dan bukti transfer jika non-tunai).
4. Selesaikan pembayaran, lalu cetak atau bagikan **struk digital**.

---

## C. Alur Penyaluran Barang Subsidi (OCR KTP / KK)

1. Buka menu **Subsidi**.
2. Pindai foto **KTP** dan **KK** penerima menggunakan kamera agar data terbaca otomatis (OCR).
3. Periksa kembali **NIK, nomor KK, nama penerima, jenis barang subsidi, dan jumlah unit**.
4. Simpan penyaluran; stok gudang langsung berkurang dan tercatat di buku kas subsidi.

---

## D. Alur Penerimaan & Mutasi Gudang (FEFO)

1. Buka menu **Gudang**.
2. **Penerimaan Barang (STB / Faktur):** Catat pemasok, nomor dokumen, foto barang/dokumen, jumlah, batch, dan tanggal kedaluwarsa.
3. **Mutasi Stok Harian:** Pilih **`Masuk`**, **`Keluar`**, **`Rusak`**, atau **`Opname`**, lalu lengkapi jumlah, batch, dan catatan.
4. Terapkan prinsip **FEFO (*First Expired, First Out*)** — dahulukan barang dengan tanggal kedaluwarsa terdekat.
5. **Anti-Bentrok Stok:** Mutasi `Masuk`/`Keluar`/`Rusak` dihitung secara penambahan/pengurangan atomik sehingga penjualan Kasir bersamaan tidak pernah hilang atau tertimpa.

---

[← 02 · Akun, Absensi, GPS & Shift](../02-akun-absensi-dan-shift/README.md) · [Daftar Isi](../README.md) · [Lanjut ke 04 · Simpin, Sarpras & Kendaraan →](../04-simpin-sarpras-dan-kendaraan/README.md)

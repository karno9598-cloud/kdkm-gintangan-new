# Paket Aset Icon PWA — Koperasi Merah Putih Desa Gintangan

Cara pakai di Google AI Studio / proyek PWA:
1. Ekstrak folder `public` atau salin isi folder `icons/`, `apple-touch-icon.png`, `favicon.ico`, `favicon-16x16.png`, `favicon-32x32.png`, dan `manifest.json` ke folder `public/` (atau root web app Anda).
2. Tambahkan tag berikut di `<head>` pada `index.html`:

```html
<link rel="icon" href="/favicon.ico" sizes="any">
<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png">
<link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png">
<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">
<link rel="manifest" href="/manifest.json">
<meta name="theme-color" content="#C4161C">
```

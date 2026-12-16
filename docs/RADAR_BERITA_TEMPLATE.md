# Radar Berita Broadcast Template

Template **Radar Berita** terintegrasi di NewsCG sejajar dengan **CNN / Studio**, **Liputan7 · HOC TV**, dan **BCC News**. Geometri, fitur operator, dan timing animasinya mengadaptasi paket BCC / CNN dengan identitas visual dan palet resmi Radar Berita.

## 1. Identitas Visual & Palet Warna

- **Deep Blue (`#0B2D7A`)**: Bar judul utama (Headline Plate, tinggi 106 px / 188 px pada mode single-line) dengan teks putih kapital dan aksen tepi kanan Deep Red.
- **Deep Red (`#8F101C`)**: Tab topik/kicker, tag lokasi pojok kiri atas, badge LIVE, kotak jam di kiri ticker, dan pemisah SOT.
- **Dark Navy (`#0A1028`)**: Kotak logo master permanen di kiri (`224 × 188 px`), bar ticker bawah (`56 px`), dan teks subline pada permukaan `#EEF2FA`.
- **Logo Resmi**: `/branding/radar-berita.png` (transparan di atas kotak Dark Navy), tetap stabil di layar selama transisi TAKE / UPDATE / CLEAR.

## 2. Fungsi & Akses

- **Pemilihan Template**: Pilih **Radar Berita** di dropdown template siaran pada Production atau Settings.
- **Ticker Global**: Mendukung ticker global seperti BCC News (dengan default `"INFORMASI TERKINI • SIARAN LANGSUNG • RADAR BERITA"`), sekaligus tetap bisa menyalin teks ticker dari rundown aktif di Production.
- **Pratinjau Interaktif**: `/templates/radar-berita` untuk mengetes variasi SOT, Headline, Highlight, Reporter, dan Breaking News.
- **Output Siaran**: `/output` (transparansi alpha 1920 × 1080 untuk vMix / OBS / Switchr).

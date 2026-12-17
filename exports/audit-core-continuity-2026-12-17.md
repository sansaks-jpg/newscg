# Audit Fitur Inti & Kontinuitas NewsCG — 17 Desember 2026

Audit menyeluruh atas repositori NewsCG pada commit `4d65fa6` (`/working_dir/c_934c2fa37f59d0aa/newscg`), dilaksanakan menggunakan metodologi *multi-agent swarm* tiga gelombang untuk mengevaluasi kelengkapan fitur inti, keamanan siaran (*broadcast safety*), serta kontinuitas lintas-lapisan dari kontrak data (`@newscg/shared`), backend ganda (Express & Cloudflare Worker), antarmuka operator (Studio Console & Classic UI), empat template overlay siaran, hingga integrasi AI/WebMCP, vMix, dan dokumentasi.

Tidak ada berkas *source* aplikasi, database produksi, maupun preset vMix yang diubah selama audit ini. Laporan ini merupakan satu-satunya berkas baru yang dibuat di dalam repositori.

---

## 1. Ringkasan Eksekutif & Metodologi Swarm

### Ringkasan Hasil

Fondasi inti NewsCG (editor rundown, isolasi draft vs. ON AIR dasar, empat template visual, serta dual-runtime Express + Cloudflare Worker) berjalan pada jalur utama, tetapi audit menemukan **celah kontinuitas lintas-fitur yang signifikan**:

- **Backend & Kontrak SSOT**: Validasi field inline pada `POST /api/live/take` dan `/api/live/update` dilewati di Express maupun Worker; perpindahan template *global-ticker* (`bcc`/`radar-berita`) ↔ *rundown-ticker* (`cnn`/`liputan7`) merusak kepemilikan ticker dan `CLEAR ALL` menghapus permanen teks ticker global; isolasi multi-sesi timpang antara Worker (yang memiliki celah sesi pada `saveStory` dan `DELETE /api/rundowns/:id`) dan Express (yang belum memiliki `/api/sessions` maupun header sesi).
- **Frontend (Studio Console & Classic UI)**: Remount *Program Monitor* setelah pindah tab memutar ulang event `SYNC` lama; tombol *Tambah Berita* dan *Duplikat* membuang seluruh grafis karena memanggil endpoint yang menghapus `graphics[]`; `StoryInspector` mengirim `headlinePresentation: "standard"` (pasti HTTP 400); *hotkey* fase-capture tetap menembak perintah live saat `HotkeysModal` terbuka; dan perpindahan Studio ↔ Classic melepas sesi aktif serta membuat logo tersangkut menyala.
- **Overlay & 4 Template**: Tidak satu pun dari 4 template memiliki paritas penuh—BCC mengalami pergeseran vertikal 62 px saat ticker OFF dan memiliki definisi `@keyframes` ganda; CNN/BCC mengabaikan `showDetail="false"` dan membuang tab default `BREAKING NEWS`; Liputan7 tidak memiliki implementasi `BREAKING` maupun `paragraph`, serta gagal merender badge `LIVE` solo.
- **Integrasi, Dokumentasi & Uji Otomatis**: `webMcp.ts` mengandung bug P1 pada `take_graphic`, `add_credit_title`, dan hilangnya `Idempotency-Key` di seluruh perintah live; `docs/AI_AGENT_API.md` dan `AGENTS.md` memuat klaim keamanan dan contoh payload yang salah; cakupan tes untuk `apps/worker/` dan `webMcp.ts` masih **0%**.

### Metodologi Swarm (Commit `4d65fa6`)

| Gelombang | Peran | Cakupan |
|---|---|---|
| **Wave 1 (8 Analis Paralel)** | `shared-ssot`, `server-core`, `worker-parity`, `studio-kontrol`, `studio-rundown`, `classic-legacy`, `overlay-templates`, `integrations-docs` | Audit kode langsung per domain (147 temuan mentah). |
| **Wave 2 (3 Verifikator Independen)** | `verifier-backend` (#20), `verifier-frontend` (#21), `verifier-render-int` (#22) | Verifikasi baris-demi-baris terhadap kode sumber aktual, kalibrasi severitas, dan deduplikasi lintas-laporan. |
| **Wave 3 (Penulis Laporan)** | `report-author` | Konsolidasi seluruh temuan terverifikasi ke satu dokumen audit dan peta jalan remediasi bertahap. |

> **Catatan Lingkungan**: Direktori `node_modules/` tidak tersedia pada *checkout* ini, sehingga `npm run typecheck` dan `npm test` tidak dapat dijalankan tanpa memodifikasi repositori. Seluruh temuan di bawah berstatus **terbukti source** melalui verifikasi independen Wave 2 dengan **0 false positive (0 REJECTED)** dari 147 temuan mentah.

### Rekapitulasi Jumlah Temuan Terverifikasi

| Verifikator Wave 2 | Temuan Mentah | CONFIRMED | REVISED | REJECTED | Unik per Verifikator (P1 / P2 / P3) |
|---|---:|---:|---:|---:|---|
| `verifier-backend` (#20) | 51 | 47 | 4 *(2 turun P1→P2, 1 koreksi dampak, 1 nuansa)* | 0 | 9* / 20 / 18 *(ringkasan tabel verifikator: 8/20/18)* |
| `verifier-frontend` (#21) | 46 | 39 | 2 *(nuansa P2 & koreksi jumlah baris P3)* | 0 | 13 / 18 / 10 |
| `verifier-render-int` (#22) | 50 | 47 | 3 *(2 turun P1→P2/P3, 1 dedup)* | 0 | 16 / 26 / 7 |
| **Total Mentah / Gabungan** | **147** | **133** | **9** | **0** | **Setelah deduplikasi lintas-verifikator: 38 P1 / 61 P2 / 35 P3 (134 temuan unik)** |

*Catatan deduplikasi lintas-verifikator*: 3 irisan antar-verifikator telah digabung agar tidak dihitung ganda: `VF-P2-08` (Lobby `/api/sessions` 404 di Express) → digabung ke `B-P1-07` (`WRK P1-3`); `INT-P2-9` (drift Worker vs. Express) → tercakup dalam temuan parity Worker/Express; `INT-P2-10` (fallback Jakarta pada `adm4` tak dikenal) → digabung ke `B-P2-04` (`SRV P2-4`). Seluruh 10 temuan P1/P2 pada `server-core` (Express) juga terkonfirmasi hadir secara identik pada `apps/worker/src/`.

### Cara Membaca Severitas

- **P1 (Kritis)**: Risiko langsung terhadap siaran ON AIR, integritas data, keamanan akses/CORS, atau fitur inti yang gagal total. Wajib diselesaikan pada Batch 1.
- **P2 (Tinggi)**: Putusnya kontinuitas antar-fitur, *race condition*, ketidakakuratan data cuaca/waktu, atau paritas fungsional yang timpang.
- **P3 (Minor / Cleanup)**: Kebocoran resource minor, *dead code*, inkonsistensi UI kecil, atau dokumentasi yang tertinggal dari implementasi.

---

## 2. Peta Arsitektur Kontinuitas Lintas-Fitur

### A. Kontrak Data & Dual-Backend (`Shared ↔ Express ↔ Cloudflare Worker`)

- **Kontrak Bersama (`packages/shared/src/index.ts`)**: Mendefinisikan 6 tipe grafis (`HEADLINE`, `REPORTER`, `SOT`, `LOCATION`, `BREAKING`, `CREDITS`), 4 template siaran (`cnn`, `liputan7`, `bcc`, `radar-berita`), skema validasi Zod, dan tipe `OverlayEvent`. Namun `liveTakeInputSchema`/`liveUpdateInputSchema` meloloskan `fields` mentah tanpa validasi template, `visualTemplate` masih terkunci di `"cnn"`, dan `fieldSchemas` bergantung pada `.passthrough()` karena `Newsroom.tsx:1013` (`LOCATION`) dan `overlayPlayback.ts:75` / `RadarBeritaGraphic.tsx:122` (`SOT`) membaca field tak terdeklarasi.
- **Express (`apps/server/src/`) vs. Cloudflare Worker (`apps/worker/src/`)**: Keduanya berbagi logika live state machine, penyimpanan, dan cuaca—sehingga 10 cacat P1/P2 Express otomatis ikut terbawa ke Worker. Perbedaan krusial terletak pada **isolasi multi-sesi**: Worker menyediakan `GET /api/sessions`, `/api/live/ws`, dan header `X-NewsCG-Session`/`?session=`, tetapi `saveStory` (`worker/src/storage.ts:495`) hanya memeriksa sesi `"default"`, `DELETE /api/rundowns/:id` (`worker/src/index.ts:300-310`) melemahkan penjagaan ticker, dan sesi baru mewarisi `master_overlay` milik `"default"` (`worker/src/storage.ts:725-743`). Sebaliknya, Express tidak memiliki `/api/sessions` maupun isolasi sesi sehingga seluruh rundown bertabrakan pada satu state ON AIR global.
- **Runtime Edge/DO (Khusus Worker)**: CORS merefleksikan semua `Origin` dengan `Access-Control-Allow-Credentials: true` tanpa autentikasi (`worker/src/index.ts:58-69`); hibernasi Durable Object menghapus `idempotency`, `selectedBySession`, dan `liveBySession` di memori (`worker/src/liveController.ts:40-42`) sementara `setInterval` SSE (`liveController.ts:261-263`) menghalangi hibernasi; intersepsi edge `/api/weather` (`worker/src/index.ts:658-682`) menjadikan rute cuaca DO dan cache offline SQLite *dead code*.

### B. Alur Antarmuka Operator (`Lobby ↔ Rundown ↔ Settings ↔ Kontrol ↔ Classic UI`)

- **`Lobby → Rundown / Kontrol`**: `SessionsLobby` memanggil `GET /api/sessions` (404 di Express → fallback kehilangan `isOnAir`, `outputClientsCount`, dan memaksa `broadcastTemplate: "cnn"`). `CreateRundownModal` tidak menerapkan default `selectBroadcastTemplate()` dan menelan error PATCH. Perpindahan sesi di `App.tsx:197` memutasi `setActiveSessionId()` di dalam *render* dan sempat menampilkan state sesi lama sebelum `reload()` selesai.
- **`Rundown → Backend → Kontrol`**: *Tambah Berita* dan *Duplikat* mengirim `graphics[]` ke `POST /api/rundowns/:id/items` yang membuang field `graphics`; `StoryInspector` mengirim `headlinePresentation: "standard"` (ditolak Zod 400 setelah judul berita terlanjur diubah); mode *Highlight* menimpa Highlight #1 saat blur dan terjebak pada berita multi-highlight; cue sekunder (`HEADLINE`, `BREAKING`, `LOCATION`, `REPORTER`, `CREDITS`) tidak dapat dijangkau di Kontrol.
- **`Settings → Rundown / Kontrol / Output`**: `DefaultsSettingsPanel` menyimpan `/api/settings/headline-defaults` yang tidak pernah dibaca oleh komponen `studio/*` mana pun. `App.tsx` mengabaikan event `MASTER_UPDATE`/`SYNC`/`CLEAR_ALL` pada `liveStream`, sehingga perubahan dari tab lain/agen tidak tersinkronisasi. `Liputan7Settings.tsx:17` melakukan *early-return* `if (!isLiputan7) return null;`, memblokir pengaturan `weatherLocations` pada CNN, BCC News, dan Radar Berita.
- **`Kontrol ↔ Tab Lain & Classic UI`**: Pindah tab meng-*unmount* view (menghapus draft, undo, `stagedMaster`, dan `masterMuted`), dan kembali ke Kontrol memutar ulang event `SYNC` awal yang sudah basi (`liveStream.ts:253`). Beralih ke Classic UI memanggil `setActiveSessionId(null)` (terputus dari sesi Studio yang sedang ON AIR) sambil menyisakan URL `/sessions/<id>` lama; mengaktifkan logo di Classic/Liputan7 membuat `showProgramLogo: true` tersangkut ON saat kembali ke Studio Console.

### C. Alur Render (`Preview ↔ /output ↔ 4 Template`)

- `StudioMonitor`, `ProgramMonitor`, dan `/output` berbagi `useOverlayPlayback` dan 4 komponen renderer (`BroadcastGraphic`, `Liputan7Graphic`, `BccGraphic`, `RadarBeritaGraphic`). Ketimpangan terjadi pada: (1) durasi `SWITCH_DETAIL` yang dikunci ke `broadcastMotion.detailOutMs + 20` (`200ms`) sehingga memotong animasi keluar Liputan7 (`370ms`), (2) absennya `useLayerPresence(..., contentKey)` di CNN dan BCC, (3) `master.brandText` tidak dirender di keempat template, dan (4) `StudioMonitor`/`BccPreview`/`TemplatePreview` memuat *drift* FPS, teks fallback, atau remount paksa.

### D. Integrasi Eksternal (`WebMCP / Agent API / vMix / Dokumentasi`)

- `agentApi.ts` diimpor lintas-paket oleh Worker (`apps/worker/src/index.ts:36`), sehingga spesifikasi OpenAPI tidak mendokumentasikan `BccMasterPatch`, `radar-berita`, `/api/sessions`, `/api/live/ws`, maupun header sesi.
- `apps/web/src/webMcp.ts` gagal pada `take_graphic({})` (tanpa `graphicId`), membuat credit title bertipe `"HEADLINE"` alih-alih `"CREDITS"`, tidak mengirim `Idempotency-Key`, dan mengarang ticker saat `create_rundown`.
- Skrip vMix (`scripts/*_vmix_*.py`) memiliki *hardcoded path* `~/Documents/News-Vmix`, `os.environ['TEMP']`, dan tertinggal hanya pada template CNN.

---

## 3. Matriks Paritas 4 Template Terverifikasi

Diverifikasi langsung terhadap `BroadcastGraphic.tsx` (CNN), `Liputan7Graphic.tsx` (Liputan7), `BccGraphic.tsx` (BCC), `RadarBeritaGraphic.tsx` (Radar Berita), dan `broadcast-*.css`:

| Fitur / Field | CNN (`BroadcastGraphic.tsx`) | Liputan7 (`Liputan7Graphic.tsx`) | BCC (`BccGraphic.tsx`) | Radar Berita (`RadarBeritaGraphic.tsx`) |
|---|---|---|---|---|
| `HEADLINE` + `subline` | Didukung | Didukung | Didukung | Didukung |
| `showDetail="false"` | **Diabaikan** (`L98-100, 123`) | Didukung (`L32`) | **Diabaikan** (`L82-84, 109`) | Didukung (`L87, 116`) |
| `BREAKING` default `"BREAKING NEWS"` kicker | **Hilang** jika `kicker` kosong (`L73-78, 83`) | **Belum diimplementasi** (tanpa `isBreaking`/CSS) | **Hilang** jika `kicker` kosong (`L57-62, 67`) | Didukung (`L58-59`) |
| `contentMode="paragraph"` | Didukung | **Diabaikan** (`L27-34`) | **Rusak** (bar krem kosong jika `subline` terisi, `L82-84, 229-276`) | Didukung (`L85`) |
| `contentMode="location"` pada cue non-`LOCATION` | **Diabaikan** (render lower-third kosong jika `location` terisi, `L56, 59`) | **Diabaikan** (`L31`) | **Diabaikan** (render lower-third kosong jika `location` terisi, `L40, 43`) | Didukung (`L42`) |
| `SOT` dengan `role`/`subline` kosong | **Baris detail kosong** (`L124`) | Satu baris bersih (`L32`) | **Pelat krem kosong** (`L112`) | Satu baris bersih (`L122`) |
| `SOT` `showSot="false"` | Menyembunyikan baris detail (`L124`) | **Rusak** (`data.contentMode === "sot"` memaksa `nameMode = true`, `L27`) | Menyembunyikan pelat detail (`L112`) | Menyembunyikan pelat detail (`L122`) |
| `CREDITS` + animasi keluar teks | Render; **tanpa animasi keluar teks**, tanpa override palet `studio-*` | Render; **tanpa animasi keluar teks** | Render; **tanpa animasi keluar teks** | Render + animasi keluar teks (`broadcast-radar-berita.css:399`) |
| `normalizeHeadlineTopicFields` (legacy `headlineLabel`) | Didukung (`L58`) | **Tidak ada** (`L25`) | Didukung (`L42`) | Didukung (`L37`) |
| `useLayerPresence(..., contentKey)` isolasi cue | **Tidak ada** (`L65, 80, 120, 123, 124`) | Parsial (`detail`, `location` di `L33, 40`) | **Tidak ada** (`L49, 64, 105, 110, 113`) | Penuh (`L50, 66, 109, 120, 123`) |
| Badge `LIVE` solo (`showLogo=false, showLiveBadge=true`) | Didukung (`L49, 139`) | **Rusak** (di dalam `programLayer`, tidak masuk `hasAnyLayer`, `L63, 111-118`) | Didukung (menyediakan `cg-logo-space`, `L196`) | Render `.solo`, **menumpuk headline** (tanpa `cg-logo-space`, `L223`) |
| Logo kustom (`logoImage` vs `programLogoImage`) | Keduanya (`L323`) | Hanya `programLogoImage` (`L119`) | Hanya `logoImage` (`L298`) | Keduanya (`L325`) |
| `master.brandText` (badge ticker) | **Tidak pernah dirender** | **Tidak pernah dirender** | **Tidak pernah dirender** | **Tidak pernah dirender** |
| Penyelarasan vertikal saat Ticker OFF (`.no-ticker`) | Sejajar (`broadcast-cnn.css:63-64`) | Koordinat tetap | **Meleset 62px** (`broadcast-bcc.css:26` vs `519-521`) | Sejajar (`broadcast-radar-berita.css:32-34`) |
| Tampilan cuaca & transisi kota | `{temperature}°C`, tanpa animasi kota (`L296`) | `{min}–{max}°C`, beranimasi (`L122-125`) | `{temperature}°C`, tanpa animasi kota | `{temperature}°C`, tanpa animasi kota (`L211`) |
| Ghost preview (`[L]`, `[T]`, `[D]`) | L, T, D | L, D (**tanpa T**, `L106`) | L, T, D | L, T, D |
| `@media (prefers-reduced-motion: reduce)` | Ada (`broadcast-cnn.css:123-125`) | **Tidak ada** | **Tidak ada** | **Tidak ada** |

---

## 4. Temuan P1 Terverifikasi (38 Temuan Kritis)

### A. Backend, Kontrak SSOT & Paritas Worker (9 P1)

#### B-P1-01 — `POST /api/live/take` & `/api/live/update` melewati validasi `fieldSchemas` pada `options.fields` dan menimpa `draftFields`
- **Lokasi**: `packages/shared/src/index.ts:1846-1856`, `apps/server/src/index.ts:216-220, 236-240`, `apps/server/src/live.ts:154-158, 277-279`, `apps/server/src/db.ts:336-346`, `apps/worker/src/liveController.ts:381-386, 572-574`.
- **Dampak Kontinuitas**: Payload `fields` inline diterima mentah (`z.record(z.string(), z.string())`), melewati batas karakter `graphicFieldLimits`, enum `layoutStyle`/`showLocation`, dan field wajib, lalu dipersist ke `on_air_state` serta disiarkan ON AIR. Selain itu `options?.fields || graphic.draftFields` mengganti penuh (bukan menggabungkan) `draftFields` sehingga field yang tidak disertakan hilang dari siaran.
- **Perbaikan**: Gabungkan `{ ...graphic.draftFields, ...options.fields }` lalu validasi dengan `fieldSchemas[graphic.templateType]` di dalam handler `take` dan `updateLive` (Express & Worker) sebelum menyimpan atau mem-broadcast.

#### B-P1-02 — `logoImage` & `programLogoImage` tidak memvalidasi URL/protokol; skema PATCH master terbelah rapuh
- **Lokasi**: `packages/shared/src/index.ts:989, 1007, 1015-1032, 1049-1082`.
- **Dampak Kontinuitas**: `logoImage` dan `programLogoImage` menerima string tak terbatas (`z.string().nullable()`), membuka risiko XSS (`javascript:`) atau DoS payload besar lewat `PATCH /api/live/master`. Pemisahan ketat `masterOverlayPatchSchema` vs. `bccMasterOverlayPatchSchema` juga memicu kegagalan validasi saat transisi template.
- **Perbaikan**: Batasi URL logo hanya ke path `/uploads/...` yang valid atau URL `https://` aman dengan batas panjang eksplisit, dan satukan logika transisi template master dalam satu helper validasi di `@newscg/shared`.

#### B-P1-03 — Korupsi state ticker lintas-template (`cnn`/`liputan7` ↔ `bcc`/`radar-berita`)
- **Lokasi**: `apps/server/src/index.ts:139-141, 262-272`, `apps/server/src/db.ts:302-323`, `apps/server/src/live.ts:469-481`, `apps/worker/src/storage.ts:738-742`, `apps/worker/src/liveController.ts:835-851`.
- **Dampak Kontinuitas**: Beralih dari `cnn`/`liputan7` ke `bcc`/`radar-berita` menyisakan `tickerRundownId` lama di `master_overlay`, sehingga `DELETE /api/rundowns/:id` di Express terblokir HTTP 409 dan beralih kembali ke `cnn`/`liputan7` membocorkan teks ticker global sebagai milik rundown. Selain itu, `applyRundownTicker` tidak memeriksa `usesGlobalTickerTemplate()`, sehingga `POST /api/live/ticker` menimpa ticker global `bcc`/`radar-berita`.
- **Perbaikan**: Bersihkan `tickerRundownId: null` dan `tickerForDate: null` saat berpindah ke template global-ticker, reset atau muat ulang ticker rundown saat kembali ke `cnn`/`liputan7`, dan tolak `applyRundownTicker` (409) ketika `usesGlobalTickerTemplate()` aktif.

#### B-P1-04 — `clearAllLive()` menghapus permanen `tickerText` global pada `bcc` dan `radar-berita`
- **Lokasi**: `apps/server/src/live.ts:419`, `apps/worker/src/liveController.ts:745-757` (`L752`).
- **Dampak Kontinuitas**: `saveMasterAndClearOnAir` menulis `tickerText: ""` tanpa memeriksa jenis template. Pada `bcc` dan `radar-berita`, `master_overlay.tickerText` adalah satu-satunya tempat penyimpanan teks ticker sehingga *blackout* darurat memusnahkan naskah ticker operator secara permanen.
- **Perbaikan**: Jika `usesGlobalTickerTemplate(current.broadcastTemplate)` bernilai `true`, cukup matikan `showTicker: false` tanpa mengosongkan `tickerText`.

#### B-P1-05 — Worker `saveStory()` hanya memeriksa status ON AIR sesi `"default"`
- **Lokasi**: `apps/worker/src/storage.ts:495-502` (bandingkan dengan `apps/worker/src/index.ts:313, 397, 432, 447`).
- **Dampak Kontinuitas**: `this.getOnAir()?.graphicId` dipanggil tanpa parameter `sessionId`, sehingga perlindungan penghapusan cue dan pergantian `templateType` saat ON AIR tidak berlaku untuk seluruh sesi rundown terisolasi (`RD-*`).
- **Perbaikan**: Teruskan `sessionId` (atau periksa seluruh sesi aktif yang sedang menayangkan `graphicId` tersebut) di dalam `saveStory()`.

#### B-P1-06 — Worker `DELETE /api/rundowns/:id` melemahkan penjagaan ticker aktif & melewatkan ticker lintas-sesi
- **Lokasi**: `apps/worker/src/index.ts:300-310` (bandingkan dengan `apps/server/src/index.ts:139-142` dan `worker/src/storage.ts:401`).
- **Dampak Kontinuitas**: Syarat `this.live.getLiveState(id).onAirGraphicId` mengizinkan penghapusan rundown yang sedang menayangkan ticker live (misalnya `stage: "full"` tanpa lower-third) sekaligus menghapus `master_overlay:<id>`, dan tidak mendeteksi sesi lain yang memakai ticker rundown tersebut.
- **Perbaikan**: Samakan guard dengan Express (tolak 409 jika `tickerRundownId === id && tickerText.trim()` pada sesi mana pun, terlepas dari `onAirGraphicId`).

#### B-P1-07 — Express tidak memiliki `GET /api/sessions` maupun isolasi multi-sesi (`X-NewsCG-Session`/`?session=`)
- **Lokasi**: `apps/server/src/index.ts`, `apps/server/src/db.ts:35-38`, `apps/server/src/live.ts:7-29`; dampak frontend di `apps/web/src/api.ts:26`, `apps/web/src/OverlayWindow.tsx:59, 65`, `apps/web/src/liveStream.ts:85, 124`, `apps/web/src/studio/lobby/SessionsLobby.tsx:65-85`, `apps/web/src/SessionsLobby.tsx:78-97`.
- **Dampak Kontinuitas**: Di Express lokal, seluruh rundown runtuh ke satu state ON AIR global. `SessionsLobby` menangkap 404 dari `/api/sessions` (tidak crash), tetapi secara diam-diam kehilangan status `isOnAir`, `onAirGraphicId`, `outputClientsCount`, dan memaksa `broadcastTemplate` menjadi `"cnn"`.
- **Perbaikan**: Implementasikan `session_id` pada `on_air_state`/`master_overlay`, dukung `X-NewsCG-Session` dan `?session=` di Express, serta tambahkan endpoint `GET /api/sessions` setara Worker.

#### B-P1-08 — CORS Cloudflare Worker merefleksikan semua `Origin` dengan `Credentials: true` tanpa autentikasi
- **Lokasi**: `apps/worker/src/index.ts:58-69` (bandingkan dengan `apps/server/src/index.ts:35-49`).
- **Dampak Kontinuitas**: Situs publik mana pun dapat memanggil endpoint live ON AIR/hapus rundown pada deployment Cloudflare Worker dari browser operator karena tidak ada allowlist origin maupun autentikasi.
- **Perbaikan**: Terapkan allowlist `WEB_ORIGIN` (atau verifikasi same-origin) dan jangan set `Access-Control-Allow-Credentials: true` untuk origin tak terpercaya.

#### B-P1-09 — Hibernasi WebSocket DO menghapus `idempotency`, `selectedBySession`, dan `liveBySession` di memori
- **Lokasi**: `apps/worker/src/liveController.ts:40-42, 279-300, 351-357`, `apps/worker/src/index.ts:140`.
- **Dampak Kontinuitas**: Saat Durable Object terbangun dari hibernasi, seluruh cache `Idempotency-Key` 60 detik hilang (membuka risiko eksekusi ganda/konflik gagal terdeteksi) dan cue standby `selectedGraphicId` terhapus.
- **Perbaikan**: Persist tabel `idempotency_keys` (dengan TTL 60 detik) dan `selected_graphic_id` per sesi ke SQLite Durable Object.

---

### B. Frontend — Studio Console & Classic UI (13 P1)

#### F-P1-01 — Event `SYNC` awal yang basi diputar ulang di Program Monitor setelah pindah tab
- **Lokasi**: `apps/web/src/liveStream.ts:57-60, 242-265`, `apps/web/src/App.tsx:245`, `apps/web/src/studio/StudioConsole.tsx:76`, `apps/web/src/studio/kontrol/KontrolView.tsx:69`, `apps/web/src/useOverlayPlayback.ts:13-25`.
- **Dampak Kontinuitas**: `conn.lastSyncEvent` hanya diperbarui saat `event.type === "SYNC"`. Karena `App.tsx` menjaga koneksi `"monitor:<sessionId>"` tetap hidup lintas-tab, kembali ke tab Kontrol me-remount `useOverlayPlayback` dan memutar ulang snapshot `SYNC` lama dari awal sesi, membuat Program Monitor tidak sinkron dengan siaran ON AIR aktual.
- **Perbaikan**: Perbarui snapshot terakhir di `liveStream.ts` pada setiap event (`TAKE`, `UPDATE`, `SWITCH_DETAIL`, `CLEAR`, `CLEAR_ALL_*`, `MASTER_UPDATE`) atau konstruksi event `SYNC` terbaru dari state mutakhir saat subscriber baru mendaftar.

#### F-P1-02 — `App.tsx` mengabaikan `MASTER_UPDATE`/`SYNC`/`CLEAR_ALL` dan memutasi `activeSessionId` di dalam *render*
- **Lokasi**: `apps/web/src/App.tsx:196-197, 245-294`.
- **Dampak Kontinuitas**: `subscribeLiveStream("monitor", { onLiveState, onStatus }, activeSession)` tidak melewatkan `onEvent`, dan *poller* SSE (`L277-291`) hanya mem-poll `/api/live/state`. Perubahan master/template/ticker dari tab lain atau agen tidak pernah tersinkronisasi. Selain itu `setActiveSessionId(activeSession)` di `L197` dipanggil langsung saat render dan state sesi A sempat berkedip pada sesi B hingga `reload()` selesai.
- **Perbaikan**: Pasang handler `onEvent` untuk memperbarui `master` dan `live` dari event stream, pindahkan `setActiveSessionId` ke `useEffect`, dan reset state saat `activeSession` berubah.

#### F-P1-03 — Hotkey fase-capture menembak `CLEAR`/`TAKE` live saat `HotkeysModal` terbuka & tanpa guard `e.repeat`
- **Lokasi**: `apps/web/src/studio/StudioConsole.tsx:58, 76-93, 130`, `apps/web/src/studio/kontrol/KontrolView.tsx:151`, `apps/web/src/studio/kontrol/useKontrolState.ts:877-1003`, `apps/web/src/studio/HotkeysModal.tsx:26-65`.
- **Dampak Kontinuitas**: `KontrolView` mengunci `active: true`, `HotkeysModal` tidak menangani `Escape`, dan `onKeyDown` tidak memeriksa `if (e.repeat) return;`. Menekan `Escape` untuk menutup modal bantuan justru memicu **CLEAR siaran ON AIR**, dan menahan tombol membanjiri server dengan perintah live berulang. `onKeyUp` (`L989-996`) juga memblokir `Space`/`Enter` secara global pada elemen non-teks.
- **Perbaikan**: Nonaktifkan hotkey Kontrol (`active: !hotkeysOpen && !anyModalOpen`), tambahkan `if (e.repeat) return;`, dan tangani `Escape` di dalam `HotkeysModal`.

#### F-P1-04 — Edit inline Anchor/Reporter tidak memperbarui Preview, menayangkan default basi saat `TAKE`, dan menimpa default global
- **Lokasi**: `apps/web/src/studio/kontrol/PreviewEditor.tsx:54-64, 138-254`, `apps/web/src/studio/kontrol/useKontrolState.ts:230-245, 417-447, 489-524`.
- **Dampak Kontinuitas**: `anchorDraft`/`reporterDraft` terisolasi lokal di `PreviewEditor` sehingga Preview Monitor tidak ikut berubah, `handleTake` mengirim `{ action, rundownId }` tanpa membawa/menyimpan edit lokal (menayangkan nama/jabatan lama), dan `saveAnchorInline`/`saveReporterInline` ikut menimpa default global `globalAnchor`/`globalReporter`.
- **Perbaikan**: Angkat state draft anchor/reporter ke `useKontrolState`, umpankan ke Preview Monitor dan payload `defaults` saat `TAKE`/`UPDATE`, serta pisahkan penyimpanan per-rundown dari default global.

#### F-P1-05 — Cue sekunder (non-SOT/non-Bulletin) tidak dapat dijangkau di Kontrol & tombol `UPDATE` aktif lintas-berita
- **Lokasi**: `apps/web/src/studio/kontrol/StoryCueList.tsx:49-52, 82-143`, `apps/web/src/studio/kontrol/SwitcherColumn.tsx:64-76`, `apps/web/src/studio/kontrol/useKontrolState.ts:259-260, 567-616`, `apps/server/src/live.ts:234, 267-273`.
- **Dampak Kontinuitas**: `StoryCueList` hanya menampilkan `highlightList` (`length > 1`) dan `sotList`; cue sekunder `HEADLINE`, `BREAKING`, `LOCATION`, `REPORTER`, atau `CREDITS` pada berita yang sama tidak bisa dipilih untuk ditayangkan. Sementara itu `SwitcherColumn:66` mengaktifkan tombol `UPDATE` untuk berita/preset berbeda walau server (`live.ts:234, 271-273`) pasti menolaknya.
- **Perbaikan**: Tampilkan seluruh daftar cue milik berita di `StoryCueList`, dan aktifkan tombol `UPDATE` hanya ketika cue/preset yang di-preview cocok dengan yang sedang ON AIR (atau `switchDetail` sah dalam berita yang sama).

#### F-P1-06 — `StoryInspector` mengirim `headlinePresentation: "standard"` (pasti gagal HTTP 400)
- **Lokasi**: `apps/web/src/studio/rundown/StoryInspector.tsx:166-170`, `apps/web/src/studio/rundown/RundownView.tsx:196-204`, `packages/shared/src/index.ts:322, 326, 1128`, `apps/server/src/index.ts:173-175`.
- **Dampak Kontinuitas**: Skema Zod hanya menerima `["story", "bulletin"]`, tetapi `StoryInspector.tsx:169` mengirim `"standard"`. Setiap penyimpanan edit Headline standar di Studio gagal HTTP 400 **setelah** `PATCH /api/items/:id` terlanjur mengubah `story.title`, meninggalkan state setengah tersimpan.
- **Perbaikan**: Ubah `"standard"` menjadi `"story"` di `StoryInspector.tsx:169` (selaras dengan Classic `Newsroom.tsx:1485`).

#### F-P1-07 — "Tambah Berita" dan "Duplikat" di `RundownView` secara diam-diam membuang seluruh grafis
- **Lokasi**: `apps/web/src/studio/rundown/RundownView.tsx:72-99, 114-130`, `packages/shared/src/index.ts:1354-1368`, `apps/server/src/index.ts:150`, `apps/server/src/db.ts:167-171`, `apps/worker/src/index.ts:359-367`, `apps/worker/src/storage.ts:407-422`.
- **Dampak Kontinuitas**: Kedua handler mem-POST `graphics: [...]` ke `POST /api/rundowns/:id/items`, padahal `rundownItemInputSchema` membuang properti `graphics` dan `createItem` tidak menyimpannya—menghasilkan berita kosong tanpa CG dan duplikasi kehilangan seluruh cue.
- **Perbaikan**: Arahkan *Tambah Berita* dan *Duplikat* ke `PUT /api/rundowns/:id/story` (tanpa `itemId`) yang memang mendukung pembuatan cerita beserta daftar `graphics[]` secara transaksional.

#### F-P1-08 — `DefaultsSettingsPanel` (`headline-defaults`) tidak pernah dibaca di seluruh Studio Console
- **Lokasi**: `apps/web/src/studio/settings/DefaultsSettingsPanel.tsx:39, 63, 161-190`, `apps/web/src/studio/rundown/RundownView.tsx:86-95, 168-177`, `apps/web/src/studio/lobby/CreateRundownModal.tsx:49-57`.
- **Dampak Kontinuitas**: Operator dapat mengedit default headline/lokasi/kicker di Pengaturan Studio, namun tidak satu pun komponen di `apps/web/src/studio/*` mengonsumsi `/api/settings/headline-defaults` (hanya Classic `Newsroom.tsx:938` yang membacanya).
- **Perbaikan**: Muat `headline-defaults` di `RundownView` dan terapkan sebagai nilai awal saat menambah berita/cue baru di Studio Console.

#### F-P1-09 — Mode Highlight di `StoryInspector` merusak Highlight #1 dan terjebak pada berita multi-highlight
- **Lokasi**: `apps/web/src/studio/rundown/StoryInspector.tsx:55-61, 160-165, 251-347`, `apps/web/src/studio/rundown/StoryTable.tsx:20-29`, `apps/web/src/studio/rundown/RundownView.tsx:211-240`.
- **Dampak Kontinuitas**: Mengedit `HIGHLIGHT #1` tidak menyinkronkan `fields.headline`, sehingga *blur* pada `Label Topik`/`Lokasi` menimpa `highlightList[0]` dengan headline basi. Kicker/lokasi hanya di-patch ke `highlightList[0]`. Mematikan mode Highlight hanya mengubah `highlightList[0]`, menyisakan `highlightList[1..N]` berstatus `"bulletin"` sehingga berita terjebak permanen di mode Highlight.
- **Perbaikan**: Sinkronkan `fields.headline` dengan `highlightList[0]`, terapkan perubahan kicker/lokasi ke semua cue highlight dalam berita, dan saat keluar dari mode Highlight ubah/konsolidasikan seluruh cue `"bulletin"` menjadi `"story"`.

#### F-P1-10 — Berpindah Studio ↔ Classic melepas sesi Studio yang sedang ON AIR & menyisakan URL basi
- **Lokasi**: `apps/web/src/App.tsx:151-158, 174-183, 196-203, 424-427, 494-506, 1257-1259`, `apps/web/src/SimpleProductionEditor.tsx:1423`, `apps/web/src/ProgramMonitor.tsx:4-5`.
- **Dampak Kontinuitas**: Beralih ke Classic memanggil `setActiveSessionId(null)` dan me-mount `<ProgramMonitor />` / `/output` tanpa `sessionId`, memutus operator dari sesi `RD-*` yang sedang ON AIR dan mengarahkan perintah ke `"default"`. URL tetap `/sessions/<oldId>/...`, sehingga kembali ke Studio melompat ke sesi lama, dan `activeId` tidak diperbarui saat akses URL langsung.
- **Perbaikan**: Pertahankan `activeSessionId` saat beralih ke Classic (atau teruskan `sessionId` ke `ProgramMonitor` dan `/output`), serta sinkronkan URL dan `activeId` secara konsisten saat perpindahan mode UI.

#### F-P1-11 — Ticker Global Classic & `TICKER SEGERA` selalu gagal validasi pada CNN/Liputan7 dan merusak `Apply Master (M)`
- **Lokasi**: `apps/web/src/SimpleProductionEditor.tsx:608-633, 1329-1375`, `apps/web/src/App.tsx:303-318`, `packages/shared/src/index.ts:1015-1032`.
- **Dampak Kontinuitas**: Pada `cnn`/`liputan7`, `App.tsx:306` memvalidasi terhadap `masterOverlayPatchSchema` yang melarang `tickerText`, `tickerSpeed`, dan `tickerRevision`. `executeMaster` menyuntikkan kembali `patch.tickerRevision` (dan `patch.tickerText` saat urgent), sehingga `TICKER SEGERA` pasti gagal dan meracuni penekanan tombol `M` berikutnya.
- **Perbaikan**: Gunakan jalur `POST /api/live/ticker` (rundown ticker) untuk `cnn`/`liputan7`, dan hanya kirim `tickerText`/`tickerSpeed`/`tickerRevision` pada `PATCH /api/live/master` ketika `usesGlobalTickerTemplate()` bernilai `true`.

#### F-P1-12 — Logo tersangkut ON di Studio Console setelah memakai Classic UI atau Liputan7
- **Lokasi**: `apps/web/src/SimpleProductionEditor.tsx:703-706`, `apps/web/src/studio/kontrol/useKontrolState.ts:670-679, 1058-1067`, `apps/web/src/BroadcastGraphic.tsx:47`, `apps/web/src/BccGraphic.tsx:31`, `apps/web/src/RadarBeritaGraphic.tsx:31`.
- **Dampak Kontinuitas**: Template non-Liputan7 menghitung visibilitas logo sebagai `Boolean(master.showLogo || master.showProgramLogo)`. Classic menyalakan keduanya, tetapi `toggleStagedMasterKey("logo")` di Studio hanya membalik `showLogo` untuk non-Liputan7—membuat `showProgramLogo: true` tersangkut menyala dan tidak bisa dimatikan dari Studio.
- **Perbaikan**: Saat mematikan logo pada template non-Liputan7 di Studio Console, set baik `showLogo: false` maupun `showProgramLogo: false` secara bersamaan.

#### F-P1-13 — Early-return `Liputan7Settings` memblokir konfigurasi `weatherLocations` pada CNN, BCC News, dan Radar Berita
- **Lokasi**: `apps/web/src/Liputan7Settings.tsx:15-23`, `apps/web/src/studio/settings/TemplateSettingsPanel.tsx:137-146`, `apps/web/src/BroadcastGraphic.tsx:130-135`, `apps/web/src/BccGraphic.tsx:132-137`, `apps/web/src/RadarBeritaGraphic.tsx:142-147`.
- **Dampak Kontinuitas**: `if (!isLiputan7) return null;` di `Liputan7Settings.tsx:17` membuat `L22-23` tidak pernah tercapai, dan `TemplateSettingsPanel.tsx:137` juga membatasi panel pada `liputan7`—sehingga operator tidak dapat mengedit daftar kota cuaca untuk 3 template lain yang sama-sama mendukung widget cuaca.
- **Perbaikan**: Pisahkan editor `weatherLocations` menjadi komponen umum yang selalu tampil untuk keempat template, dan batasi hanya pengaturan khusus logo program ganda pada `liputan7`.

---

### C. Overlay & 4 Template Siaran (9 P1)

#### O-P1-01 — Pergeseran vertikal 62px pada template BCC saat Ticker OFF (`.no-ticker`)
- **Lokasi**: `apps/web/src/broadcast-bcc.css:20-26, 519-521`.
- **Dampak Kontinuitas**: `.bcc-template.cg-lower-third` mempertahankan `padding-bottom: 62px` tanpa override `.no-ticker`, sementara `.bcc-template.no-ticker .cg-standalone-master-wrap` turun ke `bottom: 0`, memisahkan kotak logo dan pelat headline sejauh 62px.
- **Perbaikan**: Tambahkan rule `.bcc-template.no-ticker.cg-lower-third { padding-bottom: 0; }` selaras dengan `broadcast-cnn.css:63-64` dan `broadcast-radar-berita.css:32-34`.

#### O-P1-02 — CNN & BCC mengabaikan `showDetail="false"`
- **Lokasi**: `apps/web/src/BroadcastGraphic.tsx:98-100, 123`, `apps/web/src/BccGraphic.tsx:82-84, 109`.
- **Dampak Kontinuitas**: Berbeda dari Liputan7 (`L32`) dan Radar Berita (`L87, 116`), CNN dan BCC tidak memeriksa `effectiveFields.showDetail === "false"`, sehingga detail/subline tetap tampil ON AIR walau operator menonaktifkannya.
- **Perbaikan**: Periksa `effectiveFields.showDetail !== "false"` sebelum menampilkan lapisan `subline`/detail di `BroadcastGraphic.tsx` dan `BccGraphic.tsx`.

#### O-P1-03 — `BREAKING` tidak diimplementasi di Liputan7 & kehilangan tab `"BREAKING NEWS"` di CNN/BCC saat `kicker` kosong
- **Lokasi**: `apps/web/src/Liputan7Graphic.tsx:23-136`, `apps/web/src/BroadcastGraphic.tsx:73-78, 83`, `apps/web/src/BccGraphic.tsx:57-62, 67`.
- **Dampak Kontinuitas**: Liputan7 tidak memiliki logika `isBreaking` maupun CSS breaking. CNN dan BCC memeriksa `hasKicker` pada `effectiveFields.kicker` mentah sebelum menerapkan fallback `"BREAKING NEWS"`, sehingga tab merah breaking hilang jika field `kicker` kosong.
- **Perbaikan**: Terapkan fallback `"BREAKING NEWS"` sebelum mengevaluasi `hasKicker` di CNN/BCC (seperti `RadarBeritaGraphic.tsx:58-59`), dan tambahkan treatment visual `BREAKING` di `Liputan7Graphic.tsx` + `broadcast-liputan7.css`.

#### O-P1-04 — Badge `LIVE` solo (`showLogo=false, showLiveBadge=true`) rusak total di Liputan7
- **Lokasi**: `apps/web/src/Liputan7Graphic.tsx:63, 111-118`, `apps/web/src/broadcast-liputan7.css:33-35`.
- **Dampak Kontinuitas**: `liveLayer.present` tidak dimasukkan ke `hasAnyLayer` dan hanya dirender di dalam `{programLayer.present && ...}`, menjadikan kelas `.l7-logo-hidden` dan `.l7-live-badge.solo` tidak pernah aktif dan menyembunyikan badge `LIVE` saat logo program mati.
- **Perbaikan**: Masukkan `liveLayer.present` ke `hasAnyLayer` dan render `liveLayer` secara independen dari `programLayer` dengan kelas `.l7-live-badge.solo` saat logo program tersembunyi.

#### O-P1-05 — `contentMode="paragraph"` rusak di BCC (pelat krem kosong) dan diabaikan di Liputan7
- **Lokasi**: `apps/web/src/BccGraphic.tsx:82-84, 229-276`, `apps/web/src/Liputan7Graphic.tsx:27-34`, `apps/web/src/broadcast-bcc.css:193`.
- **Dampak Kontinuitas**: BCC tidak pernah menyetel `isSingleLayout` atau `.cg-paragraph-row` untuk `contentMode === "paragraph"`, sehingga memunculkan `.cg-subline-plate` krem kosong jika `subline` terisi; Liputan7 sepenuhnya mengabaikan mode `paragraph`.
- **Perbaikan**: Terapkan cabang `contentMode === "paragraph"` yang menonaktifkan subline plate dan memakai layout teks paragraf di `BccGraphic.tsx` dan `Liputan7Graphic.tsx`.

#### O-P1-06 — `SOT` merender baris/pelat kosong di CNN/BCC & gagal menyembunyikan `showSot="false"` di Liputan7
- **Lokasi**: `apps/web/src/BroadcastGraphic.tsx:124`, `apps/web/src/BccGraphic.tsx:112`, `apps/web/src/Liputan7Graphic.tsx:27, 32`.
- **Dampak Kontinuitas**: CNN dan BCC tidak mensyaratkan `hasSubline` pada `sotLayer`, menampilkan baris/pelat kosong ketika `role` kosong. Di Liputan7, kondisi `|| data.contentMode === "sot"` memaksa `nameMode = true` bahkan saat `showSot === "false"`.
- **Perbaikan**: Syaratkan konten `role`/`subline` pada `sotLayer` CNN/BCC (seperti `RadarBeritaGraphic.tsx:122`), dan hormati `showSot !== "false"` sebelum mengaktifkan `nameMode` di Liputan7.

#### O-P1-07 — `contentMode="location"` pada cue non-`LOCATION` diabaikan di CNN, BCC, dan Liputan7
- **Lokasi**: `apps/web/src/BroadcastGraphic.tsx:56, 59`, `apps/web/src/BccGraphic.tsx:40, 43`, `apps/web/src/Liputan7Graphic.tsx:31` (bandingkan `apps/web/src/RadarBeritaGraphic.tsx:42`).
- **Dampak Kontinuitas**: Hanya Radar Berita yang mengecek `effectiveFields.contentMode === "location"`. CNN dan BCC juga memasukkan `fields.location` ke `hasContent`, sehingga cue non-`LOCATION` bermode `location` justru merender pelat lower-third kosong.
- **Perbaikan**: Samakan logika `isLocationOnly` di CNN, BCC, dan Liputan7 dengan `RadarBeritaGraphic.tsx:42`.

#### O-P1-08 — `SWITCH_DETAIL` memotong animasi keluar Liputan7 di tengah jalan (`200ms` vs `370ms`)
- **Lokasi**: `apps/web/src/overlayPlayback.ts:71-83`, `apps/web/src/Liputan7Graphic.tsx:33`, `packages/shared/src/index.ts:231`.
- **Dampak Kontinuitas**: `SWITCH_DETAIL` mengunci delay ke `broadcastMotion.detailOutMs + 20` (`200ms`) alih-alih `liputan7Motion.copyOutMs + 20` (`370ms`), memutus transisi keluar teks Liputan7 secara visual saat bertukar antara HEADLINE dan SOT.
- **Perbaikan**: Pilih durasi transisi `SWITCH_DETAIL` secara dinamis berdasarkan `master.broadcastTemplate === "liputan7"`.

#### O-P1-09 — Duplikasi `@keyframes bcc-bar-in` dan `bcc-bar-out` membalik arah animasi keluar ticker BCC
- **Lokasi**: `apps/web/src/broadcast-bcc.css:408-416` vs. `apps/web/src/broadcast-bcc.css:449-457`.
- **Dampak Kontinuitas**: Definisi kedua secara diam-diam menimpa definisi pertama dan membalik `clip-path` animasi keluar ticker (`inset(0 0 0 100%)` tanpa fade opacity).
- **Perbaikan**: Hapus/pisahkan nama `@keyframes` yang bertabrakan agar animasi bar dan ticker BCC memiliki keyframe unik masing-masing.

---

### D. Integrasi WebMCP, Dokumentasi Agent & Cakupan Tes (7 P1)

#### I-P1-01 — `webMcp.ts` `take_graphic({})` menghilangkan `graphicId` wajib (pasti HTTP 400)
- **Lokasi**: `apps/web/src/webMcp.ts:78-90`, `packages/shared/src/index.ts:1844-1850`.
- **Dampak Kontinuitas**: Ketika agen memanggil `take_graphic` tanpa `graphicId`, `webMcp.ts:88-90` mengirim `{}` yang langsung ditolak `liveTakeInputSchema` dengan HTTP 400.
- **Perbaikan**: Jadikan `graphicId` wajib pada skema tool `take_graphic` atau resolusikan dari cue aktif/terpilih sebelum memanggil `/api/live/take`.

#### I-P1-02 — `webMcp.ts` `add_credit_title` membuat cue bertipe `"HEADLINE"` alih-alih `"CREDITS"`
- **Lokasi**: `apps/web/src/webMcp.ts:299` (bandingkan `StoryTable.tsx:32`, `StoryInspector.tsx:33`, `PreviewEditor.tsx:259`, `useKontrolState.ts:476`).
- **Dampak Kontinuitas**: Seluruh UI Studio Console memeriksa `templateType === "CREDITS"`. Credit title yang dibuat melalui WebMCP tersimpan sebagai `"HEADLINE"`, sehingga tidak pernah dikenali atau dirender sebagai credit title di Studio.
- **Perbaikan**: Ganti `templateType: "HEADLINE"` menjadi `templateType: "CREDITS"` di `webMcp.ts:299`.

#### I-P1-03 — Seluruh 6 perintah live di `webMcp.ts` tidak mengirim `Idempotency-Key`
- **Lokasi**: `apps/web/src/webMcp.ts:90, 119, 132, 147, 191, 216`, `apps/web/src/api.ts:36-41`.
- **Dampak Kontinuitas**: `api.ts` mengatur default `idempotent = false` dan keenam pemanggilan live di `webMcp.ts` hanya mengirim 3 argumen, menghilangkan proteksi retry idempoten untuk perintah ON AIR dari agen WebMCP.
- **Perbaikan**: Aktifkan parameter `idempotent = true` (atau terima/teruskan `idempotencyKey`) pada seluruh 6 perintah live di `webMcp.ts`.

#### I-P1-04 — `docs/AI_AGENT_API.md` memuat klaim keamanan keliru untuk `/api/live/stage` dan endpoint `DELETE /api/stories/{id}` yang tidak ada
- **Lokasi**: `docs/AI_AGENT_API.md:77, 101` (bandingkan `apps/server/src/index.ts:156, 251-255`, `apps/worker/src/index.ts:381, 394`).
- **Dampak Kontinuitas**: Agen AI yang mengikuti `AI_AGENT_API.md:101` akan mengira `/api/live/stage` aman tanpa mengubah Program—padahal endpoint tersebut langsung memodifikasi master dan **menghapus lower-third ON AIR**. Selain itu `L77` merujuk `DELETE /api/stories/{id}` (404) alih-alih `DELETE /api/items/{id}`.
- **Perbaikan**: Koreksi `L101` agar secara eksplisit menandai `/api/live/stage` sebagai perintah live yang membersihkan lower-third ON AIR, dan perbaiki `L77` menjadi `DELETE /api/items/{id}`.

#### I-P1-05 — `AGENTS.md` mencontohkan `"format": "SOT"` yang tidak valid & sintaks quote bash rusak
- **Lokasi**: `AGENTS.md:223, 252` (bandingkan `packages/shared/src/index.ts:1360`).
- **Dampak Kontinuitas**: `rundownItemInputSchema` hanya menerima `["PKG", "VO", "LIVE", "READER", "LAINNYA"]`, sehingga agen yang menyalin contoh `AGENTS.md:223` akan mendapat HTTP 400; perintah curl di `L252` (`-d '\''...'\''`) gagal dieksekusi di shell.
- **Perbaikan**: Ganti `"format": "SOT"` dengan format sah (misalnya `"PKG"`/`"LIVE"`) dan perbaiki escaping quote pada contoh curl `L252`.

#### I-P1-06 — Cakupan tes 0% untuk `apps/worker/`
- **Lokasi**: Seluruh `apps/server/tests/` dan `apps/server/src/live.test.ts` (nol referensi ke `apps/worker`).
- **Dampak Kontinuitas**: Seluruh regresi khusus Cloudflare Worker (isolasi sesi, CORS, hibernasi DO, D1/SQLite storage, WebSocket, `/api/sessions`) tidak terdeteksi oleh *test suite* mana pun.
- **Perbaikan**: Tambahkan *integration test suite* khusus `apps/worker/` (menggunakan Miniflare/Vitest) yang memverifikasi paritas 1:1 terhadap Express dan isolasi multi-sesi.

#### I-P1-07 — Cakupan tes 0% untuk `apps/web/src/webMcp.ts`
- **Lokasi**: Seluruh `apps/server/tests/` dan `apps/server/src/live.test.ts` (nol referensi ke `webMcp`).
- **Dampak Kontinuitas**: Bug P1 pada `take_graphic`, `add_credit_title`, dan ketiadaan `Idempotency-Key` lolos ke produksi tanpa satu pun pengujian otomatis.
- **Perbaikan**: Tambahkan unit/contract tests untuk seluruh 10 tool `webMcp.ts` terhadap skema `@newscg/shared` dan mock `api.ts`.

---

## 5. Temuan P2 Terverifikasi (61 Temuan Tinggi — Terdeduplikasi)

### A. Backend, Kontrak SSOT & Paritas Worker (20 P2)

1. **`B-P2-01` — `.passthrough()` & ketidakkonsistenan strictness PATCH (`packages/shared/src/index.ts:1015, 1019, 1158, 1190, 1214, 1216, 1246, 1266, 1306-1316, 1494, 1506, 1522, 1559-1588, 1721-1731`)**: Field typo diterima diam-diam (saat ini `.passthrough()` masih dibutuhkan oleh `Newsroom.tsx:1013` dan `overlayPlayback.ts:75` hingga `B-P2-03` diselesaikan).
2. **`B-P2-02` — Bug fallback role `createFieldReporterGraphic` & guard `name` (`packages/shared/src/index.ts:1162, 1498-1526, 1753-1768, 1830-1842`)**: `showDetail`/`layoutStyle` memeriksa `defaults.role` mentah alih-alih fallback `"Reporter Lapangan"` (`L1765-1767`); pemanggil pustaka langsung dengan `name: ""` memicu `ZodError` (jalur HTTP sudah dijaga `try/catch` di `server/src/live.ts:200, 230` dan `worker/src/liveController.ts:439, 496`).
3. **`B-P2-03` — Field tak terdeklarasi & durasi `CREDITS` tanpa validasi angka (`packages/shared/src/index.ts:5, 316, 1090-1112, 1122-1268`, `RadarBeritaGraphic.tsx:122`, `overlayPlayback.ts:75`, `Newsroom.tsx:1013`)**: `CREDITS` menerima string sembarang hingga 10 karakter pada `totalDuration`/`itemDuration`/`closingDuration`; `LOCATION` dan `SOT` memakai field yang belum dideklarasikan di `fieldSchemas`.
4. **`B-P2-04` — `visualTemplate` terkunci di `"cnn"` (`packages/shared/src/index.ts:15, 336, 350, 1144, 1172, 1206, 1216, 1232, 1264`)**: Menolak `"liputan7"`, `"bcc"`, dan `"radar-berita"` dengan HTTP 400.
5. **`B-P2-05` — Perbedaan normalisasi/hidrasi antara `graphicInputSchema` dan `validateGraphicPatch` (`packages/shared/src/index.ts:1272-1302, 1320-1350`)**: `graphicInputSchema` melakukan *double-parse*, menghasilkan field sparse, dan tidak memanggil `normalizeHeadlineTopicFields()` (sementara tertutupi di batas DB `server/src/db.ts:107, 129, 183` dan `worker/src/storage.ts:273, 344, 457`).
6. **`B-P2-06` — Duplikasi validasi `rundownPatch` & `CUSTOM` timezone (`packages/shared/src/index.ts:300, 1011, 1372-1378, 1464-1492, 1559-1566`, `server/src/index.ts:124`, `server/src/db.ts:146`, `worker/src/index.ts:296`, `worker/src/storage.ts:366`)**: Tidak ada helper `validateRundownPatch` bersama; `broadcastScheduleSchema.timezone` tidak mendukung `"CUSTOM"`.
7. **`B-P2-07` — Tidak ada skema Zod untuk `OverlayEvent` & `SessionSummary`, serta duplikasi varian `CLEAR_ALL` (`packages/shared/src/index.ts:909-930, 1664-1677`, `apps/web/src/overlayPlayback.ts:107-116`)**: `overlayPlayback.ts` harus memakai `(event as any).immediate === false`.
8. **`B-P2-08` — Ketimpangan skema live: `idempotencyKey`, `rundownId`, dan `liveVariantInputSchema` (`packages/shared/src/index.ts:1494, 1596, 1691-1695, 1828-1866`, `server/src/index.ts:198-206, 219-260`)**: `/api/live/stage` dan `/api/live/ticker` menolak/mengabaikan `idempotencyKey` di body (khususnya `liveTickerInputSchema` `strictObject`), `rundownId` di anchor/reporter tidak dibatasi, dan `liveVariantInputSchema` tidak terikat `TemplateType`.
9. **`B-P2-09` — Celah skema cuaca (`packages/shared/src/index.ts:25, 101-127, 184-199, 991`)**: `weatherForecastSchema` tidak memvalidasi `minimum <= maximum` maupun `validAt <= expiresAt`; `getLiputan7WeatherLocations([])` mengembalikan `[]` yang melanggar `.min(1)`; deskripsi `liputan7` masih menyebut BMKG.
10. **`B-P2-10` — `updateLive()` tidak transaksional & `cgRequired: false` tidak diblokir pada berita ON AIR (`apps/server/src/live.ts:289-290`, `server/src/index.ts:155`, `server/src/db.ts:172-176, 195-212`, `worker/src/liveController.ts:584-585`, `worker/src/storage.ts:424-439, 485-512`)**: `markGraphicPushed` dan `saveOnAir` dijalankan terpisah tanpa transaksi; mengubah `cgRequired: false` pada berita yang sedang ON AIR tetap diizinkan.
11. **`B-P2-11` — Race condition pemilihan skema `PATCH /api/live/master` di luar antrean live (`apps/server/src/index.ts:262-271`, `server/src/live.ts:454-467`, `worker/src/index.ts:501-514`)**: `getMasterOverlay()` dibaca sinkron sebelum masuk `queue`, memungkinkan `tickerText` lolos validasi pada transisi `bcc` → `cnn`.
12. **`B-P2-12` — Cacat semantik `Idempotency-Key` (urutan key JSON, cache *rejected promise* & map tak terbatas) (`apps/server/src/live.ts:89-110, 140, 196, 226, 260, 469-481`, `server/src/index.ts:317`, `worker/src/liveController.ts:279-300, 363, 433, 490, 551, 835-851`, `worker/src/index.ts:617-630`)**: `JSON.stringify` peka urutan properti memicu 409 palsu; `applyRundownTicker` men-cache promise gagal 60 detik tanpa memperbarui `live`/`action_logs`; UUID sintetis menumpuk di `Map` tanpa batas ukuran.
13. **`B-P2-13` — Akurasi & cache cuaca: fallback Jakarta diam-diam, `syncAllWeather()` terputus, dan pergeseran UTC +7/+9 jam (`apps/server/src/weather.ts:26-27, 43-47, 59-60, 120-139, 152-212`, `apps/worker/src/weather.ts:29-36, 72-75`)**: Kode `adm4` valid di luar 7 kota default diam-diam menampilkan cuaca Jakarta; `syncAllWeather()` hanya menulis SQLite tanpa mengisi cache memori dan `getWeatherForecast()` tidak membaca SQLite saat online; `timezone=auto` ditambah sufiks `"Z"` menggeser `validAt` 7–9 jam ke depan.
14. **`B-P2-14` — `takeNewsAnchor`/`takeFieldReporter` diam-diam jatuh ke default global jika `rundownId` tidak valid (`apps/server/src/live.ts:199, 229`, `worker/src/liveController.ts:438, 495`)**: Typo atau ID rundown terhapus menayangkan anchor/reporter global tanpa error.
15. **`B-P2-15` — `PUT /api/rundowns/:id/story` menggabungkan (`merge`) alih-alih mengganti (`replace`) `draftFields` (`apps/server/src/db.ts:186-193, 210`, `worker/src/storage.ts:462-479, 508`)**: Field opsional yang sengaja dihapus tetap tertinggal dari versi lama.
16. **`B-P2-16` — `.parse()` tanpa pengaman di `readRundownRow()` dapat melumpuhkan `GET /api/rundowns` secara global (`apps/server/src/db.ts:83-84, 93`, `worker/src/storage.ts:207-208, 216, 234-235, 244`)**: Satu baris korup membuat seluruh daftar rundown gagal HTTP 500.
17. **`B-P2-17` — Worker: intersepsi edge `/api/weather` mematikan cache offline SQLite DO & tanpa Cron/BMKG (`apps/worker/src/index.ts:71-80, 133, 139, 253-263, 658-682`, `worker/src/storage.ts:846-866`, `apps/worker/wrangler.jsonc`)**: Rute cuaca DO menjadi *dead code*.
18. **`B-P2-18` — Worker: header CORS tidak valid (`*` + `Credentials: true`) pada SSE dan respons ter-cache (`apps/worker/src/liveController.ts:274`, `worker/src/index.ts:170-173, 666-670, 686-691`)**.
19. **`B-P2-19` — Worker: upload logo tanpa R2/D1 (risiko batas row SQLite ~2MB), validasi header-only & tanpa guard `Content-Length` (`apps/worker/src/logoUpload.ts:25-32, 94-179`, `worker/src/storage.ts:132-139, 868-893`, `worker/src/index.ts:226-250`)**: Meloloskan file terpotong/APNG dan ukuran SVG non-px dipaksa `800×500`.
20. **`B-P2-20` — Worker: `LIVE_STATE`/WebSocket parity, `setInterval` SSE menghalangi hibernasi DO, hitungan disconnect WS salah, dan kebocoran `master_overlay` sesi baru (`apps/server/src/live.ts:47-79`, `apps/worker/src/liveController.ts:127-218, 261-263`, `worker/src/storage.ts:725-743, 762-763`)**: Sesi baru mewarisi lalu men-snapshot `master_overlay` milik `"default"`; Express tidak mengirim `LIVE_STATE` maupun `/api/live/ws`.

### B. Frontend — Studio Console & Classic UI (17 P2)

1. **`F-P2-01` — Bahaya overload `ArrowLeft`/`ArrowRight` & minimnya kontrol Highlight di `LivePadDeck` (`useKontrolState.ts:837-874`, `LivePadDeck.tsx:85-112`)**: Panah menembak `TAKE`/`CLEAR` live pada cue normal tetapi menggeser preview pada Highlight (dan no-op jika hanya 1 highlight).
2. **`F-P2-02` — `persistDraftIfDirty` menelan kegagalan, korupsi Undo di StrictMode, dan tanpa guard `CREDITS`/`LOCATION` (`useKontrolState.ts:287-304, 317-386, 449-484, 529, 601`)**: `.catch(() => {})` menelan error PATCH saat `TAKE`/`UPDATE`; nested state updater menggandakan riwayat undo; toggle headline menyuntikkan flag ke `CREDITS`/`LOCATION`.
3. **`F-P2-03` — `stagedMaster` terhapus saat refresh, `masterMuted` hilang saat pindah tab/`ALL OUT`, dan mismatch tombol `5` (`useKontrolState.ts:128-130, 157-159, 646-664, 700-709`, `HotkeysModal.tsx:17`)**: `activateAllBranding` tidak menyalakan `showWeather` untuk non-Liputan7.
4. **`F-P2-04` — `applyTickerQuick` memakai tanggal UTC, melewati `onRefresh()` saat partial failure, dan mereset `tickerDraft` tanpa dirty check (`useKontrolState.ts:737-786`, `MasterOverlayDeck.tsx:33-57`)**.
5. **`F-P2-05` — `App.tsx` terkunci permanen di layar loading saat fetch awal gagal & URL basi pada session ID tidak valid (`apps/web/src/App.tsx:212-235, 346-435`)**.
6. **`F-P2-06` — `productionFlow.ts` tidak dipakai Studio, `takeThenAdvance` mati, `/api/live/prepare` tak terpakai, dan unmute Classic memaksa `showLiveBadge: true` (`productionFlow.ts:1-57`, `SimpleProductionEditor.tsx:31, 992-1019`, `useKontrolState.ts:979-981`)**.
7. **`F-P2-07` — `CreateRundownModal` melewati default `selectBroadcastTemplate()`, menelan error PATCH, dan memakai tanggal UTC (`CreateRundownModal.tsx:14-16, 63-66`, `packages/shared/src/index.ts:1049-1080`)**.
8. **`F-P2-08` — Impor JSON di `RundownView` membuat sesi baru tanpa navigasi ke sesi tersebut (`RundownView.tsx:262-282`, `apps/server/src/index.ts:179`)**.
9. **`F-P2-09` — `AiRundownModal` mengarahkan agen ke `POST .../items` yang membuang grafis, tanpa tombol refresh manual, dan dependency sinkronisasi `StoryInspector` kurang lengkap (`AiRundownModal.tsx:14-16`, `RundownView.tsx:417-469`, `StoryInspector.tsx:72-92`)**.
10. **`F-P2-10` — Perpindahan tab meng-*unmount* view (menghapus state), navigasi Settings menghilangkan `storyId`, dan stale closure `onSendToPreview` (`StudioConsole.tsx:76-128`, `App.tsx:373-403`)**: `StudioConsole.tsx:104-107` memanggil `onStoryChange(storyId)` lalu `onSelectTab("kontrol")` secara sinkron sehingga closure lama dapat menimpa `storyId` kembali ke nilai sebelumnya.
11. **`F-P2-11` — `DefaultsSettingsPanel` membocorkan penulisan global vs. sesi, kehilangan `subline`, dan urutan prioritas berbeda dari Kontrol (`DefaultsSettingsPanel.tsx:51-52, 62-70, 161-190`, `useKontrolState.ts:218-228`)**.
12. **`F-P2-12` — `TemplateSettingsPanel` tanpa guard validasi Liputan7, tanpa dirty check, tanpa preview/hapus logo, dan tanpa `tickerSpeed` (`TemplateSettingsPanel.tsx:39-41, 46, 137-146, 241-277`, `Liputan7Settings.tsx:14, 59`)**.
13. **`F-P2-13` — Timer auto-dismiss `StudioToast` tereset setiap 2 detik saat SSE polling + heuristik error terlalu luas (`StudioToast.tsx:9-42`, `App.tsx:277-291, 414, 432`)**.
14. **`F-P2-14` — `StudioHeader` menyembunyikan status disconnect server & menampilkan `"Disalin"` walau clipboard gagal (`StudioHeader.tsx:110-144`, `App.tsx:334-342`)**.
15. **`F-P2-15` — Unhandled rejection di `OutputSettingsPanel` & label toast SOT keliru untuk operasi Highlight (`OutputSettingsPanel.tsx:92`, `App.tsx:314-317`, `RundownView.tsx:309-334, 454-455`)**.
16. **`F-P2-16` — Kesenjangan paritas fitur Studio Console ↔ Classic UI (`App.tsx:1331`, `SimpleProductionEditor.tsx:1320, 1532`, `TemplatePreview.tsx`)**: Studio belum memiliki `BroadcastColorThemePicker`, tautan `/templates/*`, authoring `LOCATION`/`REPORTER` & metadata cerita (`slug`/`format`/`cgRequired`/durasi), rename rundown & jadwal tayang, kill-switch `HOTKEYS: ON/OFF`, live template switch di Kontrol, toggle-back `K` SOT, dan kalkulator durasi Credit Title; Classic belum memiliki multi-sesi Lobby, Duplikat cerita, Undo/Reset/Live Pad/Hotkeys Modal, hold-1s BLACKOUT, dan quick ticker per-rundown.
17. **`F-P2-17` — Guard *unsaved changes* Classic `StoryEditor` mengabaikan seluruh edit grafis/cue (`apps/web/src/Newsroom.tsx:902-917`)**.

### C. Overlay & 4 Template Siaran (12 P2)

1. **`O-P2-01` — Drift Preview Monitor vs. `/output` (`BroadcastGraphic.tsx:483`, `SimpleProductionEditor.tsx:1405`, `BccPreview.tsx:85-95`, `TemplatePreview.tsx:85`)**: Hardcoded `outputFps: 30` dan fallback teks ticker di monitor operator; `BccPreview` menimpa data preview dengan fetch live; `TemplatePreview` memicu remount penuh lewat `key={state.animationKey}`.
2. **`O-P2-02` — Kelas CSS `.cg-all-exit` mati & urutan keluar `liveLayer` tidak seragam saat `CLEAR ALL` (`overlayPlayback.ts:116-137`, `BroadcastGraphic.tsx:49, 160`, `BccGraphic.tsx:33, 159`, `RadarBeritaGraphic.tsx:33, 188`, `Liputan7Graphic.tsx:46`, `broadcast-*.css`)**: TSX memancarkan `.cg-sequential-out` alih-alih `.cg-all-exit`, dan `liveLayer` keluar di Langkah 1 pada BCC/Radar/Liputan7 vs. Langkah 3 pada CNN.
3. **`O-P2-03` — Isolasi cue `useLayerPresence(..., contentKey)` hilang di CNN dan BCC (`BroadcastGraphic.tsx:65, 80, 120, 123, 124`, `BccGraphic.tsx:49, 64, 105, 110, 113`)**: Transisi antar-cue berisiko menyisakan state animasi cue sebelumnya (Radar Berita sudah penuh di `L50, 66, 109, 120, 123`).
4. **`O-P2-04` — Ketimpangan logo kustom (`logoImage` vs `programLogoImage`) (`BroadcastGraphic.tsx:323-324`, `BccGraphic.tsx:298-305`, `Liputan7Graphic.tsx:119`, `RadarBeritaGraphic.tsx:325`)**: Liputan7 hanya membaca `programLogoImage`, sedangkan BCC hanya membaca `logoImage`.
5. **`O-P2-05` — `master.brandText` tidak pernah dirender di seluruh 4 template (`BroadcastTicker.tsx:23, 73-77`, `BroadcastGraphic.tsx`, `BccGraphic.tsx`, `Liputan7Graphic.tsx`, `RadarBeritaGraphic.tsx`)**.
6. **`O-P2-06` — Badge `LIVE` solo menumpuk headline di Radar Berita (`RadarBeritaGraphic.tsx:194, 223-225`, bandingkan `BccGraphic.tsx:196-198`)**: Tidak menyisakan `cg-logo-space`.
7. **`O-P2-07` — `CREDITS` tanpa animasi keluar teks di CNN/Liputan7/BCC dan tanpa override palet `studio-*` (`CreditTitlePlate.tsx:29-32, 81, 89`, `broadcast-radar-berita.css:399`, `broadcast-bcc.css:182, 598`, `broadcast-motion.css:134-136, 208-211`)**.
8. **`O-P2-08` — Liputan7 tidak memanggil `normalizeHeadlineTopicFields()` & tidak merender ghost preview `[T]` (`Liputan7Graphic.tsx:25, 30, 50, 106`)**: Field legacy `headlineLabel` gagal terkonversi ke tab topik di Liputan7.
9. **`O-P2-09` — Perbedaan format & animasi widget cuaca lintas-template (`BroadcastWeather.tsx:21`, `useWeatherForecast.ts:18`, `Liputan7Graphic.tsx:122-125`, `BroadcastGraphic.tsx:296`, `RadarBeritaGraphic.tsx:211`)**: Liputan7 menampilkan rentang `{min}–{max}°C` beranimasi, sementara 3 template lain hanya `{temperature}°C` tanpa transisi kota.
10. **`O-P2-10` — Penanganan scaling & sinkronisasi viewport/session (`OverlayWindow.tsx:64`, `StudioMonitor.tsx:77-88`, `broadcast-radar-berita.css:170, 383, 635`)**.
11. **`O-P2-11` — Celah animasi/layout CSS tambahan terkonfirmasi pada `BroadcastGraphic.tsx:419` dan `BccGraphic.tsx:141` (`OVL-P2-1..10`)**.
12. **`O-P2-12` — Inkonsistensi penentuan timing/kelas exit antar-stylesheet (`broadcast-motion.css:134-136, 208-211`, `broadcast-bcc.css:182, 598`, `broadcast-radar-berita.css:170, 383, 635`)**.

### D. Integrasi WebMCP, vMix, Dokumentasi & Uji Otomatis (12 P2)

1. **`I-P2-01` — `webMcp.ts` `create_rundown` mengarang ticker tak diminta bertanggal hari ini (`apps/web/src/webMcp.ts:245-255`)**.
2. **`I-P2-02` — `webMcp.ts` `update_live_graphic` gagal pada virtual anchor/reporter & menghilangkan field SOT/REPORTER/CREDITS (`apps/web/src/webMcp.ts:107-122`)**.
3. **`I-P2-03` — `webMcp.ts` `update_master_overlay` menghilangkan beberapa field master & catatan global ticker `radar-berita` (`apps/web/src/webMcp.ts:156-169`)**.
4. **`I-P2-04` — Skrip ekspor vMix tidak portabel & tertinggal di CNN (`scripts/*_vmix_*.py`)**: Hardcoded `~/Documents/News-Vmix`, `os.environ['TEMP']`, dan drift terhadap `manifest.json`.
5. **`I-P2-05` — Tabel hotkey `README.md:155-157` bertentangan dengan `productionFlow.ts:13-18` & `productionEditor.test.tsx:451`**.
6. **`I-P2-06` — `docs/LIPUTAN7_TEMPLATE.md:40` masih menyebut BMKG alih-alih Open-Meteo**.
7. **`I-P2-07` — `docs/AI_AGENT_API.md:92, 139-148` menyebut 9 alih-alih 10 tool WebMCP dan melewatkan dukungan SVG serta beberapa rute API**.
8. **`I-P2-08` — Template `radar-berita` terlewat di berbagai dokumen panduan (`docs/*`, `README.md`)**.
9. **`I-P2-09` — Tidak ada pengujian otomatis untuk auto-clear `CREDITS` (`INT-TEST-P2-3`)**.
10. **`I-P2-10` — Tidak ada pengujian HTTP/SSE untuk template `radar-berita` (`INT-TEST-P2-4`)**.
11. **`I-P2-11` — Tidak ada pengujian WebSocket & isolasi sesi untuk `StudioConsole`/`App.tsx` (`INT-TEST-P2-5`)**.
12. **`I-P2-12` — Tidak ada pengujian otomatis yang memvalidasi contoh payload dokumentasi terhadap skema Zod (`INT-TEST-P2-6`)**.

---

## 6. Temuan P3 Terverifikasi (35 Temuan Cleanup, Dead Code & Drift Dokumen)

### A. Backend & SSOT (18 P3)
- **SSOT (`packages/shared/src/index.ts`, `package.json`)**:
  1. `calculateCreditDurations` (`L591-624`) dapat menghasilkan `itemDurationSec` negatif atau perilaku aneh pada `entryCount === 0`.
  2. `creditsBroadcastPreset` (`L346`) membekukan tahun saat *module load* alih-alih saat pembuatan cue.
  3. `selectBroadcastTemplate`/`selectBroadcastColorTheme`/`hasVisibleMasterLayers` (`L887-905, 1034-1037, 1049-1082`) menyisakan flag basi antar-template.
  4. JSDoc `getLiputan7WeatherFrame` (`L251-266`) tidak cocok dengan urutan fase aktual.
  5. Drift tipe tulisan tangan `RundownItem`/`Rundown` vs. skema Zod (`L1360, 1618-1636, 1898-1908`).
  6. Campuran idiom Zod v3/v4, tidak ada skrip `test` lokal di `packages/shared/package.json`, dan `apiIdSchema` (`L1826`) tanpa batas panjang maksimum.
- **Express & Shared Backend (`apps/server/src/`)**:
  7. SSE `/api/live/stream` (`live.ts:47-87`, `index.ts:289-304`): subscriber mati tidak dihapus saat write gagal; `keepAlive` menulis tanpa `try/catch`/`res.destroyed`; `SYNC` dapat memancarkan `{ onAir: true, graphic: null }` jika `on_air_state` yatim.
  8. State memori basi di `live.ts` (`L132-137, 189, 441`): penghapusan grafis tidak membersihkan `selectedGraphicId`; `setStage` tidak mereset field in-memory `live.onAir*`; gagal `take()` mengembalikan `actualOverlayInputGuid: null` walau grafis lain sedang ON AIR.
  9. CRUD grafis (`db.ts:181-194`) tidak memanggil `touch(rundownId)`, membuat urutan `ORDER BY updated_at DESC` basi.
  10. Drift `agentApi.ts` (`L15, 69, 84, 209, 229-235`; juga diimpor Worker `worker/src/index.ts:36, 699-704`): `BccMasterPatch` tidak direferensikan oleh `PATCH /api/live/master`; `L209` lupa menyebut `radar-berita`; `creditsBroadcastPreset` diimpor namun tak dipakai; tidak mendokumentasikan `/api/sessions`, `/api/live/ws`, maupun header sesi.
  11. `syncAllWeather()` & `setInterval` 15 menit tanpa `.unref()` tetap berjalan saat `NODE_ENV === "test"` (`index.ts:29-30`); fallback offline non-OK/catch di `weather.ts:44-45, 132-135` tidak memperbarui `fetchedAt`/`retryAfter` sehingga terus menembak upstream gagal.
  12. `/uploads` (`index.ts:51`) menyajikan SVG tanpa header `Content-Security-Policy: sandbox` atau `X-Content-Type-Options: nosniff`; file logo lama menumpuk tanpa pembersihan.
  13. `takeVariantLive()` (`live.ts:305-351`) tidak memvalidasi kecocokan `templateType` (mengizinkan flag headline pada `CREDITS`/`LOCATION`).
  14. Inkonsistensi pewarisan `newsAnchor`/`reporter` (`db.ts:81-84, 119-120, 147-152`) antara salinan beku saat `createRundown` vs. fallback dinamis saat `updateRundown(..., null)`, serta `action_logs` (`db.ts:39-43, 283-289`) tanpa batas retensi.
- **Khusus Worker (`apps/worker/src/`)**:
  15. Rute Markdown (`worker/src/index.ts:92-99, 705-716`) tanpa header CORS.
  16. `decodeURIComponent` tanpa `try/catch` (`worker/src/index.ts:210, 285, ...`) menghasilkan HTTP 500 pada URL cacat.
  17. Metode `HEAD` mengembalikan 404 (`worker/src/index.ts:209, 654`).
  18. Divergensi minor (`readJsonBody` mengabaikan `Content-Type`, keepalive 25s vs. 15s, prefix `[sid]` & pruning `action_logs`, field `runtime` pada `/api/health`, pesan 4xx mentah, bottleneck singleton DO `"default"`).

### B. Frontend — Studio Console & Classic UI (10 P3)
1. **Dead code 2.041 baris**: `apps/web/src/StudioConsole.tsx` (**1.532 baris**) dan `apps/web/src/SessionsLobby.tsx` (**509 baris**) di root `src/` sama sekali tidak diimpor (`App.tsx:34-35` mengimpor `./studio/*`).
2. `KontrolView.tsx:104-142`: listener drag panel tanpa `pointercancel` dan tanpa cleanup saat unmount.
3. `SwitcherColumn.tsx:100-117` & `useKontrolState.ts:788-819`: hold blackout tanpa `onTouchCancel`, tanpa deduplikasi RAF, dan tanpa dukungan keyboard.
4. `useKontrolState.ts:1030` (`JSON.stringify` peka urutan key), `KontrolView.tsx:220` (timer durasi tereset saat `UPDATE`), `KontrolView.tsx:337-343` (klik tab mereset highlight cue), `PreviewEditor.tsx:303-310` (nama `REPORTER` berlabel `"Nama Narasumber"`).
5. `App.tsx:437-442, 512-515`: `status.kind` (`"bad" | "ok" | "mock"`) tidak pernah cocok dengan `"live"`/`"ready"`, membuat LED topbar Classic statis kuning.
6. `RundownView.tsx:118-119` (`-COPY`/`(Salinan)` tidak dibatasi panjang), `StoryInspector.tsx:174-177` (`closingText` 200 karakter disalin ke `story.title` 120 karakter), silent skip saat field wajib kosong.
7. `RundownView.tsx:371` (tanggal UTC), `RundownTickerBar.tsx:76-78` (slider 55–120 vs. backend 30–250), `L40-51` (menyalin judul `CREDITS` dan hanya highlight pertama).
8. `HotkeysModal.tsx:3-20` (tidak mencantumkan `?` dan mengabaikan `item.group`), modal Studio tidak tutup dengan `Escape`, styling tombol hapus nonaktif di `SessionsLobby.tsx:289-296`.
9. `routing.ts:44, 109` (`decodeURIComponent` tanpa pengaman), `routing.ts:124` (`search.includes("overlay=1")`), `uiPreferences.ts` (tanpa listener `storage` lintas-tab), `StudioMonitor.tsx:34` (skala awal `0.3`).
10. Cleanup Classic/Helper: import/prop tak terpakai & `copyAiPromptQuick` mati di `Newsroom.tsx:183`, cabang tak terjangkau di `Liputan7Settings.tsx:22-23`, `uiPreferences.ts:21` me-default tes jsdom ke `"classic"`, serta duplikasi helper clipboard/upload logo/metadata template.

### C. Overlay, Template & Dokumentasi (7 P3)
1. **Overlay/Templates (`OVL-P3-1..4`)**: Dead code/duplikasi kecil di `BroadcastGraphic.tsx:55, 147, 358-369`, `BccGraphic.tsx:39, 146`, `Liputan7Graphic.tsx:26, 40`, `RadarBeritaGraphic.tsx:41`, `TemplatePreview.tsx:14, 20, 95`; `@media (prefers-reduced-motion: reduce)` hanya ada di `broadcast-cnn.css:123-125` (absen di Liputan7, BCC, dan Radar Berita) serta minor CSS di `broadcast-cnn.css:65-68`.
2. **Dokumentasi (`INT-DOC-P3s`)**: Pohon direktori monorepo kedaluwarsa, jumlah tipe `OverlayEvent` di dokumen tidak cocok dengan implementasi, dan pembersihan `README.md`/`.env.example`.

---

## 7. Peta Jalan Remediasi Bertahap

### Batch 1 — Keamanan Siaran, Integritas Data & Blocker Kritis (Seluruh P1)
*Target: menutup seluruh risiko ON AIR, kegagalan HTTP 400/data loss pasti, dan celah keamanan publik sebelum perubahan fitur baru.*

1. **Kontrak & Backend Live Safety**:
   - Validasi dan merge `options.fields` dengan `fieldSchemas[templateType]` pada `take()` & `updateLive()` di Express dan Worker (`B-P1-01`).
   - Perketat validasi URL `logoImage`/`programLogoImage` (`B-P1-02`).
   - Perbaiki kepemilikan ticker lintas-template (`cnn`/`liputan7` ↔ `bcc`/`radar-berita`), guard `applyRundownTicker`, dan cegah `clearAllLive` menghapus `tickerText` global (`B-P1-03`, `B-P1-04`).
   - Perbaiki isolasi sesi Worker (`saveStory`, `DELETE /api/rundowns/:id`, persistensi DO untuk `idempotency`/`selectedBySession`) dan kunci allowlist CORS Worker (`B-P1-05`, `B-P1-06`, `B-P1-08`, `B-P1-09`); tambahkan dukungan `session_id` + `GET /api/sessions` di Express (`B-P1-07`).
2. **Blocker Alur Operator Studio & Classic**:
   - Perbaiki `StoryInspector.tsx:169` (`"standard"` → `"story"`), arahkan *Tambah Berita*/*Duplikat* ke `PUT /api/rundowns/:id/story`, perbaiki sinkronisasi mode Highlight, dan sambungkan `DefaultsSettingsPanel` (`F-P1-06`..`F-P1-09`).
   - Perbaiki `liveStream.ts` replay `SYNC` basi, pasang `onEvent` di `App.tsx`, nonaktifkan hotkey saat modal terbuka + guard `e.repeat`, perbaiki draft inline Anchor/Reporter, dan buka akses seluruh cue di `StoryCueList` + guard tombol `UPDATE` (`F-P1-01`..`F-P1-05`).
   - Pertahankan sesi aktif saat pindah Studio ↔ Classic, perbaiki `TICKER SEGERA` Classic di `cnn`/`liputan7`, sinkronkan toggle `showLogo`/`showProgramLogo`, dan buka konfigurasi `weatherLocations` untuk semua template (`F-P1-10`..`F-P1-13`).
3. **Blocker Visual 4 Template & Integrasi Agen**:
   - Perbaiki offset 62px & `@keyframes` ganda BCC, `showDetail="false"` CNN/BCC, `BREAKING` di Liputan7/CNN/BCC, `LIVE` solo Liputan7, `paragraph`/`SOT`/`location` parity, dan timing `SWITCH_DETAIL` Liputan7 (`O-P1-01`..`O-P1-09`).
   - Perbaiki `webMcp.ts` (`take_graphic`, `add_credit_title`, `Idempotency-Key`) dan koreksi dokumentasi kritis di `docs/AI_AGENT_API.md` & `AGENTS.md` (`I-P1-01`..`I-P1-05`).

### Batch 2 — Kontinuitas Lintas-Lapisan, Cuaca, Paritas & Cakupan Tes (P2)
*Target: menuntaskan race condition, keakuratan cuaca, paritas Express/Worker/Studio/Classic, dan jaring pengaman tes otomatis.*

1. **Transaksi, Queue & Cuaca**:
   - Bungkus `updateLive()` dalam transaksi, blokir `cgRequired: false` pada berita ON AIR, pindahkan pemilihan skema `PATCH /api/live/master` ke dalam `queue`, kanonisasi key JSON pada `Idempotency-Key`, perbaiki `PUT story` agar *replace* penuh, buat `readRundownRow` toleran data korup, dan tolak `rundownId` tidak valid pada Anchor/Reporter (`B-P2-10`..`B-P2-16`).
   - Perbaiki layanan cuaca: hilangkan fallback diam-diam ke Jakarta untuk `adm4` tak dikenal, hubungkan `syncAllWeather()` ke cache memori + `master.weatherLocations`, perbaiki parsing timezone `validAt`, dan satukan jalur cuaca/CORS/logo Worker (`B-P2-13`, `B-P2-17`..`B-P2-20`).
2. **Kontinuitas UI Studio & Paritas Template**:
   - Pertahankan state tab Studio (hindari unmount destruktif), perbaiki `onSendToPreview` stale closure, `CreateRundownModal` default template, `StudioToast` memoized `onClose`, `StudioHeader` status disconnect/copy, dan guard *unsaved changes* Classic (`F-P2-01`..`F-P2-17`).
   - Selesaikan paritas 4 template: `useLayerPresence(..., contentKey)` di CNN/BCC, konsistensi `logoImage`/`programLogoImage`, badge `LIVE` solo Radar Berita, animasi keluar `CREDITS`, dan `normalizeHeadlineTopicFields` di Liputan7 (`O-P2-01`..`O-P2-12`).
3. **Pengujian Otomatis (Mengunci Hasil Batch 1 & 2)**:
   - Bangun test suite untuk `apps/worker/` (`I-P1-06`) dan `apps/web/src/webMcp.ts` (`I-P1-07`), ditambah tes auto-clear `CREDITS`, `radar-berita` HTTP/SSE, `StudioConsole` WS/sesi, serta validasi contoh dokumentasi (`I-P2-09`..`I-P2-12`).

### Batch 3 — Cleanup, Dead Code, Hardening & Dokumentasi (P3)
*Target: memangkas beban pemeliharaan, merapikan hygiene resource, dan menyelaraskan dokumentasi.*

1. **Hapus Dead Code & Duplikasi**: Hapus `apps/web/src/StudioConsole.tsx` (1.532 baris) dan `apps/web/src/SessionsLobby.tsx` (509 baris) di root, `copyAiPromptQuick` dan cabang mati di Classic, serta konsolidasikan helper clipboard/upload/template (`F-P3-01`, `F-P3-10`).
2. **Hardening & Resource Hygiene**: Tambahkan header `CSP: sandbox` + `nosniff` untuk `/uploads`, kebijakan retensi `action_logs` dan pembersihan file logo yatim, `touch(rundownId)` pada CRUD grafis, cleanup listener SSE & drag/hold UI, serta `.unref()` + guard `NODE_ENV === "test"` untuk interval cuaca (`B-P3-07`..`B-P3-14`, `F-P3-02`..`F-P3-09`).
3. **Sinkronisasi OpenAPI, vMix & Dokumentasi**: Perbarui `agentApi.ts` (`BccMasterPatch`, `radar-berita`, `/api/sessions`, `/api/live/ws`), lengkapi `@media (prefers-reduced-motion: reduce)` di 3 template lainnya, portabilitaskan skrip `scripts/*_vmix_*.py`, dan mutakhirkan `README.md`, `docs/LIPUTAN7_TEMPLATE.md`, serta `docs/AI_AGENT_API.md` (`B-P3-10`, `I-P2-04`..`I-P2-08`, `O-P3-01`, `I-P3-02`).

# Snapoose Pro — API Desktop

Endpoint untuk aplikasi desktop booth (Electron): instalasi perangkat, sinkronisasi frame, cek voucher, payment QRIS, session foto, dan heartbeat. Diperbarui pada **22 Desember 2026**.

Aturan umum (base URL, format respons, format error, validasi) ada di [API.md](API.md). Endpoint dashboard ada di [API-dashboard.md](API-dashboard.md); halaman yang dibuka pelanggan setelah scan QR ada di [API-public.md](API-public.md).

### Daftar isi

- [Ringkasan endpoint](#1-ringkasan-endpoint)
- [Header dan device token](#2-header-dan-device-token)
- [Instalasi desktop](#3-instalasi-desktop)
- [Sinkronisasi frame](#4-sinkronisasi-frame)
- [Payment](#5-payment)
- [Session](#6-session)
- [Heartbeat](#7-heartbeat)
- [Alur pengujian manual](#8-alur-pengujian-manual-di-postman)
- [Batasan implementasi](#9-batasan-implementasi)

## 1. Ringkasan endpoint

| Method | Path                     | Akses                         | Status | Message sukses                                        | Isi `data`                                          |
| ------ | ------------------------ | ----------------------------- | ------ | ----------------------------------------------------- | --------------------------------------------------- |
| POST   | `/auth/login`            | Public                        | 201    | Login successful                                      | `{ user, encryptedToken }` (lihat [dashboard](API-dashboard.md#login--post-authlogin)) |
| GET    | `/private/desk`          | Device token                  | 200    | Protected device endpoint accessed successfully       | String `hello device` (cek token)                   |
| POST   | `/desk/install`          | User token + `X-DEVICE-ID`    | 201    | Desktop Installation successfully                     | `{ products, encryptedTokenDevice }`; tiap product berisi `frames` |
| GET    | `/desk/sync`             | Device token                  | 200    | Desktop synchronize data successfully                 | `null` atau array frame                             |
| POST   | `/voucher/validate`      | Device token                  | 201    | Voucher is valid                                      | `{ id, discountPercent, mode, voucherCode }`        |
| POST   | `/payment`               | Device token                  | 201    | Payment request processed                             | Payment                                             |
| GET    | `/payment/:id/status`    | Device token                  | 200    | Payment status retrieved successfully                 | Payment                                             |
| POST   | `/payment/:id/cancel`    | Device token                  | 201    | Payment canceled successfully                         | Tidak ada                                           |
| POST   | `/payment/webhook`       | Public (dipanggil Midtrans)   | 200    | Webhook successfully                                  | `{ received: true }`                                |
| POST   | `/session/:id`           | Device token                  | 201    | Session Photo has been processed                      | Session + `downloadUrl` + `uploads`; `:id` = ID payment |
| PATCH  | `/session/:id/complete`  | Device token                  | 200    | Session Photo has completed                           | Tidak ada; `:id` = ID session                       |
| PATCH  | `/session/:id/heartbeat` | Device token                  | 200    | Request completed successfully                        | Tidak ada; `:id` = ID session                       |

Alur utama:

```text
login operator → POST /desk/install → (simpan device token)
GET /desk/sync (polling)
POST /voucher/validate (opsional, saat pelanggan mengetik kode)
POST /payment → GET /payment/:id/status (polling) → PAID
                └─ pelanggan batal → POST /payment/:id/cancel
POST /session/{paymentId} (+ frameId) → { downloadUrl, uploads }
  → PATCH /session/{sessionId}/heartbeat (berkala)
  → PUT file ke uploads[].url (langsung ke R2)
  → PATCH /session/{sessionId}/complete → tampilkan QR dari downloadUrl
```

## 2. Header dan device token

Semua endpoint desktop selain install memakai device token:

```http
Authorization: Bearer <device token>
X-DEVICE-ID: DEVICE-JKT-001
```

Header `X-DEVICE-ID` **tetap wajib dikirim** desktop di setiap request. Controller tidak lagi membacanya (kecuali `POST /desk/install`), tetapi guard memakainya untuk memastikan token dipakai dari perangkat yang sama.

`X-DEVICE-ID` tidak pernah disimpan apa adanya. Backend menyimpan dan membandingkan hash `HMAC-SHA256(X-DEVICE-ID, SECRET_HASH)` (hex). Hash ini yang disimpan di `booths.serialNumber` dan menjadi `sub` device token. Variabel `SECRET_HASH` wajib ada; tanpa itu server gagal start. **Mengganti `SECRET_HASH` membuat semua device token yang ada tidak berlaku**, dan setiap desktop harus install ulang.

Guard memeriksa, berurutan:

1. Token dapat didekripsi dan JWT valid, jika tidak `401 Invalid or expired authentication token`.
2. Token bertipe `device`, jika tidak `403 This endpoint requires a device token`.
3. `X-DEVICE-ID` ada dan tidak kosong setelah trim, jika tidak `401 X-DEVICE-ID is required`.
4. `HMAC(X-DEVICE-ID)` sama dengan `sub` token, jika tidak `401 X-DEVICE-ID does not match the token`.
5. Token memuat `jti` dan `tenantId`, jika tidak `401 Invalid device token`.
6. Booth dengan tenant, `serialNumber = HMAC(X-DEVICE-ID)`, dan `device_token_id = jti` ada dan aktif, jika tidak `401 Device token has been revoked`.

Untuk memastikan device token dan `X-DEVICE-ID` sudah benar, panggil `GET /private/desk`; respons `200` berisi `data: "hello device"`.

Tenant dan booth selalu diambil dari payload token (`tenantId`, `boothId`), bukan dari body.

### Device token

- Diterbitkan oleh `POST /desk/install`. Tidak expired.
- Aktif selama booth masih aktif, `serialNumber` booth sama dengan hash `X-DEVICE-ID`, dan `device_token_id` booth sama dengan `jti` token.
- Pencabutan: install ulang (token lama otomatis tidak berlaku), set `booths.device_token_id` menjadi `NULL`, nonaktifkan booth melalui `PATCH /booth/:id` body `{ "isActive": false }`, atau pindahkan booth ke lokasi lain melalui `PATCH /booth/:id` body `{ "locationId": "..." }`.
- Jika booth dipindah lokasi, `serialNumber` dan `device_token_id` booth dikosongkan. Semua request berikutnya dijawab `401 Device token has been revoked`; desktop harus menampilkan layar instalasi dan menjalankan `POST /desk/install` lagi dengan lokasi baru. Dashboard menolak pemindahan (`409`) selama booth masih memproses payment atau session.
- Simpan device token di penyimpanan aman Electron (misalnya `safeStorage`), bukan di file teks biasa. Token yang dicuri saja tidak cukup untuk memanggil API karena guard juga meminta `X-DEVICE-ID` yang benar; tetapi jika keduanya bocor, pencabutan hanya bisa dilakukan dengan cara di atas.

## 3. Instalasi desktop

### `POST /desk/install`

Mengikat perangkat ke satu booth, mengembalikan katalog aktif booth tersebut, dan menerbitkan device token. Dipanggil sekali saat setup oleh operator yang sudah login.

```http
Authorization: Bearer <encryptedToken user hasil /auth/login>
X-DEVICE-ID: DEVICE-JKT-001
Content-Type: application/json
```

| Input                | Tipe   | Perilaku                                                                       |
| -------------------- | ------ | ------------------------------------------------------------------------------ |
| Header `X-DEVICE-ID` | string | Wajib, maksimal 50 karakter setelah trim; disimpan sebagai hash HMAC di `booths.serialNumber` |
| Body `locationId`    | string | Wajib, UUID v4. Booth harus berada di location ini                             |
| Body `boothId`       | string | Wajib, UUID v4. Booth harus milik tenant token dan aktif                       |

```json
{
  "locationId": "ce73d7c7-0b08-4a0b-a47e-42d17de00ac3",
  "boothId": "f9aef8b8-0e38-4c7a-9d83-d55ff2940ee7"
}
```

Langkah backend:

1. Validasi `X-DEVICE-ID`.
2. Cari booth berdasarkan `boothId`, tenant token, `locationId`, dan `isActive = true`.
3. Buat `jti` baru: HMAC dari 32 byte acak. Hitung hash `X-DEVICE-ID` dengan `SECRET_HASH`.
4. Dalam satu transaction: lepas hash perangkat ini dari booth lain (jika perangkat pindah booth), lalu simpan `serialNumber` (hash) dan `device_token_id` (`jti`) baru di booth terpilih.
5. Ambil product aktif yang terhubung ke booth (`product_booths`), lalu frame aktif yang terhubung ke tiap product (`product_frames`), dan kelompokkan frame per product. Voucher **tidak** dikirim ke desktop; pelanggan mengetik kode voucher.
6. Terbitkan device token (payload `type: device`, `sub` = hash `X-DEVICE-ID`, `tenantId`, `boothId`, `userId`, `jti`).

Respons `201`:

```json
{
  "message": "Desktop Installation successfully",
  "statusCode": 201,
  "data": {
    "products": [
      {
        "id": "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f",
        "tenantId": "b86c550a-1acc-430f-8e71-969b3e3abe0f",
        "name": "Photo Session",
        "price": "28000.00",
        "includedPrintQuantity": 1,
        "isActive": true,
        "frames": [
          {
            "id": "3d944665-b5b8-4b5c-b89d-f747e8ec1858",
            "name": "Classic Four Photos",
            "frameType": "STANDARD",
            "canvasWidth": 1200,
            "canvasHeight": 1800,
            "captureCount": 4,
            "overlayUrl": "tenants/b86c550a-1acc-430f-8e71-969b3e3abe0f/frames/example-frame.png",
            "slots": [{ "x": 60, "y": 80, "width": 530, "height": 707, "photoIndex": 1, "color": "#E91E63", "rotation": 0 }],
            "isActive": true,
            "validFrom": null,
            "validUntil": null
          }
        ]
      }
    ],
    "encryptedTokenDevice": "<device token>"
  }
}
```

Contoh di atas diringkas; product dan frame berisi seluruh kolom schema (termasuk `code`, audit user, dan timestamp).

Nama field token adalah **`encryptedTokenDevice`**, berbeda dengan `encryptedToken` pada login.

Field `frames` tingkat atas **sudah dihapus**. Frame sekarang berada di dalam masing-masing product (`products[].frames`), sehingga desktop bisa langsung menampilkan frame yang sesuai dengan paket yang dipilih pelanggan.

- Tanpa pagination. Produk **tidak memiliki `validAtBooths`**. `price` berupa string desimal.
- Product tanpa frame tetap muncul dengan `frames: []`.
- Frame yang terhubung ke beberapa product muncul di **setiap** product tersebut (data yang sama berulang).
- Frame mencakup normal dan custom tanpa pengecekan periode berlaku, dan tidak diurutkan secara khusus.

| Status | Message                                                              | Penyebab                                                    |
| ------ | -------------------------------------------------------------------- | ----------------------------------------------------------- |
| 400    | `X-DEVICE-ID is required`                                            | Header tidak ada / kosong                                   |
| 400    | `X-DEVICE-ID must not exceed 50 characters`                          | Header terlalu panjang                                      |
| 400    | Array pesan validasi                                                 | `locationId`/`boothId` tidak ada atau bukan UUID v4         |
| 403    | `Device token is not allowed for this endpoint`                      | Memakai device token, bukan user token                      |
| 404    | `Booth was not founded, inactive, or outside the selected locations` | Booth tidak ada, nonaktif, milik tenant lain, atau beda location |

## 4. Sinkronisasi frame

### `GET /desk/sync`

Dipanggil desktop secara berkala untuk mengetahui apakah daftar frame berubah. Tanpa body dan query.

Dashboard menandai `catalogues.frame_sync_at = true` ketika frame dibuat, ketika frame diubah lewat `PATCH` (field apa pun), dan ketika `PATCH` product mengirim `boothIds` atau `isActive`. Endpoint ini:

1. Memastikan booth token masih ada dan aktif.
2. Dalam satu transaction, mengubah `frame_sync_at` dari `true` menjadi `false` secara atomik (`UPDATE ... WHERE frame_sync_at = true RETURNING`).
3. Jika tidak ada baris yang berubah → `data: null` (tidak ada perubahan).
4. Jika berubah → `data` berisi **seluruh** frame aktif milik tenant yang terhubung ke product aktif di booth token, sebagai array datar (setiap frame sekali).

Bentuk respons sync **berbeda** dengan install: sync mengembalikan array frame datar tanpa informasi product, sedangkan install mengelompokkan frame per product. Desktop yang menampilkan frame per product perlu memanggil install ulang (atau menunggu sync diseragamkan) untuk memperbarui pasangan product ↔ frame.

Tidak ada perubahan:

```json
{
  "message": "Desktop synchronize data successfully",
  "statusCode": 200,
  "data": null
}
```

Ada perubahan:

```json
{
  "message": "Desktop synchronize data successfully",
  "statusCode": 200,
  "data": [
    {
      "id": "3d944665-b5b8-4b5c-b89d-f747e8ec1858",
      "tenantId": "b86c550a-1acc-430f-8e71-969b3e3abe0f",
      "code": "FRM-1",
      "name": "Classic Four Photos",
      "frameType": "STANDARD",
      "canvasWidth": 1200,
      "canvasHeight": 1800,
      "isActive": true,
      "overlayUrl": "tenants/b86c550a-1acc-430f-8e71-969b3e3abe0f/frames/example-frame.png",
      "slots": [{ "x": 60, "y": 80, "width": 530, "height": 707, "photoIndex": 1, "color": "#E91E63", "rotation": 0 }],
      "captureCount": 4,
      "validFrom": null,
      "validUntil": null,
      "createdAt": "2026-10-17T03:00:00.000Z",
      "updatedAt": "2026-10-17T03:00:00.000Z",
      "createdBy": "9d9b3c91-1dc1-4bed-8678-71c2e2fc7484",
      "updatedBy": "9d9b3c91-1dc1-4bed-8678-71c2e2fc7484"
    }
  ]
}
```

Panduan desktop:

- `null` → pertahankan daftar frame lokal.
- Array (termasuk `[]`) → **ganti seluruh** daftar frame lokal dengan isi array. `[]` berarti booth ini sekarang tidak punya frame aktif.
- Saat aplikasi start, ambil katalog penuh (data install tersimpan, atau install ulang); jangan hanya mengandalkan endpoint ini, karena flag yang sudah di-reset tidak bisa diulang jika respons hilang di jaringan.
- `overlayUrl` berisi key R2; sambungkan dengan domain publik R2 untuk mengunduh gambar frame.
- Product dan voucher belum punya endpoint sync.

| Status | Message                                                              | Penyebab                         |
| ------ | -------------------------------------------------------------------- | -------------------------------- |
| 404    | `Booth was not found, is inactive, or does not belong to this tenant` | Booth token tidak ditemukan/nonaktif |

**Penting:** flag `frame_sync_at` saat ini berlaku **per tenant**, bukan per booth. Jika satu tenant punya lebih dari satu booth, hanya booth pertama yang polling setelah perubahan yang menerima daftar frame baru. Lihat [batasan](#9-batasan-implementasi).

## 5. Payment

Pembayaran QRIS melalui Midtrans Core API. `POST /payment`, `GET /payment/:id/status`, dan `POST /payment/:id/cancel` dipanggil aplikasi desktop dengan device token; `POST /payment/webhook` dipanggil Midtrans. Tidak memakai WebSocket: desktop melakukan polling ke endpoint status.

```http
Authorization: Bearer <device token>
X-DEVICE-ID: DEVICE-JKT-001
```

Tenant dan booth selalu diambil dari device token, bukan dari body.

### Status payment

| `paymentStatus` | Arti                                                                  | Final? |
| --------------- | --------------------------------------------------------------------- | ------ |
| `PENDING`       | Menunggu pembayaran. Normalnya `qrString` terisi                      | Tidak  |
| `PAID`          | Sudah dibayar (Midtrans `settlement`), atau total Rp0 karena voucher  | Ya     |
| `EXPIRED`       | QR kedaluwarsa (Midtrans `expire`), atau dibatalkan desktop setelah `expiresAt` lewat. Kuota voucher dikembalikan | Ya     |
| `FAILED`        | Charge ditolak, atau Midtrans `cancel`/`deny`. Kuota voucher dikembalikan | Ya     |
| `CANCELLED`     | Dibatalkan desktop lewat `POST /payment/:id/cancel` sebelum `expiresAt`. Kuota voucher dikembalikan | Ya     |

Status hanya berpindah dari `PENDING` ke salah satu status final; update bersyarat `WHERE payment_status = 'PENDING'` membuat webhook, polling, dan pembatalan yang datang bersamaan tidak saling menimpa, dan kuota voucher tidak dikembalikan dua kali. Kuota yang dikembalikan termasuk `quota` kode anak voucher `BULK`, sehingga kode tersebut bisa dipakai lagi.

Polling dan webhook tidak pernah mengubah `PENDING` menjadi `EXPIRED` hanya berdasarkan `expiresAt` lokal; status final berasal dari jawaban Midtrans. Pengecualiannya `POST /payment/:id/cancel`: jika `expiresAt` sudah lewat, payment langsung ditandai `EXPIRED` tanpa memanggil Midtrans.

### Bentuk data payment

`POST /payment` dan `GET /payment/:id/status` mengembalikan bentuk `data` yang sama:

```json
{
  "message": "Payment request processed",
  "statusCode": 201,
  "data": {
    "id": "3f0a6d1e-6c1f-4a8e-9b0a-1f2e3d4c5b6a",
    "midtransOrderId": "8b7c6d5e-4f3a-4b2c-9d1e-0f9e8d7c6b5a",
    "productId": "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f",
    "voucherId": "4f5a6b7c-8d9e-4f0a-9b1c-2d3e4f5a6b7c",
    "voucherCode": "PROMO2310",
    "subtotal": "28000.00",
    "discountAmount": "2800.00",
    "totalAmount": "25200.00",
    "paymentStatus": "PENDING",
    "qrString": "https://api.sandbox.midtrans.com/v2/qris/<transaction_id>/qr-code",
    "expiresAt": "2026-11-13T07:35:07.000Z"
  }
}
```

| Field                                      | Keterangan                                                                                                      |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| `id`                                       | ID payment. Simpan di desktop untuk polling `GET /payment/:id/status`                                           |
| `midtransOrderId`                          | `order_id` di Midtrans. Dibuat sekali per payment dan tidak pernah diganti                                      |
| `voucherId`, `voucherCode`                 | Voucher yang dipakai, atau keduanya `null` tanpa voucher. `voucherCode` adalah snapshot kode yang diketik pelanggan (huruf besar). Untuk voucher `BULK`, `voucherId` menunjuk ke voucher induk dan `voucherCode` berisi kode anak, misalnya `PROMOV3RXSJ` |
| `subtotal`, `discountAmount`, `totalAmount` | String desimal (`numeric(12, 2)`). Diskon = `floor(subtotal × discountPercent / 100)`                         |
| `qrString`                                 | **URL gambar QR** dari Midtrans (`actions[generate-qr-code].url`), tampilkan dengan `<img src>`. `null` untuk payment Rp0 |
| `expiresAt`                                | Batas waktu QR dari `expiry_time` Midtrans (WIB dikonversi ke UTC). Hanya untuk countdown; `null` untuk payment Rp0 |

Saat ini charge QRIS memakai `custom_expiry` **5 menit**.

### Cek voucher — `POST /voucher/validate`

Opsional. Dipanggil desktop saat pelanggan memasukkan kode voucher, sebelum membuat payment, untuk menampilkan diskon lebih awal. Endpoint ini **tidak memakai kuota**; kuota baru dipakai saat `POST /payment`. Voucher bisa saja habis di antara cek dan payment, jadi tetap tangani `404`/`409` dari `POST /payment`.

```http
Authorization: Bearer <device token>
X-DEVICE-ID: DEVICE-JKT-001
Content-Type: application/json
```

| Body          | Tipe   | Validasi                                                                                  |
| ------------- | ------ | ----------------------------------------------------------------------------------------- |
| `voucherCode` | string | Di-trim dan diubah ke huruf besar, lalu harus 3–50 karakter `A-Z 0-9 _ -`                 |

```json
{ "voucherCode": "welcome10" }
```

Respons `201`:

```json
{
  "message": "Voucher is valid",
  "statusCode": 201,
  "data": {
    "id": "4f5a6b7c-8d9e-4f0a-9b1c-2d3e4f5a6b7c",
    "discountPercent": 10,
    "mode": "SINGLE",
    "voucherCode": "WELCOME10"
  }
}
```

| Field             | Keterangan                                                                                          |
| ----------------- | --------------------------------------------------------------------------------------------------- |
| `id`              | ID voucher. Untuk `BULK`, ID voucher induk                                                          |
| `discountPercent` | Persen diskon (number). Desktop bisa menghitung perkiraan harga; nilai akhir tetap dari `POST /payment` |
| `mode`            | `SINGLE` atau `BULK`                                                                                |
| `voucherCode`     | Kode yang dikirim, sudah di-trim dan huruf besar                                                    |

Sisa kuota (`usedCount`, `quota`) tidak lagi dikembalikan.

Aturan pencocokan **sama persis** dengan `POST /payment` (lihat tabel mode voucher di [Buat payment](#buat-payment--post-payment)): kode `SINGLE` dicocokkan dengan `voucher_code` dan kuotanya, sedangkan kode `BULK` dicocokkan dengan salah satu kode anak yang `quota`-nya masih > 0. Prefix `BULK` (misalnya `PROMO`) dijawab `404`.

| Status | Message                                              | Penyebab                                                                         |
| ------ | ---------------------------------------------------- | -------------------------------------------------------------------------------- |
| 400    | Array pesan validasi                                 | Format `voucherCode` tidak valid                                                 |
| 403    | `This endpoint requires a device token`              | Memakai user token                                                               |
| 404    | `Voucher is not available, expired, or out of quota` | Kode tidak ada, nonaktif, di luar periode, kuota habis (termasuk kode `BULK` yang sudah dipakai), prefix `BULK`, atau tidak berlaku di booth ini |

### Buat payment — `POST /payment`

Header tambahan:

```http
Idempotency-Key: 6f1c2a9e-1b7d-4c3e-8a5f-2d9e0b4c7a11
Content-Type: application/json
```

| Input                    | Tipe   | Validasi / perilaku                                                                          |
| ------------------------ | ------ | -------------------------------------------------------------------------------------------- |
| Header `Idempotency-Key` | string | Wajib, UUID. Satu key = satu payment. Dibuat desktop sebelum request pertama                 |
| Body `productId`         | string | UUID v4. Produk aktif milik tenant dan terhubung ke booth token                              |
| Body `voucherCode`       | string | Opsional. Kode voucher yang diketik pelanggan. Di-trim dan diubah ke huruf besar, lalu harus 3–50 karakter `A-Z 0-9 _ -` |
| Body `boothId`           | string | Opsional, UUID v4. Tidak dipakai untuk lookup; hanya dibandingkan saat replay                |

```json
{
  "productId": "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f",
  "voucherCode": "promo2310"
}
```

Contoh di atas diterima sebagai `PROMO2310` karena DTO mengubahnya ke huruf besar. Field lama `voucherId` dan **`frameId`** sudah tidak diterima (`400 property ... should not exist` karena `forbidNonWhitelisted`). Frame tidak lagi dipilih saat payment; kolom `frame_id` sudah dihapus dari tabel payment.

Harga diambil dari database, bukan dari body. Payment dan pemakaian kuota voucher disimpan dalam satu transaction **sebelum** charge dikirim ke Midtrans.

Voucher dianggap bisa dipakai jika milik tenant token, terhubung ke booth token (`voucher_booths`), `isActive = true`, sekarang berada di antara `validFrom` dan `validUntil` (yang `null` dianggap tanpa batas), **dan** salah satu kondisi berikut terpenuhi:

| Mode voucher | Kode yang dicocokkan                                                   | Syarat kuota                          | Pemakaian kuota saat payment dibuat              |
| ------------ | ---------------------------------------------------------------------- | ------------------------------------- | ------------------------------------------------ |
| `SINGLE`     | `voucher_code` sama dengan kode yang dikirim                           | `quota` null atau `usedCount < quota` | `usedCount + 1`                                  |
| `BULK`       | Salah satu `voucherChildren[].voucherCode` sama dengan kode yang dikirim | `quota` kode anak tersebut > 0      | `quota` kode anak − 1 **dan** `usedCount` induk + 1 |

Prefix voucher `BULK` (misalnya `PROMO`) tidak bisa dipakai sebagai kode; pelanggan harus mengetik salah satu kode dari CSV. Setiap kode anak hanya bisa dipakai satu kali. Voucher lama yang `mode`-nya `null` tidak cocok dengan kedua aturan dan selalu ditolak.

Kode salah, nonaktif, kedaluwarsa, kuota habis, dan voucher milik booth lain sengaja dijawab dengan pesan `404` yang sama.

**Request pertama (key belum pernah dipakai):**

1. Validasi product dan (jika dikirim) `voucherCode` untuk booth token.
2. Dalam satu transaction: pakai kuota voucher sesuai mode (hanya jika kuota masih ada), lalu simpan payment `PENDING` beserta `voucherId` dan `voucherCode`.
3. Jika `totalAmount = 0` (voucher 100%): payment langsung `PAID`, tanpa Midtrans, `qrString` dan `expiresAt` `null`.
4. Jika berbayar: kirim charge QRIS ke Midtrans dengan `midtransOrderId`.

| Jawaban charge Midtrans         | Tindakan backend                                           | Hasil ke desktop             |
| ------------------------------- | ---------------------------------------------------------- | ---------------------------- |
| `201`                           | Simpan `qrString` dan `expiresAt`                          | `201`, `PENDING` + QR        |
| `406` (order_id sudah dipakai)  | Tidak mengubah apa pun                                     | `503`, retry dengan key sama |
| `4xx` lain (kecuali `429`)      | `FAILED`, kuota voucher dikembalikan                       | `201`, `FAILED`              |
| `5xx`, `429`, timeout, jaringan | Tidak mengubah apa pun                                     | `503`, retry dengan key sama |

**Retry (key sudah pernah dipakai di booth yang sama):**

Body harus sama persis dengan request pertama (`productId`, `voucherCode`, dan `boothId` bila dikirim), jika berbeda `409 Idempotency-Key was already used with different data`. Request retry tidak membuat payment atau tagihan baru, tetapi melanjutkan payment yang ada:

| Kondisi payment di database          | Tindakan backend                                                                                                                         |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Sudah final, sudah ada QR, atau Rp0  | Dikembalikan apa adanya                                                                                                                  |
| `PENDING` tanpa QR                   | Cek status ke Midtrans:                                                                                                                  |
| ↳ Midtrans `404` (transaksi tidak ada) | Charge ulang dengan `midtransOrderId` yang sama (Midtrans menolak `order_id` duplikat, sehingga tidak ada tagihan ganda)              |
| ↳ `settlement` / `expire` / `cancel` / `deny` | Status disamakan (`PAID` / `EXPIRED` / `FAILED`)                                                                              |
| ↳ `pending`                          | QR diambil dari jawaban status Midtrans dan disimpan                                                                                      |
| ↳ Error / timeout / jawaban tanpa `transaction_status` | Tidak mengubah apa pun                                                                                                 |

Setelah request pertama maupun retry, jika hasilnya masih `PENDING` tanpa QR, backend membalas **`503 Payment QR is not ready yet; retry with the same Idempotency-Key`**. Hasil lain dikembalikan dengan status `201`, termasuk `PAID`, `EXPIRED`, dan `FAILED`. Periksa `data.paymentStatus`, bukan hanya status HTTP.

Error:

| Status | Message                                                     | Penyebab                                                        |
| ------ | ----------------------------------------------------------- | --------------------------------------------------------------- |
| 400    | `Idempotency-Key must be a valid UUID`                      | Header tidak ada / bukan UUID                                   |
| 400    | Array pesan validasi                                        | Body tidak sesuai DTO, termasuk format `voucherCode` (`Voucher code must be between 3 and 50 characters`, `Voucher code can only contain uppercase letters, numbers, underscores, and hyphens`) |
| 404    | `Product is not available at this booth`                    | Product tidak aktif / bukan milik tenant / tidak di booth       |
| 404    | `Voucher is not available, expired, or out of quota`        | Kode tidak ditemukan, nonaktif, di luar periode, kuota habis (termasuk kode `BULK` yang sudah dipakai), atau tidak berlaku di booth ini |
| 409    | `Voucher is no longer available`                            | Kuota habis di antara validasi dan penyimpanan                  |
| 409    | `Idempotency-Key was already used with different data`      | Key dipakai ulang dengan body berbeda                           |
| 502    | `Payment gateway returned inconsistent transaction data`    | `order_id`/nominal dari Midtrans tidak cocok (retry); perlu cek manual |
| 503    | `Payment QR is not ready yet; retry with the same Idempotency-Key` | QR belum tersedia; retry dengan key dan body yang sama   |

### Status payment — `GET /payment/:id/status`

Dipanggil desktop setiap 3–5 detik selama layar QR tampil. `:id` adalah `data.id` dari `POST /payment`, divalidasi `ParseUUIDPipe`.

1. Cari payment berdasarkan `id`, tenant, **dan booth** token. Tidak ditemukan → `404 Payment not found`.
2. Jika sudah final atau Rp0: langsung dikembalikan dari database, tanpa memanggil Midtrans.
3. Jika `PENDING`: cek status ke Midtrans. `settlement` → `PAID`, `expire` → `EXPIRED`, `cancel`/`deny` → `FAILED`, `pending` → tidak berubah.
4. Midtrans `404`, error, timeout, atau data tidak cocok hanya dicatat di log; payment tetap dikembalikan dengan status database.
5. Payment dibaca ulang dari database lalu dikembalikan.

Endpoint ini **tidak pernah membuat charge**. Jika polling menemukan `PENDING` tanpa `qrString`, desktop perlu mengirim ulang `POST /payment` dengan key dan body yang sama.

Respons selalu `200` dengan message `Payment status retrieved successfully` dan `data` payment (bentuk sama seperti di atas). Error: `400` jika `:id` bukan UUID, `404 Payment not found`.

### Batalkan payment — `POST /payment/:id/cancel`

Dipanggil desktop ketika pelanggan menekan tombol batal/kembali di layar QR, atau ketika desktop ingin menutup payment `PENDING` yang ditinggalkan. `:id` adalah ID payment, divalidasi `ParseUUIDPipe`. Tidak ada body dan tidak memakai `Idempotency-Key`.

Langkah backend:

1. Cari payment berdasarkan `id`, tenant, dan booth token. Tidak ditemukan → `404 Payment not found`.
2. Sudah `CANCELLED` atau `EXPIRED` → langsung sukses tanpa mengubah apa pun. Endpoint ini aman diulang.
3. Status lain selain `PENDING` (`PAID`, `FAILED`, termasuk payment Rp0 yang langsung `PAID`) → `400 Cannot cancel payment with status {status}`.
4. Jika `expiresAt` **belum** lewat: kirim `POST /v2/{orderId}/cancel` ke Midtrans.
   - Jika Midtrans gagal (error apa pun), backend mengecek status ke Midtrans. `settlement`/`capture` → `409 Payment has already been paid`. Status lain → pembatalan tetap dilanjutkan.
   - Jika pengecekan status itu juga gagal, error diteruskan ke desktop dan payment tidak diubah.
5. Jika `expiresAt` **sudah** lewat, Midtrans tidak dipanggil.
6. Dalam satu transaction: ubah payment `PENDING` menjadi `CANCELLED` (sebelum `expiresAt`) atau `EXPIRED` (setelah `expiresAt`), lalu kembalikan kuota voucher: `usedCount` induk − 1, dan untuk `BULK`, `quota` kode anak + 1. Jika payment sudah berubah status di antara langkah 1 dan 6 (misalnya webhook `settlement` masuk), `409 Payment status has changed and cannot be cancelled`.

Catatan: `expiresAt` yang `null` dianggap **belum** lewat, sehingga Midtrans tetap dipanggil.

Respons `201`, message `Payment canceled successfully`, **tanpa `data`**. Status akhir (`CANCELLED` atau `EXPIRED`) tidak dikembalikan; panggil `GET /payment/:id/status` bila desktop membutuhkannya.

| Status | Message                                               | Penyebab                                                                |
| ------ | ----------------------------------------------------- | ----------------------------------------------------------------------- |
| 400    | Pesan dari `ParseUUIDPipe`                            | `:id` bukan UUID                                                        |
| 400    | `Cannot cancel payment with status paid` (atau `failed`) | Payment sudah final selain `CANCELLED`/`EXPIRED`                     |
| 404    | `Payment not found`                                   | Payment tidak ada, atau bukan milik tenant/booth token                  |
| 409    | `Payment has already been paid`                       | Midtrans menolak pembatalan karena pelanggan sudah membayar             |
| 409    | `Payment status has changed and cannot be cancelled`  | Status berubah bersamaan dengan pembatalan (misalnya webhook `settlement`) |

Jika dijawab `409`, cek `GET /payment/:id/status`: kemungkinan besar payment sudah `PAID` dan pelanggan harus dilanjutkan ke sesi foto, bukan dikembalikan ke pilih paket.

### Webhook Midtrans — `POST /payment/webhook`

Public, dipanggil Midtrans (atur Payment Notification URL di dashboard Midtrans ke `<base URL publik>/payment/webhook`). Body: notifikasi Midtrans dengan minimal `order_id`, `status_code`, `gross_amount`, `signature_key`, dan `transaction_status`.

1. Validasi field wajib, lalu verifikasi `signature_key = sha512(order_id + status_code + gross_amount + server_key)`.
2. Cari payment berdasarkan `order_id`.
3. Isi notifikasi tidak dipercaya langsung: backend memanggil Status API Midtrans dan mencocokkan `order_id` serta nominal.
4. `settlement` → `PAID`, `expire` → `EXPIRED`, `cancel`/`deny` → `FAILED`, `pending` → tidak berubah.

Sukses: `200`, `data: { "received": true }`. Selain `200`, Midtrans akan mengirim ulang notifikasi.

| Status | Message                                    | Penyebab                                                    |
| ------ | ------------------------------------------ | ----------------------------------------------------------- |
| 400    | `Invalid notification payload`             | Field wajib tidak ada / bukan string                        |
| 400    | `Payment amount mismatch`                  | Nominal Midtrans ≠ `totalAmount`                            |
| 401    | `Invalid Midtrans signature`               | Signature tidak valid                                       |
| 404    | `Payment not found`                        | `order_id` tidak dikenal                                    |
| 503    | `Unable to verify payment status`          | Status API Midtrans tidak bisa dihubungi                    |
| 503    | `Incomplete or inconsistent payment status` | `order_id`/`gross_amount` dari Status API tidak lengkap/cocok |
| 503    | `Payment status is not handled yet`        | `transaction_status` lain, misalnya `refund`                |

### Panduan integrasi desktop — payment

1. **Sebelum** `POST /payment`, buat `Idempotency-Key` (UUID) dan simpan bersama body (`productId` dan `voucherCode` bila ada) ke penyimpanan lokal Electron. Jika pelanggan memasukkan voucher, kirim apa adanya di `voucherCode`; tidak perlu mengubah huruf besar/kecil di desktop. Frame yang dipilih pelanggan disimpan lokal untuk session, bukan dikirim ke payment.
   - `404 Voucher is not available...` → tampilkan "Kode voucher tidak valid", biarkan pelanggan mengganti atau menghapus kode, lalu kirim dengan **Idempotency-Key baru** (body berubah).
2. Kirim `POST /payment`. Jika `503`, ulangi dengan key **dan body yang sama** memakai backoff (misalnya 1s → 2s → 4s → 8s, maksimal beberapa kali).
3. Simpan `data.id`. Tampilkan QR dari `qrString` dan countdown dari `expiresAt`.
4. Polling `GET /payment/{id}/status` setiap 3–5 detik. Jadwalkan panggilan berikutnya **setelah** respons sebelumnya selesai; perlambat interval jika error.
5. Berhenti polling saat `paymentStatus` final atau layar QR ditutup:
   - `PAID` → lanjut ke sesi foto: kirim `POST /session/{paymentId}` (lihat [Session](#6-session)). Pembuatan session tidak otomatis; desktop yang memanggilnya.
   - `EXPIRED`/`FAILED`/`CANCELLED` → kembali ke pilih paket. Pembayaran berikutnya wajib memakai **Idempotency-Key baru**; key lama selalu mengembalikan payment lama.
   - Pelanggan menekan batal → kirim `POST /payment/{id}/cancel` lalu hentikan polling. Jika dijawab `409`, payment kemungkinan sudah dibayar: cek status dan lanjutkan ke sesi foto bila `PAID`.
6. Saat countdown habis, tampilkan "Memeriksa pembayaran…" dan teruskan polling sampai backend mengembalikan status final; pelanggan bisa membayar di detik terakhir.
7. Setelah restart aplikasi: jika ada `id` tersimpan, panggil `GET /payment/{id}/status`; jika hanya ada key + body (crash sebelum menerima respons), kirim ulang `POST /payment` dengan key dan body yang sama.
8. Hapus key, body, dan `id` dari penyimpanan lokal setelah status final ditangani.

### Pengujian di sandbox

QR sandbox tidak bisa dibayar dengan aplikasi e-wallet sungguhan. Salin `qrString` (URL gambar QR) ke QRIS simulator Midtrans sandbox, lalu bayar dari simulator. Status berubah menjadi `PAID` melalui webhook atau polling berikutnya. Webhook lokal membutuhkan URL publik (misalnya tunnel) yang didaftarkan di dashboard Midtrans sandbox.

## 6. Session

Session adalah satu pelaksanaan sesi foto untuk satu payment. Dibuat setelah payment `PAID` dengan frame pilihan pelanggan, lalu diselesaikan ketika pelanggan menekan tombol selesai/unduh QR. File foto tidak melewati backend: desktop mengunggahnya langsung ke R2 dengan presigned URL yang diberikan saat session dibuat. Semua endpoint dipanggil aplikasi desktop dengan device token; tenant dan booth selalu diambil dari token, bukan dari body.

```http
Authorization: Bearer <device token>
X-DEVICE-ID: DEVICE-JKT-001
```

```text
POST /payment  →  PAID  →  POST /session/{paymentId}  →  (foto + heartbeat)  →  PUT ke R2  →  PATCH /session/{sessionId}/complete  →  QR
```

Perhatikan perbedaan ID: `POST /session/:id` memakai **ID payment**, sedangkan `PATCH /session/:id/heartbeat` dan `PATCH /session/:id/complete` memakai **ID session** (`data.id` dari respons POST).

Migration `20261218043208_busy_randall` mengubah kolom `status` menjadi enum (`IN_PROGRESS` / `COMPLETED` / `INTERRUPTED`) dan menambah kolom `stage`. Migration `20261218053353_charming_luminals` menghapus kolom `idempotency_key` dan menambah `last_heartbeat_at`. Keduanya sudah dijalankan di database development.

### Status session

| `status`      | Arti                                                                      | Final? |
| ------------- | ------------------------------------------------------------------------- | ------ |
| `IN_PROGRESS` | Session dibuat, foto belum diselesaikan. Nilai awal                       | Tidak  |
| `COMPLETED`   | Semua file ada di R2 dan media tercatat; halaman download aktif           | Ya     |
| `INTERRUPTED` | Session terputus (booth berhenti mengirim heartbeat). **Belum ada kode yang mengisi status ini**; rencananya dibahas di [Heartbeat](#7-heartbeat) | Ya |

Perpindahan `IN_PROGRESS` → `COMPLETED` memakai update bersyarat `WHERE status = 'IN_PROGRESS'`, sehingga dua request `complete` yang datang bersamaan hanya berhasil satu kali, dan session `INTERRUPTED` tidak bisa diselesaikan.

Kolom `stage` mencatat langkah pelanggan: `TAKING_PHOTOS` (nilai awal), `EDITING`, lalu `SCANNING`. Nilainya diubah oleh [heartbeat](#7-heartbeat) dan hanya bisa maju, tidak mundur. Kolom `lastHeartbeatAt` berisi waktu heartbeat terakhir; nilai awalnya waktu session dibuat.

### Mulai session — `POST /session/:id`

`:id` adalah ID payment (`data.id` dari `POST /payment`), divalidasi `ParseUUIDPipe`.

```http
Content-Type: application/json
```

| Input                 | Tipe    | Validasi / perilaku                                                                                |
| --------------------- | ------- | -------------------------------------------------------------------------------------------------- |
| Body `consentPublish` | boolean | Wajib, `true` atau `false` (string `"true"`/`"false"` juga diterima). `true` = file disimpan tanpa batas waktu; `false` = link berlaku 7 hari |
| Body `frameId`        | string  | Wajib, UUID v4. Frame yang dipilih pelanggan. Harus milik tenant, aktif, dalam periode berlaku, dan terhubung ke product payment (`product_frames`) |

```json
{
  "consentPublish": false,
  "frameId": "2d3e4f5a-6b7c-4d8e-9f0a-1b2c3d4e5f6a"
}
```

Field lain ditolak `400` (`forbidNonWhitelisted`), **termasuk `paymentId`** yang sebelumnya wajib. ID payment hanya diambil dari path `:id`. Header `Idempotency-Key` tidak lagi dipakai; jika masih dikirim, header itu diabaikan.

Langkah backend:

1. Cari session berdasarkan payment (dibatasi tenant dan booth token). Jika payment sudah punya session, langsung ke langkah 7 dengan session itu. Inilah yang membuat retry aman tanpa `Idempotency-Key`.
2. Ambil payment untuk tenant dan booth token. Tidak ditemukan → `404`. Status database bukan `PAID` → `409`.
3. Jika total payment bukan Rp0: cek ke Midtrans (`GET /v2/{orderId}/status`). Jika `transaction_status` bukan `settlement` atau `capture` → `409`. Payment Rp0 (voucher 100%) tidak dicek ke Midtrans.
4. Cek frame: `frameId` harus milik tenant token, `isActive = true`, sekarang berada dalam `validFrom`–`validUntil` (null = tanpa batas), dan terhubung ke product payment. Jika tidak → `404 Frame not available for this product`.
5. Simpan session `IN_PROGRESS` dengan `stage = TAKING_PHOTOS` dan `lastHeartbeatAt = now()`. Kolom diisi dari data saat ini:

   | Kolom session             | Sumber                                           |
   | ------------------------- | ------------------------------------------------ |
   | `frameId`                 | `frameId` dari body                              |
   | `productId`, `voucherId`  | Dari payment (`voucherId` null jika tanpa voucher) |
   | `productNameSnapshot`     | `products.name`                                  |
   | `productPriceSnapshot`    | `payments.totalAmount` (total setelah diskon)    |
   | `productDiscountSnapshot` | `payments.discountAmount`                        |
   | `layoutMappingJson`       | `frames.slots` dari frame di body (disalin; perubahan frame tidak memengaruhi session yang sudah ada) |
   | `expiresAt`               | `null` jika `consentPublish = true`; selain itu waktu pembuatan + 7 hari |

6. Jika insert bentrok unique constraint (`23505`; dua request untuk payment yang sama masuk bersamaan), backend mengambil session pemenang berdasarkan payment.
7. Jika session bukan `IN_PROGRESS` (replay setelah session `COMPLETED` atau `INTERRUPTED`), baris session dikembalikan **tanpa** `downloadUrl` dan `uploads`.
8. Buat token download baru (43 karakter base64url) dan simpan hash SHA-256-nya ke `downloadTokenHash`, hanya selama status masih `IN_PROGRESS`. Jika status berubah di antara langkah 7 dan 8 → `409 Session already finished`. Karena token dibuat ulang **setiap** request, `downloadUrl` dari request sebelumnya tidak berlaku lagi.
9. Susun daftar file dari `captureCount` frame session (lihat [tabel file](#upload-file-ke-r2)), lalu buat satu presigned `PUT` URL per file yang berlaku **60 menit**. `Content-Type` ikut ditandatangani.

Pada replay (langkah 1), `frameId` di body tidak dicek ulang; session dikembalikan dengan frame yang tersimpan saat pertama dibuat.

Satu payment hanya bisa punya satu session (unique `paymentId`).

Respons `201` berisi baris session (tanpa `downloadTokenHash`) ditambah tiga field:

| Field             | Isi                                                                                  |
| ----------------- | ------------------------------------------------------------------------------------ |
| `downloadUrl`     | Isi QR: `{DOWNLOAD_PAGE_URL}s/{token}`. Halamannya baru bisa dibuka setelah `complete` berhasil |
| `uploadExpiresAt` | Batas berlaku semua URL di `uploads` (60 menit dari sekarang)                         |
| `uploads`         | Daftar file yang wajib diunggah; satu presigned URL per file                          |

```json
{
  "message": "Session Photo has been processed",
  "statusCode": 201,
  "data": {
    "id": "0194a8e2-7b3c-7d41-8f12-3a4b5c6d7e8f",
    "code": "SES-1",
    "tenantId": "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d",
    "boothId": "f9aef8b8-0e38-4c7a-9d83-d55ff2940ee7",
    "frameId": "2d3e4f5a-6b7c-4d8e-9f0a-1b2c3d4e5f6a",
    "productId": "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f",
    "voucherId": null,
    "paymentId": "3f0a6d1e-6c1f-4a8e-9b0a-1f2e3d4c5b6a",
    "status": "IN_PROGRESS",
    "stage": "TAKING_PHOTOS",
    "consentPublish": false,
    "productNameSnapshot": "Photo Session",
    "productPriceSnapshot": "28000.00",
    "productDiscountSnapshot": "0.00",
    "layoutMappingJson": [
      { "x": 40, "y": 60, "width": 500, "height": 500, "photoIndex": 0, "color": "#FFFFFF", "rotation": 0 }
    ],
    "lastHeartbeatAt": "2026-11-26T03:00:00.000Z",
    "createdAt": "2026-11-26T03:00:00.000Z",
    "expiresAt": "2026-12-03T03:00:00.000Z",
    "completedAt": null,
    "downloadUrl": "https://photos.example.com/s/Qm9uZ2Fp...43-karakter",
    "uploadExpiresAt": "2026-11-26T04:00:00.000Z",
    "uploads": [
      { "kind": "FRAMED", "position": 1, "contentType": "image/jpeg", "url": "https://<account>.r2.cloudflarestorage.com/<bucket>/private/tenants/.../framed.jpg?X-Amz-Algorithm=...&X-Amz-Signature=..." },
      { "kind": "PHOTO", "position": 2, "contentType": "image/jpeg", "url": "https://...photo-1.jpg?..." },
      { "kind": "PHOTO", "position": 3, "contentType": "image/jpeg", "url": "https://...photo-2.jpg?..." },
      { "kind": "PHOTO", "position": 4, "contentType": "image/jpeg", "url": "https://...photo-3.jpg?..." },
      { "kind": "GIF", "position": 5, "contentType": "image/gif", "url": "https://...gif-combine.gif?..." },
      { "kind": "LIVE_VIDEO", "position": 6, "contentType": "video/mp4", "url": "https://...live-photo.mp4?..." }
    ]
  }
}
```

- `DOWNLOAD_PAGE_URL` harus diakhiri `/`, karena kode menyambung `s/` langsung.
- Token hanya muncul di respons ini; database hanya menyimpan hash-nya. Jika respons hilang, kirim ulang request yang sama untuk mendapat token dan URL baru (selama session masih `IN_PROGRESS`).
- Replay session yang sudah `COMPLETED`/`INTERRUPTED` dijawab `201` dengan baris session saja, tanpa `downloadUrl`, `uploadExpiresAt`, dan `uploads`. Periksa `data.status`.

| Status | Message                                                  | Penyebab                                                   |
| ------ | -------------------------------------------------------- | ---------------------------------------------------------- |
| 400    | Pesan dari `ParseUUIDPipe`                               | `:id` bukan UUID                                           |
| 400    | Array pesan validasi                                     | `consentPublish` bukan boolean, `frameId` tidak ada atau bukan UUID v4, atau ada field lain (termasuk `paymentId`) |
| 404    | `Payment not found`                                      | Payment tidak ada, atau bukan milik tenant/booth token     |
| 404    | `Frame not available for this product`                   | Frame tidak ada, milik tenant lain, nonaktif, di luar periode, atau tidak terhubung ke product payment |
| 409    | `Payment is not paid`                                    | Status payment di database bukan `PAID`                    |
| 409    | `Payment was not settled in Midtrans`                    | Midtrans belum melaporkan `settlement`/`capture` (payment berbayar) |
| 409    | `Session already finished`                               | Session selesai bersamaan dengan request ini (langkah 8)   |

### Upload file ke R2

File **tidak dikirim ke backend**. Desktop mengunggah tiap file langsung ke R2 memakai `uploads[].url`:

```http
PUT <uploads[i].url>
Content-Type: <uploads[i].contentType>

<isi file mentah>
```

```js
await fetch(item.url, {
  method: 'PUT',
  headers: { 'Content-Type': item.contentType }, // wajib sama persis
  body: file,
});
```

- Tanpa device token dan tanpa header `Authorization`/`X-DEVICE-ID`; tanda tangan ada di query string URL. Header auth tambahan membuat R2 menolak request.
- Header `Content-Type` **wajib** sama persis dengan `contentType`, karena ikut ditandatangani.
- Body berupa file mentah (binary), bukan `form-data`.
- Sukses: `200` dengan body kosong. Mengunggah ulang ke URL yang sama menimpa file sebelumnya (aman selama `complete` belum dipanggil, misalnya untuk retake).

Daftar file, urutan tampil (`position`), dan key R2. Jumlah `PHOTO` = `captureCount` frame session; item `PHOTO` ke-n dipakai untuk jepretan ke-n:

| `position`     | `kind`       | `contentType` | Key R2                                                  |
| -------------- | ------------ | ------------- | ------------------------------------------------------- |
| 1              | `FRAMED`     | `image/jpeg`  | `{prefix}/tenants/{tenantId}/{sessionId}/framed.jpg`         |
| 2 … N+1        | `PHOTO`      | `image/jpeg`  | `{prefix}/tenants/{tenantId}/{sessionId}/photo-{n}.jpg`      |
| N+2            | `GIF`        | `image/gif`   | `{prefix}/tenants/{tenantId}/{sessionId}/gif-combine.gif`    |
| N+3            | `LIVE_VIDEO` | `video/mp4`   | `{prefix}/tenants/{tenantId}/{sessionId}/live-photo.mp4`     |

`{prefix}` adalah `public` jika `consentPublish = true`, selain itu `private`. Semua file wajib diunggah.

| Respons R2                        | Penyebab                                                                 |
| --------------------------------- | ------------------------------------------------------------------------ |
| `403` `Request has expired`       | Lewat 60 menit. Kirim ulang `POST /session/{paymentId}` untuk URL baru   |
| `403` `SignatureDoesNotMatch`     | `Content-Type` berbeda, ada header auth ikut terkirim, atau URL berubah saat disalin |
| Diblokir browser (CORS)           | Upload dari renderer Electron, tetapi bucket belum punya CORS rule untuk `PUT` dengan header `Content-Type` dari origin desktop |

### Selesaikan session — `PATCH /session/:id/complete`

`:id` adalah **ID session**. Tanpa body. Dipanggil setelah semua file di `uploads` berhasil diunggah.

Langkah backend:

1. Cari session untuk tenant dan booth token. Tidak ditemukan → `404`. Status bukan `IN_PROGRESS` → `409 Session already COMPLETED` / `409 Session already INTERRUPTED`.
2. Susun ulang daftar file yang sama seperti saat create session (dari `consentPublish` dan `captureCount`), lalu cek tiap key di R2 dengan `HEAD`. File yang tidak ada atau berukuran 0 → `400 Missing uploaded files: framed.jpg, photo-2.jpg, ...`.
3. Dalam satu transaction: ubah session `IN_PROGRESS` menjadi `COMPLETED` (isi `completedAt`), lalu insert satu baris `media` per file (`contentType` dari daftar file, `sizeBytes` dari hasil `HEAD`). Jika update tidak mengenai baris (request lain menyelesaikan lebih dulu) → `409 Session already finished`.

Ukuran file tidak dibatasi; hanya dicek lebih dari 0 byte.

Respons `200`, tanpa `data`:

```json
{
  "message": "Session Photo has completed",
  "statusCode": 200
}
```

Setelah ini, tampilkan QR dari `downloadUrl` yang diterima di `POST /session/{paymentId}` terakhir.

| Status | Message                                                       | Penyebab                                                          |
| ------ | ------------------------------------------------------------- | ----------------------------------------------------------------- |
| 400    | Pesan dari `ParseUUIDPipe`                                    | `:id` bukan UUID                                                  |
| 400    | `Missing uploaded files: ...`                                 | Ada file di `uploads` yang belum diunggah atau kosong             |
| 404    | `Session not found`                                           | Session tidak ada, atau bukan milik tenant/booth token            |
| 409    | `Session already COMPLETED` / `Session already INTERRUPTED`   | Session sudah tidak `IN_PROGRESS`                                 |
| 409    | `Session already finished`                                    | Request `complete` lain menyelesaikannya lebih dulu               |

### Retensi file

| `consentPublish` | Prefix R2  | `expiresAt` | Perilaku                                                                                                  |
| ---------------- | ---------- | ----------- | --------------------------------------------------------------------------------------------------------- |
| `false`          | `private/` | waktu pembuatan session + 7 hari | Halaman download berhenti melayani (404) setelah `expiresAt`. File di R2 harus dihapus oleh **lifecycle rule bucket** pada prefix `private/` (disarankan 8 hari sebagai margin). Kode backend tidak menghapus file kedaluwarsa |
| `true`           | `public/`  | `null`      | Tidak kedaluwarsa. Tidak ada lifecycle rule untuk prefix `public/`                                       |

`expiresAt` dihitung saat session **dibuat**, bukan saat diselesaikan. Lifecycle rule R2 dikonfigurasi manual di dashboard atau API R2, bukan oleh aplikasi.

### Panduan integrasi desktop — session

1. Setelah payment `PAID` dan pelanggan memilih frame, simpan `paymentId` dan `frameId` di penyimpanan lokal. Frame yang ditawarkan harus berasal dari `products[].frames` milik product yang dibayar (data install), karena backend menolak frame yang tidak terhubung ke product tersebut.
2. Kirim `POST /session/{paymentId}` dengan body `consentPublish` dan `frameId` saja; jangan kirim `paymentId` di body (ditolak `400`). Jika `404 Frame not available for this product`, frame sudah dinonaktifkan atau dilepas dari product: minta pelanggan memilih frame lain.
3. Simpan `data.id`, `data.downloadUrl`, dan `data.uploads`. **Jangan tampilkan QR dulu.** Mulai kirim [heartbeat](#7-heartbeat) berkala selama sesi foto berjalan.
4. Setelah pelanggan selesai, unggah setiap item `uploads` ke `url`-nya (lihat [Upload file ke R2](#upload-file-ke-r2)). Pasangkan item `PHOTO` berdasarkan urutan: item `PHOTO` pertama = jepretan ke-1.
5. Kirim `PATCH /session/{sessionId}/complete`. Jika `400 Missing uploaded files`, unggah file yang disebut lalu panggil lagi.
6. Setelah `200`, tampilkan QR dari `downloadUrl`.
7. Jika request `POST /session` timeout, atau URL upload sudah lewat 60 menit, kirim ulang `POST /session/{paymentId}` yang sama. Session yang sama dikembalikan dengan `downloadUrl` dan `uploads` **baru**; buang yang lama.
8. Jika `complete` dijawab `409 Session already COMPLETED` (misalnya respons sebelumnya hilang), session sudah selesai: tampilkan QR dari `downloadUrl` yang tersimpan.
9. Hapus data lokal setelah QR berhasil ditampilkan.

Halaman yang dibuka dari `downloadUrl` dijelaskan di [API-public.md](API-public.md).

## 7. Heartbeat

### `PATCH /session/:id/heartbeat`

Tanpa WebSocket, desktop mengirim sinyal "masih hidup" beserta langkah pelanggan (`stage`) selama sesi foto berjalan. Endpoint ini sudah menyimpan `stage` dan waktu heartbeat. Bagian yang menandai session `INTERRUPTED` dan membuat voucher kompensasi **belum dibuat** (lihat rancangan di bawah).

`:id` adalah **ID session**, divalidasi `ParseUUIDPipe`. Path sebelumnya `POST /session/:id/hearbeat` sudah diganti dan sekarang menghasilkan `404`.

```http
PATCH /session/0194a8e2-7b3c-7d41-8f12-3a4b5c6d7e8f/heartbeat
Authorization: Bearer <device token>
X-DEVICE-ID: DEVICE-JKT-001
Content-Type: application/json
```

```json
{ "stage": "EDITING" }
```

| Field   | Tipe   | Validasi / perilaku                                                                 |
| ------- | ------ | ----------------------------------------------------------------------------------- |
| `stage` | string | Wajib. `TAKING_PHOTOS`, `EDITING`, atau `SCANNING`. Field lain ditolak `400`         |

Langkah backend:

1. Satu `UPDATE` bersyarat: `stage = ?` dan `lastHeartbeatAt = now()` untuk session dengan ID tersebut, milik tenant dan booth token, berstatus `IN_PROGRESS`, dan `stage` lama **tidak lebih maju** dari `stage` baru (urutan `TAKING_PHOTOS` = 1, `EDITING` = 2, `SCANNING` = 3). Mengirim `stage` yang sama berulang kali diperbolehkan, jadi heartbeat biasa cukup mengirim `stage` saat ini.
2. Jika `stage = SCANNING`, `completedAt` juga diisi waktu sekarang. Status tetap `IN_PROGRESS`; `completedAt` ditimpa lagi saat `complete` berhasil.
3. Jika update tidak mengenai baris, backend mencari session:
   - tidak ada atau bukan milik tenant/booth token → `404 Session not found`;
   - status bukan `IN_PROGRESS` → `409 Session already COMPLETED` atau `409 Session already INTERRUPTED`;
   - masih `IN_PROGRESS` (artinya `stage` yang dikirim lebih mundur) → tetap `200`, tetapi **tidak ada yang disimpan**, termasuk `lastHeartbeatAt`.

Respons `200`, message default `Request completed successfully`, tanpa `data`:

```json
{
  "message": "Request completed successfully",
  "statusCode": 200
}
```

| Status | Message                                                                   | Penyebab                                                   |
| ------ | ------------------------------------------------------------------------- | ---------------------------------------------------------- |
| 400    | Pesan dari `ParseUUIDPipe`                                                | `:id` bukan UUID                                           |
| 400    | Array pesan validasi, misalnya `Invalid stage. Allowed values: TAKING_PHOTOS, EDITING, SCANNING` | `stage` tidak ada atau tidak dikenal, atau ada field lain |
| 404    | `Session not found`                                                       | Session tidak ada, atau bukan milik tenant/booth token     |
| 409    | `Session already COMPLETED` / `Session already INTERRUPTED`              | Session sudah tidak `IN_PROGRESS`                          |

Perilaku desktop:

| Hasil heartbeat                    | Arti                                  | Tindakan desktop                                                                 |
| ---------------------------------- | ------------------------------------- | -------------------------------------------------------------------------------- |
| `200`                              | Normal                                | Lanjut                                                                           |
| Timeout, jaringan putus, `5xx`     | Server atau jaringan bermasalah       | Sesi foto **tetap berjalan**; simpan `stage` terakhir dan terus coba lagi        |
| `409 Session already COMPLETED`    | Session sudah diselesaikan            | Hentikan heartbeat                                                               |
| `409 Session already INTERRUPTED`  | Server sudah menutup session          | Hentikan sesi, tampilkan "Sesi terputus, silakan hubungi operator" (status ini belum pernah diisi server) |
| `404`                              | ID session salah atau token booth lain | Hentikan heartbeat dan catat di log                                             |

Jangan pernah mengirim `stage` yang lebih mundur dari yang sudah terkirim: request itu dijawab `200` tetapi tidak memperbarui `lastHeartbeatAt`, sehingga nanti bisa dianggap terputus oleh sweeper.

Rancangan yang sudah disepakati untuk bagian yang belum dibuat:

| Bagian              | Rancangan                                                                                     |
| ------------------- | --------------------------------------------------------------------------------------------- |
| Kolom tambahan      | `interrupted_at` (waktu session ditandai terputus). Belum ada di schema |
| Interval dan ambang | Desktop mengirim heartbeat berkala (sekitar 2–3 detik). Session dianggap terputus bila tidak ada heartbeat sekitar 10–20 detik (angka final belum ditetapkan) |
| Penanda terputus    | Job sweeper di server mengubah session `IN_PROGRESS` yang heartbeat-nya basi menjadi `INTERRUPTED` |
| Server bermasalah   | Sweeper menyimpan `healthySince` (waktu server terakhir mulai sehat: saat start, setelah event loop macet, atau setelah query DB gagal). Session dianggap basi bila `GREATEST(last_heartbeat_at, healthySince) < now() - ambang`, sehingga server yang mati atau DB yang putus tidak menghasilkan `INTERRUPTED` palsu |
| Sifat `INTERRUPTED` | **Final.** Tidak bisa berubah menjadi `COMPLETED`; heartbeat dan `complete` berikutnya dijawab `409` |
| Kompensasi          | Dalam transaction yang sama dengan perubahan status, sistem membuat voucher `SINGLE`, `voucherType = SYSTEM_ERROR`, diskon 100%, `quota = 1`, ditautkan ke session (kolom unik, misalnya `vouchers.source_session_id`) agar satu session hanya mendapat satu voucher |
| Penyerahan kode     | Operator melihat kode dari dashboard (misalnya daftar session `INTERRUPTED`) lalu memberikannya ke pelanggan. Kode tidak ditampilkan di layar booth |
| Penukaran           | Pelanggan memakai kode di `POST /payment` seperti voucher biasa; total Rp0 langsung `PAID` tanpa Midtrans |

Keputusan yang masih terbuka: apakah voucher kompensasi dibatasi ke product yang sama (voucher belum punya kolom product), booth mana saja yang boleh menukarnya, dan berapa lama masa berlakunya. Kasus payment `PAID` yang booth-nya mati **sebelum** `POST /session/:id` terkirim tidak tertangkap heartbeat dan perlu pengecekan terpisah.

## 8. Alur pengujian manual di Postman

1. Login operator di `POST /auth/login` dan simpan `encryptedToken` (lihat [API-dashboard.md](API-dashboard.md#3-autentikasi-dan-postman)). Pastikan location dan booth sudah aktif.
2. Kirim `POST /desk/install` dengan user token, header `X-DEVICE-ID`, dan body `{ "locationId", "boothId" }`. Simpan `data.encryptedTokenDevice` sebagai device token, lalu pastikan setiap product di `data.products` memiliki array `frames`. Cek token dengan `GET /private/desk`.
3. Dengan device token + `X-DEVICE-ID` yang sama, panggil `GET /desk/sync`. Respons pertama setelah ada perubahan frame berisi array; panggilan berikutnya `null`.
4. Dengan device token + `X-DEVICE-ID`, kirim `POST /payment` dengan header `Idempotency-Key` (UUID baru) dan body `{ "productId" }` (tambah `voucherCode` bila menguji voucher; tanpa `frameId`). Kirim ulang request yang sama untuk memastikan payment yang sama dikembalikan. Untuk voucher `BULK`, pakai salah satu kode dari CSV, lalu pastikan kode yang sama ditolak `404` pada payment berikutnya.
5. Uji pembatalan: buat payment baru, lalu kirim `POST /payment/:id/cancel`. Pastikan `GET /payment/:id/status` menjadi `CANCELLED`, kuota voucher kembali, dan request cancel kedua tetap sukses.
6. Buat payment lagi, bayar melalui QRIS simulator Midtrans sandbox memakai `qrString`, lalu panggil `GET /payment/:id/status` sampai `paymentStatus` menjadi `PAID`.
7. Kirim `POST /session/{paymentId}` dengan body `{ "consentPublish": false, "frameId": "<frame dari products[].frames product yang dibayar>" }`. Pastikan body yang masih berisi `paymentId` ditolak `400`. Sebelumnya, uji dulu `frameId` dari product lain (harus `404 Frame not available for this product`), karena setelah session terbentuk request berikutnya hanya mengembalikan session yang ada. Pastikan `data.layoutMappingJson` berisi slot frame yang dipilih. Kirim ulang request yang sama untuk memastikan session yang sama dikembalikan. Simpan `data.id`.
8. Kirim `PATCH /session/{sessionId}/heartbeat` dengan `{ "stage": "TAKING_PHOTOS" }`, lalu `EDITING`, lalu `SCANNING`; masing-masing harus `200`. Cek di database bahwa `stage` dan `last_heartbeat_at` berubah. Kirim `{ "stage": "EDITING" }` setelah `SCANNING`: tetap `200`, tetapi `stage` dan `last_heartbeat_at` tidak berubah.
9. Sebelum upload: buka `GET /public/sessions/{token}` (token = bagian setelah `/s/` di `downloadUrl`) dan pastikan `404`. Kirim `PATCH /session/{sessionId}/complete` dan pastikan `400 Missing uploaded files: ...`.
10. Unggah tiap item `uploads` dengan `PUT` ke `url`-nya, header `Content-Type` sesuai item, body mode **File / Binary** (Bruno) atau `curl --upload-file`, tanpa header auth. Uji juga satu file dengan `Content-Type` lain: harus `403 SignatureDoesNotMatch`.
11. Kirim `PATCH /session/{sessionId}/complete`: `200`. Request kedua `409 Session already COMPLETED`; heartbeat sesudahnya juga `409 Session already COMPLETED`.
12. Lanjutkan pengujian halaman download dengan `downloadUrl` di [API-public.md](API-public.md#alur-pengujian-manual).

Langkah 7, 9, 10, dan 11 juga dijalankan otomatis oleh `scripts/session-upload-smoke.mjs`: isi `.smoke.env` (`DEVICE_TOKEN`, `DEVICE_ID`, `PAYMENT_ID`, `FRAME_ID`, opsional `BASE_URL`), lalu `node --env-file=.smoke.env scripts/session-upload-smoke.mjs`. Script mengunggah isi dummy (bukan gambar sungguhan) dan butuh payment `PAID` baru setiap run.

## 9. Batasan implementasi

| Bagian               | Kondisi saat ini dan dampaknya |
| -------------------- | ------------------------------ |
| Install: `SECRET_HASH` | `X-DEVICE-ID` dan `jti` di-hash dengan HMAC-SHA256 memakai `SECRET_HASH`. Mengganti nilai ini membatalkan semua device token; semua desktop harus install ulang. Booth yang di-install sebelum hashing diterapkan juga harus install ulang |
| Install: katalog     | Frame tidak dicek periode berlaku, product tidak memiliki `validAtBooths`, dan frame yang terhubung ke beberapa product dikirim berulang di tiap product |
| Sync vs install      | Install mengembalikan `products[].frames`, sedangkan sync mengembalikan array frame datar tanpa product. Perubahan pasangan product ↔ frame belum bisa diterima lewat sync |
| Sync frame: per tenant | Flag `catalogues.frame_sync_at` satu untuk seluruh tenant. Booth pertama yang polling me-reset flag, sehingga booth lain di tenant yang sama tidak pernah menerima perubahan. Perlu flag per booth (misalnya `booths.frame_sync_pending`) |
| Sync frame: respons hilang | Flag sudah di-reset sebelum desktop menerima respons. Jika respons gagal sampai, perubahan tidak dikirim ulang; desktop perlu mengambil katalog penuh saat start |
| Sync frame: cakupan  | Flag menyala saat create frame, PATCH frame (field apa pun), dan PATCH product dengan `boothIds`/`isActive`. Product dan voucher belum punya endpoint sync |
| Sync frame: query tambahan | Service masih mencari booth sebelum sync, padahal guard sudah memeriksanya; satu query tambahan per polling |
| Payment: QR          | `qrString` berisi URL gambar dari `actions` Midtrans. Jika jawaban Midtrans tidak menyertakan `actions` (kemungkinan pada Status API saat recovery), `qrString` tersimpan `null` sehingga retry terus mendapat `503` sampai QR kedaluwarsa                                                               |
| Payment: payment macet | Belum ada job rekonsiliasi. Payment `PENDING` yang ditinggalkan tanpa `POST /payment/:id/cancel` (misalnya booth mati) tetap menahan kuota voucher sampai webhook Midtrans datang |
| Payment: batal tapi tetap dibayar | Jika Midtrans menolak pembatalan karena alasan selain sudah dibayar, backend tetap menandai payment `CANCELLED`. Jika pelanggan ternyata masih bisa membayar QR tersebut, webhook `settlement` untuk payment `CANCELLED` tidak mengubah apa pun (hanya `PENDING` yang diproses): uang masuk tanpa session. Perlu review manual |
| Payment: respons cancel | `POST /payment/:id/cancel` tidak mengembalikan `data`, sehingga desktop tidak tahu hasil akhirnya `CANCELLED` atau `EXPIRED` tanpa memanggil status. Status HTTP-nya `201` karena memakai `POST` tanpa `@HttpCode` |
| Payment: urutan kode `BULK` | Pengembalian kuota lewat cancel menyusun ulang `voucherChildren` dengan `jsonb_agg` tanpa `ORDER BY`, sehingga urutan kode bisa berubah (isinya tetap sama). Pengembalian lewat webhook/polling (`markFailed`) sudah menjaga urutan |
| Payment: huruf besar/kecil voucher | Create voucher sekarang menyimpan kode dalam huruf besar. Voucher atau prefix lama yang tersimpan dengan huruf kecil tetap tidak pernah cocok, karena pencarian membandingkan `voucher_code` apa adanya dengan kode huruf besar; perlu di-update manual |
| Payment: voucher tanpa `mode` | Voucher lama dengan `mode = null` tidak cocok dengan aturan `SINGLE` maupun `BULK` sehingga selalu ditolak `404` (juga di cek voucher) |
| Payment: data lama voucher | Migration `puzzling_big_bertha` menambah kembali `voucher_id` tanpa backfill. Payment yang dibuat sebelumnya punya `voucher_id = null`, dan `voucher_code`-nya bisa berisi UUID dari migration rename sebelumnya |
| Payment: constraint | `payment_status`, `sub_total`, `total_amount`, `currency`, dan `idempotency_key` masih nullable tanpa check constraint. Belum ada index `(booth_id, created_at)`, `(tenant_id, created_at)`, maupun `voucher_id` |
| Payment: hapus data induk | Foreign key booth, product, dan voucher memakai `ON DELETE RESTRICT`. Hard delete data yang sudah dipakai payment ditolak database (`23503`); gunakan `isActive = false` |
| Payment: idempotency | Kolom `idempotency_key` unik global, sedangkan lookup per tenant + booth. Key yang sama dari booth lain menghasilkan `500`, bukan replay atau `409`                                                                                                                                                        |
| Payment: webhook     | Webhook belum memakai logika status bersama dengan polling/retry: `settlement` untuk payment yang sudah `FAILED`/`EXPIRED` tidak dicatat sebagai kasus review manual, dan nominal tidak cocok menghasilkan `400`                                                                                          |
| Payment: endpoint status | Belum ada `Cache-Control: no-store` maupun rate limit per device |
| Payment: konfigurasi | Server key selalu dibaca dari `SERVER_KEY_SANDBOX`, termasuk ketika `MIDTRANS_IS_PRODUCTION=true`                                                                                                                                                                                                          |
| Payment → session    | Status `PAID` tidak otomatis membuat session; desktop harus memanggil `POST /session/:paymentId`. Alur order/session pada `docs/payment-session-recovery-flow.md` (tabel order, rekonsiliasi, recovery) belum diimplementasikan                                                                            |
| Session: migration status | Migration `busy_randall` langsung meng-cast kolom `status` ke enum tanpa mengubah data lama. Database lain (staging/production) yang masih berisi `STARTED`/`FINISHED` akan gagal saat migrate; data perlu diubah dulu (`STARTED` → `IN_PROGRESS`, `FINISHED` → `COMPLETED`). Nama tipe enum di Postgres juga sangat umum (`status`, `stage`) dan bisa bentrok dengan enum lain |
| Session: `DOWNLOAD_PAGE_URL` | URL QR disusun `${DOWNLOAD_PAGE_URL}s/${token}` tanpa menambahkan `/`. Jika variabel tidak diakhiri `/`, hasilnya menjadi `https://host` + `s/token` tanpa pemisah                                                                                                                                  |
| Session: `previewUrl` | `StorageService.getUrl(key)` saat ini mengembalikan key R2 apa adanya, bukan URL. Akibatnya `previewUrl` di `GET /public/sessions/:token` tidak dapat dibuka browser. Presigned URL pratinjau (`previewUrl()` di `StorageService`) tidak dipakai oleh endpoint ini                                         |
| Session: QR hilang   | Token hanya ada di respons `POST /session/:id` dan database hanya menyimpan hash-nya. Selama session `IN_PROGRESS`, request ulang membuat token baru. Setelah `COMPLETED`, token tidak bisa diambil lagi; jika desktop kehilangan `downloadUrl`, belum ada endpoint untuk membuat ulang QR |
| Session: session tertinggal | Belum ada job yang menandai session `IN_PROGRESS` yang ditinggalkan menjadi `INTERRUPTED`, dan belum ada voucher kompensasi (lihat rancangan di [Heartbeat](#7-heartbeat)). Satu payment tetap hanya bisa punya satu session |
| Session: URL upload setelah selesai | Presigned URL tetap berlaku sampai 60 menit walaupun session sudah `COMPLETED`, dan key-nya sama dengan key final. Selama rentang itu, pemegang URL bisa menimpa file pelanggan; baris `media` (ukuran) tidak ikut berubah |
| Session: ukuran file | Presigned PUT di R2 tidak bisa membatasi ukuran, dan `complete` hanya mengecek ukuran lebih dari 0. File sangat besar tetap diterima. Di prefix `public/` file seperti ini tidak pernah dihapus otomatis |
| Session: isi file | `complete` hanya mengecek file ada; isi tidak divalidasi. File yang bukan gambar/video tetap tercatat dengan `contentType` dari daftar file |
| Session: file tertinggal | Session yang tidak pernah `complete` (terputus, ditinggal) bisa menyisakan file di R2 tanpa baris `media`. Untuk `private/` akan terhapus oleh lifecycle rule; untuk `public/` tidak |
| Session: CORS | Upload dari renderer Electron butuh CORS rule di bucket R2 (`PUT`, header `Content-Type`, origin desktop). Dikonfigurasi manual di dashboard Cloudflare |
| Session: retensi R2  | Penghapusan file `private/` setelah 7 hari bergantung pada lifecycle rule bucket yang dikonfigurasi manual. Kode tidak menghapus file kedaluwarsa, dan `expiresAt` dihitung dari pembuatan session, bukan dari penyelesaian                                                                                  |
| Heartbeat: `stage` mundur | `stage` yang lebih mundur dijawab `200` tanpa menyimpan apa pun, termasuk `lastHeartbeatAt`. Desktop tidak tahu heartbeat-nya diabaikan, dan session yang masih hidup bisa dianggap basi oleh sweeper nanti |
| Heartbeat: `completedAt` | `stage = SCANNING` mengisi `completedAt` walaupun status masih `IN_PROGRESS`. Session yang terputus saat scanning akan punya `completedAt` padahal tidak selesai; nilai ini juga ditimpa saat `complete` |
| Heartbeat: belum selesai | Belum ada sweeper yang mengubah session menjadi `INTERRUPTED`, kolom `interrupted_at`, voucher kompensasi, maupun endpoint dashboard untuk melihat session `INTERRUPTED` beserta kodenya. `DTO` lama `CreateActivityDto` (`src/dto/hearBeat.dto.ts`) tidak lagi dipakai |
| Session: kode tidak terpakai | `findByIdempotencyKey` di repository session masih ada tetapi tidak dipanggil, dan sekarang hanya memfilter tenant + booth |

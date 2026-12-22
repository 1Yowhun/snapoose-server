# Snapoose Pro — API Documentation

Dokumentasi REST API backend Snapoose Pro, ditulis berdasarkan controller, DTO, service, repository, dan schema saat ini. Diperbarui pada **22 Desember 2026**.

Dokumentasi dipecah sesuai aplikasi yang memanggilnya:

| File                                      | Untuk                               | Isi                                                                       |
| ----------------------------------------- | ----------------------------------- | ------------------------------------------------------------------------- |
| [API-dashboard.md](API-dashboard.md)      | Web dashboard admin (Next.js)       | Auth, tenant, location, booth, frame, product, voucher                    |
| [API-desktop.md](API-desktop.md)          | Aplikasi desktop booth (Electron)   | Instalasi, device token, sync frame, cek voucher, payment, session, heartbeat |
| [API-public.md](API-public.md)            | Halaman download pelanggan (Svelte) | Galeri dan unduhan media lewat token QR                                   |

File ini hanya berisi aturan yang berlaku untuk semua aplikasi.

## 1. Konfigurasi

| Pengaturan            | Nilai                                                              |
| --------------------- | ------------------------------------------------------------------ |
| Base URL lokal        | `http://localhost:3001/api/v1`                                     |
| Port                  | Environment variable `PORT`; default `3001`                        |
| Prefix                | `/api/v1`                                                          |
| Body biasa            | `application/json`                                                 |
| Upload file           | `multipart/form-data` (tenant, frame). File session diunggah desktop langsung ke R2 lewat presigned URL |
| URL halaman download  | Environment variable `DOWNLOAD_PAGE_URL`, **harus diakhiri `/`**   |

Path pada dokumentasi ditulis relatif terhadap base URL. Contoh: `GET /frame` berarti `GET http://localhost:3001/api/v1/frame`.

## 2. Jenis akses

| Akses          | Header                                                              | Dipakai oleh                          |
| -------------- | ------------------------------------------------------------------- | ------------------------------------- |
| Public         | Tidak ada                                                           | Register/login, tenant, halaman download, webhook Midtrans |
| User token     | `Authorization: Bearer <encryptedToken>` hasil `POST /auth/login`   | Dashboard, dan `POST /desk/install`   |
| Device token   | `Authorization: Bearer <device token>` + `X-DEVICE-ID` (wajib, diperiksa guard) | Desktop (endpoint `@DeviceOnly()`)    |

- User token berlaku 2 jam. Device token tidak expired; dicabut lewat booth (lihat [API-desktop.md](API-desktop.md#device-token)).
- Device token ditolak `403 Device token is not allowed for this endpoint` di endpoint user. User token ditolak `403 This endpoint requires a device token` di endpoint desktop.
- Token tidak ada: `401 Authentication token is required`. Token tidak valid/kedaluwarsa: `401 Invalid or expired authentication token`.
- Token yang dikirim backend sudah dienkripsi. Kirim apa adanya sebagai Bearer token; **jangan melakukan JWT decode** pada token tersebut.

## 3. Validasi

Validasi global memakai `whitelist: true`, `forbidNonWhitelisted: true`, dan `transform: true`:

- Field yang tidak terdaftar menghasilkan `400 Bad Request` pada body/query yang memakai DTO.
- Semua field dalam tabel request wajib, kecuali ditandai opsional.
- Boolean body JSON harus berupa `true` atau `false`, bukan string `"true"`/`"false"`.
- ID input divalidasi sebagai UUID v4; ID pada path divalidasi dengan `ParseUUIDPipe`.
- Tenant, booth, dan user pembuat/pengubah diambil dari token. Jangan kirim `tenantId`, `createdBy`, atau `updatedBy` di body endpoint terautentikasi.
- Gunakan tanggal ISO 8601 dengan zona waktu eksplisit, misalnya `2026-11-01T00:00:00+07:00`. Tanggal pada respons berupa string ISO (UTC).

## 4. Format respons sukses

```json
{
  "message": "Products retrieved successfully",
  "statusCode": 200,
  "data": { "items": [], "meta": { "page": 1, "limit": 20, "total": 0, "totalPages": 0, "hasNextPage": false, "hasPreviousPage": false } }
}
```

- Tidak ada field `success`.
- `data` dihilangkan jika controller mengembalikan `undefined`, dan bernilai `null` jika controller mengembalikan `null`.
- Endpoint tanpa `@ResponseMessage` memakai message default `Request completed successfully`.
- Pengecualian: unduhan media (`302` redirect) dan file yang dikirim sebagai `StreamableFile` (misalnya CSV dari `POST /voucher` mode `BULK`) tidak dibungkus format ini.

## 5. Format respons error

Error validasi DTO, `message` berupa array:

```json
{
  "statusCode": 400,
  "message": ["isActive must be a boolean (true or false)"],
  "error": "Bad Request"
}
```

Error dari service/guard, `message` berupa string:

```json
{
  "statusCode": 401,
  "message": "Invalid username or password",
  "error": "Unauthorized"
}
```

Error internal: `{ "statusCode": 500, "message": "Internal server error" }`. Di luar `NODE_ENV=production`, respons `500` dapat memuat `detail` dan `code`. Frontend perlu menangani `message` sebagai string maupun array.

## 6. Ringkasan semua endpoint

| Method | Path                                              | Akses             | Aplikasi  | Dokumen |
| ------ | ------------------------------------------------- | ----------------- | --------- | ------- |
| GET    | `/test`                                           | Public            | Semua     | Dashboard |
| GET    | `/private`                                        | User token        | Dashboard | Dashboard |
| GET    | `/private/desk`                                   | Device token      | Desktop   | Desktop |
| POST   | `/auth/register`                                  | Public            | Dashboard | Dashboard |
| POST   | `/auth/login`                                     | Public            | Dashboard, desktop (operator) | Dashboard |
| POST   | `/tenant`                                         | Public            | Dashboard / provisioning | Dashboard |
| POST   | `/location`                                       | User token        | Dashboard | Dashboard |
| GET    | `/location`                                       | User token        | Dashboard | Dashboard |
| GET    | `/location/dropdown`                              | User token        | Dashboard | Dashboard |
| PATCH  | `/location/:id`                                   | User token        | Dashboard | Dashboard |
| POST   | `/booth`                                          | User token        | Dashboard | Dashboard |
| GET    | `/booth`                                          | User token        | Dashboard | Dashboard |
| PATCH  | `/booth/:id`                                      | User token        | Dashboard | Dashboard |
| POST   | `/frame`                                          | User token        | Dashboard | Dashboard |
| POST   | `/frame/custom-frame`                             | User token        | Dashboard | Dashboard |
| GET    | `/frame`                                          | User token        | Dashboard | Dashboard |
| GET    | `/frame/custom-frame`                             | User token        | Dashboard | Dashboard |
| PATCH  | `/frame/:id`                                      | User token        | Dashboard | Dashboard |
| PATCH  | `/frame/custom-frame/:id`                         | User token        | Dashboard | Dashboard |
| POST   | `/product`                                        | User token        | Dashboard | Dashboard |
| GET    | `/product`                                        | User token        | Dashboard | Dashboard |
| PATCH  | `/product/:id`                                    | User token        | Dashboard | Dashboard |
| POST   | `/voucher`                                        | User token        | Dashboard | Dashboard (`BULK` membalas file CSV) |
| GET    | `/voucher`                                        | User token        | Dashboard | Dashboard |
| PATCH  | `/voucher/:id`                                    | User token        | Dashboard | Dashboard |
| POST   | `/desk/install`                                   | User token + `X-DEVICE-ID` | Desktop | Desktop |
| GET    | `/desk/sync`                                      | Device token      | Desktop   | Desktop |
| POST   | `/voucher/validate`                               | Device token      | Desktop   | Desktop |
| POST   | `/payment`                                        | Device token      | Desktop   | Desktop |
| GET    | `/payment/:id/status`                             | Device token      | Desktop   | Desktop |
| POST   | `/payment/:id/cancel`                             | Device token      | Desktop   | Desktop |
| POST   | `/payment/webhook`                                | Public (Midtrans) | Midtrans  | Desktop |
| POST   | `/session/:id`                                    | Device token      | Desktop   | Desktop |
| PATCH  | `/session/:id/complete`                           | Device token      | Desktop   | Desktop |
| PATCH  | `/session/:id/heartbeat`                          | Device token      | Desktop   | Desktop |
| GET    | `/public/sessions/:token`                         | Public (token)    | Download page | Public |
| GET    | `/public/sessions/:token/media/:mediaId/download` | Public (token)    | Download page | Public |

Relasi katalog: product ↔ booth (`product_booths`) dan frame ↔ product (`product_frames`), keduanya many-to-many. Frame tampil di booth lewat product; tabel `frame_booths` sudah dihapus. Payment tidak menyimpan `frame_id`; frame dipilih saat membuat session (`frameId` di `POST /session/:id`) dan harus terhubung ke product yang dibayar.

Belum tersedia: `GET /frame/:id`, refresh token, logout, hapus resource, GET tenant, penandaan session `INTERRUPTED` beserta voucher kompensasinya, daftar session untuk dashboard, dan pembuatan ulang QR download.

Status session sekarang `IN_PROGRESS` / `COMPLETED` / `INTERRUPTED` (sebelumnya `STARTED` / `FINISHED`), dengan kolom `stage` dan `last_heartbeat_at` yang diisi heartbeat. Migration-nya (`busy_randall`, `charming_luminals`) sudah dijalankan di database development. `POST /session/:id` tidak lagi memakai header `Idempotency-Key` maupun `paymentId` di body, dan sekarang mengembalikan `downloadUrl` serta presigned URL upload (`uploads`, berlaku 60 menit). `PATCH /session/:id/complete` tidak lagi menerima file; backend hanya mengecek file di R2. Lihat [API-desktop.md](API-desktop.md#6-session).

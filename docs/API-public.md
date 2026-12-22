# Snapoose Pro — API Halaman Download (Publik)

Endpoint untuk halaman web yang dibuka pelanggan setelah memindai QR di booth (SvelteKit). Diperbarui pada **22 Desember 2026**.

Aturan umum (base URL, format respons, format error) ada di [API.md](API.md). URL QR (`downloadUrl`) dibuat oleh `POST /session/:id` di [API-desktop.md](API-desktop.md#mulai-session--post-sessionid), dan baru bisa dibuka setelah `PATCH /session/:id/complete` berhasil.

Dua endpoint tanpa login untuk aplikasi web yang dibuka pelanggan setelah memindai QR. Satu-satunya kredensial adalah token di URL (`{DOWNLOAD_PAGE_URL}s/{token}`). Endpoint ini berada di prefix `/public` dan memakai `@Public()`.

Sebuah token dianggap valid jika:

- formatnya tepat 43 karakter `A-Z a-z 0-9 - _`,
- hash SHA-256-nya cocok dengan `downloadTokenHash` sebuah session,
- `status = 'COMPLETED'`, dan
- `expiresAt` bernilai `null` atau belum terlewat.

Selain itu, kedua endpoint menjawab `404`. Kasus token salah, session belum selesai, dan session kedaluwarsa sengaja tidak dibedakan.

### Daftar media — `GET /public/sessions/:token`

Header respons: `Cache-Control: no-store`. Respons dibungkus format sukses biasa:

```json
{
  "message": "Session photos retrieved successfully",
  "statusCode": 200,
  "data": {
    "expiresAt": "2026-12-03T03:00:00.000Z",
    "media": [
      {
        "id": "0194a8e3-1a2b-7c3d-8e4f-5a6b7c8d9e0f",
        "kind": "FRAMED",
        "contentType": "image/jpeg",
        "filename": "framed.jpg",
        "sizeBytes": 482113,
        "position": 1,
        "previewUrl": "private/tenants/9a8b7c6d-.../0194a8e2-.../framed.jpg"
      }
    ]
  }
}
```

| Field         | Keterangan                                                                                              |
| ------------- | ------------------------------------------------------------------------------------------------------- |
| `expiresAt`   | ISO 8601, atau `null` jika pelanggan menyetujui publikasi (tidak kedaluwarsa)                           |
| `media`       | Terurut menurut `position`                                                                              |
| `kind`        | `FRAMED`, `PHOTO`, `GIF`, atau `LIVE_VIDEO`                                                             |
| `contentType` | Pilih `<img>` atau `<video>` dari field ini, bukan dari `kind`: GIF sementara berupa `video/mp4`        |
| `filename`    | Bagian terakhir key R2, misalnya `photo-1.jpg`                                                          |
| `previewUrl`  | **Saat ini berisi key R2 apa adanya, bukan URL yang bisa dibuka browser** (lihat [batasan](#batasan-implementasi)) |

### Unduh satu media — `GET /public/sessions/:token/media/:mediaId/download`

`:mediaId` adalah `id` dari daftar media (UUID, divalidasi `ParseUUIDPipe`). Backend memastikan media tersebut milik session pemilik token, lalu membalas **`302`** ke presigned URL R2 yang berlaku **5 menit** dengan `Content-Disposition: attachment; filename="..."`, sehingga browser langsung mengunduh file. Respons ini **tidak dibungkus** format sukses karena dikirim langsung lewat `@Res()`. Header `Cache-Control: no-store`.

| Status | Message                                       | Penyebab                                           |
| ------ | --------------------------------------------- | -------------------------------------------------- |
| 400    | Pesan dari `ParseUUIDPipe`                    | `:mediaId` bukan UUID                              |
| 404    | `Link tidak valid atau sudah kedaluwarsa`     | Token tidak valid / session kedaluwarsa            |
| 404    | `Media not found`                             | Media tidak ada, atau bukan milik session tersebut |

### Panduan untuk frontend

1. Rute halaman: `/s/{token}`. Ambil `token` dari path lalu panggil `GET /public/sessions/{token}`.
2. Baca isi dari `data.media`; respons dibungkus `{ message, statusCode, data }`.
3. Tampilkan `video/*` dengan `<video autoplay loop muted playsinline>` dan tipe lain dengan `<img>`.
4. Tombol unduh cukup berupa link biasa (`<a href>`) ke `/public/sessions/{token}/media/{id}/download`. Jangan memakai `fetch` agar tidak perlu CORS ke R2.
5. Tangani `404` dengan pesan "link tidak valid atau kedaluwarsa". Tidak ada cara membedakan penyebabnya.
6. Hosting SPA perlu mengembalikan `index.html` untuk path `/s/*`. Tambahkan `Referrer-Policy: no-referrer` agar token di URL tidak bocor lewat header Referer.
7. `enableCors` di backend belum membatasi origin; pembatasan ke domain frontend perlu diatur sebelum production.

## Alur pengujian manual

1. Ambil token dari `data.downloadUrl` hasil `POST /session/{paymentId}` yang **terakhir** (bagian setelah `/s/`). Token dari request sebelumnya tidak berlaku lagi.
2. Selesaikan session (unggah file ke R2, lalu `PATCH /session/{sessionId}/complete`), lalu panggil `GET /public/sessions/{token}` tanpa header Authorization. Pastikan `data.media` berisi semua file.
3. Buka `GET /public/sessions/{token}/media/{mediaId}/download` dengan `mediaId` dari langkah sebelumnya. Respons harus `302` dengan header `Location` berisi presigned URL R2; matikan opsi "follow redirects" di Postman agar header tersebut terlihat.

## Batasan implementasi

| Bagian            | Kondisi saat ini dan dampaknya |
| ----------------- | ------------------------------ |
| `previewUrl`       | `StorageService.getUrl(key)` saat ini mengembalikan key R2 apa adanya, bukan URL. Akibatnya `previewUrl` di `GET /public/sessions/:token` tidak dapat dibuka browser. Presigned URL pratinjau (`previewUrl()` di `StorageService`) tidak dipakai oleh endpoint ini                                         |
| Rate limit dan log | Belum ada rate limit. `logMiddleware` mencatat `req.path` pada level debug, sehingga token pada `/public/sessions/:token` ikut tercatat di log                                                                                                                                                         |
| QR hilang         | Token hanya muncul di respons `POST /session/:id`. Setelah session `COMPLETED`, token tidak bisa dipulihkan; belum ada endpoint untuk membuat ulang QR |
| CORS              | `enableCors` belum membatasi origin; batasi ke domain halaman download sebelum production |

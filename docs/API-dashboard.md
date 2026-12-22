# Snapoose Pro — API Web Dashboard

Endpoint untuk web dashboard admin (Next.js): autentikasi, tenant, location, booth, frame, product, dan voucher. Diperbarui pada **18 Desember 2026**.

Aturan umum (base URL, format respons, format error, validasi) ada di [API.md](API.md). Endpoint desktop ada di [API-desktop.md](API-desktop.md); halaman download pelanggan ada di [API-public.md](API-public.md).

Semua endpoint di file ini memakai **user token** (hasil login), kecuali yang ditandai Public. Device token ditolak `403` di sini.

### Daftar isi

- [Ringkasan endpoint](#1-ringkasan-endpoint)
- [Pagination daftar](#2-pagination-daftar)
- [Autentikasi dan Postman](#3-autentikasi-dan-postman)
- [General](#4-general)
- [Tenant](#5-tenant)
- [Location](#6-location)
- [Booth](#7-booth)
- [Frame dan upload slots](#8-frame-dan-upload-slots)
- [Product](#9-product)
- [Voucher](#10-voucher)
- [Format query array](#11-format-query-array)
- [Alur pengujian manual](#12-alur-pengujian-manual-di-postman)
- [Batasan implementasi](#13-batasan-implementasi)

## 1. Ringkasan endpoint

| Method | Path                   | Akses  | Status | Message sukses                           | Isi `data`                                               |
| ------ | ---------------------- | ------ | ------ | ---------------------------------------- | -------------------------------------------------------- |
| GET    | `/test`                | Public | 200    | Test endpoint accessed successfully      | String                                                   |
| GET    | `/private`             | Token  | 200    | Protected endpoint accessed successfully | String                                                   |
| POST   | `/auth/register`       | Public | 201    | User registered successfully             | `{ user }`                                               |
| POST   | `/auth/login`          | Public | 201    | Login successful                         | `{ user, encryptedToken }`                               |
| POST   | `/tenant`              | Public | 201    | Tenant created successfully              | `{ id, name }`                                           |
| POST   | `/location`            | Token  | 201    | Location created successfully            | QueryResult insert                                       |
| GET    | `/location`            | Token  | 200    | Locations retrieved successfully         | `{ items, meta }` lokasi                                 |
| GET    | `/location/dropdown`   | Token  | 200    | Location options retrieved successfully  | Array `{ id, storeName }`                                |
| PATCH  | `/location/:id`        | Token  | 200    | Location status updated successfully     | Tidak ada                                                |
| POST   | `/booth`               | Token  | 201    | Booth created successfully               | Tidak ada                                                |
| GET    | `/booth`               | Token  | 200    | Booths retrieved successfully            | `{ items, meta }` booth                                  |
| PATCH  | `/booth/:id`           | Token  | 200    | Booth status updated successfully        | Tidak ada                                                |
| POST   | `/frame`               | Token  | 201    | Frame created successfully               | Tidak ada                                                |
| POST   | `/frame/custom-frame`  | Token  | 201    | Custom frame created successfully        | Tidak ada                                                |
| GET    | `/frame`               | Token  | 200    | Frames retrieved successfully            | `{ items, meta }` frame non-CUSTOM                       |
| GET    | `/frame/custom-frame`  | Token  | 200    | Custom frames retrieved successfully     | `{ items, meta }` frame CUSTOM                           |
| PATCH  | `/frame/:id`           | Token  | 200    | Frame data has been updated successfully | Record frame                                             |
| PATCH  | `/frame/custom-frame/:id` | Token | 200  | Frame data has been updated successfully | Record frame                                             |
| POST   | `/product`             | Token  | 201    | Product created successfully             | Tidak ada                                                |
| GET    | `/product`             | Token  | 200    | Products retrieved successfully          | `{ items, meta }`; item memiliki `validAtBooths`         |
| PATCH  | `/product/:id`         | Token  | 200    | Product status updated successfully      | Record product                                           |
| POST   | `/voucher`             | Token  | 201    | Voucher created successfully             | `SINGLE`: record voucher. `BULK`: file CSV (bukan JSON)  |
| GET    | `/voucher`             | Token  | 200    | Vouchers retrieved successfully          | `{ items, meta }` voucher                                |
| PATCH  | `/voucher/:id`         | Token  | 200    | Voucher updated successfully             | Tidak ada                                                |

Endpoint lama `PATCH /location/:id/status`, `/booth/:id/status`, `/frame/:id/status`, `/product/:id/status`, dan **`/voucher/:id/status`** sudah dihapus dan sekarang menghasilkan `404`. Status diubah melalui field `isActive` pada endpoint PATCH yang baru.

`PUT /voucher/:id` **tidak tersedia**; perubahan voucher memakai `PATCH /voucher/:id`. `/location/options` sudah diganti menjadi `/location/dropdown`. Tidak ada `/booth/dropdown`; gunakan `GET /booth` dengan filter location.

Khusus pembuatan lokasi, `data` saat ini berisi hasil query insert PostgreSQL (`QueryResult`), **belum berupa record**. Jangan mengasumsikan ada `data.id` pada respons tersebut.

## 2. Pagination daftar

Berlaku untuk `GET /location`, `/booth`, `/frame`, `/frame/custom-frame`, `/product`, dan `/voucher`.

| Query   | Default | Validasi                           |
| ------- | ------- | ---------------------------------- |
| `page`  | `1`     | Integer 1–2147483647               |
| `limit` | `20`    | Integer 1–20; khusus voucher 1–100 |

Semua daftar tersebut diurutkan berdasarkan `createdAt DESC, id DESC`. `total` adalah jumlah record yang cocok dengan filter sebelum pagination; `totalPages = ceil(total / limit)`. `hasNextPage = page < totalPages` dan `hasPreviousPage = page > 1`. Halaman di luar rentang mengembalikan `items: []`, tanpa otomatis mengubah `page`. Daftar dan count dibaca melalui query terpisah sehingga perubahan data bersamaan dapat membuat hasil sesaat berbeda.

## 3. Autentikasi dan Postman

### Register — `POST /auth/register`

Public, body JSON:

| Field      | Tipe   | Validasi                                  |
| ---------- | ------ | ----------------------------------------- |
| `tenantId` | string | UUID v4 tenant yang sudah ada di database |
| `name`     | string | 5–20 karakter setelah trim; tidak kosong  |
| `password` | string | Minimal 8 karakter; tidak di-trim         |

```json
{
  "tenantId": "b86c550a-1acc-430f-8e71-969b3e3abe0f",
  "name": "admin_demo",
  "password": "ExamplePassword123!"
}
```

Contoh respons `201`:

```json
{
  "message": "User registered successfully",
  "statusCode": 201,
  "data": {
    "user": {
      "id": "9d9b3c91-1dc1-4bed-8678-71c2e2fc7484",
      "tenantId": "b86c550a-1acc-430f-8e71-969b3e3abe0f",
      "name": "admin_demo",
      "code": "USR-1"
    }
  }
}
```

Register **tidak mengembalikan token**. Login setelah registrasi. UUID/kode pada contoh hanya ilustrasi; ganti `tenantId` dengan `data.id` dari `POST /tenant`. Pelanggaran unique name atau foreign key tenant belum dipetakan ke error khusus di service register; jangan mengandalkan respons `409` untuk kasus tersebut.

### Login — `POST /auth/login`

Public, body JSON:

| Field      | Tipe   | Validasi                  |
| ---------- | ------ | ------------------------- |
| `name`     | string | Tidak kosong setelah trim |
| `password` | string | Minimal 8 karakter        |

```json
{
  "name": "admin_demo",
  "password": "ExamplePassword123!"
}
```

Contoh respons **`201`** (controller belum menetapkan `@HttpCode(200)`):

```json
{
  "message": "Login successful",
  "statusCode": 201,
  "data": {
    "user": {
      "id": "9d9b3c91-1dc1-4bed-8678-71c2e2fc7484",
      "name": "admin_demo",
      "code": "USR-1",
      "tenantId": "b86c550a-1acc-430f-8e71-969b3e3abe0f"
    },
    "encryptedToken": "<token-hasil-login>"
  }
}
```

Kredensial salah menghasilkan `401 Invalid username or password`.

Backend mengenkripsi JWT sebelum mengirimkannya sebagai `encryptedToken`. Kirim nilai tersebut utuh sebagai Bearer token; **jangan melakukan JWT decode langsung terhadap `encryptedToken`**. Gunakan `data.user` untuk informasi user. Masa berlaku JWT saat ini 2 jam. Jika token kedaluwarsa, login kembali.

### Pengaturan Postman

1. Buat environment variable `baseUrl`: `http://localhost:3001/api/v1`.
2. Login ke `{{baseUrl}}/auth/login`, pilih **Body → raw → JSON**.
3. Simpan `data.encryptedToken` sebagai environment variable `encryptedToken`.
4. Pada request terautentikasi, pilih **Authorization → Bearer Token**, isi `{{encryptedToken}}`.
5. Jika Authorization diatur di collection, gunakan **No Auth** pada request public.

Opsional, script setelah respons login untuk menyimpan token:

```javascript
if (pm.response.code === 201) {
  const body = pm.response.json();
  if (body.data?.encryptedToken) {
    pm.environment.set('encryptedToken', body.data.encryptedToken);
  }
}
```

Header yang dikirim:

```http
Authorization: Bearer <encryptedToken>
```

Token tidak ada: `401 Authentication token is required`. Token tidak valid/kedaluwarsa: `401 Invalid or expired authentication token`.

## 4. General

### `GET /test`

Public. Memeriksa apakah endpoint aplikasi dapat merespons; bukan pemeriksaan koneksi database atau R2.

```json
{
  "message": "Test endpoint accessed successfully",
  "statusCode": 200,
  "data": "hello world"
}
```

### `GET /private`

Memerlukan token.

```json
{
  "message": "Protected endpoint accessed successfully",
  "statusCode": 200,
  "data": "hello private"
}
```

## 5. Tenant

### Buat tenant — `POST /tenant`

Public, **Body → form-data** di Postman:

| Key         | Jenis Postman | Aturan                                                              |
| ----------- | ------------- | ------------------------------------------------------------------- |
| `name`      | Text          | Tidak kosong; maksimal 50 karakter; unik                            |
| `brandName` | Text          | Tidak kosong; maksimal 50 karakter; unik                            |
| `about`     | Text          | String wajib; boleh kosong                                          |
| `logo`      | File          | PNG/JPG/JPEG wajib; ukuran harus kurang dari 5 MiB (5.242.880 byte) |

Jangan kirim `logoUrl`; backend mengisinya setelah upload ke R2. Biarkan Postman membuat header `Content-Type` beserta multipart boundary.

Respons: `201`, message `Tenant created successfully`, `data` berupa `{ id, name }`, dengan `name` berisi `brandName` tenant. Pakai `data.id` sebagai `tenantId` saat register user. Belum ada endpoint GET tenant.

Logo diunggah ke R2 lebih dulu dengan key `tenants/{tenantId}/logo.{ext}`. Jika insert database gagal, logo dihapus kembali. `name` atau `brandName` yang sudah dipakai menghasilkan `409 Name already exists` atau `409 Brand name already exists`. Mimetype selain PNG/JPEG menghasilkan `400 Unsupported logo type`.

Untuk menyiapkan tenant tanpa dashboard, gunakan seed CLI (`src/cli/seed-tenant.ts`).

## 6. Location

### Buat lokasi — `POST /location`

Memerlukan token, body JSON:

| Field       | Tipe   | Validasi                            |
| ----------- | ------ | ----------------------------------- |
| `storeName` | string | Tidak kosong; maksimal 50 karakter  |
| `street`    | string | Tidak kosong; maksimal 200 karakter |

```json
{
  "storeName": "Snapoose Jakarta",
  "street": "Jl. Contoh No. 10, Jakarta"
}
```

Lokasi baru memiliki `isActive: false`. Respons: `201`, message `Location created successfully`, `data` berupa hasil query insert, bukan record lokasi. `nameBooth` tidak diterima; buat booth melalui endpoint booth.

### Daftar lokasi — `GET /location`

Mengembalikan lokasi milik tenant pada token, termasuk aktif dan nonaktif, dalam `data.items` beserta `data.meta`. Query yang diterima hanya `page` dan `limit`, mengikuti [aturan pagination](#2-pagination-daftar). Belum ada filter status atau pencarian.

```http
GET /api/v1/location?page=1&limit=20
```

Setiap item berisi `id`, `tenantId`, `code`, `storeName`, `street`, `isActive`, `createdBy`, `updatedBy`, `createdAt`, dan `updatedAt`. `street`/audit user pada data tersimpan dapat null sesuai schema.

### Pilihan lokasi aktif — `GET /location/dropdown`

Lokasi aktif milik tenant, diurutkan berdasarkan `storeName` ascending. Respons berupa array langsung di `data`, tanpa pagination atau batas 20 item. Path lama `/location/options` tidak tersedia.

```json
{
  "message": "Location options retrieved successfully",
  "statusCode": 200,
  "data": [
    {
      "id": "ce73d7c7-0b08-4a0b-a47e-42d17de00ac3",
      "storeName": "Snapoose Jakarta"
    }
  ]
}
```

### Ubah lokasi — `PATCH /location/:id`

Memerlukan token. Body JSON; semua field opsional, kirim hanya yang berubah.

| Field       | Tipe    | Validasi                            |
| ----------- | ------- | ----------------------------------- |
| `storeName` | string  | Tidak kosong; maksimal 50 karakter  |
| `street`    | string  | Tidak kosong; maksimal 200 karakter |
| `isActive`  | boolean | `true` atau `false`                 |

```json
{
  "storeName": "Snapoose Jakarta Selatan",
  "isActive": true
}
```

Respons: `200`, message `Location status updated successfully`, tanpa `data`.

- Lokasi tidak ditemukan pada tenant: `404 Location not found`.
- Aktivasi ditolak jika **kedua** field tersimpan, `storeName` dan `street`, kosong: `400 Complete the location details before activating it`. Pengecekan memakai nilai sebelum update.
- Body kosong `{}` tetap diterima dan hanya memperbarui `updatedAt`/`updatedBy`.
- Menonaktifkan lokasi **tidak** menonaktifkan booth di dalamnya. Lokasi nonaktif tidak muncul di `GET /location/dropdown` dan tidak bisa dipilih saat membuat atau memindahkan booth.

## 7. Booth

### Buat booth — `POST /booth`

Memerlukan token, body JSON:

| Field        | Tipe   | Validasi                                     |
| ------------ | ------ | -------------------------------------------- |
| `locationId` | string | UUID v4 lokasi aktif milik tenant pada token |
| `name`       | string | Tidak kosong; maksimal 100 karakter          |

```json
{
  "locationId": "ce73d7c7-0b08-4a0b-a47e-42d17de00ac3",
  "name": "Booth Jakarta 01"
}
```

`serialNumber` **tidak lagi diterima** (ditolak `400`). Nomor seri diisi otomatis saat desktop menjalankan instalasi (`POST /desk/install`).

Lokasi harus diaktifkan dahulu. Lokasi tidak ditemukan, nonaktif, atau milik tenant lain menghasilkan `404 Location not found`.

Booth baru memiliki `isActive: false`. Respons: `201`, message `Booth created successfully`, tanpa `data`.

### Daftar booth — `GET /booth`

| Query opsional | Nilai                               |
| -------------- | ----------------------------------- |
| `locationIds`  | Satu atau beberapa UUID v4 lokasi   |
| `statuses`     | `active`, `inactive`, atau keduanya |
| `page`         | Integer ≥ 1, default `1`            |
| `limit`        | Integer 1–20, default `20`          |

```http
GET /api/v1/booth?locationIds=ce73d7c7-0b08-4a0b-a47e-42d17de00ac3&statuses=active,inactive&page=1&limit=20
```

Hasil hanya milik tenant pada token, dalam `data.items` beserta `data.meta`, mengikuti [aturan pagination](#2-pagination-daftar). Setiap item berisi `id`, `tenantId`, `locationId`, `code`, `name`, `serialNumber`, `isActive`, `last_sync`, `createdAt`, `updatedAt`, `createdBy`, dan `updatedBy`. `serialNumber`, `last_sync`, dan audit user dapat null. Bila `statuses` tidak dikirim, booth aktif maupun nonaktif dapat muncul.

Endpoint ini dapat mengisi dropdown booth setelah memilih satu atau beberapa location. FE perlu memuat halaman berikutnya bila `meta.hasNextPage` bernilai `true`.

### Ubah booth — `PATCH /booth/:id`

Memerlukan token. Body JSON; semua field opsional, kirim hanya yang berubah.

| Field        | Tipe    | Validasi                                     |
| ------------ | ------- | -------------------------------------------- |
| `locationId` | string  | UUID v4 lokasi aktif milik tenant pada token |
| `name`       | string  | Tidak kosong; maksimal 100 karakter          |
| `isActive`   | boolean | `true` atau `false`                          |

```json
{
  "name": "Booth Jakarta 01",
  "locationId": "ce73d7c7-0b08-4a0b-a47e-42d17de00ac3",
  "isActive": true
}
```

Respons: `200`, message `Booth status updated successfully`, tanpa `data`.

**Memindahkan booth ke lokasi lain** (`locationId` berbeda dari yang tersimpan) menjalankan pengecekan tambahan dalam satu transaction dengan baris booth dikunci (`SELECT ... FOR UPDATE`):

1. Booth tidak boleh sedang dipakai. Booth dianggap sibuk jika dalam 30 menit terakhir ada payment `PENDING`, payment `PAID` yang belum memiliki session, atau session berstatus `IN_PROGRESS`.
2. Lokasi tujuan harus ada, aktif, dan milik tenant.
3. `serialNumber` dan `deviceTokenId` booth dikosongkan. Device token desktop lama langsung tidak berlaku (`401`), sehingga desktop harus menjalankan instalasi ulang (`POST /desk/install`) dengan lokasi baru.

Mengirim `locationId` yang sama dengan nilai tersimpan tidak dianggap pindah lokasi dan tidak melepas perangkat.

Menonaktifkan booth (`isActive: false`) tidak melepas perangkat, tetapi semua request desktop dengan device token booth tersebut ditolak `401` sampai booth diaktifkan kembali.

| Status | Message                                                                   | Penyebab                                       |
| ------ | ------------------------------------------------------------------------- | ---------------------------------------------- |
| 400    | Pesan validasi DTO                                                        | Field tidak valid atau tidak dikenal           |
| 404    | `Booth not found`                                                         | Booth tidak ada pada tenant                    |
| 404    | `Location was not found, is inactive, or does not belong to this tenant`  | Lokasi tujuan tidak valid                      |
| 409    | `Booth is currently in use; try again after the session finishes`         | Booth sedang dipakai saat dipindahkan          |

## 8. Frame dan upload slots

### Relasi frame, product, dan booth

Frame **tidak lagi terhubung langsung ke booth**. Tabel `frame_booths` sudah dihapus dan diganti `product_frames` (many-to-many frame ↔ product):

```
booth ──(product_booths)── product ──(product_frames)── frame
```

Frame tersedia di sebuah booth jika frame tersebut aktif **dan** terhubung ke minimal satu product **aktif** yang terpasang di booth itu. Akibatnya:

- Saat membuat atau mengubah frame, kirim `productIds`, bukan `boothIds`. Field `boothIds` ditolak `400`.
- Menonaktifkan product atau melepas product dari booth membuat frame yang hanya terhubung ke product tersebut ikut hilang dari booth.
- Desktop menampilkan frame per product dari respons install (`products[].frames`). Frame **tidak dipilih saat payment**, melainkan dikirim sebagai `frameId` di `POST /session/:id`. Backend menolak frame yang nonaktif, di luar periode berlaku, atau tidak terhubung ke product yang dibayar (lihat [API-desktop.md](API-desktop.md#mulai-session--post-sessionid)).

### Format slot

Setiap item `slots` wajib berisi tujuh field berikut:

| Field        | Tipe    | Validasi saat ini                                       | Keterangan                                   |
| ------------ | ------- | ------------------------------------------------------- | -------------------------------------------- |
| `x`          | integer | Integer; service menolak nilai negatif                  | Posisi kiri slot dalam piksel canvas         |
| `y`          | integer | Integer; service menolak nilai negatif                  | Posisi atas slot dalam piksel canvas         |
| `width`      | integer | Integer; `x + width` tidak boleh melebihi lebar canvas  | Lebar slot                                   |
| `height`     | integer | Integer; `y + height` tidak boleh melebihi tinggi canvas | Tinggi slot                                  |
| `photoIndex` | integer | Integer                                                 | Foto ke berapa yang masuk ke slot ini (1, 2, …) |
| `color`      | string  | Hex color, contoh `#5A00C1`                             | Warna penanda slot di editor                 |
| `rotation`   | integer | Integer                                                 | Rotasi slot dalam derajat                    |

```json
[
  { "x": 60,  "y": 80,  "width": 530, "height": 707, "photoIndex": 1, "color": "#E91E63", "rotation": 0 },
  { "x": 610, "y": 80,  "width": 530, "height": 707, "photoIndex": 2, "color": "#3F51B5", "rotation": 0 },
  { "x": 60,  "y": 807, "width": 530, "height": 707, "photoIndex": 3, "color": "#FFC107", "rotation": 0 },
  { "x": 610, "y": 807, "width": 530, "height": 707, "photoIndex": 4, "color": "#F44336", "rotation": 0 }
]
```

Koordinat contoh ditujukan untuk gambar 1200 × 1800 piksel. Semua angka wajib berupa **integer JSON**, bukan string angka.

Aturan yang diperiksa service, baik saat create maupun PATCH:

- Minimal 1 slot (DTO) dan maksimal 8 slot. Melebihi 8 menghasilkan `400 Maximum 8 slots allowed per frame`.
- `x` atau `y` negatif: `400 Slot coordinates cannot be negative`.
- Slot keluar dari canvas: `400 Slot exceeds frame boundaries`. Pengecekan ini mengabaikan `rotation`.

Yang **belum** diperiksa: `width`/`height` minimal 1, keunikan `photoIndex`, rentang `photoIndex` 1..jumlah slot, rentang `rotation`, dan slot yang tumpang tindih. Frontend perlu menjaga hal tersebut di editor.

### Upload frame biasa — `POST /frame`

Memerlukan token dan **multipart/form-data** dengan file bernama `frame`. File PNG/JPG/JPEG wajib; ukuran harus kurang dari 5 MiB (5.242.880 byte). File tepat pada batas tersebut juga ditolak oleh validator saat ini. Backend membaca dimensi gambar menggunakan Sharp, memvalidasi slot terhadap ukuran gambar, mengunggah file ke R2, lalu menyimpan frame dan relasi product dalam satu transaction.

Isi **Body → form-data** di Postman:

| Key          | Jenis Postman | Nilai / aturan                                                             |
| ------------ | ------------- | -------------------------------------------------------------------------- |
| `name`         | Text          | Contoh `Classic Four Photos`; string tidak kosong                          |
| `frameType`    | Text          | Contoh `STANDARD`; string tidak kosong. Lihat catatan `frameType` di bawah |
| `captureCount` | Text          | Integer ≥ 1; jumlah foto yang diambil kamera. Lihat catatan di bawah       |
| `productIds` | Text          | JSON array UUID v4 product milik tenant; minimal 1, tidak boleh duplikat   |
| `slots`      | Text          | JSON array sesuai [format slot](#format-slot)                              |
| `frame`      | File          | Pilih gambar overlay                                                       |

Isi value `productIds` dan `slots` sebagai teks JSON array, **tanpa membungkus seluruh array dengan tanda kutip tambahan**:

```json
["7a889cf4-68b5-4df9-a7e7-10aeb9638496"]
```

**Catatan `captureCount`:** field ini wajib dan disimpan di kolom `capture_count` (default database `1`). Field form-data selalu terkirim sebagai string; DTO mengubah teks angka seperti `"4"` menjadi number sebelum validasi, jadi cukup kirim `captureCount=4`. Teks yang bukan angka bulat (misalnya `"dua"` atau `"2.5"`) ditolak `400 Capture count must be an integer`. Backend belum membandingkan `captureCount` dengan jumlah slot atau `photoIndex`.

Ganti UUID contoh dengan product yang benar-benar ada pada tenant (ambil dari `GET /product`). JSON tidak valid menghasilkan `400 Product IDs must be a valid JSON array`. Repository memeriksa keberadaan dan kepemilikan product, tetapi tidak mewajibkan product aktif. Frame baru memiliki `isActive: true`.

**Catatan `frameType`:** DTO belum memakai enum dan belum menolak nilai `CUSTOM`. Nilai persis `CUSTOM` dipakai untuk membedakan custom frame, jadi gunakan endpoint custom frame untuk jenis tersebut. Semua nilai lain (misalnya `STANDARD` atau `BASIC`) dianggap frame biasa. Schema membatasi `name` sampai 255 karakter dan `frameType` sampai 100 karakter, tetapi DTO belum memvalidasi panjang keduanya.

Contoh cURL, ganti path file dan token:

```bash
curl --request POST 'http://localhost:3001/api/v1/frame' \
  --header 'Authorization: Bearer <encryptedToken>' \
  --form 'name=Classic Four Photos' \
  --form 'frameType=STANDARD' \
  --form 'captureCount=2' \
  --form 'productIds=["7a889cf4-68b5-4df9-a7e7-10aeb9638496"]' \
  --form 'slots=[{"x":60,"y":80,"width":530,"height":707,"photoIndex":1,"color":"#E91E63","rotation":0},{"x":610,"y":80,"width":530,"height":707,"photoIndex":2,"color":"#3F51B5","rotation":0}]' \
  --form 'frame=@/absolute/path/frame.png'
```

Respons:

```json
{
  "message": "Frame created successfully",
  "statusCode": 201
}
```

Error create frame:

| Status | Message                                                         | Penyebab                                                     |
| ------ | --------------------------------------------------------------- | ------------------------------------------------------------ |
| 400    | Pesan validasi DTO / slot                                       | Field tidak valid, slot di luar canvas, lebih dari 8 slot     |
| 400    | `Invalid image file` / `Image width and height could not be determined` | Gambar tidak dapat dibaca                             |
| 404    | `Products not found`                                            | Salah satu product tidak ada atau milik tenant lain          |
| 404    | `Not Found`                                                     | Pelanggaran foreign key saat insert (tanpa message khusus)   |

Upload R2 dilakukan sebelum transaction database; jika insert gagal, file yang sudah terunggah dihapus kembali (kegagalan penghapusan hanya dicatat di log). Error upload R2 yang tidak ditangani masuk ke respons internal `500`.

### Upload custom frame — `POST /frame/custom-frame`

Sama seperti frame biasa, dengan perbedaan berikut. **Jangan sertakan `frameType`**; backend mengisinya dengan `CUSTOM`.

| Key          | Jenis Postman | Nilai / aturan                                                    |
| ------------ | ------------- | ----------------------------------------------------------------- |
| `name`       | Text          | String tidak kosong                                               |
| `captureCount` | Text        | Integer ≥ 1 (lihat [catatan `captureCount`](#upload-frame-biasa--post-frame)) |
| `productIds` | Text          | JSON array UUID v4 product; minimal 1, tidak boleh duplikat       |
| `slots`      | Text          | JSON array sesuai [format slot](#format-slot)                     |
| `validFrom`  | Text          | Contoh `2026-12-01T00:00:00+07:00`                                |
| `validUntil` | Text          | Contoh `2026-12-31T23:59:59+07:00`; sama atau setelah `validFrom` |
| `frame`      | File          | Pilih gambar overlay                                              |

Kedua tanggal wajib dan harus valid ISO 8601. Urutan tanggal salah menghasilkan `400 Valid until must be on or after valid from`.

Respons: `201`, message `Custom frame created successfully`, tanpa `data`. Error sama seperti frame biasa.

### Payload frontend dan request upload

Object editor frontend seperti `{ id, name, canvas, slots, overlayUrl }` bukan body upload yang diterima langsung:

- `id` dibuat oleh backend.
- `canvasWidth`/`canvasHeight` diambil dari gambar melalui Sharp. Jangan kirim `canvas`, `canvasWidth`, atau `canvasHeight`.
- `overlayUrl` diisi backend setelah upload ke R2. Kirim file melalui field `frame`.
- `slots` dan `productIds` dikirim sebagai teks JSON pada form-data. Transform DTO melakukan `JSON.parse` sebelum validasi.

```javascript
const form = new FormData();
form.append('name', frame.name);
form.append('frameType', 'STANDARD');
form.append('captureCount', String(frame.captureCount));
form.append('productIds', JSON.stringify(selectedProductIds));
form.append('slots', JSON.stringify(frame.slots));
form.append('frame', selectedFile);
```

Biarkan Postman/browser membuat header `Content-Type` beserta boundary. Jangan mengirim raw JSON untuk endpoint upload karena file tetap wajib.

### Daftar frame — `GET /frame` dan `GET /frame/custom-frame`

| Path                  | Filter yang diterapkan                                                             |
| --------------------- | ---------------------------------------------------------------------------------- |
| `/frame`              | Tenant pada token dan `frameType != 'CUSTOM'`                                      |
| `/frame/custom-frame` | Tenant pada token, `frameType = 'CUSTOM'`, `validFrom` dan `validUntil` tidak null |

Keduanya menerima `page` dan `limit` sesuai [aturan pagination](#2-pagination-daftar), lalu mengembalikan `{ items, meta }` dalam `data`. Tidak ada filter product, status, atau rentang tanggal. Keduanya **belum memfilter `isActive` atau waktu saat ini**.

```http
GET /api/v1/frame?page=1&limit=20
GET /api/v1/frame/custom-frame?page=1&limit=20
```

Contoh respons frame biasa:

```json
{
  "message": "Frames retrieved successfully",
  "statusCode": 200,
  "data": {
    "items": [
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
        "slots": [
          { "x": 60, "y": 80, "width": 530, "height": 707, "photoIndex": 1, "color": "#E91E63", "rotation": 0 }
        ],
        "captureCount": 1,
        "validFrom": null,
        "validUntil": null,
        "createdAt": "2026-12-05T03:00:00.000Z",
        "updatedAt": "2026-12-05T03:00:00.000Z",
        "createdBy": "9d9b3c91-1dc1-4bed-8678-71c2e2fc7484",
        "updatedBy": "9d9b3c91-1dc1-4bed-8678-71c2e2fc7484"
      }
    ],
    "meta": {
      "page": 1,
      "limit": 20,
      "total": 1,
      "totalPages": 1,
      "hasNextPage": false,
      "hasPreviousPage": false
    }
  }
}
```

Untuk custom frame, message menjadi `Custom frames retrieved successfully`, `frameType` bernilai `CUSTOM`, dan kedua tanggal terisi. `overlayUrl` berisi **key R2** (bukan URL lengkap); sambungkan dengan domain publik R2 untuk menampilkan gambar.

Daftar frame **belum menyertakan product yang terhubung** (`productIds` / `products`). Form edit frame belum dapat mengisi field "Cakupan" dari respons ini; backend perlu menambah `GET /frame/:id` atau menyertakan relasi product pada daftar.

### Ubah frame biasa — `PATCH /frame/:id`

Memerlukan token. Body **JSON** (bukan form-data, karena tidak ada upload file). Semua field opsional; kirim hanya yang berubah.

| Field        | Tipe     | Validasi                                                                    |
| ------------ | -------- | --------------------------------------------------------------------------- |
| `name`       | string   | Tidak kosong                                                                |
| `captureCount` | integer | ≥ 1; body JSON sehingga number biasa lolos validasi                         |
| `productIds` | string[] | Minimal 1 UUID v4, tidak boleh duplikat; **mengganti seluruh** relasi product |
| `slots`      | object[] | Minimal 1; sesuai [format slot](#format-slot); diperiksa terhadap canvas tersimpan |
| `isActive`   | boolean  | `true` atau `false`                                                         |

Field yang tidak dapat diubah dan ditolak `400 property <field> should not exist`: `frameType`, `overlayUrl` (gambar), `canvasWidth`, `canvasHeight`, `code`, `validFrom`, `validUntil`, dan `tenantId`. Untuk mengganti gambar, buat frame baru.

Contoh simpan form edit:

```json
{
  "name": "VATRAK",
  "productIds": ["7a889cf4-68b5-4df9-a7e7-10aeb9638496"],
  "isActive": true
}
```

Contoh simpan dari halaman "Atur Slot Foto":

```json
{
  "slots": [
    { "x": 60, "y": 60, "width": 750, "height": 500, "photoIndex": 1, "color": "#5A00C1", "rotation": 0 },
    { "x": 60, "y": 600, "width": 750, "height": 500, "photoIndex": 2, "color": "#FFC107", "rotation": 0 }
  ]
}
```

Respons: `200`, message `Frame data has been updated successfully`, `data` berisi record frame setelah diubah (bentuk sama seperti item `GET /frame`).

Error:

| Status | Message                                                                   | Penyebab                                                    |
| ------ | ------------------------------------------------------------------------- | ----------------------------------------------------------- |
| 400    | Pesan validasi DTO / slot                                                 | Field tidak valid, field terlarang, slot di luar canvas     |
| 400    | `This is a custom frame`                                                  | ID milik custom frame; gunakan `PATCH /frame/custom-frame/:id` |
| 400    | `One or more Products were not found or do not belong to this tenant`     | Product tidak ada atau milik tenant lain                    |
| 404    | `Frame not found`                                                         | Frame tidak ada pada tenant                                 |

Perilaku penting:

- `productIds` menghapus semua relasi lama lalu menyimpan daftar baru dalam satu transaction. Product nonaktif tetap boleh dipilih.
- Jumlah slot **belum dikunci**: request boleh mengirim jumlah slot berbeda dari yang tersimpan.
- Session yang sudah ada tidak terpengaruh perubahan slot, karena slot disalin ke session saat dibuat.
- Sinkronisasi desktop: setiap PATCH yang mengubah field apa pun (`name`, `slots`, `productIds`, `isActive`, atau periode berlaku) menyalakan `frame_sync_at` dalam transaction yang sama, sehingga desktop mengambil ulang daftar frame melalui `GET /desk/sync`. Body kosong `{}` tidak memicu sync. Field yang dimaksud: `name`, `captureCount`, `slots`, `productIds`, `isActive`, dan periode berlaku.

### Ubah custom frame — `PATCH /frame/custom-frame/:id`

Sama seperti `PATCH /frame/:id`, ditambah dua field opsional:

| Field        | Tipe   | Validasi                                                       |
| ------------ | ------ | -------------------------------------------------------------- |
| `validFrom`  | string | ISO 8601                                                       |
| `validUntil` | string | ISO 8601; sama atau setelah `validFrom` (yang dikirim atau yang tersimpan) |

```json
{
  "name": "Natal 2026",
  "validFrom": "2026-12-20T00:00:00+07:00",
  "validUntil": "2026-12-31T23:59:59+07:00"
}
```

Frame yang diubah harus ber-`frameType` `CUSTOM`; frame biasa menghasilkan `400 This is not a custom frame`. Respons dan error lainnya sama seperti `PATCH /frame/:id`.

Jika hanya salah satu tanggal yang dikirim, backend membandingkannya dengan tanggal yang tersimpan. Contoh: mengirim `validUntil` yang lebih awal dari `validFrom` tersimpan menghasilkan `400 Valid until must be on or after valid from`.

Endpoint lama `PATCH /frame/:id/status` sudah dihapus; ubah status melalui field `isActive` pada endpoint PATCH di atas.

## 9. Product

### Buat produk — `POST /product`

Memerlukan token, body JSON:

| Field      | Tipe     | Validasi                                                                      |
| ---------- | -------- | ----------------------------------------------------------------------------- |
| `name`     | string   | Tidak kosong; maksimal 100 karakter                                           |
| `price`    | integer  | 0–2147483647; DTO juga mengubah string angka seperti `"25000"` menjadi number |
| `boothIds` | string[] | Minimal 1 UUID v4, tidak boleh duplikat; booth harus ada dan milik tenant     |

```json
{
  "name": "Photo Session",
  "price": 25000,
  "boothIds": ["f9aef8b8-0e38-4c7a-9d83-d55ff2940ee7"]
}
```

Produk baru memiliki `isActive: true` dan `includedPrintQuantity: 2`. `locationId`, `boothId` (singular), `includedPrintQuantity`, dan `isActive` tidak diterima pada body create. Relasi many-to-many disimpan melalui `product_booths` menggunakan `boothIds`. Booth nonaktif masih boleh dipilih; repository memeriksa keberadaan dan tenant, bukan status booth. Product baru belum terhubung ke frame mana pun; hubungkan lewat `productIds` saat membuat atau mengubah frame (lihat [relasi frame](#relasi-frame-product-dan-booth)).

Schema harga sekarang `numeric(12, 2)`, tetapi DTO create dan filter harga masih hanya menerima integer. Nilai seperti `25000.50` belum diterima. Deklarasi `.$type<number>()` hanya mengubah tipe TypeScript, bukan konversi runtime: dengan konfigurasi Drizzle saat ini, harga yang dibaca dari kolom numeric berbentuk string, misalnya `"25000.00"`.

Respons: `201`, message `Product created successfully`, tanpa `data`.

Booth tidak ditemukan atau milik tenant lain: `404 Booth not found`. Pelanggaran foreign key yang ditangkap saat insert: `404 Not Found`. Product, relasi booth, dan pembaruan catalogue disimpan dalam satu transaction database.

### Daftar produk — `GET /product`

| Query opsional | Nilai                                                                                 |
| -------------- | ------------------------------------------------------------------------------------- |
| `minPrice`     | Integer ≥ 0                                                                           |
| `maxPrice`     | Integer ≥ 0; tidak lebih kecil dari `minPrice`                                        |
| `boothIds`     | Satu atau beberapa UUID v4 booth; cocok dengan salah satu booth pada `product_booths` |
| `status`       | `active`, `inactive`, atau keduanya                                                   |
| `page`         | Integer ≥ 1, default `1`                                                              |
| `limit`        | Integer 1–20, default `20`                                                            |

```http
GET /api/v1/product?minPrice=10000&maxPrice=50000&status=active&boothIds=f9aef8b8-0e38-4c7a-9d83-d55ff2940ee7&page=1&limit=20
```

Hasil dibatasi pada tenant di token, mengikuti [aturan pagination](#2-pagination-daftar). Filter `boothIds` menggunakan subquery sehingga satu product tidak berulang walaupun cocok dengan beberapa booth. `locationIds` **sudah tidak ada di DTO product** dan akan ditolak `400`; jangan mengirimkannya ke endpoint ini.

Setiap item berisi `id`, `tenantId`, `code`, `name`, `price`, `includedPrintQuantity`, `isActive`, `createdAt`, `updatedAt`, `createdBy`, `updatedBy`, dan `validAtBooths`. Field lama `locationId` dan `boothId` tidak ada pada schema product. Audit user dapat null.

`validAtBooths` adalah array `{ id, name }` untuk **seluruh booth yang terhubung** ke product, termasuk booth nonaktif dan booth di luar filter `boothIds`. Urutan array tersebut belum ditetapkan. Array kosong berarti tidak ada relasi booth yang ditemukan; bukan otomatis berlaku di semua booth.

Contoh respons:

```json
{
  "message": "Products retrieved successfully",
  "statusCode": 200,
  "data": {
    "items": [
      {
        "id": "7a889cf4-68b5-4df9-a7e7-10aeb9638496",
        "tenantId": "b86c550a-1acc-430f-8e71-969b3e3abe0f",
        "code": "PRD-1",
        "name": "Photo Session",
        "price": "25000.00",
        "includedPrintQuantity": 2,
        "isActive": true,
        "createdAt": "2026-10-24T03:00:00.000Z",
        "updatedAt": "2026-10-24T03:00:00.000Z",
        "createdBy": "9d9b3c91-1dc1-4bed-8678-71c2e2fc7484",
        "updatedBy": "9d9b3c91-1dc1-4bed-8678-71c2e2fc7484",
        "validAtBooths": [
          {
            "id": "f9aef8b8-0e38-4c7a-9d83-d55ff2940ee7",
            "name": "Booth Jakarta 01"
          }
        ]
      }
    ],
    "meta": {
      "page": 1,
      "limit": 20,
      "total": 1,
      "totalPages": 1,
      "hasNextPage": false,
      "hasPreviousPage": false
    }
  }
}
```

Rentang harga terbalik menghasilkan `400 Minimum price must not exceed maximum price`.

### Alur filter Location → Booth → Terapkan

1. Isi dropdown location melalui `GET /location/dropdown`.
2. Setelah location dipilih, panggil `GET /booth?locationIds=...&page=1&limit=20`; muat halaman berikutnya sesuai `meta`.
3. Simpan pilihan booth/harga/status sementara di FE. Ketika **Terapkan** ditekan, panggil `GET /product?boothIds=...&minPrice=...&maxPrice=...&status=...&page=1` sesuai field yang diisi.
4. Hapus pilihan booth yang tidak lagi sesuai ketika location berubah. Jangan kirim parameter kosong.

Saat ini memilih location saja belum dapat langsung memfilter product. Jika FE mengartikan location terpilih tanpa booth spesifik sebagai semua booth di location tersebut, FE perlu mengumpulkan semua ID booth yang cocok dari seluruh halaman sebelum mengirim `boothIds`. Jika location itu tidak memiliki booth, tampilkan hasil kosong; menghilangkan `boothIds` justru menghapus pembatasan booth. Untuk dukungan langsung atau daftar booth sangat besar, backend perlu menambah filter location; fitur itu belum tersedia.

Filter harga cetak tambahan, search product, dan sorting pilihan user juga belum ada pada DTO/query product.

### Ubah produk — `PATCH /product/:id`

Memerlukan token. Body JSON; semua field opsional, kirim hanya yang berubah.

| Field                   | Tipe     | Validasi                                                                   |
| ----------------------- | -------- | -------------------------------------------------------------------------- |
| `name`                  | string   | Tidak kosong; maksimal 100 karakter                                        |
| `price`                 | integer  | 0–2147483647; string angka seperti `"25000"` diubah menjadi number         |
| `boothIds`              | string[] | Minimal 1 UUID v4, tidak boleh duplikat; **mengganti seluruh** relasi booth |
| `includedPrintQuantity` | integer  | ≥ 0                                                                        |
| `isActive`              | boolean  | `true` atau `false`                                                        |

```json
{
  "name": "Photo Session",
  "price": 30000,
  "boothIds": ["f9aef8b8-0e38-4c7a-9d83-d55ff2940ee7"],
  "isActive": true
}
```

Respons: `200`, message `Product status updated successfully`, `data` berisi record product setelah diubah (tanpa `validAtBooths`; `price` berupa string seperti `"30000.00"`).

| Status | Message                                                              | Penyebab                                 |
| ------ | -------------------------------------------------------------------- | ---------------------------------------- |
| 400    | Pesan validasi DTO                                                   | Field tidak valid atau tidak dikenal     |
| 400    | `One or more booths were not found or do not belong to this tenant`  | Booth tidak ada atau milik tenant lain   |
| 404    | `Product not found`                                                  | Product tidak ada pada tenant            |

Perilaku penting:

- Update product, penggantian `product_booths`, dan penanda sync catalogue berjalan dalam satu transaction.
- `boothIds` tidak boleh array kosong (`400`), jadi product tidak bisa dilepas dari semua booth lewat endpoint ini. Gunakan `isActive: false` untuk menyembunyikannya.
- Karena frame tampil di booth lewat product, mengubah `boothIds` atau `isActive` juga mengubah daftar frame di booth terkait. Backend menyalakan `frame_sync_at` agar desktop mengambil ulang frame. Product nonaktif tidak bisa dipakai untuk payment, dan frame yang hanya terhubung ke product tersebut hilang dari booth.
- Mengubah `price` tidak memengaruhi payment yang sudah dibuat, karena nominal payment disimpan saat payment dibuat.

## 10. Voucher

### Buat voucher — `POST /voucher`

Memerlukan token, body JSON. Ada dua mode:

- **`SINGLE`**: satu kode voucher yang bisa dipakai berkali-kali sampai `quota` habis. Respons berupa JSON.
- **`BULK`**: backend membuat `quota` buah kode unik sekali pakai dari sebuah prefix. Respons berupa **file CSV** berisi kode-kode tersebut.

| Field             | Tipe     | Validasi                                                                  |
| ----------------- | -------- | ------------------------------------------------------------------------- |
| `mode`            | string   | `SINGLE` atau `BULK`                                                      |
| `voucherCode`     | string   | Wajib di kedua mode. Di-trim lalu **diubah ke huruf besar**; hanya `A-Z a-z 0-9 _ -`, maksimal 50 karakter. `SINGLE`: kode voucher. `BULK`: prefix, hanya huruf, 1–44 karakter (6 karakter acak ditambahkan di belakangnya) |
| `discountPercent` | number   | 1–100; maksimal 2 angka desimal                                           |
| `quota`           | integer  | 0–2147483647; wajib. `SINGLE`: batas total pemakaian. `BULK`: jumlah kode yang dibuat, **maksimal 10000** |
| `boothIds`        | string[] | Minimal 1 UUID v4, tidak boleh duplikat; booth harus ada dan milik tenant |
| `voucherType`     | string   | `EVENT`, `SYSTEM_ERROR`, atau `MIDTRANS_ERROR`                            |
| `validFrom`       | string   | Tanggal ISO 8601 valid                                                    |
| `validUntil`      | string   | Tanggal ISO 8601 valid; sama atau setelah `validFrom`. **Jam diganti backend menjadi 23:00 WIB** |

Contoh `SINGLE`:

```json
{
  "mode": "SINGLE",
  "voucherCode": "WELCOME10",
  "discountPercent": 10,
  "quota": 100,
  "boothIds": ["f9aef8b8-0e38-4c7a-9d83-d55ff2940ee7"],
  "voucherType": "EVENT",
  "validFrom": "2026-12-01T00:00:00+07:00",
  "validUntil": "2026-12-31T00:00:00+07:00"
}
```

Contoh `BULK` (membuat 20 kode dengan prefix `PROMO`):

```json
{
  "mode": "BULK",
  "voucherCode": "PROMO",
  "discountPercent": 10,
  "quota": 20,
  "boothIds": ["f9aef8b8-0e38-4c7a-9d83-d55ff2940ee7"],
  "voucherType": "EVENT",
  "validFrom": "2026-12-11T00:00:00Z",
  "validUntil": "2026-12-31T00:00:00Z"
}
```

Kirim `discountPercent` dan `quota` sebagai number JSON, bukan string. Jangan kirim `usedCount` atau `isActive`; nilai awalnya `0` dan `true` (voucher baru **langsung aktif**). Field lain seperti `voucherChildren` dan `imageJustification` ditolak `400`.

**`validUntil` selalu 23:00 WIB.** Backend mengambil tanggal `validUntil` menurut zona WIB lalu mengganti jamnya menjadi 23:00 WIB (16:00 UTC). Contoh: `2026-12-31T00:00:00Z` (07:00 WIB tanggal 31) disimpan sebagai `2026-12-31T16:00:00.000Z`. Input `2026-12-31T20:00:00Z` sudah masuk tanggal 1 Januari menurut WIB, sehingga disimpan sebagai 1 Januari 23:00 WIB. `validFrom` disimpan apa adanya.

#### Respons `SINGLE`

`201`, message `Voucher created successfully`, `data` berisi record voucher yang baru dibuat (bentuk sama seperti item [`GET /voucher`](#daftar-voucher--get-voucher)) dengan `mode: "SINGLE"` dan `voucherChildren: null`.

#### Respons `BULK` — file CSV

Backend membuat `quota` buah kode dengan format `{PREFIX}{6 karakter acak}`, misalnya `PROMOV3RXSJ`. Setiap kode berlaku **satu kali** (`quota: 1` per kode). Kode disimpan di kolom `voucher_children` (JSONB) pada baris voucher yang sama; prefix disimpan sebagai `voucherCode` dan `quota` sebagai total kuota.

Respons **bukan JSON** dan tidak dibungkus format `{ message, statusCode, data }`:

```http
HTTP/1.1 201 Created
Content-Type: text/csv; charset=utf-8
Content-Disposition: attachment; filename="vouchers-PROMO.csv"
```

```text
Voucher Code,Quota
PROMOV3RXSJ,1
PROMOSPG44U,1
PROMOCY24AL,1
```

File diawali BOM UTF-8 (agar Excel membaca encoding dengan benar) dan memakai pemisah baris `CRLF`. Nama file memakai prefix dalam huruf besar. CSV tidak disimpan di server, jadi kode hanya bisa diunduh **sekali** melalui respons ini. Untuk melihatnya lagi, baca `voucherChildren` dari `GET /voucher`.

Jika `quota` bernilai `0` pada mode `BULK`, tidak ada kode yang dibuat dan respons berupa JSON seperti mode `SINGLE`.

**Unduh otomatis di dashboard.** Browser tidak mengunduh respons `fetch`/axios secara otomatis. Periksa `Content-Type`, lalu picu unduhan dari blob:

```javascript
const res = await api.post('/voucher', form, { responseType: 'blob' });

if (res.headers['content-type']?.includes('text/csv')) {
  const name =
    res.headers['content-disposition']?.match(/filename="(.+)"/)?.[1] ?? 'vouchers.csv';
  const url = URL.createObjectURL(res.data);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
} else {
  const json = JSON.parse(await res.data.text()); // mode SINGLE
}
```

Dengan `responseType: 'blob'`, body error juga berupa blob; baca pesannya dengan `JSON.parse(await err.response.data.text())`. CORS saat ini belum meng-expose header `Content-Disposition`, sehingga dari origin lain nama file tidak terbaca dan kode di atas memakai `vouchers.csv`.

**Pengujian dengan cURL.** Flag `-OJ` menyimpan respons ke file dengan nama dari `Content-Disposition`:

```bash
curl -OJ --fail-with-body -X POST 'http://localhost:3001/api/v1/voucher' \
  -H 'Authorization: Bearer <encryptedToken>' \
  -H 'Content-Type: application/json' \
  -d @body.json
```

Jika request gagal, body error JSON tersimpan ke file bernama `voucher` (diambil dari URL). Di Postman/Bruno, respons CSV hanya ditampilkan sebagai teks; simpan melalui menu **Save Response**.

#### Aturan kode dan error

Kode voucher (`SINGLE`) atau prefix (`BULK`) unik per tenant tanpa membedakan huruf besar/kecil. Duplikat menghasilkan `409 Voucher code already exists`. Kode `SINGLE` diketik pelanggan di desktop (`voucherCode` pada `POST /payment`); untuk `BULK`, pelanggan mengetik salah satu kode di CSV, bukan prefix-nya. Backend selalu menyimpan kode dalam huruf besar, jadi `welcome10` disimpan sebagai `WELCOME10` dan prefix `promo` menghasilkan kode seperti `PROMOV3RXSJ`.

Desktop hanya menerima kode dengan panjang **3–50** karakter, sedangkan create voucher `SINGLE` belum membatasi panjang minimum. Kode `SINGLE` dengan 1–2 karakter bisa dibuat tetapi tidak akan pernah bisa dipakai pelanggan; frontend sebaiknya mewajibkan minimal 3 karakter.

Error validasi kode:

| Status | Message                                                                        | Penyebab                                                  |
| ------ | ------------------------------------------------------------------------------ | --------------------------------------------------------- |
| 400    | `Voucher code can only contain letters, numbers, underscores, and hyphens`     | Ada karakter lain, misalnya spasi                         |
| 400    | `Voucher code is required` / `Voucher code must not exceed 50 characters`      | Kosong atau terlalu panjang                               |
| 400    | `Voucher prefix for bulk mode must be 1-44 alphabetic characters`              | `BULK` dengan angka, `_`, `-`, atau lebih dari 44 karakter |
| 400    | `Bulk quota must not exceed 10000`                                             | `BULK` dengan `quota` > 10000                             |

Kode acak `BULK` memakai karakter `A-Z 0-9` secara merata. Keunikannya dijamin di dalam satu voucher, tetapi belum dicek terhadap kode voucher lain di tenant (peluang bentrok sangat kecil).

Relasi booth disimpan ke `voucher_booths`. Booth nonaktif masih boleh dipilih. Booth tidak ditemukan atau milik tenant lain menghasilkan `404 Booth not found`. Voucher dan relasinya berada dalam satu transaction. Pemetaan error database masih luas: semua `23505` menjadi pesan duplikat kode voucher dan semua `23503` menjadi pesan booth tidak ditemukan, tanpa memeriksa nama constraint. Walaupun schema mendukung `quota: null` untuk kuota tidak terbatas, DTO create belum menerima null.

### Daftar voucher — `GET /voucher`

Query yang sudah memengaruhi hasil repository:

| Query opsional | Nilai / perilaku                             |
| -------------- | -------------------------------------------- |
| `status`       | `active`, `inactive`, atau keduanya          |
| `quotaStatus`  | `available`, `exhausted`, atau keduanya      |
| `remainingMin` | Integer ≥ 0; batas bawah `quota - usedCount` |
| `remainingMax` | Integer ≥ 0; batas atas `quota - usedCount`  |
| `page`         | Integer 1–2147483647; default `1`            |
| `limit`        | Integer 1–100; default `20`                  |

```http
GET /api/v1/voucher?status=inactive&quotaStatus=available&remainingMin=1&page=1&limit=20
```

- `available`: quota null atau `quota - usedCount > 0`.
- `exhausted`: quota tidak null dan `quota - usedCount <= 0`.
- Status kuota tidak memeriksa `isActive` atau periode tanggal. `available` tidak otomatis berarti voucher boleh digunakan.
- Filter angka `remainingMin`/`remainingMax` tidak mencakup voucher dengan quota null.
- `remainingMin > remainingMax` menghasilkan `400 Minimum remaining quota must not exceed maximum remaining quota`.

Query berikut **diterima/divalidasi DTO tetapi belum diterapkan ke query database**:

| Query       | Validasi DTO                               | Default DTO |
| ----------- | ------------------------------------------ | ----------- |
| `search`    | String, maksimal 100 karakter setelah trim | Tidak ada   |
| `quotaMin`  | Integer ≥ 0                                | Tidak ada   |
| `quotaMax`  | Integer ≥ 0                                | Tidak ada   |
| `sortBy`    | `createdAt`, `name`, `quota`               | `createdAt` |
| `sortOrder` | `asc`, `desc`                              | `desc`      |

Jangan mengandalkan pencarian, rentang kuota total, atau sorting pilihan user dari parameter tersebut. **Pagination `page` dan `limit` sudah diterapkan**, dengan hasil dalam `data.items` dan metadata dalam `data.meta`. Urutan aktual selalu `createdAt DESC, id DESC`.

Setiap item berisi `id`, `tenantId`, `code`, `voucherCode`, `mode`, `voucherType`, `discountPercent`, `quota`, `usedCount`, `isActive`, `voucherChildren`, `imageJustification`, `validFrom`, `validUntil`, `createdBy`, `updatedBy`, `createdAt`, dan `updatedAt`. Untuk `BULK`, `voucherChildren` berisi array `{ voucherCode, quota }` seluruh kode beserta sisa kuotanya (`0` = sudah dipakai); untuk `SINGLE` nilainya `null`. Daftar ini bisa sangat besar untuk voucher `BULK` dengan kuota tinggi. Voucher lama yang dibuat sebelum kolom `mode` ada dapat memiliki `mode: null`. `discountPercent` berupa number. `remaining` hanya dipakai menghitung filter dan tidak ditambahkan ke respons. Quota, tanggal, serta audit user pada data tersimpan dapat null sesuai schema. Respons belum menyertakan `boothIds` atau `validAtBooths`. GET voucher belum menerima filter `boothIds` atau `locationIds`.

### Ubah voucher — `PATCH /voucher/:id`

Memerlukan token, body JSON. Menggantikan `PATCH /voucher/:id/status` yang sudah dihapus. Semua field opsional; kirim hanya yang ingin diubah.

| Field        | Tipe     | Validasi / perilaku                                                                                  |
| ------------ | -------- | ---------------------------------------------------------------------------------------------------- |
| `isActive`   | boolean  | `true`/`false`. Hanya mengubah flag; tidak mengecek kuota atau periode, dan tidak mengubah `usedCount` |
| `quota`      | integer  | 0–2147483647. Tidak boleh lebih kecil dari `usedCount`. **Tidak bisa diubah untuk voucher `BULK`** |
| `validUntil` | string   | Tanggal ISO 8601 valid. Jam diubah ke **23:00 WIB** pada tanggal tersebut (sama seperti create), lalu tidak boleh lebih awal dari `validFrom` yang tersimpan |
| `boothIds`   | string[] | Minimal 1 UUID v4, tidak boleh duplikat; semua booth harus ada dan milik tenant. **Mengganti seluruh** daftar booth voucher (bukan menambah) |

Field lain (`voucherCode`, `mode`, `discountPercent`, `validFrom`, `voucherType`, `usedCount`, dan lainnya) ditolak `400 property ... should not exist`. Body kosong `{}` diterima dan hanya memperbarui `updatedAt`/`updatedBy`.

```json
{ "isActive": false }
```

```json
{
  "quota": 150,
  "validUntil": "2027-01-31",
  "boothIds": ["f9aef8b8-0e38-4c7a-9d83-d55ff2940ee7"]
}
```

Langkah backend:

1. Ambil voucher milik tenant token. Tidak ada → `404 Voucher not found`.
2. Jika `quota` dikirim: voucher `BULK` → `400`; `quota` < `usedCount` → `400`.
3. Jika `validUntil` dikirim: ubah ke 23:00 WIB, lalu bandingkan dengan `validFrom`. Lebih awal → `400`.
4. Dalam satu transaction: cek semua `boothIds` (bila dikirim), update kolom voucher yang dikirim beserta `updatedBy`, lalu hapus semua baris `voucher_booths` voucher ini dan insert daftar baru. Jika satu langkah gagal, tidak ada yang tersimpan.

Respons: `200`, message `Voucher updated successfully`, **tanpa `data`**. Ambil ulang dari [`GET /voucher`](#daftar-voucher--get-voucher) bila dashboard perlu data terbaru.

```json
{
  "message": "Voucher updated successfully",
  "statusCode": 200
}
```

| Status | Message                                                                 | Penyebab                                                          |
| ------ | ----------------------------------------------------------------------- | ----------------------------------------------------------------- |
| 400    | Array pesan validasi                                                    | Tipe field salah, atau ada field yang tidak diizinkan             |
| 400    | `Quota of a bulk voucher cannot be changed`                             | `quota` dikirim untuk voucher `BULK`                              |
| 400    | `Quota must not be less than used count ({usedCount})`                  | `quota` lebih kecil dari jumlah pemakaian saat ini                |
| 400    | `Valid until must be on or after valid from`                            | `validUntil` (setelah diubah ke 23:00 WIB) lebih awal dari `validFrom` |
| 400    | `One or more booths were not found or do not belong to this tenant`     | Ada `boothIds` yang tidak ada atau milik tenant lain              |
| 404    | `Voucher not found`                                                     | Voucher tidak ada pada tenant token                               |
| 409    | `Quota must not be less than used count`                                | Voucher terpakai di antara pengecekan dan update sehingga `quota` baru melanggar constraint database |

Catatan perilaku:

- **`quota` pada `BULK`** ditolak karena kode di `voucherChildren` dibuat saat create; mengubah angka kuota tidak menambah atau mengurangi kode.
- **`boothIds`** menggantikan seluruh relasi booth. Untuk menambah satu booth, kirim daftar lama ditambah booth baru.
- Perubahan voucher tidak menyalakan flag sync; desktop membaca voucher langsung saat `POST /voucher/validate` dan `POST /payment`, jadi perubahan langsung berlaku.

## 11. Format query array

Filter array booth, product, dan voucher menerima satu nilai, nilai dipisah koma, atau query key berulang. Contoh setara untuk produk:

```http
GET /api/v1/product?status=active,inactive
GET /api/v1/product?status=active&status=inactive
```

Nama parameter berbeda antar modul: booth memakai **`statuses`**, product dan voucher memakai **`status`**. Booth menerima **`locationIds`**, sedangkan product menerima **`boothIds`**. Gunakan key biasa seperti `locationIds`, bukan `locationIds[]`. Jangan mengirim array sebagai teks JSON pada query; teks JSON hanya digunakan untuk `slots` dan `productIds` dalam form-data create frame.

Parameter array tidak boleh kosong. `status=` atau `status=active,` gagal validasi. Dalam satu filter array, item dicocokkan sebagai pilihan OR; filter berbeda digabungkan sebagai AND.

Perbedaan format input:

| Tempat input                          | Contoh                                                   |
| ------------------------------------- | -------------------------------------------------------- |
| Body JSON product/voucher (POST/PATCH) | `"boothIds": ["f9aef8b8-0e38-4c7a-9d83-d55ff2940ee7"]`   |
| Field Text form-data create frame     | `productIds` = `["7a889cf4-68b5-4df9-a7e7-10aeb9638496"]` |
| Body JSON PATCH frame                 | `"productIds": ["7a889cf4-68b5-4df9-a7e7-10aeb9638496"]` |
| Query GET product                     | `?boothIds=f9aef8b8-0e38-4c7a-9d83-d55ff2940ee7`         |

Product dan voucher memakai body JSON. Create frame memakai form-data karena ada file; PATCH frame memakai body JSON karena tidak ada file. Jangan mengirim array sebagai string JSON pada body JSON. Gunakan UUID aktual dari database dengan kapitalisasi konsisten; pengecekan duplikat saat ini membandingkan string secara langsung.

## 12. Alur pengujian manual di Postman

1. Buat tenant melalui `POST /tenant` (atau seed CLI) dan simpan `data.id`.
2. Register dengan tenant tersebut, lalu login dan simpan `encryptedToken`.
3. Coba `GET /private` dengan Bearer token untuk memastikan autentikasi berhasil.
4. Buat lokasi, ambil ID melalui `GET /location`, lalu aktifkan dengan `PATCH /location/:id` body `{ "isActive": true }`.
5. Gunakan ID dari `GET /location/dropdown` untuk membuat booth. Ambil ID booth melalui `GET /booth?locationIds=...`; hasilnya ada di `data.items`. Aktifkan booth bila diperlukan.
6. Buat product dengan `boothIds` berupa array JSON, lalu ambil ID-nya melalui `GET /product`.
7. Upload frame biasa atau custom frame melalui form-data dengan `captureCount`, `productIds`, dan `slots` sebagai teks, lalu cek hasil melalui `GET /frame` atau `GET /frame/custom-frame`.
8. Uji `PATCH /frame/:id` dengan body JSON, misalnya ubah `name` atau `slots`. Uji juga `PATCH /product/:id`, `PATCH /booth/:id`, dan `PATCH /location/:id` dengan field yang berbeda-beda.
9. Buat voucher `SINGLE` dengan `boothIds` dan pastikan respons JSON berisi record. Lalu buat voucher `BULK` dan pastikan respons berupa file CSV berisi `quota` baris kode. Uji juga `voucherCode` huruf kecil (harus tersimpan huruf besar) dan prefix `BULK` berisi angka (harus `400`). Voucher baru langsung aktif; uji `PATCH /voucher/:id` dengan `{ "isActive": false }` untuk menonaktifkannya. Uji juga `quota` di bawah `usedCount` (harus `400`), `quota` pada voucher `BULK` (harus `400`), `validUntil` sebelum `validFrom` (harus `400`), dan `boothIds` baru (cek tabel `voucher_booths` berisi daftar baru saja).
10. Uji alur filter location → booth → product melalui GET. Kirim hanya parameter yang didukung DTO; reset `page` menjadi `1` ketika filter diterapkan.


Pengujian desktop (install, payment, session) ada di [API-desktop.md](API-desktop.md#8-alur-pengujian-manual-di-postman).

## 13. Batasan implementasi

| Bagian               | Kondisi saat ini dan dampaknya |
| -------------------- | ------------------------------ |
| PATCH frame: slot    | Jumlah slot belum dikunci, `photoIndex` belum dicek unik dan berurutan, dan rotasi diabaikan saat cek batas canvas |
| Frame: `captureCount` | Nilainya belum dibandingkan dengan jumlah slot / `photoIndex` |
| Voucher: panjang kode `SINGLE` | Create tidak membatasi panjang minimum, sedangkan desktop hanya menerima 3–50 karakter |
| Voucher BULK: keunikan kode | Kode acak dijamin unik di dalam satu voucher, tetapi belum dicek terhadap voucher lain di tenant |
| Voucher BULK: CSV    | File hanya bisa diunduh sekali dari respons create; belum ada endpoint unduh ulang. CORS belum meng-expose `Content-Disposition` |
| PATCH voucher: respons | Tidak mengembalikan `data`; dashboard harus memanggil `GET /voucher` lagi untuk menampilkan hasil. `GET /voucher` sendiri belum menyertakan `boothIds`, jadi daftar booth yang baru disimpan belum bisa ditampilkan |
| Relasi frame di respons | `GET /frame` dan `GET /frame/custom-frame` belum menyertakan product yang terhubung; belum ada `GET /frame/:id` |
| `frameType` create   | DTO belum memakai enum dan belum menolak `CUSTOM` pada `POST /frame` |
| Harga product        | Schema memakai `numeric(12, 2)` dengan representasi runtime string, sedangkan tipe TypeScript diberi `number` dan DTO masih membatasi input integer |
| PATCH product: `boothIds` kosong | DTO mewajibkan minimal 1 booth, sehingga product tidak bisa dilepas dari semua booth |
| Respons relasi booth | Hanya GET product yang menyertakan `validAtBooths`; GET frame/voucher dan katalog install belum menyertakan detail relasi |
| Catalogue/sync       | Create dan PATCH product/frame memperbarui catalogue dalam transaction yang sama. Flag `frame_sync_at` berlaku per tenant, sehingga hanya booth pertama yang polling `GET /desk/sync` yang menerima perubahan frame (lihat [API-desktop.md](API-desktop.md#9-batasan-implementasi)). Sync product dan voucher belum punya endpoint |
| Upload R2 (tenant/frame) | Upload mendahului validasi product/insert database. Tenant dan frame sama-sama menghapus file bila insert gagal |

Endpoint yang menerima daftar booth atau product memeriksa keberadaan dan tenant saat membaca, tetapi tidak mengunci baris booth. Pemetaan error foreign key saat insert masih umum seperti dijelaskan per modul. Validasi UUID tidak menggantikan validasi keberadaan atau kepemilikan resource.

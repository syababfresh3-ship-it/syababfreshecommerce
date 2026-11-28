# Templat WhatsApp Authentication untuk OTP COD — `syabab_otp`

Dicipta oleh pemilik di WhatsApp Manager (Meta Business Suite). Diperlukan supaya kod OTP COD dihantar dari nombor Official
(bukan gateway). Kelulusan templat Authentication biasanya beberapa minit.

## Langkah
1. Meta Business Suite → WhatsApp Manager → akaun **SyababFresh** → **Message templates** → **Create template**.
2. **Category:** Authentication. **Name:** `syabab_otp`. **Languages:** tambah **Malay (ms)** dan **English (en)**.
3. Kandungan (Meta jana teks secara automatik untuk kategori ini):
   - **Code delivery:** Copy code (butang "Salin kod" / "Copy code").
   - Tanda **Add security recommendation** ("Untuk keselamatan anda, jangan kongsi kod ini").
   - Tanda **Add expiry time**: 5 minit (sama dengan tempoh sah kod dalam sistem).
4. Submit. Status perlu **Approved** untuk kedua-dua bahasa (sekurang-kurangnya `ms`; sistem jatuh ke `en` jika `ms` tiada).

## Dalam sistem
- Admin → Settings → WhatsApp → kad **OTP COD**: hidupkan, nama templat (`syabab_otp`), bahasa (`ms`), tempoh ingat nombor (30 hari),
  dan butang **Hantar ujian** ke nombor sendiri. Respons menunjukkan `via: whatsapp` (templat berjaya) atau `via: gateway`
  (templat gagal — ralat Meta dipaparkan; kod tetap sampai melalui gateway untuk ujian).
- Payload yang dihantar: body `{{1}}` = kod, butang URL indeks 0 = kod (format wajib Meta untuk Authentication).
- Nombor yang sah direkod dalam `cod_verified_phones` (migration 173); pesanan COD dari checkout kedai (`/api/orders`,
  `/api/store/guest-order`) ditolak 403 `COD_OTP_REQUIRED` jika ciri hidup dan nombor belum sah. LP tidak disentuh.

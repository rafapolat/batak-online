# Batak — Canlı Çok Oyunculu Kurulum & Ücretsiz Yayına Alma Rehberi

Bu proje **Supabase Free Tier + Vercel Free Tier** üzerinde tamamen ücretsiz, sunucu maliyeti olmadan ve **%100 hile korumalı** (`room_secrets` tablosu istemcilere tamamen kapalı, tüm kural doğrulamaları PostgreSQL `SECURITY DEFINER` RPC fonksiyonlarında) çalışacak şekilde tasarlanmıştır.

---

## 1. Supabase Projesi Açma (1 Dakika)

1. https://supabase.com adresine girip **New Project** butonuna tıklayın (Free plan yeterlidir).
2. Proje adını (`batak-online`), veritabanı şifresini ve en yakın bölgeyi (`Frankfurt / eu-central-1`) seçip oluşturun.
3. Proje açıldığında sol menüden **Project Settings (⚙️) → Data API** ekranına gidin ve şu iki değeri not edin:
   - **Project URL** (`VITE_SUPABASE_URL`)
   - **anon / public Key** (`VITE_SUPABASE_ANON_KEY`)

---

## 2. Veritabanı Şemasını ve Kural Motorunu Yükleme

1. Supabase sol menüsünden **SQL Editor → New Query** ekranını açın.
2. Bu projedeki [`supabase/schema.sql`](./supabase/schema.sql) dosyasının tamamını kopyalayıp editöre yapıştırın ve **Run** butonuna basın.
3. Bu işlem tek seferde:
   - Tabloları (`profiles`, `rooms`, `room_players`, `room_secrets`, `matches`, `match_participants`, `match_rounds`),
   - Liderlik tablosu görünümünü (`leaderboard_stats`),
   - Hile korumalı RLS güvenlik politikalarını (`room_secrets` istemcilere tamamen kapalı),
   - Atomik ve `FOR UPDATE` kilitli tüm oyun RPC fonksiyonlarını oluşturur ve Realtime yayınını aktif eder.

---

## 3. Hızlı Üyelik İçin E-posta Onayını Kapatma

Arkadaşlarınızın kayıt olur olmaz e-posta doğrulama linki beklemeden anında masaya oturabilmesi için:

1. Supabase sol menüsünden **Authentication → Providers → Email** bölümünü açın.
2. **Confirm email** seçeneğini **OFF (Kapalı)** konumuna getirin ve **Save** butonuna basın.

---

## 4. Realtime Kontrolü

`schema.sql` dosyası `rooms` ve `room_players` tablolarını otomatik olarak `supabase_realtime` yayınına ekler. Kontrol etmek isterseniz:
- Supabase sol menüsünden **Database → Publications → supabase_realtime** altında `rooms` ve `room_players` tablolarının açık olduğunu doğrulayabilirsiniz.

---

## 5. Yerelde Çalıştırma ve Test

1. Klasördeki `.env.example` dosyasını `.env` adıyla kopyalayıp Supabase bilgilerinizi girin:
   ```env
   VITE_SUPABASE_URL=https://PROJE_KODUNUZ.supabase.co
   VITE_SUPABASE_ANON_KEY=eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...
   ```
   *(Not: `.env` tanımlamadan da `npm run dev` çalıştırıp **Yerel Botlarla Pratik Modu**'nda tüm arayüzü ve kuralları hemen test edebilirsiniz.)*
2. Komutları çalıştırın:
   ```bash
   npm install
   npm test
   npm run dev
   ```

---

## 6. Vercel'e 2 Dakikada Ücretsiz Deploy

1. Projeyi GitHub hesabınızdaki bir repoya yükleyin (`git init`, `git add .`, `git commit -m "initial"`, `git push`).
2. https://vercel.com panelinden **Add New → Project** deyip GitHub reponuzu seçin.
3. **Environment Variables** bölümüne şu iki değişkeni ekleyin:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
4. **Deploy** butonuna tıklayın (`vercel.json` sayesinde `/room/ABC123` davet linkleri doğrudan çalışır).

### Telefona Uygulama (PWA) Olarak Ekleme
- **iPhone (Safari):** Siteyi açın → **Paylaş** simgesi → **Ana Ekrana Ekle**.
- **Android (Chrome):** Siteyi açın → Sağ üst **⋮** menüsü → **Ana ekrana ekle / Uygulamayı yükle**.

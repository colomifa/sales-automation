# Posfix Satış Otomasyonu

Türkçe B2B/e-ticaret potansiyel müşteri CRM arayüzü.

## Mimari

- GitHub: kaynak kod ve sürüm takibi
- Railway: uygulama sunucusu ve PostgreSQL
- Express: API ve statik arayüz sunumu
- PostgreSQL: firma kayıtlarının kalıcı saklanması

## Railway ayarları

Uygulama servisinde `DATABASE_URL` değişkeni, Railway servis referansı olarak `${{Postgres.DATABASE_URL}}` değerine ayarlanmalıdır. Veritabanı servisi kendi parolasını Railway tarafından üretilen değişkenlerde tutar.

## API

- `GET /api/health` — veritabanı bağlantı kontrolü
- `GET /api/companies` — firma kayıtlarını listeler
- `POST /api/companies` — yeni firma kaydeder

Yeni kurulumda tablo ve indeksler otomatik oluşturulur. Veritabanı boşsa arayüzü göstermek için üç adet açıkça demo olarak işaretlenmiş örnek kayıt eklenir.

## Geliştirme

```bash
npm install
npm run build
npm start
``

## Güvenlik ve kapsam

Görünen örnek firmalar kurgusaldır. Gerçek firma keşfi, kaynak/kanıt doğrulaması, karar verici araştırması ve kullanıcı kimlik doğrulaması sonraki geliştirme adımlarıdır. E-posta ve WhatsApp gönderimi devre dışıdır; kullanıcı onayı ve ilgili izin/ret kontrolleri olmadan gönderim yapılmamalıdır. API şu an dahili uygulama prototipi içindir; internete açılmadan önce kimlik doğrulama, yetkilendirme, hız sınırlama ve denetim kaydı eklenmelidir.

# Posfix Satış Otomasyonu

Türkçe B2B/e-ticaret potansiyel müşteri CRM arayüzü.

## Durum
İlk arayüz iskeleti hazırlandı. Görünen firma ve kişi verileri tamamen kurgusal demo kayıtlarıdır. Gerçek firma keşfi, Supabase veritabanı, kimlik doğrulama, karar verici araştırması ve mesaj sağlayıcıları henüz bağlanmamıştır. E-posta ve WhatsApp gönderimi varsayılan olarak kapalıdır.

## Railway
Build: `npm run build`
Start: `npm run start`

## Sonraki aşamalar
- Supabase Auth ve PostgreSQL + RLS
- Kaynak ve kanıt URL'si içeren firma keşif modülü
- Yalnızca herkese açık kurumsal iletişim bilgileri
- KVKK, 6563/İYS, izin ve ret kontrolleri
- Kanal bazlı ayrı insan onayı
- E-posta ve resmî WhatsApp Business Platform entegrasyonu

Mesaj gönderimi hukuki dayanak/izin, kanal politikası ve kullanıcı onayı olmadan etkinleştirilmemelidir.

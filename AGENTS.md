# examAddOn Geliştirme, JSON Sözleşme Tutarlılığı ve Otomatik Git Yayın Talimatları (AGENTS.md)

Bu dosya, `examAddOn` (`https://github.com/berkdepo03/examAddOn.git`) bağımsız tarayıcı eklentisi üzerinde yapılacak **her türlü kod, arayüz, sözleşme, test ve sürüm müdahalesinde** uyulması zorunlu mühendislik kurallarını tanımlar.

---

## 0. Mutlak Kontrast ve Okunabilirlik Standardı (4.5:1 – 7.0:1)
- Popup (`extension/popup.*`), e-Okul Shadow DOM yüzen paneli (`extension/content-eokul.js`), satır altı önizleme şeritleri (`extension/shared-eokul-core.js`) ve tek dosya test aracında üretilen **her metin, rozet, buton ve uyarı kutusu** arka planıyla en az `4.5:1` (hedef `≥ 5.0:1`) kontrast sağlamalıdır.
- Menü ve sekme başlıkları dar ekranda yatay kaydırma çubuğu çıkarmadan `flex-wrap` ile alt satıra sarmalıdır.

---

## 1. Kapsam İzolasyonu, İnceleme Modu ve Veri Güvenliği
1. **Tam Bağımsızlık:** `examAddOn`, ana web uygulamasından (`ExamAndRead`) tamamen ayrı bir projedir. Ana siteyle yalnızca `docs/JSON_DATA_CONTRACT.md` ve `schemas/` altındaki versiyonlu JSON sözleşmeleri üzerinden haberleşir.
2. **İnceleme Modu (`Investigation-Only Mode`):** Kullanıcı yalnızca bir konuyu incelemeyi, araştırmayı veya hata kaynağını bulmayı istediğinde kod dosyalarında değişiklik ve Git commit/push **yapılmaz**.
3. **Gerçek Öğrenci Bilgisi Yasağı (`Zero Real Student Data`):** Testlerde, şemalarda, örnek paketlerde, dokümanlarda, kod yorumlarında veya `CHANGELOG.md` içinde hiçbir gerçek öğrenci adı, soyadı veya okul numarası kullanılamaz; yalnızca kurgusal örnek veriler kullanılır.
4. **Güvenlik Değişmezleri:**
   - %100 yerel çalışır; harici sunucuya öğrenci veya not verisi gönderilmez.
   - e-Okul üzerindeki **Kaydet** butonuna asla otomatik tıklanmaz; yalnızca görsel vurgu yapılır.
   - Öğrenci listesi güncellemesinde eksik öğrenciler **ASLA silinmez** (`NEVER_DELETE_MISSING_STUDENTS`).
   - Uygulama içi onaylarda tarayıcının ham `window.confirm` / `window.alert` kutuları kullanılmaz.

---

## 2. Versiyonlu JSON Veri Sözleşmesi ve Gizli Fallback Yasağı
1. **Tek Sürüm Senkronizasyonu:** Her değişiklikte eklenti sürümü SemVer (`MAJOR.MINOR.PATCH`) disipliniyle artırılır ve şu dosyalar **aynı anda** eşitlenir:
   - `package.json` (`version`)
   - `extension/manifest.json` (`version`)
   - `extension/shared-eokul-core.js` (`EXTENSION_VERSION`)
   - `CHANGELOG.md` (yeni sürüm kaydı)
2. **JSON Format Sürümü Takibi:**
   - Geriye dönük uyumlu isteğe bağlı alan eklemelerinde `MINOR` artırılır; kırıcı alan değişikliklerinde `MAJOR` artırılır ve `SCORE_PACKET_PARSERS_BY_MAJOR` adaptör tablosu ile `schemas/` güncellenir.
   - Uyumsuz `MAJOR` sürümü, eksik `schemaVersion` veya yanlış dosya türü geldiğinde sessiz fallback **KESİNLİKLE YASAKTIR**; iki tarafın sürümü açıkça raporlanır.

---

## 3. Zorunlu Doğrulama ve Otomatik Git Commit, Tag & Push Kuralı
Kullanıcı açıkça tersini belirtmediği sürece, onaylanmış **her değişikliğin sonunda** kullanıcıdan ayrıca onay beklemeden şu adımlar otomatik yürütülür:

1. **Sıfır-Hata Doğrulama Kapısı:**
   - `npm run verify && npm run build` sıfır hatayla çalıştırılır (sürüm eşitliği, sözleşme adaptör testleri, ZIP ve tek dosya HTML üretimi).
2. **Otomatik Commit, Sürüm Etiketi (`Tag`) ve GitHub Push:**
   - `git status` kontrol edilerek yalnızca temiz kaynak dosyaların sahnelendiği (`dist/` git dışı) doğrulanır.
   - `git add -A` → açıklayıcı `vX.Y.Z: ...` mesajıyla `git commit` → `git tag -a vX.Y.Z -m "examAddOn vX.Y.Z"` → `git push origin main --tags` otomatik çalıştırılır.
   - Not: Bu depo GitHub'da **SHA-256** nesne formatı ile yapılandırılmıştır.

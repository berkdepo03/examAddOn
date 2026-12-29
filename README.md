# examAddOn — Hızlı Oku ↔ e-Okul Bağımsız Tarayıcı Eklentisi

**Sürüm:** `v1.7.2` · **Biçimler:** Violentmonkey / Tampermonkey Tek Dosya (`.user.js`), Tek Dosya HTML, Chrome/Edge/Firefox Manifest V3 · **Çalışma Modeli:** %100 Yerel

`examAddOn`, ana web uygulamasından ([Hızlı Oku / ExamAndRead](https://github.com/berkdepo03/ExamAndRead)) **tamamen bağımsız** olarak geliştirilen ve sürümlenen tarayıcı eklentisidir. İki proje birbirine **versiyonlu JSON veri sözleşmeleri** üzerinden bağlanır; böylece iki taraf farklı zamanlarda güncellense bile uyumsuzluk kaynaklı hatalar anında ve açıkça tespit edilir.

---

## Sürüm ve JSON Uyumluluk Matrisi

| Bileşen / Sözleşme | Kimlik (`format` / kanal) | Geçerli Sürüm | Desteklenen Aralık |
| :--- | :--- | :---: | :---: |
| **Tarayıcı Eklentisi / Userscript** | `examAddOn` (`extension/manifest.json` & `userscript/examAddOn.user.js`) | `v1.7.2` | — |
| **Puan Paketi (Hızlı Oku → Eklenti)** | `hizli-oku.eokul.score-packet` | `v1.1.0` | `v1.0.0 – v1.1.0` (`v1.x`) |
| **Öğrenci Listesi Paketi (Eklenti → Hızlı Oku)** | `hizli-oku.eokul.roster-bundle` | `v1.1.0` | `v1.0.0 – v1.1.0` (`v1.x`) |
| **Canlı Sekme Köprüsü** | `HIZLI_OKU_EOKUL_BRIDGE_V1` | `v1.1.0` | `v1.x` |

> Ayrıntılı alan tanımları, SemVer kuralları ve sürüm geçiş politikası için bkz. [`docs/JSON_DATA_CONTRACT.md`](docs/JSON_DATA_CONTRACT.md) ve [`schemas/`](schemas/).

### Versiyon Uyumluluk Davranışı (Sessiz Bozulma Yok)
- **Tam Uyum (`v1.1.0`):** Doğrudan yüklenir ve `JSON v1.1.0 ✓` rozeti gösterilir.
- **Eski Uyumlu Sürüm (`v1.0.0`):** v1.0 uyumluluk adaptörü ile okunur ve bilgilendirme etiketi gösterilir.
- **Yeni Küçük Sürüm (ör. `v1.2.0`, aynı Major `v1`):** Geriye dönük uyumlu alanlar okunur; kullanıcıya eklentiyi güncellemesi için açık sarı uyarı gösterilir.
- **Kırıcı Ana Sürüm (ör. `v2.0.0`):** Güvenlik nedeniyle aktarım durdurulur; hem gelen JSON sürümü hem de eklentinin desteklediği sürüm açık hata mesajıyla gösterilir.
- **Yanlış Dosya Türü:** Öğrenci listesi JSON'u puan yükleme alanına verilirse (veya tersi) format kimliğinden anında yakalanır.

---

## Klasör Yapısı

```text
examAddOn/
├── userscript/
│   └── examAddOn.user.js        # 🦊 Firefox Violentmonkey / Tampermonkey tek dosya (.user.js)
├── standalone/
│   └── examAddOn-tek-dosya.html # 📄 Tek dosya HTML (Violentmonkey indirici + Test Lab + Bookmarklet + ZIP)
├── extension/                   # Tarayıcıya doğrudan yüklenebilir Manifest V3 eklenti klasörü
│   ├── manifest.json            # Eklenti sürümü (1.7.2) ve içerik betiği tanımları
│   ├── shared-eokul-core.js     # Çekirdek motor + versiyonlu JSON ayrıştırıcı + satır altı önizleme
│   ├── content-eokul.js         # e-Okul sayfası Shadow DOM yüzen paneli
│   ├── content-hizlioku.js      # Hızlı Oku sekmesi çift yönlü canlı köprüsü
│   ├── popup.html / .css / .js  # Tarayıcı araç çubuğu açılır paneli
│   └── README.txt               # ZIP paketi içi kısa kurulum rehberi
├── schemas/                     # JSON Schema (Draft 2020-12) sözleşme dosyaları
│   ├── score-packet.v1.schema.json
│   └── roster-bundle.v1.schema.json
├── docs/
│   └── JSON_DATA_CONTRACT.md    # Resmi JSON versiyonlama ve uyumluluk şartnamesi
├── scripts/
│   ├── build.mjs                # Sıfır bağımlılıklı userscript + tek dosya HTML + MV3 ZIP üreticisi
│   └── verify-contracts.mjs     # Sürüm tutarlılığı, JSON adaptör ve Violentmonkey testleri
└── dist/                        # Yerel `npm run build` çıktıları (git dışı)
```

---

## Kurulum

### 🦊 Mozilla Firefox — Violentmonkey (En Hızlı · Tek Dosya Sürükle-Bırak)
> **Not:** Violentmonkey `.html` dosyalarını değil, `// ==UserScript==` başlıklı tek dosya **`.user.js`** betiklerini kurar.

1. **Doğrudan 1 Tıkla Kurulum (Otomatik Güncellemeli):** Violentmonkey kurulu Firefox'ta şu bağlantıyı açın:  
   `https://raw.githubusercontent.com/berkdepo03/examAddOn/main/userscript/examAddOn.user.js`
2. **Sürükle-Bırak Kurulum:** [`userscript/examAddOn.user.js`](userscript/examAddOn.user.js) dosyasını (veya [`standalone/examAddOn-tek-dosya.html`](standalone/examAddOn-tek-dosya.html) içinden indirilen `.user.js` dosyasını) doğrudan Firefox penceresine sürükleyip bırakın ve **Kurulumu Onayla** düğmesine basın.
3. Canlı `e-okul.meb.gov.tr`, `http://localhost` (Hızlı Oku) ve yerel `.html` dosyaları arasında `GM_getValue / GM_setValue / GM_addValueChangeListener` ile **tam çift yönlü canlı köprü** otomatik çalışır.

### 📄 Tek Dosya HTML (İndirilebilir Test, Violentmonkey İndirici, Bookmarklet & ZIP)
- [`standalone/examAddOn-tek-dosya.html`](standalone/examAddOn-tek-dosya.html) dosyasını doğrudan indirip Firefox/Chrome'da açabilirsiniz; içinde `.user.js` indirme, canlı e-Okul HTML test laboratuvarı, kurulumsuz Bookmarklet ve çevrimdışı MV3 `.zip` paketleyici tek dosyada bulunur.

### Google Chrome / Microsoft Edge (Manifest V3)
1. Bu depoyu klonlayın veya `npm run build` ile oluşturulan `dist/examAddOn-v1.7.2.zip` dosyasını bir klasöre çıkarın.
2. `chrome://extensions` (Edge: `edge://extensions`) adresini açın.
3. Sağ üstten **Geliştirici modu** anahtarını açın.
4. **Paketlenmemiş öğe yükle** butonuna tıklayıp `extension/` klasörünü (içinde `manifest.json` bulunan klasör) seçin.
5. Yerel kaydedilmiş `.html` dosyalarıyla test etmek için eklentinin *Ayrıntılar* ekranından **"Dosya URL'lerine erişime izin ver"** anahtarını açın.

### Mozilla Firefox
1. `about:debugging#/runtime/this-firefox` adresini açın.
2. **Geçici Eklenti Yükle…** butonuna tıklayıp `extension/manifest.json` dosyasını seçin.

---

## Geliştirme, Doğrulama ve Paketleme

Harici `npm` bağımlılığı gerekmez (Node.js 18+ yeterlidir):

```bash
# 1. Sürüm tutarlılığını ve tüm JSON uyumluluk testlerini çalıştır
npm run verify

# 2. Chrome/Edge/Firefox ZIP paketini ve tek dosya HTML test/yer imi aracını üret
npm run build
```

Üretilen dosyalar:
- `userscript/examAddOn.user.js` — Violentmonkey / Tampermonkey tek dosya userscript (depoda takip edilir)
- `standalone/examAddOn-tek-dosya.html` — Tek dosya HTML kurulum & test aracı (depoda takip edilir)
- `dist/examAddOn-v1.7.2.zip` — Kuruluma hazır Manifest V3 eklenti paketi

---

## Güvenlik İlkeleri
- **%100 Yerel:** Hiçbir öğrenci veya not verisi harici sunucuya iletilmez.
- **Manuel Kaydetme:** e-Okul üzerindeki **Kaydet** butonuna asla otomatik tıklanmaz; yalnızca görsel vurgu yapılır.
- **Kayıpsız Liste Senkronizasyonu:** Yeni e-Okul listesinde görünmeyen öğrenciler asla silinmez; pasif durum ve tarihli açıklama notuyla korunur.

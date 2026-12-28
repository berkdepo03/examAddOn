# examAddOn — Hızlı Oku ↔ e-Okul Bağımsız Tarayıcı Eklentisi

**Sürüm:** `v1.2.0` · **Manifest:** V3 (Chrome / Edge / Firefox) · **Çalışma Modeli:** %100 Yerel (Harici Sunucu Yok)

`examAddOn`, ana web uygulamasından ([Hızlı Oku / ExamAndRead](https://github.com/berkdepo03/ExamAndRead)) **tamamen bağımsız** olarak geliştirilen ve sürümlenen tarayıcı eklentisidir. İki proje birbirine **versiyonlu JSON veri sözleşmeleri** üzerinden bağlanır; böylece iki taraf farklı zamanlarda güncellense bile uyumsuzluk kaynaklı hatalar anında ve açıkça tespit edilir.

---

## Sürüm ve JSON Uyumluluk Matrisi

| Bileşen / Sözleşme | Kimlik (`format` / kanal) | Geçerli Sürüm | Desteklenen Aralık |
| :--- | :--- | :---: | :---: |
| **Tarayıcı Eklentisi** | `examAddOn` (`extension/manifest.json`) | `v1.2.0` | — |
| **Puan Paketi (Hızlı Oku → Eklenti)** | `hizli-oku.eokul.score-packet` | `v1.1.0` | `v1.0.0 – v1.1.0` (`v1.x`) |
| **Öğrenci Listesi Paketi (Eklenti → Hızlı Oku)** | `hizli-oku.eokul.roster-bundle` | `v1.0.0` | `v1.0.0` (`v1.x`) |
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
├── extension/                   # Tarayıcıya doğrudan yüklenebilir Manifest V3 eklenti klasörü
│   ├── manifest.json            # Eklenti sürümü (1.2.0) ve içerik betiği tanımları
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
│   ├── build.mjs                # Sıfır bağımlılıklı ZIP + tek dosya HTML test aracı üreticisi
│   └── verify-contracts.mjs     # Sürüm tutarlılığı ve JSON adaptör testleri
└── dist/                        # `npm run build` çıktıları (git dışı)
```

---

## Kurulum

### Google Chrome / Microsoft Edge
1. Bu depoyu klonlayın veya `npm run build` ile oluşturulan `dist/examAddOn-v1.2.0.zip` dosyasını bir klasöre çıkarın.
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

Üretilen dosyalar (`dist/`):
- `dist/examAddOn-v1.2.0.zip` — Kuruluma hazır Manifest V3 eklenti paketi
- `dist/hizli-oku-eokul-eklenti-test.html` — Kurulumsuz çevrimdışı test laboratuvarı, gerçek e-Okul HTML yükleyici, Bookmarklet ve offline ZIP üreticisi

---

## Güvenlik İlkeleri
- **%100 Yerel:** Hiçbir öğrenci veya not verisi harici sunucuya iletilmez.
- **Manuel Kaydetme:** e-Okul üzerindeki **Kaydet** butonuna asla otomatik tıklanmaz; yalnızca görsel vurgu yapılır.
- **Kayıpsız Liste Senkronizasyonu:** Yeni e-Okul listesinde görünmeyen öğrenciler asla silinmez; pasif durum ve tarihli açıklama notuyla korunur.

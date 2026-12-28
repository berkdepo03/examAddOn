# JSON Veri Sözleşmesi ve Versiyonlama Şartnamesi (JSON_DATA_CONTRACT)

Bu doküman, ana web uygulaması (**Hızlı Oku / ExamAndRead**) ile bağımsız tarayıcı eklentisi (**examAddOn**) arasında dosya (`.json`) veya canlı sekme köprüsü (`window.postMessage`) üzerinden taşınan tüm JSON verilerinin resmi sürümleme ve uyumluluk kurallarını tanımlar.

---

## 1. Neden Versiyonlu JSON Sözleşmesi?

Ana site (`ExamAndRead`) ve eklenti (`examAddOn`) iki ayrı GitHub deposunda bağımsız olarak geliştirilir. Bir tarafta veri yapısında değişiklik yapıldığında diğer taraf henüz güncellenmemiş olabilir. Her JSON paketinde açık `format` ve SemVer `schemaVersion` alanlarının zorunlu olması sayesinde:

1. Eklenti, gelen dosyanın hangi sürüm olduğunu okuyup **o sürüme ait ayrıştırıcı adaptörü** çalıştırır.
2. Uyumsuz bir sürüm geldiğinde sessizce hatalı aktarım yapmaz; **iki tarafın sürümünü ve hangi tarafın güncellenmesi gerektiğini** kullanıcıya doğrudan söyler.
3. Yanlış dosya türü (ör. öğrenci listesi dosyasını puan yükleme alanına seçmek) anında tespit edilir.

---

## 2. SemVer Uyumluluk Kuralları (`MAJOR.MINOR.PATCH`)

| Değişiklik Türü | Sürüm Artışı | Örnek | Diğer Tarafın Davranışı |
| :--- | :---: | :---: | :--- |
| Dokümantasyon / iç doğrulama düzeltmesi | `PATCH` (+1) | `1.1.0` → `1.1.1` | Tam uyumlu, uyarı yok. |
| Yeni **isteğe bağlı** alan eklenmesi (mevcut alanlar bozulmadan) | `MINOR` (+1) | `1.1.0` → `1.2.0` | Aynı `MAJOR` içindeki eski eklenti temel alanları okumaya devam eder ve **"Yeni küçük sürüm — güncelleme önerilir"** uyarısı gösterir. |
| Mevcut zorunlu alanın silinmesi, adının/tipinin değişmesi veya anlamının değişmesi | `MAJOR` (+1) | `1.x.x` → `2.0.0` | **Kırıcı değişiklik!** Eski alıcı paketi reddeder ve hangi tarafın güncellenmesi gerektiğini açıkça bildirir. Yeni alıcıda `MAJOR` tablosuna yeni adaptör eklenir (`v1` adaptörü geriye dönük destek için korunabilir). |

---

## 3. Paket 1: Puan Paketi (`hizli-oku.eokul.score-packet`)

**Yön:** Hızlı Oku (Ana Site) → `examAddOn` (Eklenti)  
**Güncel Sürüm:** `1.1.0` · **Eklenti Desteği:** `1.0.0 – 1.1.0` (`v1.x`)  
**JSON Schema:** [`schemas/score-packet.v1.schema.json`](../schemas/score-packet.v1.schema.json)

### Örnek (`v1.1.0` — %100 kurgusal örnek veri)
```json
{
  "format": "hizli-oku.eokul.score-packet",
  "schemaVersion": "1.1.0",
  "contractMajor": 1,
  "producer": {
    "name": "Hızlı Oku",
    "appVersion": "2.22.2",
    "channel": "web-export"
  },
  "bridgeProtocolVersion": "1.1.0",
  "createdAt": "2026-12-28T19:30:00.000Z",
  "source": "Hızlı Oku",
  "examTitle": "1. Dönem 1. Yazılı (Örnek)",
  "gradeLevel": "6. Sınıf",
  "branchName": "Bilişim Teknolojileri ve Yazılım",
  "scopeLabel": "6-E",
  "targetSlot": "yazili_1",
  "bonusApplied": false,
  "bonusPoints": 0,
  "roundingRule": "round",
  "absentMode": "G",
  "mergeMakeup": true,
  "studentCount": 2,
  "rows": [
    {
      "schoolNumber": "101",
      "fullName": "ÖRNEK ÖĞRENCİ BİR",
      "className": "6-E",
      "rawScore": 88.5,
      "bonusDelta": 0,
      "score": 89,
      "status": "SCORED",
      "sourceNote": "Onaylı"
    },
    {
      "schoolNumber": "102",
      "fullName": "ÖRNEK ÖĞRENCİ İKİ",
      "className": "6-E",
      "rawScore": null,
      "bonusDelta": 0,
      "score": null,
      "status": "ABSENT_G",
      "sourceNote": "Girmedi (G)"
    }
  ]
}
```

### Sürüm Geçmişi (`score-packet`)
- **`1.0.0`** *(Hızlı Oku v2.22.0)*: İlk puan paketi formatı (`format` ve `producer` blokları henüz yoktu). `examAddOn` v1 adaptörü tarafından geriye dönük uyumlu olarak okunur.
- **`1.1.0`** *(Hızlı Oku v2.22.2)*: `format`, `contractMajor`, `producer` ve `bridgeProtocolVersion` alanları eklendi; web dışa aktarımı (`resultsAnalysisEngine.js`) ile sunucu canlı paketi (`/api/results-analysis/eokul-live-packet`) tek ortak şemada birleştirildi.

---

## 4. Paket 2: Kayıpsız Öğrenci Listesi Paketi (`hizli-oku.eokul.roster-bundle`)

**Yön:** `examAddOn` (Eklenti) → Hızlı Oku (Ana Site)  
**Güncel Sürüm:** `1.1.0` (`v1.0.0` ile %100 geriye dönük uyumlu) · **Ana Site Desteği:** `v1.x` + eski string etiketleri (`hizli-oku-eokul-roster-bundle-v1`, `hizli-oku-eokul-roster-v1`)  
**JSON Schema:** [`schemas/roster-bundle.v1.schema.json`](../schemas/roster-bundle.v1.schema.json)

### Sürüm Geçmişi (`roster-bundle`)
- **`1.0.0`** *(examAddOn v1.2.0)*: İlk standartlaştırılmış kayıpsız liste paketi sözleşmesi (`extractedAt`, `extractedDateTr`).
- **`1.1.0`** *(examAddOn v1.4.0)*: İsteğe bağlı çekim saat/tarih damgası (`extractedTimeTr`, `extractedDateTimeTr`, `exportedTimeTr`, `exportedDateTimeTr`), karşılaştırma referansı (`comparedAgainstSource`, `comparedAgainstDateTimeTr`), değişiklik durumu (`hasChanges`, `diffSummary`) ve son çekim geçmişi (`pullHistory`) eklendi.

### Örnek (`v1.1.0` — %100 kurgusal örnek veri)
```json
{
  "format": "hizli-oku.eokul.roster-bundle",
  "schemaVersion": "1.1.0",
  "contractMajor": 1,
  "producer": {
    "name": "examAddOn",
    "extensionVersion": "1.4.0"
  },
  "bridgeProtocolVersion": "1.1.0",
  "nonDestructivePolicy": "NEVER_DELETE_MISSING_STUDENTS",
  "exportedAt": "2026-12-28T17:40:00.000Z",
  "exportedDateTr": "28.12.2026",
  "exportedTimeTr": "20:40",
  "exportedDateTimeTr": "28.12.2026 20:40",
  "classCount": 1,
  "classes": [
    {
      "format": "hizli-oku.eokul.roster-class",
      "schemaVersion": "1.1.0",
      "classKey": "6-e",
      "className": "6-E",
      "canonicalClassKey": "6-e",
      "eokulClassLabel": "6. Sınıf / E Şubesi",
      "gradeLevel": "6. Sınıf",
      "sectionLetter": "E",
      "lessonName": "BİLİŞİM TEKNOLOJİLERİ VE YAZILIM",
      "extractedAt": "2026-12-28T17:40:00.000Z",
      "extractedDateTr": "28.12.2026",
      "extractedTimeTr": "20:40",
      "extractedDateTimeTr": "28.12.2026 20:40",
      "hasChanges": false,
      "studentCount": 1,
      "students": [
        {
          "schoolNumber": "101",
          "fullName": "ÖRNEK ÖĞRENCİ BİR",
          "className": "6-E"
        }
      ]
    }
  ]
}
```

---

## 5. Canlı Köprü El Sıkışması (`HIZLI_OKU_EOKUL_BRIDGE_V1`)

`EXTENSION_READY` mesajında eklenti kendi sürümünü ve desteklediği şema aralıklarını ana siteye bildirir:

```json
{
  "extensionName": "examAddOn",
  "version": "1.2.0",
  "bridgeProtocolVersion": "1.1.0",
  "supportedScorePacketSchema": {
    "format": "hizli-oku.eokul.score-packet",
    "supportedMajor": 1,
    "minVersion": "1.0.0",
    "maxKnownVersion": "1.1.0"
  },
  "rosterBundleSchema": {
    "format": "hizli-oku.eokul.roster-bundle",
    "version": "1.0.0",
    "major": 1
  }
}
```

Ana site bu bildirimi kendi ürettiği `SCORE_PACKET_SCHEMA_VERSION` ile karşılaştırır ve uyumsuzluk varsa kullanıcıya aktarım öncesinde uyarı gösterir.

---

## 6. Yeni Şema Sürümü Çıkarma Kontrol Listesi

1. Değişiklik geriye dönük uyumluysa `MINOR` artır (`1.1.0` → `1.2.0`); kırıcıysa `MAJOR` artır (`1.x` → `2.0.0`).
2. `schemas/` altında ilgili şemayı güncelle (Major değişiminde yeni `*.v2.schema.json` dosyası aç).
3. `extension/shared-eokul-core.js` içindeki `SCORE_PACKET_CONTRACT` / `SCORE_PACKET_PARSERS_BY_MAJOR` (veya `ROSTER_BUNDLE_CONTRACT`) sabitlerini güncelle.
4. `package.json`, `extension/manifest.json` ve `extension/shared-eokul-core.js` eklenti sürümünü birlikte artır, `CHANGELOG.md` kaydını ekle.
5. `npm run verify && npm run build` çalıştırıp sıfır hatayla geçtiğini doğrula.
6. Ana sitedeki `src/utils/eokulDataContract.ts` sabitlerini senkronize et.

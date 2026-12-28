# Sürüm Geçmişi (CHANGELOG) — examAddOn

Tüm sürümler [Semantic Versioning (SemVer)](https://semver.org/) standardını izler.

## [1.2.1] - 2026-12-28
### Geliştirme Anayasası ve Otomatik Git Yayın Kuralı
- Bağımsız eklenti deposu için `AGENTS.md` eklendi: kontrast standardı, gerçek öğrenci verisi yasağı, versiyonlu JSON sözleşme takibi, sıfır-hata doğrulama (`npm run verify && npm run build`) ve otomatik `git commit` + `vX.Y.Z` tag + `git push origin main --tags` kuralları tanımlandı.

## [1.2.0] - 2026-12-28
### Bağımsız Proje Ayrımı ve Versiyonlu JSON Sözleşmesi
- **Tam Ayrım:** Tarayıcı eklentisi ana web sitesi deposundan tamamen çıkarılarak kendi bağımsız GitHub deposuna (`berkdepo03/examAddOn`) taşındı.
- **Versiyonlu Puan Paketi Ayrıştırıcısı (`hizli-oku.eokul.score-packet`):**
  - `shared-eokul-core.js` içine `parseScorePacketByVersion` ve `SCORE_PACKET_PARSERS_BY_MAJOR` sürüm adaptör kayıt defteri eklendi.
  - Desteklenen aralık: `v1.0.0 – v1.1.0` (Ana Sürüm `v1`).
  - Eski `v1.0.0` (legacy `format` alansız) dosyaları uyumluluk adaptörüyle okunur; aynı ana sürümdeki yeni küçük sürümler (`v1.2.0+`) uyarı ile okunur; kırıcı ana sürümler (`v2.0.0+`), sürüm bilgisi olmayan dosyalar ve yanlış dosya türleri açık Türkçe sürüm teşhisiyle reddedilir.
- **Standartlaştırılmış Liste Paketi Zarfı (`hizli-oku.eokul.roster-bundle` v1.0.0):**
  - `createRosterBundlePayload` ile tüm canlı aktarım ve JSON indirme çıktıları tek tip `format`, `schemaVersion`, `contractMajor`, `producer` ve `bridgeProtocolVersion` alanlarıyla üretilir.
- **Tek Kaynaklı Köprü & Dinamik Sürüm Gösterimi:**
  - `manifest.json` üzerinden `shared-eokul-core.js` artık `content-hizlioku.js` öncesinde de yüklenir; canlı köprü el sıkışmasında (`EXTENSION_READY`) desteklenen Puan/Liste JSON sürümleri ana siteye bildirilir.
  - `popup.html` içindeki sabit `v1.0.0` metni kaldırıldı; sürüm ve sözleşme bilgisi canlı olarak çekirdekten okunur ve `3. Sürüm & Uyum` sekmesinde listelenir.
- **Sıfır Bağımlılıklı Paketleme & Otomatik Doğrulama:**
  - `scripts/build.mjs` (ZIP + Tek Dosya HTML test aracı) ve `scripts/verify-contracts.mjs` (sürüm tutarlılığı ve JSON uyumluluk testleri) eklendi.
  - `schemas/score-packet.v1.schema.json`, `schemas/roster-bundle.v1.schema.json` ve `docs/JSON_DATA_CONTRACT.md` eklendi.

## [1.1.0] - 2026-12-28
### Satır Altı Önizleme ve Çoklu Sütun Seçimli Aktarım
- Her öğrenci satırının hemen altına seçili veri türlerini (`1. Sınav`, `2. Sınav`, `3. Sınav`, `1–2. Proje`, `1–3. Ders Et.Kat.`) kendi sütunu altında gösteren satır altı önizleme motoru (`renderInlinePreviewRows`) eklendi.
- e-Okul veri girişi pasifken (salt-okunur) satır altı önizleme, aktifken hücre içi tekil `↑ Aktar` ve çoklu sütun toplu aktarım (`fillMultipleSlotsIntoPage`) desteği eklendi.

## [1.0.0] - 2026-12-28
### İlk Manifest V3 Sürümü
- Chrome, Edge ve Firefox uyumlu ilk Manifest V3 tarayıcı eklentisi.
- Gerçek e-Okul `IOK10007.aspx` (`#dgListem`, iç içe `<table>`, `#ddlSinifiSubesi`, `#chkS1..#chkPRF3`) not doldurma ve Ad Soyad uyuşmazlık koruması.
- Kayıpsız (`NEVER_DELETE_MISSING_STUDENTS`) öğrenci listesi çekme ve canlı çift yönlü köprü.

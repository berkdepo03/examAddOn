# Sürüm Geçmişi (CHANGELOG) — examAddOn

Tüm sürümler [Semantic Versioning (SemVer)](https://semver.org/) standardını izler.

## [1.7.3] - 2026-12-29
### Çoklu Sınav / Çoklu Sütun Tek Paket Desteği (`1. Yazılı` + `2. Yazılı` + `1.–3. Etkinlik` + `1.–2. Proje` Tek Seferde Yükleme)
- **Birleşik Çoklu Sütun Not Paketi Ayrıştırıcısı (`parseScoreBundleOrPacketByVersion`, `shared-eokul-core.js`):**
  - Hızlı Oku `v2.22.14` üzerinden tek seferde indirilen veya canlı köprüyle gönderilen çoklu sınav / çoklu alan (`packetsBySlot` içeren) `v1.1.0` puan paketlerini tek adımda tüm hedeflenen e-Okul sütunlarına (`yazili_1`, `yazili_2`, `yazili_3`, `perf_1`, `perf_2`, `perf_3`, `proje_1`, `proje_2`) ayırıp mevcut sınıflarla kayıpsız birleştirir.
  - Eski tek sütunlu `v1.0.0` ve `v1.1.0` puan paketleriyle %100 geriye dönük uyumludur; her satırdaki `gradeLevel`, `branchName`, `examTitle` ve `targetSlot` meta alanlarını korur.
- **Tek Seferde Çoklu Alan Yükleme ve Anında Önizleme (`content-hizlioku.js`, `content-eokul.js`, `popup.js`):**
  - Gerek **Not Dosyası Yükle** gerek **Hızlı Oku'dan Canlı Çek / Aktar** adımlarında pakette yer alan tüm alanlar (ör. 1. Yazılı + 2. Yazılı + 1. Etkinlik) tek seferde `hoScorePacketsBySlot` içine yüklenir, tüm yüklü sütunlar otomatik seçilip satır altı önizlemeye alınır ve kaç alan / kaç sınıf / kaç not kaydı yüklendiği sade Türkçe bildirimle özetlenir.

## [1.7.2] - 2026-12-29
### Notu Girilmeyen Satır Vurgusu (Açık Sarı-Turuncu), Çarpıklık Kırmızısı, `G` Sınav Hücresi Turuncusu & Sade `✓ Aynı` Görünümü
- **Notu Girilmeyen / Boş Alan Satır Boyunca Vurgusu (`applyRowVisualHighlightsForStudent`, `applyEokulPageScoreHighlights`):**
  - e-Okul'da ilgili sınav notu henüz girilmemiş (boş) olan 6000+ harici öğrencilerin satırı boyunca açık sarı-turuncu arka plan (`#fef3c7` + `#d97706` sol vurgu) uygulanır; böylece öğretmen sayfaya göz attığında notu boş kalan öğrencileri anında fark eder.
  - Not aktarıldığı anda o öğrencinin boş satır vurgusu anında temizlenir; tüm vurgular `<td>` tabanlı uygulandığı için e-Okul'un satır `onmouseout` hareketiyle asla bozulmaz.
- **Çarpıklık / Farklı Not Kırmızı Vurgusu (`1. Sınav`, `2. Sınav` vb.):**
  - e-Okul'da halihazırda girilmiş olan not ile Hızlı Oku'dan yüklenen not farklıysa (çarpıklık), öğrencinin satırı boyunca açık kırmızı (`#fee2e2`), uyuşmayan sınav hücresi koyu kırmızı (`#fecaca` + `#be123c` çerçeve), alt satır uyarı rozetleri (`⚠ Farklı Not`, `⚠ Farklı: <puan>`) ve üst özet sayacı kırmızı (`#be123c`) ile belirginleştirilir.
- **Sınava Girmeyen (`G`) Öğrenciler İçin Yalnızca İlgili Sınav Hücresinde Turuncu Vurgu:**
  - `G` yazılan (veya `G` aktarılacak) öğrencilerin **yalnızca ilgili sınav puanı hücresi** (`1. Sınav`, `2. Sınav` vb.) belirgin turuncu (`#fed7aa` zemin, `#c2410c` çerçeve, `#9a3412` kalın yazı) ile işaretlenir; satırın geri kalan sütunları turuncuya boyanmaz.
- **İsim Soyisim Altındaki Gereksiz `"Aynı"` İbaresinin Kaldırılması (`renderInlinePreviewRows`, `fillScoresIntoPage`):**
  - e-Okul'daki notu Hızlı Oku ile birebir aynı olan öğrencilerde `Adı Soyadı` altındaki gereksiz `"✓ Aynı"` ve uzun açıklama satırı kaldırıldı; yalnızca ilgili sınav puanı sütunu altında **`✓ Aynı`** bildirimi gösterilir.

## [1.7.1] - 2026-12-29
### Öğretmen Onaylı Öğrenci Birleştirme (İsim/Soyad/Numara Benzerliği) & Eklenti İçi Anında Liste / Not Güncelleme
- **Seçici Olası Aynı Öğrenci Algılama Motoru (`detectPotentialRosterMergeCandidates`, `computeZeroLossRosterDiff`):**
  - Güncel e-Okul listesi mevcut liste ile karşılaştırıldığında yalnızca **aynı/benzer ad-soyad (numara değişmiş)**, **aynı numara (ad-soyad güncellenmiş)** veya **tek rakam yakın numara + kısmi isim/soyisim benzerliği** taşıyan öğrenci çiftleri tespit edilir; ilgisiz farklı öğrenciler için asla gereksiz birleştirme önerisi gösterilmez.
- **Eklenti İçi Anında Birleştirme & Yüklü Not Paketlerini Güncelleme (`applyApprovedStudentMergeToData`, `content-eokul.js`, `popup.js`):**
  - Hem yüzen paneldeki üst uyarı ve `👥 Liste Çek` sekmesinde hem de tarayıcı eklenti penceresinde (`popup.js`) tespit edilen olası aynı öğrenci çiftleri için **`✓ Birleştir`** / **`✕ Farklı`** öğretmen onay kartı sunulur.
  - Öğretmen **`✓ Birleştir`** onayını verdiğinde:
    1. Eklenti içindeki çekilmiş sınıf listesi (`hoPulledRostersByClass`) ve Hızlı Oku referans listesi (`hoSiteRostersByClass`) e-Okul'dan gelen en güncel numara ve ad-soyad ile anında güncellenir; öğrenci hem "Yeni" hem "Çıkan" uyarısından çıkarılır.
    2. Eklentide o sınıfa ait yüklü not paketleri (`hoScorePacketsBySlot` / `hoScorePacket`) varsa ilgili öğrencinin okul numarası ve ad-soyadı anında güncellenir ve e-Okul satır altı önizlemesi yenilenerek notların güncel numarayla eşleşmesi sağlanır.
    3. Onaylanan birleştirme kaydı (`approvedMerges`) indirilen/aktarılan sınıf listesi JSON paketinin içine eklenir ve öğretmene güncel sınıf listesini Hızlı Oku'ya aktarması gerektiği açıkça hatırlatılır.

## [1.7.0] - 2026-12-29
### Çoklu Sınıf Puan Koruma, Salt-Önizleme Güvenliği (`✓ Aynı` / `⚠ Farklı`) & Yeni `📋 OYSS Not Aktar` Sekmesi
- **Hatalı "Bu sınıf için not bulunmamaktadır" Uyarısının Kökten Giderilmesi (`mergeScorePacketsByClass`, `renderInlinePreviewRows`):**
  - Aynı sınav sütununa (`yazili_1` vb.) farklı zamanlarda başka sınıfların notları yüklendiğinde önceki sınıfların silinmesi önlendi; her yeni sınıf mevcut sınıflarla birleştirilir (`mergeScorePacketsByClass`).
  - e-Okul'da sınav giriş kutusu kapalı/salt-okunur olduğunda (`editableCount === 0`) bile yüklü sınıfın puanları alt satırda eksiksiz önizlenir ve mevcut girilmiş notlarla karşılaştırılır; başka bir yüklü sütunda aktif sınıfın notu varsa otomatik algılanır.
  - Eklenti panelindeki "Yüklü Notları Temizle" düğmesi 2 adımlı onayla eklendi.
- **Sıfır Otomatik Veri Girişi & Mevcut Not Karşılaştırması (`compareExistingAndTargetScore`, `transferSingleCellScore`, `fillScoresIntoPage`):**
  - Otomatik satır altı önizleme **asla** e-Okul `<input>` kutularına otomatik veri yazmaz; aktarım yalnızca öğretmen manuel tıkladığında gerçekleştirilir.
  - Hem açık hem kapalı e-Okul sütunlarında halihazırda kayıtlı notlar Hızlı Oku puanıyla karşılaştırılır:
    - **Aynı not varsa (`state === "same"`):** Alt satırda puan ve aktarım düğmesi yerine yalnızca **`✓ Aynı`** etiketi gösterilir; kutuya tekrar yazılmaz.
    - **Farklı not varsa (`state === "different"`):** Mevcut e-Okul verisi varsayılan olarak (`skipAlreadyFilled: true`) hem toplu aktarımda hem tekil tıklamada korunur; alt satırda **`⚠ Farklı: <puan>`** ve satır açıklamasında `e-Okul X ≠ Hızlı Oku Y` gösterilir.
  - Üst bilgilendirme şeridi artık `Aktarıma Hazır`, `✓ Aynı (Girilmiş)` ve `⚠ Farklı Not (Korundu)` sayaçlarını şeffaf biçimde raporlar.
- **Yeni `📋 OYSS Not Aktar` Sekmesi (`detectOyssPageSkeleton`, `content-eokul.js`, `popup.html/js`, `standalone/examAddOn-tek-dosya.html`):**
  - e-Okul'un merkezi sınavlar için sunduğu **OYSS (Ortak Yazılı Sınav Sistemi — soru bazlı `S1..Sn` puan girişi)** modülü için ayrı **`📋 OYSS Not Aktar`** sekmesi ve salt-okunur OYSS soru sütunu algılayıcısı eklendi; bir sonraki aşamada farklı branşlar için soru bazlı aktarım akışı bu sekme üzerinden genişletilecektir.

## [1.6.1] - 2026-12-28
### Kontrollü Bekleme Süreleri, Yavaş Sayfa Yüklenme Koruması & Bayat Tablo Engeli
- **Sakin ve Kademeli Bekleme Takvimi (`AUTO_CRAWL_TIMING`, `content-eokul.js`):**
  - Çok hızlı geçişlerin e-Okul'da eksik veya kaymış veri üretmesini engellemek için her aşamaya kontrollü bekleme süreleri eklendi: sayfa yükleme oturma beklemesi (`1.2 sn`), sınıf seçimi sonrası (`1.4 sn`), ana branş seçimi sonrası (`1.0 sn`), `Listele` sonrası veri doğrulama beklemesi (`1.5 sn`) ve veri çekiminden sonra sıradaki sınıfa geçmeden önce (`1.1 sn`).
- **Sayfa Tam Yüklenmeden Veri Çekmeme Koruması (`isPageBusyLoading`, `evaluateCrawlExtractionReadiness`, `computeTableRosterSignature`):**
  - `document.readyState !== "complete"` veya ASP.NET `PageRequestManager.get_isInAsyncPostBack()` aktifken ya da `#dgListem` boşken veri çekimi kesinlikle yapılmaz; e-Okul yavaş yükleniyorsa 20 saniyeye kadar 0.65 sn aralıklarla canlı sayaçla (`⏳ Liste yüklenmesi bekleniyor… (4 sn)`) beklenir (10 sn sonra tablo hâlâ boşsa `Listele` 1 kez güvenle yenilenir).
  - `#dgListem` tablo parmak izi (`computeTableRosterSignature`) ile önceki sınıftan kalan bayat satırların yeni sınıf adına yanlışlıkla çekilmesi engellenir; veri geldiği doğrulandıktan sonra `1.5 sn` bekleyip son kez doğruladıktan sonra çekim yapılır.

## [1.6.0] - 2026-12-28
### Otomatik Çoklu Sınıf Listesi Çekme (Ana Branş Gezgini) & e-Okul Şablonlu Durum / Onay Tablosu
- **ASP.NET PostBack Dayanıklı Otomatik Çoklu Sınıf Gezgini (`createAutoCrawlState`, `pickMainLessonOption`, `content-eokul.js`):**
  - Öğretmenin e-Okul `#ddlSinifiSubesi` listesindeki tüm gerçek şubeleri (`Seçiniz / Tümü` gibi boş öğeleri atlayarak) tek tıkla sırayla gezer.
  - Sınıf listesi dersten bağımsız olduğundan her şubede yalnızca öğretmenin seçtiği **ana branş** (veya o sınıftaki ilk geçerli ders) seçilip `#btnListele` çalıştırılır; ara PostBack yenilemelerinde `hoAutoCrawlState` ile kaldığı sınıftan kesintisiz devam eder, istenildiğinde `⏹ Durdur` ile anında durdurulabilir ve 15 dakikalık zaman aşımı koruması taşır.
  - Hiçbir not hücresini değiştirmez, e-Okul **Kaydet** düğmesine asla basmaz ve eksik öğrencileri silmeden (`NEVER_DELETE_MISSING_STUDENTS`) tüm sınıfları tarih-saat damgasıyla toplar.
- **Yeni `📊 Durum` Sekmesi & e-Okul Şablonlu İlerleme / Onay Tablosu (`summarizeSlotProgressFromStudents`, `buildClassProgressMatrixRows`):**
  - Eklentide (hem yüzen panelde hem MV3 popup'ta hem de tek dosya test laboratuvarında) `Sınıf | Liste | 1.Y | 2.Y | Etk. | Prj.` sütunlu özet tablo eklendi.
  - Güncellenen sınıf listeleri (`✓ Güncel` / `✓ +X/-Y`) ve e-Okul'da girilen veya eklentiyle aktarılan notlar (`1. Yazılı`, `2. Yazılı`, `Sınıf Etkinliği / Ders Et.Kat.`, `Proje`) `6000+` muafiyeti gözetilerek `✓` / `◐` / `—` rozetleriyle anlık onaylanır; sınıf adına tıklayarak o şubeye doğrudan geçilebilir.
- **Violentmonkey & Tek Dosya Laboratuvarı Senkronizasyonu (`scripts/build.mjs`):**
  - `userscript/examAddOn.user.js` içine `hoAutoCrawlState` ve `hoClassProgressByClass` kalıcı `GM_*` depolama anahtarları eklendi; tek dosya HTML test laboratuvarına 3 örnek sınıf ve canlı otomatik çoklu sınıf tarama simülasyonu eklendi.

## [1.5.2] - 2026-12-28
### Okul Numarası Öncelikli Bütüncül Ad-Soyad Benzerliği & Bitişik Çift Ön Ad Toleransı
- **Bitişik Çift Ön Adlarda Yanlış "İsim Uyuşmadı" Engellemesi Giderildi (`evaluateNameMatchForSameNumber`, `areNamesCompatible`):**
  - Hızlı Oku Sonuç Analizi kimlik motorundaki kurallarla (Damerau-Levenshtein karakter benzerliği, boşluksuz harf dizisi eşitliği, bileşik/önek kelime kapsaması ve ters ad-soyad sırası) tam hizalı `evaluateNameMatchForSameNumber` değerlendiricisi eklendi.
  - Okul numarası birebir eşleştiğinde birinci ve ikinci ön adın boşluksuz yapışması (ör. `"CAN MERT YILMAZ"` ↔ `"CANMERT YILMAZ"`), tek ön ad yazılması (`"CAN MERT YILMAZ"` ↔ `"CAN YILMAZ"`), yer tutucu ifadeler (`"İsimsiz Öğrenci"`, `"[okunaksız]"`) veya küçük el yazısı/OCR harf farkları artık hata olarak görülmez ve not aktarımı sorunsuz yapılır.
- **Okul Numarası Önceliği ve Gerçek Kimlik Çakışması Koruması:**
  - Okul numarası birincil anahtar olarak korundu: farklı numaralı öğrenciler asla çapraz eşleştirilmez, okul numarası boş/eksik (`MISSING_NO`) satırlar güvenlik nedeniyle otomatik yazılmaz ve önizleme üst şeridinde `⚠ Okul No Eksik (Aktarılmadı)` sayacıyla şeffafça bildirilir.
  - Aynı okul numarasına rağmen soyadı ve ön adı tamamen ilgisiz gerçek kimlik çakışmalarında aktarım hâlâ engellenir ve satır altında `Hızlı Oku: <Paket Adı>` karşılaştırma bilgisi gösterilir.
- **Kayıpsız Liste Farkı (`computeZeroLossRosterDiff`) Uyumluluğu:**
  - Önceki kayıtta bitişik ön adlı kayıtlı öğrenci güncel e-Okul listesinde boşluklu geldiğinde artık yanlışlıkla "çıkan + yeni öğrenci" değil, aynı öğrenci olarak eşleşip `Ad Güncellendi` kaydıyla yerinde güncellenir.

## [1.5.1] - 2026-12-28
### Sade & Anlaşılır Öğretmen Bilgilendirmesi ("Sınıf Uyuşmazlığı" Hatası, Yönlendirme Düğmeleri ve Teknik JSON Dili Kaldırıldı)
- **Yanıltıcı "⚠ Sınıf Uyuşmazlığı" Uyarısı ve Sınıf Yönlendirme Düğmeleri Kaldırıldı (`shared-eokul-core.js`):**
  - e-Okul'da açık olan bir sınıfa ait not henüz Hızlı Oku'dan aktarılmadığında artık kırmızı bir "Sınıf Uyuşmazlığı" hatası veya başka sınıfa yönlendiren (`↪ 5-O'ye Geç`) butonlar gösterilmez.
  - Bunun yerine yalnızca ilgili sınıfta not bulunmadığında sade, sakin bir bilgilendirme şeridi (`ℹ Bilgi · X sınıfı için aktarılmış herhangi bir not bulunmamaktadır.`) gösterilir.
- **Günlük Arayüzde Sade Öğretmen Dili (`shared-eokul-core.js`, `content-eokul.js`, `popup.html`, `popup.js`):**
  - Günlük kullanım ekranlarından (`📝 Not Aktar`, `👥 Liste Çek`, e-Okul sayfa içi önizleme şeridi ve alt satırlar) normal kullanıcıyı yoran teknik ifadeler (`JSON v1.1.0`, `Yüklü JSON`, `Puan Paketi`, `Pakette Yok`, `Sınıf Uyuşmazlığı`) çıkarıldı.
  - Yerine doğrudan anlaşılır ifadeler getirildi: **`Not Dosyası Yükle`**, **`Sınıf Listesini İndir`**, **`Not Hazır`**, **`Notu Yok`**, **`Bu öğrenci için not bulunmuyor`**. Teknik sürüm ve veri sözleşmesi bilgileri yalnızca üst başlıktaki **`?`** (Kullanım Rehberi & Sürüm) penceresinde yer alır.

## [1.5.0] - 2026-12-28
### Otomatik Tarihli Liste Çekme, Otomatik Satır Altı Not Önizleme, ⚙️ Ayarlar Sekmesi, `?` Yardım/Sürüm Ekranı & Simgeli Sekmeler
- **Otomatik Tarihli Sınıf Listesi Çekimi (`autoPullRoster: true`, Varsayılan: Açık):**
  - e-Okul sayfası açıldığında aktif sınıfın öğrenci listesi otomatik çekilip tarih-saat damgasıyla (`DD.MM.YYYY HH:MM`) hafızaya kaydedilir; önceki kayıtlı listeyle fark (yeni gelen / listeden çıkan öğrenci) varsa en üst bilgilendirme alanında ve e-Okul sayfasında anında işaretlenir.
- **Otomatik Satır Altı Not Önizleme (`autoPreviewScores: true`, Varsayılan: Açık):**
  - Yüklü bir puan paketi varsa (veya Hızlı Oku'dan yeni puan paketi geldiğinde) her öğrencinin satır altında ilgili sütunda puanı otomatik gösterilir; **e-Okul kutularına aktarım yalnızca öğretmen tıkladığında** (`75 ↑` veya toplu `⬆ Kutulara Aktar`) gerçekleştirilir.
- **3 Simgeli Ana Sekme + Başlıkta `?` Yardım & Sürüm Butonu (`content-eokul.js`, `popup.html/css/js`, `standalone/examAddOn-tek-dosya.html`):**
  - Ana sekmeler simgeleriyle düzenlendi: **`📝 Not Aktar`**, **`👥 Liste Çek`**, **`⚙️ Ayarlar`**.
  - Sürüm ve JSON sözleşmesi bilgisi ayrı sekme olmaktan çıkarılıp üst başlıktaki **`?`** butonuna taşındı; `?` görünümünde adım adım **Hızlı Kullanım Rehberi**, **Sürüm & JSON Veri Sözleşmesi** ve güvenlik ilkeleri birlikte sunulur.
  - Tüm otomasyon ve güvenlik tercihleri (`autoPullRoster`, `autoPreviewScores`, `verifyName`, `skipAlreadyFilled`, `exclude6000Plus`, `allowAbsentG`) `hoUserSettings` altında kalıcı olarak saklanır ve Violentmonkey / MV3 sekmeleri arasında canlı senkronize olur.

## [1.4.2] - 2026-12-28
### Birleşik Tıklanabilir Puan + Ok Düğmesi (`75 ↑` → `75 ✓`), 6000+ Öğrenci Varsayılan Muafiyeti ve e-Okul Satır Renk Sabitleme
- **Birleşik Puan + Aktar Düğmesi (`renderInlinePreviewRows`):**
  - Alt satırda puan rozeti ve ayrı `↑ Aktar` butonunun alt alta gereksiz yer kaplaması kaldırıldı; artık puan ve ok işareti tek kompakt tıklanabilir düğmede birleştirildi (**`75 ↑`**, **`G ↑`**). Puanın kendisine basıldığında ilgili not doğrudan yukarıdaki e-Okul kutusuna aktarılır ve düğme yerinde **`75 ✓`** / **`G ✓`** durumuna döner (toplu aktarımda da tüm alt satır düğmeleri otomatik **`✓`** olur).
- **6000 ve Üzeri Öğrenciler İçin Varsayılan Not/Performans Koruması (`isStudentNumber6000Plus` & `exclude6000Plus: true`):**
  - Hem e-Okul üst önizleme şeridine (`#ho-banner-exclude-6000`), hem sayfa içi yüzen panele (`content-eokul.js`), hem araç çubuğu popup'ına (`popup.html/js`) hem de tek dosya test laboratuvarına varsayılan olarak seçili **`6000 ve üzeri öğrencilerde not ve performans girişi yapma (Varsayılan)`** onay kutusu ve açıklayıcı bilgilendirme eklendi.
  - Seçili iken okul numarası `6000` ve üzeri olan öğrencilere sınav, proje ve ders etkinliklerine katılım (performans) notu veya `G` girişi yapılmaz; alt satırda net **`6000+ Muaf`** rozetiyle bilgilendirilir. Öğretmen dilerse kutunun işaretini kaldırarak 6000+ öğrenciler için de girişi açabilir.
- **e-Okul Satır Renklendirme Tutarsızlığı Düzeltmesi (`markScoreInputEl`):**
  - Önceki sürümde tüm `<tr>` satırına uygulanan açık yeşil arka plan (`#dcfce7`), fare satırlar üzerinden geçtikçe e-Okul'un kendi `onmouseout` betiği tarafından beyaza döndürülerek üst satırların beyaz, farenin durduğu satırın mavi, alt satırların yeşil görünmesine yol açıyor ve e-Okul'un seçmeli ders kredisi yeşil uyarısıyla karışabiliyordu.
  - Artık `<tr>` arka planı ezilmez; yalnızca doldurulan not `<input>` kutusunun çerçevesi (`#047857` / `#b45309`) ve Ad Soyad yanındaki `✓` rozeti işaretlenir, böylece fare hareketinde tüm satırlar %100 tutarlı görünür.

## [1.4.1] - 2026-12-28
### Sınıf Uyuşmazlığı Koruması, Paketteki Sınıf Özeti ve e-Okul Kilit Bildirimi Algılama
- **Sınıf Uyuşmazlığı Koruması (`summarizePacketClasses` & `buildPacketIndexForActiveClass`):**
  - Açık e-Okul sınıfı (ör. `5-O`) ile yüklü Hızlı Oku JSON paketindeki sınıflar (ör. yalnızca `6-E`) uyuşmadığında artık sessizce `Eşleşen: 0 · Pakette Yok: 38` göstermek yerine net bir **`⚠ Sınıf Uyuşmazlığı`** uyarısı, paketteki sınıfların listesi ve e-Okul `#ddlSinifiSubesi` menüsündeki uyumlu sınıflara tek tıkla geçiş düğmeleri (`↪ 6-E'ye Geç`) gösterilir; farklı sınıflar arasında yanlış numara çakışması engellenir.
- **Paket Kartında Anlık Sınıf Eşleşme Durumu (`content-eokul.js` & `popup.js`):**
  - JSON yüklendiği anda açık e-Okul sınıfının pakette olup olmadığı (`✓ 5-O: 36 öğr. hazır` veya `⚠ Açık sınıf pakette yok`) ve paketteki sınıfların özeti anında gösterilir.
- **e-Okul `#lblAciklama` Kilit Bildirimi Algılama (`detectEokulPage`):**
  - e-Okul'da 15 günlük okunma süresi dolduğu için kapatılan sütunlar (`#lblAciklama` içinde *"kapatılmıştır"*) tespit edilip önizleme şeridinde uyarı rozetiyle belirtilir.

## [1.4.0] - 2026-12-28
### Tarihli Liste Çekimi, Kayıtlı Liste Karşılaştırma, Üst Değişiklik Uyarı Şeridi & e-Okul Sayfa İçi İşaretleme
- **Zorunlu Çekim Tarihi ve Saati (`roster-bundle v1.1.0`):**
  - Her öğrenci listesi çekiminde `extractedAt`, `extractedDateTr`, `extractedTimeTr`, `extractedDateTimeTr`, `comparedAgainstSource`, `comparedAgainstDateTimeTr`, `hasChanges` ve son 10 çekim geçmişi (`pullHistory`) kaydedilir; hafızadaki her sınıf etiketinde tarih-saat açıkça gösterilir.
- **Eklenti İçi En Üst Bilgilendirme Alanı (`content-eokul.js` & `popup.html/js`):**
  - Hem yüzen panelin (Violentmonkey / sayfa içi) hem de araç çubuğu popup'ının **en üstüne** otomatik liste değişiklik bilgilendirme alanı eklendi: önceki kayıtlı listeyle kıyaslanarak **+X Yeni Öğrenci**, **-Y Listeden Çıkan (Silinmedi)**, **↺ Tekrar Aktif**, **✎ Ad Değişti** veya **✓ Değişiklik Yok** özeti ile son çekim tarihi anında gösterilir; küçültülmüş yüzen düğmede dahi değişiklik rozeti görünür.
  - Kayıtlı liste üzerine yazmadan önce değişiklik kontrolü için **`🔍 Kayıtlı Liste İle Karşılaştır`** düğmesi eklendi.
- **e-Okul Sayfası Üzerinde Öğrenci Bazlı Değişiklik İşaretleme (`renderRosterDiffHighlightsOnPage`):**
  - Yeni gelen öğrencilerin e-Okul tablosundaki (`#dgListem`) satırında Ad Soyad yanına **`+ Yeni Öğrenci`** rozeti ve altına tarihli açıklama notu eklenir; listeden çıkan öğrenciler tablo üstü özet şeridinde ve tablo altında silinmeden korunan **`⚠ Listeden Çıkan (Silinmedi)`** satırlarında gösterilir.
  - `readCleanCellText` ve `getDirectTableRows`, eklenen rozet/not ve bilgi satırlarını temizleyip atladığı için sonraki liste çekimleri ve ASP.NET form gönderimi kesinlikle etkilenmez.

## [1.3.0] - 2026-12-28
### Violentmonkey (Firefox) Tek Dosya Userscript (`.user.js`) ve Tek Dosya HTML Dağıtımı
- **Violentmonkey / Tampermonkey Tek Dosya (`userscript/examAddOn.user.js`):**
  - `scripts/build.mjs`, `extension/shared-eokul-core.js`, `extension/content-eokul.js` ve `extension/content-hizlioku.js` kaynaklarından doğrudan Firefox Violentmonkey'e sürükle-bırak veya GitHub Raw URL ile 1 tıkla kurulabilen tek dosya `userscript/examAddOn.user.js` üretir (`@downloadURL` / `@updateURL` destekli).
  - `GM_getValue` / `GM_setValue` / `GM_addValueChangeListener` tabanlı çapraz sekme depolama adaptörü ve Firefox Xray sandbox uyumlu `unsafeWindow` köprüsü eklendi; böylece Violentmonkey altında da Hızlı Oku ↔ e-Okul arasında tam çift yönlü canlı aktarım çalışır.
- **Yüzen Panel Tam Özellik Eşitliği (`extension/content-eokul.js`):**
  - `🔄 Hızlı Oku'dan Canlı Çek` (çapraz sekme `hoSitePullRequest`), geçici önbellek temizleme (iki adımlı uygulama içi onay) ve `3. Sürüm` sözleşme bilgi sekmesi eklendi.
- **Depoda Doğrudan İndirilebilir Tek Dosya HTML (`standalone/examAddOn-tek-dosya.html`):**
  - GitHub'dan tek dosya olarak indirilebilen HTML aracı eklendi; ilk sekmesinde Violentmonkey `.user.js` indirme/kopyalama/kurulum rehberi, diğer sekmelerde canlı test laboratuvarı, Bookmarklet ve çevrimdışı MV3 `.zip` paketleyici yer alır.
- **Genişletilmiş Otomatik Doğrulama (`scripts/verify-contracts.mjs`):**
  - Violentmonkey userscript metadata + `GM_*` sandbox çalıştırma testi ve tek dosya HTML doğrulaması eklendi (12/12 test).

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

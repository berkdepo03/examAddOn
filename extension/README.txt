HIZLI OKU <-> e-OKUL TARAYICI EKLENTISI (examAddOn v1.7.0 — Chrome / Edge / Firefox MV3 & Violentmonkey)
Depo: https://github.com/berkdepo03/examAddOn
================================================================================

DESTEKLENEN JSON VERI SOZLESMESI
- Puan Paketi (Hizli Oku -> Eklenti): hizli-oku.eokul.score-packet (v1.0.0 - v1.1.0, Ana Surum v1)
- Liste Paketi (Eklenti -> Hizli Oku): hizli-oku.eokul.roster-bundle (v1.1.0, Ana Surum v1)
- Canli Kopru Protokolu: HIZLI_OKU_EOKUL_BRIDGE_V1 (v1.1.0)

KURULUM - GOOGLE CHROME / MICROSOFT EDGE
1. Bu klasoru ZIP dosyasindan cikarip sabit bir klasore koyun (veya depodaki extension/ klasorunu dogrudan secin).
2. Tarayicida chrome://extensions (Edge icin edge://extensions) adresini acin.
3. Sag ustten "Gelistirici modu" anahtarini acin.
4. "Paketlenmemis oge yukle" (Load unpacked) dugmesine tiklayip manifest.json dosyasinin bulundugu klasoru secin.
5. (Yerel kaydedilmis .html dosyalariyla test etmek icin) Eklentinin "Ayrintilar" sayfasinda "Dosya URL'lerine erisime izin ver" secenegini acin.

KURULUM - MOZILLA FIREFOX
1. Tarayicida about:debugging#/runtime/this-firefox adresini acin.
2. "Gecici Eklenti Yukle..." (Load Temporary Add-on...) dugmesine tiklayin.
3. Bu klasordeki manifest.json dosyasini secin.
4. Firefox'ta hem canli https://e-okul.meb.gov.tr hem de yerel kaydedilmis .html dosyalari dogrudan desteklenir.

GUVENLIK VE KAYIPSIZ VERI ILKELERI
- %100 yerel calisir; hicbir veri harici bir sunucuya gonderilmez.
- e-Okul "Kaydet" butonuna asla otomatik basmaz; ogretmen kontrol edip kendisi kaydeder.
- Ogrenci listesi cekme ve guncellemede eski listede olup yeni listede bulunmayan ogrenciler ASLA silinmez; pasif uyari ve aciklama notuyla korunur.
- Uyumsuz JSON format versiyonunda (Major fark) sessizce bozulmaz; iki tarafin versiyonunu acikca raporlar.

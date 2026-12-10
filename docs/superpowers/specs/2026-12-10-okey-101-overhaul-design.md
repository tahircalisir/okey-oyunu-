# Türk Okey & 101 Okey — Kapsamlı Yeniden Düzenleme Tasarım Belgesi

**Tarih:** 2026-12-10  
**Durum:** İnceleme / Onay Bekliyor  
**Kapsam:** Klasik Türk Okeyi ve 101 Okey (Düz & Katlamalı) — Çevrimdışı Android APK & PWA

---

## 1. Amaç ve Neden

Kullanıcı, hem Android telefonunda (çevrimdışı PWA veya `.apk`) hem de bilgisayarda oynayabileceği, **kural hatasız, görsel olarak profesyonel, akıcı animasyonlu ve zeki botlara sahip** bir Klasik Okey ve 101 Okey oyunu istiyor.

Mevcut prototip çalışsa da hızlı paralel geliştirme sonucunda:
- Gerçek Okey / 101 Okey oynanışını bozan 7 kritik kural ve bot hatası barındırıyor (101'de son taşı atınca 0 taşla sıranın bota geçmesi, `Yere Aç` butonunun geçersiz gruplarla haksız +101 ceza yazdırması, çift açan oyuncunun yeni çift indirememesi, 3'lü per ve uç seride Okey çalma eksikleri, Katlamalı çift barajının eksik olması, 101 Elden Bitme'nin UI'da çalışmaması, Klasik Okey'de bot başlarken Gösterge fırsatının kaçması).
- `src/ui/app.js` ~1.070 satırlık tek bir monolit dosyaya dönüşmüş ve her etkileşimde ıstakayı `innerHTML = ''` ile baştan yaratıyor.
- Botların çok adımlı 101 hamleleri tek milisaniyede gerçekleşiyor ve uçan taş / masa kutlama animasyonları yok.

Bu yeniden düzenleme, projeyi **Superpowers** mühendislik disiplinleriyle (modülerlik, DRY/YAGNI, TDD ve kanıtlı doğrulama) sıfırdan elden geçirip kusursuz bir son ürün haline getirmeyi amaçlar.

---

## 2. Hedefler, Hedef Dışındakiler ve Anti-Hedefler

### Hedefler
1. **%100 Kural Doğruluğu:** Klasik Okey ve 101 Okey (Düz & Katlamalı) için tespit edilen tüm kural, puanlama ve bot hatalarının TDD ile kesin olarak giderilmesi.
2. **Hibrit Profesyonel Görsel & Animasyon Katmanı:** Sıfırdan cilalanmış lüks yeşil çuha masa + 3B çift katlı ahşap ıstaka + GPU-hızlandırmalı uçan taş animasyonları (`animator.js`) + Canvas 2D parçacık/kutlama efektleri (`fx-canvas.js`).
3. **60 FPS Performans & Modüler UI Mimarisi:** `app.js` monolitinin 6 küçük, tek sorumluluklu UI modülüne bölünmesi; sabit slotlu fark tabanlı (`diff`) ıstaka güncellemesiyle sıfır titreme.
4. **Akıllı ve İzlenebilir Botlar:** Bot hamlelerinin adım adım (~320ms aralıklarla) uçan taş + hamle balonuyla izlenebilmesi; 101 botlarının Okey işleyebilmesi ve Elden Bitme yapabilmesi.
5. **Eksiksiz Doğrulama & Android/PWA Hazırlığı:** 25+ birim/regresyon testi + 54+ tam el simülasyonu + canlı UI doğrulaması + `sw.js` ve Capacitor APK senkronizasyonu.

### Hedef Dışındakiler (Non-Goals)
- Online / çok oyunculu sunucu ve oda sistemi kurmak *(sadece `GameBus` aksiyon mimarisi ileride buna hazır korunur)*.
- Harici npm runtime kütüphanesi, bundler (Vite/Webpack) veya 3B WebGL motoru eklemek.
- Uygulama mağazası içi ödeme, reklam veya hesap giriş sistemi.

### Anti-Hedefler (Başarısızlık Kriterleri)
- Oyuncunun kural dışı biçimde 0 taşta kilitlenmesi veya geçersiz 3'lü yüzünden istemeden +101 ceza yemesi.
- 4 taş renginin (Kırmızı, Mavi, Siyah, Sarı) birbirine karışması veya ters çevrilmiş Okey taşının kullanıcı tarafından beğenilen **sade düz beyaz/fildişi** görünümünün bozulması.
- Mobil yatay ekranda ıstaka/butonların ekrandan taşması veya dokunmatik sürükle-bırak sırasında hayalet taşın takılı kalması.
- Yeni oluşturulan JS modüllerinin `sw.js` önbellek listesinde unutulup çevrimdışı PWA'nın bozulması.

---

## 3. Teknik Kısıtlar

- **Sıfır Build Bağımlılığı:** Saf modern ES6+ modülleri, HTML5, CSS3, Canvas 2D ve Web Audio API. `index.html` herhangi bir statik sunucuda, PWA'da ve Capacitor `www/` klasöründe doğrudan çalışır.
- **%100 Çevrimdışı:** Harici font, ikon, ses veya CDN bağlantısı kullanılmaz.
- **Mobil Yatay Öncelikli:** `100dvh`, `env(safe-area-inset-*)` destekli, kaydırmasız tek ekran yerleşim; Pointer Events ile hem dokunmatik hem fare uyumlu.
- **Geriye Uyumluluk:** Mevcut `GameBus` temel aksiyonları ve `tests/verify.mjs` / `tests/engine-test.html` giriş noktaları korunur; yeni özellikler eklemeli olarak sunulur.
- **Ortam:** Yerel makinede Node.js ve Android SDK bulunmadığından doğrulama Headless Edge (`tests/engine-test.html` + `tests/ui-test.html`) ile yürütülür; `.github/workflows/build-apk.yml` (Capacitor 6) APK derleme uyumluluğu korunur.

---

## 4. Değerlendirilen Yaklaşımlar ve Seçilen Mimari

| Yaklaşım | Özet | Ödün / Risk | Karar |
| :--- | :--- | :--- | :--- |
| **Yaklaşım 1:** Modüler Refactor + TDD | Saf ES6 motorunu koruyup kuralları TDD ile düzeltmek ve `app.js`'i modüllere ayırmak. | Mevcut statik görsel hissiyatı ve animasyon eksikliğini tek başına ileri taşımaz. | Temel olarak alındı |
| **Yaklaşım 2:** Yalnızca Bugfix | Dosya yapısını değiştirmeden sadece hataları yamamak. | `app.js` monoliti büyümeye devam eder, performans ve bakım kalitesi düşer. | Elendi |
| **Yaklaşım 3:** Sıfırdan Saf Canvas | Tüm masa, ıstaka ve butonları HTML5 Canvas içine taşımak. | Mobil dokunmatik erişilebilirlik, dinamik ekran ölçekleme ve keskin metin bakımı yüksek riskli. | Efekt/animasyon gücü alındı |
| **Seçilen: Hibrit Mühendislik Mimarisi (1 + 3 Karma)** | **Saf ES6 TDD Motoru** + **Modüler Diff-Render DOM/SVG Arayüzü** + **GPU Uçan Taş Animatörü** + **Canvas 2D Efekt Katmanı**. | Birkaç ekstra UI modülü koordine edilir (`sw.js` senkron tutulmalı). | **Seçildi** |

**Neden Hibrit Mimari?**
Taşlar, ıstaka ve butonlar Retina keskinliğinde GPU-hızlandırmalı DOM/CSS ile çizilerek mobil yatay ekranlarda sıfır bulanıklık ve kusursuz dokunmatik hassasiyet sağlar; taş çekme/atma/açma hareketleri ayrı bir `animator.js` katmanıyla fiziksel uçuş yayları çizerek oynatılır; el kazanma konfetisi, Gösterge/Okey parıltısı ve ceza geri bildirimi ise tam ekran şeffaf `fx-canvas.js` (boştayken %0 CPU) üzerinde render edilir.

---

## 5. Kural Motoru ve Yapay Zeka İyileştirmeleri (Kesin Gereksinimler)

### 5.1. 101 Okey Kritik Kural Düzeltmeleri (`game-bus.js`, `okey101-rules.js`)
1. **Son Taşı Atınca / Son Çifti İndirince Otomatik Bitiş (R1):**
   - **Seri/Per (`openedType === 'sets'`) bitişi:** `GAME_MODES.OKEY_101` modunda, `player.hasOpened === true` iken `_handleDiscardTile` sonucunda ıstakada **0 taş** kalıyorsa, oyun sırayı sonraki oyuncuya geçirmek yerine doğrudan el bitişini tetikler (`finishType`: atılan taş Okey ise `'okey'`, aksi halde `'normal'`). Son taş bir bitiş hamlesi olduğundan, atılan son taş masaya işler taş veya Okey olsa bile oyuncuya normal `+101` discard cezası **yazılmaz** (Okey atarak bitme 2x çarpan olarak işlenir).
   - **Çift (`openedType === 'pairs'`) bitişi *(Tasarımcı Kararı — Matematiksel Eşlik Kuralı)*:** 101 Okey'de çift açan oyuncu yere tek taş işleyemediği için `PLAY` fazına daima çift sayıda taşla (22, 20, …, 4, 2) girer ve 1 taş bırakıp atamaz. Bu nedenle çift açmış bir oyuncu kalan son 2 taşını geçerli bir çift olarak yere indirdiğinde (`openSets(..., 'pairs')` veya `finishHand(playerIndex, null, [lastPair])`), **atacak taş olmadan (0 discard)** doğrudan `finishType: 'pairs'` (2x çarpan) ile eli kazanır. Istakada en az 1 taş bırakma zorunluluğu yalnızca `'sets'` açılışları ve `meldTile` için geçerlidir.
2. **Eksiksiz Okey Çalma (`canStealOkeyFromSet`) (R2):**
   - **3'lü Perlerde:** Örneğin `[Kırmızı 9, Siyah 9, Okey]` perindeki Okey'i eksik olan **herhangi bir renk** (`Mavi 9` **veya** `Sarı 9`) çalabilir.
   - **Serilerde (Uç ve Orta):** Örneğin `[Mavi 5, Mavi 6, Okey]` serisindeki Okey'i seriyi geçerli kılan **herhangi bir uç değer** (`Mavi 4` **veya** `Mavi 7`) çalabilir; fonksiyon tek bir sabit atamaya değil, taşın Okey yerine geçerek geçerli `validateRun` / `validateGroup` üretip üretmediğine bakar ve yeni sıralı taşları döndürür.
3. **Katlamalı 101 Çift Barajı (R3):**
   - `GameBus` state'ine `highestOpeningPairs` (el başında `0`) eklenir.
   - Düz 101'de çift açılış eşiği her zaman `5` çift; Katlamalı 101'de ise masada henüz kimse çift açmadıysa `5`, açtıysa `highestOpeningPairs + 1` (ör. 5 çift açıldıysa en az 6 çift) olur.
   - `getRequiredOpeningPairs(state)` fonksiyonu `okey101-rules.js`'ten export edilir ve HUD'da gösterilir.
4. **Çift Açan Oyuncunun Sonraki Turlarda Ek Çift İndirmesi (R4):**
   - `player.hasOpened === true && player.openedType === 'pairs'` durumunda oyuncu `openSets(playerIndex, pairs, 'pairs')` ile **1 veya daha fazla** geçerli çifti yere açabilir (UI'daki `btnOpenPairs101` butonu yalnızca `!player.hasOpened` iken minimum baraj kontrolü uygular). Bu hamle ıstakada 0 taş bırakırsa (11. çift), R1 gereği el otomatik `finishType: 'pairs'` ile biter.
5. **`Yere Aç` ve `Bitir` (Elden Bitme) Doğruluğu (R5):**
   - **Tasarımcı Kararı (Haksız Cezayı Önleme):** UI'da `Yere Aç` butonuna basıldığında ıstakadaki 3+ taşlı gruplar arasından yalnızca `validateSet(g, okeySpec).ok` olan **geçerli perler** toplanır (yan yana kalmış alakasız taşlar yüzünden yanlış açılış cezası yazılmaz). Geçerli perlerin toplamı açılış barajının altındaysa veya açıldığında ıstakada 0 taş kalıyorsa işlem `GameBus`'a gönderilmeden önce oyuncuya net mesaj gösterilir (haksız +101 ceza engellenir).
   - **Elden Bitme (Seri/Per):** Elini açmamış oyuncu, 22 taşın 21'ini geçerli seri/perler (toplam >= baraj) halinde ayırıp kalan son 1 taşla **Bitir**'e bastığında `finishHand(0, discardId, arrangement)` çağrılır; `finishType: 'elden'` (atılan taş Okey ise `'okey'`) ile 2x çarpanla kazanır.
   - **Elden Çift Bitme (11 Çift = 22 Taş, 0 Discard):** Elini açmamış oyuncu elindeki 22 taşın tamamını **11 geçerli çift** haline getirip **Bitir** (veya `Çift Aç`) bastığında `finishHand(0, null, elevenPairs)` ile **atacak taş olmadan** `finishType: 'pairs'` (2x çarpan) ile kazanır.
6. **101 Okey Yandan Taş Alma Kuralı & Kilitlenme Koruması *(Tasarımcı Kararı — Onay Gerektirir)* (R6):**
   - 101 ayarlarına `discardDrawRule: 'strict' | 'free'` (**Katı (101)** / **Serbest**, varsayılan `'strict'`) seçeneği eklenir.
   - **Katı (`strict`) modda:**
     - Oyuncu yandan `tileX` taşını aldığında (`drewFromDiscardThisTurn = tileX`), `GameBus` çekme öncesindeki tam tur durumunu (`turnSnapshotBeforeDiscardDraw`: `players`, `tableSets`, `highestOpeningScore`, `highestOpeningPairs`, `lastDiscard`) kaydeder.
     - Oyuncu o turda normal `discardTile` yapabilmek için **`tileX` taşını bizzat masada kullanmış olmalıdır** (açtığı per/çiftlerden birinin içinde yer alması, masaya işlenmesi veya Okey çalmakta kullanılması — el açmamış oyuncu da `tileX`'i açtığı perlerde kullanmak zorundadır).
     - **İstisna (Bitiş):** `tileX` taşını son atılacak taş olarak kullanıp `finishHand` ile o turda bitmek (ör. atılan Okey'i alıp Okey atarak bitmek) her zaman geçerlidir.
     - Şart sağlanmadan `discardTile` denenirse işlem engellenir ve *"Yandan aldığınız taşı masada kullanmalı veya ↩ Geri Bırak ile iade etmelisiniz"* uyarısı gösterilir.
     - **Sıfır Kilitlenme Garantisi (`undoDiscardDraw`):** Oyuncu o turda `tileX`'i henüz masada kullanmadıysa, başka bir per açmış veya taş işlemiş olsa bile **↩ Geri Bırak** (`ACTION_TYPES.UNDO_DISCARD_DRAW`) butonu `turnSnapshotBeforeDiscardDraw` üzerinden o turdaki tüm ara hamleleri temizce geri alır, `tileX`'i soldaki oyuncunun atık yığınına iade eder ve fazı tekrar `TURN_PHASES.DRAW` yapar. `tileX` masada kullanıldığı anda snapshot temizlenir ve geri bırakma kapanır.
   - **Serbest (`free`) modda:** Oyuncu yandan aldığı taşla el açmak/kullanmak zorunda değildir (yalnızca aynı turda yandan aldığı **aynı taşı** geri atması engellenir).

### 5.2. Klasik Okey İyileştirmeleri (`classic-rules.js`, `classic-bot.js`, `game-bus.js`)
1. **Çifte Bitiş Önceliği:** `findWinningPartition` içinde 14 taş hem seri/per hem de 7 çift olabiliyorsa daha avantajlı olan `pairs` (-4 puan) öncelikli seçilir.
2. **Gösterge Fırsat Penceresi:** Ele bot başlıyorsa (`starterIndex !== 0`) ve el başında insan oyuncunun ıstakasında Gösterge taşı varsa, ilk bot hamlesi başlamadan önce oyuncuya `✨ Gösterge` butonunu görmesi ve basabilmesi için **2.5 saniyelik** bir başlangıç penceresi tanınır (oyuncu `✨ Gösterge`'ye basarsa anında -1 düşülür ve bot devam eder).
3. **Klasik Bitiş Göstergesi:** Sıra oyuncudayken (`PLAY` fazı, 15 taş) el bitmeye hazırsa (`findBestFinishMove(tiles, okeySpec) !== null`), **Bitir** butonu altın parıltılı vurgu (`btn-finish-ready`) alır.
4. **Klasik Bot Kopya Taş Değerlendirmesi:** `classic-bot.js` içindeki el gücü hesaplayıcı aynı renk-sayıdan 2 kopya olduğunda 2. kopyayı da potansiyel per/çift olarak değerlendirir.

### 5.3. 101 Bot İyileştirmeleri (`okey101-bot.js`)
1. **Okey İşleme:** Elini açmış (`hasOpened && openedType !== 'pairs'`) bir bot, ıstakasında en az 2 taş varken elindeki gerçek Okey'i masadaki uygun bir seriye/pere işleyebilir (el sonunda 101 ceza yememek ve bitmek için).
2. **Elden Bitme & Son Çiftle Bitiş:** Elini açmamış bot, elindeki 22 taşın 21'ini geçerli seri/perlere bölüp 1 taşla tek seferde bitebiliyorsa (veya 22 taşın tamamını **11 geçerli çift** yapabiliyorsa 0 discard ile) doğrudan `finishHand` ile biter. Çift açmış bot, elinde kalan son 2 taş geçerli çift oluşturduğunda `openSets(..., 'pairs')` ile 0 discard bitiş yapar.
3. **Katı Yandan Alma Uyumu:** `state.discardDrawRule === 'strict'` iken bot yandan taşı **yalnızca** o turda `topDiscard` taşını bizzat içeren bir açılış/işleme/Okey çalma/bitiş yapabiliyorsa çeker; aksi halde desteden çeker.
4. **Adım Adım Bot Yürütme:** UI'nın bot hamlelerini ~320ms aralıklarla oynatabilmesi için `executeBotStep101(bus, playerIndex)` ve `executeClassicBotStep(bus, playerIndex)` tek-adım fonksiyonları export edilir; toplu `playBotTurn101` ve `executeClassicBotTurn` testler için aynen çalışmaya devam eder.

---

## 6. Modüler UI/UX, Animasyon ve Performans Mimarisi

### 6.1. Yeni Dosya Yapısı (`src/ui/`)
Mevcut 1.070 satırlık `src/ui/app.js` şu 7 odaklı modüle ayrılır:

| Dosya | Sorumluluk |
| :--- | :--- |
| `src/ui/storage.js` | Oyuncu adı, mod, 101 türü, yandan alma kuralı, el sayısı ve ses ayarlarını `localStorage`'a kaydetme/yükleme. |
| `src/ui/sound.js` | Mevcut Web Audio API sentezleyicisi (taş tıkırtısı, çekme, atma, açma, işleme, Gösterge, ceza, kazanma sesleri). |
| `src/ui/dom.js` | DOM element referansları, toast bildirimleri, bot aksiyon balonları, **Kurallar/Yardım Modalı**, detaylı **El Sonu Puan Modalı** (bitiş türü etiketi + 202 açmamış bilgisi). |
| `src/ui/tile-view.js` | 3B melamin taş DOM üretimi (düz beyaz ters çevrilmiş Okey, net 4 renk), 101 ıstaka grup analizi + puan rozetleri ve **kalıcı 28/30 slotlu diff-render (`patchRack`)**. |
| `src/ui/animator.js` | GPU-composited (`transform`, `opacity`) **Uçan Taş Animasyon Motoru**: desteden/yandan ıstakaya uçuş, ıstakadan atığa kavis, masaya açılan per geçişi (`prefers-reduced-motion` uyumlu). |
| `src/ui/fx-canvas.js` | Tam ekran şeffaf Canvas 2D efekt katmanı (`pointer-events: none`, sadece aktif efekt sırasında `requestAnimationFrame`, boşta %0 CPU): kazanma konfetisi, Gösterge/Okey altın parıltısı, +101 ceza halkası. |
| `src/ui/drag-drop.js` | Pointer Events sürükle-bırak kontrolcüsü: hayalet taş yönetimi, akıllı yuva kaydırma, atık kutusu, 101 per üstüne sürükleyerek işleme/Okey çalma, Klasik Gösterge üstüne sürükleyerek bitme, **çift dokunuşla hızlı taş atma**. |
| `src/ui/app.js` | İnce uygulama orkestratörü: menü/ayar bağlantısı, `GameBus` aboneliği, adım adım bot zamanlayıcısı (~320ms), PWA SW kaydı. |

### 6.2. Görsel Tasarım ve UX İyileştirmeleri (`index.html`, `styles/main.css`)
- **Lüks Masa & Çerçeve:** Derin kadife zümrüt çuha dokusu, yumuşak masa içi ışık odaklaması, çevresinde ince maun ahşap masa çerçevesi ve gerçekçi 2 katlı 3B oluklu ahşap ıstaka.
- **Taş Okunurluğu (Kullanıcının Onaylı Tercihleri Korunur):**
  - Tüm ön yüzlü taşlar temiz **beyaz/fildişi** melamin gövde + net, yüksek kontrastlı 4 renk (`Kırmızı`, `Mavi`, `Siyah`, `Sarı` — sarı taş gövdesi beyaz kalır!).
  - Gerçek Okey taşı **sade düz beyaz/fildişi** boş taş (ters çevrilmiş arka yüz) olarak kalır.
  - Sahte Okey zarif mor `★` işaretiyle net ayrılır.
- **Akıllı Aksiyon Çubuğu & Kontroller:**
  - Üst HUD: Ana Menü (`☰`), Mod/El/Baraj rozetleri (Katlamalı'da çift barajı dahil), Sıra Göstergesi, **Kurallar (`?`)**, Puan Tablosu (`🏆`), Ses (`🔊`).
  - Aksiyon Çubuğu: `Seri Diz`, `Çift Diz` | Oyuncu Adı + Canlı Skor + 101 Per Toplamı | Duruma göre `✨ Gösterge`, `↩ Geri Bırak`, `Yere Aç`, `Çift Aç`, `Taş At`, `Bitir` (Klasik'te bitiş hazırsa altın parıltılı).
- **Performans Optimizasyonu:**
  - `patchRack` sabit 28/30 `.rack-slot` düğümünü sadece mod değişince oluşturur; taş seçimi, sürükleme ve tur güncellemelerinde yalnızca değişen slotların DOM içeriğini/sınıfını yamalar (`innerHTML = ''` yok).
  - `fx-canvas.js` efekt bittiğinde animasyon döngüsünü tamamen durdurur (`cancelAnimationFrame`).

### 6.3. Çevrimdışı PWA & Android APK Senkronizasyonu
- `sw.js`: `CACHE_NAME = 'okey-101-v4'`, yeni eklenen `src/ui/storage.js`, `src/ui/dom.js`, `src/ui/tile-view.js`, `src/ui/animator.js`, `src/ui/fx-canvas.js`, `src/ui/drag-drop.js` dosyalarının tamamı `PRECACHE_URLS` listesine eklenir (network-first + offline cache fallback korunur).
- `package.json` (`prepare:www`) zaten tüm `src/`, `styles/`, `assets/` klasörlerini kopyaladığı için yeni UI modülleri Capacitor Android APK derlemesine otomatik dahil olur.

---

## 7. Test ve Doğrulama Stratejisi

- **TDD (Red-Green) Birim & Regresyon Testleri (`tests/verify-core.js`):**
  - Mevcut 15 testin tamamı korunur ve eklenir:
    - 101 son taş atınca otomatik bitiş (normal, Okey ile 2x, çift ile 2x, bitiş taşında işler taş cezası yazılmaması).
    - 101 3'lü perden her iki eksik renkle Okey çalma ve uç seriden hem alt hem üst değerle Okey çalma.
    - Katlamalı 101 çift barajı (5 -> 6 çift) ve çift açan oyuncunun sonraki turda 1 çift daha açabilmesi.
    - 101 Elden Bitme (2x çarpan + açmamış rakiplere 404).
    - 101 Katı yandan alma kuralı + `undoDiscardDraw` + serbest mod farkı.
    - Klasik Okey `claimGosterge` ve 7-çift öncelik testi.
    - `rack.js` akıllı `addTileToRack` ve `autoSortRuns` 4'lü bölme testleri.
    - Hem **Katı** hem **Serbest** 101 ve Klasik Okey için toplam **60+ tam el bot-vs-bot fuzz simülasyonu** (adım adım bot fonksiyonları dahil).
- **UI/DOM Entegrasyon Doğrulaması (`tests/ui-test.html` + Headless Edge & Canlı Tarayıcı):**
  - `index.html` yüklemesi, tüm modüllerin 0 konsol hatasıyla açılması, Klasik ve 101 oyun başlatma, `patchRack` slot koruma doğrulaması, `Yere Aç` geçersiz grup koruması ve görsel kontrol.

---

## 8. Geliştiriciye (Builder) Bırakılan Detaylar

- CSS geçiş eğrileri (`cubic-bezier`), uçuş animasyonu milisaniye ince ayarları (220-360ms aralığı), `fx-canvas.js` parçacık sayısı/renk paleti.
- Mobil küçük yatay ekran (`max-height: 440px`) responsive ince boşluk ayarları.
- Modül içi özel yardımcı fonksiyon isimleri.

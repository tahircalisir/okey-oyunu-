# Okey & 101 Okey Kurulum Rehberi

Bu proje herhangi bir sunucu veya internet bağlantısı gerektirmeden hem **PWA (Tarayıcı Uygulaması)** hem de **Android APK** olarak çalışacak şekilde hazırlanmıştır.

---

## 1. Yöntem: Android / iOS'a PWA Olarak Kurma (En Hızlı Yol)

1. Proje klasörünü bir yerel sunucu ile açın (veya GitHub Pages / Netlify gibi statik bir alana yükleyin):
   ```bash
   # Python ile yerel test sunucusu:
   python -m http.server 8080
   ```
   *(Not: Tarayıcıda PWA kurulumunun aktif olması için `localhost` veya `https://` üzerinden açılmalıdır.)*
2. **Android (Chrome):**
   - Sayfayı Chrome'da açın.
   - Sağ üst menüden **"Ana ekrana ekle"** veya **"Uygulamayı yükle"** seçeneğine dokunun.
   - Kurulduktan sonra internet olmadan da tam ekran (yatay) olarak oynayabilirsiniz.
3. **iOS (Safari):**
   - Sayfayı Safari'de açın, alt kısımdaki **Paylaş** simgesine dokunun ve **"Ana Ekrana Ekle"** deyin.

---

## 2. Yöntem: GitHub Actions ile Otomatik Android APK Oluşturma

Bilgisayarınıza Android Studio kurmadan doğrudan GitHub üzerinden APK alabilirsiniz:

1. Bu klasörü bir GitHub deposuna (repository) yükleyin (`main` veya `master` dalına `git push` yapın).
2. GitHub deponuzda **Actions** sekmesine girin.
3. **Build Android APK** iş akışının tamamlanmasını bekleyin (isterseniz **Run workflow** ile manuel de başlatabilirsiniz).
4. İşlem bitince sayfanın altındaki **Artifacts** bölümünden **`okey-101-debug-apk`** dosyasını indirin, zip'ten çıkan `app-debug.apk` dosyasını Android telefonunuza kurun.

---

## 3. Yöntem: Bilgisayarda Capacitor ile Yerel APK Derleme

Bilgisayarınızda Node.js, Java 17 ve Android SDK kuruluysa:

```bash
npm install
npm run prepare:www
npx cap add android
npx cap sync android
cd android
./gradlew assembleDebug
```

Oluşan APK dosyası `android/app/build/outputs/apk/debug/app-debug.apk` yolunda olacaktır.

---

## Doğrulama Testlerini Çalıştırma

Klasik Okey, 101 Okey ve oyun motoru testlerini çalıştırmak için:

```bash
node tests/verify.mjs
```

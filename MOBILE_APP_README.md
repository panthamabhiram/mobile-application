# Verve Mobile App (`mobile app developer`)

Dedicated mobile development workspace cloned cleanly from `spotify-re` (leaving the original web repo untouched).

## What's Included
- **Capacitor Android Project** (`app/android/`): Packaged as `com.verve.music` (`Verve`) targeting Render backend (`https://verve-backend-wmnd.onrender.com`) + Supabase Auth (`https://mfiywjuxbqhqrblrioal.supabase.co`).
- **Email-Only Authentication ($0 Free):** Removed paid Mobile SMS OTP routes/tabs; supports **Email & Password**, **6-Digit Email Code (OTP)**, and **Google Sign-In**.
- **60fps Mobile Frosted Glass UI + PWA:** Safe-area notch insets, GPU-composited mobile blur (`18px`), specular highlights, and installable offline shell (`public/sw.js` + `manifest.webmanifest`).
- **Automated APK Workflow:** `.github/workflows/build-mobile-apk.yml` compiles `app-debug.apk` on GitHub Actions whenever pushed to `main`.

## Commands (`app/`)
- `npm run dev` — Local Vite mobile preview (`http://localhost:5174`)
- `npm run cap:sync` — Rebuild production `dist/` and sync into `android/`
- `npx cap open android` — Open in Android Studio to run on emulator/device or export signed APK/AAB

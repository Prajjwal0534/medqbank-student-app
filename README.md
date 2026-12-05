# MedQBank Student App — latest production deployment
Source: Netlify deployment 6b13be9ba4195063dfc547de, December 5, 2026. All 14 deployed files are preserved in www. No admin portal included. No live changes made.

## Build
Install Node.js 22, Android Studio with Android SDK, and Java 21 (for Capacitor 7). From this folder:

```
npm install
npx cap add android
npx cap sync android
npx cap open android
```

In Android Studio, build a debug APK or run on a device. For subsequent edits, run `npx cap sync android`. For iOS, use a Mac with Xcode and CocoaPods, run `npx cap add ios`, `npx cap sync ios`, and `npx cap open ios`. Store releases require signing and review.

## Before release
- Test registration, login, approval enforcement, question and image retrieval, logout, offline behavior and navigation on real devices. Backend is unchanged; content is fetched from existing Supabase. Verify row-level security directly before release.
- Password reset and email confirmation currently generate callback URLs from the local WebView URL; these need a verified HTTPS app/universal link or native deep-link integration and Supabase redirect allowlist configuration. Do not ship before testing account recovery.
- Study progress currently uses localStorage and does not sync across devices. This package does not implement cloud synchronization.
- Netlify _headers do not automatically apply inside native WebViews; review native WebView security/CSP and external links before release.
- Add production app icons, verify safe areas, accessibility, and store privacy disclosures. No native builds or dependency installation have been performed here.

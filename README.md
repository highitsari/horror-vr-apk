# horror-vr-apk

Android APK shell (WebView) for the horror game, targeting Android and Meta Quest sideloading.

## Layout
- app/src/main/assets/www/: web game files (index.html, game.js). Put the game build here.
- app/src/main/java/.../MainActivity.java: fullscreen WebView host.
- .github/workflows/build-apk.yml: builds app-debug.apk on every push to main and on manual run.

## Getting the APK
Actions tab > Build APK > latest run > Artifacts > horror-vr-debug-apk.

## Install on Quest
Enable developer mode, then: adb install -r app-debug.apk

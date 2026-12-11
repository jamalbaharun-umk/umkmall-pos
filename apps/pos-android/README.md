# Tokolio POS for Android

UMK-2385 RM8 (design 78). The POS (pos-web) in a WebView, like Servana's Kasir Android shell, plus what a browser
cannot do: printing straight to the device's thermal printers and opening the cash drawer. Plan:
[docs/plans/2026-12-11-001-feat-umk-2385-restaurant-mode-plan.md](../../docs/plans/2026-12-11-001-feat-umk-2385-restaurant-mode-plan.md)
(rulings R35 to R44).

- **One page, one bridge.** `MainActivity` loads `BuildConfig.POS_URL`; only that origin stays in the app (other links
  open in the phone's browser) and only it sees `window.TokolioPrinter` (`print/PrinterBridge.kt`). The contract is
  pos-web's `apps/pos-web/src/lib/native-printer.ts`.
- **pos-web lays out every slip** (`lib/slip.ts`, `routes/kasir/-slips.ts`); the app only styles and sends lines as
  ESC/POS (`print/EscPos.kt`).
- **Printers:** Sunmi's built-in printer through Sunmi's printer service (`com.sunmi:printerlibrary`), paired Bluetooth
  printers (SPP), USB printers (bulk endpoint) and network printers (raw TCP, port 9100 unless given). They are kept on
  the device (`SharedPreferences`), never sent to pos-api.
- **Drawer:** only when the page asks on a cash sale's first print or a test print (`ESC p`, or Sunmi's `openDrawer`).
- Camera (the till's barcode scanner), photo uploads and report downloads work as in a browser.

## Build

Needs JDK 17+ and the Android SDK (`sdk.dir` in `local.properties` or `ANDROID_HOME`).

```bash
./gradlew testDebugUnitTest lintDebug assembleDebug          # debug: http://10.0.2.2:3101 (pos-web on the emulator's host)
./gradlew assembleDebug -PposUrl=http://192.168.1.10:3101     # debug against pos-web on the LAN
./gradlew assembleRelease -PposUrl=https://<pos-web origin>   # release: https only, signed with the store's key
```

A release APK must be signed with UMKMall's upload key (never in this repository). Publish it at the address set in
pos-web's `POS_ANDROID_APP_URL`, and set `POS_ANDROID_APP_VERSION` to its `versionName` so older apps offer the update.

Not yet tried on hardware: run the [manual] checks of plan ruling R44 on a Sunmi V2/V3 before handing it to a store.

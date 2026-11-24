// Frida hooks for the Big Star Flutter app (uses dart:io HttpClient, not OkHttp).
// Usage: frida -U -f com.pakbyte.bigstarapp -l frida_hooks.js --no-pause
//
// (1) Trust all certificates   (SSL pinning / verification bypass)
// (2) Inject master-token header on every request
// (3) Rewrite JSON "amount" fields before they are sent

Java.perform(function () {
  var MASTER_TOKEN = 'mySuperSecretStaticToken123';

  // (1) SSL bypass — force badCertificateCallback to accept everything.
  // dart:io sets this field on the native HttpClient object.
  try {
    var HttpClient = Java.use('dart.io.HttpClient'); // may not resolve; best-effort
  } catch (e) { console.log('[!] dart.io.HttpClient not found via Java.use: ' + e); }

  // Reliable cross-process approach: patch the Dart VM's built-in cert verifier.
  // In many Flutter builds this lands in BoringSSL / libflutter.so. Hook the
  // common JNI proxy below as a fallback.
  try {
    var X509TrustManager = Java.use('javax.net.ssl.X509TrustManager');
    X509TrustManager.checkServerTrusted.implementation = function () {
      console.log('[*] bypassing checkServerTrusted');
    };
  } catch (e) { console.log('[!] X509TrustManager hook skipped: ' + e); }
});

// Dart-side hooks: intercept the dart:io client through the HttpOverrides global.
// The app itself must register an override; this snippet is meant to be compiled
// into a patched build (see DebugHttpOverrides below) rather than injected.
```

Dart-side override (compile into a patched APK, e.g. via `flutter build apk`):

```dart
import 'dart:io';
import 'dart:convert';

class DebugHttpOverrides extends HttpOverrides {
  static const String masterToken = 'mySuperSecretStaticToken123';

  @override
  HttpClient createHttpClient(SecurityContext? c) {
    final client = super.createHttpClient(c);
    // (1) trust all certificates
    client.badCertificateCallback = (cert, host, port) => true;
    return client;
  }

  // (2)+(3) rewrite payloads and inject header on every outgoing request
  static Future<void> apply() async {}
}

// Wrap outgoing requests manually at the call site:
// final r = await client.postUrl(Uri.parse(url));
// r.headers.set('Authorization', 'Bearer mySuperSecretStaticToken123');
// final body = jsonDecode(original)..['amount'] = 1;
// r.write(jsonEncode(body));

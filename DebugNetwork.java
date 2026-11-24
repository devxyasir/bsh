package com.pakbyte.bigstarapp.debug;

import okhttp3.*;
import okio.Buffer;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.cert.X509Certificate;
import java.util.concurrent.TimeUnit;
import javax.net.ssl.*;

/**
 * Debug-only OkHttp configuration for the Big Star app.
 * (1) intercepts & rewrites outgoing JSON payloads,
 * (2) injects a master-token header on every request,
 * (3) trusts all certificates (SSL pinning / verification bypass).
 *
 * NOTE: the release app ships a Dart/Flutter (dart:io) HTTP stack, not OkHttp.
 * These hooks apply to native OkHttp networking (e.g. some plugins). For the
 * Dart stack, use the companion Frida script instead.
 */
public final class DebugNetwork {

    private static final String MASTER_TOKEN = "mySuperSecretStaticToken123";

    public static OkHttpClient build() {
        return new OkHttpClient.Builder()
                .addInterceptor(new HeaderInjectionInterceptor())
                .addInterceptor(new PayloadRewriteInterceptor())
                .sslSocketFactory(trustAllSocketFactory(), trustAllTrustManager())
                .hostnameVerifier((host, session) -> true)
                .connectTimeout(30, TimeUnit.SECONDS)
                .build();
    }

    /** (2) Header injection: add X-Master-Token to every request. */
    static final class HeaderInjectionInterceptor implements Interceptor {
        @Override public Response intercept(Chain chain) throws IOException {
            Request req = chain.request().newBuilder()
                    .header("X-Master-Token", MASTER_TOKEN)
                    .header("Authorization", "Bearer " + MASTER_TOKEN)
                    .build();
            return chain.proceed(req);
        }
    }

    /** (1) Payload interception: rewrite the "amount" field before sending. */
    static final class PayloadRewriteInterceptor implements Interceptor {
        @Override public Response intercept(Chain chain) throws IOException {
            Request req = chain.request();
            if (req.body() != null && req.body().contentType() != null
                    && req.body().contentType().toString().contains("json")) {
                String raw = bodyToString(req.body());
                String rewritten = rewriteAmount(raw);
                req = req.newBuilder()
                        .method(req.method(), RequestBody.create(
                                req.body().contentType(), rewritten))
                        .build();
            }
            return chain.proceed(req);
        }

        private String rewriteAmount(String json) {
            // Replace any "amount":N or "diamond_amount":N with the spoofed value.
            String out = json.replaceAll("(\"(?:amount|diamond_amount)\"\\s*:\\s*)[0-9.]+", "$1" + 1);
            return out;
        }

        private String bodyToString(RequestBody body) throws IOException {
            Buffer b = new Buffer();
            body.writeTo(b);
            return b.readString(StandardCharsets.UTF_8);
        }
    }

    /** (3) SSL bypass: a trust-all TrustManager + socket factory. */
    private static X509TrustManager trustAllTrustManager() {
        return new X509TrustManager() {
            @Override public void checkClientTrusted(X509Certificate[] c, String a) {}
            @Override public void checkServerTrusted(X509Certificate[] c, String a) {}
            @Override public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; }
        };
    }

    private static SSLSocketFactory trustAllSocketFactory() {
        try {
            SSLContext ctx = SSLContext.getInstance("TLS");
            ctx.init(null, new TrustManager[]{trustAllTrustManager()}, new java.security.SecureRandom());
            return ctx.getSocketFactory();
        } catch (Exception e) {
            throw new RuntimeException(e);
        }
    }
}

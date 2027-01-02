# Bundled PM Node Android AAR

`hb-pm-node-android-0.1.0.aar` is built from the official `hb-pm-node` 0.1.0
source (MIT, upstream commit `1da1eee`) plus
`../patches/hb-pm-node-web-bridge-android.patch`, which adds the missing
Web Bridge action/approval fallback to the Android JNI `kind: app` path so the
embedded node can dispatch Studio app matters to the connected Studio WebView
while still serving native `PmNode.registerAction` handlers.

Contents:

- Java facade `com.programmatter.pmnode.*` (PmNode, WebView DOM/UI actions,
  annotation/takeover/tracking overlay, approval handler, audit)
- native JNI libraries `libpm_node.so` for arm64-v8a, armeabi-v7a and x86_64
- overlay fonts (DejaVu Sans, license in the AAR assets)

License: see `PM-NODE-LICENSE.txt`. The AAR is integrated directly by
`android/build.sh` (no Gradle/Maven needed for this repo's local build).

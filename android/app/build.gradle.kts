plugins {
    id("com.android.application")
    id("com.github.triplet.play")
}

// The app is one page served from GitHub Pages, and that page is packed into the APK as well: the
// wrapper opens the live copy when the network answers and this one when it does not, so the app
// opens with no network at all. Copying the page in at build time keeps a single source for it, so
// the packed copy can never drift from the site's.
val packedSite = layout.buildDirectory.dir("generated/packedSite")
val packSite by tasks.registering(Copy::class) {
    from(rootProject.file("../index.html"))
    from(rootProject.file("../app.js"))
    from(rootProject.file("../analytics.js"))
    from(rootProject.file("../sync.js"))
    from(rootProject.file("../sw.js"))
    from(rootProject.file("../manifest.webmanifest"))
    from(rootProject.file("../icon-192.png"))
    from(rootProject.file("../icon-512.png"))
    into(packedSite)
}

// The release build is signed only when CI supplies a keystore. Without those variables the bundle
// is built unsigned, so a fork or a machine without the key still builds.
val releaseKeystore = System.getenv("KEYSTORE_PATH")
val releaseStorePassword = System.getenv("KEYSTORE_PASSWORD")
val releaseKeyAlias = System.getenv("KEY_ALIAS")
val releaseKeyPassword = System.getenv("KEY_PASSWORD")
val hasReleaseKey =
    !releaseKeystore.isNullOrBlank() &&
        !releaseStorePassword.isNullOrBlank() &&
        !releaseKeyAlias.isNullOrBlank()

android {
    namespace = "eg.matrix.shiftinventory"
    compileSdk = 35

    defaultConfig {
        applicationId = "eg.matrix.shiftinventory"
        minSdk = 24
        targetSdk = 35
        // Google Play refuses a bundle whose versionCode has already been uploaded, so this number
        // goes up by one for every release.
        versionCode = 4
        versionName = "1.3.0"
    }

    signingConfigs {
        if (hasReleaseKey) {
            create("release") {
                storeFile = file(releaseKeystore!!)
                storePassword = releaseStorePassword
                keyAlias = releaseKeyAlias
                keyPassword = releaseKeyPassword ?: releaseStorePassword
            }
        }
    }

    buildTypes {
        release {
            // R8: the release build is shrunk and obfuscated. Most of what it removes is the part of
            // the crash reporter this app never calls, which is the largest thing in the APK; the
            // rules in proguard-rules.pro keep the app's own names readable in a crash report.
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro",
            )
            if (hasReleaseKey) {
                signingConfig = signingConfigs.getByName("release")
            }
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    sourceSets.getByName("main").assets.srcDir(packedSite)
}

tasks.named("preBuild").configure { dependsOn(packSite) }

dependencies {
    // Crash reports from the wrapper itself: the page's own JavaScript errors already reach the same
    // Sentry project from the site, and this reports the Android side, which the page cannot see.
    // Sentry's free plan needs no billing account.
    implementation("io.sentry:sentry-android:8.16.0")

    // The wrapper's own rules, such as when a sign-in answer has aged out, are plain Java and are
    // tested on the JVM: no emulator, no device, and the test runs in the same CI job as the build.
    testImplementation("junit:junit:4.13.2")
}

// Gradle Play Publisher reads this block only when a publishing task runs. The service account is
// never in the repository: CI writes it to this path from a repository secret when one exists.
play {
    serviceAccountCredentials.set(
        file(System.getenv("PLAY_SERVICE_ACCOUNT_JSON") ?: "play-service-account.json")
    )
    track.set("internal")
    defaultToAppBundles.set(true)
}

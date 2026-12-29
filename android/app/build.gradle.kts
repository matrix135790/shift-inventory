plugins {
    id("com.android.application")
    id("com.github.triplet.play")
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
        versionCode = 1
        versionName = "1.0.0"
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
            isMinifyEnabled = false
            if (hasReleaseKey) {
                signingConfig = signingConfigs.getByName("release")
            }
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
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

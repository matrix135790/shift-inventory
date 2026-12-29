plugins {
    id("com.android.application")
    id("com.github.triplet.play")
}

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

    buildTypes {
        release {
            isMinifyEnabled = false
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

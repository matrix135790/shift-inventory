// The Android Gradle plugin builds the wrapper app, and Gradle Play Publisher (com.github.triplet.play)
// is what turns that build into something Google Play accepts: an app bundle plus its listing.
plugins {
    id("com.android.application") version "8.7.3" apply false
    id("com.github.triplet.play") version "3.12.0" apply false
}

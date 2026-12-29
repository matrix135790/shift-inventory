# R8 rules for the release build, which is shrunk and obfuscated (see app/build.gradle.kts).

# A crash report is only worth sending if it says where it happened, so the source file name and the
# line numbers survive. Sentry's own library rules ship inside its AAR.
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile

# The app's own classes keep their names. They are three classes of WebView plumbing and alarm
# handling with nothing worth hiding, and their names are exactly what makes a crash report from the
# shop's phone readable. Everything else - the crash reporter, the platform glue it drags in - is
# still shrunk and renamed.
-keep class eg.matrix.shiftinventory.** { *; }

# The crash reporter is configured from the manifest's meta-data and builds some classes by name.
-keep class io.sentry.** { *; }
-dontwarn io.sentry.**

# Android instantiates the reminder receiver from the manifest.
-keep class * extends android.content.BroadcastReceiver { *; }

# Annotations the crash reporter's dependencies reference but do not need at run time.
-dontwarn javax.annotation.**
-dontwarn org.jetbrains.annotations.**

// UMK-2385 RM8: the POS in a WebView, with the device's printers behind window.TokolioPrinter.
// The POS address is fixed at build time: ./gradlew assembleRelease -PposUrl=https://<pos-web origin>
plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val posUrl: String = (project.findProperty("posUrl") as String?) ?: "http://10.0.2.2:3101"

android {
    namespace = "com.tokolio.pos"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.tokolio.pos"
        minSdk = 24
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0"
        buildConfigField("String", "POS_URL", "\"$posUrl\"")
    }

    buildFeatures { buildConfig = true }

    buildTypes {
        release {
            isMinifyEnabled = false
            // A release must point at an https POS; the emulator default is for debug builds only.
            if (!posUrl.startsWith("https://")) {
                gradle.taskGraph.whenReady {
                    if (allTasks.any { it.name.contains("Release") }) {
                        throw GradleException("A release build needs -PposUrl=https://...")
                    }
                }
            }
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.activity:activity-ktx:1.9.3")
    // Sunmi's own printer service (V2, V3, T-series): the built-in printer and its cash drawer.
    implementation("com.sunmi:printerlibrary:1.0.24")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20240303")
}

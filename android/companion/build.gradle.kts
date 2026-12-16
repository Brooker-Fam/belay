plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
}

abstract class BrandFiles : Sync() {
    @get:OutputDirectory
    abstract val folder: DirectoryProperty

    init {
        into(folder)
    }
}

androidComponents.onVariants { variant ->
    val theme = tasks.register<BrandFiles>("shareTheme${variant.name}") {
        from("../app/src/main/kotlin") {
            include(
                "family/brooker/belay/ui/Theme.kt",
                "family/brooker/belay/texts/TextsReader.kt",
                "family/brooker/belay/calls/AndroidNumbers.kt",
            )
        }
    }
    val icons = tasks.register<BrandFiles>("shareIcons${variant.name}") {
        from("../app/src/main/res") {
            include(
                "drawable/ic_notification.xml", "drawable/ic_launcher_*.xml", "mipmap-anydpi/ic_launcher.xml", "drawable/art_holds.xml",
                "values*/colors.xml", "values*/themes.xml", "xml/data_extraction_rules.xml",
            )
        }
    }
    variant.sources.kotlin?.addGeneratedSourceDirectory(theme, BrandFiles::folder)
    variant.sources.res?.addGeneratedSourceDirectory(icons, BrandFiles::folder)
}

android {
    namespace = "family.brooker.belay.companion"
    compileSdk = 37

    defaultConfig {
        applicationId = "family.brooker.belay.companion"
        minSdk = 31
        targetSdk = 37
        versionCode = 2
        versionName = "0.2.0"
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    implementation(project(":core"))
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(platform(libs.compose.bom))
    implementation(libs.compose.ui)
    implementation(libs.compose.material3)
    implementation(libs.kotlinx.serialization.json)
    implementation(libs.kotlinx.coroutines.android)
    implementation(libs.okhttp)
    implementation(libs.androidx.work.runtime)
}

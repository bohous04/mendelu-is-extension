import groovy.json.JsonSlurper
import javax.inject.Inject

plugins {
    id("com.android.application")
}

// The repository root: the web code that isplus.js is built from lives there.
val webRoot: File = rootDir.resolve("../..").canonicalFile

// The extension's manifest is the one source of the version.
@Suppress("UNCHECKED_CAST")
val webVersion = (JsonSlurper().parse(webRoot.resolve("src/static/manifest.json")) as Map<String, Any>)["version"] as String

// Test mode and the native download guard block the URLs scripts/is-guard.mjs blocks: one list for both.
val mutatingPattern: String = Regex("""export const MUTATING = /(.+)/i;""")
    .find(webRoot.resolve("scripts/is-guard.mjs").readText())?.groupValues?.get(1)
    ?: throw GradleException("scripts/is-guard.mjs: export const MUTATING = /…/i; not found")

android {
    namespace = "cz.bohous04.isplus"
    compileSdk = 36

    defaultConfig {
        applicationId = "cz.bohous04.isplus"
        minSdk = 26
        targetSdk = 36
        versionName = webVersion
        versionCode = webVersion.split(".").map(String::toInt).let { (a, b, c) -> a * 10000 + b * 100 + c }
        buildConfigField("String", "MUTATING_PATTERN", "\"" + mutatingPattern.replace("\\", "\\\\") + "\"")
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
            // Signed outside Gradle by scripts/release.sh, so no keystore secret ever reaches the build files.
            signingConfig = null
        }
    }

    buildFeatures {
        buildConfig = true
    }
}

dependencies {
    implementation("androidx.webkit:webkit:1.18.0")
    implementation("androidx.activity:activity-ktx:1.13.0")
    implementation("androidx.core:core-ktx:1.18.0")
    implementation("androidx.core:core-splashscreen:1.2.0")
    implementation("androidx.swiperefreshlayout:swiperefreshlayout:1.2.0")
}

/** Builds a fresh isplus.js (`node scripts/build.mjs --mobile`) straight into the app's generated assets. */
abstract class BuildIsplusJs : DefaultTask() {
    @get:InputFiles
    @get:PathSensitive(PathSensitivity.RELATIVE)
    abstract val sources: ConfigurableFileCollection

    @get:Input
    abstract val node: Property<String>

    @get:Internal
    abstract val repoRoot: DirectoryProperty

    @get:OutputDirectory
    abstract val outputDir: DirectoryProperty

    @get:Inject
    abstract val exec: ExecOperations

    @TaskAction
    fun build() {
        exec.exec {
            workingDir = repoRoot.get().asFile
            commandLine(node.get(), "scripts/build.mjs", "--mobile", "--outdir", outputDir.get().asFile.absolutePath)
        }
    }
}

val buildIsplusJs = tasks.register<BuildIsplusJs>("buildIsplusJs") {
    repoRoot.set(webRoot)
    sources.from(
        fileTree(webRoot.resolve("src")),
        webRoot.resolve("scripts/build.mjs"),
        webRoot.resolve("package-lock.json"),
    )
    // An IDE started from the Dock may not have node on its PATH: -Pisplus.node=/path/to/node.
    node.set(providers.gradleProperty("isplus.node").orElse("node"))
}

androidComponents {
    onVariants { variant ->
        variant.sources.assets?.addGeneratedSourceDirectory(buildIsplusJs, BuildIsplusJs::outputDir)
    }
}

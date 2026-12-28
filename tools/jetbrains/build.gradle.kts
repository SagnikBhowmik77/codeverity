plugins {
    kotlin("jvm") version "2.1.20"
    id("org.jetbrains.intellij.platform") version "2.5.0"
}

group = "codeverity"
version = "1.0.0"

repositories {
    mavenCentral()
    intellijPlatform { defaultRepositories() }
}

dependencies {
    intellijPlatform { intellijIdeaCommunity("2024.3") }
}

kotlin { jvmToolchain(21) }

intellijPlatform {
    pluginConfiguration { ideaVersion { sinceBuild = "243" } }
}

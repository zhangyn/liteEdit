fn main() {
    // 图标和配置变了必须重跑 build script,否则 Windows 资源(resource.lib 里的图标)会沿用旧缓存,
    // 打出来的 exe 还是老图标。tauri_build 不会自动声明这些依赖,这里显式声明。
    for f in [
        "icons/32x32.png",
        "icons/128x128.png",
        "icons/128x128@2x.png",
        "icons/icon.icns",
        "icons/icon.ico",
        "tauri.conf.json",
    ] {
        println!("cargo:rerun-if-changed={f}");
    }
    tauri_build::build()
}

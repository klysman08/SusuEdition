fn main() {
    // Android de 64 bits: segmentos da biblioteca alinhados a 16 KB. Em aparelhos com
    // páginas de 16 KB (Android 15+), uma `.so` alinhada a 4 KB não carrega e o app fecha
    // ao abrir. Vai pelo build script (e não por `rustflags` no `.cargo/config.toml`)
    // porque assim vale mesmo se o ambiente do build definir RUSTFLAGS, caso em que o
    // cargo ignora o config.
    let os = std::env::var("CARGO_CFG_TARGET_OS").unwrap_or_default();
    let width = std::env::var("CARGO_CFG_TARGET_POINTER_WIDTH").unwrap_or_default();
    if os == "android" && width == "64" {
        println!("cargo:rustc-link-arg=-Wl,-z,max-page-size=16384");
    }
    tauri_build::build()
}

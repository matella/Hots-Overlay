fn main() {
    // Defaults baked into the binary are empty unless explicitly opted in via
    // HOTS_BAKE_DEFAULTS=1 (e.g., an internal/custom build script). Standard builds never
    // read ../.env or embed local credentials.
    let bake_defaults = std::env::var("HOTS_BAKE_DEFAULTS")
        .map(|v| v == "1" || v.eq_ignore_ascii_case("true"))
        .unwrap_or(false);

    let (server_url, auth_token) = if bake_defaults {
        (
            std::env::var("SERVER_URL").unwrap_or_default(),
            std::env::var("AUTH_TOKEN").unwrap_or_default(),
        )
    } else {
        (String::new(), String::new())
    };

    println!("cargo:rustc-env=DEFAULT_SERVER_URL={server_url}");
    println!("cargo:rustc-env=DEFAULT_AUTH_TOKEN={auth_token}");

    // Re-run if opt-in or env vars change
    println!("cargo:rerun-if-env-changed=HOTS_BAKE_DEFAULTS");
    println!("cargo:rerun-if-env-changed=SERVER_URL");
    println!("cargo:rerun-if-env-changed=AUTH_TOKEN");

    // Windows: embed icon in exe
    #[cfg(windows)]
    {
        let mut res = winres::WindowsResource::new();
        res.set_icon("assets/icon.ico");
        res.compile().expect("Failed to compile Windows resources");
    }
}

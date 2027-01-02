mod bridge;
mod campaign;
mod project;
mod textfiles;
mod zip;

use campaign::{Campaign, CampaignInfo, PageRow, IMAGE_DIR};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::http::{Response, StatusCode};
use tauri::ipc::{InvokeBody, Request};
use tauri::{Emitter, Manager, State};

#[derive(Default)]
struct AppState(Mutex<Option<Campaign>>);

fn with_campaign<T>(state: &State<AppState>, f: impl FnOnce(&mut Campaign) -> Result<T, String>) -> Result<T, String> {
    let mut guard = state.0.lock().map_err(|_| "Interner Fehler.".to_string())?;
    let campaign = guard.as_mut().ok_or("Keine Kampagne geöffnet.")?;
    f(campaign)
}

#[tauri::command]
fn campaign_create(state: State<AppState>, dir: String, name: String) -> Result<CampaignInfo, String> {
    let c = Campaign::create(&PathBuf::from(dir), &name)?;
    let info = c.info();
    *state.0.lock().map_err(|_| "Interner Fehler.")? = Some(c);
    Ok(info)
}

#[tauri::command]
fn campaign_open(state: State<AppState>, dir: String) -> Result<CampaignInfo, String> {
    let c = Campaign::open(&PathBuf::from(dir))?;
    let info = c.info();
    *state.0.lock().map_err(|_| "Interner Fehler.")? = Some(c);
    Ok(info)
}

#[tauri::command]
fn campaign_close(state: State<AppState>) -> Result<(), String> {
    *state.0.lock().map_err(|_| "Interner Fehler.")? = None;
    Ok(())
}

#[tauri::command]
fn pages_load(state: State<AppState>) -> Result<Vec<String>, String> {
    with_campaign(&state, |c| c.load_pages())
}

#[tauri::command]
fn pages_put(state: State<AppState>, rows: Vec<PageRow>) -> Result<(), String> {
    with_campaign(&state, |c| c.put_pages(&rows))
}

#[tauri::command]
fn pages_delete(state: State<AppState>, ids: Vec<String>) -> Result<(), String> {
    with_campaign(&state, |c| c.delete_pages(&ids))
}

#[tauri::command]
fn setting_load(state: State<AppState>, key: String) -> Result<Option<String>, String> {
    with_campaign(&state, |c| c.load_setting(&key))
}

#[tauri::command]
fn setting_save(state: State<AppState>, key: String, value: String) -> Result<(), String> {
    with_campaign(&state, |c| c.save_setting(&key, &value))
}

#[tauri::command]
fn image_save(state: State<AppState>, request: Request<'_>) -> Result<(), String> {
    let file = request
        .headers()
        .get("x-file")
        .and_then(|v| v.to_str().ok())
        .ok_or("Bildname fehlt.")?
        .to_string();
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("Bilddaten fehlen.".into());
    };
    with_campaign(&state, |c| c.save_image(&file, bytes))
}

/// Lädt ein Bild aus dem Netz (LegendKeeper-Übernahme) in den Bilderordner.
/// `stem` ist der Dateiname ohne Endung; die Endung kommt aus der Bildart.
#[tauri::command]
async fn image_download(app: tauri::AppHandle, url: String, stem: String) -> Result<String, String> {
    if !url.starts_with("https://") {
        return Err("Nur https-Adressen.".into());
    }
    let bytes_and_ext = tauri::async_runtime::spawn_blocking(move || -> Result<(Vec<u8>, &'static str), String> {
        // TLS des Betriebssystems (Windows/macOS) – kein eigener Krypto-Baukasten nötig.
        let agent: ureq::Agent = ureq::Agent::config_builder()
            .tls_config(
                ureq::tls::TlsConfig::builder()
                    .provider(ureq::tls::TlsProvider::NativeTls)
                    .root_certs(ureq::tls::RootCerts::PlatformVerifier)
                    .build(),
            )
            .timeout_global(Some(std::time::Duration::from_secs(60)))
            .build()
            .into();
        let mut res = agent.get(&url).call().map_err(|e| format!("Bild nicht erreichbar: {e}"))?;
        let mime = res
            .headers()
            .get("content-type")
            .and_then(|v| v.to_str().ok())
            .unwrap_or("")
            .to_ascii_lowercase();
        let ext = ext_for(&mime, &url);
        let bytes = res
            .body_mut()
            .with_config()
            .limit(64 * 1024 * 1024)
            .read_to_vec()
            .map_err(|e| format!("Bild nicht lesbar: {e}"))?;
        Ok((bytes, ext))
    })
    .await
    .map_err(|e| e.to_string())??;
    let (bytes, ext) = bytes_and_ext;
    let file = format!("{stem}.{ext}");
    let state = app.state::<AppState>();
    with_campaign(&state, |c| c.save_image(&file, &bytes))?;
    Ok(file)
}

/// Ganzes Projekt in eine Datei (.weltwerk) schreiben. Die offene Kampagne bleibt unverändert:
/// die Datenbank wird mit „VACUUM INTO“ stimmig kopiert, erst die Kopie wird gepackt.
/// Gibt den tatsächlichen Pfad der Datei zurück.
#[tauri::command]
async fn project_export(app: tauri::AppHandle, file: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || -> Result<String, String> {
        let target = project::export_target(Path::new(&file))?;
        let db_copy = project::temp_path("export");
        let state = app.state::<AppState>();
        let image_dir = with_campaign(&state, |c| {
            c.snapshot_db(&db_copy)?;
            Ok(c.dir.join(IMAGE_DIR))
        });
        let result = image_dir.and_then(|dir| project::pack(&db_copy, &dir, &target));
        let _ = std::fs::remove_file(&db_copy);
        result.map(|_| target.to_string_lossy().to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Kampagne als lesbaren Text (.md) ablegen. Der Text kommt fertig aus der Oberfläche; gelesen wird hier nichts.
/// Gibt den tatsächlichen Pfad der Datei zurück.
#[tauri::command]
async fn text_export(file: String, text: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || project::write_text(Path::new(&file), &text))
        .await
        .map_err(|e| e.to_string())?
        .map(|p| p.to_string_lossy().to_string())
}

/// Projekt aus einer .weltwerk-Datei in einen neuen oder leeren Ordner entpacken.
/// Gibt den Ordner des Projekts zurück; geöffnet wird es danach wie gewohnt.
#[tauri::command]
async fn project_import(file: String, dir: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || project::unpack(Path::new(&file), Path::new(&dir)))
        .await
        .map_err(|e| e.to_string())?
        .map(|p| p.to_string_lossy().to_string())
}

/// Gewählte Dateien und Ordner lesen: für den Großimport von Regeln (HTML, Markdown, Text) oder – mit `articles` – für
/// Artikel und Statblocks (Markdown, Text, JSON). Nur lesen.
#[tauri::command]
async fn text_files_read(paths: Vec<String>, articles: Option<bool>) -> Result<textfiles::TextFiles, String> {
    let kind = if articles.unwrap_or(false) { textfiles::Kind::Articles } else { textfiles::Kind::Rules };
    tauri::async_runtime::spawn_blocking(move || textfiles::read_paths(&paths, kind))
        .await
        .map_err(|e| e.to_string())
}

/// Ein gewähltes ZIP (Zeitleiste mit Bannern) unverändert an die Oberfläche geben; gelesen wird es dort. Nur lesen.
#[tauri::command]
async fn zip_file_read(path: String) -> Result<tauri::ipc::Response, String> {
    tauri::async_runtime::spawn_blocking(move || textfiles::read_zip(std::path::Path::new(&path)))
        .await
        .map_err(|e| e.to_string())?
        .map(tauri::ipc::Response::new)
}

/// RELIEF verbinden: startet den Dienst auf diesem Rechner. Die Kampagne wird dabei nur gelesen.
#[tauri::command]
fn relief_start(app: tauri::AppHandle, bridge: State<bridge::Bridge>, file: String, key: String) -> Result<(), String> {
    bridge.start(bridge::PORT, Path::new(&file), &key, move || {
        let images = app.clone();
        bridge::Hooks {
            image: Box::new(move |name| {
                let state = images.state::<AppState>();
                let guard = state.0.lock().ok()?;
                guard.as_ref()?.image_path(name)
            }),
            command: Box::new(move |text| {
                let _ = app.emit_to("main", "relief-befehl", text);
            }),
        }
    })
}

#[tauri::command]
fn relief_stop(bridge: State<bridge::Bridge>) {
    bridge.stop();
}

#[tauri::command]
fn relief_publish(bridge: State<bridge::Bridge>, message: String, reset: bool) {
    bridge.publish(message, reset);
}

#[tauri::command]
fn relief_status(bridge: State<bridge::Bridge>) -> bridge::Status {
    bridge.status()
}

/// RELIEF im Standardbrowser zeigen.
#[tauri::command]
fn relief_show(bridge: State<bridge::Bridge>) -> Result<(), String> {
    bridge::open_browser(&bridge.url().ok_or("RELIEF ist nicht verbunden.")?)
}

/// Weltwerk nach vorn holen, wenn RELIEF eine Seite zeigen lässt.
#[tauri::command]
fn window_front(app: tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

fn ext_for(mime: &str, url: &str) -> &'static str {
    match mime.split(';').next().unwrap_or("").trim() {
        "image/png" => "png",
        "image/jpeg" => "jpg",
        "image/gif" => "gif",
        "image/webp" => "webp",
        "image/avif" => "avif",
        "image/svg+xml" => "svg",
        _ => {
            let lower = url.to_ascii_lowercase();
            ["png", "jpg", "jpeg", "gif", "webp", "avif"]
                .into_iter()
                .find(|e| lower.ends_with(&format!(".{e}")))
                .map(|e| if e == "jpeg" { "jpg" } else { e })
                .unwrap_or("png")
        }
    }
}

fn mime_for(file: &str) -> &'static str {
    let lower = file.to_ascii_lowercase();
    match lower.rsplit('.').next().unwrap_or("") {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "svg" => "image/svg+xml",
        "avif" => "image/avif",
        _ => "application/octet-stream",
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState::default())
        .manage(bridge::Bridge::default())
        .register_uri_scheme_protocol("wfimg", |ctx, request| {
            let file = request.uri().path().trim_start_matches('/').to_string();
            let file = percent_decode(&file);
            let state = ctx.app_handle().state::<AppState>();
            let bytes = state
                .0
                .lock()
                .ok()
                .and_then(|g| g.as_ref().and_then(|c| c.image_path(&file)))
                .and_then(|p| std::fs::read(p).ok());
            match bytes {
                Some(b) => Response::builder()
                    .header("Content-Type", mime_for(&file))
                    .header("Access-Control-Allow-Origin", "*")
                    .body(b)
                    .unwrap_or_default(),
                None => Response::builder().status(StatusCode::NOT_FOUND).body(Vec::new()).unwrap_or_default(),
            }
        })
        .invoke_handler(tauri::generate_handler![
            campaign_create,
            campaign_open,
            campaign_close,
            pages_load,
            pages_put,
            pages_delete,
            setting_load,
            setting_save,
            image_save,
            image_download,
            project_export,
            project_import,
            text_export,
            text_files_read,
            zip_file_read,
            relief_start,
            relief_stop,
            relief_publish,
            relief_status,
            relief_show,
            window_front
        ])
        .run(tauri::generate_context!())
        .expect("Weltwerk konnte nicht starten");
}

fn percent_decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(v) = u8::from_str_radix(&s[i + 1..i + 3], 16) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).to_string()
}

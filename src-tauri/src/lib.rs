mod campaign;

use campaign::{Campaign, CampaignInfo, PageRow};
use std::path::PathBuf;
use std::sync::Mutex;
use tauri::http::{Response, StatusCode};
use tauri::ipc::{InvokeBody, Request};
use tauri::{Manager, State};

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
            image_save
        ])
        .run(tauri::generate_context!())
        .expect("Wayfarer konnte nicht starten");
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

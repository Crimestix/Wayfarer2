//! Verbindung zu RELIEF: ein kleiner Dienst, der nur auf diesem Rechner erreichbar ist (127.0.0.1).
//!
//! Er liefert die RELIEF-Datei aus und reicht Nachrichten weiter – er versteht sie nicht und ändert nichts an der
//! Kampagne. Was RELIEF erfährt, stellt die Oberfläche zusammen (src/domain/reliefBridge.ts).
//!
//! Schutz vor fremden Webseiten im selben Browser: Jede Anfrage muss genau an diese Adresse gehen (Host), darf keine
//! fremde Herkunft haben (Origin), und alles unter /api/ braucht den Schlüssel, der bei jedem Start neu entsteht.
//! Andere Herkünfte bekommen nie eine Freigabe (kein CORS).

use serde::Serialize;
use std::fs::File;
use std::io::{self, Read, Write};
use std::net::{Ipv4Addr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Condvar, Mutex, MutexGuard};
use std::time::{Duration, Instant};

/// Fester Anschluss: Der Browser merkt sich die Welt von RELIEF je Adresse. Ein anderer Anschluss zeigte eine leere Welt.
pub const PORT: u16 = 47811;
const KEY_HEADER: &str = "x-weltwerk-schluessel";
const MAX_HEAD: usize = 16 * 1024;
const MAX_BODY: usize = 64 * 1024;
const MAX_CONNECTIONS: usize = 64;
const WAIT: Duration = Duration::from_secs(20);
/// So lange nach der letzten Anfrage gilt RELIEF noch als verbunden (zwischen zwei Anfragen liegt ein Augenblick).
const GRACE: Duration = Duration::from_secs(5);

/// Was der Dienst von der App braucht.
pub struct Hooks {
    /// Datei eines Bildes der offenen Kampagne.
    pub image: Box<dyn Fn(&str) -> Option<PathBuf> + Send + Sync>,
    /// Ein Wunsch von RELIEF, unverändert an die Oberfläche.
    pub command: Box<dyn Fn(String) + Send + Sync>,
}

struct Session {
    key: String,
    file: PathBuf,
    /// Nummer der ersten Nachricht in `messages`.
    base: u64,
    messages: Vec<String>,
    waiting: usize,
    last_seen: Option<Instant>,
}

#[derive(Default)]
struct Inner {
    port: Option<u16>,
    session: Option<Session>,
    connections: usize,
}

#[derive(Default)]
struct Shared {
    inner: Mutex<Inner>,
    news: Condvar,
}

#[derive(Default, Clone)]
pub struct Bridge(Arc<Shared>);

#[derive(Serialize, Debug, PartialEq)]
pub struct Status {
    pub running: bool,
    pub connected: bool,
}

impl Shared {
    fn lock(&self) -> MutexGuard<'_, Inner> {
        self.inner.lock().unwrap_or_else(|e| e.into_inner())
    }
}

impl Bridge {
    /// Dienst starten (oder den laufenden mit neuem Schlüssel weiterverwenden).
    pub fn start(&self, port: u16, file: &Path, key: &str, hooks: impl FnOnce() -> Hooks) -> Result<(), String> {
        if key.len() < 32 || !key.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
            return Err("Ungültiger Schlüssel.".into());
        }
        check_file(file)?;
        let mut inner = self.0.lock();
        if inner.port.is_none() {
            let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, port)).map_err(|e| {
                format!("Die Verbindung zu RELIEF lässt sich nicht öffnen (Anschluss {port} ist belegt). Ist Weltwerk zweimal offen? ({e})")
            })?;
            inner.port = Some(listener.local_addr().map_err(|e| e.to_string())?.port());
            let (shared, hooks) = (self.0.clone(), Arc::new(hooks()));
            std::thread::spawn(move || serve(&listener, &shared, &hooks));
        }
        inner.session = Some(Session {
            key: key.to_string(),
            file: file.to_path_buf(),
            base: 1,
            messages: Vec::new(),
            waiting: 0,
            last_seen: None,
        });
        self.0.news.notify_all();
        Ok(())
    }

    /// Verbindung beenden: RELIEF bekommt ab jetzt nichts mehr.
    pub fn stop(&self) {
        self.0.lock().session = None;
        self.0.news.notify_all();
    }

    /// Nachricht an RELIEF. `reset`: ein vollständiger Stand, alles Frühere ist damit überholt.
    pub fn publish(&self, message: String, reset: bool) {
        if let Some(s) = self.0.lock().session.as_mut() {
            if reset {
                s.base += s.messages.len() as u64;
                s.messages.clear();
            }
            s.messages.push(message);
        }
        self.0.news.notify_all();
    }

    pub fn status(&self) -> Status {
        match self.0.lock().session.as_ref() {
            None => Status { running: false, connected: false },
            Some(s) => Status { running: true, connected: s.waiting > 0 || s.last_seen.is_some_and(|t| t.elapsed() < GRACE) },
        }
    }

    /// Adresse für den Browser. Der Schlüssel steht hinter „#“ und wird deshalb nie mit einer Anfrage verschickt.
    pub fn url(&self) -> Option<String> {
        let inner = self.0.lock();
        Some(format!("http://127.0.0.1:{}/#weltwerk={}", inner.port?, inner.session.as_ref()?.key))
    }
}

/// Ist das eine RELIEF-Datei? Nur eine solche wird ausgeliefert.
fn check_file(file: &Path) -> Result<(), String> {
    let ok_name = file.extension().is_some_and(|e| e.eq_ignore_ascii_case("html") || e.eq_ignore_ascii_case("htm"));
    let mut head = Vec::new();
    File::open(file)
        .and_then(|f| f.take(4096).read_to_end(&mut head))
        .map_err(|_| "Die RELIEF-Datei ist nicht mehr da. Bitte neu wählen.".to_string())?;
    if ok_name && String::from_utf8_lossy(&head).contains("<title>RELIEF") {
        Ok(())
    } else {
        Err("Das ist keine RELIEF-Datei.".into())
    }
}

fn serve(listener: &TcpListener, shared: &Arc<Shared>, hooks: &Arc<Hooks>) {
    for stream in listener.incoming() {
        let Ok(stream) = stream else {
            std::thread::sleep(Duration::from_millis(50));
            continue;
        };
        {
            let mut inner = shared.lock();
            if inner.connections >= MAX_CONNECTIONS {
                continue;
            }
            inner.connections += 1;
        }
        let (s, h) = (shared.clone(), hooks.clone());
        let spawned = std::thread::Builder::new().spawn(move || {
            let _done = Done(s.clone());
            let _ = handle(stream, &s, &h);
        });
        if spawned.is_err() {
            shared.lock().connections -= 1;
        }
    }
}

/// Zählt die Verbindung wieder ab, auch wenn beim Beantworten etwas schiefgeht.
struct Done(Arc<Shared>);
impl Drop for Done {
    fn drop(&mut self) {
        self.0.lock().connections -= 1;
    }
}

struct Req {
    method: String,
    path: String,
    headers: Vec<(String, String)>,
    body: Vec<u8>,
}

impl Req {
    fn header(&self, name: &str) -> Option<&str> {
        self.headers.iter().find(|(k, _)| k == name).map(|(_, v)| v.as_str())
    }
}

fn bad(text: &str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, text)
}

fn read_request(stream: &mut TcpStream) -> io::Result<Req> {
    let mut buf = Vec::new();
    let mut chunk = [0u8; 4096];
    let end = loop {
        if let Some(i) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
            break i;
        }
        if buf.len() > MAX_HEAD {
            return Err(bad("Kopf zu lang"));
        }
        let n = stream.read(&mut chunk)?;
        if n == 0 {
            return Err(bad("abgebrochen"));
        }
        buf.extend_from_slice(&chunk[..n]);
    };
    let head = String::from_utf8(buf[..end].to_vec()).map_err(|_| bad("Kopf"))?;
    let mut lines = head.split("\r\n");
    let mut first = lines.next().unwrap_or("").split(' ');
    let (method, path) = (first.next().unwrap_or("").to_string(), first.next().unwrap_or("").to_string());
    let headers: Vec<(String, String)> = lines
        .filter_map(|l| l.split_once(':'))
        .map(|(k, v)| (k.trim().to_ascii_lowercase(), v.trim().to_string()))
        .collect();
    let mut body = buf[end + 4..].to_vec();
    let req = Req { method, path, headers, body: Vec::new() };
    let len = match req.header("content-length") {
        Some(v) => v.parse::<usize>().map_err(|_| bad("Länge"))?,
        None => 0,
    };
    if len > MAX_BODY || body.len() > len {
        return Err(bad("Inhalt zu lang"));
    }
    let missing = len - body.len();
    let start = body.len();
    body.resize(len, 0);
    if missing > 0 {
        stream.read_exact(&mut body[start..])?;
    }
    Ok(Req { body, ..req })
}

fn write_head(stream: &mut TcpStream, status: &str, mime: &str, len: u64) -> io::Result<()> {
    write!(
        stream,
        "HTTP/1.1 {status}\r\nContent-Type: {mime}\r\nContent-Length: {len}\r\nConnection: close\r\nCache-Control: no-store\r\n\
         X-Content-Type-Options: nosniff\r\nX-Frame-Options: DENY\r\nReferrer-Policy: no-referrer\r\n\
         Cross-Origin-Resource-Policy: same-origin\r\n\r\n"
    )
}

fn answer(stream: &mut TcpStream, status: &str, mime: &str, body: &[u8]) -> io::Result<()> {
    write_head(stream, status, mime, body.len() as u64)?;
    stream.write_all(body)?;
    stream.flush()
}

fn json(stream: &mut TcpStream, status: &str, body: &str) -> io::Result<()> {
    answer(stream, status, "application/json; charset=utf-8", body.as_bytes())
}

fn send_file(stream: &mut TcpStream, path: &Path, mime: &str) -> io::Result<()> {
    match File::open(path).and_then(|f| f.metadata().map(|m| (f, m.len()))) {
        Ok((f, len)) => {
            write_head(stream, "200 OK", mime, len)?;
            io::copy(&mut f.take(len), stream)?;
            stream.flush()
        }
        Err(_) => answer(stream, "404 Not Found", "text/plain; charset=utf-8", "Datei nicht gefunden.".as_bytes()),
    }
}

/// Vergleich ohne vorzeitigen Abbruch.
fn same(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0, |n, (x, y)| n | (x ^ y)) == 0
}

fn handle(mut stream: TcpStream, shared: &Shared, hooks: &Hooks) -> io::Result<()> {
    stream.set_read_timeout(Some(Duration::from_secs(10)))?;
    stream.set_write_timeout(Some(Duration::from_secs(30)))?;
    let Ok(req) = read_request(&mut stream) else {
        return json(&mut stream, "400 Bad Request", "{}");
    };
    let host = format!("127.0.0.1:{}", shared.lock().port.unwrap_or(0));
    let foreign = req.header("origin").is_some_and(|o| o != format!("http://{host}"));
    if req.header("host") != Some(host.as_str()) || foreign {
        return json(&mut stream, "403 Forbidden", "{}");
    }
    let (path, query) = req.path.split_once('?').unwrap_or((&req.path, ""));

    if path == "/" && req.method == "GET" {
        let file = shared.lock().session.as_ref().map(|s| s.file.clone());
        return match file {
            Some(f) => send_file(&mut stream, &f, "text/html; charset=utf-8"),
            None => answer(
                &mut stream,
                "503 Service Unavailable",
                "text/plain; charset=utf-8",
                "In Weltwerk ist gerade keine Kampagne mit RELIEF verbunden. Bitte dort auf „RELIEF“ klicken.".as_bytes(),
            ),
        };
    }
    if !path.starts_with("/api/") {
        return json(&mut stream, "404 Not Found", "{}");
    }
    let key = req.header(KEY_HEADER).unwrap_or("").to_string();
    if !shared.lock().session.as_ref().is_some_and(|s| same(&s.key, &key)) {
        return json(&mut stream, "401 Unauthorized", "{}");
    }
    match (req.method.as_str(), path) {
        ("GET", "/api/nachrichten") => {
            let after = query.strip_prefix("nach=").and_then(|v| v.parse::<u64>().ok()).unwrap_or(0);
            match wait_for_news(shared, &key, after) {
                Some(body) => json(&mut stream, "200 OK", &body),
                None => json(&mut stream, "401 Unauthorized", "{}"),
            }
        }
        ("POST", "/api/befehl") => match String::from_utf8(req.body) {
            Ok(text) if serde_json::from_str::<serde_json::Value>(&text).is_ok_and(|v| v.is_object()) => {
                (hooks.command)(text);
                json(&mut stream, "202 Accepted", "{}")
            }
            _ => json(&mut stream, "400 Bad Request", "{}"),
        },
        ("GET", p) if p.starts_with("/api/bild/") => {
            let name = &p["/api/bild/".len()..];
            match (hooks.image)(name) {
                Some(f) => send_file(&mut stream, &f, crate::mime_for(name)),
                None => json(&mut stream, "404 Not Found", "{}"),
            }
        }
        _ => json(&mut stream, "404 Not Found", "{}"),
    }
}

/// Nachrichten nach Nummer `after` – sofort, wenn es welche gibt, sonst sobald eine kommt (höchstens `WAIT`, dann leer).
/// None: diese Verbindung gilt nicht mehr.
fn wait_for_news(shared: &Shared, key: &str, after: u64) -> Option<String> {
    let until = Instant::now() + WAIT;
    let mut inner = shared.lock();
    inner.session.as_mut().filter(|s| same(&s.key, key))?.waiting += 1;
    loop {
        let s = inner.session.as_mut().filter(|s| same(&s.key, key))?;
        let next = s.base + s.messages.len() as u64;
        // Wer einen überholten Stand hat (oder eine Nummer, die es hier nie gab), beginnt beim vollständigen Stand.
        let from = if after < s.base || after >= next { if after + 1 == next { next } else { s.base } } else { after + 1 };
        let left = until.saturating_duration_since(Instant::now());
        if from < next || left.is_zero() {
            s.waiting -= 1;
            s.last_seen = Some(Instant::now());
            let list = s.messages[(from - s.base) as usize..].join(",");
            return Some(format!("{{\"bis\":{},\"nachrichten\":[{list}]}}", next - 1));
        }
        inner = shared.news.wait_timeout(inner, left).unwrap_or_else(|e| e.into_inner()).0;
    }
}

/// Adresse im Standardbrowser öffnen.
pub fn open_browser(url: &str) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    let mut cmd = {
        let mut c = std::process::Command::new("rundll32");
        c.args(["url.dll,FileProtocolHandler", url]);
        c
    };
    #[cfg(target_os = "macos")]
    let mut cmd = {
        let mut c = std::process::Command::new("open");
        c.arg(url);
        c
    };
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    let mut cmd = {
        let mut c = std::process::Command::new("xdg-open");
        c.arg(url);
        c
    };
    let mut child = cmd.spawn().map_err(|e| format!("Der Browser lässt sich nicht öffnen: {e}"))?;
    std::thread::spawn(move || child.wait());
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    const KEY: &str = "0123456789abcdef0123456789abcdef";

    struct Probe {
        bridge: Bridge,
        port: u16,
        commands: Arc<Mutex<Vec<String>>>,
        _tmp: tempfile::TempDir,
    }

    fn probe() -> Probe {
        let tmp = tempfile::tempdir().unwrap();
        let file = tmp.path().join("Relief.html");
        std::fs::write(&file, "<!doctype html><title>RELIEF Probe</title>").unwrap();
        let image = tmp.path().join("a.png");
        std::fs::write(&image, b"bild").unwrap();
        let commands = Arc::new(Mutex::new(Vec::new()));
        let got = commands.clone();
        let bridge = Bridge::default();
        bridge
            .start(0, &file, KEY, || Hooks {
                image: Box::new(move |n| (n == "a.png").then(|| image.clone())),
                command: Box::new(move |t| got.lock().unwrap().push(t)),
            })
            .unwrap();
        let port = bridge.0.lock().port.unwrap();
        Probe { bridge, port, commands, _tmp: tmp }
    }

    fn send(port: u16, text: &str) -> String {
        let mut s = TcpStream::connect(("127.0.0.1", port)).unwrap();
        s.write_all(text.as_bytes()).unwrap();
        let mut out = String::new();
        let _ = s.read_to_string(&mut out);
        out
    }

    fn get(p: &Probe, path: &str, extra: &str) -> String {
        send(p.port, &format!("GET {path} HTTP/1.1\r\nHost: 127.0.0.1:{}\r\n{extra}\r\n", p.port))
    }

    fn with_key() -> String {
        format!("X-Weltwerk-Schluessel: {KEY}\r\n")
    }

    #[test]
    fn serves_relief_and_hides_key() {
        let p = probe();
        assert!(get(&p, "/", "").contains("RELIEF Probe"));
        assert_eq!(p.bridge.url().unwrap(), format!("http://127.0.0.1:{}/#weltwerk={KEY}", p.port));
        assert!(get(&p, "/../a.png", "").starts_with("HTTP/1.1 404"));
    }

    #[test]
    fn refuses_strangers() {
        let p = probe();
        p.bridge.publish("{\"a\":1}".into(), true);
        assert!(get(&p, "/api/nachrichten?nach=0", "").starts_with("HTTP/1.1 401"));
        assert!(get(&p, "/api/nachrichten?nach=0", "X-Weltwerk-Schluessel: falsch\r\n").starts_with("HTTP/1.1 401"));
        let foreign = format!("{}Origin: https://fremd.example\r\n", with_key());
        assert!(get(&p, "/api/nachrichten?nach=0", &foreign).starts_with("HTTP/1.1 403"));
        let rebinding = format!("GET / HTTP/1.1\r\nHost: fremd.example:{}\r\n\r\n", p.port);
        assert!(send(p.port, &rebinding).starts_with("HTTP/1.1 403"));
        assert!(!get(&p, "/", "").to_lowercase().contains("access-control"));
    }

    #[test]
    fn delivers_messages_in_order_and_restarts_at_full_state() {
        let p = probe();
        p.bridge.publish("{\"n\":1}".into(), true);
        p.bridge.publish("{\"n\":2}".into(), false);
        assert!(get(&p, "/api/nachrichten?nach=0", &with_key()).ends_with("{\"bis\":2,\"nachrichten\":[{\"n\":1},{\"n\":2}]}"));
        assert!(get(&p, "/api/nachrichten?nach=1", &with_key()).ends_with("{\"bis\":2,\"nachrichten\":[{\"n\":2}]}"));
        p.bridge.publish("{\"n\":3}".into(), true);
        for after in [0, 1, 2, 99] {
            assert!(get(&p, &format!("/api/nachrichten?nach={after}"), &with_key()).ends_with("{\"bis\":3,\"nachrichten\":[{\"n\":3}]}"));
        }
        assert!(p.bridge.status().connected);
    }

    #[test]
    fn waits_for_news_and_ends_with_the_session() {
        let p = probe();
        p.bridge.publish("{\"n\":1}".into(), true);
        for (stop, expected) in [(false, "{\"bis\":2,\"nachrichten\":[{\"n\":2}]}"), (true, "{}")] {
            let b = p.bridge.clone();
            let t = std::thread::spawn(move || {
                let begin = Instant::now();
                while b.0.lock().session.as_ref().unwrap().waiting == 0 {
                    assert!(begin.elapsed() < Duration::from_secs(5));
                    std::thread::sleep(Duration::from_millis(5));
                }
                if stop { b.stop() } else { b.publish("{\"n\":2}".into(), false) }
            });
            let after = if stop { 2 } else { 1 };
            assert!(get(&p, &format!("/api/nachrichten?nach={after}"), &with_key()).ends_with(expected));
            t.join().unwrap();
        }
        assert_eq!(p.bridge.status(), Status { running: false, connected: false });
        assert!(get(&p, "/", "").starts_with("HTTP/1.1 503"));
    }

    #[test]
    fn passes_commands_and_images() {
        let p = probe();
        let post = |body: &str| {
            send(p.port, &format!("POST /api/befehl HTTP/1.1\r\nHost: 127.0.0.1:{}\r\n{}Content-Length: {}\r\n\r\n{body}", p.port, with_key(), body.len()))
        };
        assert!(post("{\"art\":\"seite.oeffnen\"}").starts_with("HTTP/1.1 202"));
        assert!(post("kein json").starts_with("HTTP/1.1 400"));
        assert_eq!(*p.commands.lock().unwrap(), vec!["{\"art\":\"seite.oeffnen\"}".to_string()]);
        let image = get(&p, "/api/bild/a.png", &with_key());
        assert!(image.contains("image/png") && image.ends_with("bild"));
        assert!(get(&p, "/api/bild/a.png", "").starts_with("HTTP/1.1 401"));
        assert!(get(&p, "/api/bild/..%2Fkampagne.wayfarer", &with_key()).starts_with("HTTP/1.1 404"));
    }

    #[test]
    fn only_relief_files() {
        let tmp = tempfile::tempdir().unwrap();
        let other = tmp.path().join("x.html");
        std::fs::write(&other, "<title>Anderes</title>").unwrap();
        assert!(check_file(&other).is_err());
        assert!(check_file(&tmp.path().join("fehlt.html")).is_err());
    }
}

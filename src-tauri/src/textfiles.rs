//! Großimport von Regeln aus Dateien: Textdateien lesen (gespeicherte Webseiten, Markdown, Klartext).
//!
//! Nur lesen, nie schreiben. Ein Ordner wird mit allen Unterordnern gelesen; übersprungen werden Obsidian-Einstellungen
//! und Papierkorb (`.obsidian`, `.trash`), versteckte Ordner, Begleitordner einer gespeicherten Seite (`Name_files`),
//! fremde Endungen und zu große Dateien. Was übersprungen wurde, wird genannt (außer fremden Endungen in Ordnern).

use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};

/// Größte Datei, die gelesen wird (Bytes).
pub const MAX_BYTES: u64 = 8 * 1024 * 1024;
/// Höchstens so viele Dateien in einem Rutsch.
pub const MAX_FILES: usize = 5000;
const RULES: [&str; 7] = ["html", "htm", "xhtml", "md", "markdown", "txt", "text"];
/// „Dateien importieren …“: Artikel und Statblocks.
const ARTICLES: [&str; 5] = ["md", "markdown", "txt", "text", "json"];

/// Welche Endungen gelesen werden.
#[derive(Clone, Copy, PartialEq)]
pub enum Kind {
    Rules,
    Articles,
}

impl Kind {
    fn extensions(self) -> &'static [&'static str] {
        match self {
            Kind::Rules => &RULES,
            Kind::Articles => &ARTICLES,
        }
    }

    fn names(self) -> &'static str {
        match self {
            Kind::Rules => "kein HTML, Markdown oder Text",
            Kind::Articles => "kein Markdown, Text oder JSON",
        }
    }
}

#[derive(Serialize, Debug, PartialEq)]
pub struct TextFile {
    /// Name zur Anzeige: bei Ordnern mit Unterordner relativ zum gewählten Ordner („Zauber/Feuerball.md“).
    pub name: String,
    pub path: String,
    pub text: String,
    /// Zeichen, die nicht als UTF-8 lesbar waren (ersetzt).
    pub lossy: bool,
}

#[derive(Serialize, Debug, Default)]
pub struct TextFiles {
    pub files: Vec<TextFile>,
    /// Übersprungen, mit Grund („zu groß“, „nicht lesbar“ …).
    pub skipped: Vec<String>,
    /// Grenze MAX_FILES erreicht (die Meldung steht dann genau einmal unter `skipped`).
    #[serde(skip)]
    full: bool,
}

/// Noch Platz für eine Datei? Sonst einmal „weitere Dateien“ melden.
fn has_room(out: &mut TextFiles) -> bool {
    if out.files.len() < MAX_FILES {
        return true;
    }
    if !out.full {
        out.full = true;
        out.skipped.push(format!("weitere Dateien (mehr als {MAX_FILES})"));
    }
    false
}

fn ext_ok(path: &Path, kind: Kind) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|e| kind.extensions().contains(&e.to_ascii_lowercase().as_str()))
        .unwrap_or(false)
}

/// Ordner, die nie gelesen werden.
pub fn dir_skipped(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    name.starts_with('.') || lower.ends_with("_files") || lower.ends_with("-dateien") || lower == "node_modules"
}

/// Datei eines Ordners, die gelesen wird?
pub fn file_wanted(path: &Path, kind: Kind) -> bool {
    let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
    !name.starts_with('.') && ext_ok(path, kind)
}

fn read_one(path: &Path, name: String, out: &mut TextFiles) {
    match fs::metadata(path) {
        Ok(m) if m.len() > MAX_BYTES => {
            out.skipped.push(format!("{name} (zu groß, über 8 MB)"));
            return;
        }
        Err(_) => {
            out.skipped.push(format!("{name} (nicht lesbar)"));
            return;
        }
        _ => {}
    }
    match fs::read(path) {
        Ok(bytes) => {
            let bytes = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF][..]).unwrap_or(&bytes);
            let (text, lossy) = match std::str::from_utf8(bytes) {
                Ok(s) => (s.to_string(), false),
                Err(_) => (String::from_utf8_lossy(bytes).to_string(), true),
            };
            out.files.push(TextFile { name, path: path.to_string_lossy().to_string(), text, lossy });
        }
        Err(_) => out.skipped.push(format!("{name} (nicht lesbar)")),
    }
}

fn walk(root: &Path, dir: &Path, kind: Kind, out: &mut TextFiles) {
    let mut entries: Vec<PathBuf> = match fs::read_dir(dir) {
        Ok(rd) => rd.filter_map(|e| e.ok().map(|e| e.path())).collect(),
        Err(_) => {
            out.skipped.push(format!("{} (Ordner nicht lesbar)", dir.to_string_lossy()));
            return;
        }
    };
    entries.sort();
    for path in entries {
        if !has_room(out) {
            return;
        }
        let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("").to_string();
        // Verknüpfungen nicht folgen (keine Schleifen).
        let Ok(meta) = fs::symlink_metadata(&path) else { continue };
        if meta.is_dir() {
            if !dir_skipped(&name) {
                walk(root, &path, kind, out);
            }
        } else if meta.is_file() && file_wanted(&path, kind) {
            let rel = path.strip_prefix(root).unwrap_or(&path).to_string_lossy().replace('\\', "/");
            read_one(&path, rel, out);
        }
    }
}

/// Gewählte Dateien und Ordner lesen. Einzeln gewählte Dateien mit fremder Endung werden genannt.
pub fn read_paths(paths: &[String], kind: Kind) -> TextFiles {
    let mut out = TextFiles::default();
    for p in paths {
        let path = Path::new(p);
        let name = path.file_name().and_then(|n| n.to_str()).unwrap_or(p).to_string();
        if path.is_dir() {
            walk(path, path, kind, &mut out);
        } else if ext_ok(path, kind) {
            if has_room(&mut out) {
                read_one(path, name, &mut out);
            }
        } else {
            out.skipped.push(format!("{name} ({})", kind.names()));
        }
    }
    out
}

/// Größtes ZIP, das gelesen wird (Bytes).
const MAX_ZIP: u64 = 1024 * 1024 * 1024;

/// Ein ZIP ganz lesen. Andere Endungen und zu große Dateien nicht.
pub fn read_zip(path: &Path) -> Result<Vec<u8>, String> {
    let is_zip = path.extension().and_then(|e| e.to_str()).map(|e| e.eq_ignore_ascii_case("zip")).unwrap_or(false);
    if !is_zip {
        return Err("Das ist kein ZIP.".into());
    }
    let size = fs::metadata(path).map_err(|e| format!("Das ZIP ist nicht lesbar: {e}"))?.len();
    if size > MAX_ZIP {
        return Err("Das ZIP ist zu groß (über 1 GB).".into());
    }
    fs::read(path).map_err(|e| format!("Das ZIP ist nicht lesbar: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn filter_list() {
        assert!(dir_skipped(".obsidian"));
        assert!(dir_skipped(".trash"));
        assert!(dir_skipped("Kapitel_files"));
        assert!(!dir_skipped("Zauber"));
        assert!(file_wanted(Path::new("a/Feuerball.MD"), Kind::Rules));
        assert!(file_wanted(Path::new("Seite.html"), Kind::Rules));
        assert!(!file_wanted(Path::new("bild.png"), Kind::Rules));
        assert!(!file_wanted(Path::new(".hidden.md"), Kind::Rules));
        assert!(!file_wanted(Path::new("wesen.json"), Kind::Rules));
        assert!(file_wanted(Path::new("wesen.json"), Kind::Articles));
        assert!(!file_wanted(Path::new("seite.html"), Kind::Articles));
    }

    #[test]
    fn reads_folder_skips_noise_and_big_files() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        fs::create_dir_all(root.join("Zauber")).unwrap();
        fs::create_dir_all(root.join(".obsidian")).unwrap();
        fs::create_dir_all(root.join("Kapitel_files")).unwrap();
        fs::write(root.join("Zauber/Glimmer.md"), "\u{FEFF}# Glimmer").unwrap();
        fs::write(root.join(".obsidian/app.md"), "x").unwrap();
        fs::write(root.join("Kapitel_files/x.html"), "x").unwrap();
        fs::write(root.join("Kapitel.html"), "<h1>K</h1>").unwrap();
        fs::write(root.join("bild.png"), [0u8, 1, 2]).unwrap();
        fs::write(root.join("gross.txt"), vec![b'a'; (MAX_BYTES + 1) as usize]).unwrap();
        let out = read_paths(&[root.to_string_lossy().to_string()], Kind::Rules);
        let names: Vec<&str> = out.files.iter().map(|f| f.name.as_str()).collect();
        assert_eq!(names, vec!["Kapitel.html", "Zauber/Glimmer.md"]);
        assert_eq!(out.files[1].text, "# Glimmer");
        assert_eq!(out.skipped.len(), 1);
        assert!(out.skipped[0].contains("gross.txt"));
    }

    #[test]
    fn zip_only_by_extension() {
        let dir = tempfile::tempdir().unwrap();
        let zip = dir.path().join("Zeit.ZIP");
        fs::write(&zip, b"PK\x03\x04").unwrap();
        assert_eq!(read_zip(&zip).unwrap(), b"PK\x03\x04");
        let other = dir.path().join("geheim.txt");
        fs::write(&other, b"x").unwrap();
        assert!(read_zip(&other).is_err());
        assert!(read_zip(&dir.path().join("fehlt.zip")).is_err());
    }

    #[test]
    fn limit_reported_once() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        fs::create_dir_all(root.join("a/b/c")).unwrap();
        fs::write(root.join("a/b/c/x.md"), "x").unwrap();
        fs::write(root.join("a/y.md"), "y").unwrap();
        fs::write(root.join("z.md"), "z").unwrap();
        let mut out = TextFiles::default();
        for i in 0..MAX_FILES {
            out.files.push(TextFile { name: format!("{i}"), path: String::new(), text: String::new(), lossy: false });
        }
        walk(root, root, Kind::Rules, &mut out);
        walk(root, root, Kind::Rules, &mut out);
        assert_eq!(out.files.len(), MAX_FILES);
        assert_eq!(out.skipped.iter().filter(|s| s.starts_with("weitere Dateien")).count(), 1);
        // Auch einzeln gewählte Dateien (read_paths) prüfen die Grenze über has_room.
        assert!(!has_room(&mut out));
        assert_eq!(out.skipped.len(), 1);
    }
}

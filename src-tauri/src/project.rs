//! Ein ganzes Projekt als eine Datei (.weltwerk): Datenbank und alle Bilder in einem ZIP-Archiv.
//!
//! Exportieren verändert die offene Kampagne nie. Öffnen aus einer Datei schreibt nur in einen
//! neuen oder leeren Ordner und räumt bei einem Fehler alles wieder weg, was es geschrieben hat.

use crate::campaign::{is_plain_image_name, read_name, DB_FILE, IMAGE_DIR};
use crate::zip::{self, ZipWriter};
use std::collections::HashSet;
use std::fs::{self, File, OpenOptions};
use std::io::{BufReader, BufWriter};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};

pub const EXTENSION: &str = "weltwerk";
pub const TEXT_EXTENSION: &str = "md";

/// Ein noch nicht vorhandener Pfad im Temp-Ordner des Systems.
pub fn temp_path(tag: &str) -> PathBuf {
    static COUNTER: AtomicU32 = AtomicU32::new(0);
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let n = COUNTER.fetch_add(1, Ordering::Relaxed);
    std::env::temp_dir().join(format!("weltwerk-{tag}-{}-{nanos}-{n}", std::process::id()))
}

/// Zielname der Exportdatei: endet immer auf „.weltwerk“.
pub fn export_target(chosen: &Path) -> Result<PathBuf, String> {
    target_with(chosen, EXTENSION)
}

/// Zielname mit fester Endung. Wird die Endung erst angehängt, darf es die Datei noch nicht geben –
/// nie etwas überschreiben, das der Nutzer nicht bestätigt hat.
fn target_with(chosen: &Path, extension: &str) -> Result<PathBuf, String> {
    let ok = chosen
        .extension()
        .map(|e| e.to_string_lossy().eq_ignore_ascii_case(extension))
        .unwrap_or(false);
    if ok {
        return Ok(chosen.to_path_buf());
    }
    let mut s = chosen.as_os_str().to_os_string();
    s.push(format!(".{extension}"));
    let target = PathBuf::from(s);
    if target.exists() {
        return Err(format!("„{}“ gibt es schon. Bitte einen anderen Namen wählen.", file_name(&target)));
    }
    Ok(target)
}

fn file_name(p: &Path) -> String {
    p.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default()
}

/// „Als Text exportieren“: schreibt `text` in eine Markdown-Datei und gibt ihren Pfad zurück.
/// Erst in eine Zwischendatei, dann umbenennen: eine halb geschriebene Datei bleibt nie liegen.
pub fn write_text(chosen: &Path, text: &str) -> Result<PathBuf, String> {
    let target = target_with(chosen, TEXT_EXTENSION)?;
    let mut part = target.as_os_str().to_os_string();
    part.push(".teil");
    let part = PathBuf::from(part);
    let result = fs::write(&part, text)
        .map_err(|e| format!("Schreiben gescheitert: {e}"))
        .and_then(|_| fs::rename(&part, &target).map_err(|e| format!("Exportdatei lässt sich nicht ablegen: {e}")));
    if result.is_err() {
        let _ = fs::remove_file(&part);
    }
    result.map(|_| target)
}

/// Packt die Datenbank-Kopie `db` und alle Bilder aus `image_dir` nach `target`.
/// Erst in eine Zwischendatei, dann umbenennen: eine halb geschriebene Datei bleibt nie liegen.
pub fn pack(db: &Path, image_dir: &Path, target: &Path) -> Result<(), String> {
    if let (Ok(a), Some(Ok(b))) = (image_dir.canonicalize(), target.parent().map(|p| p.canonicalize())) {
        if a == b {
            return Err("Bitte die Exportdatei nicht in den Bilderordner des Projekts legen.".into());
        }
    }
    let mut images = list_images(image_dir)?;
    images.sort();

    let mut part = target.as_os_str().to_os_string();
    part.push(".teil");
    let part = PathBuf::from(part);
    let result = (|| {
        let file = File::create(&part).map_err(|e| format!("Exportdatei lässt sich nicht anlegen: {e}"))?;
        let mut w = ZipWriter::new(BufWriter::new(file));
        add_file(&mut w, DB_FILE, db)?;
        for name in &images {
            add_file(&mut w, &format!("{IMAGE_DIR}/{name}"), &image_dir.join(name))?;
        }
        let file = w
            .finish()?
            .into_inner()
            .map_err(|e| format!("Schreiben gescheitert: {}", e.error()))?;
        file.sync_all().map_err(|e| format!("Schreiben gescheitert: {e}"))?;
        drop(file);
        fs::rename(&part, target).map_err(|e| format!("Exportdatei lässt sich nicht ablegen: {e}"))
    })();
    if result.is_err() {
        let _ = fs::remove_file(&part);
    }
    result
}

/// Alle Bilder im Bilderordner. Fehlt der Ordner, gibt es eben keine Bilder; jeder andere
/// Lesefehler bricht ab – sonst entstünde still eine Kopie ohne Bilder.
fn list_images(image_dir: &Path) -> Result<Vec<String>, String> {
    let err = |e: std::io::Error| format!("Bilderordner lässt sich nicht lesen: {e}");
    let list = match fs::read_dir(image_dir) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        other => other.map_err(err)?,
    };
    let mut images = Vec::new();
    for entry in list {
        let entry = entry.map_err(err)?;
        let is_file = entry.file_type().map_err(err)?.is_file();
        let name = entry.file_name().to_string_lossy().to_string();
        if is_file && is_plain_image_name(&name) {
            images.push(name);
        }
    }
    Ok(images)
}

fn add_file<W:std::io::Write>(w: &mut ZipWriter<W>, name: &str, path: &Path) -> Result<(), String> {
    let read_err = |e: std::io::Error| format!("„{name}“ lässt sich nicht lesen: {e}");
    let (crc, size) = zip::crc_of(&mut BufReader::new(File::open(path).map_err(read_err)?)).map_err(read_err)?;
    let mut file = BufReader::new(File::open(path).map_err(read_err)?);
    w.add(name, size, crc, &mut file)
}

/// Welche Einträge des Archivs wohin gehören.
struct Plan {
    db: zip::Entry,
    images: Vec<(zip::Entry, String)>,
}

/// Nur die Projektdatei und einfache Bildnamen im Bilderordner – alles andere wird abgelehnt.
fn plan(entries: Vec<zip::Entry>) -> Result<Plan, String> {
    let mut db = None;
    let mut images = Vec::new();
    let mut seen = HashSet::new();
    let dir_prefix = format!("{IMAGE_DIR}/");
    for entry in entries {
        if entry.name == DB_FILE && db.is_none() {
            db = Some(entry);
            continue;
        }
        if entry.name == dir_prefix {
            continue;
        }
        let image = entry.name.strip_prefix(&dir_prefix).filter(|n| is_plain_image_name(n)).map(str::to_string);
        match image {
            // Groß/klein zählt auf Windows und macOS nicht – doppelte Namen gar nicht erst schreiben.
            Some(name) if seen.insert(name.to_ascii_lowercase()) => images.push((entry, name)),
            _ => {
                return Err(format!(
                    "Die Datei enthält etwas, das nicht in ein Weltwerk-Projekt gehört („{}“). Es wurde nichts entpackt.",
                    entry.name
                ))
            }
        }
    }
    let db = db.ok_or("In der Datei fehlt die Projektdatei. Ist das wirklich ein Weltwerk-Projekt?")?;
    Ok(Plan { db, images })
}

/// Ordnername aus dem Projektnamen: ohne Zeichen, die Windows oder macOS nicht mögen.
pub fn safe_folder_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .filter(|c| !c.is_control() && !"<>:\"/\\|?*".contains(*c))
        .collect();
    let trimmed = cleaned.trim().trim_end_matches(['.', ' ']).trim();
    if trimmed.is_empty() {
        "Projekt".to_string()
    } else {
        trimmed.chars().take(80).collect()
    }
}

fn is_empty_dir(dir: &Path) -> Result<bool, String> {
    fs::read_dir(dir)
        .map(|mut list| list.next().is_none())
        .map_err(|e| format!("Ordner lässt sich nicht lesen: {e}"))
}

/// Entpackt `archive` in `chosen` (neu oder leer) oder in einen neuen Unterordner mit dem
/// Projektnamen. Gibt den Ordner des Projekts zurück.
pub fn unpack(archive: &Path, chosen: &Path) -> Result<PathBuf, String> {
    let mut reader = BufReader::new(File::open(archive).map_err(|e| format!("Datei lässt sich nicht öffnen: {e}"))?);
    let plan = plan(zip::read_index(&mut reader)?)?;

    // Projektnamen aus einer vorläufigen Kopie lesen – das prüft zugleich, ob es eine Weltwerk-Datenbank ist.
    let probe = temp_path("name");
    let name = (|| {
        let mut out = File::create(&probe).map_err(|e| format!("Zwischendatei lässt sich nicht anlegen: {e}"))?;
        zip::extract(&mut reader, &plan.db, &mut out)?;
        drop(out);
        read_name(&probe)
    })();
    let _ = fs::remove_file(&probe);
    let name = name?.unwrap_or_else(|| archive.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default());

    let (target, created) = if !chosen.exists() {
        (chosen.to_path_buf(), true)
    } else if !chosen.is_dir() {
        return Err("Bitte einen Ordner wählen.".into());
    } else if is_empty_dir(chosen)? {
        (chosen.to_path_buf(), false)
    } else {
        let sub = chosen.join(safe_folder_name(&name));
        if sub.exists() {
            return Err(format!(
                "Im gewählten Ordner gibt es schon „{}“. Bitte einen leeren Ordner wählen – ein vorhandenes Projekt wird nie überschrieben.",
                file_name(&sub)
            ));
        }
        (sub, true)
    };

    let mut written: Vec<PathBuf> = Vec::new();
    let mut made_target = false;
    let mut made_image_dir = false;
    let result = (|| {
        if created {
            fs::create_dir(&target).map_err(|e| format!("Ordner lässt sich nicht anlegen: {e}"))?;
            made_target = true;
        }
        let image_dir = target.join(IMAGE_DIR);
        fs::create_dir(&image_dir).map_err(|e| format!("Bilderordner lässt sich nicht anlegen: {e}"))?;
        made_image_dir = true;
        let mut write = |entry: &zip::Entry, path: PathBuf| -> Result<(), String> {
            let mut out = OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&path)
                .map_err(|e| format!("„{}“ lässt sich nicht anlegen: {e}", entry.name))?;
            written.push(path);
            zip::extract(&mut reader, entry, &mut out)?;
            out.sync_all().map_err(|e| format!("Schreiben gescheitert: {e}"))
        };
        for (entry, name) in &plan.images {
            write(entry, image_dir.join(name))?;
        }
        // Die Projektdatei zuletzt: erst wenn sie da ist, gilt der Ordner als Projekt.
        write(&plan.db, target.join(DB_FILE))
    })();

    if let Err(e) = result {
        for path in written.iter().rev() {
            let _ = fs::remove_file(path);
        }
        if made_image_dir {
            let _ = fs::remove_dir(target.join(IMAGE_DIR));
        }
        if made_target {
            let _ = fs::remove_dir(&target);
        }
        return Err(e);
    }
    Ok(target)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::campaign::{Campaign, PageRow};
    use std::io::Cursor;

    /// Erfundene Kampagne mit einer Seite, einer Einstellung und zwei Bildern.
    fn sample(root: &Path) -> Campaign {
        let mut c = Campaign::create(&root.join("Probe"), "Nebelreich").unwrap();
        c.put_pages(&[PageRow { id: "p1".into(), data: "{\"id\":\"p1\",\"title\":\"Turm\"}".into() }]).unwrap();
        c.save_setting("world", "{\"tag\":3}").unwrap();
        c.save_image("a.png", b"PNG-Probe").unwrap();
        c.save_image("b-2.jpg", &vec![7u8; 100_000]).unwrap();
        c
    }

    fn export(c: &Campaign, target: &Path) {
        let tmp = temp_path("test-db");
        c.snapshot_db(&tmp).unwrap();
        pack(&tmp, &c.dir.join(IMAGE_DIR), target).unwrap();
        fs::remove_file(&tmp).unwrap();
    }

    fn zip_of(files: &[(&str, &[u8])]) -> Vec<u8> {
        let mut w = ZipWriter::new(Vec::new());
        for (name, data) in files {
            let (crc, size) = zip::crc_of(&mut &data[..]).unwrap();
            w.add(name, size, crc, &mut &data[..]).unwrap();
        }
        w.finish().unwrap()
    }

    fn listing(dir: &Path) -> Vec<String> {
        let mut v: Vec<String> = fs::read_dir(dir).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().to_string()).collect();
        v.sort();
        v
    }

    #[test]
    fn export_and_open_roundtrip() {
        let tmp = tempfile::tempdir().unwrap();
        let c = sample(tmp.path());
        let before = fs::read(c.dir.join(DB_FILE)).unwrap();
        let file = tmp.path().join("Nebelreich 2026-12-10.weltwerk");
        export(&c, &file);
        // Die offene Kampagne bleibt unverändert.
        assert_eq!(fs::read(c.dir.join(DB_FILE)).unwrap(), before);
        assert!(!tmp.path().join("Nebelreich 2026-12-10.weltwerk.teil").exists());

        let names: Vec<String> = zip::read_index(&mut File::open(&file).unwrap()).unwrap().into_iter().map(|e| e.name).collect();
        assert_eq!(names, ["kampagne.wayfarer", "bilder/a.png", "bilder/b-2.jpg"]);

        let new_dir = tmp.path().join("Neu");
        let opened = unpack(&file, &new_dir).unwrap();
        assert_eq!(opened, new_dir);
        let mut copy = Campaign::open(&opened).unwrap();
        assert_eq!(copy.name, "Nebelreich");
        assert_eq!(copy.load_pages().unwrap(), vec!["{\"id\":\"p1\",\"title\":\"Turm\"}".to_string()]);
        assert_eq!(copy.load_setting("world").unwrap().as_deref(), Some("{\"tag\":3}"));
        assert_eq!(fs::read(opened.join(IMAGE_DIR).join("a.png")).unwrap(), b"PNG-Probe");
        assert_eq!(fs::read(opened.join(IMAGE_DIR).join("b-2.jpg")).unwrap(), vec![7u8; 100_000]);
        copy.save_setting("world", "{}").unwrap();
    }

    #[test]
    fn open_into_empty_folder_and_subfolder() {
        let tmp = tempfile::tempdir().unwrap();
        let c = sample(tmp.path());
        let file = tmp.path().join("x.weltwerk");
        export(&c, &file);

        let empty = tmp.path().join("Leer");
        fs::create_dir(&empty).unwrap();
        assert_eq!(unpack(&file, &empty).unwrap(), empty);

        // Nicht leer: Unterordner mit dem Projektnamen.
        let full = tmp.path().join("Voll");
        fs::create_dir(&full).unwrap();
        fs::write(full.join("notiz.txt"), "bleibt").unwrap();
        assert_eq!(unpack(&file, &full).unwrap(), full.join("Nebelreich"));
        assert_eq!(fs::read_to_string(full.join("notiz.txt")).unwrap(), "bleibt");

        // Gibt es den Unterordner schon, wird abgelehnt und nichts angerührt.
        let err = unpack(&file, &full).unwrap_err();
        assert!(err.contains("gibt es schon"), "{err}");
        assert_eq!(listing(&full), ["Nebelreich", "notiz.txt"]);
    }

    #[test]
    fn rejects_bad_entries_without_writing() {
        let tmp = tempfile::tempdir().unwrap();
        let bad = [
            ("../boese.txt", &b"x"[..]),
            ("/etc/x", b"x"),
            ("C:/x", b"x"),
            ("bilder/../x.png", b"x"),
            ("bilder/sub/x.png", b"x"),
            ("bilder\\x.png", b"x"),
            ("bilder/.versteckt", b"x"),
            ("anderes.txt", b"x"),
        ];
        for (name, data) in bad {
            let file = tmp.path().join("b.weltwerk");
            fs::write(&file, zip_of(&[("kampagne.wayfarer", b"db"), (name, data)])).unwrap();
            let target = tmp.path().join("Ziel");
            let err = unpack(&file, &target).unwrap_err();
            assert!(err.contains("nicht in ein Weltwerk-Projekt"), "{name}: {err}");
            assert!(!target.exists(), "{name}");
        }
        // Doppelte Bilder (auch nur in Groß/klein verschieden) und doppelte Projektdatei.
        for files in [
            vec![("kampagne.wayfarer", &b"db"[..]), ("bilder/a.png", b"1"), ("bilder/A.png", b"2")],
            vec![("kampagne.wayfarer", &b"db"[..]), ("kampagne.wayfarer", b"db")],
        ] {
            let file = tmp.path().join("d.weltwerk");
            fs::write(&file, zip_of(&files)).unwrap();
            assert!(unpack(&file, &tmp.path().join("Ziel")).is_err());
        }
        // Ohne Projektdatei.
        let file = tmp.path().join("ohne.weltwerk");
        fs::write(&file, zip_of(&[("bilder/a.png", b"1")])).unwrap();
        assert!(unpack(&file, &tmp.path().join("Ziel")).unwrap_err().contains("fehlt die Projektdatei"));
        // Keine Datenbank.
        let file = tmp.path().join("falsch.weltwerk");
        fs::write(&file, zip_of(&[("kampagne.wayfarer", b"kein SQLite")])).unwrap();
        assert!(unpack(&file, &tmp.path().join("Ziel")).unwrap_err().contains("kein Weltwerk-Projekt"));
        assert!(!tmp.path().join("Ziel").exists());
    }

    #[test]
    fn removes_everything_when_unpacking_fails_halfway() {
        let tmp = tempfile::tempdir().unwrap();
        let c = sample(tmp.path());
        let file = tmp.path().join("x.weltwerk");
        export(&c, &file);
        // Ein Byte im zweiten Bild kippen: die Prüfsumme scheitert erst beim Entpacken.
        let mut bytes = fs::read(&file).unwrap();
        let entries = zip::read_index(&mut Cursor::new(&bytes)).unwrap();
        assert_eq!(entries[2].name, "bilder/b-2.jpg");
        let pos = bytes.windows(14).position(|w| w == b"bilder/b-2.jpg").unwrap() + 14 + 50;
        bytes[pos] ^= 0xFF;
        fs::write(&file, &bytes).unwrap();

        let target = tmp.path().join("Neu");
        assert!(unpack(&file, &target).unwrap_err().contains("beschädigt"));
        assert!(!target.exists());

        let empty = tmp.path().join("Leer");
        fs::create_dir(&empty).unwrap();
        assert!(unpack(&file, &empty).is_err());
        assert!(empty.exists() && listing(&empty).is_empty());
    }

    #[test]
    fn export_target_adds_extension_but_never_overwrites() {
        let tmp = tempfile::tempdir().unwrap();
        let p = tmp.path().join("Probe");
        assert_eq!(export_target(&p).unwrap(), tmp.path().join("Probe.weltwerk"));
        fs::write(tmp.path().join("Probe.weltwerk"), "alt").unwrap();
        assert!(export_target(&p).is_err());
        assert_eq!(export_target(&tmp.path().join("A.WELTWERK")).unwrap(), tmp.path().join("A.WELTWERK"));
        // Die Projektdatei selbst kann nie Ziel sein: sie endet nicht auf .weltwerk.
        let db = tmp.path().join(DB_FILE);
        assert_eq!(export_target(&db).unwrap(), tmp.path().join("kampagne.wayfarer.weltwerk"));
    }

    #[test]
    fn text_export_writes_markdown_only() {
        let tmp = tempfile::tempdir().unwrap();
        let target = write_text(&tmp.path().join("Probe"), "Über den Turm\n").unwrap();
        assert_eq!(target, tmp.path().join("Probe.md"));
        assert_eq!(fs::read_to_string(&target).unwrap(), "Über den Turm\n");
        // Ohne Endung gewählt und schon da: nie ungefragt überschreiben. Mit Endung hat der Dialog gefragt.
        assert!(write_text(&tmp.path().join("Probe"), "neu").is_err());
        write_text(&tmp.path().join("Probe.md"), "neu").unwrap();
        assert_eq!(fs::read_to_string(&target).unwrap(), "neu");
        // Die Projektdatei kann nie Ziel sein.
        assert_eq!(write_text(&tmp.path().join(DB_FILE), "x").unwrap(), tmp.path().join("kampagne.wayfarer.md"));
        assert_eq!(listing(tmp.path()), ["Probe.md", "kampagne.wayfarer.md"]);
    }

    #[test]
    fn export_refuses_image_folder() {
        let tmp = tempfile::tempdir().unwrap();
        let c = sample(tmp.path());
        let db = temp_path("test-db");
        c.snapshot_db(&db).unwrap();
        let err = pack(&db, &c.dir.join(IMAGE_DIR), &c.dir.join(IMAGE_DIR).join("x.weltwerk")).unwrap_err();
        fs::remove_file(&db).unwrap();
        assert!(err.contains("Bilderordner"));
        assert_eq!(listing(&c.dir.join(IMAGE_DIR)), ["a.png", "b-2.jpg"]);
    }

    #[test]
    fn export_stops_when_image_folder_cannot_be_read() {
        let tmp = tempfile::tempdir().unwrap();
        let c = sample(tmp.path());
        let db = temp_path("test-db");
        c.snapshot_db(&db).unwrap();
        // Ein „Bilderordner“, der eine Datei ist, lässt sich nicht auflisten.
        let not_a_dir = tmp.path().join("bilder-als-datei");
        fs::write(&not_a_dir, "x").unwrap();
        let target = tmp.path().join("x.weltwerk");
        let err = pack(&db, &not_a_dir, &target).unwrap_err();
        fs::remove_file(&db).unwrap();
        assert!(err.contains("Bilderordner lässt sich nicht lesen"), "{err}");
        assert!(!target.exists());
        assert!(!tmp.path().join("x.weltwerk.teil").exists());
    }

    #[test]
    fn export_without_image_folder_has_only_the_database() {
        let tmp = tempfile::tempdir().unwrap();
        let c = sample(tmp.path());
        let db = temp_path("test-db");
        c.snapshot_db(&db).unwrap();
        let target = tmp.path().join("x.weltwerk");
        pack(&db, &tmp.path().join("gibt-es-nicht"), &target).unwrap();
        fs::remove_file(&db).unwrap();
        let names: Vec<String> = zip::read_index(&mut File::open(&target).unwrap()).unwrap().into_iter().map(|e| e.name).collect();
        assert_eq!(names, ["kampagne.wayfarer"]);
    }

    #[test]
    fn folder_names_are_safe() {
        assert_eq!(safe_folder_name("Nebel: Reich?"), "Nebel Reich");
        assert_eq!(safe_folder_name(".."), "Projekt");
        assert_eq!(safe_folder_name("  "), "Projekt");
        assert_eq!(safe_folder_name("a/b\\c"), "abc");
        assert_eq!(safe_folder_name("Ende. "), "Ende");
    }
}

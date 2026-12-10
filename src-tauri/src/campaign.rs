//! Eine Kampagne ist ein Ordner mit einer Datenbank-Datei und einem Unterordner für Bilder.

use rusqlite::{params, Connection, OpenFlags, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

pub const DB_FILE: &str = "kampagne.wayfarer";
pub const IMAGE_DIR: &str = "bilder";
const SCHEMA_VERSION: i64 = 1;

#[derive(Serialize, Clone, Debug)]
pub struct CampaignInfo {
    pub dir: String,
    pub name: String,
}

#[derive(Deserialize, Debug)]
pub struct PageRow {
    pub id: String,
    pub data: String,
}

pub struct Campaign {
    pub dir: PathBuf,
    pub name: String,
    conn: Connection,
}

fn prepare(conn: &Connection) -> rusqlite::Result<()> {
    conn.execute_batch(
        "PRAGMA journal_mode = DELETE;
         PRAGMA synchronous = FULL;
         CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
         CREATE TABLE IF NOT EXISTS pages (
             id TEXT PRIMARY KEY,
             data TEXT NOT NULL,
             updated_at INTEGER NOT NULL DEFAULT (strftime('%s','now'))
         );",
    )
}

impl Campaign {
    pub fn create(dir: &Path, name: &str) -> Result<Campaign, String> {
        fs::create_dir_all(dir).map_err(|e| format!("Ordner lässt sich nicht anlegen: {e}"))?;
        let db = dir.join(DB_FILE);
        if db.exists() {
            return Campaign::open(dir);
        }
        let conn = Connection::open(&db).map_err(|e| format!("Datei lässt sich nicht anlegen: {e}"))?;
        prepare(&conn).map_err(|e| e.to_string())?;
        conn.execute(
            "INSERT OR REPLACE INTO meta (key, value) VALUES ('name', ?1), ('schema', ?2)",
            params![name, SCHEMA_VERSION.to_string()],
        )
        .map_err(|e| e.to_string())?;
        fs::create_dir_all(dir.join(IMAGE_DIR)).map_err(|e| e.to_string())?;
        Ok(Campaign { dir: dir.to_path_buf(), name: name.to_string(), conn })
    }

    pub fn open(dir: &Path) -> Result<Campaign, String> {
        let db = dir.join(DB_FILE);
        if !db.exists() {
            return Err("In diesem Ordner liegt keine Kampagne.".into());
        }
        let conn = Connection::open(&db).map_err(|e| format!("Kampagne lässt sich nicht öffnen: {e}"))?;
        prepare(&conn).map_err(|e| e.to_string())?;
        let name: Option<String> = conn
            .query_row("SELECT value FROM meta WHERE key = 'name'", [], |r| r.get(0))
            .optional()
            .map_err(|e| e.to_string())?;
        let fallback = dir.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
        fs::create_dir_all(dir.join(IMAGE_DIR)).map_err(|e| e.to_string())?;
        Ok(Campaign { dir: dir.to_path_buf(), name: name.unwrap_or(fallback), conn })
    }

    pub fn info(&self) -> CampaignInfo {
        CampaignInfo { dir: self.dir.to_string_lossy().to_string(), name: self.name.clone() }
    }

    pub fn load_pages(&self) -> Result<Vec<String>, String> {
        let mut stmt = self.conn.prepare("SELECT data FROM pages").map_err(|e| e.to_string())?;
        let rows = stmt.query_map([], |r| r.get::<_, String>(0)).map_err(|e| e.to_string())?;
        rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
    }

    pub fn put_pages(&mut self, rows: &[PageRow]) -> Result<(), String> {
        let tx = self.conn.transaction().map_err(|e| e.to_string())?;
        for row in rows {
            tx.execute(
                "INSERT INTO pages (id, data, updated_at) VALUES (?1, ?2, strftime('%s','now'))
                 ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at",
                params![row.id, row.data],
            )
            .map_err(|e| e.to_string())?;
        }
        tx.commit().map_err(|e| e.to_string())
    }

    pub fn delete_pages(&mut self, ids: &[String]) -> Result<(), String> {
        let tx = self.conn.transaction().map_err(|e| e.to_string())?;
        for id in ids {
            tx.execute("DELETE FROM pages WHERE id = ?1", params![id]).map_err(|e| e.to_string())?;
        }
        tx.commit().map_err(|e| e.to_string())
    }

    /// Weitere Daten der Kampagne (z. B. Kalender) als Text unter einem Schlüssel.
    pub fn load_setting(&self, key: &str) -> Result<Option<String>, String> {
        self.conn
            .query_row("SELECT value FROM meta WHERE key = ?1", params![format!("set:{key}")], |r| r.get(0))
            .optional()
            .map_err(|e| e.to_string())
    }

    pub fn save_setting(&mut self, key: &str, value: &str) -> Result<(), String> {
        self.conn
            .execute(
                "INSERT OR REPLACE INTO meta (key, value) VALUES (?1, ?2)",
                params![format!("set:{key}"), value],
            )
            .map(|_| ())
            .map_err(|e| e.to_string())
    }

    pub fn save_image(&self, file: &str, bytes: &[u8]) -> Result<(), String> {
        let path = self.image_path(file).ok_or("Ungültiger Bildname.")?;
        fs::write(path, bytes).map_err(|e| format!("Bild lässt sich nicht speichern: {e}"))
    }

    /// Nur einfache Dateinamen im Bilderordner, nie Pfade nach außen.
    pub fn image_path(&self, file: &str) -> Option<PathBuf> {
        is_plain_image_name(file).then(|| self.dir.join(IMAGE_DIR).join(file))
    }

    /// Schreibt eine stimmige Kopie der Datenbank nach `to` (die Datei darf noch nicht bestehen).
    /// Die offene Kampagne bleibt unverändert.
    pub fn snapshot_db(&self, to: &Path) -> Result<(), String> {
        self.conn
            .execute("VACUUM INTO ?1", params![to.to_string_lossy()])
            .map(|_| ())
            .map_err(|e| format!("Kopie der Projektdatei gescheitert: {e}"))
    }
}

/// Einfacher Bildname: nur Buchstaben, Ziffern, „-“, „_“ und „.“, nicht mit „.“ vorn.
pub fn is_plain_image_name(file: &str) -> bool {
    !file.is_empty()
        && file.len() < 200
        && file.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.')
        && !file.starts_with('.')
}

/// Liest nur den Namen aus einer Projektdatei, ohne sie zu verändern.
/// Fehler, wenn die Datei keine Weltwerk-Datenbank ist.
pub fn read_name(db: &Path) -> Result<Option<String>, String> {
    let not_ours = "Die Datei enthält kein Weltwerk-Projekt.";
    let conn = Connection::open_with_flags(db, OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(|_| not_ours.to_string())?;
    let name = conn
        .query_row("SELECT value FROM meta WHERE key = 'name'", [], |r| r.get::<_, String>(0))
        .optional()
        .map_err(|_| not_ours.to_string())?;
    conn.query_row("SELECT count(*) FROM pages", [], |r| r.get::<_, i64>(0)).map_err(|_| not_ours.to_string())?;
    Ok(name)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn create_put_load_delete() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().join("Probe");
        let mut c = Campaign::create(&dir, "Probe").unwrap();
        c.put_pages(&[PageRow { id: "a".into(), data: "{\"id\":\"a\"}".into() }]).unwrap();
        c.put_pages(&[PageRow { id: "a".into(), data: "{\"id\":\"a\",\"x\":1}".into() }]).unwrap();
        drop(c);
        let mut c = Campaign::open(&dir).unwrap();
        assert_eq!(c.name, "Probe");
        assert_eq!(c.load_pages().unwrap(), vec!["{\"id\":\"a\",\"x\":1}".to_string()]);
        c.delete_pages(&["a".into()]).unwrap();
        assert!(c.load_pages().unwrap().is_empty());
    }

    #[test]
    fn settings_roundtrip() {
        let dir = std::env::temp_dir().join(format!("wf2-set-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let mut c = Campaign::create(&dir, "Probe").unwrap();
        assert_eq!(c.load_setting("world").unwrap(), None);
        c.save_setting("world", "{\"a\":1}").unwrap();
        c.save_setting("world", "{\"a\":2}").unwrap();
        assert_eq!(c.load_setting("world").unwrap().as_deref(), Some("{\"a\":2}"));
        assert_eq!(c.info().name, "Probe");
        drop(c);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn rejects_bad_image_names() {
        let tmp = tempfile::tempdir().unwrap();
        let c = Campaign::create(tmp.path(), "Probe").unwrap();
        assert!(c.image_path("../x.png").is_none());
        assert!(c.image_path("a/b.png").is_none());
        assert!(c.image_path("abc-1.png").is_some());
    }

    #[test]
    fn open_without_db_fails() {
        let tmp = tempfile::tempdir().unwrap();
        assert!(Campaign::open(tmp.path()).is_err());
    }
}

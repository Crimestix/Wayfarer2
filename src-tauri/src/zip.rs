//! Kleiner ZIP-Schreiber und -Leser für Projektdateien (.weltwerk).
//!
//! Nur die Methode „stored“ (ohne Packen): Bilder sind schon gepackt, die Datenbank ist klein.
//! Kein ZIP64: jede Datei und das ganze Archiv müssen unter 4 GB bleiben.

use std::io::{self, Read, Seek, SeekFrom, Write};

const LOCAL_SIG: u32 = 0x0403_4b50;
const CENTRAL_SIG: u32 = 0x0201_4b50;
const END_SIG: u32 = 0x0605_4b50;
/// Dateinamen sind UTF-8.
const UTF8_FLAG: u16 = 1 << 11;
/// Feste Zeitangabe 1. 1. 1980 (DOS-Format); Weltwerk braucht keine Zeit im Archiv.
const DOS_DATE: u16 = (1 << 5) | 1;
const LIMIT: u64 = u32::MAX as u64;
const TOO_BIG: &str = "Das Projekt ist zu groß für eine Exportdatei (mehr als 4 GB).";
const BROKEN: &str = "Die Datei ist beschädigt oder keine Weltwerk-Projektdatei.";

const CRC_TABLE: [u32; 256] = crc_table();

const fn crc_table() -> [u32; 256] {
    let mut table = [0u32; 256];
    let mut i = 0;
    while i < 256 {
        let mut c = i as u32;
        let mut k = 0;
        while k < 8 {
            c = if c & 1 != 0 { 0xEDB8_8320 ^ (c >> 1) } else { c >> 1 };
            k += 1;
        }
        table[i] = c;
        i += 1;
    }
    table
}

/// Prüfsumme CRC-32 (wie in ZIP), stückweise berechenbar.
pub struct Crc32(u32);

impl Crc32 {
    pub fn new() -> Self {
        Crc32(0xFFFF_FFFF)
    }

    pub fn update(&mut self, data: &[u8]) {
        let mut c = self.0;
        for &b in data {
            c = CRC_TABLE[((c ^ b as u32) & 0xFF) as usize] ^ (c >> 8);
        }
        self.0 = c;
    }

    pub fn finish(&self) -> u32 {
        !self.0
    }
}

#[cfg(test)]
pub fn crc32(data: &[u8]) -> u32 {
    let mut c = Crc32::new();
    c.update(data);
    c.finish()
}

/// Liest alles aus `reader` und gibt Prüfsumme und Länge zurück.
pub fn crc_of(reader: &mut impl Read) -> io::Result<(u32, u64)> {
    let mut crc = Crc32::new();
    let mut buf = vec![0u8; 64 * 1024];
    let mut len = 0u64;
    loop {
        let n = reader.read(&mut buf)?;
        if n == 0 {
            return Ok((crc.finish(), len));
        }
        crc.update(&buf[..n]);
        len += n as u64;
    }
}

fn io_err(e: io::Error) -> String {
    format!("Schreiben gescheitert: {e}")
}

pub struct ZipWriter<W: Write> {
    out: W,
    pos: u64,
    central: Vec<u8>,
    count: usize,
}

impl<W: Write> ZipWriter<W> {
    pub fn new(out: W) -> Self {
        ZipWriter { out, pos: 0, central: Vec::new(), count: 0 }
    }

    /// Hängt einen Eintrag an. Größe und Prüfsumme müssen vorher bekannt sein;
    /// `data` muss genau `size` Bytes liefern.
    pub fn add(&mut self, name: &str, size: u64, crc: u32, data: &mut impl Read) -> Result<(), String> {
        let name_bytes = name.as_bytes();
        if self.pos + 30 + name_bytes.len() as u64 + size >= LIMIT || name_bytes.len() > 0xFFFF {
            return Err(TOO_BIG.into());
        }
        if self.count >= 0xFFFF {
            return Err("Das Projekt hat zu viele Bilder für eine Exportdatei.".into());
        }
        let offset = self.pos as u32;
        let mut head = Vec::with_capacity(30 + name_bytes.len());
        put32(&mut head, LOCAL_SIG);
        put16(&mut head, 20); // nötige Fassung 2.0
        put16(&mut head, UTF8_FLAG);
        put16(&mut head, 0); // Methode „stored“
        put16(&mut head, 0);
        put16(&mut head, DOS_DATE);
        put32(&mut head, crc);
        put32(&mut head, size as u32);
        put32(&mut head, size as u32);
        put16(&mut head, name_bytes.len() as u16);
        put16(&mut head, 0);
        head.extend_from_slice(name_bytes);
        self.out.write_all(&head).map_err(io_err)?;
        let copied = io::copy(&mut data.take(size), &mut self.out).map_err(io_err)?;
        if copied != size {
            return Err(format!("„{name}“ hat sich beim Schreiben verändert."));
        }
        self.pos += head.len() as u64 + size;

        let c = &mut self.central;
        put32(c, CENTRAL_SIG);
        put16(c, 20); // erstellt mit Fassung 2.0
        put16(c, 20);
        put16(c, UTF8_FLAG);
        put16(c, 0);
        put16(c, 0);
        put16(c, DOS_DATE);
        put32(c, crc);
        put32(c, size as u32);
        put32(c, size as u32);
        put16(c, name_bytes.len() as u16);
        put16(c, 0); // Zusatzfeld
        put16(c, 0); // Kommentar
        put16(c, 0); // Datenträger
        put16(c, 0); // interne Merkmale
        put32(c, 0); // externe Merkmale
        put32(c, offset);
        c.extend_from_slice(name_bytes);
        self.count += 1;
        Ok(())
    }

    /// Schreibt das Inhaltsverzeichnis und gibt das Ziel zurück.
    pub fn finish(mut self) -> Result<W, String> {
        if self.pos + self.central.len() as u64 + 22 >= LIMIT {
            return Err(TOO_BIG.into());
        }
        let mut end = Vec::with_capacity(22);
        put32(&mut end, END_SIG);
        put16(&mut end, 0);
        put16(&mut end, 0);
        put16(&mut end, self.count as u16);
        put16(&mut end, self.count as u16);
        put32(&mut end, self.central.len() as u32);
        put32(&mut end, self.pos as u32);
        put16(&mut end, 0);
        self.out.write_all(&self.central).map_err(io_err)?;
        self.out.write_all(&end).map_err(io_err)?;
        self.out.flush().map_err(io_err)?;
        Ok(self.out)
    }
}

/// Ein Eintrag aus dem Inhaltsverzeichnis eines Archivs.
#[derive(Debug, Clone)]
pub struct Entry {
    pub name: String,
    pub size: u64,
    crc: u32,
    header_offset: u64,
}

/// Liest das Inhaltsverzeichnis. Nur ungepackte, unverschlüsselte Einträge werden angenommen.
pub fn read_index<R: Read + Seek>(r: &mut R) -> Result<Vec<Entry>, String> {
    let len = r.seek(SeekFrom::End(0)).map_err(|_| BROKEN.to_string())?;
    let tail_len = len.min(22 + 0xFFFF);
    let mut tail = vec![0u8; tail_len as usize];
    r.seek(SeekFrom::Start(len - tail_len)).map_err(|_| BROKEN.to_string())?;
    r.read_exact(&mut tail).map_err(|_| BROKEN.to_string())?;
    let end_at = (0..tail.len().saturating_sub(21))
        .rev()
        .find(|&i| get32(&tail, i) == END_SIG)
        .ok_or(BROKEN)?;
    let count = get16(&tail, end_at + 10) as usize;
    let dir_size = get32(&tail, end_at + 12) as u64;
    let dir_offset = get32(&tail, end_at + 16) as u64;
    if dir_offset + dir_size > len {
        return Err(BROKEN.into());
    }
    let mut dir = vec![0u8; dir_size as usize];
    r.seek(SeekFrom::Start(dir_offset)).map_err(|_| BROKEN.to_string())?;
    r.read_exact(&mut dir).map_err(|_| BROKEN.to_string())?;

    let mut entries = Vec::with_capacity(count);
    let mut at = 0usize;
    for _ in 0..count {
        if at + 46 > dir.len() || get32(&dir, at) != CENTRAL_SIG {
            return Err(BROKEN.into());
        }
        let flags = get16(&dir, at + 8);
        let method = get16(&dir, at + 10);
        let crc = get32(&dir, at + 16);
        let packed = get32(&dir, at + 20) as u64;
        let size = get32(&dir, at + 24) as u64;
        let name_len = get16(&dir, at + 28) as usize;
        let extra_len = get16(&dir, at + 30) as usize;
        let comment_len = get16(&dir, at + 32) as usize;
        let header_offset = get32(&dir, at + 42) as u64;
        let name_end = at + 46 + name_len;
        if name_end > dir.len() {
            return Err(BROKEN.into());
        }
        let name = String::from_utf8(dir[at + 46..name_end].to_vec()).map_err(|_| BROKEN.to_string())?;
        if flags & 1 != 0 {
            return Err("Die Datei ist verschlüsselt. Das kann Weltwerk nicht öffnen.".into());
        }
        if method != 0 || packed != size {
            return Err(format!("„{name}“ ist gepackt gespeichert. Weltwerk öffnet nur eigene Projektdateien."));
        }
        entries.push(Entry { name, size, crc, header_offset });
        at = name_end + extra_len + comment_len;
    }
    Ok(entries)
}

/// Schreibt den Inhalt eines Eintrags nach `out` und prüft die Prüfsumme.
pub fn extract<R: Read + Seek, W: Write>(r: &mut R, entry: &Entry, out: &mut W) -> Result<(), String> {
    let mut head = [0u8; 30];
    r.seek(SeekFrom::Start(entry.header_offset)).map_err(|_| BROKEN.to_string())?;
    r.read_exact(&mut head).map_err(|_| BROKEN.to_string())?;
    if get32(&head, 0) != LOCAL_SIG {
        return Err(BROKEN.into());
    }
    let skip = get16(&head, 26) as i64 + get16(&head, 28) as i64;
    r.seek(SeekFrom::Current(skip)).map_err(|_| BROKEN.to_string())?;
    let mut crc = Crc32::new();
    let mut left = entry.size;
    let mut buf = vec![0u8; 64 * 1024];
    while left > 0 {
        let want = left.min(buf.len() as u64) as usize;
        r.read_exact(&mut buf[..want]).map_err(|_| BROKEN.to_string())?;
        crc.update(&buf[..want]);
        out.write_all(&buf[..want]).map_err(|e| format!("Entpacken gescheitert: {e}"))?;
        left -= want as u64;
    }
    if crc.finish() != entry.crc {
        return Err(format!("„{}“ ist beschädigt (Prüfsumme stimmt nicht).", entry.name));
    }
    Ok(())
}

fn put16(v: &mut Vec<u8>, x: u16) {
    v.extend_from_slice(&x.to_le_bytes());
}

fn put32(v: &mut Vec<u8>, x: u32) {
    v.extend_from_slice(&x.to_le_bytes());
}

fn get16(b: &[u8], at: usize) -> u16 {
    u16::from_le_bytes([b[at], b[at + 1]])
}

fn get32(b: &[u8], at: usize) -> u32 {
    u32::from_le_bytes([b[at], b[at + 1], b[at + 2], b[at + 3]])
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    fn build(files: &[(&str, &[u8])]) -> Vec<u8> {
        let mut w = ZipWriter::new(Vec::new());
        for (name, data) in files {
            w.add(name, data.len() as u64, crc32(data), &mut &data[..]).unwrap();
        }
        w.finish().unwrap()
    }

    #[test]
    fn crc_matches_known_value() {
        assert_eq!(crc32(b"123456789"), 0xCBF4_3926);
        assert_eq!(crc32(b""), 0);
        let mut c = Crc32::new();
        c.update(b"1234");
        c.update(b"56789");
        assert_eq!(c.finish(), 0xCBF4_3926);
    }

    #[test]
    fn roundtrip() {
        let big: Vec<u8> = (0..200_000u32).map(|i| (i * 7 % 251) as u8).collect();
        let bytes = build(&[("a.txt", b"Hallo Welt"), ("leer", b""), ("bilder/b.png", &big)]);
        let mut r = Cursor::new(bytes);
        let entries = read_index(&mut r).unwrap();
        let names: Vec<&str> = entries.iter().map(|e| e.name.as_str()).collect();
        assert_eq!(names, ["a.txt", "leer", "bilder/b.png"]);
        let mut out = Vec::new();
        extract(&mut r, &entries[2], &mut out).unwrap();
        assert_eq!(out, big);
        out.clear();
        extract(&mut r, &entries[0], &mut out).unwrap();
        assert_eq!(out, b"Hallo Welt");
        out.clear();
        extract(&mut r, &entries[1], &mut out).unwrap();
        assert!(out.is_empty());
    }

    #[test]
    fn empty_archive() {
        let bytes = build(&[]);
        assert_eq!(bytes.len(), 22);
        assert!(read_index(&mut Cursor::new(bytes)).unwrap().is_empty());
    }

    #[test]
    fn detects_damage() {
        let mut bytes = build(&[("a.txt", b"Hallo Welt")]);
        bytes[30 + 5] ^= 0xFF; // ein Byte im Inhalt kippen
        let mut r = Cursor::new(bytes);
        let entries = read_index(&mut r).unwrap();
        assert!(extract(&mut r, &entries[0], &mut Vec::new()).unwrap_err().contains("Prüfsumme"));
    }

    #[test]
    fn rejects_garbage_and_truncation() {
        assert!(read_index(&mut Cursor::new(b"kein Archiv".to_vec())).is_err());
        assert!(read_index(&mut Cursor::new(Vec::new())).is_err());
        let bytes = build(&[("a.txt", b"Hallo Welt")]);
        assert!(read_index(&mut Cursor::new(bytes[..bytes.len() - 5].to_vec())).is_err());
    }

    #[test]
    fn rejects_wrong_size_from_reader() {
        let mut w = ZipWriter::new(Vec::new());
        assert!(w.add("a", 10, 0, &mut &b"kurz"[..]).is_err());
    }

    /// Schreibt ein Probearchiv, um es mit anderen Programmen zu prüfen:
    /// `WELTWERK_ZIP_PROBE=<Pfad> cargo test zip::tests::write_probe -- --ignored`
    #[test]
    #[ignore]
    fn write_probe() {
        let path = std::env::var("WELTWERK_ZIP_PROBE").expect("WELTWERK_ZIP_PROBE fehlt");
        std::fs::write(path, build(&[("kampagne.wayfarer", b"Probe"), ("bilder/x.png", b"Bild")])).unwrap();
    }
}

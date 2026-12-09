// Unter Windows im fertigen Programm kein zusätzliches Konsolenfenster öffnen.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    wayfarer2_lib::run()
}

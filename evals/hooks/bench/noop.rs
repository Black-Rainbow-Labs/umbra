// A hook program that does nothing. It reads all of stdin, appends its process id to the file named
// by its first argument (when there is one) so the benchmark can count process starts, and exits 0.

use std::io::{Read, Write};

/**
 * Reads stdin to the end, records one start in the count file, and exits with code 0.
 */
fn main() {
    let mut input = Vec::new();
    let _ = std::io::stdin().read_to_end(&mut input);
    if let Some(path) = std::env::args().nth(1) {
        if let Ok(mut file) = std::fs::OpenOptions::new().create(true).append(true).open(path) {
            let _ = writeln!(file, "{}", std::process::id());
        }
    }
}

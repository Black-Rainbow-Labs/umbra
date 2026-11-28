//! Turns the bytes a command printed into text for the model.
//!
//! A program on Windows that writes to a pipe often uses the system's ANSI code page (1252 on an
//! English system) instead of UTF-8, so an accented letter arrives as one byte such as E9 that is
//! not valid UTF-8. A lossy UTF-8 decode turns every such letter into U+FFFD, and the model never
//! sees the text the program printed (task-2766, E56).

/// Decodes command output. Each line that is valid UTF-8 is kept as it is. With `code_page`, a
/// line that is not valid UTF-8 is decoded with the system's ANSI code page on Windows; elsewhere,
/// and without `code_page`, it is decoded as UTF-8 with U+FFFD in place of each invalid byte.
/// A line whose only problem is a character cut at its start or end, where the output was split,
/// is decoded as UTF-8 too.
/// @param bytes - the output bytes
/// @param code_page - the `environment.output_code_page` setting
pub fn decode_output(bytes: &[u8], code_page: bool) -> String {
    if let Ok(text) = std::str::from_utf8(bytes) {
        return text.to_string();
    }
    let mut text = String::with_capacity(bytes.len());
    for line in bytes.split_inclusive(|b| *b == b'\n') {
        match std::str::from_utf8(line) {
            Ok(valid) => text.push_str(valid),
            Err(_) if code_page && !is_cut_utf8(line) => text.push_str(&decode_code_page(line)),
            Err(_) => text.push_str(&String::from_utf8_lossy(line)),
        }
    }
    text
}

/// Returns true when a line is valid UTF-8 apart from up to three continuation bytes at its
/// start and one incomplete character at its end, which is how a split through a character looks.
/// @param line - the bytes of one line
fn is_cut_utf8(line: &[u8]) -> bool {
    let start = line.iter().take(3).take_while(|b| (**b & 0xC0) == 0x80).count();
    match std::str::from_utf8(&line[start..]) {
        Ok(_) => start > 0,
        Err(error) => error.error_len().is_none(),
    }
}

/// Decodes bytes with the system's ANSI code page.
/// @param bytes - the bytes of one line
#[cfg(windows)]
fn decode_code_page(bytes: &[u8]) -> String {
    use windows_sys::Win32::Globalization::{GetACP, MultiByteToWideChar};
    let Ok(length) = i32::try_from(bytes.len()) else { return String::from_utf8_lossy(bytes).into_owned() };
    // SAFETY: the input pointer and length describe `bytes`; the first call only measures, and the
    // second writes at most `wide.len()` code units into `wide`.
    unsafe {
        let page = GetACP();
        let needed = MultiByteToWideChar(page, 0, bytes.as_ptr(), length, std::ptr::null_mut(), 0);
        if needed <= 0 {
            return String::from_utf8_lossy(bytes).into_owned();
        }
        let mut wide = vec![0u16; needed as usize];
        let written = MultiByteToWideChar(page, 0, bytes.as_ptr(), length, wide.as_mut_ptr(), needed);
        if written <= 0 {
            return String::from_utf8_lossy(bytes).into_owned();
        }
        String::from_utf16_lossy(&wide[..written as usize])
    }
}

/// Decodes bytes as UTF-8 with U+FFFD for invalid bytes, on systems without an ANSI code page.
/// @param bytes - the bytes of one line
#[cfg(not(windows))]
fn decode_code_page(bytes: &[u8]) -> String {
    String::from_utf8_lossy(bytes).into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn valid_utf8_is_kept_with_or_without_the_code_page() {
        let text = "# Réglages\nport=9090\n";
        assert_eq!(decode_output(text.as_bytes(), true), text);
        assert_eq!(decode_output(text.as_bytes(), false), text);
    }

    #[test]
    fn without_the_code_page_an_ansi_letter_becomes_a_replacement_character() {
        assert_eq!(decode_output(&[0x23, 0x20, 0x52, 0xE9, 0x67, 0x6C], false), "# R\u{FFFD}gl");
    }

    #[cfg(windows)]
    #[test]
    fn with_the_code_page_an_ansi_line_and_a_utf8_line_both_read_right() {
        let mut bytes = vec![0x23, 0x20, 0x52, 0xE9, 0x67, 0x6C, b'\n'];
        bytes.extend_from_slice("# Réglages\n".as_bytes());
        assert_eq!(decode_output(&[0x23, 0x20, 0x52, 0xE9, 0x67, 0x6C], true), "# Régl");
        assert_eq!(decode_output(&bytes, true), "# Régl\n# Réglages\n");
    }

    #[test]
    fn a_character_cut_where_the_output_was_split_is_not_decoded_as_ansi() {
        let text = "Réglages";
        let bytes = text.as_bytes();
        assert_eq!(decode_output(&bytes[..2], true), "R\u{FFFD}");
        assert_eq!(decode_output(&bytes[2..], true), "\u{FFFD}glages");
    }
}

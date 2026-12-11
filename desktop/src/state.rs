// O que o app lembra entre uma abertura e outra, em %LOCALAPPDATA%\Harness\desktop: a posição
// e o tamanho da janela e a página aberta (o #... da URL, com o projeto, a tela e o card).
use std::{env, fs, path::PathBuf};

pub fn dir() -> PathBuf {
    let base = env::var_os("LOCALAPPDATA").map(PathBuf::from).unwrap_or_else(env::temp_dir);
    base.join("Harness").join("desktop")
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Placement {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub maximized: bool,
}

pub fn read_placement() -> Option<Placement> {
    parse_placement(&fs::read_to_string(dir().join("janela.txt")).ok()?)
}

pub fn write_placement(placement: Placement) {
    write(
        "janela.txt",
        &format!(
            "{} {} {} {} {}\n",
            placement.x, placement.y, placement.width, placement.height, placement.maximized as u8
        ),
    );
}

fn parse_placement(text: &str) -> Option<Placement> {
    let parts: Vec<&str> = text.split_whitespace().collect();
    if parts.len() != 5 {
        return None;
    }
    let placement = Placement {
        x: parts[0].parse().ok()?,
        y: parts[1].parse().ok()?,
        width: parts[2].parse().ok()?,
        height: parts[3].parse().ok()?,
        maximized: parts[4] == "1",
    };
    (placement.width >= 400 && placement.height >= 300).then_some(placement)
}

/// O `#...` da última página, ou vazio.
pub fn read_page() -> String {
    fs::read_to_string(dir().join("pagina.txt"))
        .map(|text| text.trim().to_string())
        .ok()
        .filter(|hash| hash.starts_with('#'))
        .unwrap_or_default()
}

/// Guarda só o `#...` de uma URL do quadro.
pub fn write_page(url: &str, base: &str) {
    if let Some(hash) = page_of(url, base) {
        write("pagina.txt", &format!("{hash}\n"));
    }
}

fn page_of(url: &str, base: &str) -> Option<String> {
    let rest = url.strip_prefix(base)?;
    let hash = &rest[rest.find('#')?..];
    (hash.len() > 1 && !hash.contains(char::is_whitespace)).then(|| hash.to_string())
}

fn write(name: &str, text: &str) {
    let dir = dir();
    if fs::create_dir_all(&dir).is_ok() {
        let _ = fs::write(dir.join(name), text);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn placement_round_trip_and_rejects_garbage() {
        let placement = parse_placement("10 -20 1280 860 1\n").unwrap();
        assert_eq!(
            placement,
            Placement {
                x: 10,
                y: -20,
                width: 1280,
                height: 860,
                maximized: true
            }
        );
        assert_eq!(parse_placement("10 20 30 40 0"), None, "pequena demais");
        assert_eq!(parse_placement("x 20 1280 860 0"), None);
        assert_eq!(parse_placement(""), None);
    }

    #[test]
    fn page_keeps_only_the_hash_of_the_board() {
        let base = "http://127.0.0.1:4316/";
        assert_eq!(
            page_of("http://127.0.0.1:4316/#p=2&view=quadro&card=13", base).as_deref(),
            Some("#p=2&view=quadro&card=13")
        );
        assert_eq!(page_of("http://127.0.0.1:4316/", base), None);
        assert_eq!(page_of("http://127.0.0.1:4316/#", base), None);
        assert_eq!(page_of("https://github.com/x#y", base), None);
        assert_eq!(page_of("about:blank", base), None);
    }
}

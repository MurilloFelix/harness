// Grava o ícone do quadro num .ico e o põe no executável, para a barra de tarefas e o
// Explorer mostrarem o mesmo desenho da janela.
#[path = "src/icon.rs"]
#[allow(dead_code)]
mod icon;

use std::{env, fs, path::PathBuf};

fn main() {
    println!("cargo:rerun-if-changed=src/icon.rs");
    println!("cargo:rerun-if-changed=build.rs");
    if env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("windows") {
        return;
    }
    let out = PathBuf::from(env::var("OUT_DIR").unwrap());
    let mut dir = ico::IconDir::new(ico::ResourceType::Icon);
    for size in [16, 20, 24, 32, 40, 48, 64, 256] {
        let image = ico::IconImage::from_rgba_data(size, size, icon::rgba(size));
        dir.add_entry(ico::IconDirEntry::encode(&image).unwrap());
    }
    let ico_path = out.join("harness.ico");
    dir.write(fs::File::create(&ico_path).unwrap()).unwrap();
    let rc = out.join("harness.rc");
    let escaped = ico_path.display().to_string().replace('\\', "\\\\");
    fs::write(&rc, format!("1 ICON \"{escaped}\"\n")).unwrap();
    embed_resource::compile(&rc, embed_resource::NONE).manifest_optional().unwrap();
}

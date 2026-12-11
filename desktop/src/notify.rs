// O aviso de card novo. O WebView2 não mostra o `Notification` da página, então um script
// injetado troca o `Notification` por um que manda o aviso para o app (window.ipc), e o app
// mostra o aviso nativo do Windows. O clique no aviso abre a janela e chama o `onclick` que a
// página deu (ir para o card).
use std::{fs, path::Path};
use windows::core::{w, HSTRING};
use windows::Data::Xml::Dom::XmlDocument;
use windows::Foundation::TypedEventHandler;
use windows::Win32::System::Registry::{
    RegCreateKeyExW, RegSetValueExW, HKEY, HKEY_CURRENT_USER, KEY_WRITE, REG_OPTION_NON_VOLATILE, REG_SZ,
};
use windows::UI::Notifications::{ToastNotification, ToastNotificationManager};

/// A identidade com que o Windows mostra o aviso (nome e ícone na Central de Notificações).
const APP_ID: &str = "Harness.Quadro";

/// O script que a página recebe antes de rodar o dela.
pub const SCRIPT: &str = r#"(() => {
  if (!window.ipc) return;
  const open = new Map();
  let next = 0;
  class HarnessNotification {
    constructor(title, options = {}) {
      this.id = ++next;
      this.onclick = null;
      open.set(this.id, this);
      if (open.size > 50) open.delete(open.keys().next().value);
      const clean = (text) => String(text ?? '').replace(/\n/g, ' ');
      window.ipc.postMessage(['notify', this.id, clean(title), clean(options.body)].join('\n'));
    }
    close() { open.delete(this.id); }
    static get permission() { return 'granted'; }
    static requestPermission() { return Promise.resolve('granted'); }
  }
  window.Notification = HarnessNotification;
  window.__harnessNotificationClick = (id) => {
    const notice = open.get(id);
    if (notice && typeof notice.onclick === 'function') notice.onclick();
  };
})();"#;

pub struct Notice {
    pub id: u64,
    pub title: String,
    pub body: String,
}

/// `notify\n<id>\n<título>\n<texto>`, o que o script manda.
pub fn parse(message: &str) -> Option<Notice> {
    let mut parts = message.splitn(4, '\n');
    if parts.next()? != "notify" {
        return None;
    }
    let id = parts.next()?.parse().ok()?;
    let title = parts.next()?.to_string();
    let body = parts.next().unwrap_or_default().to_string();
    Some(Notice { id, title, body })
}

/// Registra o nome e o ícone do aviso (HKCU, sem instalador). Chamado uma vez por abertura.
pub fn register(icon_file: &Path) {
    let _ = write_icon(icon_file);
    unsafe {
        let mut key = HKEY::default();
        let path = HSTRING::from(format!("Software\\Classes\\AppUserModelId\\{APP_ID}"));
        if RegCreateKeyExW(
            HKEY_CURRENT_USER,
            &path,
            None,
            None,
            REG_OPTION_NON_VOLATILE,
            KEY_WRITE,
            None,
            &mut key,
            None,
        )
        .is_err()
        {
            return;
        }
        set_string(key, w!("DisplayName"), "Quadro do Harness");
        set_string(key, w!("IconUri"), &icon_file.display().to_string());
    }
}

/// Mostra o aviso; `on_click` roda quando ele é clicado (numa thread do Windows).
pub fn show(notice: &Notice, on_click: impl Fn() + Send + 'static) -> windows::core::Result<ToastNotification> {
    let xml = format!(
        "<toast><visual><binding template=\"ToastGeneric\"><text>{}</text><text>{}</text></binding></visual></toast>",
        escape(&notice.title),
        escape(&notice.body)
    );
    let document = XmlDocument::new()?;
    document.LoadXml(&HSTRING::from(xml))?;
    let toast = ToastNotification::CreateToastNotification(&document)?;
    toast.Activated(&TypedEventHandler::new(move |_, _| {
        on_click();
        Ok(())
    }))?;
    ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(APP_ID))?.Show(&toast)?;
    Ok(toast)
}

fn write_icon(file: &Path) -> std::io::Result<()> {
    if file.exists() {
        return Ok(());
    }
    if let Some(dir) = file.parent() {
        fs::create_dir_all(dir)?;
    }
    let mut dir = ico::IconDir::new(ico::ResourceType::Icon);
    for size in [32, 64, 256] {
        let image = ico::IconImage::from_rgba_data(size, size, crate::icon::rgba(size));
        dir.add_entry(ico::IconDirEntry::encode(&image)?);
    }
    dir.write(fs::File::create(file)?)
}

unsafe fn set_string(key: HKEY, name: windows::core::PCWSTR, value: &str) {
    let wide: Vec<u16> = value.encode_utf16().chain(std::iter::once(0)).collect();
    let bytes = std::slice::from_raw_parts(wide.as_ptr() as *const u8, wide.len() * 2);
    let _ = RegSetValueExW(key, name, None, REG_SZ, Some(bytes));
}

fn escape(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_the_message_from_the_page() {
        let notice = parse("notify\n7\nCI-CD: teste\n#13 App builda").unwrap();
        assert_eq!(
            (notice.id, notice.title.as_str(), notice.body.as_str()),
            (7, "CI-CD: teste", "#13 App builda")
        );
        assert_eq!(parse("notify\n8\nSó título").map(|n| n.body), Some(String::new()));
        assert!(parse("outra\n1\nx\ny").is_none());
        assert!(parse("notify\nx\nt\nb").is_none());
    }

    #[test]
    fn escapes_the_toast_text() {
        assert_eq!(escape("<b>&\"x\""), "&lt;b&gt;&amp;&quot;x&quot;");
    }
}

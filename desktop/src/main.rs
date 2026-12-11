// O quadro do Harness numa janela própria, sem navegador: a mesma página do `harness web`,
// num WebView2 (o motor web do Windows), com ícone na bandeja. Fechar a janela só a esconde;
// "Sair", no menu da bandeja, encerra o app e o servidor.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod icon;
mod instance;
mod notify;
mod server;
mod state;

use server::{Server, Status};
use tao::dpi::{LogicalSize, PhysicalPosition, PhysicalSize};
use tao::event::{Event, WindowEvent};
use tao::event_loop::{ControlFlow, EventLoopBuilder};
use tao::window::{Icon, Window, WindowBuilder};
use tray_icon::menu::{Menu, MenuEvent, MenuItem, PredefinedMenuItem};
use tray_icon::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use windows::core::{HSTRING, PCWSTR};
use windows::Win32::UI::Shell::ShellExecuteW;
use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
use wry::{NewWindowResponse, WebContext, WebViewBuilder};

/// Uma porta fixa: a página guarda preferências (os avisos) por endereço.
const PORT: u16 = 4316;
const TITLE: &str = "Quadro do Harness";
const BACKGROUND: (u8, u8, u8, u8) = (0x11, 0x13, 0x16, 0xff);

enum UserEvent {
    Server(Status),
    Tray(TrayIconEvent),
    Menu(MenuEvent),
    Show,
    Title(String),
    External(String),
    Notify(notify::Notice),
    NotifyClick(u64),
}

fn main() {
    let signal = match instance::acquire() {
        instance::Instance::First(signal) => signal,
        instance::Instance::Other => return,
    };

    let event_loop = EventLoopBuilder::<UserEvent>::with_user_event().build();
    let proxy = event_loop.create_proxy();
    {
        let proxy = proxy.clone();
        instance::listen(signal, move || {
            let _ = proxy.send_event(UserEvent::Show);
        });
    }
    {
        let proxy = proxy.clone();
        TrayIconEvent::set_event_handler(Some(move |event| {
            let _ = proxy.send_event(UserEvent::Tray(event));
        }));
    }
    {
        let proxy = proxy.clone();
        MenuEvent::set_event_handler(Some(move |event| {
            let _ = proxy.send_event(UserEvent::Menu(event));
        }));
    }

    let window = WindowBuilder::new()
        .with_title(TITLE)
        .with_window_icon(Icon::from_rgba(icon::rgba(64), 64, 64).ok())
        .with_inner_size(LogicalSize::new(1280.0, 860.0))
        .with_min_inner_size(LogicalSize::new(640.0, 480.0))
        .with_visible(false)
        .build(&event_loop)
        .expect("janela");
    if let Some(placement) = state::read_placement() {
        window.set_outer_position(PhysicalPosition::new(placement.x, placement.y));
        window.set_inner_size(PhysicalSize::new(placement.width, placement.height));
        window.set_maximized(placement.maximized);
    }
    window.set_visible(true);
    notify::register(&state::dir().join("harness.ico"));

    let base = format!("http://127.0.0.1:{PORT}/");
    let mut context = WebContext::new(Some(state::dir().join("webview")));
    let webview = {
        let navigation = (proxy.clone(), base.clone());
        let popup = (proxy.clone(), base.clone());
        let title = proxy.clone();
        let ipc = proxy.clone();
        WebViewBuilder::new_with_web_context(&mut context)
            .with_background_color(BACKGROUND)
            .with_html(message_page("Abrindo o quadro…", None))
            .with_initialization_script(notify::SCRIPT)
            .with_ipc_handler(move |request| {
                if let Some(notice) = notify::parse(request.body()) {
                    let _ = ipc.send_event(UserEvent::Notify(notice));
                }
            })
            // Link para fora do quadro (o PR no GitHub) abre no navegador, não na janela.
            .with_navigation_handler(move |url| {
                let (proxy, base) = &navigation;
                if is_web(&url) && !url.starts_with(base.as_str()) {
                    let _ = proxy.send_event(UserEvent::External(url));
                    return false;
                }
                true
            })
            // Aba nova: a evidência do quadro abre numa janela do app; o resto, no navegador.
            .with_new_window_req_handler(move |url, _| {
                let (proxy, base) = &popup;
                if url.starts_with(base.as_str()) {
                    return NewWindowResponse::Allow;
                }
                if is_web(&url) {
                    let _ = proxy.send_event(UserEvent::External(url));
                }
                NewWindowResponse::Deny
            })
            .with_document_title_changed_handler(move |text| {
                let _ = title.send_event(UserEvent::Title(text));
            })
            .build(&window)
            .expect("WebView2")
    };

    let open = MenuItem::new("Abrir o quadro", true, None);
    let reload = MenuItem::new("Recarregar (reinicia o servidor)", true, None);
    let quit = MenuItem::new("Sair", true, None);
    let menu = Menu::new();
    let _ = menu.append_items(&[&open, &reload, &PredefinedMenuItem::separator(), &quit]);
    let tray = TrayIconBuilder::new()
        .with_menu(Box::new(menu))
        .with_menu_on_left_click(false)
        .with_tooltip(TITLE)
        .with_icon(tray_icon::Icon::from_rgba(icon::rgba(32), 32, 32).expect("ícone"))
        .build()
        .expect("bandeja");

    let start_server = {
        let proxy = proxy.clone();
        move || {
            let proxy = proxy.clone();
            server::start(PORT, move |status| {
                let _ = proxy.send_event(UserEvent::Server(status));
            })
        }
    };
    let mut server: Option<Server> = start_server();
    let mut loaded_once = false;
    // Os avisos ficam vivos até serem clicados ou saírem da fila; sem isso o clique se perde.
    let mut notices: std::collections::VecDeque<windows::UI::Notifications::ToastNotification> = Default::default();

    event_loop.run(move |event, _, control_flow| {
        *control_flow = ControlFlow::Wait;
        let _ = &tray; // vive enquanto o loop viver
        match event {
            Event::WindowEvent {
                event: WindowEvent::CloseRequested,
                ..
            } => {
                hide(&window, &webview, &base);
            }
            Event::UserEvent(UserEvent::Server(Status::Ready(url))) => {
                // Na primeira vez, volta para a última página; num reinício, para a que estava aberta.
                let page = if loaded_once {
                    current_page(&webview, &base)
                } else {
                    state::read_page()
                };
                loaded_once = true;
                let _ = webview.load_url(&format!("{url}{page}"));
            }
            Event::UserEvent(UserEvent::Server(Status::Failed(message))) => {
                let _ = webview.load_html(&message_page("O quadro não abriu.", Some(&message)));
            }
            Event::UserEvent(UserEvent::Tray(TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            })) => {
                if window.is_visible() && !window.is_minimized() {
                    hide(&window, &webview, &base);
                } else {
                    show(&window, &webview);
                }
            }
            Event::UserEvent(UserEvent::Show) => show(&window, &webview),
            Event::UserEvent(UserEvent::Menu(event)) => {
                if event.id == *open.id() {
                    show(&window, &webview);
                } else if event.id == *reload.id() {
                    remember(&window, &webview, &base);
                    if let Some(running) = server.take() {
                        running.stop();
                    }
                    let _ = webview.load_html(&message_page("Reiniciando o quadro…", None));
                    server = start_server();
                    show(&window, &webview);
                } else if event.id == *quit.id() {
                    remember(&window, &webview, &base);
                    if let Some(running) = server.take() {
                        running.stop();
                    }
                    *control_flow = ControlFlow::Exit;
                }
            }
            Event::UserEvent(UserEvent::Title(text)) => {
                // A página põe "(2) CI-CD · Quadro do Harness" quando há cards esperando você.
                let text = if text.trim().is_empty() || text.starts_with("http") {
                    TITLE.to_string()
                } else {
                    text
                };
                window.set_title(&text);
                let _ = tray_tooltip(&tray, &text);
            }
            Event::UserEvent(UserEvent::External(url)) => open_external(&url),
            Event::UserEvent(UserEvent::Notify(notice)) => {
                let proxy = proxy.clone();
                let id = notice.id;
                if let Ok(toast) = notify::show(&notice, move || {
                    let _ = proxy.send_event(UserEvent::NotifyClick(id));
                }) {
                    notices.push_back(toast);
                    if notices.len() > 20 {
                        notices.pop_front();
                    }
                }
            }
            Event::UserEvent(UserEvent::NotifyClick(id)) => {
                show(&window, &webview);
                let _ = webview.evaluate_script(&format!(
                    "window.__harnessNotificationClick && window.__harnessNotificationClick({id})"
                ));
            }
            _ => {}
        }
    });
}

fn show(window: &Window, webview: &wry::WebView) {
    window.set_visible(true);
    window.set_minimized(false);
    let _ = webview.set_visible(true);
    window.set_focus();
}

// Escondida, a página fica em segundo plano: é aí que ela manda o aviso de card novo.
fn hide(window: &Window, webview: &wry::WebView, base: &str) {
    remember(window, webview, base);
    window.set_visible(false);
    let _ = webview.set_visible(false);
}

fn remember(window: &Window, webview: &wry::WebView, base: &str) {
    if let Ok(url) = webview.url() {
        state::write_page(&url, base);
    }
    if !window.is_visible() || window.is_minimized() {
        return;
    }
    let maximized = window.is_maximized();
    if let Ok(position) = window.outer_position() {
        let size = window.inner_size();
        // Maximizada, guarda só o estado: a posição e o tamanho dela são os da tela.
        let previous = state::read_placement();
        let placement = match (maximized, previous) {
            (true, Some(previous)) => state::Placement {
                maximized: true,
                ..previous
            },
            _ => state::Placement {
                x: position.x,
                y: position.y,
                width: size.width,
                height: size.height,
                maximized,
            },
        };
        state::write_placement(placement);
    }
}

fn current_page(webview: &wry::WebView, base: &str) -> String {
    webview
        .url()
        .ok()
        .and_then(|url| url.strip_prefix(base).map(|rest| rest.to_string()))
        .and_then(|rest| rest.find('#').map(|i| rest[i..].to_string()))
        .unwrap_or_default()
}

fn tray_tooltip(tray: &tray_icon::TrayIcon, text: &str) -> Result<(), tray_icon::Error> {
    tray.set_tooltip(Some(text))
}

fn is_web(url: &str) -> bool {
    url.starts_with("http://") || url.starts_with("https://")
}

fn open_external(url: &str) {
    if !is_web(url) {
        return;
    }
    unsafe {
        ShellExecuteW(
            None,
            &HSTRING::from("open"),
            &HSTRING::from(url),
            PCWSTR::null(),
            PCWSTR::null(),
            SW_SHOWNORMAL,
        );
    }
}

/// A página enquanto o servidor sobe, ou com o erro dele.
fn message_page(title: &str, detail: Option<&str>) -> String {
    let detail = detail
        .map(|text| {
            format!(
                "<pre>{}</pre><p class=\"hint\">Corrija e use <b>Recarregar</b> no ícone da bandeja.</p>",
                escape(text)
            )
        })
        .unwrap_or_default();
    format!(
        "<!doctype html><meta charset=\"utf-8\"><style>\
         body{{margin:0;height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;\
         background:#111316;color:#c9d1d9;font:14px system-ui,sans-serif}}\
         h1{{font-size:16px;font-weight:600;margin:0 0 12px}}\
         pre{{max-width:80vw;max-height:50vh;overflow:auto;background:#191c20;border:1px solid #2b3038;border-radius:6px;padding:12px;white-space:pre-wrap}}\
         .hint{{color:#8b949e}}</style><h1>{}</h1>{}",
        escape(title),
        detail
    )
}

fn escape(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

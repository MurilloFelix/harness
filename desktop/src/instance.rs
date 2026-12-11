// Uma instância só. A segunda (o clique no ícone fixado na barra de tarefas com o app já
// aberto) acorda a primeira por um evento com nome e sai: a primeira mostra a janela.
use std::thread;
use windows::core::w;
use windows::Win32::Foundation::{GetLastError, ERROR_ALREADY_EXISTS, HANDLE};
use windows::Win32::System::Threading::{
    CreateEventW, CreateMutexW, OpenEventW, SetEvent, WaitForSingleObject, EVENT_MODIFY_STATE, INFINITE,
};
use windows::Win32::UI::WindowsAndMessaging::{AllowSetForegroundWindow, ASFW_ANY};

pub enum Instance {
    First(Signal),
    Other,
}

/// O evento que a segunda instância dispara. O handle vale pela vida do processo.
pub struct Signal(usize);

pub fn acquire() -> Instance {
    unsafe {
        let mutex = CreateMutexW(None, true, w!("Local\\HarnessBoard.Instancia"));
        if mutex.is_err() || GetLastError() == ERROR_ALREADY_EXISTS {
            if let Ok(event) = OpenEventW(EVENT_MODIFY_STATE, false, w!("Local\\HarnessBoard.Mostrar")) {
                let _ = AllowSetForegroundWindow(ASFW_ANY);
                let _ = SetEvent(event);
            }
            return Instance::Other;
        }
        match CreateEventW(None, false, false, w!("Local\\HarnessBoard.Mostrar")) {
            Ok(event) => Instance::First(Signal(event.0 as usize)),
            Err(_) => Instance::Other,
        }
    }
}

/// Chama `on_show` cada vez que outra instância pedir a janela.
pub fn listen(signal: Signal, on_show: impl Fn() + Send + 'static) {
    thread::spawn(move || loop {
        let event = HANDLE(signal.0 as *mut _);
        unsafe { WaitForSingleObject(event, INFINITE) };
        on_show();
    });
}

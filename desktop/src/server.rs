// O servidor do quadro é o `harness web` de sempre (Node), sem abrir o navegador. O app o
// sobe sem console, espera a linha com o endereço e o encerra ao sair. Ele e o que ele abrir
// (o `gh`) ficam num job do Windows que mata tudo quando o app fecha, mesmo se ele cair.
use std::io::{BufRead, BufReader, Read};
use std::os::windows::io::AsRawHandle;
use std::os::windows::process::CommandExt;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::{env, thread, time::Duration};
use windows::Win32::Foundation::{CloseHandle, HANDLE};
use windows::Win32::System::JobObjects::{
    AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation, SetInformationJobObject,
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const READY: &str = "Quadro do Harness em ";

pub enum Status {
    Ready(String),
    Failed(String),
}

pub struct Server {
    child: Child,
    job: HANDLE,
    stopping: Arc<AtomicBool>,
}

/// O `harness.js` a rodar: o de `HARNESS_CLI`, ou o deste repositório (onde o app foi compilado).
pub fn cli_path() -> PathBuf {
    env::var_os("HARNESS_CLI").map(PathBuf::from).unwrap_or_else(|| {
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("cli")
            .join("bin")
            .join("harness.js")
    })
}

pub fn start(port: u16, on_status: impl Fn(Status) + Send + Sync + 'static) -> Option<Server> {
    let cli = cli_path();
    if !cli.exists() {
        on_status(Status::Failed(format!(
            "Não achei o Harness em {}.\nDefina a variável HARNESS_CLI com o caminho do cli/bin/harness.js.",
            cli.display()
        )));
        return None;
    }
    let spawned = Command::new("node")
        .arg(&cli)
        .args(["web", "--no-open", "--all", "--port", &port.to_string()])
        .current_dir(env::var_os("USERPROFILE").map(PathBuf::from).unwrap_or_else(env::temp_dir))
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .creation_flags(CREATE_NO_WINDOW)
        .spawn();
    let mut child = match spawned {
        Ok(child) => child,
        Err(error) => {
            on_status(Status::Failed(format!(
                "Não consegui rodar o node ({error}).\nO Node 22 ou mais precisa estar no PATH."
            )));
            return None;
        }
    };
    let job = kill_on_close_job(&child);
    let stopping = Arc::new(AtomicBool::new(false));
    let errors = Arc::new(Mutex::new(String::new()));

    let mut stderr = child.stderr.take().unwrap();
    let collected = errors.clone();
    thread::spawn(move || {
        let mut text = String::new();
        let _ = stderr.read_to_string(&mut text);
        collected.lock().unwrap().push_str(&text);
    });

    let stdout = child.stdout.take().unwrap();
    let flag = stopping.clone();
    thread::spawn(move || {
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            if let Some(url) = ready_url(&line) {
                on_status(Status::Ready(url));
            }
        }
        // A saída fechou: o servidor parou. Se não fomos nós, mostra o porquê.
        thread::sleep(Duration::from_millis(300));
        if !flag.load(Ordering::SeqCst) {
            let text = errors.lock().unwrap().trim().to_string();
            on_status(Status::Failed(if text.is_empty() {
                "O quadro parou sem dizer por quê.".into()
            } else {
                text
            }));
        }
    });
    Some(Server { child, job, stopping })
}

impl Server {
    pub fn stop(mut self) {
        self.stopping.store(true, Ordering::SeqCst);
        let _ = self.child.kill();
        let _ = self.child.wait();
        if !self.job.is_invalid() {
            unsafe {
                let _ = CloseHandle(self.job);
            }
        }
    }
}

fn kill_on_close_job(child: &Child) -> HANDLE {
    unsafe {
        let Ok(job) = CreateJobObjectW(None, None) else {
            return HANDLE::default();
        };
        let mut info = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
        info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        let _ = SetInformationJobObject(
            job,
            JobObjectExtendedLimitInformation,
            &info as *const _ as *const _,
            std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
        );
        let _ = AssignProcessToJobObject(job, HANDLE(child.as_raw_handle()));
        job
    }
}

/// `Quadro do Harness em http://127.0.0.1:4316/ (6 projeto(s)). Ctrl+C para parar.` → a URL.
fn ready_url(line: &str) -> Option<String> {
    let rest = &line[line.find(READY)? + READY.len()..];
    let url = rest.split_whitespace().next()?;
    url.starts_with("http://127.0.0.1:").then(|| url.to_string())
}

#[cfg(test)]
mod tests {
    use super::ready_url;

    #[test]
    fn reads_the_address_from_the_ready_line() {
        assert_eq!(
            ready_url("Quadro do Harness em http://127.0.0.1:4316/ (6 projeto(s)). Ctrl+C para parar.").as_deref(),
            Some("http://127.0.0.1:4316/")
        );
        assert_eq!(ready_url("harness: não consegui abrir a porta 4316 (EADDRINUSE)"), None);
        assert_eq!(ready_url("Quadro do Harness em http://exemplo.com/"), None);
    }
}

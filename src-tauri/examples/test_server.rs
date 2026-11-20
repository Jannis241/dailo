//! Test-Server: das echte Dailo-Backend über HTTP – für UI-Tests, Screenshots
//! und die Browser-Vorschau (`npm run dev:web`). Nie Teil der App.
//!
//! ```text
//! cargo run --example test_server --features test-server -- --port 4188 --dir /tmp/dailo-test [--today 2026-11-18]
//! ```
//!
//! Endpunkte (POST, Antwort JSON, CORS offen – nur an 127.0.0.1 gebunden):
//! * `/invoke/<befehl>` – Body: Argumente als JSON, genau wie `invoke()` in der App
//! * `/__reset`         – frische, leere Datenbank
//! * `/__today`         – Body: `YYYY-MM-DD` (leer = echtes Datum)
//! * `/__exec`          – Body: SQL (Demo-Daten, besondere Testfälle)

use std::path::PathBuf;
use tauri::ipc::{CallbackFn, InvokeBody, InvokeResponseBody};
use tauri::test::{get_ipc_response, mock_builder, mock_context, noop_assets, INVOKE_KEY};
use tauri::webview::InvokeRequest;
use tauri::{Manager, WebviewWindowBuilder};

fn arg(name: &str) -> Option<String> {
    let args: Vec<String> = std::env::args().collect();
    args.iter().position(|a| a == name).and_then(|i| args.get(i + 1).cloned())
}

fn main() {
    let port: u16 = arg("--port").and_then(|p| p.parse().ok()).unwrap_or(4188);
    let dir = arg("--dir").map(PathBuf::from).unwrap_or_else(|| std::env::temp_dir().join("dailo-test-server"));
    if let Some(today) = arg("--today") {
        dailo_lib::testing::set_today(Some(today));
    }

    let app = mock_builder()
        .manage(dailo_lib::testing::app_state(dir.clone()))
        .invoke_handler(dailo_lib::invoke_handler())
        .build(mock_context(noop_assets()))
        .expect("Test-App konnte nicht gestartet werden");
    let webview = WebviewWindowBuilder::new(&app, "main", Default::default())
        .build()
        .expect("Test-Fenster konnte nicht angelegt werden");
    let state = app.state::<dailo_lib::testing::AppState>();

    let server = tiny_http::Server::http(("127.0.0.1", port)).expect("Port belegt?");
    println!("Dailo-Test-Server bereit auf http://127.0.0.1:{port} (Daten: {})", dir.display());

    for mut req in server.incoming_requests() {
        let cors = [
            tiny_http::Header::from_bytes("Access-Control-Allow-Origin", "*").unwrap(),
            tiny_http::Header::from_bytes("Access-Control-Allow-Headers", "*").unwrap(),
            tiny_http::Header::from_bytes("Content-Type", "application/json; charset=utf-8").unwrap(),
        ];
        let path = req.url().split('?').next().unwrap_or("").to_string();
        let mut body = String::new();
        let _ = req.as_reader().read_to_string(&mut body);
        let (status, out) = if req.method() == &tiny_http::Method::Options {
            (204, String::new())
        } else if let Some(cmd) = path.strip_prefix("/invoke/") {
            match serde_json::from_str::<serde_json::Value>(if body.trim().is_empty() { "{}" } else { &body }) {
                Err(e) => (400, serde_json::json!(format!("Ungültige Argumente: {e}")).to_string()),
                Ok(args) => {
                    let request = InvokeRequest {
                        cmd: cmd.to_string(),
                        callback: CallbackFn(0),
                        error: CallbackFn(1),
                        // wie in der App: die Oberfläche läuft lokal (tauri://localhost)
                        url: "tauri://localhost/".parse().unwrap(),
                        body: InvokeBody::Json(args),
                        headers: Default::default(),
                        invoke_key: INVOKE_KEY.to_string(),
                    };
                    match get_ipc_response(&webview, request) {
                        Ok(InvokeResponseBody::Json(json)) => (200, json),
                        Ok(InvokeResponseBody::Raw(bytes)) => (200, String::from_utf8_lossy(&bytes).into_owned()),
                        Err(err) => (400, err.to_string()),
                    }
                }
            }
        } else {
            let result = match path.as_str() {
                "/__reset" => dailo_lib::testing::reset(&state),
                "/__today" => {
                    let d = body.trim();
                    dailo_lib::testing::set_today(if d.is_empty() { None } else { Some(d.to_string()) });
                    Ok(())
                }
                "/__exec" => dailo_lib::testing::exec(&state, &body),
                _ => Err(format!("Unbekannter Endpunkt: {path}")),
            };
            match result {
                Ok(()) => (200, "null".to_string()),
                Err(e) => (400, serde_json::json!(e).to_string()),
            }
        };
        let mut response = tiny_http::Response::from_string(out).with_status_code(status);
        for h in cors {
            response.add_header(h);
        }
        let _ = req.respond(response);
    }
}

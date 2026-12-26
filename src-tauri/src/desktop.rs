use crate::{
    executor::{Command, Task, Ticket},
    policy::Proposal,
    storage::Engine,
    workspace::{Document, DocumentRef, Workspace},
};
use anyhow::{Context, Result};
use serde_json::Value;
use std::collections::HashSet;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, Manager, State};
#[derive(Clone)]
pub(crate) struct Host {
    engine: Arc<Mutex<Engine>>,
    stops: Arc<Mutex<HashSet<String>>>,
}
use crate::fault::Fault;
type Reply<T> = Result<T, Fault>;
pub(crate) async fn access<T: Send + 'static>(
    state: State<'_, Host>,
    epoch: Option<String>,
    op: impl FnOnce(&mut Engine) -> Result<T> + Send + 'static,
) -> Reply<T> {
    let mutex = state.engine.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mut engine = mutex.lock().map_err(|_| "存储服务已中断，请重启")?;
        if let Some(token) = epoch {
            engine.require_scope(&token).map_err(Fault::from)?
        }
        op(&mut engine).map_err(Fault::from)
    })
    .await
    .map_err(|_| "原生服务异常，请重启")?
}
#[tauri::command]
async fn current_workspace(state: State<'_, Host>) -> Reply<Workspace> {
    access(state, None, |e| Ok(e.workspace.clone())).await
}
#[tauri::command]
async fn workspace_list(state: State<'_, Host>) -> Reply<Vec<Workspace>> {
    access(state, None, |e| e.workspaces()).await
}
#[tauri::command]
async fn choose_folder(state: State<'_, Host>, epoch: String) -> Reply<Option<Workspace>> {
    let Some(dir) = rfd::AsyncFileDialog::new()
        .set_title("选择并授权 Nexus 读写此目录")
        .pick_folder()
        .await
    else {
        return Ok(None);
    };
    access(state, Some(epoch), move |e| {
        Ok(Some(e.authorize(dir.path())?))
    })
    .await
}
#[tauri::command]
async fn switch_workspace(state: State<'_, Host>, epoch: String, id: String) -> Reply<Workspace> {
    access(state, Some(epoch), move |e| e.select(&id)).await
}
#[tauri::command]
async fn revoke_workspace(state: State<'_, Host>, epoch: String, id: String) -> Reply<Workspace> {
    access(state, Some(epoch), move |e| e.revoke(&id)).await
}
#[tauri::command]
async fn reset_sample(state: State<'_, Host>, epoch: String) -> Reply<Workspace> {
    access(state, Some(epoch), |e| e.reset()).await
}
#[tauri::command]
async fn list_files(
    state: State<'_, Host>,
    epoch: String,
    folder: String,
) -> Reply<Vec<DocumentRef>> {
    access(state, Some(epoch), move |e| e.files().list(&folder)).await
}
#[tauri::command]
async fn read_text(
    state: State<'_, Host>,
    epoch: String,
    path: String,
    max_bytes: usize,
) -> Reply<Document> {
    access(state, Some(epoch), move |e| {
        e.files().read(&path, max_bytes)
    })
    .await
}
#[tauri::command]
async fn save_text(
    state: State<'_, Host>,
    epoch: String,
    path: String,
    text: String,
    version: String,
) -> Reply<Document> {
    access(state, Some(epoch), move |e| {
        e.files().save(&path, &text, &version)
    })
    .await
}
#[tauri::command]
async fn get_state(state: State<'_, Host>, epoch: String, key: String) -> Reply<Option<Value>> {
    access(state, Some(epoch), move |e| e.get(&key)).await
}
#[tauri::command]
async fn put_state(state: State<'_, Host>, epoch: String, key: String, value: Value) -> Reply<()> {
    access(state, Some(epoch), move |e| e.put(&key, value)).await
}
#[tauri::command]
async fn plan_changes(
    state: State<'_, Host>,
    epoch: String,
    proposal: Proposal,
    replace: Option<Ticket>,
) -> Reply<Task> {
    access(state, Some(epoch), move |e| e.plan(proposal, replace)).await
}
#[tauri::command]
async fn task_list(state: State<'_, Host>, epoch: String) -> Reply<Vec<Task>> {
    access(state, Some(epoch), move |e| e.tasks()).await
}
#[tauri::command]
async fn task_action(
    app: AppHandle,
    state: State<'_, Host>,
    epoch: String,
    key: Ticket,
    command: Command,
) -> Reply<Task> {
    let stops = state.stops.clone();
    access(state, Some(epoch), move |e| {
        let result = e.transition(
            &key,
            command,
            |t| {
                let _ = app.emit("task-update", t);
            },
            || stops.lock().map_or(true, |s| s.contains(&key.id)),
        );
        if let Ok(mut signals) = stops.lock() {
            signals.remove(&key.id);
        }
        result
    })
    .await
}
#[tauri::command]
fn stop_task(state: State<'_, Host>, id: String) -> Reply<()> {
    state.stops.lock().map_err(|_| "取消服务不可用")?.insert(id);
    Ok(())
}
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let path = app.path().app_data_dir().context("无法获取应用数据目录")?;
            let engine = Engine::open(&path)?;
            app.manage(crate::model_commands::Models::default());
            app.manage(Host {
                engine: Arc::new(Mutex::new(engine)),
                stops: Default::default(),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            crate::model_commands::model_stream,
            crate::model_commands::model_list,
            crate::model_commands::model_key,
            crate::model_commands::model_cancel,
            current_workspace,
            workspace_list,
            choose_folder,
            switch_workspace,
            revoke_workspace,
            reset_sample,
            list_files,
            read_text,
            save_text,
            get_state,
            put_state,
            plan_changes,
            task_list,
            task_action,
            stop_task
        ])
        .run(tauri::generate_context!())
        .expect("无法启动 Nexus OS")
}

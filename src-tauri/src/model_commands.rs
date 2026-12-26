use crate::desktop::Host;
use crate::fault::{Code, Fault};
use crate::providers::{Kind, Prompt, Provider, Secret, Service};
use crate::vault::Vault;
use std::{collections::HashMap, sync::Mutex};
use tauri::{ipc::Channel, State};
use tokio_util::sync::CancellationToken;
type Reply<T> = Result<T, Fault>;
#[derive(Default)]
pub struct Models {
    vault: std::sync::Arc<Vault>,
    active: Mutex<HashMap<String, CancellationToken>>,
}
#[tauri::command]
pub async fn model_key(
    host: State<'_, Host>,
    models: State<'_, Models>,
    epoch: String,
    service: Service,
    key: Option<String>,
    remember: bool,
) -> Reply<bool> {
    let key = key.map(Secret::new);
    let vault = models.vault.clone();
    crate::desktop::access(host, Some(epoch.clone()), move |_| {
        anyhow::ensure!(service.kind == Kind::Cloud, "只支持云端凭据");
        if let Some(key) = key {
            vault.set(&service, &epoch, key, remember)
        } else {
            vault.forget(&service, &epoch)?;
            Ok(false)
        }
    })
    .await
}
async fn connect(
    host: State<'_, Host>,
    models: &Models,
    epoch: String,
    service: Service,
    remember: bool,
) -> Reply<Provider> {
    let vault = models.vault.clone();
    crate::desktop::access(host, Some(epoch.clone()), move |_| {
        let key = if service.kind == Kind::Cloud {
            vault.get(&service, &epoch, remember)?
        } else {
            None
        };
        Provider::new(service, key)
    })
    .await
}
#[tauri::command]
pub async fn model_list(
    host: State<'_, Host>,
    models: State<'_, Models>,
    epoch: String,
    service: Service,
    remember: bool,
) -> Reply<Vec<String>> {
    connect(host, &models, epoch, service, remember)
        .await?
        .models()
        .await
        .map_err(|e| Fault::new(Code::Provider, e.to_string()))
}
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ModelRequest {
    service: Service,
    remember: bool,
    request_id: String,
    prompt: Prompt,
}
#[tauri::command]
pub async fn model_stream(
    host: State<'_, Host>,
    models: State<'_, Models>,
    epoch: String,
    request: ModelRequest,
    channel: Channel<String>,
) -> Reply<()> {
    let ModelRequest {
        service,
        remember,
        request_id,
        prompt,
    } = request;
    let token = CancellationToken::new();
    {
        let mut active = models.active.lock().map_err(|_| "模型服务不可用")?;
        if active.len() >= 3 || active.contains_key(&request_id) {
            return Err("已达到并发请求上限".into());
        }
        active.insert(request_id.clone(), token.clone());
    }
    let result = async {
        let provider = connect(host, &models, epoch, service, remember).await?;
        provider
            .stream(prompt, token, |s| {
                channel
                    .send(s)
                    .map_err(|_| anyhow::anyhow!("窗口连接已关闭"))
            })
            .await
            .map_err(|e| Fault::new(Code::Provider, e.to_string()))
    }
    .await;
    if let Ok(mut active) = models.active.lock() {
        active.remove(&request_id);
    }
    result
}
#[tauri::command]
pub fn model_cancel(models: State<'_, Models>, request_id: String) {
    if let Ok(active) = models.active.lock() {
        if let Some(token) = active.get(&request_id) {
            token.cancel()
        }
    }
}

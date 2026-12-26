use crate::providers::{Secret, Service};
use anyhow::{ensure, Result};
use sha2::{Digest, Sha256};
use std::{collections::HashMap, sync::Mutex};

#[derive(Default)]
pub struct Vault(Mutex<HashMap<String, Secret>>);
fn account(service: &Service, workspace: &str) -> Result<String> {
    let endpoint = service.validate()?;
    Ok(format!(
        "{:x}",
        Sha256::digest(format!(
            "{}|{}",
            workspace,
            endpoint.as_str().trim_end_matches('/')
        ))
    ))
}
fn entry(name: &str) -> keyring::Result<keyring::Entry> {
    keyring::Entry::new("studio.nexus.desktop", name)
}
impl Vault {
    pub fn set(
        &self,
        service: &Service,
        workspace: &str,
        key: Secret,
        remember: bool,
    ) -> Result<bool> {
        let name = account(service, workspace)?;
        ensure!(
            !key.trim().is_empty() && key.len() <= 4096 && !key.chars().any(char::is_control),
            "凭据格式无效"
        );
        let saved = remember && entry(&name).and_then(|e| e.set_password(&key)).is_ok();
        self.0
            .lock()
            .map_err(|_| anyhow::anyhow!("凭据服务不可用"))?
            .insert(name, key);
        Ok(saved)
    }
    pub fn get(
        &self,
        service: &Service,
        workspace: &str,
        remember: bool,
    ) -> Result<Option<Secret>> {
        let name = account(service, workspace)?;
        if let Some(key) = self
            .0
            .lock()
            .map_err(|_| anyhow::anyhow!("凭据服务不可用"))?
            .get(&name)
        {
            return Ok(Some(key.clone()));
        }
        if remember {
            return Ok(entry(&name)
                .and_then(|e| e.get_password())
                .ok()
                .map(Secret::new));
        }
        Ok(None)
    }
    pub fn forget(&self, service: &Service, workspace: &str) -> Result<()> {
        let name = account(service, workspace)?;
        self.0
            .lock()
            .map_err(|_| anyhow::anyhow!("凭据服务不可用"))?
            .remove(&name);
        match entry(&name).and_then(|e| e.delete_credential()) {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            _ => Err(anyhow::anyhow!(
                "进程凭据已清除，系统凭据存储不可用，请检查系统钥匙串"
            )),
        }
    }
}

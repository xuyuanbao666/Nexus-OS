//! Opt-in Linux integration test. Everything runs on a private bus under a
//! temporary HOME. The two child processes never see the user's session.
#![cfg(all(feature = "desktop", target_os = "linux"))]

use anyhow::{ensure, Result};
use nexus_os::providers::{self, Kind, Secret, Service};
use std::{env, process::Command};
use tempfile::tempdir;
use uuid::Uuid;

// Keep Vault private in the public library while exercising the desktop code.
#[path = "../src/vault.rs"]
mod vault;
use vault::Vault;

fn check_backend(available: bool) -> Result<()> {
    let work = Uuid::new_v4().to_string();
    let key = Secret::new(Uuid::new_v4().to_string());
    let service = Service {
        kind: Kind::Cloud,
        endpoint: "https://one.invalid/v1".into(),
        model: "fixture".into(),
        timeout: 10,
    };
    let different = Service {
        endpoint: "https://two.invalid/v1".into(),
        ..service.clone()
    };
    let store = Vault::default();
    ensure!(store.set(&service, &work, key.clone(), true)? == available);
    ensure!(store.get(&service, &work, false)?.as_ref() == Some(&key));
    ensure!(store.get(&service, "other", true)?.is_none());
    ensure!(store.get(&different, &work, true)?.is_none());
    drop(store);

    let fresh = Vault::default();
    ensure!(fresh.get(&service, &work, false)?.is_none());
    if available {
        let same = Service {
            endpoint: "https://one.invalid/v1/".into(),
            ..service.clone()
        };
        ensure!(fresh.get(&same, &work, true)?.as_ref() == Some(&key));
        fresh.forget(&service, &work)?;
        ensure!(Vault::default().get(&service, &work, true)?.is_none());
        ensure!(!fresh.set(&service, &work, key.clone(), false)?);
        ensure!(fresh.get(&service, &work, false)?.as_ref() == Some(&key));
        ensure!(Vault::default().get(&service, &work, true)?.is_none());
    } else {
        ensure!(fresh.get(&service, &work, true)?.is_none());
    }
    Ok(())
}

#[test]
#[ignore = "requires dbus-run-session, gdbus and gnome-keyring-daemon on Linux"]
fn t09_private_secret_service() -> Result<()> {
    if let Ok(backend) = env::var("NEXUS_ISOLATED_VAULT_CASE") {
        let root = std::path::PathBuf::from(env::var_os("HOME").unwrap());
        ensure!(root.join("nexus-isolated-bus").is_file());
        ensure!(env::var_os("DBUS_SESSION_BUS_ADDRESS").is_some());
        return check_backend(backend == "keyring");
    }
    let dir = tempdir()?;
    let home = dir.path();
    std::fs::write(home.join("nexus-isolated-bus"), [])?;
    let mut cmd = Command::new("dbus-run-session");
    cmd.env_clear()
        .env("PATH", env::var_os("PATH").unwrap_or_default())
        .env("HOME", home)
        .env("XDG_DATA_HOME", home.join("data"))
        .env("XDG_CONFIG_HOME", home.join("config"))
        .env("XDG_CACHE_HOME", home.join("cache"))
        .env("XDG_RUNTIME_DIR", home)
        .env("LANG", "C.UTF-8");
    if let Some(paths) = env::var_os("LD_LIBRARY_PATH") {
        cmd.env("LD_LIBRARY_PATH", paths);
    }
    let status = cmd
        .args([
            "--",
            "bash",
            "-ec",
            r#"
            DBUS_SESSION_BUS_ADDRESS="unix:path=$HOME/absent" NEXUS_ISOLATED_VAULT_CASE=missing \
                "$1" --ignored --exact t09_private_secret_service
            head -c 36 /proc/sys/kernel/random/uuid |
                gnome-keyring-daemon --unlock --foreground --components=secrets &
            daemon=$!
            finish() { kill "$daemon" 2>/dev/null || true; wait "$daemon" || true; }
            trap finish EXIT
            gdbus wait --session --timeout 10 org.freedesktop.secrets
            NEXUS_ISOLATED_VAULT_CASE=keyring "$1" --ignored --exact t09_private_secret_service
        "#,
            "vault-test",
        ])
        .arg(env::current_exe()?)
        .status()?;
    ensure!(status.success(), "isolated credential tests failed");
    Ok(())
}

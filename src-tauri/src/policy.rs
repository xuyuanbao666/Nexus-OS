use anyhow::{bail, ensure, Result};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

pub const MAX_BYTES: usize = 2 * 1024 * 1024;
pub const MAX_ITEMS: usize = 2000;
pub fn parent(path: &str) -> &str {
    path.rsplit_once('/').map(|(p, _)| p).unwrap_or("")
}
pub fn validate_path(path: &str) -> Result<()> {
    ensure!(
        !path.is_empty() && path.chars().count() <= 1024,
        "工作区路径长度无效"
    );
    for part in path.split('/') {
        let stem = part
            .split('.')
            .next()
            .unwrap_or_default()
            .to_ascii_uppercase();
        let reserved = matches!(
            stem.as_str(),
            "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
        ) || (stem.chars().count() == 4
            && (stem.starts_with("COM") || stem.starts_with("LPT"))
            && stem.ends_with([
                '0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '¹', '²', '³',
            ]));
        if part.is_empty()
            || part.len() > 240
            || part.trim() != part
            || part.ends_with('.')
            || reserved
            || part
                .chars()
                .any(|c| c.is_control() || r#"\:*?"<>|"#.contains(c))
        {
            bail!("无效的工作区路径：{path}")
        }
    }
    Ok(())
}

#[derive(Serialize, Deserialize, Debug, Clone)]
#[serde(tag = "kind", rename_all = "lowercase", deny_unknown_fields)]
pub enum Operation {
    Move {
        source: String,
        target: String,
        version: String,
    },
    Create {
        target: String,
        text: String,
    },
    Mkdir {
        target: String,
    },
}
impl Operation {
    pub fn target(&self) -> &str {
        match self {
            Self::Move { target, .. } | Self::Create { target, .. } | Self::Mkdir { target } => {
                target
            }
        }
    }
}
#[derive(Serialize, Deserialize, Debug, Clone)]
#[serde(deny_unknown_fields)]
pub struct Guard {
    pub path: String,
    pub version: String,
}
#[derive(Serialize, Deserialize, Debug, Clone)]
#[serde(deny_unknown_fields)]
pub struct Role {
    pub role: String,
    pub summary: String,
    pub status: String,
}
#[derive(Serialize, Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Proposal {
    pub schema_version: u8,
    pub goal: String,
    pub category: String,
    pub steps: Vec<Operation>,
    pub guards: Vec<Guard>,
    pub skipped: Vec<String>,
    pub roles: Vec<Role>,
}
impl Proposal {
    pub fn validate(&self) -> Result<()> {
        ensure!(
            self.schema_version == 1
                && matches!(
                    self.category.as_str(),
                    "files" | "archive" | "index" | "quiz" | "workflow" | "code"
                ),
            "不支持此计划"
        );
        ensure!(
            !self.goal.is_empty() && self.goal.chars().count() <= 4096,
            "目标无效"
        );
        ensure!(
            (1..=50).contains(&self.steps.len()) && self.guards.len() <= 50,
            "最多 50 个变更，请缩小范围"
        );
        ensure!(
            self.skipped.len() <= MAX_ITEMS && self.roles.len() <= 16,
            "计划超限"
        );
        for role in &self.roles {
            ensure!(
                matches!(
                    role.status.as_str(),
                    "done" | "running" | "failed" | "cancelled" | "pending"
                ) && !role.role.is_empty()
                    && role.role.len() <= 256
                    && !role.summary.is_empty()
                    && role.summary.len() <= 8192,
                "角色摘要无效"
            );
        }
        for guard in &self.guards {
            validate_path(&guard.path)?;
            ensure!(!guard.version.is_empty(), "缺失文件版本")
        }
        for path in &self.skipped {
            validate_path(path)?
        }
        let mut paths = HashSet::new();
        let mut sources = Vec::new();
        let mut size = 0;
        for step in &self.steps {
            let name = step.target();
            validate_path(name)?;
            ensure!(paths.insert(name.to_lowercase()), "重复的目标：{name}");
            match step {
                Operation::Move {
                    source, version, ..
                } => {
                    validate_path(source)?;
                    ensure!(
                        !version.is_empty() && paths.insert(source.to_lowercase()),
                        "移动路径重复或版本缺失：{source}"
                    );
                    sources.push(source.to_lowercase() + "/");
                }
                Operation::Create { text, .. } => size += text.len(),
                _ => {}
            }
        }
        ensure!(size <= MAX_BYTES, "单次写入不能超过 2 MiB");
        for p in paths {
            ensure!(
                !sources.iter().any(|s| p.starts_with(s)),
                "不能同时操作移动目录及其子项"
            )
        }
        Ok(())
    }
}

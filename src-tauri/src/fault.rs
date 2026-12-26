//! Stable identifiers for errors that have a specific recovery action in the UI.
use serde::{Deserialize, Serialize};
use std::fmt;

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum Code {
    Occupied,
    Changed,
    Scope,
    StaleTicket,
    UndoConflict,
    Interrupted,
    Cancelled,
    Provider,
    Io,
}

#[derive(Clone, Debug, Serialize)]
pub struct Fault {
    pub code: Code,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
}
impl Fault {
    pub fn new(code: Code, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            path: None,
        }
    }
    pub fn file(code: Code, path: &str, message: impl Into<String>) -> Self {
        Self {
            path: Some(path.to_owned()),
            ..Self::new(code, message)
        }
    }
}
impl fmt::Display for Fault {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.message)
    }
}
impl std::error::Error for Fault {}
impl From<anyhow::Error> for Fault {
    fn from(value: anyhow::Error) -> Self {
        value
            .downcast_ref::<Self>()
            .cloned()
            .unwrap_or_else(|| Self::new(Code::Io, value.to_string()))
    }
}
impl From<&str> for Fault {
    fn from(value: &str) -> Self {
        Self::new(Code::Io, value)
    }
}

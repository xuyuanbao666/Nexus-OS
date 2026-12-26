use crate::fault::{Code, Fault};
use crate::{
    executor::{Status, Task},
    workspace::{Root, Workspace},
};
use anyhow::{ensure, Context, Result};
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::Value;
use std::{
    fs,
    path::{Path, PathBuf},
};
use uuid::Uuid;
pub fn uid() -> String {
    Uuid::new_v4().to_string()
}

pub struct Engine {
    _instance: fs::File,
    pub(crate) db: Connection,
    data: PathBuf,
    pub(crate) root: Root,
    pub workspace: Workspace,
}
fn workspace(db: &Connection, id: &str) -> Result<Workspace> {
    db.query_row(
        "SELECT id,name,root,epoch,sample FROM workspace WHERE id=?1",
        [id],
        |row| {
            Ok(Workspace {
                id: row.get(0)?,
                name: row.get(1)?,
                root: PathBuf::from(row.get::<_, String>(2)?),
                epoch: row.get(3)?,
                sample: row.get(4)?,
            })
        },
    )
    .context("工作区未获授权")
}
fn register(db: &Connection, name: &str, root: &Path, sample: bool) -> Result<String> {
    let id = if sample { "sample".to_owned() } else { uid() };
    let opened = Root::open(root)?;
    db.execute(
        "INSERT INTO workspace(id,name,root,epoch,sample,root_identity) VALUES(?,?,?,?,?,?)",
        params![
            id,
            name,
            root.to_str().context("目录编码不受支持")?,
            uid(),
            sample,
            opened.root_id()
        ],
    )?;
    Ok(id)
}
// A directory name is insufficient authority. Bind grants to the directory itself,
// including across restarts. Legacy external grants require an explicit new grant.
fn open_bound(db: &Connection, ws: &Workspace) -> Result<Root> {
    let root = Root::open(&ws.root)?;
    let expected = db.query_row(
        "SELECT root_identity FROM workspace WHERE id=?1",
        [&ws.id],
        |row| row.get::<_, Option<String>>(0),
    )?;
    if ws.sample && expected.is_none() {
        db.execute(
            "UPDATE workspace SET root_identity=?1 WHERE id=?2",
            params![root.root_id(), &ws.id],
        )?;
    } else {
        ensure!(
            expected.as_deref() == Some(root.root_id()),
            "授权目录身份不匹配，请撤回原授权并重新选择"
        );
    }
    Ok(root)
}
fn new_sample(db: &Connection, data: &Path) -> Result<()> {
    let dir = data.join(format!("sample-{}", uid()));
    fs::create_dir(&dir)?;
    let root = Root::open(&dir)?;
    root.seed()?;
    register(db, "示例工作区", &dir, true)?;
    Ok(())
}
impl Engine {
    pub fn open(data: &Path) -> Result<Self> {
        fs::create_dir_all(data)?;
        let data = data.canonicalize()?;
        let instance = fs::OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .open(data.join("session.lock"))?;
        instance
            .try_lock()
            .context("已有 Nexus OS 正在此数据目录运行，请切回原窗口")?;
        let db = Connection::open(data.join("nexus.sqlite3"))?;
        db.execute_batch(
            "PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;",
        )?;
        let version = db.query_row("PRAGMA user_version", [], |r| r.get::<_, u32>(0))?;
        ensure!(version <= 2, "数据库版本过新");
        if version == 0 {
            db.execute_batch(include_str!("../migrations/001_core.sql"))?
        }
        if version < 2 {
            db.execute_batch(include_str!("../migrations/002_root_identity.sql"))?
        }
        if !db
            .prepare("SELECT 1 FROM workspace WHERE sample=1")?
            .exists([])?
        {
            new_sample(&db, &data)?;
        }
        let id = db
            .query_row("SELECT id FROM workspace WHERE active=1", [], |r| {
                r.get::<_, String>(0)
            })
            .optional()?
            .unwrap_or_else(|| "sample".into());
        let mut ws = workspace(&db, &id)?;
        let root = match open_bound(&db, &ws) {
            Ok(root) => root,
            Err(_) if !ws.sample => {
                ws = workspace(&db, "sample")?;
                open_bound(&db, &ws)?
            }
            Err(e) => return Err(e),
        };
        db.execute("UPDATE workspace SET active=(id=?1)", [&ws.id])?;
        let engine = Self {
            _instance: instance,
            db,
            data,
            root,
            workspace: ws,
        };
        engine.reconcile()?;
        Ok(engine)
    }
    pub fn files(&self) -> &Root {
        &self.root
    }
    pub fn workspaces(&self) -> Result<Vec<Workspace>> {
        let mut q = self
            .db
            .prepare("SELECT id FROM workspace ORDER BY sample DESC,name")?;
        let ids = q.query_map([], |r| r.get::<_, String>(0))?;
        ids.map(|id| workspace(&self.db, &id?)).collect()
    }
    pub fn authorize(&mut self, path: &Path) -> Result<Workspace> {
        let path = path.canonicalize()?;
        ensure!(
            path.is_dir() && !path.starts_with(&self.data) && !self.data.starts_with(&path),
            "不能授权应用数据目录或其父级"
        );
        for ws in self.workspaces()? {
            if ws.root == path {
                return self.select(&ws.id);
            }
            ensure!(
                !path.starts_with(&ws.root) && !ws.root.starts_with(&path),
                "工作区范围不可重叠"
            )
        }
        let name = path.file_name().context("请选择子目录")?.to_string_lossy();
        let id = register(&self.db, &name, &path, false)?;
        self.select(&id)
    }
    pub fn select(&mut self, id: &str) -> Result<Workspace> {
        let selected = workspace(&self.db, id)?;
        let root = open_bound(&self.db, &selected)?;
        self.db
            .execute("UPDATE workspace SET active=(id=?1)", [id])?;
        self.root = root;
        self.workspace = selected;
        self.reconcile()?;
        Ok(self.workspace.clone())
    }
    pub fn revoke(&mut self, id: &str) -> Result<Workspace> {
        ensure!(id != "sample", "示例工作区不能撤权");
        if self.workspace.id == id {
            self.select("sample")?;
        }
        self.db.execute("DELETE FROM workspace WHERE id=?1", [id])?;
        Ok(self.workspace.clone())
    }
    pub fn reset(&mut self) -> Result<Workspace> {
        ensure!(self.workspace.sample, "仅允许重建示例");
        // A fresh app-owned root avoids recursive deletion of user-created files or links.
        let tx = self.db.transaction()?;
        tx.execute("DELETE FROM workspace WHERE id='sample'", [])?;
        new_sample(&tx, &self.data)?;
        tx.commit()?;
        self.select("sample")
    }
    pub fn require_scope(&self, epoch: &str) -> Result<()> {
        ensure!(
            self.workspace.epoch == epoch,
            Fault::new(Code::Scope, "工作区已切换或授权失效")
        );
        Ok(())
    }
    pub fn get(&self, key: &str) -> Result<Option<Value>> {
        let raw: Option<String> = self
            .db
            .query_row(
                "SELECT value FROM setting WHERE workspace=? AND key=?",
                params![self.workspace.id, key],
                |r| r.get(0),
            )
            .optional()?;
        raw.map(|s| Ok(serde_json::from_str(&s)?)).transpose()
    }
    pub fn put(&self, key: &str, value: Value) -> Result<()> {
        ensure!(key.len() <= 4096, "设置键过长");
        let data = serde_json::to_string(&value)?;
        ensure!(data.len() <= 16 * 1024 * 1024, "存储内容过大");
        if value.is_null() {
            self.db.execute(
                "DELETE FROM setting WHERE workspace=? AND key=?",
                params![self.workspace.id, key],
            )?;
        } else {
            self.db.execute(
                "INSERT OR REPLACE INTO setting(workspace,key,value) VALUES(?,?,?)",
                params![self.workspace.id, key, data],
            )?;
        }
        Ok(())
    }
    pub(crate) fn load_task(&self, id: &str) -> Result<Task> {
        let value: String = self
            .db
            .query_row(
                "SELECT payload FROM task WHERE workspace=? AND id=?",
                params![self.workspace.id, id],
                |r| r.get(0),
            )
            .context("任务不存在或授权已失效")?;
        Ok(serde_json::from_str(&value)?)
    }
    pub fn tasks(&self) -> Result<Vec<Task>> {
        let mut q = self
            .db
            .prepare("SELECT payload FROM task WHERE workspace=? ORDER BY updated DESC")?;
        let result = q.query_map([&self.workspace.id], |r| r.get::<_, String>(0))?;
        result.map(|s| Ok(serde_json::from_str(&s?)?)).collect()
    }
    pub(crate) fn persist(&self, t: &Task) -> Result<()> {
        let tx = self.db.unchecked_transaction()?;
        tx.execute("INSERT INTO task(workspace,id,version,status,updated,payload) VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET version=excluded.version,status=excluded.status,updated=excluded.updated,payload=excluded.payload",
          params![t.workspace,t.id,t.version,serde_json::to_value(t.status)?.as_str(),t.updated,serde_json::to_string(t)?])?;
        for log in &t.logs {
            tx.execute(
                "INSERT OR REPLACE INTO operation_log VALUES(?,?,?,?)",
                params![t.id, t.version, log.index, serde_json::to_string(log)?],
            )?;
        }
        tx.commit()?;
        Ok(())
    }
    fn reconcile(&self) -> Result<()> {
        for mut t in self.tasks()? {
            if matches!(t.status, Status::Queued | Status::Running | Status::Undoing) {
                t.status = Status::Recovery;
                t.error_code = Some(Code::Interrupted);
                t.error = Some(self.inspect_interruption(&t)?);
                self.persist(&t)?;
            }
        }
        Ok(())
    }
}

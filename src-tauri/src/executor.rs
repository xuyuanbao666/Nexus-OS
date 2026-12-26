use crate::fault::{Code, Fault};
use crate::{
    policy::{parent, Operation, Proposal},
    storage::{uid, Engine},
};
use anyhow::{bail, ensure, Context, Result};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashSet,
    time::{SystemTime, UNIX_EPOCH},
};

#[derive(Clone, Debug, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Status {
    Pending,
    Queued,
    Running,
    Done,
    Cancelled,
    Failed,
    Recovery,
    Undone,
    Undoing,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Command {
    Execute,
    Undo,
    Cancel,
    Recover,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Log {
    pub index: usize,
    pub started: u64,
    pub completed: Option<u64>,
    pub after: Option<String>,
    pub restored: Option<u64>,
    pub error: Option<String>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Ticket {
    pub id: String,
    pub version: u32,
    pub workspace: String,
    pub epoch: String,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Task {
    pub id: String,
    pub version: u32,
    pub workspace: String,
    pub epoch: String,
    pub status: Status,
    pub created: u64,
    pub updated: u64,
    pub proposal: Proposal,
    pub logs: Vec<Log>,
    #[serde(rename = "errorCode", skip_serializing_if = "Option::is_none", default)]
    pub error_code: Option<Code>,
    pub error: Option<String>,
}
impl Task {
    pub fn ticket(&self) -> Ticket {
        Ticket {
            id: self.id.clone(),
            version: self.version,
            workspace: self.workspace.clone(),
            epoch: self.epoch.clone(),
        }
    }
}
fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}
type Emit<'a> = dyn FnMut(&Task) + 'a;
impl Engine {
    fn checked(&self, key: &Ticket) -> Result<Task> {
        let t = self.load_task(&key.id)?;
        self.require_scope(&key.epoch)?;
        ensure!(
            key.workspace == self.workspace.id && t.epoch == key.epoch && t.version == key.version,
            Fault::new(Code::StaleTicket, "确认已失效，请重新生成预览")
        );
        Ok(t)
    }
    fn preflight(&self, p: &mut Proposal) -> Result<()> {
        p.validate()?;
        let mut created = HashSet::new();
        for g in &mut p.guards {
            g.version = self.root.require_version(&g.path, &g.version)?;
        }
        for op in &mut p.steps {
            let dir = parent(op.target());
            if !created.contains(dir) {
                self.root.require_dir(dir)?;
            }
            self.root.vacant(op.target())?;
            if let Operation::Move {
                source, version, ..
            } = op
            {
                *version = self.root.require_version(source, version)?;
            }
            if let Operation::Mkdir { target } = op {
                created.insert(target.clone());
            }
        }
        Ok(())
    }
    pub fn plan(&self, mut p: Proposal, previous: Option<Ticket>) -> Result<Task> {
        let (id, version) = if let Some(key) = previous {
            let t = self.checked(&key)?;
            ensure!(
                matches!(t.status, Status::Pending | Status::Failed),
                "任务不可修改"
            );
            (key.id, t.version + 1)
        } else {
            (uid(), 1)
        };
        self.preflight(&mut p)?;
        let t = Task {
            id,
            version,
            workspace: self.workspace.id.clone(),
            epoch: self.workspace.epoch.clone(),
            status: Status::Pending,
            created: now(),
            updated: now(),
            proposal: p,
            logs: vec![],
            error_code: None,
            error: None,
        };
        self.persist(&t)?;
        Ok(t)
    }
    fn event(&self, t: &mut Task, emit: &mut Emit) -> Result<()> {
        t.updated = now();
        self.persist(t)?;
        emit(t);
        Ok(())
    }
    fn apply(&self, op: &Operation) -> Result<String> {
        match op {
            Operation::Move {
                source,
                target,
                version,
            } => {
                self.root.require_version(source, version)?;
                self.root.relocate(source, target)?;
                self.root.require_version(target, version)
            }
            Operation::Create { target, text } => {
                self.root.create(target, text)?;
                let d = self.root.read(target, crate::policy::MAX_BYTES)?;
                ensure!(d.text == *text, "{target} 校验失败");
                Ok(d.meta.version)
            }
            Operation::Mkdir { target } => {
                self.root.mkdir(target)?;
                self.root.identity(target)
            }
        }
    }
    // If the process exited after a syscall but before a completion record, ownership
    // of an apparent new file is ambiguous. Never delete it based only on its name.
    fn uncertain(&self, t: &Task) -> Vec<String> {
        let mut uncertain = vec![];
        for log in &t.logs {
            let op = &t.proposal.steps[log.index];
            if log.completed.is_none() && self.root.exists(op.target()).unwrap_or(true) {
                uncertain.push(op.target().to_owned());
            }
        }
        uncertain
    }
    pub(crate) fn inspect_interruption(&self, t: &Task) -> Result<String> {
        let ambiguous = self.uncertain(t);
        if !ambiguous.is_empty() {
            return Ok(format!(
                "需人工处理，未能确认归属：{}",
                ambiguous.join("、")
            ));
        }
        match self.undo_check(t) {
            Ok(()) => Ok(format!(
                "执行中断。已核对磁盘，可恢复 {} 步",
                t.logs
                    .iter()
                    .filter(|l| l.completed.is_some() && l.restored.is_none())
                    .count()
            )),
            Err(e) => Ok(format!("中断后需人工处理：{e}")),
        }
    }
    fn undo_check(&self, t: &Task) -> Result<()> {
        let mut conflicts = self.uncertain(t);
        let active = t
            .logs
            .iter()
            .filter(|l| l.completed.is_some() && l.restored.is_none());
        let owned: HashSet<_> = active
            .clone()
            .map(|l| t.proposal.steps[l.index].target())
            .collect();
        for log in active {
            let op = &t.proposal.steps[log.index];
            let target = op.target();
            let expected = log.after.as_ref().context("操作缺少完成记录")?;
            if matches!(op, Operation::Mkdir { .. }) {
                if self.root.identity(target).as_ref().ok() != Some(expected)
                    || !self
                        .root
                        .only_owned_children(target, &owned)
                        .unwrap_or(false)
                {
                    conflicts.push(format!("{target} 已变更或包含其他内容"))
                }
            } else if self.root.version(target).as_ref().ok() != Some(expected) {
                conflicts.push(format!("{target} 已变化或被移动"))
            }
            if let Operation::Move { source, .. } = op {
                if self.root.vacant(source).is_err()
                    || self.root.require_dir(parent(source)).is_err()
                {
                    conflicts.push(format!("{source} 已占用或目录失效"))
                }
            }
        }
        ensure!(conflicts.is_empty(), "需人工处理：{}", conflicts.join("；"));
        Ok(())
    }
    fn verify_result(&self, task: &Task) -> Result<()> {
        // Each step was checked at write time. Recheck earlier results and
        // read-only inputs in case another process edited them during the job.
        self.undo_check(task)?;
        for guard in &task.proposal.guards {
            let moved = task.proposal.steps.iter().any(|op| matches!(op,
                Operation::Move { source, .. } if guard.path == *source || guard.path.starts_with(&format!("{source}/"))
            ));
            if !moved {
                self.root.require_version(&guard.path, &guard.version)?;
            }
        }
        Ok(())
    }
    fn rollback(&self, t: &mut Task, emit: &mut Emit) -> Result<()> {
        self.undo_check(t)?;
        t.status = Status::Undoing;
        self.event(t, emit)?;
        for i in (0..t.logs.len()).rev() {
            let log = &t.logs[i];
            if log.completed.is_none() || log.restored.is_some() {
                continue;
            }
            let expected = log.after.as_ref().context("缺少恢复信息")?;
            match &t.proposal.steps[log.index] {
                Operation::Move { source, target, .. } => {
                    self.root.require_version(target, expected)?;
                    self.root.relocate(target, source)?;
                    self.root.require_version(source, expected)?;
                }
                Operation::Create { target, .. } => {
                    self.root.remove_generated(target, false, expected)?
                }
                Operation::Mkdir { target } => {
                    self.root.remove_generated(target, true, expected)?
                }
            }
            t.logs[i].restored = Some(now());
            self.event(t, emit)?;
        }
        Ok(())
    }
    pub fn transition(
        &self,
        key: &Ticket,
        cmd: Command,
        mut emit: impl FnMut(&Task),
        cancel: impl Fn() -> bool,
    ) -> Result<Task> {
        let mut t = self.checked(key)?;
        match cmd {
            Command::Cancel => {
                ensure!(t.status == Status::Pending, "任务不可取消");
                t.status = Status::Cancelled;
            }
            Command::Undo | Command::Recover => {
                ensure!(
                    matches!(
                        (&cmd, t.status),
                        (Command::Undo, Status::Done) | (Command::Recover, Status::Recovery)
                    ),
                    "任务不可撤销"
                );
                if let Err(err) = self.rollback(&mut t, &mut emit) {
                    if t.status == Status::Undoing {
                        t.status = Status::Recovery
                    }
                    let label = if t.logs.iter().any(|l| l.restored.is_some()) {
                        "部分恢复，需人工处理"
                    } else {
                        "无法自动恢复"
                    };
                    t.error_code = Some(Code::UndoConflict);
                    t.error = Some(format!("{label} · {err}"));
                } else {
                    t.status = Status::Undone;
                    t.error_code = None;
                    t.error = None
                }
            }
            Command::Execute => {
                ensure!(
                    t.status == Status::Pending,
                    Fault::new(Code::StaleTicket, "此确认已使用或失效")
                );
                t.status = Status::Queued;
                self.event(&mut t, &mut emit)?;
                let run = (|| -> Result<()> {
                    self.preflight(&mut t.proposal)?;
                    t.status = Status::Running;
                    self.event(&mut t, &mut emit)?;
                    for i in 0..t.proposal.steps.len() {
                        if cancel() {
                            bail!("用户已停止任务")
                        }
                        t.logs.push(Log {
                            index: i,
                            started: now(),
                            completed: None,
                            after: None,
                            restored: None,
                            error: None,
                        });
                        self.event(&mut t, &mut emit)?;
                        if cancel() {
                            bail!("用户已停止任务")
                        }
                        t.logs[i].after = Some(self.apply(&t.proposal.steps[i])?);
                        t.logs[i].completed = Some(now());
                        self.event(&mut t, &mut emit)?;
                    }
                    if cancel() {
                        bail!("用户已停止任务")
                    }
                    self.verify_result(&t)
                })();
                if let Err(err) = run {
                    if let Some(last) = t.logs.last_mut().filter(|l| l.completed.is_none()) {
                        last.error = Some(err.to_string())
                    }
                    if let Err(rollback) = self.rollback(&mut t, &mut emit) {
                        t.status = Status::Recovery;
                        let label = if t.logs.iter().any(|l| l.restored.is_some()) {
                            "部分恢复"
                        } else {
                            "需人工处理"
                        };
                        t.error_code = Some(Code::UndoConflict);
                        t.error = Some(format!("{err} · {label}：{rollback}"));
                    } else {
                        t.status = if cancel() {
                            Status::Cancelled
                        } else {
                            Status::Failed
                        };
                        t.error_code = Some(if t.status == Status::Cancelled {
                            Code::Cancelled
                        } else {
                            err.downcast_ref::<Fault>().map_or(Code::Io, |f| f.code)
                        });
                        t.error = Some(format!("{err} · 已停止并回滚"));
                    }
                } else {
                    t.status = Status::Done
                }
            }
        }
        self.event(&mut t, &mut emit)?;
        Ok(t)
    }
}

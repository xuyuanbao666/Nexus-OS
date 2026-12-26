use nexus_os::{
    executor::{Command, Status},
    policy::Proposal,
    storage::Engine,
};
use serde_json::json;
use tempfile::tempdir;

#[test]
fn t02_text_and_optimistic_versions() -> anyhow::Result<()> {
    let tmp = tempdir()?;
    let engine = Engine::open(tmp.path())?;
    let path = "收件箱/中文笔记.md";
    let text = "# 学习\n\n[DNS](DNS.md)";
    let p: Proposal = serde_json::from_value(json!({
      "schemaVersion":1,"goal":"新建中文文档","category":"files","guards":[],"roles":[],"skipped":[],
      "steps":[{"kind":"create","target":path,"text":text}]
    }))?;
    let plan = engine.plan(p, None)?;
    assert!(!engine.files().exists(path)?);
    let t = engine.transition(&plan.ticket(), Command::Execute, |_| {}, || false)?;
    assert_eq!(t.status, Status::Done);
    let doc = engine.files().read(path, 4096)?;
    assert_eq!(doc.text, text);
    let root = engine.workspace.root.clone();
    std::fs::write(root.join(path), "外部修改")?;
    assert!(engine
        .files()
        .save(path, "冲突", &doc.meta.version)
        .is_err());
    let doc = engine.files().read(path, 4096)?;
    assert_eq!(doc.text, "外部修改");
    let saved = engine.files().save(path, "新内容", &doc.meta.version)?;
    assert_ne!(saved.meta.version, doc.meta.version);
    engine.put("draft:abc", json!("我的草稿"))?;
    std::fs::remove_file(root.join("收件箱/DNS.md"))?;
    drop(engine);
    let restored = Engine::open(tmp.path())?;
    assert_eq!(restored.get("draft:abc")?, Some(json!("我的草稿")));
    assert_eq!(restored.files().read(path, 4096)?.text, "新内容");
    assert!(!restored.files().exists("收件箱/DNS.md")?);
    Ok(())
}

#[test]
fn t10_external_is_separate() -> anyhow::Result<()> {
    let tmp = tempdir()?;
    let external = tempdir()?;
    let mut engine = Engine::open(tmp.path())?;
    let sample = engine.workspace.clone();
    let grant = engine.authorize(external.path())?;
    assert!(!grant.sample);
    assert_eq!(engine.files().list("")?.len(), 0);
    engine.files().create("仅外部.txt", "保留")?;
    engine.put("theme", json!("亮色"))?;
    assert!(engine.require_scope(&sample.epoch).is_err());
    assert!(engine.reset().is_err());
    engine.select(&sample.id)?;
    assert!(engine.get("theme")?.is_none());
    assert!(engine.authorize(&sample.root).is_err());
    assert!(!engine.files().exists("仅外部.txt")?);
    engine.reset()?;
    assert_ne!(engine.workspace.epoch, sample.epoch);
    assert!(engine.files().exists("收件箱/TCP.md")?);
    assert_eq!(
        std::fs::read_to_string(external.path().join("仅外部.txt"))?,
        "保留"
    );
    Ok(())
}
#[test]
fn t06_replaced_directory_is_not_a_grant_and_a_second_instance_cannot_recover_live_tasks(
) -> anyhow::Result<()> {
    let data = tempdir()?;
    let outside = tempdir()?;
    let path = outside.path().join("项目");
    std::fs::create_dir(&path)?;
    let mut e = Engine::open(data.path())?;
    let original = e.authorize(&path)?;
    assert!(Engine::open(data.path()).is_err());
    drop(e);
    std::fs::rename(&path, outside.path().join("旧项目"))?;
    std::fs::create_dir(&path)?;
    std::fs::write(path.join("私人.txt"), "保留")?;
    let mut restarted = Engine::open(data.path())?;
    assert!(restarted.workspace.sample);
    assert!(restarted.select(&original.id).is_err());
    assert!(restarted.require_scope(&original.epoch).is_err());
    restarted.revoke(&original.id)?;
    let new = restarted.authorize(&path)?;
    assert_ne!(new.epoch, original.epoch);
    assert_eq!(restarted.files().read("私人.txt", 256)?.text, "保留");
    Ok(())
}
#[test]
fn t08_directory_move_rejects_nested_changes_before_execution_and_undo() -> anyhow::Result<()> {
    let data = tempdir()?;
    let e = Engine::open(data.path())?;
    e.files().create("学习/计算机网络/笔记.md", "原文")?;
    let proposal = || -> anyhow::Result<Proposal> {
        Ok(serde_json::from_value(json!({
            "schemaVersion":1,"category":"files","goal":"移动学习目录","roles":[],"skipped":[],"guards":[],
            "steps":[{"kind":"move","version":e.files().list("")?.iter().find(|p| p.path=="学习").unwrap().version,"source":"学习","target":"课程"}]
        }))?)
    };
    let t = e.plan(proposal()?, None)?;
    let path = e.workspace.root.join("学习/计算机网络/笔记.md");
    std::fs::write(&path, "更新")?;
    let result = e.transition(&t.ticket(), Command::Execute, |_| {}, || false)?;
    assert_eq!(result.status, Status::Failed);
    assert_eq!(std::fs::read_to_string(&path)?, "更新");
    let t = e.plan(proposal()?, None)?;
    let t = e.transition(&t.ticket(), Command::Execute, |_| {}, || false)?;
    assert_eq!(t.status, Status::Done);
    let path = e.workspace.root.join("课程/计算机网络/笔记.md");
    std::fs::write(&path, "手工更改")?;
    let result = e.transition(&t.ticket(), Command::Undo, |_| {}, || false)?;
    assert!(result.error.is_some());
    assert_eq!(std::fs::read_to_string(path)?, "手工更改");
    Ok(())
}

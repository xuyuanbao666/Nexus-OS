use crate::fault::{Code, Fault};
use crate::policy::{parent, validate_path, MAX_BYTES, MAX_ITEMS};
use anyhow::{bail, ensure, Context, Result};
use cap_std::{
    ambient_authority,
    fs::{Dir, Metadata, MetadataExt, OpenOptions},
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::HashSet,
    io::{ErrorKind, Read, Write},
    path::{Path, PathBuf},
    time::UNIX_EPOCH,
};
use uuid::Uuid;

#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct Workspace {
    pub id: String,
    pub epoch: String,
    pub name: String,
    pub root: PathBuf,
    pub sample: bool,
}
#[derive(Serialize, Deserialize, Debug)]
pub struct DocumentRef {
    pub path: String,
    pub size: u64,
    pub modified: u64,
    pub kind: String,
    pub version: String,
}
#[derive(Serialize, Debug)]
pub struct Document {
    #[serde(flatten)]
    pub meta: DocumentRef,
    pub text: String,
}
#[derive(Deserialize)]
struct Sample {
    path: String,
    text: Option<String>,
}
fn id(m: &Metadata) -> String {
    #[cfg(unix)]
    {
        format!("{}-{}", m.dev(), m.ino())
    }
    #[cfg(windows)]
    {
        format!("{}", m.creation_time())
    }
}
// Windows can reuse creation times when a path is recreated. Bind directory
// grants and undo records to the volume and file index of the open handle.
fn directory_id(dir: &Dir) -> Result<String> {
    #[cfg(windows)]
    {
        let info = winapi_util::file::information(dir.try_clone()?.into_std_file())?;
        Ok(format!(
            "{}-{}-{}",
            info.volume_serial_number(),
            info.file_index(),
            dir.dir_metadata()?.creation_time()
        ))
    }
    #[cfg(unix)]
    {
        Ok(id(&dir.dir_metadata()?))
    }
}
fn check(m: &Metadata, path: &str) -> Result<()> {
    ensure!(
        !m.is_symlink() && (m.is_file() || m.is_dir()),
        "拒绝链接或特殊文件：{path}"
    );
    #[cfg(windows)]
    ensure!(m.file_attributes() & 0x400 == 0, "拒绝目录联接：{path}");
    #[cfg(unix)]
    ensure!(!m.is_file() || m.nlink() == 1, "拒绝多重硬链接：{path}");
    Ok(())
}
fn describe(path: &str, m: &Metadata) -> Result<DocumentRef> {
    check(m, path)?;
    let ns = m
        .modified()?
        .into_std()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    Ok(DocumentRef {
        path: path.into(),
        kind: if m.is_dir() { "dir" } else { "file" }.into(),
        size: if m.is_dir() { 0 } else { m.len() },
        modified: (ns / 1_000_000) as u64,
        version: format!("{}-{ns}-{}", id(m), m.len()),
    })
}
// All paths below are relative to an open directory capability. No direct host paths arrive from the webview.
pub struct Root {
    dir: Dir,
    location: PathBuf,
    identity: String,
}
impl Root {
    pub fn open(root: &Path) -> Result<Self> {
        let location = root.canonicalize().context("授权目录不可用，请重新选择")?;
        ensure!(location == root, "工作区位置已变化，请重新授权");
        let dir = Dir::open_ambient_dir(&location, ambient_authority())?;
        let identity = directory_id(&dir)?;
        Ok(Self {
            dir,
            location,
            identity,
        })
    }
    pub(crate) fn root_id(&self) -> &str {
        &self.identity
    }
    fn verify(&self) -> Result<()> {
        let path = self
            .location
            .canonicalize()
            .context("工作区不可用，请重新授权")?;
        ensure!(
            path == self.location
                && directory_id(&Dir::open_ambient_dir(path, ambient_authority())?)?
                    == self.identity,
            "工作区路径已更换"
        );
        Ok(())
    }
    pub fn seed(&self) -> Result<()> {
        let samples: Vec<Sample> = serde_json::from_str(include_str!("../../shared/sample.json"))?;
        for s in samples {
            if let Some(text) = s.text {
                self.create(&s.path, &text)?
            } else {
                self.mkdir(&s.path)?
            }
        }
        Ok(())
    }
    fn inspect(&self, path: &str) -> Result<Option<Metadata>> {
        validate_path(path)?;
        self.verify()?;
        let mut prefix = PathBuf::new();
        for part in path.split('/') {
            prefix.push(part);
            match self.dir.symlink_metadata(&prefix) {
                Ok(m) => {
                    check(&m, path)?;
                    if prefix == Path::new(path) {
                        return Ok(Some(m));
                    }
                    ensure!(m.is_dir(), "父路径不是目录：{path}")
                }
                Err(e) if e.kind() == ErrorKind::NotFound => return Ok(None),
                Err(e) => return Err(e).context(format!("无法验证 {path}")),
            }
        }
        Ok(None)
    }
    fn metadata(&self, path: &str) -> Result<Metadata> {
        self.inspect(path)?
            .with_context(|| format!("{path} 不存在或已移动"))
    }
    pub fn identity(&self, path: &str) -> Result<String> {
        let meta = self.metadata(path)?;
        if meta.is_dir() {
            directory_id(&self.dir.open_dir(path)?)
        } else {
            Ok(id(&meta))
        }
    }
    pub fn exists(&self, path: &str) -> Result<bool> {
        Ok(self.inspect(path)?.is_some())
    }
    pub fn require_dir(&self, path: &str) -> Result<()> {
        if !path.is_empty() {
            ensure!(self.metadata(path)?.is_dir(), "目录不存在：{path}")
        } else {
            self.verify()?
        }
        Ok(())
    }
    pub fn vacant(&self, path: &str) -> Result<()> {
        ensure!(
            !self.exists(path)?,
            Fault::file(
                Code::Occupied,
                path,
                format!("{path} 已存在，请改名或选择其他目录")
            )
        );
        Ok(())
    }
    // Unlike a UI listing, undo must also account for unrepresentable names,
    // blocked links and any other entry that must never be touched.
    pub(crate) fn only_owned_children(&self, folder: &str, owned: &HashSet<&str>) -> Result<bool> {
        self.require_dir(folder)?;
        for entry in self.dir.open_dir(folder)?.entries()? {
            let Ok(name) = entry?.file_name().into_string() else {
                return Ok(false);
            };
            if !owned.contains(format!("{folder}/{name}").as_str()) {
                return Ok(false);
            }
        }
        Ok(true)
    }
    pub fn list(&self, folder: &str) -> Result<Vec<DocumentRef>> {
        self.require_dir(folder)?;
        let dir = if folder.is_empty() {
            self.dir.try_clone()?
        } else {
            self.dir.open_dir(folder)?
        };
        let mut items = Vec::new();
        for entry in dir.entries()? {
            let item = entry?;
            let Ok(name) = item.file_name().into_string() else {
                continue;
            };
            let path = if folder.is_empty() {
                name
            } else {
                format!("{folder}/{name}")
            };
            if validate_path(&path).is_err() {
                continue;
            }
            let meta = dir.symlink_metadata(item.file_name())?;
            if let Ok(info) = describe(&path, &meta) {
                items.push(info)
            }
            ensure!(items.len() <= MAX_ITEMS, "目录超过 2000 项，请缩小授权范围");
        }
        items.sort_by(|a, b| a.path.cmp(&b.path));
        Ok(items)
    }
    fn read_bytes(&self, path: &str, limit: usize) -> Result<(DocumentRef, Vec<u8>)> {
        let m = self.metadata(path)?;
        ensure!(m.is_file(), "不是文本文件：{path}");
        ensure!(m.len() <= limit as u64, "文件超过读取限制：{path}");
        let f = self.dir.open(path)?;
        let mut info = describe(path, &m)?;
        ensure!(
            info.version == describe(path, &f.metadata()?)?.version,
            "{path} 已变化"
        );
        #[cfg(windows)]
        let handle_id = {
            let details = winapi_util::file::information(f.try_clone()?.into_std())?;
            ensure!(details.number_of_links() == 1, "拒绝多重硬链接：{path}");
            format!(
                "{}-{}",
                details.volume_serial_number(),
                details.file_index()
            )
        };
        let mut buf = Vec::new();
        f.take(limit as u64 + 1).read_to_end(&mut buf)?;
        ensure!(
            buf.len() <= limit && info.version == describe(path, &self.metadata(path)?)?.version,
            "{path} 已变化或超限"
        );
        info.version
            .push_str(&format!(":{:x}", Sha256::digest(&buf)));
        #[cfg(windows)]
        info.version.push_str(&format!(":{handle_id}"));
        Ok((info, buf))
    }
    pub fn read(&self, path: &str, limit: usize) -> Result<Document> {
        let (meta, bytes) = self.read_bytes(path, limit.min(MAX_BYTES))?;
        let text = String::from_utf8(bytes).context("仅支持 UTF-8 文本")?;
        Ok(Document { meta, text })
    }
    pub fn version(&self, path: &str) -> Result<String> {
        let m = self.metadata(path)?;
        if m.is_file() {
            return Ok(self.read_bytes(path, 8 * MAX_BYTES)?.0.version);
        }
        // Directory moves must also detect edits below the immediate children.
        // This bounded walk runs only for an explicitly chosen move/undo, never on list.
        let mut pending = vec![path.to_owned()];
        let mut tree = std::collections::BTreeMap::new();
        #[cfg(windows)]
        tree.insert(String::new(), self.identity(path)?);
        let mut remaining = 32 * 1024 * 1024_u64;
        let before = describe(path, &m)?.version;
        while let Some(folder) = pending.pop() {
            self.require_dir(&folder)?;
            let dir = self.dir.open_dir(&folder)?;
            for item in dir.entries()? {
                let name = item?
                    .file_name()
                    .into_string()
                    .map_err(|_| anyhow::anyhow!("目录含非 UTF-8 路径"))?;
                let child = format!("{folder}/{name}");
                let meta = self.metadata(&child)?;
                ensure!(
                    tree.len() < MAX_ITEMS,
                    "移动的目录共含超过 2000 项，请缩小范围"
                );
                let version = if meta.is_dir() {
                    pending.push(child.clone());
                    describe(&child, &meta)?.version
                } else {
                    remaining = remaining
                        .checked_sub(meta.len())
                        .context("移动的目录内容超过 32 MiB，请缩小范围")?;
                    self.read_bytes(&child, 8 * MAX_BYTES)?.0.version
                };
                tree.insert(child[path.len() + 1..].to_string(), version);
            }
        }
        ensure!(
            before == describe(path, &self.metadata(path)?)?.version,
            "目录已变化：{path}"
        );
        Ok(format!(
            "{before}:{:x}",
            Sha256::digest(serde_json::to_vec(&tree)?)
        ))
    }
    pub fn require_version(&self, path: &str, expected: &str) -> Result<String> {
        let version = self.version(path)?;
        ensure!(
            expected == version || Some(expected) == version.split(':').next(),
            Fault::file(
                Code::Changed,
                path,
                format!("{path} 已变化，请重新生成预览")
            )
        );
        Ok(version)
    }
    pub fn mkdir(&self, path: &str) -> Result<()> {
        self.vacant(path)?;
        self.require_dir(parent(path))?;
        self.dir
            .create_dir(path)
            .with_context(|| format!("无法新建目录：{path}"))
    }
    fn stage(&self, path: &str, text: &str) -> Result<String> {
        ensure!(text.len() <= MAX_BYTES, "文本超过 2 MiB 限制");
        self.require_dir(parent(path))?;
        let tmp = format!(
            "{}.nexus-{}.tmp",
            &path[..path.rfind('/').map(|i| i + 1).unwrap_or_default()],
            Uuid::new_v4()
        );
        let mut options = OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        {
            use cap_std::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let mut f = self.dir.open_with(&tmp, &options)?;
        if let Err(e) = f.write_all(text.as_bytes()).and_then(|_| f.sync_all()) {
            drop(f);
            let _ = self.dir.remove_file(&tmp);
            return Err(e.into());
        }
        Ok(tmp)
    }
    pub fn create(&self, path: &str, text: &str) -> Result<()> {
        self.vacant(path)?;
        let tmp = self.stage(path, text)?;
        let result = self.relocate(&tmp, path);
        if result.is_err() {
            let _ = self.dir.remove_file(tmp);
        }
        result
    }
    pub fn save(&self, path: &str, text: &str, version: &str) -> Result<Document> {
        ensure!(version.contains(':'), "保存需要文档版本");
        self.require_version(path, version)?;
        let tmp = self.stage(path, text)?;
        let result = (|| -> Result<()> {
            self.require_version(path, version)?;
            self.dir.rename(&tmp, &self.dir, path)?;
            Ok(())
        })();
        if result.is_err() {
            let _ = self.dir.remove_file(tmp);
        }
        result?;
        self.read(path, MAX_BYTES)
    }
    pub fn relocate(&self, source: &str, target: &str) -> Result<()> {
        self.metadata(source)?;
        self.vacant(target)?;
        self.require_dir(parent(target))?;
        // Pin both parent directories. The no-replace primitive closes the last occupancy race.
        #[cfg(any(target_os = "linux", target_os = "macos"))]
        {
            let dir = |p: &str| {
                if parent(p).is_empty() {
                    self.dir.try_clone()
                } else {
                    self.dir.open_dir(parent(p))
                }
            };
            let src = dir(source)?;
            let dst = dir(target)?;
            rustix::fs::renameat_with(
                &src,
                source.rsplit('/').next().unwrap(),
                &dst,
                target.rsplit('/').next().unwrap(),
                rustix::fs::RenameFlags::NOREPLACE,
            )
            .with_context(|| format!("无法移动至 {target}，请检查占用和权限"))?;
        }
        #[cfg(windows)]
        {
            use std::os::windows::ffi::OsStrExt;
            let wide = |p: &str| {
                self.location
                    .join(p)
                    .as_os_str()
                    .encode_wide()
                    .chain(Some(0))
                    .collect::<Vec<u16>>()
            };
            let a = wide(source);
            let b = wide(target);
            // MoveFileW never replaces existing entries. Both buffers are NUL terminated.
            #[link(name = "kernel32")]
            extern "system" {
                fn MoveFileW(existing: *const u16, new_name: *const u16) -> i32;
            }
            if unsafe { MoveFileW(a.as_ptr(), b.as_ptr()) } == 0 {
                return Err(std::io::Error::last_os_error().into());
            }
        }
        Ok(())
    }
    pub(crate) fn remove_generated(&self, path: &str, dir: bool, after: &str) -> Result<()> {
        if dir {
            ensure!(self.identity(path)? == after, "目录已被替换：{path}");
            self.dir.remove_dir(path)?;
        } else {
            if self.version(path)? != after {
                bail!("文件已变化：{path}")
            }
            self.dir.remove_file(path)?;
        }
        Ok(())
    }
}

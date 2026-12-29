use super::*;
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::TcpListener,
    sync::oneshot,
};

async fn server(code: u16, data: &str, delay: u64) -> (String, oneshot::Receiver<String>) {
    let tcp = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", tcp.local_addr().unwrap());
    let (tx, rx) = oneshot::channel();
    let body = data.to_owned();
    tokio::spawn(async move {
        let (mut stream, _) = tcp.accept().await.unwrap();
        let mut buf = vec![0; 65536];
        let mut n = 0;
        loop {
            let size = stream.read(&mut buf[n..]).await.unwrap();
            n += size;
            if size == 0 {
                break;
            }
            if let Some(i) = buf[..n].windows(4).position(|w| w == b"\r\n\r\n") {
                let header = String::from_utf8_lossy(&buf[..i]).to_lowercase();
                let count = header
                    .lines()
                    .find_map(|s| s.strip_prefix("content-length: "))
                    .unwrap_or("0")
                    .parse::<usize>()
                    .unwrap();
                if n >= i + 4 + count {
                    break;
                }
            }
        }
        let _ = tx.send(String::from_utf8_lossy(&buf[..n]).to_string());
        tokio::time::sleep(Duration::from_millis(delay)).await;
        let header = format!(
            "HTTP/1.1 {code} Response\r\nContent-length: {}\r\nConnection: close\r\n\r\n",
            body.len()
        );
        if stream.write_all(header.as_bytes()).await.is_err() {
            return;
        }
        for group in body.as_bytes().chunks(5) {
            if stream.write_all(group).await.is_err() {
                break;
            }
            tokio::task::yield_now().await;
        }
    });
    (url, rx)
}
fn provider(kind: Kind, endpoint: String) -> Provider {
    // Only this module can point the cloud protocol at a local HTTP test double.
    let service = Service {
        kind,
        endpoint,
        model: "test".into(),
        timeout: 1,
    };
    Provider::configured(service, Some(Secret::new("test-only".into()))).unwrap()
}
fn question() -> Prompt {
    Prompt {
        previous: None,
        question: "你好".into(),
        purpose: Purpose::Chat,
        files: vec![],
    }
}
#[tokio::test]
async fn t09_ndjson_and_sse_fragments() -> Result<()> {
    let local="{\"done\":false,\"message\":{\"content\":\"分\"}}\n{\"done\":false,\"message\":{\"content\":\"段\"}}\n{\"done\":true}\n";
    let cloud=": ping\r\ndata: {\"choices\":[{\"delta\":{\"content\":\"分\"}}]}\r\n\r\ndata: {\"choices\":[{\"delta\":{\"content\":\"段\"}}]}\n\ndata: [DONE]\n\n";
    for (kind, data) in [(Kind::Local, local), (Kind::Cloud, cloud)] {
        let (url, request) = server(200, data, 0).await;
        let mut out = vec![];
        provider(kind, url)
            .stream(question(), CancellationToken::new(), |s| {
                out.push(s);
                Ok(())
            })
            .await?;
        assert_eq!(out, ["分", "段"]);
        let raw = request.await?;
        assert!(raw.starts_with(if kind == Kind::Cloud {
            "POST /chat/completions "
        } else {
            "POST /api/chat "
        }));
        assert_eq!(
            raw.to_lowercase().contains("authorization: bearer"),
            kind == Kind::Cloud
        );
        let body: Value = serde_json::from_str(raw.split_once("\r\n\r\n").unwrap().1)?;
        assert_eq!(body["messages"][1]["content"], "你好");
        assert_eq!(body["stream"], true);
    }
    Ok(())
}
#[tokio::test]
async fn t09_model_lists_and_explicit_metadata() -> Result<()> {
    for (kind, data, path) in [
        (Kind::Local, r#"{"models":[{"name":"a"}]}"#, "/api/tags"),
        (Kind::Cloud, r#"{"data":[{"id":"a"}]}"#, "/models"),
    ] {
        let (url, request) = server(200, data, 0).await;
        assert_eq!(provider(kind, url).models().await?, ["a"]);
        assert!(request.await?.starts_with(&format!("GET {path} ")));
    }
    let (url, request) = server(
        200,
        "data: {\"choices\":[{\"delta\":{\"content\":\"OK\"}}]}\n\ndata: [DONE]\n",
        0,
    )
    .await;
    let prompt = Prompt {
        previous: None,
        purpose: Purpose::Plan,
        question: "归档".into(),
        files: vec![Excerpt {
            path: "选中.md".into(),
            text: None,
        }],
    };
    provider(Kind::Cloud, url)
        .stream(prompt, CancellationToken::new(), |_| Ok(()))
        .await?;
    let data = request.await?;
    assert!(data.contains("选中.md") && !data.contains("尚未授权的正文"));
    let body: Value = serde_json::from_str(data.split_once("\r\n\r\n").unwrap().1)?;
    assert_eq!(body["response_format"]["type"], "json_object");
    assert!(!body["messages"][1]["content"]
        .as_str()
        .unwrap()
        .contains("text"));
    Ok(())
}
#[tokio::test]
async fn t09_timeout_stop_limits_and_errors() {
    for (code, body, delay, expected) in [
        (200, "not-json\n", 0, "JSON"),
        (200, "{}\n", 0, "done"),
        (200, "", 1300, "超时"),
        (429, "", 0, "限流"),
        (503, "", 0, "不可用"),
        (401, "", 0, "凭据"),
        (302, "", 0, "不可用"),
    ] {
        let (url, _) = server(code, body, delay).await;
        let err = provider(Kind::Local, url)
            .stream(question(), CancellationToken::new(), |_| Ok(()))
            .await
            .unwrap_err()
            .to_string();
        assert!(err.contains(expected), "{err}");
    }
    for kind in [Kind::Local, Kind::Cloud] {
        let (url, request) = server(200, "", 5000).await;
        let ctrl = CancellationToken::new();
        let stop = ctrl.clone();
        tokio::spawn(async move {
            let _ = request.await;
            stop.cancel()
        });
        let err = provider(kind, url)
            .stream(question(), ctrl, |_| Ok(()))
            .await
            .unwrap_err();
        assert!(err.to_string().contains("停止"))
    }
}
#[test]
fn t09_credential_and_address_rules() {
    let mut s = Service {
        kind: Kind::Cloud,
        endpoint: "https://example.invalid/v1".into(),
        model: "test".into(),
        timeout: 10,
    };
    assert!(s.validate().is_ok());
    assert!(Provider::new(s.clone(), None).is_err());
    for endpoint in [
        "http://example.invalid",
        "https://example.invalid/?secret=x",
        "https://user:pass@example.invalid",
        "file:///home",
    ] {
        s.endpoint = endpoint.into();
        assert!(s.validate().is_err());
    }
    s.kind = Kind::Local;
    s.endpoint = "http://example.invalid".into();
    assert!(s.validate().is_err());
    s.endpoint = "http://localhost:11434".into();
    assert!(Provider::new(s, None).is_ok());
}

#[tokio::test]
async fn t09_cloud_sse_errors_never_become_answers() {
    for (status, data, delay, expected) in [
        (200, "data: not-json\n", 0, "JSON"),
        (200, "data: {}\n", 0, "choices"),
        (
            200,
            "data: {\"choices\":[{\"delta\":{\"content\":\"截断\"}}]}\n",
            0,
            "中断",
        ),
        (200, "data: [DONE]\n\n", 0, "正文"),
        (200, "", 1300, "超时"),
        (403, "", 0, "凭据"),
        (429, "", 0, "限流"),
        (503, "", 0, "不可用"),
    ] {
        let (url, _) = server(status, data, delay).await;
        let err = provider(Kind::Cloud, url)
            .stream(question(), CancellationToken::new(), |_| Ok(()))
            .await
            .unwrap_err()
            .to_string();
        assert!(err.contains(expected), "{err}");
    }
}

#[tokio::test]
async fn t09_explicit_single_round_context_has_fixed_roles_and_size() -> Result<()> {
    let mut prompt = question();
    assert_eq!(
        prompt.body("test", Kind::Cloud)?["messages"]
            .as_array()
            .unwrap()
            .len(),
        2
    );
    prompt.previous = Some(Exchange {
        question: "什么是 DNS".into(),
        answer: "域名系统".into(),
    });
    let (url, request) = server(200, "{\"done\":true,\"message\":{\"content\":\"OK\"}}\n", 0).await;
    provider(Kind::Local, url)
        .stream(prompt, CancellationToken::new(), |_| Ok(()))
        .await?;
    let data = request.await?;
    let body: Value = serde_json::from_str(data.split_once("\r\n\r\n").unwrap().1)?;
    let messages = body["messages"].as_array().unwrap();
    assert_eq!(messages.len(), 4);
    assert_eq!(messages[1], json!({"role":"user","content":"什么是 DNS"}));
    assert_eq!(
        messages[2],
        json!({"role":"assistant","content":"域名系统"})
    );
    assert_eq!(messages[3]["content"], "你好");

    let mut invalid = question();
    invalid.previous = Some(Exchange {
        question: "q".into(),
        answer: "a".repeat(8192),
    });
    assert!(invalid.body("test", Kind::Cloud).is_err());
    invalid.purpose = Purpose::Plan;
    invalid.previous = Some(Exchange {
        question: "q".into(),
        answer: "a".into(),
    });
    assert!(invalid.body("test", Kind::Local).is_err());
    Ok(())
}

// Explicit opt-in only. No workspace metadata, previous turns or cloud credentials.
#[tokio::test]
#[ignore = "requires a running local Ollama with the specified model"]
async fn live_ollama_stream() -> Result<()> {
    let model = std::env::var("NEXUS_OLLAMA_MODEL")?;
    let provider = Provider::new(Service {
        kind: Kind::Local,
        endpoint: "http://127.0.0.1:11434".into(),
        model: model.clone(),
        timeout: 120,
    }, None)?;
    assert!(provider.models().await?.contains(&model), "model not installed");
    let mut prompt = question();
    prompt.question = "请只回复数字 42。".into();
    let mut output = String::new();
    let mut chunks = 0;
    provider.stream(prompt, CancellationToken::new(), |piece| {
        chunks += 1;
        output.push_str(&piece);
        Ok(())
    }).await?;
    assert!(!output.trim().is_empty(), "empty streamed answer");
    println!("local model returned {chunks} chunks, {} characters", output.chars().count());
    Ok(())
}

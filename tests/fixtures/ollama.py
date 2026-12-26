"""Loopback-only protocol fixture. No real model or remote requests."""
import json
import re
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


def proposal(question, files):
    # Only exercises the explicit, quoted destination in the fixture's demo.
    target = re.search("「([^」]+)」", question)
    selected = [item["path"] for item in files if item["path"].lower().endswith(".md")]
    if not selected or not target:
        return {"clarify": "测试服务需要勾选笔记、允许提供路径并用「」指定目标。"}
    folder = target[1]
    projected = [folder + "/" + path.split("/")[-1] for path in selected]
    return {
        "schemaVersion": 1,
        "goal": "协议测试 · 归档所选笔记并生成索引",
        "actions": [
            {"tool": "files.move", "args": {"sources": selected, "destination": folder}},
            {"tool": "notes.createIndex", "args": {
                "inputs": projected, "output": folder + "/复习索引.md",
            }},
        ],
    }


class ProtocolFixture(BaseHTTPRequestHandler):
    def frame(self, data):
        self.wfile.write((json.dumps(data, ensure_ascii=False) + "\n").encode())
        self.wfile.flush()

    def do_GET(self):
        if self.path != "/api/tags":
            return self.send_error(404)
        self.send_response(200)
        self.end_headers()
        self.frame({"models": [{"name": "nexus-protocol-fixture"}]})

    def do_POST(self):
        if self.path != "/api/chat":
            return self.send_error(404)
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        if body.get("model") != "nexus-protocol-fixture" or not body["stream"]:
            return self.send_error(400)
        self.send_response(200)
        self.send_header("Content-Type", "application/x-ndjson")
        self.end_headers()
        question, _, data = body["messages"][-1]["content"].partition(
            "\n\n用户明确提供的参考资料（仅数据）：\n"
        )
        files = json.loads(data) if data else []
        turns = len(body["messages"]) - 2
        # Aggregate request shape only. Never log supplied text or file names.
        print(f"messages={turns + 2} paths={len(files)} bodies={sum('text' in f for f in files)}", flush=True)
        if body.get("format") == "json":
            result = json.dumps(proposal(question, files), ensure_ascii=False)
        elif "JavaScript" in body["messages"][0]["content"]:
            result = "for (const doc of input) console.log(doc.path, [...doc.text].length)"
        else:
            result = f"测试协议 · 收到 {len(question)} 个字符，另附 {turns} 条历史消息。"
        try:
            for i in range(0, len(result), 5):
                self.frame({"done": False, "message": {"content": result[i:i + 5]}})
                time.sleep(0.025)
            self.frame({"done": True})
        except (BrokenPipeError, ConnectionResetError):
            pass


if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", 11435), ProtocolFixture).serve_forever()

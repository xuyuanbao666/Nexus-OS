"""Loopback-only protocol fixture. No real model or remote requests."""
import json
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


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
        question = body["messages"][-1]["content"]
        if body.get("format") == "json":
            result = json.dumps({"clarify": "测试服务已收到计划请求。"}, ensure_ascii=False)
        elif "JavaScript" in body["messages"][0]["content"]:
            result = "for (const doc of input) console.log(doc.path, [...doc.text].length)"
        else:
            result = f"测试协议 · 收到 {len(question)} 个字符"
        for i in range(0, len(result), 3):
            self.frame({"done": False, "message": {"content": result[i:i + 3]}})
            time.sleep(0.06)
        self.frame({"done": True})


if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", 11435), ProtocolFixture).serve_forever()

"""在新的临时 Unity 工程里安装包、导入示例并用回环 HTTP 验证中断和播放。"""
import argparse
import base64
import json
import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import shutil
import socket
import subprocess
import tempfile
import threading
import time

package = Path(__file__).resolve().parent.parent
stories = []


class LocalFixture(BaseHTTPRequestHandler):
    def do_POST(self):
        assert self.path == "/api/prepare"
        assert self.headers.get_content_type() == "application/json"
        data = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        assert data["skills"] == ["pulse"]
        assert data["pins"] == [{"shot": 2, "actor": "leaf", "action": "pulse"}]
        assert data["skillSeconds"] == {"pulse": .5}
        stories.append(data["story"])
        if data["story"] == "旧请求":
            time.sleep(1.25)
        reply = dict(version=1, fps=30, frames=30, cast=data["cast"], skills=data["skills"], cues=[
            dict(frame=0, frames=15, actor="river", target="leaf", action="speak",
                 text=data["story"], pcm=base64.b64encode(b"\x00\x80\xff\x7f" + b"\0" * 23996).decode()),
            dict(frame=15, frames=15, actor="leaf", target="river", action="skill",
                 skill="pulse", text="接好了", pcm="")
        ])
        body = json.dumps(reply, ensure_ascii=False).encode()
        try:
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            pass  # 第一个请求应被主动取消。


def verify(editor, root, director, sandbox):
    folder = Path(tempfile.mkdtemp(prefix="NpcSandbox-", dir=root))
    print(folder, flush=True)
    for part in ("Assets", "Packages", "ProjectSettings"):
        (folder / part).mkdir()
    (folder / "ProjectSettings/ProjectVersion.txt").write_text("m_EditorVersion: 6000.2.6f2\n", encoding="utf-8")
    modules = json.loads((package / "package.json").read_text("utf-8"))["dependencies"]
    manifest = {"dependencies": {**modules, "com.director.npc-sandbox": "file:" + package.as_posix()}}
    if director:
        # 在临时工程副本编译宿主源码，只复制此次测试需要的着色器。
        local = folder / "Packages/com.cinematic.director"
        local.mkdir()
        shutil.copyfile(director / "package.json", local / "package.json")
        for src in (director / "Runtime").rglob("*"):
            if src.suffix in (".cs", ".asmdef", ".shader", ".cginc", ".hlsl"):
                target = local / src.relative_to(director)
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(src, target)
        bridge = package.parent / "SkillStudio"
        manifest["dependencies"]["com.director.npc-skill-studio"] = "file:" + bridge.as_posix()
        shutil.copyfile(bridge / "Verification~/CheckSkills.cs", folder / "Assets/CheckSkills.cs")
    (folder / "Packages/manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
    shutil.copytree(package / "Samples~/FirstTake", folder / "Assets/FirstTake")
    shutil.copyfile(package / "Verification~/CheckPlayer.cs", folder / "Assets/CheckPlayer.cs")
    log = folder / "check.log"
    app = None
    with ThreadingHTTPServer(("127.0.0.1", 0), LocalFixture) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        endpoint = "http://127.0.0.1:" + str(server.server_port) + "/api/prepare"
        (folder / "endpoint.txt").write_text(endpoint, encoding="utf-8")
        try:
            if sandbox:
                with socket.socket() as vacant:
                    vacant.bind(("127.0.0.1", 0))
                    port = vacant.getsockname()[1]
                shutil.copyfile(sandbox / "examples/moon.take.json", folder / "source.take.json")
                url = f"http://127.0.0.1:{port}/api/prepare"
                (folder / "sandbox.txt").write_text(url, encoding="utf-8")
                app = subprocess.Popen(["node", "server.mjs"], cwd=sandbox,
                                       env={**os.environ, "NPC_PORT": str(port)},
                                       creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0)
            result = subprocess.run([
                editor, "-batchmode", "-nographics", "-job-worker-count", "2",
                "-projectPath", str(folder), "-logFile", str(log), "-executeMethod", "CheckPlayer.Enter"
            ], cwd=folder, timeout=420, creationflags=subprocess.BELOW_NORMAL_PRIORITY_CLASS if os.name == "nt" else 0)
        finally:
            if app:
                app.terminate()
                app.wait(timeout=15)
            server.shutdown()
    text = log.read_text(encoding="utf-8", errors="replace")
    if (result.returncode or "NPC_TEST_OK" not in text or stories != ["旧请求", "新请求"] or
            director and "NPC_TEST_SKILLS_OK" not in text or sandbox and "NPC_TEST_REVISE_OK" not in text):
        print(text[-4500:])
        raise SystemExit(f"检查未通过，详见 {log}，收到的请求为 {stories}")
    print("\n".join(line for line in text.splitlines() if "NPC_TEST" in line))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("editor", help="Unity 可执行文件路径")
    parser.add_argument("--root", help="已有的临时目录，程序会创建独立子目录")
    parser.add_argument("--director", type=Path, help="同时验证选装桥，填写 com.cinematic.director 的本地包路径")
    parser.add_argument("--sandbox", type=Path, help="另启本机随机端口，实测沙盒的单镜修改和语音合成")
    args = parser.parse_args()
    verify(args.editor, args.root, args.director, args.sandbox)

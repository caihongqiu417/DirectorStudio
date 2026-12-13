"""Cache approved Poly Haven CC0 sources outside the project. Standard Python + curl."""
import concurrent.futures
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent.parent
CACHE = Path(os.environ.get("ZAOJING_CACHE", Path(tempfile.gettempdir()) / "Zaojing-dev"))
RECIPES = json.loads((ROOT / "tools/sources.json").read_text(encoding="utf8"))
UA = "Zaojing-MapStudio/0.1"

def fetch(url, out, digest=None):
    source = urlparse(url)
    if source.scheme != "https" or source.hostname not in {"api.polyhaven.com", "dl.polyhaven.org", "dl.polyhaven.com"}:
        raise ValueError(f"Unexpected origin {source.hostname}")
    if out.exists() and (not digest or hashlib.md5(out.read_bytes()).hexdigest() == digest):
        return out
    out.parent.mkdir(parents=True, exist_ok=True)
    partial = out.with_suffix(out.suffix + ".part")
    subprocess.run(["curl", "-fsSL", "--proto", "=https", "--max-time", "100",
                    "--retry", "3", "--retry-delay", "1", "--connect-timeout", "15",
                    "-A", UA, url, "-o", str(partial)], check=True)
    if digest and hashlib.md5(partial.read_bytes()).hexdigest() != digest:
        raise ValueError(f"Checksum mismatch for {url}")
    partial.replace(out)
    return out

def source(key):
    if not re.fullmatch(r"[a-zA-Z0-9_-]+", key):
        raise ValueError("Invalid asset key")
    path = fetch("https://api.polyhaven.com/files/" + key, CACHE / "files" / (key + ".json"))
    return json.loads(path.read_text(encoding="utf8"))

def download(spec):
    group, alias, code = spec
    folder = CACHE / "raw" / group / alias
    files = source(code)
    requests = {}
    if group == "textures":
        for channel, choices in {"base":["Diffuse","Color"], "normal":["nor_gl"], "rough":["Rough"], "ao":["AO"]}.items():
            for name in choices:
                if name in files and "1k" in files[name]:
                    choice = files[name]["1k"]
                    requests[channel] = choice.get("jpg") or choice["png"]
                    break
        if "base" not in requests:
            raise ValueError(f"Missing albedo {list(files.keys())}")
    elif group == "skies":
        requests["sky"] = files["hdri"]["2k"]["hdr"]
    else:
        GLTF = files["gltf"]["1k"]["gltf"]
        requests["model.gltf"] = GLTF
        requests.update(GLTF["include"])
        if sum(item["size"] for item in requests.values()) > 90_000_000:
            raise ValueError("Choose a more efficient source model")
    index = {}
    for path, item in requests.items():
        key = hashlib.sha256(item["url"].encode()).hexdigest()[:12]
        local = fetch(item["url"], folder / key, item["md5"])
        index[path] = dict(file=local.name, url=item["url"], md5=item["md5"])
    (folder / "index.json").write_text(json.dumps(index, indent=2), encoding="utf8")
    print(f"{group} {alias}  {len(index)} files", flush=True)

if __name__ == "__main__":
    for cat in ("models", "textures", "hdris"):
        fetch(f"https://api.polyhaven.com/assets?t={cat}", CACHE / "catalog" / (cat + ".json"))
    jobs = [(group, alias, code) for group, items in RECIPES.items() for alias, code in items.items()]
    errors = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        tasks = {pool.submit(download, spec): spec for spec in jobs}
        for future in concurrent.futures.as_completed(tasks):
            if future.exception():
                errors.append((tasks[future], str(future.exception())))
                print("FAILED", errors[-1], flush=True)
    if errors:
        raise SystemExit(f"Incomplete downloads: {len(errors)}")

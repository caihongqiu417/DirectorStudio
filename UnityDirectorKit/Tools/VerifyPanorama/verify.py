"""Exercise the production Win64 camera in two independent Player processes."""
import argparse
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--unity", type=Path, required=True)
    parser.add_argument("--host", type=Path, required=True)
    args = parser.parse_args()
    host = args.host.resolve()
    (host / "Assets").mkdir(parents=True, exist_ok=True)
    shutil.copy2(HERE / "SkyCheck.cs.txt", host / "Assets/SkyCheck.cs")
    player = host / "Out/Director.exe"
    subprocess.run([sys.executable, str(ROOT / "Tools/build_client.py"), "--unity", str(args.unity),
                    "--host", str(host), "--out", str(player)], check=True, timeout=900)
    folder = Path(tempfile.mkdtemp(prefix="sky-", dir=host))
    receipts = []
    for phase in ("author", "reopen"):
        subprocess.run([str(player), "-batchmode", "-force-d3d11", "-director-workspace", str(folder),
                        "-audit-sky", phase, "-logFile", str(folder / (phase + ".log"))],
                       cwd=host, timeout=150, check=True)
        receipts.append(json.loads((folder / (phase + ".json")).read_text(encoding="utf8")))
    for field in ("skyName", "selectedSourceBytes", "restored"):
        assert receipts[0][field] == receipts[1][field], field
    print(folder)


if __name__ == "__main__":
    main()

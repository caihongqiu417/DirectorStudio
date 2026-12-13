"""Capture, measure and independently cross-check full clips in one command."""
import argparse
from pathlib import Path
from sample import sample
from audit import evaluate
from verify import verify

if __name__=="__main__":
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument("files",nargs="+",type=Path)
    cli.add_argument("--prop",help="Object ID when a package contains multiple animated objects")
    args=cli.parse_args()
    capture=sample(args.files,args.prop)
    audit=evaluate(capture)
    result=verify(audit)
    print(result/"frames.csv")

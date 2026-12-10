"""Make Blender binary FBX source paths portable, retaining every animation and geometry array byte for byte."""
import argparse
import hashlib
from pathlib import Path
import re
import struct

ABSOLUTE = re.compile(rb"^(?:[a-zA-Z]:[\\/]|/(?:home|Users|mnt)/|\\\\[^\\/]+[\\/])")
SIZES = {b"Y":2,b"C":1,b"F":4,b"D":8,b"I":4,b"L":8}
LENGTH = struct.Struct("<I")


def rewrite(data):
    if not data.startswith(b"Kaydara FBX Binary  \x00\x1a\x00"):
        raise ValueError("Expected binary FBX")
    version = LENGTH.unpack_from(data,23)[0]
    record = struct.Struct("<QQQB" if version>=7500 else "<IIIB")
    output = bytearray(data[:27])
    payload = hashlib.sha256()
    counts = {"paths":0,"nodes":0,"arrays":0}

    def nodes(offset):
        while True:
            end,count,prop_bytes,name_bytes = record.unpack_from(data,offset)
            if end==0:
                if any(data[offset:offset+record.size]):
                    raise ValueError("Invalid end record")
                output.extend(data[offset:offset+record.size])
                payload.update(b"END")
                return offset+record.size
            header=len(output)
            output.extend(bytes(record.size))
            at=offset+record.size
            name=data[at:at+name_bytes]
            output.extend(name)
            payload.update(b"NODE"+bytes([name_bytes])+name+struct.pack("<Q",count))
            counts["nodes"]+=1
            at+=name_bytes
            start=at
            start_out=len(output)
            for _ in range(count):
                first=at
                kind=data[at:at+1]
                at+=1
                if kind in SIZES:
                    at+=SIZES[kind]
                elif kind in (b"f",b"d",b"l",b"i",b"b",b"c"):
                    at+=12+LENGTH.unpack_from(data,at+8)[0]
                    counts["arrays"]+=1
                elif kind in (b"S",b"R"):
                    size=LENGTH.unpack_from(data,at)[0]
                    at+=4+size
                    if kind==b"S":
                        value=data[at-size:at]
                        if ABSOLUTE.match(value):
                            if name not in (b"FileName",b"Filename",b"RelativeFilename",b"P"):
                                raise ValueError("Review unexpected path field "+repr(name))
                            leaf=re.split(rb"[\\/]",value)[-1]
                            if not leaf: raise ValueError("Unexpected directory-valued property")
                            encoded=kind+LENGTH.pack(len(leaf))+leaf
                            output.extend(encoded)
                            payload.update(encoded)
                            counts["paths"]+=1
                            continue
                else:
                    raise ValueError("Unknown FBX property "+repr(kind))
                raw=memoryview(data)[first:at]
                output.extend(raw)
                payload.update(raw)
            if at-start!=prop_bytes: raise ValueError("Invalid property list")
            nbytes=len(output)-start_out
            if at<end: at=nodes(at)
            if at!=end: raise ValueError("Invalid child boundary")
            record.pack_into(output,header,len(output),count,nbytes,name_bytes)
            offset=at

    footer=nodes(27)
    # The Blender footer has a 16-byte file ID, four reserved bytes and padding to the version.
    suffix=data[-140:]
    padding=data[footer+20:-140]
    if not 1<=len(padding)<=16 or any(padding) or LENGTH.unpack_from(suffix)[0]!=version:
        raise ValueError("Review unfamiliar footer layout")
    output.extend(data[footer:footer+20])
    output.extend(bytes(16-len(output)%16))
    output.extend(suffix)
    return bytes(output),payload.hexdigest(),counts


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("package",type=Path)
    parser.add_argument("--apply",action="store_true",help="update this public copy after validating each file")
    args=parser.parse_args()
    for file in sorted(args.package.rglob("*.fbx")):
        original=file.read_bytes()
        candidate,digest,counts=rewrite(original)
        repeated,verified,after=rewrite(candidate)
        if verified!=digest or repeated!=candidate or after["paths"]!=0:
            raise RuntimeError("FBX structural verification failed: "+file.name)
        if args.apply and counts["paths"]:
            temporary=file.with_suffix(".fbx.portable")
            temporary.write_bytes(candidate)
            temporary.replace(file)
        print(file.name,counts,"semantic SHA-256",digest,flush=True)


if __name__=="__main__":main()

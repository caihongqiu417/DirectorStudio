using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;

// Existing destination preflight. Never follows a path inside a package,
// extracts an attachment, deserializes a track or grants playback approval.
internal static class SaveGuard
{
    const string Document = "project.director", Manifest = "package.sha256";
    const long MaxDocument = 256L << 20, MaxManifest = 4L << 20;
    static InvalidDataException Invalid() =>
        new InvalidDataException("已有工程的格式或清单无法确认，请保留原件并换用新文件名。");
    static void Check(bool ok) { if (!ok) throw Invalid(); }

    // Use in the linked reader before checking the canonical signed envelope.
    internal static bool HasTopLevelArm(string json)
    {
        using var input = new StringReader(json);
        return new Scan(input).Read(false);
    }

    internal static void RequireOrdinary(string path, bool packed, Action<string> checkName = null)
    {
        using var file = File.OpenRead(path);
        bool linked;
        try {
            if (packed) linked = ReadPackage(file, checkName);
            else {
                Check(file.Length > 0 && file.Length <= MaxDocument);
                linked = ReadDocument(file, file.Length);
            }
        }
        catch (DecoderFallbackException) { throw Invalid(); }
        if (linked) throw new InvalidDataException("请保留原联动作品，从作品包打开或另存到新文件。");
    }

    // ProjectFiles accepts UTF-8 and BOM-marked Unicode. Choose strict
    // decoders explicitly so a truncated code unit cannot become U+FFFD.
    static bool ReadDocument(Stream input, long length)
    {
        using var bounded = new Content(input, length);
        var b = bounded.Prefix;
        Encoding enc = new UTF8Encoding(false, true);
        if (b[0] == 0xff && b[1] == 0xfe)
            enc = b[2] == 0 && b[3] == 0 ? (Encoding)new UTF32Encoding(false,false,true) : new UnicodeEncoding(false,false,true);
        else if (b[0] == 0xfe && b[1] == 0xff) enc = new UnicodeEncoding(true,false,true);
        else if (b[0] == 0 && b[1] == 0 && b[2] == 0xfe && b[3] == 0xff) enc = new UTF32Encoding(true,false,true);
        using var reader = new StreamReader(bounded, enc, false, 8192, true);
        return new Scan(reader).Read(true);
    }

    // Buffer the first four bytes even for non-seekable ZIP streams and
    // reject a mismatch between actual bytes and the declared size.
    sealed class Content : Stream
    {
        readonly Stream source;
        readonly long length;
        internal readonly byte[] Prefix = new byte[4];
        long position;
        internal Content(Stream source, long length)
        {
            this.source = source;
            this.length = length;
            Check(length >= 4);
            for (int k = 0; k < 4; k++) {
                int ch = source.ReadByte();
                Check(ch >= 0);
                Prefix[k] = (byte)ch;
            }
        }
        public override int Read(byte[] buf, int offset, int count)
        {
            if (count == 0) return 0;
            if (position < 4) {
                int n = Math.Min(count, 4 - (int)position);
                Array.Copy(Prefix, (int)position, buf, offset, n);
                position += n;
                return n;
            }
            if (position == length) { Check(source.ReadByte() == -1); return 0; }
            int read = source.Read(buf, offset, (int)Math.Min(length-position, count));
            Check(read > 0);
            position += read;
            return read;
        }
        public override bool CanRead => true;
        public override bool CanWrite => false;
        public override bool CanSeek => false;
        public override long Length => length;
        public override long Position { get => position; set => throw new NotSupportedException(); }
        public override void Flush() {}
        public override void SetLength(long n) => throw new NotSupportedException();
        public override long Seek(long n, SeekOrigin origin) => throw new NotSupportedException();
        public override void Write(byte[] b,int off,int n) => throw new NotSupportedException();
    }

    static bool ReadPackage(Stream file, Action<string> checkName)
    {
        using var zip = new ZipArchive(file, ZipArchiveMode.Read, true);
        Check(zip.Entries.Count <= 8192);
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var entries = new Dictionary<string, ZipArchiveEntry>(StringComparer.Ordinal);
        long total = 0;
        foreach (var item in zip.Entries) {
            string name = item.FullName;
            Check(name.Length > 0 && name.Length <= 220 && seen.Add(name));
            Check((item.ExternalAttributes & 0x400) == 0 && ((item.ExternalAttributes >> 16)&0xf000) != 0xa000);
            Check(!name.Contains("\\") && !name.Contains(":") && name[0] != '/' && !name.Contains("//"));
            foreach (string part in name.Split('/'))
                Check(part == part.Trim() && !part.EndsWith(".", StringComparison.Ordinal));
            Check(item.Length >= 0 && item.Length <= (1L<<30));
            total += item.Length;
            Check(total <= (4L<<30));
            if (name.EndsWith("/", StringComparison.Ordinal)) {
                Check(item.Length == 0 && (name == "Models/" || name == "Motions/" || name == "Media/" ||
                    name == "LookMedia/" || name == "Environments/" || name == "Credits/"));
                continue;
            }
            if (name != Document && name != Manifest && name != "作品说明.txt") {
                Check(name.IndexOf('/') > 0 && name.IndexOf('/') == name.LastIndexOf('/'));
                Check(!name.EndsWith(".director", StringComparison.OrdinalIgnoreCase));
            }
            checkName?.Invoke(name);
            if (name == "作品说明.txt" || name.StartsWith("Credits/", StringComparison.Ordinal))
                Check(item.Length <= MaxManifest);
            entries.Add(name, item);
        }
        Check(entries.TryGetValue(Document, out var doc) && doc.Length <= MaxDocument);
        using (var data = doc.Open()) if (ReadDocument(data, doc.Length)) return true;
        // Old native projects can omit the manifest. If supplied, require
        // exactly one digest per file and verify the bytes without extraction.
        if (!entries.TryGetValue(Manifest, out var list)) {
            Check(!seen.Contains(Manifest));
            return false;
        }
        entries.Remove(Manifest);
        Check(list.Length <= MaxManifest);
        using var raw = list.Open();
        using var limited = new Content(raw, list.Length);
        using var reader = new StreamReader(limited, new UTF8Encoding(true,true), false);
        var buffer = new byte[65536];
        string line;
        while ((line = reader.ReadLine()) != null) {
            Check(line.Length >= 67 && line[64] == ' ' && line[65] == ' ');
            string name = line.Substring(66);
            Check(entries.TryGetValue(name, out var item));
            entries.Remove(name);
            using var contents = item.Open();
            using var sha = SHA256.Create();
            long size = 0;
            int n;
            while ((n = contents.Read(buffer, 0, buffer.Length)) > 0) {
                size += n;
                Check(size <= item.Length);
                sha.TransformBlock(buffer, 0, n, buffer, 0);
            }
            Check(size == item.Length);
            sha.TransformFinalBlock(buffer, 0, 0);
            string hash = BitConverter.ToString(sha.Hash).Replace("-", "").ToLowerInvariant();
            Check(hash == line.Substring(0,64));
        }
        Check(entries.Count == 0);
        return false;
    }

    // A bounded streaming grammar avoids materializing long animation arrays.
    sealed class Scan
    {
        readonly TextReader reader;
        int ch;
        bool linked;
        int required, liveNames;
        internal Scan(TextReader reader) { this.reader = reader; Next(); }
        void Next() { ch = reader.Read(); }
        bool Eat(int c) { if (ch != c) return false; Next(); return true; }
        void Space() { while (ch == ' ' || ch == 9 || ch == 10 || ch == 13) Next(); }
        bool Digit => ch >= '0' && ch <= '9';

        internal bool Read(bool document)
        {
            Eat(0xfeff);
            Space();
            Check(ch == '{');
            Object(1, document);
            Space();
            Check(ch == -1 && (!document || linked || required == 255));
            return linked;
        }
        void Object(int depth, bool document)
        {
            Check(depth <= 128 && Eat('{'));
            Space();
            if (Eat('}')) return;
            var names = new HashSet<string>(StringComparer.Ordinal);
            int saved = liveNames;
            do {
                Space();
                string key = Text(true);
                liveNames += key.Length + 1;
                Check(liveNames <= 65536 && names.Add(key));
                Space(); Check(Eat(':')); Space();
                if (depth == 1 && key == "cineArm") linked = true;
                if (document) {
                    switch (key) {
                        case "stage": Check(ch == '{'); required |= 1; break;
                        case "shots": Check(ch == '['); required |= 2; break;
                        case "actors": Check(ch == '['); required |= 4; break;
                        case "props": Check(ch == '['); required |= 8; break;
                        case "dialogue": Check(ch == '['); required |= 16; break;
                    }
                }
                if (document && (key == "version" || key == "fps" || key == "duration")) {
                    int n = 0;
                    Check(Digit && ch != '0');
                    do {
                        int digit = ch - '0';
                        Check(n <= (int.MaxValue-digit)/10);
                        n = n*10 + digit;
                        Next();
                    } while (Digit);
                    Check(key == "version" ? n == 1 : key != "fps" || n <= 120);
                    required |= key == "version" ? 32 : key == "fps" ? 64 : 128;
                } else Value(depth+1);
                Space();
            } while (Eat(','));
            Check(Eat('}'));
            liveNames = saved;
        }
        void Value(int depth)
        {
            Check(depth <= 128);
            if (ch == '{') { Object(depth, false); return; }
            if (Eat('[')) {
                Space();
                if (Eat(']')) return;
                do { Space(); Value(depth+1); Space(); } while (Eat(','));
                Check(Eat(']'));
                return;
            }
            if (ch == '"') { Text(false); return; }
            if (ch == 't' || ch == 'f' || ch == 'n') {
                foreach (char c in ch == 't' ? "true" : ch == 'f' ? "false" : "null") Check(Eat(c));
                return;
            }
            Eat('-');
            if (!Eat('0')) Digits();
            if (Eat('.')) Digits();
            if (Eat('e') || Eat('E')) { if (!Eat('+')) Eat('-'); Digits(); }
        }
        void Digits() { Check(Digit); do Next(); while (Digit); }
        string Text(bool key)
        {
            Check(Eat('"'));
            var text = key ? new StringBuilder() : null;
            bool high = false;
            while (ch != '"') {
                Check(ch >= 0x20);
                char c = (char)ch; Next();
                if (c == '\\') {
                    if (Eat('u')) {
                        int code = 0;
                        for (int i = 0; i < 4; i++) {
                            int d = Digit ? ch-'0' : ch >= 'A' && ch <= 'F' ? ch-'A'+10 :
                                ch >= 'a' && ch <= 'f' ? ch-'a'+10 : -1;
                            Check(d >= 0);
                            code = code*16 + d; Next();
                        }
                        c = (char)code;
                    } else {
                        int i = "\"\\/bfnrt".IndexOf((char)ch);
                        Check(i >= 0);
                        c = "\"\\/\b\f\n\r\t"[i]; Next();
                    }
                }
                Check(high == char.IsLowSurrogate(c));
                high = char.IsHighSurrogate(c);
                if (key) { Check(text.Length < 4096); text.Append(c); }
            }
            Check(!high);
            Next();
            return text?.ToString();
        }
    }
}

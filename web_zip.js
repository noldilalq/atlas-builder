// ZIP32 for catalog downloads. Each gzip input must be one default gzipSync member.
function buildZip(entries) {
    if (entries.length >= 0xffff) throw new RangeError("ZIP64 entry count");

    const encoder = new TextEncoder();
    const files = [];
    const directory = [];
    let offset = 0;
    let directorySize = 0;

    const table = new Uint32Array(256);
    for (let i = 0; i < table.length; i++) {
        let value = i;
        for (let bit = 0; bit < 8; bit++) {
            value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0);
        }
        table[i] = value;
    }

    function crc32(bytes) {
        let crc = 0xffffffff;
        for (let i = 0; i < bytes.length; i++) {
            crc = (crc >>> 8) ^ table[(crc ^ bytes[i]) & 255];
        }
        return ~crc >>> 0;
    }

    for (const { name, bytes, gzip } of entries) {
        if (typeof name !== "string" || name.length > 65535 ||
            /[^ -~]|[\\:]/.test(name) ||
            name.split("/").some(part => !part || part === "." || part === "..")) {
            throw new RangeError("Invalid ZIP path");
        }

        const path = encoder.encode(name);
        let data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
        let size = data.length;
        let crc;
        if (gzip) {
            // ZIP method 8 uses the same raw DEFLATE payload, CRC32 and original size.
            if (size < 20 || data[0] !== 31 || data[1] !== 139 || data[2] !== 8 || data[3] !== 0) {
                throw new Error("Expected a standard gzip header for " + name);
            }
            const footer = new DataView(data.buffer, data.byteOffset + size - 8, 8);
            crc = footer.getUint32(0, true);
            size = footer.getUint32(4, true);
            data = data.subarray(10, -8);
        } else {
            crc = crc32(data);
        }

        if (size >= 0xffffffff || offset + 30 + path.length + data.length >= 0xffffffff) {
            throw new RangeError("ZIP64 file size");
        }
        const local = new DataView(new ArrayBuffer(30));
        local.setUint32(0, 0x04034b50, true);
        local.setUint16(4, 20, true);
        local.setUint16(8, gzip ? 8 : 0, true);
        local.setUint16(12, 0x21, true); // 1980-01-01, fixed for reproducible downloads
        local.setUint32(14, crc, true);
        local.setUint32(18, data.length, true);
        local.setUint32(22, size, true);
        local.setUint16(26, path.length, true);
        files.push(local, path, data);

        const central = new DataView(new ArrayBuffer(46));
        central.setUint32(0, 0x02014b50, true);
        central.setUint16(4, 20, true);
        // The fields from version-needed through extra-field length are identical.
        new Uint8Array(central.buffer, 6, 26).set(new Uint8Array(local.buffer, 4));
        central.setUint32(42, offset, true);
        directory.push(central, path);
        directorySize += central.byteLength + path.length;
        offset += local.byteLength + path.length + data.length;
    }

    if (offset + directorySize >= 0xffffffff) throw new RangeError("ZIP64 archive size");
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, entries.length, true);
    end.setUint16(10, entries.length, true);
    end.setUint32(12, directorySize, true);
    end.setUint32(16, offset, true);
    return new Blob([...files, ...directory, end], { type: "application/zip" });
}

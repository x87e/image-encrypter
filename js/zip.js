/* Store byte arrays in a standard, UTF-8 ZIP with no external dependencies. */
globalThis.createSiteZip = (files) => {
  'use strict';

  const encoder = new TextEncoder();
  const contents = [];
  const directory = [];
  const flags = 0x0800;
  const dosDate = 0x0021;
  let offset = 0;
  let directorySize = 0;

  for (const [path, bytes] of files) {
    const name = encoder.encode(path);
    const checksum = ImageFileFormat.crc32(bytes);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, flags, true);
    local.setUint16(12, dosDate, true);
    local.setUint32(14, checksum, true);
    local.setUint32(18, bytes.length, true);
    local.setUint32(22, bytes.length, true);
    local.setUint16(26, name.length, true);
    contents.push(local.buffer, name, bytes);

    const entry = new DataView(new ArrayBuffer(46));
    entry.setUint32(0, 0x02014b50, true);
    entry.setUint16(4, 20, true);
    entry.setUint16(6, 20, true);
    entry.setUint16(8, flags, true);
    entry.setUint16(14, dosDate, true);
    entry.setUint32(16, checksum, true);
    entry.setUint32(20, bytes.length, true);
    entry.setUint32(24, bytes.length, true);
    entry.setUint16(28, name.length, true);
    entry.setUint32(42, offset, true);
    directory.push(entry.buffer, name);
    offset += local.byteLength + name.length + bytes.length;
    directorySize += entry.byteLength + name.length;
  }

  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.size, true);
  end.setUint16(10, files.size, true);
  end.setUint32(12, directorySize, true);
  end.setUint32(16, offset, true);
  return new Blob([...contents, ...directory, end.buffer], { type: 'application/zip' });
};

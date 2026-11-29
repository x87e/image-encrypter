/* Online Image Encrypter PNG format. */
globalThis.ImageFileFormat = (() => {
  'use strict';

  const magic = Uint8Array.of(0x4f, 0x49, 0x45);
  const originalVersion = 1;
  const extendedVersion = 2;
  const headerSize = 16;
  const headerChannels = headerSize * 8;
  const saltSize = 16;
  const ivSize = 12;
  const tagSize = 16;
  const rounds = 600_000;
  const encoder = new TextEncoder();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
    let value = index;
    for (let bit = 0; bit < 8; bit++) {
      value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0);
    }
    return value;
  });

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (const byte of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 0xff];
    return (crc ^ 0xffffffff) >>> 0;
  }

  function view(bytes) {
    return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  function channelIndex(channel) {
    return Math.floor(channel / 3) * 4 + (channel % 3);
  }

  function writeBytes(rgba, bytes, start, bits) {
    const mask = (1 << bits) - 1;
    let channel = start;
    let pending = 0;
    let available = 0;
    for (const byte of bytes) {
      pending = (pending << 8) | byte;
      available += 8;
      while (available >= bits) {
        available -= bits;
        const index = channelIndex(channel++);
        rgba[index] = (rgba[index] & ~mask) | ((pending >>> available) & mask);
      }
    }
    if (available) {
      const shift = bits - available;
      const partialMask = mask & (mask << shift);
      const index = channelIndex(channel);
      rgba[index] = (rgba[index] & ~partialMask) | ((pending << shift) & partialMask);
    }
  }

  function readBytes(rgba, length, start, bits) {
    const mask = (1 << bits) - 1;
    const bytes = new Uint8Array(length);
    let channel = start;
    let pending = 0;
    let available = 0;
    for (let index = 0; index < length; index++) {
      while (available < 8) {
        pending = (pending << bits) | (rgba[channelIndex(channel++)] & mask);
        available += bits;
      }
      available -= 8;
      bytes[index] = pending >>> available;
    }
    return bytes;
  }

  function capacity(pixelCount, bits, name, encrypted) {
    const available = Math.floor((pixelCount * 3 - headerChannels) * bits / 8);
    const overhead = 2 + encoder.encode(name).length + (encrypted ? saltSize + ivSize + tagSize : 0);
    return available - overhead;
  }

  function requireCrypto() {
    if (!globalThis.crypto?.subtle) {
      throw new Error('Encryption requires a secure browser context. Open the local HTML in a current browser or use the site over HTTPS.');
    }
    return globalThis.crypto;
  }

  function requirePassphrase(passphrase) {
    if (typeof passphrase !== 'string' || passphrase.length === 0) throw new Error('Enter the passphrase.');
  }

  async function encryptionKey(crypto, passphrase, salt, usage) {
    const baseKey = await crypto.subtle.importKey('raw', encoder.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: rounds },
      baseKey, { name: 'AES-GCM', length: 256 }, false, [usage]);
  }

  function makeHeader(bits, encrypted, bodySize, checksum) {
    const header = new Uint8Array(headerSize);
    header.set(magic);
    header[3] = bits <= 2 ? originalVersion : extendedVersion;
    header[4] = bits;
    header[5] = Number(encrypted);
    const fields = view(header);
    fields.setUint32(8, bodySize);
    fields.setUint32(12, checksum);
    return header;
  }

  async function embed(rgba, { name, data, bits, encrypted, passphrase }) {
    if (!Number.isInteger(bits) || bits < 1 || bits > 4) throw new Error('Choose an image slider setting.');
    const nameBytes = encoder.encode(name);
    if (!nameBytes.length || nameBytes.length > 65535) throw new Error('Choose a file with a shorter name.');
    if (data.length > capacity(rgba.length / 4, bits, name, encrypted)) {
      throw new Error('This file exceeds the capacity of the selected cover and slider setting.');
    }
    const payload = new Uint8Array(2 + nameBytes.length + data.length);
    view(payload).setUint16(0, nameBytes.length);
    payload.set(nameBytes, 2);
    payload.set(data, 2 + nameBytes.length);

    let body = payload;
    let header;
    if (encrypted) {
      requirePassphrase(passphrase);
      const crypto = requireCrypto();
      const salt = crypto.getRandomValues(new Uint8Array(saltSize));
      const iv = crypto.getRandomValues(new Uint8Array(ivSize));
      const key = await encryptionKey(crypto, passphrase, salt, 'encrypt');
      body = new Uint8Array(saltSize + ivSize + payload.length + tagSize);
      header = makeHeader(bits, true, body.length, 0);
      const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: header }, key, payload);
      body.set(salt);
      body.set(iv, saltSize);
      body.set(new Uint8Array(ciphertext), saltSize + ivSize);
    } else {
      header = makeHeader(bits, false, body.length, crc32(body));
    }

    writeBytes(rgba, header, 0, 1);
    writeBytes(rgba, body, headerChannels, bits);
  }

  function inspect(rgba) {
    const channels = rgba.length / 4 * 3;
    if (channels < headerChannels) throw new Error('This image is too small to contain a file.');
    const header = readBytes(rgba, headerSize, 0, 1);
    if (!magic.every((byte, index) => header[index] === byte)) {
      throw new Error('No Online Image Encrypter file was detected. Select the original exported PNG.');
    }
    const version = header[3];
    if (version !== originalVersion && version !== extendedVersion) {
      throw new Error('This PNG uses a different format version. Open it with the app saved with the image.');
    }
    const bits = header[4];
    const validBits = version === originalVersion ? bits === 1 || bits === 2 : bits === 3 || bits === 4;
    const encrypted = header[5] === 1;
    const fields = view(header);
    const length = fields.getUint32(8);
    const checksum = fields.getUint32(12);
    const minimum = 3 + (encrypted ? saltSize + ivSize + tagSize : 0);
    const maximum = Math.floor((channels - headerChannels) * bits / 8);
    if (!validBits || header[5] > 1 || header[6] || header[7] ||
        (encrypted && checksum !== 0) || length < minimum || length > maximum) {
      throw new Error('The embedded file header is damaged. Try the original exported PNG.');
    }
    return { header, bits, encrypted, length, checksum };
  }

  async function extract(rgba, passphrase) {
    const { header, bits, encrypted, length, checksum } = inspect(rgba);
    let payload = readBytes(rgba, length, headerChannels, bits);
    if (encrypted) {
      requirePassphrase(passphrase);
      const crypto = requireCrypto();
      const salt = payload.subarray(0, saltSize);
      const iv = payload.subarray(saltSize, saltSize + ivSize);
      const ciphertext = payload.subarray(saltSize + ivSize);
      const key = await encryptionKey(crypto, passphrase, salt, 'decrypt');
      try {
        payload = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: header }, key, ciphertext));
      } catch (error) {
        if (error.name !== 'OperationError') throw error;
        throw new Error('The passphrase is incorrect or the embedded file is damaged.');
      }
    } else if (crc32(payload) !== checksum) {
      throw new Error('The embedded file is damaged. Try the original exported PNG.');
    }

    const nameLength = view(payload).getUint16(0);
    if (nameLength === 0 || nameLength + 2 > payload.length) throw new Error('The embedded filename is damaged.');
    try {
      return { name: decoder.decode(payload.subarray(2, nameLength + 2)), data: payload.subarray(nameLength + 2) };
    } catch {
      throw new Error('The embedded filename is damaged.');
    }
  }

  return { capacity, crc32, embed, inspect, extract };
})();

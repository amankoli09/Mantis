import { open } from 'node:fs/promises';

export class InputFileTooLargeError extends Error {
  constructor(file: string, kind: string, maxBytes: number) {
    super(`${kind} file too large: ${file} (limit ${maxBytes} bytes)`);
    this.name = 'InputFileTooLargeError';
  }
}

/** Read at most the limit plus one byte, including when a file grows while read. */
export async function readBoundedFile(file: string, kind: string, maxBytes: number): Promise<string> {
  const handle = await open(file, 'r');
  try {
    const chunks: Buffer[] = [];
    let size = 0;
    while (size <= maxBytes) {
      const buffer = Buffer.allocUnsafe(Math.min(64 * 1024, maxBytes + 1 - size));
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, null);
      if (bytesRead === 0) break;
      size += bytesRead;
      if (size > maxBytes) throw new InputFileTooLargeError(file, kind, maxBytes);
      chunks.push(buffer.subarray(0, bytesRead));
    }
    return Buffer.concat(chunks, size).toString('utf8');
  } finally {
    await handle.close();
  }
}

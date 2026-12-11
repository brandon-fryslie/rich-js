/** The descriptor writes a terminal program can make in the docs worker. */
export function writeSync(fd: number, bytes: Uint8Array, offset = 0, length = bytes.length - offset, position: null = null): number {
  const stream = fd === 1 ? process.stdout : fd === 2 ? process.stderr : undefined;
  if (stream === undefined) throw Object.assign(new Error(`EBADF: bad file descriptor, write (fd ${fd})`), { code: "EBADF" });
  if (position !== null) throw new RangeError("Terminal descriptor writes have no position");
  if (!Number.isInteger(offset) || !Number.isInteger(length) || offset < 0 || length < 0 || offset + length > bytes.length) {
    throw new RangeError("Write range is outside the buffer");
  }
  stream.write(bytes.subarray(offset, offset + length));
  return length;
}

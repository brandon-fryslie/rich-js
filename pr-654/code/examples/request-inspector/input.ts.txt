// [LAW:parse-dont-validate] Bound a record by its UTF-8 bytes before
// decoding. The newline may arrive in a later chunk than the final character.
export class Lines {
  private parts: Uint8Array[] = [];
  private length = 0;
  private add(bytes: Uint8Array) {
    if (!bytes.length) return;
    this.length += bytes.length;
    if (this.length > 1024 * 1024) throw new Error("JSONL record exceeds 1 MiB");
    // The file reader reuses its buffer on the next poll.
    this.parts.push(Buffer.from(bytes));
  }
  private take() {
    const row = Buffer.concat(this.parts, this.length).toString("utf8");
    this.parts = [];
    this.length = 0;
    return row;
  }
  read(bytes: Uint8Array) {
    const lines = [];
    let start = 0;
    for (let i = bytes.indexOf(10); i !== -1; i = bytes.indexOf(10, start)) {
      this.add(bytes.subarray(start, i));
      lines.push(this.take());
      start = i + 1;
    }
    this.add(bytes.subarray(start));
    return lines;
  }
  end() {
    return this.length ? [this.take()] : [];
  }
}

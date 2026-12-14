import { StringDecoder } from "node:string_decoder";

// [LAW:effects-at-boundaries] One incomplete record can cross any number of
// reads. Only the finite end of a pipe commits an unterminated last line.
export class Lines {
  private decoder = new StringDecoder("utf8");
  private partial = "";
  read(bytes: Uint8Array) {
    const rows = (this.partial + this.decoder.write(bytes)).split("\n");
    this.partial = rows.pop()!;
    if (this.partial.length > 1024 * 1024) throw new Error("Unterminated JSONL record exceeds 1 MiB");
    return rows;
  }
  end() {
    const last = this.partial + this.decoder.end();
    return last ? [last] : [];
  }
}

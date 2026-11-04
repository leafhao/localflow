type Backend = {
  encrypt: (text: string) => Promise<Buffer>;
  decrypt: (value: Buffer) => Promise<string>;
};

/** OS access is allowed only after an explicit user action. Never serialized. */
export class SessionSecrets {
  private cache = new Map<string, string>();
  constructor(private backend: Backend) {}
  private remember(value: Buffer, text: string) {
    const key = value.toString("base64");
    this.cache.delete(key);
    this.cache.set(key, text);
    if (this.cache.size > 4) this.cache.delete(this.cache.keys().next().value!);
  }
  isUnlocked(value: Buffer) {
    return this.cache.has(value.toString("base64"));
  }
  async encrypt(text: string) {
    const value = await this.backend.encrypt(text);
    this.remember(value, text);
    return value;
  }
  async decrypt(value: Buffer) {
    const cached = this.cache.get(value.toString("base64"));
    if (cached !== undefined) return cached;
    const text = await this.backend.decrypt(value);
    this.remember(value, text);
    return text;
  }
}

/** What the gate registers its checks with: jest `describe`/`it` by default, or custom ones (vitest, node:test). */
export interface TestRegistrar {
  describe(name: string, body: () => void): void;
  it(name: string, body: () => void): void;
}

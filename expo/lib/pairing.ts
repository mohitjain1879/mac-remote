/** Saving is possible only after the Mac accepted the supplied pairing code. */
export async function authenticatedPairing(base: string, code: string, readStatus: (candidate: { base: string; code: string }) => Promise<{ name: string }>) {
  const status = await readStatus({ base, code });
  return { base, code, name: status.name };
}

/** Leaving setup invalidates an in-flight check even if its reply arrives later. */
export class PairingAttempt {
  private revision = 0;
  cancel() { this.revision++; }
  async connect(base: string, code: string, readStatus: Parameters<typeof authenticatedPairing>[2]) {
    const id = ++this.revision;
    const next = await authenticatedPairing(base, code, readStatus);
    return id === this.revision ? next : null;
  }
}

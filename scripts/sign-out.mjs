/** Lock synchronously. Only the auth observer can clear the persisted lock. */
export function createSignOut({lock, disconnect, status}) {
  let pending = false;
  return async function lockAndSignOut() {
    if (pending) return;
    pending = true;
    try {
      lock();
      status('Session locked. Signing out…');
      await disconnect();
    } catch {
      status('Session locked. Sign-out failed; use Sign out to retry.');
    } finally {
      pending = false;
    }
  };
}

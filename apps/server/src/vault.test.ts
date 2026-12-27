import { expect, it } from 'vitest';
import { noVault, VaultFailed, windowsVault } from './vault';

const windows = it.skipIf(process.platform !== 'win32');

windows('seals with Windows, and opens again for the same account', async () => {
  const secret = 'a-client-id é "$(x)"';
  const sealed = await windowsVault.seal(secret);
  expect(sealed).not.toContain(secret);
  expect(Buffer.from(sealed, 'base64').toString('latin1')).not.toContain('a-client-id');
  expect(await windowsVault.open(sealed)).toBe(secret);
});
windows('tells what it can’t open here from what went wrong', async () => {
  expect(await windowsVault.open(Buffer.from('sealed elsewhere').toString('base64'))).toBeNull();
  await expect(windowsVault.open('not base64!')).rejects.toThrow(VaultFailed);
});
it('keeps nothing where nothing can keep a secret', async () => {
  await expect(noVault.seal('x')).rejects.toThrow(VaultFailed);
  await expect(noVault.open('x')).rejects.toThrow(VaultFailed);
});

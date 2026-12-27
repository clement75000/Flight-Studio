import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { Refused } from './refused';

/** Keeps short secrets so that a copied file is of no use. It never falls back to plain text. */
export interface Vault {
  seal(text: string): Promise<string>;
  /** Null when it can't be opened here: it was sealed on another PC, or for another Windows account. */
  open(sealed: string): Promise<string | null>;
}
/** Windows did not do it this time. What is sealed may still be good. */
export class VaultFailed extends Refused {
  constructor() {
    super(503, 'Windows could not protect or open what is stored for ChartFox. Try again.');
  }
}

const UNREADABLE = 3;
/**
 * Two fixed scripts for Windows' own data protection. The secret goes in and out by the pipes: arguments and the
 * environment of a process can be read by others.
 */
const script = (does: 'Protect' | 'Unprotect') => `
$ErrorActionPreference = 'Stop'
try {
  [void][Reflection.Assembly]::Load('System.Security, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b03f5f7f11d50a3a')
  $given = [Convert]::FromBase64String([Console]::In.ReadToEnd().Trim())
} catch { exit 1 }
try { $made = [Security.Cryptography.ProtectedData]::${does}($given, $null, 'CurrentUser') }
catch { exit ${UNREADABLE} }
[Console]::Out.Write([Convert]::ToBase64String($made))
`;

function ask(does: 'Protect' | 'Unprotect', given: string): Promise<{ code: number; out: string }> {
  return new Promise((done, fail) => {
    const p = spawn(
      join(
        process.env['SystemRoot'] ?? 'C:\\Windows',
        ...['System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'],
      ),
      [
        '-NoProfile',
        '-NonInteractive',
        '-EncodedCommand',
        Buffer.from(script(does), 'utf16le').toString('base64'),
      ],
      { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'], timeout: 30_000 },
    );
    let out = '';
    p.stdout.setEncoding('utf8').on('data', (d: string) => (out += d));
    p.on('error', () => {
      fail(new VaultFailed());
    });
    p.on('close', (code) => {
      done({ code: code ?? -1, out });
    });
    // It may end before it has read everything: its exit code says so.
    p.stdin.on('error', () => {});
    p.stdin.end(given);
  });
}

/** Tied to the Windows account of the user, by Windows itself. */
export const windowsVault: Vault = {
  seal: async (text) => {
    const { code, out } = await ask('Protect', Buffer.from(text, 'utf8').toString('base64'));
    if (code !== 0 || !out) throw new VaultFailed();
    return out;
  },
  open: async (sealed) => {
    const { code, out } = await ask('Unprotect', sealed);
    if (code === UNREADABLE) return null;
    if (code !== 0) throw new VaultFailed();
    return Buffer.from(out, 'base64').toString('utf8');
  },
};
/** Another system: nothing there is known to keep a secret, so nothing is kept. */
export const noVault: Vault = {
  seal: () => Promise.reject(new VaultFailed()),
  open: () => Promise.reject(new VaultFailed()),
};
/** For the pretend mode, which has no secrets. */
export const pretendVault: Vault = {
  seal: (text) => Promise.resolve(Buffer.from(text, 'utf8').toString('base64')),
  open: (sealed) => Promise.resolve(Buffer.from(sealed, 'base64').toString('utf8')),
};

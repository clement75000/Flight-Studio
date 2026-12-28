import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, renameSync } from 'node:fs';
import { basename, join } from 'node:path';
import { z } from 'zod';
import type { BinState } from '@flight-studio/core';

export interface Bin {
  /** Whether a folder or a file of this size would go to the Recycle Bin. Changes nothing. */
  look(folder: string, bytes: number): Promise<BinState>;
  /** Moves it there. `failed` leaves it where it is; `gone` is said when Windows didn't keep it. */
  send(folder: string, bytes: number): Promise<'kept' | 'gone' | 'failed'>;
}

/**
 * One fixed script: the folder comes in the environment, never in the text of a command.
 *
 * Windows deletes for good what its bin can't take, and says so to nobody. So its settings for this disk are
 * read first, and FOF_WANTNUKEWARNING makes Windows ask rather than delete if they were read wrongly.
 */
const SCRIPT = `
$ErrorActionPreference = 'Stop'
$path = $env:FS_BIN_PATH
$root = [IO.Path]::GetPathRoot($path)
$state = 'unknown'
try {
  $drive = New-Object IO.DriveInfo $root
  if ($drive.DriveType -ne 'Fixed') { $state = 'off' }
  else {
    $volume = (& "$env:SystemRoot\\System32\\mountvol.exe" $root /L | Out-String).Trim()
    if ($volume -match '^\\\\\\\\\\?\\\\Volume(\\{[0-9a-fA-F-]+\\})\\\\$') {
      $key = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\BitBucket\\Volume\\' + $Matches[1]
      $set = Get-ItemProperty -LiteralPath $key -ErrorAction SilentlyContinue
      $total = [double]$drive.TotalSize
      $room = [Math]::Min($total, [double]40GB) * 0.1 + [Math]::Max([double]0, $total - 40GB) * 0.05
      if ($set -and $null -ne $set.MaxCapacity) { $room = [double]$set.MaxCapacity * 1MB }
      $off = $set -and $set.NukeOnDelete -eq 1
      foreach ($hive in 'HKCU:', 'HKLM:') {
        $policy = Get-ItemProperty -LiteralPath "$hive\\Software\\Microsoft\\Windows\\CurrentVersion\\Policies\\Explorer" -ErrorAction SilentlyContinue
        if ($policy -and $policy.NoRecycleFiles -eq 1) { $off = $true }
      }
      if ($off) { $state = 'off' }
      elseif ([double]$env:FS_BIN_BYTES -ge $room) { $state = 'small' }
      else { $state = 'ready' }
    }
  }
} catch { $state = 'unknown' }
$kept = $false
$code = -1
if ($env:FS_BIN_SEND -eq '1' -and $state -eq 'ready') {
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class FsBin {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  struct Op {
    public IntPtr hwnd; public uint wFunc;
    [MarshalAs(UnmanagedType.LPWStr)] public string pFrom;
    [MarshalAs(UnmanagedType.LPWStr)] public string pTo;
    public ushort fFlags;
    [MarshalAs(UnmanagedType.Bool)] public bool aborted;
    public IntPtr names;
    [MarshalAs(UnmanagedType.LPWStr)] public string title;
  }
  [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
  static extern int SHFileOperationW(ref Op op);
  public static int Send(string path) {
    var op = new Op();
    op.wFunc = 3; // FO_DELETE
    op.pFrom = path + "\\0\\0";
    // ALLOWUNDO, NOCONFIRMATION, SILENT, NOERRORUI, WANTNUKEWARNING
    op.fFlags = 0x40 | 0x10 | 0x4 | 0x400 | 0x4000;
    int r = SHFileOperationW(ref op);
    return r != 0 ? r : op.aborted ? 1223 : 0;
  }
}
'@
  $before = (Get-Date).ToUniversalTime().AddSeconds(-5)
  $code = [FsBin]::Send($path)
  $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  $notes = Join-Path (Join-Path $root '$Recycle.Bin') $sid
  foreach ($n in Get-ChildItem -LiteralPath $notes -Force -Filter '$I*' -ErrorAction SilentlyContinue) {
    if ($n.LastWriteTimeUtc -lt $before) { continue }
    $b = [IO.File]::ReadAllBytes($n.FullName)
    if ($b.Length -gt 28 -and [Text.Encoding]::Unicode.GetString($b, 28, $b.Length - 28).TrimEnd([char]0) -eq $path) { $kept = $true }
  }
}
@{ state = $state; code = $code; kept = $kept } | ConvertTo-Json -Compress
`;
const answer = z.object({
  state: z.enum(['ready', 'small', 'off', 'unknown']),
  code: z.number(),
  kept: z.boolean(),
});

function ask(folder: string, bytes: number, send: boolean): Promise<z.infer<typeof answer> | null> {
  return new Promise((done) => {
    const root = process.env['SystemRoot'] ?? 'C:\\Windows';
    const p = spawn(
      join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      [
        '-NoProfile',
        '-NonInteractive',
        '-EncodedCommand',
        Buffer.from(SCRIPT, 'utf16le').toString('base64'),
      ],
      {
        env: {
          ...process.env,
          FS_BIN_PATH: folder,
          FS_BIN_BYTES: String(bytes),
          FS_BIN_SEND: send ? '1' : '0',
        },
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout: send ? 120_000 : 30_000,
      },
    );
    let out = '';
    p.stdout.setEncoding('utf8').on('data', (d: string) => (out += d));
    p.on('error', () => {
      done(null);
    });
    p.on('close', () => {
      try {
        done(answer.parse(JSON.parse(out)));
      } catch {
        done(null);
      }
    });
  });
}

export const windowsBin: Bin = {
  look: async (folder, bytes) => (await ask(folder, bytes, false))?.state ?? 'unknown',
  send: async (folder, bytes) => {
    const r = await ask(folder, bytes, true);
    if (existsSync(folder)) return 'failed';
    return r?.kept ? 'kept' : 'gone';
  },
};
/** Another system, or none that is known: nothing says that a bin would keep it. */
export const noBin: Bin = {
  look: () => Promise.resolve('off'),
  send: () => Promise.resolve('failed'),
};
/** For the pretend mode: a folder of its own, never the user's bin. */
export const pretendBin = (data: string): Bin => ({
  look: () => Promise.resolve('ready'),
  send: (folder) => {
    const bin = join(data, 'bin');
    mkdirSync(bin, { recursive: true });
    try {
      renameSync(folder, join(bin, `${Date.now()}-${basename(folder)}`));
      return Promise.resolve('kept');
    } catch {
      return Promise.resolve('failed');
    }
  },
});

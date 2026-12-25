import { spawn } from 'node:child_process';
import { constants, setPriority } from 'node:os';

export interface RunOptions {
  readonly cwd?: string;
  readonly env?: Record<string, string>;
  readonly signal?: AbortSignal;
  readonly onLine?: (line: string) => void;
  readonly input?: string;
}
export class Failed extends Error {}

/** Runs a program to its end, below normal priority: the simulator comes first. Rejects with its last words. */
export function run(command: string, args: readonly string[], o: RunOptions = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    if (o.signal?.aborted) {
      reject(new Failed('Stopped'));
      return;
    }
    const p = spawn(command, args, {
      cwd: o.cwd,
      env: { ...process.env, ...o.env },
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    if (p.pid)
      try {
        setPriority(p.pid, constants.priority.PRIORITY_BELOW_NORMAL);
      } catch {
        /* best effort */
      }
    let out = '';
    let tail = '';
    let rest = '';
    const take = (d: string, keep: boolean) => {
      if (keep) out += d;
      else tail = (tail + d).slice(-4000);
      const lines = (rest + d).split(/\r?\n|\r/);
      rest = lines.pop() ?? '';
      for (const l of lines) if (l.trim()) o.onLine?.(l);
    };
    p.stdout.setEncoding('utf8').on('data', (d: string) => {
      take(d, true);
    });
    p.stderr.setEncoding('utf8').on('data', (d: string) => {
      take(d, false);
    });
    p.stdin.on('error', () => {});
    p.stdin.end(o.input ?? '');
    const stop = () => {
      killTree(p.pid);
    };
    o.signal?.addEventListener('abort', stop, { once: true });
    p.on('error', (e) => {
      reject(new Failed(`${command} could not start: ${e.message}`));
    });
    p.on('close', (code) => {
      o.signal?.removeEventListener('abort', stop);
      if (o.signal?.aborted) reject(new Failed('Stopped'));
      else if (code === 0) resolve(out);
      else reject(new Failed(lastWords(tail || out) || `It ended with code ${code ?? '?'}`));
    });
  });
}

/** The message of a crash: Node prints the stack after it, which says nothing to the user. */
function lastWords(text: string): string {
  const lines = text.split(/\r?\n/);
  const error = lines.findIndex((l) => /^\w*Error: /.test(l));
  if (error >= 0) {
    const end = lines.findIndex((l, i) => i > error && /^\s+at /.test(l));
    return lines
      .slice(error, end < 0 ? undefined : end)
      .join('\n')
      .replace(/^\w*Error: /, '')
      .trim();
  }
  return lines
    .filter((l) => l.trim())
    .slice(-6)
    .join('\n');
}

export function killTree(pid: number | undefined): void {
  if (!pid) return;
  if (process.platform === 'win32')
    spawn('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
  else
    try {
      process.kill(pid, 'SIGTERM');
    } catch {
      /* gone */
    }
}

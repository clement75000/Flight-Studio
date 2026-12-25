import { execFileSync } from 'node:child_process';

export interface CaptureOptions {
  readonly monitor: number;
  readonly encoder: string;
  readonly method: string;
  readonly mock: boolean;
  readonly area: string | null;
  readonly out: string;
}

/**
 * The ffmpeg that films the game. Frames stay on the graphics card from the screen to the encoder, so
 * the simulator keeps its processor; `-bf 0` makes a repeated frame a near-empty packet, which is how
 * freezes are measured afterwards.
 */
export function captureArgs(o: CaptureOptions): string[] {
  const head = [
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    '-progress',
    'pipe:1',
    '-stats_period',
    '1',
  ];
  const nvenc = o.encoder === 'h264_nvenc';
  const encode = nvenc
    ? ['-c:v', 'h264_nvenc', '-preset', 'p4', '-cq', '21', '-bf', '0']
    : ['-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '23', '-bf', '0', '-pix_fmt', 'yuv420p'];
  // On disk every second: a crash loses a second of film, not the five Matroska would hold back.
  const out = ['-cluster_time_limit', '1000', '-flush_packets', '1', o.out];
  if (o.mock)
    return [
      ...head,
      '-re',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=1280x720:rate=30',
      ...encode,
      ...out,
    ];
  const [w, h, x, y] = o.area?.split(':') ?? [];
  const source =
    o.method === 'gfxcapture'
      ? `gfxcapture=window_exe='(?i)^FlightSimulator(2024)?\\.exe$':capture_cursor=0:max_framerate=30,fps=30`
      : `ddagrab=output_idx=${o.monitor}:framerate=30:draw_mouse=0${o.area ? `:video_size=${w}x${h}:offset_x=${x}:offset_y=${y}` : ''}`;
  return [
    ...head,
    '-f',
    'lavfi',
    '-i',
    nvenc ? source : `${source},hwdownload,format=bgra`,
    ...encode,
    ...out,
  ];
}

const RECT = `
Add-Type -AssemblyName System.Windows.Forms
Add-Type @'
using System; using System.Runtime.InteropServices;
public static class FsWin {
  [StructLayout(LayoutKind.Sequential)] public struct R { public int L, T, Ri, B; }
  [StructLayout(LayoutKind.Sequential)] public struct P { public int X, Y; }
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr h, out R r);
  [DllImport("user32.dll")] public static extern bool ClientToScreen(IntPtr h, ref P p);
}
'@
[FsWin]::SetProcessDPIAware() | Out-Null
$p = Get-Process FlightSimulator2024, FlightSimulator -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
if (-not $p) { exit }
$h = $p.MainWindowHandle
$r = New-Object FsWin+R; [FsWin]::GetClientRect($h, [ref]$r) | Out-Null
$o = New-Object FsWin+P; [FsWin]::ClientToScreen($h, [ref]$o) | Out-Null
$m = [System.Windows.Forms.Screen]::FromHandle($h).Bounds
"$($r.Ri) $($r.B) $($o.X - $m.X) $($o.Y - $m.Y) $($m.Width) $($m.Height)"`;

/** The part of the monitor the game fills, as "w:h:x:y", or null for all of it. */
export function gameArea(): string | null {
  if (process.platform !== 'win32') return null;
  try {
    return areaFrom(
      execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', RECT], {
        encoding: 'utf8',
        timeout: 15_000,
        windowsHide: true,
      }),
    );
  } catch {
    return null;
  }
}

/** Clips the window to its monitor, in the even sizes an encoder wants. */
export function areaFrom(line: string): string | null {
  const [w, h, x, y, mw, mh] = line.trim().split(/\s+/).map(Number);
  if (!w || !h || x === undefined || y === undefined || !mw || !mh) return null;
  const left = Math.max(0, x);
  const top = Math.max(0, y);
  const width = (Math.min(x + w, mw) - left) & ~1;
  const height = (Math.min(y + h, mh) - top) & ~1;
  if (width <= 0 || height <= 0 || (left === 0 && top === 0 && width >= mw - 1 && height >= mh - 1))
    return null;
  return `${width}:${height}:${left}:${top}`;
}

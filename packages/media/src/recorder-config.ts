/** What the server hands the recorder. The server writes the same shape (apps/server/src/recording.ts). */
export interface RecorderConfig {
  readonly flight: string;
  readonly folder: string;
  readonly take: string;
  readonly mode: 'game' | 'app';
  readonly test: boolean;
  readonly mock: boolean;
  /** 0 records until stopped. */
  readonly seconds: number;
  readonly monitor: number;
  readonly encoder: string;
  readonly capture: string;
  readonly audioDevice: string;
  readonly ffmpeg: string;
  readonly ffprobe: string;
  readonly python: string | null;
  readonly skills: string;
  readonly remoteCockpit: string;
  readonly statePath: string;
}

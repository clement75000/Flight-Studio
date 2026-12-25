/** Something the app won't do, with the reason in words for the person using it. */
export class Refused extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
export const said = (e: unknown): string => (e instanceof Error ? e.message : String(e));

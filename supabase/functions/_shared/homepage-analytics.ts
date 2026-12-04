export type HomepageVideoProgress = {
  positionSeconds: number;
  durationSeconds: number;
  completed: boolean;
};

export function parseHomepageVideoProgress(value: unknown): HomepageVideoProgress {
  const body = (value || {}) as Record<string, unknown>;
  const positionSeconds = Number(body.positionSeconds);
  const durationSeconds = Number(body.durationSeconds);
  if (!Number.isFinite(positionSeconds) || !Number.isFinite(durationSeconds) ||
      durationSeconds <= 0 || durationSeconds > 86400 || positionSeconds < 0) {
    throw new Error("Progresso de vídeo inválido");
  }
  return {
    positionSeconds: Math.min(positionSeconds, durationSeconds),
    durationSeconds,
    completed: body.completed === true,
  };
}

export function homepageVideoReachedHalf(positionSeconds: number, durationSeconds: number): boolean {
  return durationSeconds > 0 && positionSeconds / durationSeconds >= 0.5;
}

export function homepageVideoCanComplete(positionSeconds: number, durationSeconds: number, ended: boolean): boolean {
  return ended && durationSeconds > 0 && positionSeconds / durationSeconds >= 0.95;
}

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

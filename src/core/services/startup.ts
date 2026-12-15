let isComplete = false;

/**
 * Homer listens before its start is complete, so that its health check
 * answers during a migration. Until the start is complete, a request could
 * read the release configurations before their import.
 */
export function isStartupComplete(): boolean {
  return isComplete;
}

export function setStartupComplete(value: boolean): void {
  isComplete = value;
}

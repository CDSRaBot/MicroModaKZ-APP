type SubmissionKind = 'order' | 'inquiry';

function submissionStorageKey(kind: SubmissionKind): string {
  return `micromoda.pending-${kind}.submission-id`;
}

export interface SubmissionStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function createSubmissionManager(
  storage: SubmissionStorage,
  createId: () => string = () => globalThis.crypto.randomUUID(),
  kind: SubmissionKind = 'order',
) {
  const key = submissionStorageKey(kind);
  const getCurrent = (): string | null => {
    const current = storage.getItem(key)?.trim();
    return current || null;
  };
  return {
    getCurrent,
    getOrCreate(): string {
      const current = getCurrent();
      if (current) return current;
      const submissionId = createId();
      if (!submissionId.trim()) throw new Error('Submission ID generator returned an empty ID.');
      storage.setItem(key, submissionId);
      return submissionId;
    },
    clear(): void {
      storage.removeItem(key);
    },
  };
}

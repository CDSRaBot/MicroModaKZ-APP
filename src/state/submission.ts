const SUBMISSION_STORAGE_KEY = 'micromoda.pending-order.submission-id';

export interface SubmissionStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function createSubmissionManager(
  storage: SubmissionStorage,
  createId: () => string = () => globalThis.crypto.randomUUID(),
) {
  const getCurrent = (): string | null => {
    const current = storage.getItem(SUBMISSION_STORAGE_KEY)?.trim();
    return current || null;
  };
  return {
    getCurrent,
    getOrCreate(): string {
      const current = getCurrent();
      if (current) return current;
      const submissionId = createId();
      if (!submissionId.trim()) throw new Error('Submission ID generator returned an empty ID.');
      storage.setItem(SUBMISSION_STORAGE_KEY, submissionId);
      return submissionId;
    },
    clear(): void {
      storage.removeItem(SUBMISSION_STORAGE_KEY);
    },
  };
}

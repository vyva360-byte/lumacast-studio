import { isRecoverableRecording } from './recordingRecovery';

/**
 * Crash-safe recording store. Encoder chunks are appended to IndexedDB as they arrive, so a
 * reload or crash during a recording can still recover a playable partial file. Finished
 * sessions are marked and their chunks are removed.
 */

export type StoredRecordingStatus = 'recording' | 'interrupted' | 'complete' | 'recovered';

/** Project metadata kept with a creator export so a recovered receipt does not invent it. */
export interface StoredCreatorMeta {
  fps: number;
  clipCount: number;
  captionCueCount: number;
  captionLanguages: string[];
  activeCaptionLanguage: string;
  expectedDurationSeconds: number;
}

export interface StoredRecordingSession {
  id: string;
  name: string;
  projectName: string;
  mime: string;
  startedAt: number;
  updatedAt: number;
  status: StoredRecordingStatus;
  chunkCount: number;
  totalBytes: number;
  durationSec?: number;
  creator?: StoredCreatorMeta;
}

export interface NewStoredRecordingSession {
  id: string;
  name: string;
  projectName: string;
  mime: string;
  startedAt: number;
  creator?: StoredCreatorMeta;
}

const DB_NAME = 'lumacast-recordings';
const DB_VERSION = 1;
const SESSIONS = 'sessions';
const CHUNKS = 'chunks';
let dbPromise: Promise<IDBDatabase> | null = null;

export function recordingStorageAvailable(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (!recordingStorageAvailable()) {
      reject(new Error('Browser storage is not available'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(SESSIONS)) db.createObjectStore(SESSIONS);
      if (!db.objectStoreNames.contains(CHUNKS)) db.createObjectStore(CHUNKS);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not open recording storage'));
  });
  dbPromise.catch(() => {
    dbPromise = null;
  });
  return dbPromise;
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Recording storage failed'));
    tx.onabort = () => reject(tx.error ?? new Error('Recording storage was interrupted'));
  });
}

function chunkKey(sessionId: string, sequence: number): string {
  return `${sessionId}:${String(sequence).padStart(8, '0')}`;
}

function chunkRange(sessionId: string): IDBKeyRange {
  return IDBKeyRange.bound(chunkKey(sessionId, 0), chunkKey(sessionId, Number.MAX_SAFE_INTEGER));
}

async function serializeChunk(chunk: Blob): Promise<ArrayBuffer> {
  if (typeof chunk.arrayBuffer === 'function') return chunk.arrayBuffer();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error ?? new Error('Could not read recording chunk'));
    reader.readAsArrayBuffer(chunk);
  });
}

export async function createStoredSession(input: NewStoredRecordingSession): Promise<StoredRecordingSession> {
  const session: StoredRecordingSession = {
    ...input,
    updatedAt: Date.now(),
    status: 'recording',
    chunkCount: 0,
    totalBytes: 0,
  };
  const db = await openDb();
  const tx = db.transaction(SESSIONS, 'readwrite');
  tx.objectStore(SESSIONS).put(session, session.id);
  await done(tx);
  return session;
}

export async function appendStoredChunk(
  sessionId: string,
  sequence: number,
  chunk: Blob,
): Promise<StoredRecordingSession | undefined> {
  const db = await openDb();
  const bytes = await serializeChunk(chunk);
  const tx = db.transaction([SESSIONS, CHUNKS], 'readwrite');
  const sessions = tx.objectStore(SESSIONS);
  const getRequest = sessions.get(sessionId);
  let next: StoredRecordingSession | undefined;
  getRequest.onsuccess = () => {
    const current = getRequest.result as StoredRecordingSession | undefined;
    if (!current) return;
    next = {
      ...current,
      updatedAt: Date.now(),
      chunkCount: Math.max(current.chunkCount, sequence + 1),
      totalBytes: current.totalBytes + chunk.size,
    };
    sessions.put(next, sessionId);
    tx.objectStore(CHUNKS).put({ bytes, type: chunk.type }, chunkKey(sessionId, sequence));
  };
  await done(tx);
  return next;
}

export async function markStoredSession(
  sessionId: string,
  patch: Partial<Pick<StoredRecordingSession, 'status' | 'durationSec' | 'name' | 'mime'>>,
  removeChunks = false,
): Promise<void> {
  const db = await openDb();
  const stores = removeChunks ? [SESSIONS, CHUNKS] : [SESSIONS];
  const tx = db.transaction(stores, 'readwrite');
  const sessions = tx.objectStore(SESSIONS);
  const getRequest = sessions.get(sessionId);
  getRequest.onsuccess = () => {
    const current = getRequest.result as StoredRecordingSession | undefined;
    if (current) sessions.put({ ...current, ...patch, updatedAt: Date.now() }, sessionId);
  };
  if (removeChunks) tx.objectStore(CHUNKS).delete(chunkRange(sessionId));
  await done(tx);
}

export async function listStoredSessions(): Promise<StoredRecordingSession[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction(SESSIONS, 'readonly').objectStore(SESSIONS).getAll();
    request.onsuccess = () => {
      const sessions = (request.result as StoredRecordingSession[]).sort((a, b) => b.startedAt - a.startedAt);
      resolve(sessions);
    };
    request.onerror = () => reject(request.error ?? new Error('Could not list recordings'));
  });
}

/** Sessions left unfinished by a reload or crash: anything not complete and holding chunks. */
export async function listRecoverableStoredSessions(): Promise<StoredRecordingSession[]> {
  const sessions = await listStoredSessions();
  return sessions.filter((session) => isRecoverableRecording(session));
}

export async function readStoredChunks(sessionId: string): Promise<Blob[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction(CHUNKS, 'readonly').objectStore(CHUNKS).getAll(chunkRange(sessionId));
    request.onsuccess = () => {
      const records = request.result as Array<Blob | { bytes: ArrayBuffer; type: string }>;
      resolve(
        records.map((record) => {
          if (record instanceof Blob) return record;
          return new Blob([record.bytes], { type: record.type });
        }),
      );
    };
    request.onerror = () => reject(request.error ?? new Error('Could not read recording chunks'));
  });
}

export async function readStoredRecordingBlob(session: StoredRecordingSession): Promise<Blob | null> {
  const chunks = await readStoredChunks(session.id);
  if (chunks.length === 0) return null;
  const type = session.mime.split(';')[0] || 'video/webm';
  const blob = new Blob(chunks, { type });
  return blob.size > 0 ? blob : null;
}

export async function discardStoredSession(sessionId: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction([SESSIONS, CHUNKS], 'readwrite');
  tx.objectStore(SESSIONS).delete(sessionId);
  tx.objectStore(CHUNKS).delete(chunkRange(sessionId));
  await done(tx);
}

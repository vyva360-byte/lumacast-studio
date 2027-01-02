import type { CaptionCue, Project, TimelineClip } from '../types';

const DB_NAME = 'lumacast-creator-drafts';
const DB_VERSION = 1;
const STORE = 'drafts';
const CURRENT = 'current';
let dbPromise: Promise<IDBDatabase> | null = null;

export interface CreatorEditDraft {
  id: typeof CURRENT;
  projectId: string;
  projectName: string;
  savedAt: number;
  timeline: TimelineClip[];
  captions: CaptionCue[];
  captionLanguages: string[];
  activeCaptionLanguage: string;
  playheadSeconds: number;
}

export type ExportAttemptStatus = 'recording' | 'failed' | 'cancelled' | 'interrupted';

export interface CreatorExportAttempt {
  id: string;
  sessionId: string;
  projectId: string;
  projectName: string;
  startedAt: number;
  updatedAt: number;
  status: ExportAttemptStatus;
  reason: string;
  chunkCount: number;
  totalBytes: number;
  mimeType: string;
  activeCaptionLanguage: string;
  clipCount: number;
  captionCount: number;
  retryable: boolean;
}

export interface CreatorDraftRestore {
  project: Project;
  playheadSeconds: number;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('Creator draft storage is not available'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not open creator draft storage'));
  });
  return dbPromise;
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Creator draft storage failed'));
    tx.onabort = () => reject(tx.error ?? new Error('Creator draft storage was interrupted'));
  });
}

async function get<T>(key: string): Promise<T | undefined> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE, 'readonly').objectStore(STORE).get(key);
    request.onsuccess = () => resolve(request.result as T | undefined);
    request.onerror = () => reject(request.error ?? new Error('Could not read creator draft'));
  });
}

async function put(value: unknown, key: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE, 'readwrite');
  tx.objectStore(STORE).put(value, key);
  await txDone(tx);
}

async function remove(key: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE, 'readwrite');
  tx.objectStore(STORE).delete(key);
  await txDone(tx);
}

/** Drafts and attempts key off the production name because projects in this branch carry no id field. */
function projectKey(project: Project): string {
  return project.name;
}

export function creatorEditFromProject(project: Project, playheadSeconds = 0, savedAt = Date.now()): CreatorEditDraft {
  const creator = project.creator;
  return {
    id: CURRENT,
    projectId: projectKey(project),
    projectName: project.name,
    savedAt,
    timeline: clone(creator?.timeline ?? []),
    captions: clone(creator?.captions ?? []),
    captionLanguages: [...(creator?.captionLanguages ?? [])],
    activeCaptionLanguage: creator?.activeCaptionLanguage ?? '',
    playheadSeconds: Math.max(0, Number.isFinite(playheadSeconds) ? playheadSeconds : 0),
  };
}

export async function saveCreatorEdit(draft: CreatorEditDraft): Promise<void> {
  if (!draft.projectId) return;
  await put({ ...draft, id: CURRENT, savedAt: Date.now() }, CURRENT);
}

export async function readCreatorEdit(): Promise<CreatorEditDraft | undefined> {
  const draft = await get<CreatorEditDraft>(CURRENT);
  if (!draft || draft.id !== CURRENT || !draft.projectId) return undefined;
  return draft;
}

/** Apply only creator-owned fields; a stale snapshot must not replace a new project. */
export function restoreCreatorEdit(project: Project, draft: CreatorEditDraft): Project {
  if (projectKey(project) !== draft.projectId) return project;
  return {
    ...project,
    creator: {
      timeline: clone(draft.timeline),
      captions: clone(draft.captions),
      captionLanguages: [...draft.captionLanguages],
      activeCaptionLanguage: draft.activeCaptionLanguage,
      recoveryEnabled: project.creator?.recoveryEnabled !== false,
    },
  };
}

/** A snapshot from a different project must never be restored over the current one. */
export function shouldRestoreCreatorEdit(project: Project, draft: CreatorEditDraft): boolean {
  return projectKey(project) === draft.projectId;
}

export async function restoreCreatorDraft(project: Project): Promise<CreatorDraftRestore | undefined> {
  const draft = await readCreatorEdit();
  if (!draft || !shouldRestoreCreatorEdit(project, draft)) return undefined;
  return {
    project: restoreCreatorEdit(project, draft),
    playheadSeconds: draft.playheadSeconds,
  };
}

export async function clearCreatorEdit(): Promise<void> {
  await remove(CURRENT);
}

export function newExportAttempt(input: {
  sessionId: string;
  project: Project;
  startedAt: number;
  mimeType: string;
  status: ExportAttemptStatus;
  reason: string;
  chunkCount?: number;
  totalBytes?: number;
}): CreatorExportAttempt {
  const creator = input.project.creator;
  return {
    id: input.sessionId,
    sessionId: input.sessionId,
    projectId: projectKey(input.project),
    projectName: input.project.name,
    startedAt: input.startedAt,
    updatedAt: Date.now(),
    status: input.status,
    reason: input.reason,
    chunkCount: Math.max(0, input.chunkCount ?? 0),
    totalBytes: Math.max(0, input.totalBytes ?? 0),
    mimeType: input.mimeType,
    activeCaptionLanguage: creator?.activeCaptionLanguage ?? '',
    clipCount: creator?.timeline.length ?? 0,
    captionCount: creator?.captions.length ?? 0,
    retryable: true,
  };
}

export async function saveExportAttempt(attempt: CreatorExportAttempt): Promise<void> {
  await put({ ...attempt, updatedAt: Date.now() }, `export:${attempt.sessionId}`);
}

export async function readExportAttempt(sessionId: string): Promise<CreatorExportAttempt | undefined> {
  return get<CreatorExportAttempt>(`export:${sessionId}`);
}

export async function readLatestExportAttempt(projectId?: string): Promise<CreatorExportAttempt | undefined> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE, 'readonly').objectStore(STORE).getAll();
    request.onsuccess = () => {
      const attempts = (request.result as CreatorExportAttempt[])
        .filter((item) => item && item.sessionId && item.retryable && (!projectId || item.projectId === projectId))
        .sort((a, b) => b.updatedAt - a.updatedAt);
      resolve(attempts[0]);
    };
    request.onerror = () => reject(request.error ?? new Error('Could not read export recovery'));
  });
}

export async function clearExportAttempt(sessionId: string): Promise<void> {
  await remove(`export:${sessionId}`);
}

/** Clears older failed-export attempts once a later export succeeds. */
export async function clearExportAttemptsExcept(sessionId: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    const request = store.getAllKeys();
    request.onsuccess = () => {
      for (const key of request.result) {
        if (typeof key === 'string' && key.startsWith('export:') && key !== `export:${sessionId}`) store.delete(key);
      }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Creator export attempts could not be cleared'));
    tx.onabort = () => reject(tx.error ?? new Error('Creator export attempts were interrupted'));
  });
}

export const creatorDraftStore = { openDb, STORE, CURRENT };
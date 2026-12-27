import { deleteAsset } from './idb';
import type { Project } from '../types';

const STORAGE_KEY = 'lumacast-removed-assets';

export interface AssetCleanupState {
  project: Project;
  past: Project[];
  future: Project[];
}

function loadPending(): Set<string> {
  try {
    if (typeof localStorage === 'undefined') return new Set();
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((id): id is string => typeof id === 'string' && id.length > 0));
  } catch {
    return new Set();
  }
}

// Asset IDs removed from the live project that Undo or Redo may still restore.
// The list survives a reload so cleanup can finish after the in-memory history is gone.
const pendingAssetIds = loadPending();
const deletingAssetIds = new Set<string>();

function savePending(): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (pendingAssetIds.size === 0) localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, JSON.stringify([...pendingAssetIds]));
  } catch {
    // Browser storage can be unavailable or full; cleanup still runs for this session.
  }
}

/** Collects stored-asset IDs referenced by one or more project snapshots. */
function collectAssetIds(projects: Array<Project | null | undefined>): Set<string> {
  const ids = new Set<string>();
  for (const project of projects) {
    if (!project) continue;
    for (const input of project.inputs) {
      if (input.assetId) ids.add(input.assetId);
    }
  }
  return ids;
}

/** Deletes pending media that no live input or history snapshot references any more. */
export function sweepRemovedAssets(state: AssetCleanupState): void {
  let changed = false;
  for (const id of collectAssetIds([state.project])) {
    if (pendingAssetIds.delete(id)) changed = true;
  }
  const referenced = collectAssetIds([state.project, ...state.past, ...state.future]);
  for (const id of [...pendingAssetIds]) {
    if (referenced.has(id) || deletingAssetIds.has(id)) continue;
    deletingAssetIds.add(id);
    void deleteAsset(id)
      .then(() => {
        deletingAssetIds.delete(id);
        if (pendingAssetIds.delete(id)) savePending();
      })
      .catch(() => {
        deletingAssetIds.delete(id);
        // Keep the record so a later sweep or the next app start retries the delete.
      });
  }
  if (changed) savePending();
}

/** Records stored assets that the live project lost through input removal, Undo or Redo. */
export function trackRemovedAssets(before: Project, state: AssetCleanupState): void {
  const live = collectAssetIds([state.project]);
  let changed = false;
  for (const id of collectAssetIds([before])) {
    if (!live.has(id) && !pendingAssetIds.has(id)) {
      pendingAssetIds.add(id);
      changed = true;
    }
  }
  if (changed) savePending();
  sweepRemovedAssets(state);
}

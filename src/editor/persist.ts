/**
 * Persistence: projects autosave to IndexedDB (idb-keyval); share links put
 * the source, lz-string-compressed, in the URL *hash*, which browsers never
 * send to a server. Nothing leaves the browser.
 */
import { del, get, set } from "idb-keyval";
import { compressToEncodedURIComponent, decompressFromEncodedURIComponent } from "lz-string";

export interface ProjectMeta {
  id: string;
  name: string;
  updatedAt: number;
}
export interface Project extends ProjectMeta {
  v: 1;
  source: string;
}

const INDEX = "anchor:projects";
const key = (id: string) => `anchor:project:${id}`;

export function newId(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

export async function listProjects(): Promise<ProjectMeta[]> {
  try {
    return ((await get<ProjectMeta[]>(INDEX)) ?? []).sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

export async function loadProject(id: string): Promise<Project | null> {
  try {
    return (await get<Project>(key(id))) ?? null;
  } catch {
    return null;
  }
}

export async function saveProject(p: Omit<Project, "v" | "updatedAt">): Promise<void> {
  try {
    const rec: Project = { v: 1, ...p, updatedAt: Date.now() };
    await set(key(p.id), rec);
    const idx = (await get<ProjectMeta[]>(INDEX)) ?? [];
    const meta = { id: p.id, name: p.name, updatedAt: rec.updatedAt };
    await set(INDEX, [meta, ...idx.filter((x) => x.id !== p.id)].slice(0, 200));
  } catch {
    /* private mode / storage blocked: autosave silently unavailable */
  }
}

export async function deleteProject(id: string): Promise<void> {
  try {
    await del(key(id));
    const idx = (await get<ProjectMeta[]>(INDEX)) ?? [];
    await set(INDEX, idx.filter((x) => x.id !== id));
  } catch {
    /* ignore */
  }
}

/** Removes every saved diagram except `keepId` (the one open now). Returns how many were removed. */
export async function clearProjects(keepId?: string): Promise<number> {
  try {
    const idx = (await get<ProjectMeta[]>(INDEX)) ?? [];
    const gone = idx.filter((x) => x.id !== keepId);
    await Promise.all(gone.map((x) => del(key(x.id))));
    await set(INDEX, idx.filter((x) => x.id === keepId));
    return gone.length;
  } catch {
    return 0;
  }
}

/* ── share links ─────────────────────────────────────────────────────────── */

export function shareUrl(name: string, source: string): string {
  // Only the diagram travels; never settings or API keys.
  const payload = compressToEncodedURIComponent(JSON.stringify({ v: 1, n: name, s: source }));
  return `${location.origin}/editor#d=${payload}`;
}

export function readShareHash(hash: string): { name: string; source: string } | null {
  const m = /[#&]d=([^&]+)/.exec(hash);
  if (!m) return null;
  try {
    const json = decompressFromEncodedURIComponent(m[1]);
    if (!json) return null;
    const o = JSON.parse(json) as { v: number; n?: string; s?: string };
    if (typeof o.s !== "string" || o.s.length > 500_000) return null;
    return { name: typeof o.n === "string" ? o.n.slice(0, 120) : "Shared diagram", source: o.s };
  } catch {
    return null;
  }
}

/* ── layout prefs (per-viewer convenience) ───────────────────────────────── */

export function readPref<T>(k: string, fallback: T): T {
  try {
    const v = localStorage.getItem(`anchor:${k}`);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
}
export function writePref(k: string, v: unknown) {
  try {
    localStorage.setItem(`anchor:${k}`, JSON.stringify(v));
  } catch {
    /* ignore */
  }
}

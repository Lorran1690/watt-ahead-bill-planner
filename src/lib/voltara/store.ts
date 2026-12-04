import { useSyncExternalStore } from "react";
import { defaultState } from "./defaults";
import { normalizeState, readStoredState, saveState, STORAGE_KEY } from "./storage";
import type { VoltaraState } from "./types";

const SERVER = defaultState();
const LOCK = "voltara:profile-write:v1";
export const SHARED_CACHE_KEY = "voltara:shared-cache:v1";
const STORAGE_FAILURE = "Não foi possível salvar neste navegador. Nenhuma alteração foi confirmada. Confira o espaço e as permissões de armazenamento e tente de novo.";
let state: VoltaraState | null = null;
let storageIssue = "";
let sharedSnapshot = false;
let listening = false;
const listeners = new Set<() => void>();
const issueListeners = new Set<() => void>();
type Change = VoltaraState | ((current: VoltaraState) => VoltaraState);

function report(message: string) {
  if (storageIssue === message) return;
  storageIssue = message;
  issueListeners.forEach((listener) => listener());
}

function publish(next: VoltaraState) {
  state = next;
  listeners.forEach((listener) => listener());
}

function get(): VoltaraState {
  if (state) return state;
  if (typeof window === "undefined") return SERVER;
  try {
    // A aba precisa validar sua sessão antes de exibir a cópia da casa.
    state = window.localStorage.getItem(SHARED_CACHE_KEY) === "yes"
      ? defaultState() : readStoredState(window.localStorage);
  } catch {
    state = defaultState();
    storageIssue = "Não foi possível ler os dados locais. Confira o armazenamento antes de fazer alterações.";
  }
  return state;
}

function storageChanged(event: StorageEvent) {
  if (sharedSnapshot || (event.key !== STORAGE_KEY && event.key !== SHARED_CACHE_KEY && event.key !== null)) return;
  try {
    if (event.storageArea !== window.localStorage) return;
    // Use the current disk version, not an older queued storage event.
    if (window.localStorage.getItem(SHARED_CACHE_KEY) === "yes") return;
    publish(readStoredState(window.localStorage));
  } catch {
    report("Não foi possível ler a atualização de outra aba. Seus dados gravados não foram alterados.");
  }
}

export function getVoltaraSnapshot(): VoltaraState {
  return get();
}

export function subscribeVoltara(listener: () => void): () => void {
  if (!listening && typeof window !== "undefined") {
    window.addEventListener("storage", storageChanged);
    listening = true;
  }
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useVoltaraStorageIssue() {
  return useSyncExternalStore(
    (listener) => { issueListeners.add(listener); return () => { issueListeners.delete(listener); }; },
    () => storageIssue,
    () => "",
  );
}

/** A gravação local é confirmada antes de atualizar a interface. */
export async function setVoltara(next: Change): Promise<boolean> {
  if (typeof window === "undefined") return false;
  const expectedShared = sharedSnapshot;
  const commit = () => {
    let previous: VoltaraState;
    let disk: Storage;
    try {
      disk = window.localStorage;
      if (expectedShared !== sharedSnapshot || (disk.getItem(SHARED_CACHE_KEY) === "yes") !== expectedShared) {
        report("A sessão mudou ou está sendo confirmada. Abra Compartilhar antes de fazer alterações.");
        return false;
      }
      previous = expectedShared || typeof next !== "function" ? get() : readStoredState(disk);
    } catch {
      report(STORAGE_FAILURE);
      return false;
    }

    let updated: VoltaraState;
    try {
      updated = normalizeState(typeof next === "function" ? next(previous) : next);
    } catch (error) {
      report(error instanceof Error ? error.message : "Dados inválidos. Nenhuma alteração foi salva.");
      return false;
    }
    try {
      saveState(disk, updated);
    } catch {
      report(STORAGE_FAILURE);
      return false;
    }
    report("");
    publish(updated);
    return true;
  };

  try {
    // Same-origin tabs share this lock; the read and write occur inside it.
    // Older browsers without Web Locks still re-read disk before each write.
    return navigator.locks ? await navigator.locks.request(LOCK, commit) : commit();
  } catch {
    report(STORAGE_FAILURE);
    return false;
  }
}

/** Um snapshot remoto não deve originar gravações da casa em outra aba. */
export function replaceVoltaraFromCloud(next: VoltaraState, shared: boolean): boolean {
  sharedSnapshot = shared;
  let saved = true;
  try {
    if (shared) window.localStorage.setItem(SHARED_CACHE_KEY, "yes");
    saveState(window.localStorage, next);
    if (!shared) window.localStorage.removeItem(SHARED_CACHE_KEY);
    report("");
  } catch {
    saved = false;
    report("A cópia local da casa não pôde ser salva. Não feche o app antes de verificar o armazenamento.");
  }
  // Em particular, ao sair, nunca mantenha os dados da casa na UI.
  publish(next);
  return saved;
}

export function useVoltara(): VoltaraState {
  return useSyncExternalStore(subscribeVoltara, get, () => SERVER);
}

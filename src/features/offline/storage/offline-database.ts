"use client"

import {
  replayableOfflineMutations,
  withExpectedVersion,
} from "@/features/offline/domain/replay-queue"
import { applyOfflineClassifications } from "@/features/offline/domain/classification-overlay"
import {
  openDB,
  type DBSchema,
  type IDBPDatabase,
  type IDBPTransaction,
} from "idb"

import type { GateView } from "@/features/gates/domain/types"
import type { LabelView } from "@/features/labels/domain/types"
import type { QuestView } from "@/features/quests/domain/types"
import { clearLegacyTimerSubjects } from "@/features/timer/domain/timer-modes"
import type {
  OfflineFullState,
  OfflineMutation,
  OfflineQuestConflict,
  OfflineScope,
  UserProfileSnapshot,
} from "@/features/offline/domain/types"

// Keep the database name stable so existing encrypted offline data is retained.
export const offlineDatabaseName = "questly-private-offline"
const lockVerifier = "traketo-offline-lock-v1"
// Existing encrypted offline stores must remain unlockable after the rename.
const legacyLockVerifier = "daymark-offline-lock-v1"
const keyDerivationIterations = 150_000
export const offlineSnapshotLifetimeMilliseconds = 7 * 24 * 60 * 60 * 1_000
export const offlineDatabaseVersion = 4
export const offlineStorageChangedEvent = "traketo:offline-storage-changed"
const maxQuestSnapshots = 14

type SealedValue = Readonly<{ ciphertext: string; iv: string }>
type LockRecord = Readonly<{
  kind: "lock"
  salt: string
  scopeFingerprint: string | null
  verifier: SealedValue
}>
type ScopeRecord = Readonly<{ kind: "scope"; sealed: SealedValue }>
type EncryptedSnapshot = Readonly<{
  scopeKey: string
  sealed: SealedValue
  updatedAt: string
}>
type EncryptedMutation = Readonly<{
  createdAt: string
  id: string
  scopeKey: string
  sealed: SealedValue
  status: "conflict" | "pending"
}>

// Only encrypted mutations and their passcode verifier survive sign-out.
// Each account has its own entry, separate from the active device snapshots.
type SavedQueue = Readonly<{
  kind: "saved-queue"
  lock: LockRecord
  changes: Omit<EncryptedMutation, "scopeKey">[]
}>

interface OfflineDatabaseSchema extends DBSchema {
  gatesSnapshot: {
    key: string
    value: EncryptedSnapshot
  }
  labelsSnapshot: {
    key: string
    value: EncryptedSnapshot
  }
  meta: {
    key: string
    value: LockRecord | ScopeRecord | SavedQueue
  }
  mutations: {
    indexes: { "by-scope": string; "by-status": string }
    key: string
    value: EncryptedMutation
  }
  snapshots: {
    key: string
    value: EncryptedSnapshot
  }
  userProfile: {
    key: string
    value: EncryptedSnapshot
  }
}

export class OfflineStorageLockedError extends Error {
  constructor() {
    super("Offline data is locked.")
    this.name = "OfflineStorageLockedError"
  }
}

let databasePromise: Promise<IDBPDatabase<OfflineDatabaseSchema>> | null = null
let unlockedKey: CryptoKey | null = null
let unlockedSalt: string | null = null

function database() {
  databasePromise ??= openDB<OfflineDatabaseSchema>(
    offlineDatabaseName,
    offlineDatabaseVersion,
    {
      upgrade(current, oldVersion, _newVersion, transaction) {
        if (oldVersion < 1) {
          current.createObjectStore("meta")
          current.createObjectStore("snapshots", { keyPath: "scopeKey" })
          const mutations = current.createObjectStore("mutations", {
            keyPath: "id",
          })
          mutations.createIndex("by-scope", "scopeKey")
          mutations.createIndex("by-status", "status")
        }

        const storeNames = current.objectStoreNames as unknown as DOMStringList
        if (oldVersion < 2 && storeNames.contains("questCache")) {
          ;(current as unknown as IDBDatabase).deleteObjectStore("questCache")
        }
        // Version 2 stored task content in plaintext. Never migrate it into the
        // protected format: discard it so an upgrade cannot preserve exposure.
        if (oldVersion > 0 && oldVersion < 3) {
          transaction.objectStore("meta").clear()
          transaction.objectStore("snapshots").clear()
          transaction.objectStore("mutations").clear()
        }
        if (oldVersion < 4) {
          if (!storeNames.contains("gatesSnapshot")) {
            current.createObjectStore("gatesSnapshot", { keyPath: "scopeKey" })
          }
          if (!storeNames.contains("labelsSnapshot")) {
            current.createObjectStore("labelsSnapshot", { keyPath: "scopeKey" })
          }
          if (!storeNames.contains("userProfile")) {
            current.createObjectStore("userProfile", { keyPath: "scopeKey" })
          }
        }
      },
    },
  )

  return databasePromise
}

function bytesToBase64(bytes: Uint8Array) {
  let binary = ""
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

function base64ToBytes(value: string) {
  const binary = atob(value)
  return Uint8Array.from(binary, (character) => character.charCodeAt(0))
}

async function deriveKey(passcode: string, salt: Uint8Array) {
  const material = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(passcode),
    "PBKDF2",
    false,
    ["deriveKey"],
  )
  return crypto.subtle.deriveKey(
    {
      hash: "SHA-256",
      iterations: keyDerivationIterations,
      name: "PBKDF2",
      salt: Uint8Array.from(salt),
    },
    material,
    { length: 256, name: "AES-GCM" },
    false,
    ["decrypt", "encrypt"],
  )
}

async function seal(value: unknown, key: CryptoKey): Promise<SealedValue> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ciphertext = await crypto.subtle.encrypt(
    { iv, name: "AES-GCM" },
    key,
    new TextEncoder().encode(JSON.stringify(value)),
  )
  return {
    ciphertext: bytesToBase64(new Uint8Array(ciphertext)),
    iv: bytesToBase64(iv),
  }
}

async function unseal<T>(value: SealedValue, key: CryptoKey): Promise<T> {
  const plaintext = await crypto.subtle.decrypt(
    { iv: base64ToBytes(value.iv), name: "AES-GCM" },
    key,
    base64ToBytes(value.ciphertext),
  )
  return JSON.parse(new TextDecoder().decode(plaintext)) as T
}

async function scopeFingerprint(scopeKey: string) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(scopeKey),
  )
  return bytesToBase64(new Uint8Array(digest))
}

async function lockRecord() {
  const record = await (await database()).get("meta", "offline-lock")
  return record?.kind === "lock" ? record : null
}

async function encryptionKey(required = true) {
  const lock = await lockRecord()
  if (!lock) return null
  if (unlockedSalt !== lock.salt) lockPrivateOfflineData()
  if (!unlockedKey && required) throw new OfflineStorageLockedError()
  return unlockedKey
}

export async function getOfflineStorageStatus() {
  const lock = await lockRecord()
  return {
    enabled: Boolean(lock),
    locked: Boolean(lock && (!unlockedKey || unlockedSalt !== lock.salt)),
  } as const
}

export const offlinePasscodeMinLength = 8
const privateStores = [
  "meta",
  "mutations",
  "snapshots",
  "gatesSnapshot",
  "labelsSnapshot",
  "userProfile",
] as const

function clearActiveStores(
  transaction: IDBPTransaction<
    OfflineDatabaseSchema,
    typeof privateStores,
    "readwrite"
  >,
) {
  const meta = transaction.objectStore("meta")
  return Promise.all([
    meta.delete("active-scope"),
    meta.delete("offline-lock"),
    ...privateStores
      .filter((store) => store !== "meta")
      .map((store) => transaction.objectStore(store).clear()),
  ])
}

export async function enablePrivateOfflineData(
  passcode: string,
  scopeKey?: string,
) {
  if (passcode.length < offlinePasscodeMinLength || passcode.length > 128) {
    throw new Error(
      `Use an offline passcode between ${offlinePasscodeMinLength} and 128 characters.`,
    )
  }
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const key = await deriveKey(passcode, salt)
  const verifier = await seal(lockVerifier, key)
  const fingerprint = scopeKey ? await scopeFingerprint(scopeKey) : null
  const current = await database()
  const transaction = current.transaction(privateStores, "readwrite")
  const encodedSalt = bytesToBase64(salt)
  if (await transaction.objectStore("mutations").count())
    throw new OfflineStorageLockedError()
  await Promise.all([
    clearActiveStores(transaction),
    transaction.objectStore("meta").put(
      {
        kind: "lock",
        salt: encodedSalt,
        scopeFingerprint: fingerprint,
        verifier,
      },
      "offline-lock",
    ),
  ])
  await transaction.done
  unlockedKey = key
  unlockedSalt = encodedSalt
}

export async function unlockPrivateOfflineData(
  passcode: string,
  scopeKey?: string,
) {
  const lock = await lockRecord()
  if (!lock) return false
  if (
    scopeKey &&
    lock.scopeFingerprint &&
    lock.scopeFingerprint !== (await scopeFingerprint(scopeKey))
  )
    return false
  try {
    const key = await deriveKey(passcode, base64ToBytes(lock.salt))
    const storedVerifier = await unseal<string>(lock.verifier, key)
    if (![lockVerifier, legacyLockVerifier].includes(storedVerifier))
      return false
    if (storedVerifier === legacyLockVerifier) {
      await (
        await database()
      ).put(
        "meta",
        { ...lock, verifier: await seal(lockVerifier, key) },
        "offline-lock",
      )
    }
    if ((await lockRecord())?.salt !== lock.salt) return false
    unlockedKey = key
    unlockedSalt = lock.salt
    window.dispatchEvent(new Event(offlineStorageChangedEvent))
    return true
  } catch {
    return false
  }
}

export function lockPrivateOfflineData() {
  unlockedKey = null
  unlockedSalt = null
}

// Move the queue and remove cached private data in a single transaction.
// A failed transaction leaves the original encrypted queue recoverable.
export async function parkOfflineChanges() {
  lockPrivateOfflineData()
  clearLegacyTimerSubjects()
  const tx = (await database()).transaction(privateStores, "readwrite")
  const meta = tx.objectStore("meta")
  const lock = await meta.get("offline-lock")
  const changes = await tx.objectStore("mutations").getAll()
  if (changes.length) {
    if (lock?.kind !== "lock" || !lock.scopeFingerprint)
      throw new OfflineStorageLockedError()
    await meta.add(
      {
        kind: "saved-queue",
        lock,
        changes: changes.map(({ id, createdAt, status, sealed }) => ({
          id,
          createdAt,
          status,
          sealed,
        })),
      },
      "queue/" + lock.scopeFingerprint,
    )
  }
  await clearActiveStores(tx)
  await tx.done
  await clearPrivateCaches()
}

export async function setActiveOfflineScope(scope: OfflineScope) {
  const current = await database()
  const fingerprint = await scopeFingerprint(scope.key)
  let lock = await lockRecord()
  if (lock?.scopeFingerprint && lock.scopeFingerprint !== fingerprint) {
    await parkOfflineChanges()
    lock = null
    window.dispatchEvent(new Event(offlineStorageChangedEvent))
  }
  if (!lock) {
    const tx = current.transaction(["meta", "mutations"], "readwrite")
    const meta = tx.objectStore("meta")
    const id = "queue/" + fingerprint
    const saved = await meta.get(id)
    if (
      saved?.kind === "saved-queue" &&
      saved.lock.scopeFingerprint === fingerprint &&
      !(await meta.get("offline-lock"))
    ) {
      await meta.put(saved.lock, "offline-lock")
      for (const record of saved.changes)
        await tx
          .objectStore("mutations")
          .add({ ...record, scopeKey: scope.key })
      await meta.delete(id)
      await tx.done
      window.dispatchEvent(new Event(offlineStorageChangedEvent))
    }
    return
  }

  const key = await encryptionKey(false)
  if (!key) return

  const sealedScope = await seal(scope, key)
  const transaction = current.transaction("meta", "readwrite")
  const savedLock = await transaction.store.get("offline-lock")
  if (savedLock?.kind !== "lock" || savedLock.salt !== lock.salt) {
    await transaction.done
    return
  }
  await Promise.all([
    transaction
      .objectStore("meta")
      .put({ ...lock, scopeFingerprint: fingerprint }, "offline-lock"),
    transaction
      .objectStore("meta")
      .put({ kind: "scope", sealed: sealedScope }, "active-scope"),
  ])
  await transaction.done
}

export async function cacheOfflineQuests(
  scope: OfflineScope,
  quests: readonly QuestView[],
  now = new Date(),
  day?: string,
) {
  const key = await encryptionKey(false)
  if (!key) return
  const current = await database()
  const snapshot = {
    scopeKey: day ? `${scope.key}/day/${day}` : scope.key,
    sealed: await seal(quests.slice(0, 200), key),
    updatedAt: now.toISOString(),
  }
  const transaction = current.transaction("snapshots", "readwrite")
  await transaction.store.put(snapshot)
  const saved = await transaction.store.getAll(dailyQuestSnapshots(scope.key))
  saved.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  const expired = saved.filter(
    (entry, index) => index >= maxQuestSnapshots || snapshotExpired(entry, now),
  )
  await Promise.all(
    expired.map((entry) => transaction.store.delete(entry.scopeKey)),
  )
  await transaction.done
}

function dailyQuestSnapshots(scopeKey: string) {
  const prefix = `${scopeKey}/day/`
  return IDBKeyRange.bound(prefix, `${prefix}\uffff`)
}

function snapshotExpired(snapshot: EncryptedSnapshot, now: Date) {
  return (
    now.getTime() - Date.parse(snapshot.updatedAt) >
    offlineSnapshotLifetimeMilliseconds
  )
}

async function readQuestSnapshots(
  current: IDBPDatabase<OfflineDatabaseSchema>,
  scope: OfflineScope,
  key: CryptoKey,
  now: Date,
) {
  const transaction = current.transaction("snapshots", "readwrite")
  const [workspace, days] = await Promise.all([
    transaction.store.get(scope.key),
    transaction.store.getAll(dailyQuestSnapshots(scope.key)),
  ])
  const saved = workspace ? [workspace, ...days] : days
  const entries = saved
    .filter((entry) => !snapshotExpired(entry, now))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  await Promise.all(
    saved
      .filter((entry) => snapshotExpired(entry, now))
      .map((entry) => transaction.store.delete(entry.scopeKey)),
  )
  await transaction.done
  const byId = new Map<string, QuestView>()
  const snapshots = await Promise.all(
    entries.map(({ sealed }) => unseal<readonly QuestView[]>(sealed, key)),
  )
  for (const quests of snapshots) {
    for (const quest of quests) {
      const existing = byId.get(quest.id)
      if (!existing || existing.version < quest.version)
        byId.set(quest.id, quest)
    }
  }
  return {
    quests: [...byId.values()].slice(0, 200),
    updatedAt: entries[0]?.updatedAt ?? null,
  }
}

export async function cacheOfflineGates(
  scope: OfflineScope,
  gates: readonly GateView[],
  now = new Date(),
) {
  const key = await encryptionKey(false)
  if (!key) return
  const current = await database()
  await current.put("gatesSnapshot", {
    scopeKey: scope.key,
    sealed: await seal(gates, key),
    updatedAt: now.toISOString(),
  })
}

export async function cacheOfflineLabels(
  scope: OfflineScope,
  labels: readonly LabelView[],
  now = new Date(),
) {
  const key = await encryptionKey(false)
  if (!key) return
  const current = await database()
  await current.put("labelsSnapshot", {
    scopeKey: scope.key,
    sealed: await seal(labels, key),
    updatedAt: now.toISOString(),
  })
}

export async function cacheOfflineProfile(
  scope: OfflineScope,
  profile: UserProfileSnapshot,
  now = new Date(),
) {
  const key = await encryptionKey(false)
  if (!key) return
  const current = await database()
  await current.put("userProfile", {
    scopeKey: scope.key,
    sealed: await seal(profile, key),
    updatedAt: now.toISOString(),
  })
}

function encryptedMutation(mutation: OfflineMutation, sealed: SealedValue) {
  return {
    createdAt: mutation.createdAt,
    id: mutation.id,
    scopeKey: mutation.scopeKey,
    sealed,
    status: mutation.status,
  } satisfies EncryptedMutation
}

export async function queueOfflineMutation(mutation: OfflineMutation) {
  const key = await encryptionKey()
  if (!key) throw new OfflineStorageLockedError()
  const record = encryptedMutation(mutation, await seal(mutation, key))
  const fingerprint = await scopeFingerprint(mutation.scopeKey)
  const tx = (await database()).transaction(["meta", "mutations"], "readwrite")
  const lock = await tx.objectStore("meta").get("offline-lock")
  if (
    lock?.kind !== "lock" ||
    lock.salt !== unlockedSalt ||
    lock.scopeFingerprint !== fingerprint
  )
    throw new OfflineStorageLockedError()
  await tx.objectStore("mutations").put(record)
  await tx.done
}

export async function listOfflineMutations(scopeKey: string) {
  const key = await encryptionKey(false)
  if (!key) return []
  const records = await (
    await database()
  ).getAllFromIndex("mutations", "by-scope", scopeKey)
  return Promise.all(
    records.map((record) => unseal<OfflineMutation>(record.sealed, key)),
  )
}

export async function removeOfflineMutation(id: string) {
  await (await database()).delete("mutations", id)
}

async function updateMutation(
  id: string,
  update: (mutation: OfflineMutation) => OfflineMutation,
) {
  const key = await encryptionKey()
  if (!key) throw new OfflineStorageLockedError()
  const current = await database()
  const record = await current.get("mutations", id)
  if (!record) return
  const original = await unseal<OfflineMutation>(record.sealed, key)
  const mutation = update(original)
  if (mutation === original) return
  const updated = encryptedMutation(mutation, await seal(mutation, key))
  const transaction = current.transaction("mutations", "readwrite")
  const latest = await transaction.store.get(id)
  if (latest?.sealed.iv === record.sealed.iv)
    await transaction.store.put(updated)
  await transaction.done
}

export function markOfflineMutationConflict(
  id: string,
  conflict: OfflineQuestConflict,
) {
  return updateMutation(id, (mutation) => ({
    ...mutation,
    conflict,
    status: "conflict",
  }))
}

export function retryOfflineMutationWithVersion(
  id: string,
  expectedVersion: number,
) {
  return updateMutation(id, (mutation) => {
    if (mutation.type === "create") return mutation
    return {
      ...mutation,
      conflict: null,
      payload: {
        ...mutation.payload,
        expectedVersion,
        ...(mutation.type === "complete"
          ? { previousMutationId: undefined }
          : {}),
      },
      status: "pending",
    } as OfflineMutation
  })
}

export function advancePendingOfflineMutationVersion(
  id: string,
  prior: { id: string; version: number },
) {
  return updateMutation(id, (mutation) => withExpectedVersion(mutation, prior))
}

export async function readOfflineQuestState(now = new Date()) {
  const key = await encryptionKey()
  if (!key) return null
  const current = await database()
  const scopeRecord = await current.get("meta", "active-scope")
  if (!scopeRecord || scopeRecord.kind !== "scope") return null
  const scope = await unseal<OfflineScope>(scopeRecord.sealed, key)
  const [{ quests, updatedAt }, mutations] = await Promise.all([
    readQuestSnapshots(current, scope, key, now),
    listOfflineMutations(scope.key),
  ])
  return { ...applyQueuedChanges(quests, mutations), scope, updatedAt } as const
}

function applyQueuedChanges(
  quests: readonly QuestView[],
  mutations: readonly OfflineMutation[],
) {
  const ordered = replayableOfflineMutations(mutations)
  const queuedCreationIds = new Set(
    ordered.flatMap((mutation) =>
      mutation.type === "create" ? [mutation.optimisticQuest.id] : [],
    ),
  )
  return {
    conflicts: mutations.filter(({ status }) => status === "conflict"),
    pendingCount: mutations.filter(({ status }) => status === "pending").length,
    queuedCreationIds,
    quests: applyOfflineClassifications(quests, ordered).filter(
      (task) => task.status !== "completed",
    ),
  }
}

export async function readOfflineGates(
  now = new Date(),
): Promise<readonly GateView[]> {
  const key = await encryptionKey()
  if (!key) return []
  const current = await database()
  const scopeRecord = await current.get("meta", "active-scope")
  if (!scopeRecord || scopeRecord.kind !== "scope") return []
  const scope = await unseal<OfflineScope>(scopeRecord.sealed, key)
  const snapshot = await current.get("gatesSnapshot", scope.key)
  if (
    snapshot &&
    now.getTime() - new Date(snapshot.updatedAt).getTime() >
      offlineSnapshotLifetimeMilliseconds
  ) {
    await current.delete("gatesSnapshot", scope.key)
    return []
  }
  return snapshot ? unseal<readonly GateView[]>(snapshot.sealed, key) : []
}

export async function readOfflineLabels(
  now = new Date(),
): Promise<readonly LabelView[]> {
  const key = await encryptionKey()
  if (!key) return []
  const current = await database()
  const scopeRecord = await current.get("meta", "active-scope")
  if (!scopeRecord || scopeRecord.kind !== "scope") return []
  const scope = await unseal<OfflineScope>(scopeRecord.sealed, key)
  const snapshot = await current.get("labelsSnapshot", scope.key)
  if (
    snapshot &&
    now.getTime() - new Date(snapshot.updatedAt).getTime() >
      offlineSnapshotLifetimeMilliseconds
  ) {
    await current.delete("labelsSnapshot", scope.key)
    return []
  }
  return snapshot ? unseal<readonly LabelView[]>(snapshot.sealed, key) : []
}

export async function readOfflineProfile(
  now = new Date(),
): Promise<UserProfileSnapshot | null> {
  const key = await encryptionKey()
  if (!key) return null
  const current = await database()
  const scopeRecord = await current.get("meta", "active-scope")
  if (!scopeRecord || scopeRecord.kind !== "scope") return null
  const scope = await unseal<OfflineScope>(scopeRecord.sealed, key)
  const snapshot = await current.get("userProfile", scope.key)
  if (
    snapshot &&
    now.getTime() - new Date(snapshot.updatedAt).getTime() >
      offlineSnapshotLifetimeMilliseconds
  ) {
    await current.delete("userProfile", scope.key)
    return null
  }
  return snapshot ? unseal<UserProfileSnapshot>(snapshot.sealed, key) : null
}

export async function readOfflineFullState(
  now = new Date(),
): Promise<OfflineFullState | null> {
  const key = await encryptionKey()
  if (!key) return null
  const current = await database()
  const scopeRecord = await current.get("meta", "active-scope")
  if (!scopeRecord || scopeRecord.kind !== "scope") return null
  const scope = await unseal<OfflineScope>(scopeRecord.sealed, key)

  let gatesSnapshot = await current.get("gatesSnapshot", scope.key)
  if (
    gatesSnapshot &&
    now.getTime() - new Date(gatesSnapshot.updatedAt).getTime() >
      offlineSnapshotLifetimeMilliseconds
  ) {
    await current.delete("gatesSnapshot", scope.key)
    gatesSnapshot = undefined
  }

  let labelsSnapshot = await current.get("labelsSnapshot", scope.key)
  if (
    labelsSnapshot &&
    now.getTime() - new Date(labelsSnapshot.updatedAt).getTime() >
      offlineSnapshotLifetimeMilliseconds
  ) {
    await current.delete("labelsSnapshot", scope.key)
    labelsSnapshot = undefined
  }

  let profileSnapshot = await current.get("userProfile", scope.key)
  if (
    profileSnapshot &&
    now.getTime() - new Date(profileSnapshot.updatedAt).getTime() >
      offlineSnapshotLifetimeMilliseconds
  ) {
    await current.delete("userProfile", scope.key)
    profileSnapshot = undefined
  }

  const [{ quests, updatedAt }, gates, labels, profile, mutations] =
    await Promise.all([
      readQuestSnapshots(current, scope, key, now),
      gatesSnapshot
        ? unseal<readonly GateView[]>(gatesSnapshot.sealed, key)
        : Promise.resolve([]),
      labelsSnapshot
        ? unseal<readonly LabelView[]>(labelsSnapshot.sealed, key)
        : Promise.resolve([]),
      profileSnapshot
        ? unseal<UserProfileSnapshot>(profileSnapshot.sealed, key)
        : Promise.resolve(null),
      listOfflineMutations(scope.key),
    ])

  return {
    ...applyQueuedChanges(quests, mutations),
    gates,
    labels,
    profile,
    scope,
    updatedAt:
      updatedAt ??
      gatesSnapshot?.updatedAt ??
      labelsSnapshot?.updatedAt ??
      null,
  }
}

/** Keep queued edits locked until this account signs back in. */
export async function protectOfflineChanges() {
  return clearPrivateOfflineData(true)
}

export async function clearPrivateOfflineData(preserveQueue = false) {
  lockPrivateOfflineData()
  clearLegacyTimerSubjects()
  const transaction = (await database()).transaction(privateStores, "readwrite")
  if (preserveQueue && (await transaction.objectStore("mutations").count())) {
    await transaction.done
    window.dispatchEvent(new Event(offlineStorageChangedEvent))
    return
  }
  // Clearing stores uses a normal transaction. Deleting the database itself
  // waits for every connection across all tabs to close.
  await clearActiveStores(transaction)
  await transaction.done
  window.dispatchEvent(new Event(offlineStorageChangedEvent))

  await clearPrivateCaches()
}

async function clearPrivateCaches() {
  if ("caches" in globalThis) {
    const names = await caches.keys()
    await Promise.all(
      names
        .filter((name) => name.startsWith("questly-private-"))
        .map((name) => caches.delete(name)),
    )
  }

  navigator.serviceWorker?.controller?.postMessage("QUESTLY_CLEAR_PRIVATE_DATA")
}

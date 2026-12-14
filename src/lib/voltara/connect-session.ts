import Dexie, { type Table } from "dexie";
import { bucketName, type Pair } from "./connect-api";
import { getCloudClient } from "./cloud-client";
import {
  DeviceSession,
  deviceSearchPrefix,
  newDevice,
  type Device,
  type Directory,
} from "./connect-devices";

type Identity = Device & { scope: string };
type HistoryKey = { scope: string; fingerprint: string; key: CryptoKey };
type DeviceVault = Dexie & {
  devices: Table<Identity, string>;
  history: Table<HistoryKey, [string, string]>;
};
let vault: DeviceVault | undefined;
function db() {
  if (!vault) {
    vault = new Dexie("voltara-connect-devices-v1") as DeviceVault;
    vault.version(1).stores({ devices: "scope", history: "[scope+fingerprint],scope" });
  }
  return vault;
}
export const historyKeys = (scope: string) => db().history.where("scope").equals(scope).toArray();
export const rememberHistoryKey = (scope: string, fingerprint: string, key: CryptoKey) =>
  db().history.put({ scope, fingerprint, key });
async function deviceFor(scope: string) {
  const devices = db().devices;
  const previous = await devices.get(scope);
  if (previous) return previous;
  const candidate = { ...(await newDevice()), scope };
  // The winner of a cross-tab race is the device for both tabs.
  return db().transaction("rw", devices, async () => {
    const winner = await devices.get(scope);
    if (winner) return winner;
    await devices.add(candidate);
    return candidate;
  });
}
export async function openDeviceSession(pair: Pair) {
  const device = await deviceFor(pair.scope);
  const cloud = getCloudClient();
  if (!cloud) throw Error("Conecte sua conta para abrir a conversa.");
  const bucket = cloud.storage.from(bucketName);
  const folder = (owner: string) =>
    [pair.house, owner, owner === pair.me ? pair.peer : pair.me].join("/");
  const directory: Directory = {
    async list(owner) {
      const names: string[] = [];
      for (let offset = 0; ; offset += 100) {
        const { data, error } = await bucket.list(folder(owner), {
          search: deviceSearchPrefix,
          limit: 100,
          offset,
          sortBy: { column: "name", order: "asc" },
        });
        if (error) throw error;
        names.push(...data.map((x) => x.name));
        if (data.length < 100) return names;
      }
    },
    async read(owner, name) {
      const { data, error } = await bucket.download(folder(owner) + "/" + name);
      if (error) throw error;
      if (data.size > 4096) throw Error("Registro de dispositivo inválido.");
      return data.text();
    },
    async create(name, value) {
      const { error } = await bucket.upload(
        folder(pair.me) + "/" + name,
        new Blob([value], { type: "application/octet-stream" }),
        { upsert: false },
      );
      if (!error) return true;
      if (
        ("statusCode" in error && String(error.statusCode) === "409") ||
        /already exists|duplicate/i.test(error.message)
      )
        return false;
      throw error;
    },
  };
  return new DeviceSession(pair, device, directory);
}

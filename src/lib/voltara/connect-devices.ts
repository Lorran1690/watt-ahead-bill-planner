// The existing pair-private bucket permits immutable writes only under the
// authenticated sender's prefix. Reserved version-8 UUIDs cannot collide with
// the version-4 UUIDs used for photo and audio attachments.
import { fromB64, toB64 } from "./connect-crypto";
import type { Pair } from "./connect-api";

const prefix = "c0dec";
const root = "c0dec000-0000-8000-8000-000000000000";
const devicePattern = /^c0dec001-[a-f0-9]{4}-8[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const rsa = { name: "RSA-OAEP", hash: "SHA-256" };
export type Device = { id: string; keys: CryptoKeyPair };
export type Directory = {
  list(owner: string): Promise<string[]>;
  read(owner: string, name: string): Promise<string>;
  // False means another writer already committed this immutable object.
  create(name: string, data: string): Promise<boolean>;
};
export async function newDevice(): Promise<Device> {
  const uuid = crypto.randomUUID();
  const id = "c0dec001" + uuid.slice(8, 14) + "8" + uuid.slice(15);
  const keys = await crypto.subtle.generateKey(
    { ...rsa, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) },
    false,
    ["encrypt", "decrypt"],
  );
  return { id, keys };
}
export { prefix as deviceSearchPrefix };
export class DeviceSession {
  private closed = false;
  private records = new Map<string, string>();
  private secrets = new Map<string, Uint8Array<ArrayBuffer>>();
  readonly keys = new Map<string, CryptoKey>();
  constructor(
    private pair: Pair,
    private device: Device,
    private directory: Directory,
  ) {}
  private async read(owner: string, name: string) {
    const path = owner + "/" + name;
    let data = this.records.get(path);
    if (data === undefined) {
      data = await this.directory.read(owner, name);
      this.records.set(path, data);
    }
    return data;
  }
  private async wrap(
    bytes: Uint8Array<ArrayBuffer>,
    publicKey: CryptoKey,
    label: Uint8Array<ArrayBuffer>,
  ) {
    return toB64(
      new Uint8Array(await crypto.subtle.encrypt({ name: rsa.name, label }, publicKey, bytes)),
    );
  }
  async sync() {
    if (this.closed) return;
    const { me, peer, house } = this.pair;
    const firstSender = me < peer ? me : peer;
    const owners = [me, peer];
    const [ours, theirs] = await Promise.all(owners.map((owner) => this.directory.list(owner)));
    const lists = new Map([
      [me, new Set(ours)],
      [peer, new Set(theirs)],
    ]);
    const own = lists.get(me)!;
    const { id, keys } = this.device;
    if (this.closed) return;
    if (!own.has(id)) {
      const spki = await crypto.subtle.exportKey("spki", keys.publicKey);
      await this.directory.create(id, toB64(new Uint8Array(spki)));
      own.add(id);
    }
    for (const sender of owners) {
      if (this.closed) return;
      const domain = [house, ...owners.slice().sort(), sender].join(":");
      const label = (target: string) =>
        new TextEncoder().encode("Voltara Connect device v1:" + domain + ":" + target);
      // Two directional keys let either member send their first message while
      // the other is offline. Each direction has one immutable root.
      const grant = (target: string) =>
        target.replace("c0dec001", sender === firstSender ? "c0dec002" : "c0dec003");
      let secret = this.secrets.get(sender);
      if (!secret && sender === me && !own.has(root)) {
        const candidate = crypto.getRandomValues(new Uint8Array(32));
        const entry = JSON.stringify([id, await this.wrap(candidate, keys.publicKey, label(id))]);
        if (await this.directory.create(root, entry)) secret = candidate;
        own.add(root);
      }
      if (!secret && lists.get(sender)!.has(root)) {
        const [creator, wrapped] = JSON.parse(await this.read(sender, root));
        let encrypted = creator === id ? wrapped : undefined;
        for (const owner of owners) {
          if (!encrypted && lists.get(owner)!.has(grant(id)))
            encrypted = await this.read(owner, grant(id));
        }
        if (encrypted)
          secret = new Uint8Array(
            await crypto.subtle.decrypt(
              { name: rsa.name, label: label(id) },
              keys.privateKey,
              fromB64(encrypted),
            ),
          );
      }
      if (this.closed) {
        secret?.fill(0);
        return;
      }
      if (!secret) continue;
      if (!this.keys.has(sender)) {
        this.keys.set(
          sender,
          await crypto.subtle.importKey("raw", secret, { name: "AES-GCM" }, false, [
            "encrypt",
            "decrypt",
          ]),
        );
        this.secrets.set(sender, secret);
      }
      // Either enrolled participant can hand an existing direction to a new
      // authenticated device, including another browser of the same account.
      for (const owner of owners) {
        for (const target of lists.get(owner)!) {
          if (
            target === id ||
            !devicePattern.test(target) ||
            own.has(grant(target)) ||
            lists.get(peer)!.has(grant(target))
          )
            continue;
          const publicKey = await crypto.subtle.importKey(
            "spki",
            fromB64(await this.read(owner, target)),
            rsa,
            false,
            ["encrypt"],
          );
          const wrapped = await this.wrap(secret, publicKey, label(target));
          if (this.closed) return;
          await this.directory.create(grant(target), wrapped);
          own.add(grant(target));
        }
      }
    }
  }
  dispose() {
    this.closed = true;
    for (const secret of this.secrets.values()) secret.fill(0);
    this.secrets.clear();
    this.records.clear();
    this.keys.clear();
  }
}

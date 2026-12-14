import { describe, expect, it } from "vitest";
import { DeviceSession, newDevice, type Device, type Directory } from "./connect-devices";
import { sealMessage, openMessage, type Envelope } from "./connect-crypto";

function simulation() {
  const objects = new Map<string, string>();
  function session(me: string, device: Device, house = "h") {
    const peer = me === "a" ? "b" : "a";
    const path = (who: string) => house + "/" + who + "/";
    const directory: Directory = {
      list: async (owner) =>
        Array.from(objects.keys())
          .filter((p) => p.startsWith(path(owner)))
          .map((p) => p.slice(path(owner).length)),
      read: async (owner, name) => {
        const value = objects.get(path(owner) + name);
        if (!value) throw Error("missing");
        return value;
      },
      create: async (name, value) => {
        const key = path(me) + name;
        if (objects.has(key)) return false;
        objects.set(key, value);
        return true;
      },
    };
    return new DeviceSession(
      { me, peer, house, scope: [house, me, peer].join(":") },
      device,
      directory,
    );
  }
  return session;
}
const row: Envelope = {
  id: "m",
  sender_id: "a",
  recipient_id: "b",
  household_id: "h",
  ciphertext: "",
  has_media: false,
};
describe("Continuous Connect conversation", () => {
  it("both can send before enrollment, reopen the same history and enroll a replacement browser", async () => {
    const make = simulation(),
      [da, db, replacement] = await Promise.all([newDevice(), newDevice(), newDevice()]);
    const a = make("a", da),
      b = make("b", db);
    await Promise.all([a.sync(), b.sync()]);
    const original = await sealMessage(a.keys.get("a")!, row, { text: "Mensagem antiga" });
    const reply = await sealMessage(
      b.keys.get("b")!,
      { ...row, sender_id: "b", recipient_id: "a" },
      { text: "Resposta" },
    );
    await a.sync();
    await b.sync();
    await a.sync();
    expect((await openMessage(b.keys.get("a")!, original)).text).toBe("Mensagem antiga");
    expect((await openMessage(a.keys.get("b")!, reply)).text).toBe("Resposta");
    a.dispose();
    b.dispose();
    const again = make("a", da);
    await again.sync();
    expect((await openMessage(again.keys.get("b")!, reply)).text).toBe("Resposta");
    const fresh = make("b", replacement);
    await fresh.sync();
    expect(fresh.keys.size).toBe(0);
    await again.sync();
    await fresh.sync();
    expect((await openMessage(fresh.keys.get("a")!, original)).text).toBe("Mensagem antiga");
    expect((await openMessage(fresh.keys.get("b")!, reply)).text).toBe("Resposta");
    const otherHouse = make("a", da, "other");
    await otherHouse.sync();
    await expect(openMessage(otherHouse.keys.get("a")!, original)).rejects.toThrow();
  });
  it("simultaneous first enrollment on two devices of the same account keeps one send key", async () => {
    const make = simulation(),
      [d1, d2] = await Promise.all([newDevice(), newDevice()]);
    const a = make("a", d1),
      b = make("a", d2);
    await Promise.all([a.sync(), b.sync()]);
    await a.sync();
    await b.sync();
    await a.sync();
    const sent = await sealMessage(a.keys.get("a")!, row, { text: "Uma conversa" });
    expect((await openMessage(b.keys.get("a")!, sent)).text).toBe("Uma conversa");
  });
});

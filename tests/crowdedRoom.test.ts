import { describe, expect, it, vi } from "vitest";
import { MESH_LIMIT, StudyRoom } from "../src/social/rtc";

const peer = (id: string, relay = false, level = 0) => ({ id, relay, pc: { getSenders: () => [], addTrack() {}, getReceivers: () => [{ track: { kind: "audio" }, getSynchronizationSources: () => [{ audioLevel: level }] }] } });
const room = (n: number) => {
  const r = Object.create(StudyRoom.prototype), seen = vi.fn();
  Object.assign(r, { me: { id: "me", name: "me" }, peers: new Map(Array.from({ length: n }, (_, i) => [`p${i}`, peer(`p${i}`)])), listeners: new Set([seen]), outStream: { addTrack() {}, removeTrack() {} }, broadcast() {} });
  return { r, seen };
};
const track = () => ({ stop: vi.fn(), onended: null });

describe("a room with many people", () => {
  it("turns my camera off when one too many comes in, and tells the screen once", () => {
    const { r, seen } = room(MESH_LIMIT - 1), t = track();
    r.setVideo(t, "camera");
    expect(r.videoKind).toBe("camera");
    r.peers.set("x", peer("x")); seen.mockClear(); r.emit();
    expect(t.stop).toHaveBeenCalled(); expect(r.videoKind).toBeUndefined(); expect(seen).toHaveBeenCalledTimes(1);
  });
  it("doesn't open a camera there, but a shared screen goes on", async () => {
    const { r } = room(MESH_LIMIT);
    await expect(r.startCamera()).rejects.toThrow("CROWDED");
    r.setVideo(track(), "screen"); r.emit();
    expect(r.videoKind).toBe("screen");
  });
  it("counts only direct connections, and knows who is talking", () => {
    const { r } = room(MESH_LIMIT - 1);
    r.peers.set("far", peer("far", true)); r.peers.set("loud", peer("loud", true, 0.3));
    expect(r.crowded).toBe(false); expect(r.speaking()).toEqual(["loud"]);
  });
});

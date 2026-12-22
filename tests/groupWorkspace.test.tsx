// @vitest-environment happy-dom
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { db, getKV, isDeviceLocalKey, setKV, type Group } from "../src/db/db";
import { emptyCanvas, mergeCanvas, type Canvas, type El } from "../src/social/canvas";
import { boardKey } from "../src/social/boardKey";
import { keepBoard } from "../src/social/joinRoom";
import { newCard, type KBoard, type KCard } from "../src/social/kanban";
import { leaveGroup } from "../src/social/groups";

const sent: KCard[] = [];
vi.mock("../src/social/nostr", async (orig) => ({
  ...(await orig<object>()),
  identity: async () => ({ pk: "me" }),
  subscribeCourse: async () => () => {},
  publishKanban: async (gid: string, cards: KCard[]) => {
    sent.push(...cards);
    const b = await getKV<KBoard>(`kanban.${gid}`, {});
    await setKV(`kanban.${gid}`, { ...b, ...Object.fromEntries(cards.map((c) => [c.id, c])) });
  },
}));
import "../src/i18n";
import { GroupBoard } from "../src/components/GroupBoard";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const G = { id: "g1", name: "G", courseHash: "h", key: "k", createdAt: 1 } as Group;
const el = (id: string): El => ({ id, kind: "rect", x: 0, y: 0, w: 10, h: 10, c: 0, sw: 2, z: 1, by: { id: "a", name: "A", color: "#111111" }, at: 5, up: 5 }) as El;
const fakeRoom = () => {
  const fns = new Set<() => void>();
  return { board: emptyCanvas() as Canvas, subscribeBoard: (f: () => void) => { fns.add(f); return () => { fns.delete(f); }; }, draw(e: El) { this.board = mergeCanvas(this.board, { els: [e] }); fns.forEach((f) => f()); }, fns };
};
const wait = (ms = 30) => act(() => new Promise((r) => setTimeout(r, ms)));

describe("the group whiteboard between visits", () => {
  beforeEach(() => db.kv.clear());
  it("is saved when leaving and is there next time", async () => {
    const a = fakeRoom(), stop = await keepBoard(a, "g1");
    a.draw(el("one")); stop(); await wait();
    expect(a.fns.size).toBe(0);
    const b = fakeRoom(); b.board = mergeCanvas(b.board, { els: [el("two")] });
    (await keepBoard(b, "g1"))();
    expect(Object.keys(b.board.els).sort()).toEqual(["one", "two"]);
  });
  it("stays out of cloud backups and goes away with the group", async () => {
    expect(isDeviceLocalKey(boardKey("g1"))).toBe(true);
    await db.groups.put(G); await setKV(boardKey("g1"), { els: [] });
    await leaveGroup("g1");
    expect(await db.kv.get(boardKey("g1"))).toBeUndefined();
  });
});

describe("the group task board", () => {
  let root: Root, box: HTMLDivElement;
  beforeEach(async () => {
    sent.length = 0; await db.kv.clear();
    const c = newCard("c1", "Solve 2025", "me", 1, "todo", 1);
    await setKV("kanban.g1", { c1: c });
    box = document.body.appendChild(document.createElement("div")); root = createRoot(box);
    await act(async () => root.render(<GroupBoard g={G} />)); await wait(80);
  });
  afterEach(async () => { await act(async () => root.unmount()); box.remove(); });
  const col = (id: string) => box.querySelector<HTMLElement>(`[data-col=${id}]`)!;

  it("moves a card to the next stage with one tap", async () => {
    const next = [...col("todo").querySelectorAll("li button")].at(-1) as HTMLButtonElement;
    await act(async () => next.click()); await wait(80);
    expect(sent.at(-1)?.col.v).toBe("writing");
    expect(col("todo").querySelectorAll("li")).toHaveLength(0);
    expect(col("writing").textContent).toContain("Solve 2025");
  });
  it("adds a task inside the column it was typed in", async () => {
    await act(async () => ([...col("review").querySelectorAll("button")].at(-1) as HTMLButtonElement).click());
    const input = col("review").querySelector("input")!;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Proof"); input.dispatchEvent(new Event("input", { bubbles: true })); });
    await act(async () => col("review").querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))); await wait(80);
    expect(sent.at(-1)).toMatchObject({ title: { v: "Proof" }, col: { v: "review" } });
    expect(col("review").textContent).toContain("Proof");
  });
  it("keeps moving and editing controls inside the opened card only", async () => {
    expect(col("todo").querySelectorAll("li button")).toHaveLength(2);
    await act(async () => (col("todo").querySelector("li button") as HTMLButtonElement).click());
    expect(col("todo").querySelectorAll("li [role=radio]")).toHaveLength(4);
  });
});

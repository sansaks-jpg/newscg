import { describe, expect, it } from "vitest";
import {
  buildStudioPath,
  isOutputPath,
  parseOutputSessionId,
  parseStudioRoute
} from "../../web/src/studio/routing";

describe("Studio URL routing & refresh persistence", () => {
  it("parses root and /sessions as lobby", () => {
    expect(parseStudioRoute("/", "")).toEqual({ kind: "lobby" });
    expect(parseStudioRoute("/sessions", "")).toEqual({ kind: "lobby" });
  });

  it("parses session paths with tabs, story, and settings section", () => {
    expect(parseStudioRoute("/sessions/rd-101/kontrol", "?story=st-2")).toEqual({
      kind: "session",
      sessionId: "rd-101",
      tab: "kontrol",
      section: undefined,
      storyId: "st-2"
    });

    expect(parseStudioRoute("/sessions/rd-101/rundown", "")).toEqual({
      kind: "session",
      sessionId: "rd-101",
      tab: "rundown",
      section: undefined,
      storyId: null
    });

    expect(parseStudioRoute("/sessions/rd-101/settings", "?section=output")).toEqual({
      kind: "session",
      sessionId: "rd-101",
      tab: "settings",
      section: "output",
      storyId: null
    });
  });

  it("supports legacy ?session=...&tab=... query URLs", () => {
    expect(parseStudioRoute("/", "?session=rd-legacy&tab=rundown")).toEqual({
      kind: "session",
      sessionId: "rd-legacy",
      tab: "rundown",
      section: undefined,
      storyId: null
    });
  });

  it("serializes routes into clean refresh-safe paths", () => {
    expect(buildStudioPath({ kind: "lobby" })).toBe("/");
    expect(
      buildStudioPath({ kind: "session", sessionId: "rd-101", tab: "kontrol", storyId: "st-1" })
    ).toBe("/sessions/rd-101/kontrol?story=st-1");
    expect(
      buildStudioPath({
        kind: "session",
        sessionId: "rd-101",
        tab: "settings",
        section: "output"
      })
    ).toBe("/sessions/rd-101/settings?section=output");
  });

  it("detects and resolves /output routes with query or path session ID", () => {
    expect(isOutputPath("/output", "")).toBe(true);
    expect(isOutputPath("/output/rd-99", "")).toBe(true);
    expect(isOutputPath("/overlay", "?session=rd-99")).toBe(true);
    expect(isOutputPath("/sessions/rd-99/kontrol", "")).toBe(false);

    expect(parseOutputSessionId("/output", "")).toBe("default");
    expect(parseOutputSessionId("/output", "?session=rd-99")).toBe("rd-99");
    expect(parseOutputSessionId("/output/rd-77", "")).toBe("rd-77");
  });
});

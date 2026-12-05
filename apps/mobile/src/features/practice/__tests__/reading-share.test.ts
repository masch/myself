import { describe, expect, it } from "bun:test";
import {
  buildReadingLink,
  readingShareMethod,
  shareReading,
} from "../reading-share";

/**
 * The control that produces a reading link (T7).
 *
 * The barter precedent is a link built from the address the app is served from
 * (`buildProducerLink(origin, id)`), copied with `navigator.clipboard` on web. A reading is
 * read on the phone too, where there is no address bar and no clipboard the person can
 * reach, so the same link leaves through the platform's share sheet instead — and the
 * choice between the two is the behaviour pinned here, together with what each one does and
 * what happens when the platform refuses.
 *
 * The ports are injected so the outcomes are observable without a browser or a device: what
 * the screen wires to them (the clipboard, `Share`, the toast) is one level above this file.
 */
const READING_ID = "b0000000-0000-4000-8000-000000000001";
const TITLE = "Poder sobre la Mente";

describe("buildReadingLink", () => {
  it("addresses the public reading route the app serves", () => {
    expect(buildReadingLink("https://app.test", READING_ID)).toBe(
      `https://app.test/reading/${READING_ID}`,
    );
  });

  it("does not double the slash of an origin that ends with one", () => {
    // A deep link's base ends with a slash (`exp://127.0.0.1:8081/`), and the address is
    // pasted by a person, so `//reading/...` is not an acceptable answer.
    expect(buildReadingLink("exp://127.0.0.1:8081/", READING_ID)).toBe(
      `exp://127.0.0.1:8081/reading/${READING_ID}`,
    );
  });

  it("encodes the id, so an id that is not a bare UUID still makes one address", () => {
    expect(buildReadingLink("https://app.test", "a/b?c")).toBe(
      "https://app.test/reading/a%2Fb%3Fc",
    );
  });
});

describe("readingShareMethod", () => {
  it("copies on the web, where a link is a browser address", () => {
    expect(readingShareMethod("web")).toBe("clipboard");
  });

  it("opens the share sheet on the platforms that have no address bar", () => {
    for (const platform of ["ios", "android", "windows", "macos"]) {
      expect(`${platform}:${readingShareMethod(platform)}`).toBe(
        `${platform}:share`,
      );
    }
  });
});

describe("shareReading", () => {
  it("puts the link on the clipboard on the web", async () => {
    const written: string[] = [];
    const outcome = await shareReading({
      method: "clipboard",
      link: "https://app.test/reading/b1",
      title: TITLE,
      ports: { writeClipboard: async (link) => void written.push(link) },
    });

    expect(outcome).toBe("copied");
    expect(written).toEqual(["https://app.test/reading/b1"]);
  });

  it("says so when the clipboard refuses", async () => {
    // A browser can refuse the clipboard (no permission, or a page that is not focused),
    // and a silent failure would leave the person with nothing to paste.
    const outcome = await shareReading({
      method: "clipboard",
      link: "https://app.test/reading/b1",
      title: TITLE,
      ports: {
        writeClipboard: async () => {
          throw new Error("clipboard unavailable");
        },
      },
    });

    expect(outcome).toBe("failed");
  });

  it("hands the title and the link to the platform's share sheet", async () => {
    const shared: { message: string; title: string }[] = [];
    const outcome = await shareReading({
      method: "share",
      link: "exp://127.0.0.1:8081/reading/b1",
      title: TITLE,
      ports: {
        openShareSheet: async (input) => {
          shared.push(input);
        },
      },
    });

    expect(outcome).toBe("shared");
    expect(shared.length).toBe(1);
    // The sheet's message has to carry both: a bare URL in a chat is unreadable, and a
    // title without the address is not a link.
    expect(shared[0].title).toBe(TITLE);
    expect(shared[0].message).toContain(TITLE);
    expect(shared[0].message).toContain("exp://127.0.0.1:8081/reading/b1");
  });

  it("says so when the sheet refuses", async () => {
    const outcome = await shareReading({
      method: "share",
      link: "exp://127.0.0.1:8081/reading/b1",
      title: TITLE,
      ports: {
        openShareSheet: async () => {
          throw new Error("share unavailable");
        },
      },
    });

    expect(outcome).toBe("failed");
  });
});

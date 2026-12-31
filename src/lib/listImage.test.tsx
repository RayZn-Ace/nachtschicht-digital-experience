import { describe, expect, it, vi } from "vitest";
import { fireEvent, render } from "@testing-library/react";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { storage: { from: () => ({ remove: vi.fn(), upload: vi.fn() }) } } }));
import { previewUrl, parsePublicImage, backfillPreviews } from "@/lib/listImage";
import { ListImage } from "@/components/ListImage";

const base = "https://x.test/storage/v1/object/public/";

describe("list image previews", () => {
  it("maps public event and album images to the two fixed preview sizes only", () => {
    expect(previewUrl(`${base}event-images/events/1.png`, 640)).toBe(`${base}event-images/previews/s640/events/1.png.jpg`);
    expect(previewUrl(`${base}albums/photos/a/2.JPG?v=1`, 1280)).toBe(`${base}albums/previews/s1280/photos/a/2.JPG.jpg`);
    expect(previewUrl(`${base}albums/photos/a/2.jpg`, 300 as never)).toBeNull();
  });

  it("leaves everything else on the original: static files, other buckets, previews themselves, empty values", () => {
    for (const url of ["/images/gallery-1.jpg", `${base}avatars/applicants/1.jpg`, `${base}parking-uploads/x.jpg`, `${base}albums/previews/s640/photos/a/2.jpg.jpg`, `${base}albums/../x.jpg`, "https://other.test/a.jpg", "", null, undefined]) {
      expect(previewUrl(url, 640)).toBeNull();
      expect(parsePublicImage(url)).toBeNull();
    }
  });

  it("shows the preview first and falls back to the original exactly once when the preview is missing", () => {
    const original = `${base}event-images/events/fallback.jpg`;
    const onError = vi.fn();
    const { container, rerender } = render(<ListImage src={original} alt="a" onError={onError} />);
    const img = container.querySelector("img")!;
    expect(img.getAttribute("src")).toBe(`${base}event-images/previews/s640/events/fallback.jpg.jpg`);
    expect(img.getAttribute("loading")).toBe("lazy");
    fireEvent.error(img);
    expect(img.getAttribute("src")).toBe(original);
    expect(onError).not.toHaveBeenCalled();
    fireEvent.error(img);
    expect(onError).toHaveBeenCalledTimes(1);
    rerender(<ListImage src={original} alt="a" key="again" />);
    expect(container.querySelector("img")!.getAttribute("src")).toBe(original); // kein zweiter Versuch in derselben Sitzung
  });

  it("renders non-storage images unchanged", () => {
    const { container } = render(<ListImage src="/images/gallery-1.jpg" alt="a" loading="eager" />);
    expect(container.querySelector("img")!.getAttribute("src")).toBe("/images/gallery-1.jpg");
    expect(container.querySelector("img")!.getAttribute("loading")).toBe("eager");
  });

  it("backfill skips existing previews, never touches originals and stops at the per-run limit", async () => {
    const calls: string[] = [];
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input); calls.push(`${init?.method || "GET"} ${url}`);
      if (init?.method === "HEAD") return new Response(null, { status: url.includes("have") ? 200 : 404 });
      return new Response(null, { status: 404 }); // Original nicht ladbar → zählt als fehlgeschlagen, nichts wird gespeichert
    });
    const urls = [`${base}albums/photos/have.jpg`, `${base}albums/photos/have.jpg`, "/images/gallery-1.jpg", `${base}albums/photos/m1.jpg`, `${base}albums/photos/m2.jpg`, `${base}albums/photos/m3.jpg`];
    expect(await backfillPreviews(urls, 2)).toEqual({ created: 0, existing: 1, failed: 2, remaining: 1 });
    expect(calls.filter((c) => !c.startsWith("HEAD") && !c.startsWith("GET"))).toEqual([]);
    expect(calls.some((c) => c.includes("m3"))).toBe(false);
    fetchMock.mockRestore();
  });
});

import { useState, type ImgHTMLAttributes } from "react";
import { previewUrl, type ListImageSize } from "@/lib/listImage";

// Vorschaubilder, die es (noch) nicht gibt, werden je Sitzung nur einmal versucht.
const missing = new Set<string>();

/** Listenbild: lädt die kleine Vorschau fester Größe und fällt auf das Original zurück, wenn es keine gibt. */
export function ListImage({ src, size = 640, onError, loading = "lazy", ...rest }: ImgHTMLAttributes<HTMLImageElement> & { size?: ListImageSize }) {
  const preview = previewUrl(src, size);
  const [failedFor, setFailedFor] = useState<string | null>(null);
  const usePreview = !!preview && failedFor !== preview && !missing.has(preview);
  return (
    <img
      {...rest}
      loading={loading}
      decoding="async"
      src={usePreview ? preview! : src}
      onError={(e) => {
        if (usePreview) { missing.add(preview!); setFailedFor(preview); } else onError?.(e);
      }}
    />
  );
}

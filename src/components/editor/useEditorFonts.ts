"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ALLOWED_FONT_EXTENSIONS,
  BUILT_IN_WEB_FONTS,
  MAX_CUSTOM_FONT_BYTES,
  type BuiltInWebFont,
} from "@/lib/rendering/font-loader";

export interface CustomFontItem {
  id: string;
  name: string;
  fileUrl: string;
  download_url: string;
  createdAt?: string;
}

export interface UseEditorFontsResult {
  builtInFonts: readonly BuiltInWebFont[];
  customFonts: CustomFontItem[];
  loading: boolean;
  uploading: boolean;
  deletingId: string | null;
  error: string | null;
  fontLoadRevision: number;
  clearError: () => void;
  uploadFont: (file: File, name?: string) => Promise<CustomFontItem | null>;
  deleteFont: (fontId: string) => Promise<boolean>;
  refreshFonts: () => Promise<void>;
}

function getFileExtension(filename: string): string {
  const dot = filename.lastIndexOf(".");
  return dot >= 0 ? filename.slice(dot).toLowerCase() : "";
}

/**
 * Manages built-in and user-uploaded custom fonts in the editor, fetching from
 * `/api/fonts` and registering custom `.ttf`/`.woff2` files into `document.fonts`
 * so the canvas preview uses the exact same font bytes as server export (Principle V).
 */
export function useEditorFonts(): UseEditorFontsResult {
  const [builtInFonts, setBuiltInFonts] =
    useState<readonly BuiltInWebFont[]>(BUILT_IN_WEB_FONTS);
  const [customFonts, setCustomFonts] = useState<CustomFontItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fontLoadRevision, setFontLoadRevision] = useState(0);

  const loadedFaceIdsRef = useRef<Set<string>>(new Set());

  const registerFontFaces = useCallback(async (fonts: CustomFontItem[]) => {
    if (
      typeof window === "undefined" ||
      typeof FontFace === "undefined" ||
      !document.fonts
    ) {
      return;
    }

    let addedAny = false;
    await Promise.all(
      fonts.map(async (font) => {
        if (loadedFaceIdsRef.current.has(font.id)) return;
        loadedFaceIdsRef.current.add(font.id);

        try {
          const face = new FontFace(
            font.name,
            `url("${font.download_url}")`,
          );
          const loaded = await face.load();
          document.fonts.add(loaded);
          addedAny = true;
        } catch {
          // Per FR-057, failed custom fonts fall back gracefully without crashing the editor
          loadedFaceIdsRef.current.delete(font.id);
        }
      }),
    );

    if (addedAny) {
      setFontLoadRevision((rev) => rev + 1);
    }
  }, []);

  const fetchFontsPayload = useCallback(async () => {
    const response = await fetch("/api/fonts", { cache: "no-store" });
    if (!response.ok) {
      const payload = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      throw new Error(payload.error ?? "Failed to load fonts.");
    }

    return (await response.json()) as {
      built_in_fonts?: BuiltInWebFont[];
      custom_fonts?: CustomFontItem[];
    };
  }, []);

  const refreshFonts = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchFontsPayload();
      if (Array.isArray(data.built_in_fonts) && data.built_in_fonts.length > 0) {
        setBuiltInFonts(data.built_in_fonts);
      }

      const nextCustom = Array.isArray(data.custom_fonts)
        ? data.custom_fonts
        : [];
      setCustomFonts(nextCustom);
      void registerFontFaces(nextCustom);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not load available fonts.",
      );
    } finally {
      setLoading(false);
    }
  }, [fetchFontsPayload, registerFontFaces]);

  useEffect(() => {
    let active = true;

    const loadInitial = async () => {
      try {
        const data = await fetchFontsPayload();
        if (!active) return;

        if (
          Array.isArray(data.built_in_fonts) &&
          data.built_in_fonts.length > 0
        ) {
          setBuiltInFonts(data.built_in_fonts);
        }

        const nextCustom = Array.isArray(data.custom_fonts)
          ? data.custom_fonts
          : [];
        setCustomFonts(nextCustom);
        void registerFontFaces(nextCustom);
      } catch (err) {
        if (!active) return;
        setError(
          err instanceof Error ? err.message : "Could not load available fonts.",
        );
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    void loadInitial();

    return () => {
      active = false;
    };
  }, [fetchFontsPayload, registerFontFaces]);

  const uploadFont = useCallback(
    async (file: File, name?: string): Promise<CustomFontItem | null> => {
      setError(null);

      const ext = getFileExtension(file.name);
      if (!ALLOWED_FONT_EXTENSIONS.has(ext)) {
        setError("Unsupported font format. Please choose a .ttf or .woff2 file.");
        return null;
      }

      if (file.size === 0) {
        setError("The selected font file is empty.");
        return null;
      }

      if (file.size > MAX_CUSTOM_FONT_BYTES) {
        setError("Font file exceeds the 15 MB size limit.");
        return null;
      }

      setUploading(true);
      try {
        const formData = new FormData();
        formData.append("font", file);
        if (name && name.trim().length > 0) {
          formData.append("name", name.trim());
        }

        const response = await fetch("/api/fonts", {
          method: "POST",
          body: formData,
        });

        const payload = (await response.json().catch(() => ({}))) as {
          font?: CustomFontItem;
          error?: string;
        };

        if (!response.ok || !payload.font) {
          setError(payload.error ?? "Failed to upload custom font.");
          return null;
        }

        const uploaded = payload.font;
        setCustomFonts((prev) => [
          uploaded,
          ...prev.filter((item) => item.id !== uploaded.id),
        ]);
        await registerFontFaces([uploaded]);
        return uploaded;
      } catch {
        setError("Network error while uploading custom font.");
        return null;
      } finally {
        setUploading(false);
      }
    },
    [registerFontFaces],
  );

  const deleteFont = useCallback(async (fontId: string): Promise<boolean> => {
    setError(null);
    setDeletingId(fontId);
    try {
      const response = await fetch(`/api/fonts/${fontId}`, {
        method: "DELETE",
      });

      if (!response.ok) {
        const payload = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        setError(payload.error ?? "Failed to delete custom font.");
        return false;
      }

      loadedFaceIdsRef.current.delete(fontId);
      setCustomFonts((prev) => prev.filter((item) => item.id !== fontId));
      return true;
    } catch {
      setError("Network error while deleting custom font.");
      return false;
    } finally {
      setDeletingId(null);
    }
  }, []);

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  return {
    builtInFonts,
    customFonts,
    loading,
    uploading,
    deletingId,
    error,
    fontLoadRevision,
    clearError,
    uploadFont,
    deleteFont,
    refreshFonts,
  };
}

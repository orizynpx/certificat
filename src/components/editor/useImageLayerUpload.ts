"use client";

import { useCallback, useState } from "react";
import { precheckImageFile } from "@/lib/images/validate";

export interface UploadedImageAsset {
  id: string;
  fileUrl: string;
  storageUrl: string;
  width: number;
  height: number;
  mimeType: string;
  originalName: string;
  sizeBytes: number;
}

export interface ImageUploadBatchResult {
  uploaded: UploadedImageAsset[];
  errors: string[];
}

/**
 * Client hook for uploading design-scoped image layers to
 * `POST /api/designs/{designId}/image-assets` per `contracts/image-assets-api.md` (T024).
 */
export function useImageLayerUpload(designId: string) {
  const [uploadingCount, setUploadingCount] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const clearUploadError = useCallback(() => {
    setUploadError(null);
  }, []);

  const uploadImageFiles = useCallback(
    async (files: File[]): Promise<ImageUploadBatchResult> => {
      if (files.length === 0) {
        return { uploaded: [], errors: [] };
      }

      setUploadError(null);
      const uploaded: UploadedImageAsset[] = [];
      const errors: string[] = [];

      const validFiles: File[] = [];
      for (const file of files) {
        const precheck = precheckImageFile({
          name: file.name,
          type: file.type,
          size: file.size,
        });
        if (!precheck.ok) {
          errors.push(precheck.error);
        } else {
          validFiles.push(file);
        }
      }

      if (validFiles.length > 0) {
        setUploadingCount((count) => count + validFiles.length);
        try {
          for (const file of validFiles) {
            try {
              const formData = new FormData();
              formData.append("file", file);

              const response = await fetch(
                `/api/designs/${encodeURIComponent(designId)}/image-assets`,
                {
                  method: "POST",
                  body: formData,
                },
              );

              const payload = (await response.json().catch(() => ({}))) as {
                asset?: UploadedImageAsset;
                error?: string;
              };

              if (!response.ok || !payload.asset) {
                errors.push(
                  payload.error ?? `Failed to upload "${file.name}".`,
                );
              } else {
                uploaded.push(payload.asset);
              }
            } catch {
              errors.push(
                `Network error while uploading "${file.name}". Please try again.`,
              );
            }
          }
        } finally {
          setUploadingCount((count) => Math.max(0, count - validFiles.length));
        }
      }

      if (errors.length > 0) {
        setUploadError(errors.join(" "));
      }

      return { uploaded, errors };
    },
    [designId],
  );

  return {
    uploading: uploadingCount > 0,
    uploadError,
    clearUploadError,
    uploadImageFiles,
  };
}

"use client";

import { ImageIcon, PlusIcon, TypeIcon, VariableIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export interface AddLayerMenuProps {
  disabled?: boolean;
  uploadingImage?: boolean;
  onAddText: (type: "placeholder" | "static_text") => void;
  onAddImage: () => void;
}

/**
 * Unified Add Layer dropdown menu offering exactly Dynamic Text, Static Text,
 * and Image per `specs/002-editor-revamp/contracts/layer-workspace-ui.md` (T013).
 */
export function AddLayerMenu({
  disabled = false,
  uploadingImage = false,
  onAddText,
  onAddImage,
}: AddLayerMenuProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={disabled}
        render={
          <Button
            type="button"
            size="sm"
            disabled={disabled}
            aria-label="Add Layer"
          />
        }
      >
        <PlusIcon />
        <span>Add Layer</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-56">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Layer Type</DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            disabled={disabled}
            onClick={() => onAddText("placeholder")}
          >
            <VariableIcon className="size-4 shrink-0" />
            <div className="flex flex-col">
              <span className="font-heading text-xs">Dynamic Text</span>
              <span className="text-[11px] opacity-75">
                Bound to a dataset placeholder field
              </span>
            </div>
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={disabled}
            onClick={() => onAddText("static_text")}
          >
            <TypeIcon className="size-4 shrink-0" />
            <div className="flex flex-col">
              <span className="font-heading text-xs">Static Text</span>
              <span className="text-[11px] opacity-75">
                Fixed label or heading text
              </span>
            </div>
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={disabled || uploadingImage}
            onClick={() => onAddImage()}
          >
            <ImageIcon className="size-4 shrink-0" />
            <div className="flex flex-col">
              <span className="font-heading text-xs">
                {uploadingImage ? "Image (uploading…)" : "Image"}
              </span>
              <span className="text-[11px] opacity-75">
                PNG, JPEG, or WebP file
              </span>
            </div>
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

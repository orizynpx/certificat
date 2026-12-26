import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

type LogoMarkProps = Omit<ComponentProps<"svg">, "children"> & {
  /**
   * Accessible name for standalone use. Omit when the mark sits next to
   * visible brand text so screen readers don't announce the brand twice.
   */
  title?: string;
};

export function LogoMark({ className, title, ...props }: LogoMarkProps) {
  const decorative = !title;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 256 256"
      role={decorative ? undefined : "img"}
      aria-hidden={decorative ? true : undefined}
      aria-label={title}
      focusable="false"
      className={cn("shrink-0", className)}
      {...props}
    >
      {title ? <title>{title}</title> : null}

      <rect x="12" y="12" width="232" height="232" rx="64" fill="#09090B" />

      <path
        d="M 128 206
           C 72 206, 44 176, 45 138
           L 54 68
           C 55.5 52, 64 46, 73 53
           L 106 80
           C 109 82.5, 112 83, 116 83
           L 140 83
           C 144 83, 147 82.5, 150 80
           L 183 53
           C 192 46, 200.5 52, 202 68
           L 211 138
           C 212 176, 184 206, 128 206 Z"
        fill="#FFFFFF"
      />

      <g
        fill="none"
        stroke="#09090B"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M 80 133 A 14 14 0 0 1 106 133" strokeWidth="11" />
        <path d="M 150 133 A 14 14 0 0 1 176 133" strokeWidth="11" />

        <line x1="71" y1="154" x2="91" y2="158" strokeWidth="7.5" />
        <line x1="71" y1="170" x2="91" y2="166" strokeWidth="7.5" />
        <line x1="185" y1="154" x2="165" y2="158" strokeWidth="7.5" />
        <line x1="185" y1="170" x2="165" y2="166" strokeWidth="7.5" />
      </g>

      <path
        d="M 121 150 L 135 150 L 128 159 Z"
        fill="#09090B"
        stroke="#09090B"
        strokeWidth="6"
        strokeLinejoin="round"
      />
    </svg>
  );
}

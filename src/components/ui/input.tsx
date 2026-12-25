import * as React from "react"
import { Input as InputPrimitive } from "@base-ui/react/input"

import { cn } from "@/lib/utils"

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <InputPrimitive
      type={type}
      data-slot="input"
      className={cn(
        "flex h-10 w-full min-w-0 rounded-base border-2 border-border bg-secondary-background px-3 py-2 text-sm font-base text-foreground shadow-shadow transition-all outline-none selection:bg-main selection:text-main-foreground file:mr-3 file:inline-flex file:h-7 file:cursor-pointer file:items-center file:rounded-base file:border-2 file:border-border file:bg-main file:px-2.5 file:text-xs file:font-heading file:text-main-foreground placeholder:text-foreground/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-2 aria-invalid:ring-destructive/40",
        className,
      )}
      {...props}
    />
  )
}

export { Input }

import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"
import { Slot } from "radix-ui"

const buttonVariants = cva(
  "sst-action-button group/button inline-flex shrink-0 items-center justify-center rounded-full border border-transparent bg-clip-padding text-sm font-semibold whitespace-nowrap transition-all duration-200 outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 active:not-aria-[haspopup]:translate-y-px disabled:pointer-events-none disabled:opacity-55 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 cursor-pointer",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:brightness-95 shadow-md",
        primary: "bg-[#F5A000] text-white hover:brightness-95 shadow-md",
        accent: "bg-[#F5A000] text-white hover:brightness-95 shadow-md",
        navy: "bg-[#123B5A] text-white hover:bg-[#0D2B42] shadow-md",
        teal: "bg-[#14B8A6] text-white hover:bg-[#0d9488] shadow-md",
        danger: "bg-[#DC2626] text-white hover:bg-[#b91c1c] shadow-md",
        outline:
          "border-border bg-card/75 shadow-sm backdrop-blur-md hover:bg-muted/80 hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground dark:border-input dark:bg-input/60 dark:hover:bg-input/75",
        secondary:
          "bg-secondary/85 text-secondary-foreground hover:bg-secondary shadow-md aria-expanded:bg-secondary aria-expanded:text-secondary-foreground",
        ghost:
          "border border-border/60 bg-card/45 text-muted-foreground shadow-sm backdrop-blur-md hover:bg-card/75 hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground dark:hover:bg-muted/70",
        destructive:
          "border border-destructive/25 bg-destructive/10 text-destructive shadow-sm backdrop-blur-md hover:bg-destructive/20 focus-visible:border-destructive/40 focus-visible:ring-destructive/20 dark:bg-destructive/25 dark:hover:bg-destructive/35 dark:focus-visible:ring-destructive/40",
        link: "rounded-full text-primary underline-offset-4 hover:underline",
      },
      size: {
        default:
          "h-9 gap-1.5 px-3 in-data-[slot=button-group]:rounded-md has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
        xs: "h-6 gap-1 rounded-[min(var(--radius-md),8px)] px-2 text-xs in-data-[slot=button-group]:rounded-md has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-8 gap-1.5 rounded-[min(var(--radius-md),10px)] px-2.5 text-xs in-data-[slot=button-group]:rounded-md has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5",
        md: "h-9 gap-2 rounded-lg px-4 text-sm font-semibold",
        lg: "h-10 gap-2.5 px-5 text-base font-semibold has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
        icon: "size-9 rounded-full",
        "icon-xs":
          "size-6 rounded-[min(var(--radius-md),8px)] in-data-[slot=button-group]:rounded-md [&_svg:not([class*='size-'])]:size-3",
        "icon-sm":
          "size-8 rounded-[min(var(--radius-md),10px)] in-data-[slot=button-group]:rounded-md",
        "icon-lg": "size-10",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

export interface ButtonProps
  extends React.ComponentProps<"button">,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean
  leftIcon?: React.ReactNode
  rightIcon?: React.ReactNode
  isLoading?: boolean
}

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  leftIcon,
  rightIcon,
  isLoading,
  disabled,
  children,
  style,
  ...props
}: ButtonProps) {
  if (asChild) {
    return (
      <Slot.Root
        data-slot="button"
        data-variant={variant}
        data-size={size}
        className={cn(buttonVariants({ variant, size, className }))}
        {...props}
      >
        {children}
      </Slot.Root>
    )
  }

  const isPrimary = variant === "default" || variant === "primary" || variant === "accent"
  const dynamicStyle = isPrimary
    ? {
        backgroundColor: "var(--admin-primary-btn, var(--portal-primary-button, #F5A000))",
        color: "var(--admin-primary-btn-text, var(--portal-primary-button-text, #FFFFFF))",
        ...style,
      }
    : variant === "navy"
    ? {
        backgroundColor: "var(--admin-sidebar-bg, var(--portal-sidebar-bg, #123B5A))",
        color: "var(--admin-sidebar-text, var(--portal-sidebar-text, #FFFFFF))",
        ...style,
      }
    : style

  return (
    <button
      data-slot="button"
      data-variant={variant}
      data-size={size}
      disabled={disabled || isLoading}
      className={cn(buttonVariants({ variant, size, className }))}
      style={dynamicStyle}
      {...props}
    >
      {isLoading ? (
        <span className="inline-block w-4 h-4 mr-2 animate-spin rounded-full border-2 border-current border-t-transparent" />
      ) : (
        leftIcon && <span className="inline-flex shrink-0">{leftIcon}</span>
      )}
      {children}
      {!isLoading && rightIcon && <span className="inline-flex shrink-0">{rightIcon}</span>}
    </button>
  )
}

export { Button, buttonVariants }

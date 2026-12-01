"use client"

import * as React from "react"
import { Tabs as TabsPrimitive } from "radix-ui"

import { cn } from "@/lib/utils"

type TabsVariant = "pill" | "underline"

const TabsVariantContext = React.createContext<TabsVariant>("pill")

function Tabs({
  className,
  orientation = "horizontal",
  variant = "pill",
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Root> & {
  variant?: TabsVariant
}) {
  return (
    <TabsVariantContext.Provider value={variant}>
      <TabsPrimitive.Root
        data-slot="tabs"
        data-orientation={orientation}
        orientation={orientation}
        className={cn(
          "flex flex-col gap-3 data-[orientation=vertical]:flex-row",
          className
        )}
        {...props}
      />
    </TabsVariantContext.Provider>
  )
}

function TabsList({
  className,
  variant: variantProp,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.List> & {
  variant?: TabsVariant
}) {
  const ctxVariant = React.useContext(TabsVariantContext)
  const variant = variantProp ?? ctxVariant

  return (
    <div className="w-full overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      <TabsPrimitive.List
        data-slot="tabs-list"
        data-variant={variant}
        className={cn(
          variant === "underline"
            ? "inline-flex w-full min-w-max items-center gap-1 border-b border-border bg-transparent px-0 text-muted-foreground"
            : "inline-flex w-full min-w-max items-center gap-1.5 rounded-xl border border-border bg-muted/70 p-1 text-muted-foreground",
          className
        )}
        {...props}
      />
    </div>
  )
}

export interface TabsTriggerProps
  extends React.ComponentProps<typeof TabsPrimitive.Trigger> {
  icon?: React.ReactNode
  count?: number | string
  countLabel?: string
  variant?: TabsVariant
}

function TabsTrigger({
  className,
  icon,
  count,
  countLabel,
  variant: variantProp,
  children,
  ...props
}: TabsTriggerProps) {
  const ctxVariant = React.useContext(TabsVariantContext)
  const variant = variantProp ?? ctxVariant

  return (
    <TabsPrimitive.Trigger
      data-slot="tabs-trigger"
      className={cn(
        "group/tab inline-flex min-h-9 flex-1 shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap text-[13px] font-medium text-muted-foreground transition-all outline-none select-none",
        "focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/35",
        "disabled:pointer-events-none disabled:opacity-50",
        "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        variant === "underline"
          ? "rounded-t-lg border-b-2 border-transparent px-3.5 py-2.5 hover:bg-muted/50 hover:text-foreground data-[state=active]:border-primary data-[state=active]:font-bold data-[state=active]:text-foreground"
          : "rounded-lg border border-transparent px-3.5 py-2 hover:bg-card/70 hover:text-foreground data-[state=active]:border-border data-[state=active]:bg-card data-[state=active]:font-bold data-[state=active]:text-foreground data-[state=active]:shadow-xs",
        className
      )}
      {...props}
    >
      {icon && (
        <span className="inline-flex shrink-0 items-center text-muted-foreground transition-colors group-data-[state=active]/tab:text-primary">
          {icon}
        </span>
      )}
      <span>{children}</span>
      {count !== undefined && (
        <span
          className={cn(
            "inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-semibold tabular-nums transition-colors",
            "bg-background/80 text-muted-foreground border border-border/70",
            "group-data-[state=active]/tab:border-primary/30 group-data-[state=active]/tab:bg-primary/15 group-data-[state=active]/tab:text-foreground"
          )}
          aria-label={countLabel ? `${count} ${countLabel}` : undefined}
        >
          {count}
          {countLabel ? ` ${countLabel}` : ""}
        </span>
      )}
    </TabsPrimitive.Trigger>
  )
}

function TabsContent({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content
      data-slot="tabs-content"
      className={cn("flex-1 outline-none focus-visible:ring-2 focus-visible:ring-ring/35 rounded-xl", className)}
      {...props}
    />
  )
}

export { Tabs, TabsList, TabsTrigger, TabsContent }


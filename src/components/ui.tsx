"use client";
/** Small UI primitives on Radix, styled with the Anchor tokens. */
import { Dialog as D, DropdownMenu as M, Tabs as T, Tooltip as TT } from "radix-ui";
import { X } from "lucide-react";
import { forwardRef, type ComponentProps, type ReactNode } from "react";
import { cn } from "@/lib/cn";

export const TooltipProvider = TT.Provider;

export function Tip({ label, shortcut, children, side = "bottom" }: { label: string; shortcut?: string; children: ReactNode; side?: "top" | "bottom" | "left" | "right" }) {
  return (
    <TT.Root delayDuration={350}>
      <TT.Trigger asChild>{children}</TT.Trigger>
      <TT.Portal>
        <TT.Content side={side} sideOffset={6} className="z-50 flex items-center gap-2 rounded-md bg-ink px-2 py-1 text-[11px] text-paper shadow-lg">
          {label}
          {shortcut && <kbd className="rounded border border-paper/30 px-1 font-mono text-[10px] text-paper/80">{shortcut}</kbd>}
        </TT.Content>
      </TT.Portal>
    </TT.Root>
  );
}

type BtnProps = ComponentProps<"button"> & { variant?: "ghost" | "solid" | "outline" | "accent"; size?: "sm" | "md" | "icon" };

export const Button = forwardRef<HTMLButtonElement, BtnProps>(function Button({ className, variant = "ghost", size = "md", ...p }, ref) {
  return (
    <button
      ref={ref}
      type="button"
      {...p}
      className={cn(
        "inline-flex select-none items-center justify-center gap-1.5 rounded-md text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:pointer-events-none disabled:opacity-40",
        size === "sm" && "h-7 px-2 text-xs",
        size === "md" && "h-8 px-2.5",
        size === "icon" && "size-8",
        variant === "ghost" && "text-ink-2 hover:bg-ink/6 hover:text-ink data-[active=true]:bg-ink/8 data-[active=true]:text-ink",
        variant === "outline" && "border border-rule bg-paper text-ink hover:bg-paper-2",
        variant === "solid" && "bg-ink text-paper hover:bg-ink/90",
        variant === "accent" && "bg-accent-ink text-white hover:brightness-110 dark:text-[#1a0d08]",
        className,
      )}
    />
  );
});

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="grid grid-cols-[88px_1fr] items-center gap-2 text-xs">
      <span className="truncate text-muted" title={hint}>
        {label}
      </span>
      <div className="min-w-0">{children}</div>
    </label>
  );
}

export const Input = forwardRef<HTMLInputElement, ComponentProps<"input">>(function Input({ className, ...p }, ref) {
  return (
    <input
      ref={ref}
      {...p}
      className={cn("h-7 w-full min-w-0 rounded-md border border-rule bg-paper px-2 font-mono text-xs text-ink outline-none placeholder:text-muted focus:border-accent", className)}
    />
  );
});

export function Select({ value, onChange, options, className, ariaLabel }: { value: string; onChange: (v: string) => void; options: (string | { value: string; label: string })[]; className?: string; ariaLabel?: string }) {
  return (
    <select
      aria-label={ariaLabel}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={cn("h-7 w-full rounded-md border border-rule bg-paper px-1.5 text-xs text-ink outline-none focus:border-accent", className)}
    >
      {options.map((o) => {
        const v = typeof o === "string" ? o : o.value;
        const l = typeof o === "string" ? o : o.label;
        return (
          <option key={v} value={v}>
            {l}
          </option>
        );
      })}
    </select>
  );
}

export function Modal({ open, onOpenChange, title, description, children, wide }: { open: boolean; onOpenChange: (o: boolean) => void; title: string; description?: string; children: ReactNode; wide?: boolean }) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-40 bg-ink/30 backdrop-blur-[1px]" />
        <D.Content className={cn("fixed left-1/2 top-1/2 z-50 max-h-[88vh] w-[calc(100vw-32px)] -translate-x-1/2 -translate-y-1/2 overflow-auto rounded-xl border border-rule bg-paper p-5 text-ink shadow-2xl", wide ? "max-w-4xl" : "max-w-lg")}>
          <div className="mb-3 flex items-start justify-between gap-4">
            <div>
              <D.Title className="font-serif text-2xl leading-tight">{title}</D.Title>
              {description ? <D.Description className="mt-1 text-sm text-muted">{description}</D.Description> : <D.Description className="sr-only">{title}</D.Description>}
            </div>
            <D.Close asChild>
              <Button size="icon" aria-label="Close">
                <X className="size-4" />
              </Button>
            </D.Close>
          </div>
          {children}
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

export const Menu = M.Root;
export const MenuTrigger = M.Trigger;
export function MenuContent({ children, align = "start" }: { children: ReactNode; align?: "start" | "end" }) {
  return (
    <M.Portal>
      <M.Content align={align} sideOffset={6} className="z-50 min-w-52 rounded-lg border border-rule bg-paper p-1 text-[13px] text-ink shadow-xl">
        {children}
      </M.Content>
    </M.Portal>
  );
}
export function MenuItem({ children, onSelect, shortcut, disabled }: { children: ReactNode; onSelect: () => void; shortcut?: string; disabled?: boolean }) {
  return (
    <M.Item disabled={disabled} onSelect={onSelect} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 outline-none data-[disabled]:cursor-default data-[highlighted]:bg-ink/6 data-[disabled]:opacity-40">
      <span className="flex flex-1 items-center gap-2">{children}</span>
      {shortcut && <span className="font-mono text-[10px] text-muted">{shortcut}</span>}
    </M.Item>
  );
}
export function MenuLabel({ children }: { children: ReactNode }) {
  return <M.Label className="px-2 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-wider text-muted">{children}</M.Label>;
}
export const MenuSeparator = () => <M.Separator className="my-1 h-px bg-rule" />;

export const Tabs = T.Root;
export function TabList({ children }: { children: ReactNode }) {
  return <T.List className="flex h-9 shrink-0 items-end gap-1 border-b border-rule px-2">{children}</T.List>;
}
export function Tab({ value, children }: { value: string; children: ReactNode }) {
  return (
    <T.Trigger value={value} className="relative h-8 px-2.5 text-[13px] text-muted outline-none hover:text-ink focus-visible:text-ink data-[state=active]:text-ink data-[state=active]:after:absolute data-[state=active]:after:inset-x-1.5 data-[state=active]:after:-bottom-px data-[state=active]:after:h-0.5 data-[state=active]:after:bg-accent">
      {children}
    </T.Trigger>
  );
}
export const TabPanel = T.Content;

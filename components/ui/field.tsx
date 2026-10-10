import { cn } from "@/lib/utils";

export function Input(props: React.ComponentProps<"input">) {
  return (
    <input
      {...props}
      className={cn(
        "h-10 w-full rounded-lg border border-white/15 bg-[#071510] px-3 text-sm shadow-sm outline-none focus:border-[var(--gold)]",
        props.className,
      )}
    />
  );
}

export function Textarea(props: React.ComponentProps<"textarea">) {
  return (
    <textarea
      {...props}
      className={cn(
        "min-h-32 w-full rounded-lg border border-white/15 bg-[#071510] px-3 py-2 text-sm shadow-sm outline-none focus:border-[var(--gold)]",
        props.className,
      )}
    />
  );
}

export function Label(props: React.ComponentProps<"label">) {
  return <label {...props} className={cn("text-sm font-medium", props.className)} />;
}

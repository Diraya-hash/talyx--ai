"use client";

import { Button, type ButtonProps } from "@/components/ui/button";
import { ErrorBox, useApi } from "@/components/ui/form";

/** One-click workflow action (advance, submit, approve…) with optional confirmation. */
export function ApiButton({
  path,
  method = "POST",
  body,
  label,
  confirm,
  variant = "primary",
  size = "sm",
}: {
  path: string;
  method?: "POST" | "PATCH";
  body?: unknown;
  label: string;
  confirm?: string;
  variant?: ButtonProps["variant"];
  size?: ButtonProps["size"];
}) {
  const { call, pending, error } = useApi();
  return (
    <span className="inline-flex flex-col gap-2">
      <Button
        type="button"
        variant={variant}
        size={size}
        disabled={pending}
        onClick={() => {
          if (confirm && !window.confirm(confirm)) return;
          void call(method, path, body);
        }}
      >
        {label}
      </Button>
      <ErrorBox error={error} />
    </span>
  );
}

import type { ComponentProps } from "react";
import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function Button({
  className, variant = "secondary", type = "button", ...props
}: ComponentProps<"button"> & { variant?: "primary" | "secondary" | "ghost" }) {
  return <button type={type} className={twMerge(clsx("button", `button--${variant}`, className))} {...props} />;
}

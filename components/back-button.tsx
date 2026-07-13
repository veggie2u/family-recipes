"use client";

import { Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";

const FROM_LABELS: Record<string, string> = {
  feed: "Feed",
  recipes: "Recipes",
  cookbooks: "Cookbooks",
  cookbook: "Cookbook",
  bookmarks: "Bookmarks",
  family: "Family",
};

interface BackButtonProps {
  label?: string;
  /** When provided, navigates directly to this destination instead of router.back(). */
  href?: string;
  className?: string;
}

function BackButtonInner({ label = "← Back", href, className }: BackButtonProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const from = searchParams.get("from");
  const displayLabel = from && FROM_LABELS[from]
    ? `← Back to ${FROM_LABELS[from]}`
    : label;
  const buttonClassName = cn(
    "self-start text-sm text-muted-foreground hover:text-foreground transition-colors",
    className
  );

  if (href) {
    return (
      <Link href={href} className={buttonClassName}>
        {displayLabel}
      </Link>
    );
  }

  return (
    <button onClick={() => router.back()} className={buttonClassName}>
      {displayLabel}
    </button>
  );
}

export function BackButton({ label = "← Back", href, className }: BackButtonProps) {
  return (
    <Suspense
      fallback={
        <button
          className={cn(
            "self-start text-sm text-muted-foreground hover:text-foreground transition-colors",
            className
          )}
        >
          {label}
        </button>
      }
    >
      <BackButtonInner label={label} href={href} className={className} />
    </Suspense>
  );
}

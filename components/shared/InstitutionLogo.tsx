"use client";

import React, { useState } from "react";
import { GraduationCap } from "lucide-react";

interface InstitutionLogoProps {
  logoUrl?: string | null;
  institutionName: string;
  className?: string;
  fallbackClassName?: string;
  fallback?: React.ReactNode;
}

export function InstitutionLogo({
  logoUrl,
  institutionName,
  className,
  fallbackClassName = "h-5 w-5",
  fallback,
}: InstitutionLogoProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  if (logoUrl && failedUrl !== logoUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={logoUrl}
        alt={`${institutionName} logo`}
        className={className}
        decoding="async"
        onError={() => setFailedUrl(logoUrl)}
      />
    );
  }

  return <>{fallback ?? <GraduationCap className={fallbackClassName} aria-hidden="true" />}</>;
}

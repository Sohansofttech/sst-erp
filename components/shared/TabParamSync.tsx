"use client";

import React, { Suspense, useEffect } from "react";
import { useSearchParams } from "next/navigation";

function TabParamSyncInner({
  allowedTabs,
  onTabChange,
}: {
  allowedTabs: readonly string[];
  onTabChange: (tab: string) => void;
}) {
  const searchParams = useSearchParams();
  const tab = searchParams.get("tab");

  useEffect(() => {
    if (tab && allowedTabs.includes(tab)) {
      onTabChange(tab);
    }
  }, [tab, allowedTabs, onTabChange]);

  return null;
}

export function TabParamSync(props: {
  allowedTabs: readonly string[];
  onTabChange: (tab: string) => void;
}) {
  return (
    <Suspense fallback={null}>
      <TabParamSyncInner {...props} />
    </Suspense>
  );
}

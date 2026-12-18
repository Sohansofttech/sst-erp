"use client";

import React, { useEffect } from "react";
import { useRouter } from "next/navigation";
import { WelfareManagementClient } from "@/components/welfare/WelfareManagementClient";
import { useTeacherRole } from "../teacher-role-context";

export function TeacherWelfareClient() {
  const router = useRouter();
  const { isSchoolMode, slug } = useTeacherRole();

  useEffect(() => {
    if (!isSchoolMode) {
      router.replace(`/campus/${slug}/teacher`);
    }
  }, [isSchoolMode, router, slug]);

  if (!isSchoolMode) {
    return null;
  }

  return (
    <WelfareManagementClient
      mode="teacher"
      title="Class Welfare, Infirmary & Referrals"
    />
  );
}

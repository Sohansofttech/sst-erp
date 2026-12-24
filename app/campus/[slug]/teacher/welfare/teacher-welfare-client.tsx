"use client";

import React, { useEffect } from "react";
import { useRouter } from "next/navigation";
import { WelfareManagementClient } from "@/components/welfare/WelfareManagementClient";
import { useTeacherRole } from "../teacher-role-context";

export function TeacherWelfareClient() {
  const router = useRouter();
  const { isSchoolMode, role, slug } = useTeacherRole();

  useEffect(() => {
    if (!isSchoolMode || role !== "class_teacher") {
      const target =
        role === "hod"
          ? `/campus/${slug}/teacher/hod`
          : `/campus/${slug}/teacher`;
      router.replace(target);
    }
  }, [isSchoolMode, role, router, slug]);

  if (!isSchoolMode || role !== "class_teacher") {
    return null;
  }

  return (
    <WelfareManagementClient
      mode="teacher"
      title="Class Welfare, Infirmary & Referrals"
    />
  );
}

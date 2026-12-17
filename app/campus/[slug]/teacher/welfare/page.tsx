"use client";

import React from "react";
import { WelfareManagementClient } from "@/components/welfare/WelfareManagementClient";

export default function TeacherWelfarePage() {
  return (
    <WelfareManagementClient
      mode="teacher"
      title="Class Welfare, Infirmary & Referrals"
    />
  );
}

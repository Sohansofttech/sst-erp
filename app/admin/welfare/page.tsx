"use client";

import React from "react";
import { WelfareManagementClient } from "@/components/welfare/WelfareManagementClient";

export default function AdminWelfarePage() {
  return (
    <WelfareManagementClient
      mode="admin"
      title="Student Welfare, Health & Counselling"
    />
  );
}

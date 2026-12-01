import { NextRequest, NextResponse } from "next/server";
import { getSession, UnauthorizedError, ForbiddenError } from "@/lib/auth/session";
import { assertSupportAccess, SUPPORT_READ } from "@/lib/security/support-access";
import db from "@/lib/db";
import { z } from "zod";
import {
  getInstitutionSubscriptionStatus,
  getAvailableSubscriptionPlans,
  getSubscriptionPlanById,
} from "@/lib/services/subscription.service";

const ALLOWED_SUBSCRIPTION_ROLES = new Set(["ADMIN", "INSTITUTION_ADMIN", "SUPER_ADMIN"]);

export async function GET(req: NextRequest) {
  try {
    const session = await getSession(req);
    if (!session || !session.userId) {
      return NextResponse.json(
        { success: false, error: "Authentication required to access Subscription Portal." },
        { status: 401 }
      );
    }

    const roleUpper = (session.role || "").toUpperCase();
    if (!ALLOWED_SUBSCRIPTION_ROLES.has(roleUpper)) {
      return NextResponse.json(
        { success: false, error: "Access denied: Account is not authorized to manage institutional subscriptions." },
        { status: 403 }
      );
    }

    // Derive institution strictly from authenticated server session (never trust client-supplied ID)
    let institutionId: string | undefined = session.institutionId;

    if (!institutionId && session.userId) {
      const user = await db.user.findUnique({
        where: { id: session.userId },
        select: { institutionId: true },
      });
      institutionId = user?.institutionId || undefined;
    }

    // Super Admin override for inspection
    if (roleUpper === "SUPER_ADMIN") {
      const requestedInstId = req.nextUrl.searchParams.get("institutionId") || req.headers.get("x-institution-id");
      if (requestedInstId) {
        // SAF-007: cross-institution inspection by a Super Admin requires an
        // approved READ_SUPPORT_CONTEXT session for that institution.
        await assertSupportAccess({
          actorId: session.userId,
          institutionId: requestedInstId,
          requiredAction: SUPPORT_READ,
        });
        institutionId = requestedInstId;
      }
    }

    const parsedInstitutionId = z.uuid().safeParse(institutionId);
    if (!parsedInstitutionId.success) {
      return NextResponse.json(
        { success: false, error: "Invalid or missing institutional tenant identifier." },
        { status: 400 }
      );
    }
    const resolvedInstId = parsedInstitutionId.data;

    // 1. Authoritative Current Subscription Status
    const currentSubscription = await getInstitutionSubscriptionStatus(resolvedInstId);

    // 2. All Available Active Plans
    const availablePlans = await getAvailableSubscriptionPlans(resolvedInstId);

    // 3. Optional Selected Plan Resolution by planId
    const planIdParam = req.nextUrl.searchParams.get("planId")?.trim();
    let selectedPlan = null;
    let selectedPlanError: string | null = null;

    if (planIdParam) {
      if (z.uuid().safeParse(planIdParam).success) {
        selectedPlan = await getSubscriptionPlanById(planIdParam);
      }
      if (!selectedPlan) {
        selectedPlanError = "The selected subscription plan does not exist or is currently unavailable.";
      }
    }

    return NextResponse.json({
      success: true,
      institutionId: resolvedInstId,
      institutionName: session.institutionName || "Current Institution",
      data: {
        currentSubscription,
        availablePlans,
        selectedPlan,
        selectedPlanError,
      },
    });
  } catch (error: unknown) {
    if (error instanceof UnauthorizedError) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: 401 }
      );
    }
    if (error instanceof ForbiddenError) {
      return NextResponse.json(
        { success: false, error: error.message },
        { status: 403 }
      );
    }
    console.error("[SubscriptionPortal:GET] Error", {
      name: error instanceof Error ? error.name : "UnknownError",
    });
    return NextResponse.json(
      { success: false, error: "Could not load subscription portal details." },
      { status: 500 }
    );
  }
}

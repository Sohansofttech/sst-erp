import { NextResponse } from "next/server";

const PRIVATE_NO_STORE_HEADERS = { "Cache-Control": "private, no-store" } as const;

export function billingJson(body: unknown, init: ResponseInit = {}) {
  return NextResponse.json(body, {
    ...init,
    headers: { ...PRIVATE_NO_STORE_HEADERS, ...init.headers },
  });
}

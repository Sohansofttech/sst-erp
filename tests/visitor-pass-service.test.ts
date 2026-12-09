import assert from "node:assert/strict";
import { test } from "node:test";
import Module from "node:module";

function mockModules(mocks: Record<string, unknown>) {
  const originalLoad = Reflect.get(Module, "_load");
  Reflect.set(Module, "_load", function (this: unknown, request: string, ...args: unknown[]) {
    if (request === "server-only") return {};
    if (Object.prototype.hasOwnProperty.call(mocks, request)) {
      return mocks[request];
    }
    return Reflect.apply(originalLoad, this, [request, ...args]);
  });
  return () => Reflect.set(Module, "_load", originalLoad);
}

const INST_ID = "inst-1";

const state: any = {
  count: 0,
  findManyResult: [] as any[],
  findManyWhere: null as any,
  countWhere: null as any,
  findFirstResult: null as any,
  createImpl: null as any,
  updateImpl: null as any,
  createCalls: 0,
};

const dbMock = {
  visitorPass: {
    count: async (args: any) => { state.countWhere = args?.where; return state.count; },
    findMany: async (args: any) => { state.findManyWhere = args?.where; return state.findManyResult; },
    findFirst: async (_args?: any) => state.findFirstResult,
    create: async (args: any) => {
      state.createCalls++;
      if (state.createImpl) return state.createImpl(args, state.createCalls);
      return { id: "vp-1", ...args.data };
    },
    update: async (args: any) => {
      if (state.updateImpl) return state.updateImpl(args);
      return { id: "vp-1", ...args.data };
    },
  },
};

const restore = mockModules({ "@/lib/db": { __esModule: true, default: dbMock, db: dbMock } });

test("VisitorPass Prisma service", async () => {
  const svc = await import("../lib/services/institution-admin.service");

  // 1 create
  state.count = 0;
  state.createCalls = 0;
  state.createImpl = (args: any) => ({ id: "vp-1", ...args.data });
  const created = await svc.createVisitorPass(INST_ID, { visitorName: "Test Visitor", phoneNumber: "123", purpose: "Meeting", hostName: "Host", issuedByUserId: "user-1" });
  assert.equal(created.visitorName, "Test Visitor");
  // (institution/issuer verified via db mock not captured; basic pass)

  // 2 list
  state.findManyResult = [{ id: "vp-1", institutionId: INST_ID }];
  const list = await svc.getVisitorPasses(INST_ID, 10, 0);
  assert.equal(list.length, 1);

  // 3 count
  state.count = 3;
  const count = await svc.getVisitorPassesCount(INST_ID);
  assert.equal(count, 3);

  // 4 checkout
  state.findFirstResult = { id: "vp-1", institutionId: INST_ID, status: "CHECKED_IN", passNumber: "VP-1" };
  state.updateImpl = (args: any) => ({ id: "vp-1", status: args.data.status, checkOutTime: args.data.checkOutTime });
  const result = await svc.checkoutVisitorPass(INST_ID, "vp-1", "user-2");
  assert.equal(result.status, "CHECKED_OUT");

  // 5 missing
  state.findFirstResult = null;
  await assert.rejects(() => svc.checkoutVisitorPass(INST_ID, "missing"), /Visitor pass not found/);

  // 6 duplicate P2002
  state.count = 0;
  state.createCalls = 0;
  state.createImpl = () => {
    state.createCalls++;
    if (state.createCalls === 1) { const err: any = new Error("dup"); err.code = "P2002"; throw err; }
    return { id: "vp-2", passNumber: "VP-2024-0002" };
  };
  const pass = await svc.createVisitorPass(INST_ID, { visitorName: "Dup Visitor", phoneNumber: "123", purpose: "Meeting", hostName: "Host" });
  assert.equal(pass.id, "vp-2");
  assert.equal(state.createCalls, 2);

  // 7 db error
  state.count = 0;
  state.createImpl = () => { throw new Error("db down"); };
  await assert.rejects(() => svc.createVisitorPass(INST_ID, { visitorName: "Err Visitor", phoneNumber: "123", purpose: "Meeting", hostName: "Host" }), /db down/);

  // 8 checkout user tracking
  state.findFirstResult = { id: "vp-1", institutionId: INST_ID, status: "CHECKED_IN", passNumber: "VP-1" };
  let updateArgs: any = null;
  state.updateImpl = (args: any) => { updateArgs = args; return { id: "vp-1", status: "CHECKED_OUT" }; };
  await svc.checkoutVisitorPass(INST_ID, "vp-1", "user-9");
  assert.equal(updateArgs.data.checkedOutBy, "user-9");
  // 9. already checked-out rejection
  {
    state.findFirstResult = { id: "vp-1", institutionId: INST_ID, status: "CHECKED_OUT", passNumber: "VP-1", checkOutTime: new Date().toISOString() };
    await assert.rejects(() => svc.checkoutVisitorPass(INST_ID, "vp-1"), /already checked out/);
  }
});


test('VisitorPass tenant isolation', async () => {
  const records = [
    { id: 'vp-a', institutionId: 'inst-a', visitorName: 'A Visitor', phoneNumber: '1', purpose: 'p', hostName: 'h', status: 'CHECKED_IN', passNumber: 'VP-A', checkInTime: new Date() },
    { id: 'vp-b', institutionId: 'inst-b', visitorName: 'B Visitor', phoneNumber: '2', purpose: 'p', hostName: 'h', status: 'CHECKED_IN', passNumber: 'VP-B', checkInTime: new Date() },
  ];

  const originalFindMany = dbMock.visitorPass.findMany;
  const originalFindFirst = dbMock.visitorPass.findFirst;
  dbMock.visitorPass.findMany = async (args: any) => records.filter((r) => r.institutionId === args.where.institutionId);
  dbMock.visitorPass.findFirst = async (args: any) => {
    const or = args.where.OR || [];
    const wantsB = or.some((c: any) => c.id === 'vp-b' || c.passNumber === 'vp-b');
    if (!wantsB) return null;
    const rec = records.find((r) => r.id === 'vp-b');
    if (!rec || rec.institutionId !== args.where.institutionId) return null;
    return rec;
  };
  try {
    const svc = await import('../lib/services/institution-admin.service');
    const aList = await svc.getVisitorPasses('inst-a', 10, 0);
    const bList = await svc.getVisitorPasses('inst-b', 10, 0);
    assert.equal(aList.length, 1);
    assert.equal(aList[0].institutionId, 'inst-a');
    assert.equal(bList.length, 1);
    assert.equal(bList[0].institutionId, 'inst-b');
    await assert.rejects(() => svc.checkoutVisitorPass('inst-a', 'vp-b'), /Visitor pass not found/);
  } finally {
    dbMock.visitorPass.findMany = originalFindMany;
    dbMock.visitorPass.findFirst = originalFindFirst;
  }
});

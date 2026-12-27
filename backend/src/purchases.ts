import { Context, id, type Data, found, conflict, stable } from "./common.js";
import { branch } from "./branches.js";
import { balance, sufficient, post } from "./ledger.js";
import { passes, allocate, applyAllocation } from "./allocation.js";
import { cancel } from "./bookings.js";
export function passOrder(a: Data, b: Data) {
  return (
    (a.position ?? Infinity) - (b.position ?? Infinity) ||
    b.purchasedAt.localeCompare(a.purchasedAt) ||
    a.id.localeCompare(b.id)
  );
}
async function products(c: Context) {
  const by = c.q.branchId;
  if (by) await branch(c, by);
  const branches = await c.rows(
    "select data from branches where (data->>'published')::boolean and ($1::text is null or id=$1) order by created desc,id",
    [by],
  );
  const all = [
    {
      id: "all",
      scope: "ALL",
      branchId: null,
      branchName: null,
      price: 200000,
    },
    ...branches.map(({ data: b }) => ({
      id: "monthly-" + b.id,
      scope: "BRANCH",
      branchId: b.id,
      branchName: b.name,
      price: 150000,
    })),
  ];
  if (c.task === "P01") return c.page(all);
  const product = found(
    all.find((p) => p.id === (c.path.productId ?? c.body.productId)),
  );
  if (c.task === "P02") return product;
  if (product.price !== c.body.expectedPrice) conflict();
  sufficient(await balance(c), product.price);
  const position = (await passes(c)).filter((p) => p.position).length + 1;
  const pass = {
    id: id(),
    product,
    purchasedAt: c.at,
    position,
    status: "WAITING",
    expectedStart: null,
    startsAt: null,
    expiresAt: null,
    cancelledAt: null,
    cancellable: true,
    rev: id(),
  };
  await c.rows("insert into passes(id,uid,data) values($1,$2,$3)", [
    pass.id,
    c.uid,
    pass,
  ]);
  return {
    pass,
    ...(await post(
      c,
      c.uid,
      "BUY_PASS",
      -product.price,
      product.branchId,
      null,
      pass.id,
    )),
  };
}
export async function purchases(c: Context) {
  if (["P01", "P02", "P03"].includes(c.task)) return products(c);
  const list = await passes(c);
  if (c.task === "P04")
    return c.page(
      list
        .filter((p) => !c.q.status || p.status === c.q.status)
        .sort(passOrder),
    );
  const pass = found(list.find((p) => p.id === c.path.passId));
  if (!pass.cancellable) conflict("NOT_CANCELLABLE");
  const related = (
    await c.rows(
      "select data from bookings where uid=$1 and not cancelled and pass is not null and starts>$2 order by starts,id",
      [c.uid, new Date(c.now)],
    )
  ).map((x) => x.data);
  const cancelIds = related
    .filter((b) => b.passId === pass.id)
    .map((b) => b.id);
  const a = await allocate(c, c.uid, cancelIds, pass.id);
  const { blocked: indirectCancelIds } = a,
    remainingOrder = a.queue.map((p) => p.id);
  const impact = {
    allowed: true,
    refund: pass.product.price,
    cancelIds,
    passId: pass.id,
    remainingOrder,
    indirectCancelIds,
  };
  const scope = {
    impact,
    version: list.map((p) => [p.id, p.rev, p.status]),
    related: related.map((b) => [b.id, b.rev]),
    plan: a.plan,
    relink: a.changes.map((x) => [x.booking.id, x.passId]),
  };
  if (c.task === "P05") {
    const { key, expiresAt } = await c.save("P05", pass.id, scope);
    return { ...impact, previewId: key, expiresAt };
  }
  const previous = await c.consume("P05", pass.id, c.body.previewId);
  if (
    stable(scope) !== stable(previous) ||
    stable([...indirectCancelIds].sort()) !==
      stable([...c.body.confirmedIndirectIds].sort())
  )
    conflict();
  const cancelledIds = [...cancelIds, ...indirectCancelIds];
  for (const b of related)
    if (cancelledIds.includes(b.id)) await cancel(c, b, "PASS_CANCEL");
  await applyAllocation(c, a);
  Object.assign(pass, {
    status: "CANCELLED",
    position: null,
    expectedStart: null,
    cancelledAt: c.at,
    cancellable: false,
    rev: id(),
  });
  await c.rows("update passes set data=$1 where id=$2 and uid=$3", [
    pass,
    pass.id,
    c.uid,
  ]);
  await c.rows(
    "insert into audit(actor,task,target,rid,at_time,evidence) values($1,$2,$3,$4,$5,$6)",
    [c.uid, c.task, c.path, c.rid, new Date(c.now), { ...impact, ...c.body }],
  );
  return {
    pass,
    indirectCancelIds,
    cancelledIds,
    remainingOrder,
    ...(await post(
      c,
      c.uid,
      "PASS_RETURN",
      impact.refund,
      pass.product.branchId,
      null,
      pass.id,
    )),
  };
}

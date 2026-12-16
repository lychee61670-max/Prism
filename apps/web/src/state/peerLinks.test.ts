import { EnvironmentId } from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";

import { resolveDelegationPeerNames } from "./peerLinks";

it("uses writable, nonexpired legacy links only when the name omits delegation access", () => {
  const names = ["writable", "readonly", "expired", "unknown", "denied"].map((label) => ({
    environmentId: EnvironmentId.make(label),
    label,
    ...(label === "denied" ? { canDelegate: false } : {}),
  }));
  const detail = (id: string) => ({ environmentId: EnvironmentId.make(id) });
  const resolved = resolveDelegationPeerNames(names, [
    { ...detail("writable"), access: "auto", status: "unreachable" },
    { ...detail("readonly"), access: "read-only", status: "reachable" },
    { ...detail("expired"), access: "auto", status: "expired" },
    { ...detail("denied"), access: "auto", status: "reachable" },
  ]);
  expect(resolved.map((link) => link.canDelegate)).toEqual([true, false, false, undefined, false]);
  expect(resolveDelegationPeerNames(names, [])).toEqual(names);
});

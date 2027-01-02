import type { ResourceDiffItem, ResourceGenerationInput, StationResourceItem } from "@workspace/db";

/**
 * Turns resource profiles and the numbers a person confirmed into the lanes, bays, machines and devices of a station.
 * Pure: the same input always gives the same keys in the same order, which is what makes generation repeatable.
 */
export type PlanRequirement = {
  requirementKey: string; name: string; deviceTypeCode: string; role: string; quantity: number; adjustable: boolean;
  required: boolean; safetyCritical: boolean; protocolCodes: string[]; deviceModelCodes: string[]; capabilities: string[];
};
export type PlanProfileItem = {
  itemKey: string; kind: string; name: string; parentKey: string | null; vehicleTypeCode: string | null; bayType: string | null;
  laneDirection: string | null; machineTypeCode: string | null; quantity: number; capacity: number; requirements: PlanRequirement[];
};
export type PlanProfile = {
  id: string; code: string; version: number; scope: string; platformModelCode: string | null; items: PlanProfileItem[];
};
export type PlanItem = {
  itemKey: string; parentKey: string | null; kind: "lane" | "bay" | "machine" | "device"; name: string;
  /** Middle of the resource code, such as BAY-2W. */
  codeStem: string; codeDigits: number;
  platformModelCode: string | null; vehicleTypeCodes: string[]; bayType: string | null; laneDirection: string | null; capacity: number;
  machineTypeCode: string | null; deviceTypeCode: string | null; role: string | null; required: boolean; safetyCritical: boolean;
  protocolCodes: string[]; deviceModelCodes: string[]; capabilities: string[];
};
export type PlanQuantity = {
  requirementKey: string; name: string; deviceTypeCode: string; quantity: number; required: boolean; perUnit: boolean;
};

export const OPERATING_MODELS = ["self_service", "automatic", "hybrid", "staffed"] as const;
/** A hybrid station may run any mix; every other station runs wash models of its own mode only. */
export const modelFitsOperatingModel = (operatingModel: string, operationMode: string) =>
  operatingModel === "hybrid" || operatingModel === operationMode;

const rolePrefix: Record<string, string> = {
  gateway: "GW", anpr: "CAM", overview: "CAM", controller: "MCU", safety: "SEN", kiosk: "KSK", payment: "PAY", display: "DSP", general: "DEV",
};
const laneStem: Record<string, string> = { entry: "LANE-IN", exit: "LANE-OUT", both: "LANE" };
const numbered = (name: string, index: number, total: number) => (total > 1 ? `${name} ${index}` : name);

export function planResources(options: {
  profiles: PlanProfile[];
  input: ResourceGenerationInput;
  /** Short code of each vehicle type, such as 2W. */
  vehicleCodes: Record<string, string>;
  /** Vehicle types each wash model supports. */
  modelVehicles: Record<string, string[]>;
}): { items: PlanItem[]; adjustable: PlanQuantity[] } {
  const { profiles, input, vehicleCodes, modelVehicles } = options;
  const items: PlanItem[] = [];
  const adjustable: PlanQuantity[] = [];
  const chosen = new Map(input.deviceQuantities.map((row) => [row.requirementKey, row.quantity]));

  const expand = (profile: PlanProfile, root: string, unit: number | null, units: number) => {
    const stationWide = unit === null;
    const vehicles = (item: PlanProfileItem) => {
      if (stationWide) return [...input.vehicleTypeCodes];
      if (item.vehicleTypeCode) return [item.vehicleTypeCode];
      return input.vehicleTypeCodes.filter((code) => (modelVehicles[profile.platformModelCode!] ?? []).includes(code));
    };
    const devices = (item: PlanProfileItem, parentKey: string | null, base: string, owner: string) => {
      for (const requirement of item.requirements) {
        const quantityKey = `${root}/${item.itemKey}/${requirement.requirementKey}`;
        const quantity = requirement.adjustable ? chosen.get(quantityKey) ?? requirement.quantity : requirement.quantity;
        if (requirement.adjustable && !adjustable.some((row) => row.requirementKey === quantityKey)) {
          adjustable.push({ requirementKey: quantityKey, name: requirement.name, deviceTypeCode: requirement.deviceTypeCode, quantity, required: requirement.required, perUnit: !stationWide });
        }
        for (let index = 1; index <= quantity; index++) {
          items.push({
            itemKey: `${base}/${requirement.requirementKey}/${index}`, parentKey, kind: "device",
            name: [numbered(requirement.name, index, quantity), owner].filter(Boolean).join(" · "),
            codeStem: rolePrefix[requirement.role] ?? "DEV", codeDigits: 3, platformModelCode: profile.platformModelCode,
            vehicleTypeCodes: vehicles(item), bayType: null, laneDirection: item.laneDirection, capacity: 1, machineTypeCode: null,
            deviceTypeCode: requirement.deviceTypeCode, role: requirement.role, required: requirement.required, safetyCritical: requirement.safetyCritical,
            protocolCodes: requirement.protocolCodes, deviceModelCodes: requirement.deviceModelCodes, capabilities: requirement.capabilities,
          });
        }
      }
    };
    const base = stationWide ? root : `${root}/${unit}`;
    const build = (item: PlanProfileItem, parentKey: string | null, prefix: string, owner: string) => {
      if (item.kind === "station") { devices(item, null, `${prefix}/${item.itemKey}`, ""); return; }
      for (let index = 1; index <= item.quantity; index++) {
        const itemKey = `${prefix}/${item.itemKey}/${index}`;
        const types = vehicles(item);
        const vehicleStem = types.length === 1 ? vehicleCodes[types[0]!] ?? types[0]! : "MIX";
        const position = item.kind === "bay" && !stationWide ? (unit! - 1) * item.quantity + index : index;
        const name = item.kind === "machine"
          ? [numbered(item.name, index, item.quantity), owner].filter(Boolean).join(" · ")
          : numbered(item.name, position, item.quantity * units);
        items.push({
          itemKey, parentKey, kind: item.kind as PlanItem["kind"], name,
          codeStem: item.kind === "lane" ? laneStem[item.laneDirection ?? "both"]! : item.kind === "bay" ? `BAY-${vehicleStem}` : "MCH",
          codeDigits: item.kind === "machine" ? 3 : 2,
          platformModelCode: profile.platformModelCode, vehicleTypeCodes: types, bayType: item.bayType,
          laneDirection: item.kind === "lane" ? item.laneDirection ?? "both" : null, capacity: item.capacity,
          machineTypeCode: item.machineTypeCode, deviceTypeCode: null, role: null, required: true, safetyCritical: false,
          protocolCodes: [], deviceModelCodes: [], capabilities: [],
        });
        devices(item, itemKey, itemKey, name);
        for (const child of profile.items.filter((row) => row.parentKey === item.itemKey)) build(child, itemKey, itemKey, name);
      }
    };
    for (const item of profile.items.filter((row) => !row.parentKey)) build(item, null, base, "");
  };

  for (const profile of profiles.filter((row) => row.scope === "station")) expand(profile, "STATION", null, 1);
  for (const { modelCode, quantity } of input.units) {
    const profile = profiles.find((row) => row.platformModelCode === modelCode);
    for (let unit = 1; profile && unit <= quantity; unit++) expand(profile, modelCode, unit, quantity);
  }
  return { items, adjustable };
}

/** Numbers continue after every code the station ever used, so a removed bay's code is never given to another bay. */
export function assignResourceCodes(locationCode: string, items: PlanItem[], used: string[]): Map<string, string> {
  const next = new Map<string, number>();
  const prefix = locationCode.trim().toUpperCase();
  const codes = new Map<string, string>();
  const highest = (stem: string) => used.reduce((top, code) => {
    const match = code.startsWith(`${prefix}-${stem}-`) ? /^\d+$/.exec(code.slice(prefix.length + stem.length + 2)) : null;
    return match ? Math.max(top, Number(match[0])) : top;
  }, 0);
  for (const item of items) {
    const number = (next.get(item.codeStem) ?? highest(item.codeStem)) + 1;
    next.set(item.codeStem, number);
    codes.set(item.itemKey, `${prefix}-${item.codeStem}-${String(number).padStart(item.codeDigits, "0")}`);
  }
  return codes;
}

const compared = ["platformModelCode", "vehicleTypeCodes", "bayType", "laneDirection", "capacity", "machineTypeCode", "deviceTypeCode", "role", "required", "safetyCritical", "protocolCodes", "deviceModelCodes", "capabilities"] as const;
const same = (left: unknown, right: unknown) => JSON.stringify(Array.isArray(left) ? [...left].sort() : left ?? null) === JSON.stringify(Array.isArray(right) ? [...right].sort() : right ?? null);

export function diffPlan(current: StationResourceItem[], planned: PlanItem[]): ResourceDiffItem[] {
  const held = new Map(current.filter((item) => item.status === "active").map((item) => [item.itemKey, item]));
  const wanted = new Set(planned.map((item) => item.itemKey));
  const entry = (change: ResourceDiffItem["change"], item: { itemKey: string; kind: string; name: string }, resourceCode: string | null, fields: string[] = []): ResourceDiffItem =>
    ({ change, itemKey: item.itemKey, kind: item.kind, name: item.name, resourceCode, fields, inUse: null });
  return [
    ...planned.flatMap((item) => {
      const existing = held.get(item.itemKey);
      if (!existing) return [entry("added", item, null)];
      const fields = compared.filter((field) => !same(existing[field], item[field]));
      return fields.length ? [entry("modified", item, existing.resourceCode, fields)] : [];
    }),
    ...[...held.values()].filter((item) => !wanted.has(item.itemKey)).map((item) => entry("removed", item, item.resourceCode)),
  ];
}

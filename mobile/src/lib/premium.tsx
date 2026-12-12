// Premium (Apple in-app purchases). The free version has every feature with
// limits (FREE_* below); Premium removes the limits.
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as IAP from "expo-iap";
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Platform } from "react-native";

export const PREMIUM_MONTHLY = "net.rosterboard.app.premium.monthly";
export const PREMIUM_LIFETIME = "net.rosterboard.app.premium.lifetime";
export const FREE_TYPE_LIMIT = 3;
export const FREE_FILL_MONTHS = 3; // roster pattern fill, months ahead
export const FREE_SHARE_LIMIT = 1; // people you share rosters with
export const FREE_ALARM_TYPES = 1; // shift types with an alarm
const KEY = "rosterBoard.premium";

// Free users get the limited version; Premium unlocks the rest. Purchases only
// work once Apple's Paid Apps Agreement is active and both products exist in
// App Store Connect.
export const PREMIUM_ENFORCED = true;

type Status = { active: boolean; kind: "" | "monthly" | "lifetime"; until: number };
type Ctx = {
  status: Status;
  /** true when Premium isn't active: the free limits apply */
  locked: boolean;
  prices: { monthly: string; lifetime: string };
  paywall: string | null;
  openPaywall: (reason?: string) => void;
  closePaywall: () => void;
  buy: (kind: "monthly" | "lifetime") => Promise<void>;
  restore: () => Promise<boolean>;
  busy: boolean;
  error: string;
};
const PremiumCtx = createContext<Ctx | null>(null);
export const usePremium = () => {
  const c = useContext(PremiumCtx);
  if (!c) throw new Error("usePremium outside PremiumProvider");
  return c;
};

const supported = Platform.OS === "ios";

// Apple's dates should be milliseconds; a seconds value is converted.
const ms = (v: any) => { const n = v ? +v : 0; return n && n < 1e12 ? n * 1000 : n; };

function statusFrom(purchases: any[]): Status {
  const now = Date.now();
  let next: Status = { active: false, kind: "", until: 0 };
  (purchases || []).forEach((p) => {
    if (!p || p.purchaseState === "pending" || p.revocationDateIOS) return;
    if (p.productId === PREMIUM_LIFETIME) next = { active: true, kind: "lifetime", until: 0 };
    else if (p.productId === PREMIUM_MONTHLY && next.kind !== "lifetime") {
      const exp = ms(p.expirationDateIOS);
      if (!exp || exp > now) next = { active: true, kind: "monthly", until: Math.max(next.until, exp || now + 86400000) };
    }
  });
  return next;
}

// Every purchase StoreKit has on record for this Apple ID. The active-only list
// can leave out a purchase the app has just finished, which kept Premium locked
// straight after buying.
async function storePurchases(): Promise<any[]> {
  const all = ((await IAP.getAvailablePurchases({ onlyIncludeActiveItemsIOS: false })) as any[]) || [];
  let active: any[] = [];
  try { active = ((await IAP.getAvailablePurchases({ onlyIncludeActiveItemsIOS: true })) as any[]) || []; } catch {}
  return all.concat(active);
}

export function PremiumProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<Status>({ active: false, kind: "", until: 0 });
  const [prices, setPrices] = useState({ monthly: "$4.99 / month", lifetime: "$24.99" });
  const [paywall, setPaywall] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const connected = useRef(false);

  const save = useCallback((s: Status) => { setStatus(s); AsyncStorage.setItem(KEY, JSON.stringify(s)).catch(() => {}); }, []);

  const refresh = useCallback(async () => {
    if (!supported || !connected.current) return;
    try {
      save(statusFrom(await storePurchases()));
    } catch {}
  }, [save]);

  useEffect(() => {
    AsyncStorage.getItem(KEY).then((raw) => {
      try { const s = raw ? JSON.parse(raw) : null; if (s && (s.kind === "lifetime" || s.until > Date.now())) setStatus(s); } catch {}
    }).catch(() => {});
    if (!supported) return;
    let subs: { remove: () => void }[] = [];
    (async () => {
      try {
        await IAP.initConnection();
        connected.current = true;
        subs.push(IAP.purchaseUpdatedListener(async (p: any) => {
          // unlock from the purchase itself, so a slow or incomplete store list can't relock it
          const bought = statusFrom([p]);
          if (bought.active) save(bought);
          try { await IAP.finishTransaction({ purchase: p, isConsumable: false }); } catch {}
          if (!bought.active) await refresh();
        }));
        subs.push(IAP.purchaseErrorListener(() => {}));
        await refresh();
      } catch {}
    })();
    return () => { subs.forEach((s) => s.remove()); subs = []; IAP.endConnection().catch(() => {}); };
  }, [refresh, save]);

  const loadPrices = useCallback(async () => {
    if (!supported || !connected.current) return;
    try {
      const subsList = ((await IAP.fetchProducts({ skus: [PREMIUM_MONTHLY], type: "subs" })) as any[]) || [];
      const once = ((await IAP.fetchProducts({ skus: [PREMIUM_LIFETIME], type: "in-app" })) as any[]) || [];
      setPrices((p) => ({
        monthly: subsList[0] && subsList[0].displayPrice ? subsList[0].displayPrice + " / month" : p.monthly,
        lifetime: once[0] && once[0].displayPrice ? once[0].displayPrice : p.lifetime,
      }));
    } catch {}
  }, []);

  const openPaywall = useCallback((reason?: string) => { setError(""); setPaywall(reason || ""); loadPrices(); }, [loadPrices]);
  const closePaywall = useCallback(() => setPaywall(null), []);

  const buy = useCallback(async (kind: "monthly" | "lifetime") => {
    if (!supported || busy) return;
    setBusy(true); setError("");
    try {
      if (kind === "monthly") await IAP.requestPurchase({ request: { apple: { sku: PREMIUM_MONTHLY } }, type: "subs" });
      else await IAP.requestPurchase({ request: { apple: { sku: PREMIUM_LIFETIME } }, type: "in-app" });
      // the purchase listener finishes the transaction and refreshes the status
    } catch (e: any) {
      if (!IAP.isUserCancelledError(e)) setError("Purchase didn't go through");
    } finally {
      setBusy(false);
    }
  }, [busy]);

  const restore = useCallback(async () => {
    if (!supported) return false;
    try { await IAP.restorePurchases(); } catch {}
    try {
      const s = statusFrom(await storePurchases());
      save(s);
      return s.active;
    } catch { return false; }
  }, [save]);

  // close the paywall once Premium becomes active
  const effective: Status = status;
  useEffect(() => { if (effective.active) setPaywall(null); }, [effective.active]);

  const value = useMemo<Ctx>(() => ({
    status: effective, prices, paywall, openPaywall, closePaywall, buy, restore, busy, error,
    locked: PREMIUM_ENFORCED && supported && !effective.active,
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [effective.active, effective.kind, effective.until, prices, paywall, openPaywall, closePaywall, buy, restore, busy, error]);

  return <PremiumCtx.Provider value={value}>{children}</PremiumCtx.Provider>;
}

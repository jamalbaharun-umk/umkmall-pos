/** The owner's solo block from `/tenant/me` (UMK-2121); null for a cashier. */
export type SoloStatus = { active: boolean; storeCash: boolean; ownerPin: boolean; freshSignIn: boolean }

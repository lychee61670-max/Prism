import { ProviderDriverKind } from "@t3tools/contracts";
import { defineProviderClient } from "@t3tools/provider-core/client";

import { DeepSeekSettings } from "./settings.ts";

export const deepSeekClient = defineProviderClient({
  driverKind: ProviderDriverKind.make("deepseek"),
  label: "DeepSeek",
  modelFamilies: ["DeepSeek "],
  settingsSchema: DeepSeekSettings,
  icon: {
    viewBox: "0 0 24 24",
    fill: { light: "#4D6BFE", dark: "#6B8AFF" },
    paths: [
      {
        d: "M21.4 7.6c-.4-.2-.8 0-1.1.3-.8.8-1.8 1.2-2.7 1.1-.4-2.5-2.6-4.5-5.6-4.5-3.4 0-6.2 2.4-6.9 5.6-.9.2-1.9.7-2.6 1.5-.3.3-.2.8.1 1.1.3.2.7.2 1 0 .6-.5 1.2-.8 1.9-.9.3 3.4 3.2 6.2 6.8 6.2 3.7 0 6.8-2.9 6.9-6.6 1-.2 2-.8 2.6-1.7.3-.4.2-1.8-.4-2.1zM12 16c-2.5 0-4.5-1.9-4.5-4.3S9.5 7.4 12 7.4s4.5 1.9 4.5 4.3S14.5 16 12 16z",
      },
      {
        d: "M13.6 10.6a1.1 1.1 0 1 1-2.2 0 1.1 1.1 0 0 1 2.2 0z",
      },
    ],
  },
});

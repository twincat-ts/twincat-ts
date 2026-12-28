import { usePlcConnection } from "@twincat-ts/react";

import { cn } from "@/lib/utils";

import { type BannerState, BannerTone } from "./banner-state.ts";

/** The gateway and PLC connection as one line, red while something is wrong and steady through each reconnect attempt. */
export function ConnectionStatus({ banner }: { readonly banner: BannerState }) {
  const message = banner.announce(usePlcConnection());
  const failed = message.tone === BannerTone.error;

  return (
    <p
      data-tone={message.tone}
      className={cn(failed && "font-medium text-destructive")}
      role={message.role}
      aria-live={message.politeness}
      aria-atomic="true"
    >
      <span aria-hidden="true">{message.glyph}</span> {message.text}
    </p>
  );
}

"use client";

import { LinkControlsBase } from "../link-controls-base";
import { createLinkAction, revokeLinkAction } from "./vp-actions";

// The VP's private dashboard link
export function LinkControls({ vpId, url }: { vpId: string; url: string | null }) {
  return (
    <LinkControlsBase
      url={url}
      create={() => createLinkAction(vpId)}
      revoke={() => revokeLinkAction(vpId)}
      texts={{
        viewTitle: "Opens the VP's own dashboard. Anything you click there is recorded as the VP.",
        createLabel: "Create dashboard link",
        replaceConfirm: "Create a NEW link? The old one stops working immediately, so send the new link to the VP.",
        disableConfirm: "Disable this link? The VP will not be able to open their dashboard until you create a new one.",
      }}
    />
  );
}

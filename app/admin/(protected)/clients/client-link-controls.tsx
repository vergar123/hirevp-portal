"use client";

import { LinkControlsBase } from "../link-controls-base";
import { createClientLinkAction, revokeClientLinkAction } from "./link-actions";

// The client's private dashboard link
export function ClientLinkControls({ clientId, url }: { clientId: string; url: string | null }) {
  return (
    <LinkControlsBase
      url={url}
      create={() => createClientLinkAction(clientId)}
      revoke={() => revokeClientLinkAction(clientId)}
      texts={{
        viewTitle: "Opens the client's own dashboard. Anything you click there (like Approve) is recorded as coming from the client.",
        createLabel: "Create dashboard link",
        replaceConfirm: "Create a NEW link? The old one stops working immediately, so send the new link to the client.",
        disableConfirm: "Disable this link? The client will not be able to open their dashboard until you create a new one.",
      }}
    />
  );
}

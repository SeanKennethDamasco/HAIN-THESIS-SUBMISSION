export type ModerationAction = "ban" | "suspend" | "unban" | "unsuspend";
export type ModerationStatus = "active" | "banned" | "suspended";

export function restorationAction(status: string): ModerationAction {
  return status === "suspended" ? "unsuspend" : "unban";
}

export function createModerationSubmitter() {
  let pending = false;
  return async (
    action: ModerationAction,
    request: (action: ModerationAction) => Promise<unknown>,
  ): Promise<{ kind: "busy" } | { kind: "success"; status: ModerationStatus }> => {
    if (pending) return { kind: "busy" };
    pending = true;
    try {
      const value = await request(action);
      if (value !== "active" && value !== "banned" && value !== "suspended") {
        throw new Error("The server did not confirm the account status. Refresh the user list before retrying.");
      }
      return { kind: "success", status: value };
    } finally {
      pending = false;
    }
  };
}

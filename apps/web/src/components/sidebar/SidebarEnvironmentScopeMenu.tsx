import type { EnvironmentId, EnvironmentMachineKind } from "@t3tools/contracts";
import { useGT } from "gt-react";

import type { SidebarScopeEnvironment } from "~/sidebarProjectGrouping";
import { EnvironmentMachineIcon } from "../EnvironmentMachineIcon";
import {
  Menu,
  MenuCheckboxItem,
  MenuGroup,
  MenuGroupLabel,
  MenuItemLabel,
  MenuPopup,
  MenuSeparator,
  MenuTrigger,
} from "../ui/menu";
import { SidebarHeaderIconButton } from "./SidebarThreadHeader";

export interface SidebarEnvironmentScopeMenuProps {
  readonly environments: readonly SidebarScopeEnvironment[];
  readonly environmentScopeIds: readonly string[];
  readonly primaryEnvironmentId: EnvironmentId | null;
  readonly environmentMachineById: ReadonlyMap<EnvironmentId, EnvironmentMachineKind>;
  readonly onSetEnvironmentScopeIds: (environmentIds: readonly string[]) => void;
}

export function SidebarEnvironmentScopeMenu({
  environments,
  environmentScopeIds,
  primaryEnvironmentId,
  environmentMachineById,
  onSetEnvironmentScopeIds,
}: SidebarEnvironmentScopeMenuProps) {
  const gt = useGT();
  const labelFor = (environment: SidebarScopeEnvironment) =>
    environment.label ??
    (environment.environmentId === primaryEnvironmentId
      ? gt`This machine`
      : gt({ context: "machine location" })`Remote`);
  const scoped = environments.filter((environment) =>
    environmentScopeIds.includes(environment.environmentId),
  );
  const triggerLabel =
    scoped.length > 0
      ? gt`Environments: ${{ environments: scoped.map(labelFor).join(", ") }}`
      : gt`Environments`;
  const triggerKind =
    scoped.length === 1
      ? (environmentMachineById.get(scoped[0]!.environmentId) ?? "server")
      : "server";

  return (
    <Menu>
      <MenuTrigger render={<SidebarHeaderIconButton label={triggerLabel} />}>
        <span className="relative flex shrink-0">
          <EnvironmentMachineIcon aria-hidden kind={triggerKind} className="size-4" />
          {scoped.length > 0 ? (
            <span className="pointer-events-none absolute -right-1 -bottom-1 grid size-3 place-items-center rounded-full bg-primary text-4xs font-semibold leading-none text-primary-foreground ring-2 ring-sidebar">
              {scoped.length}
            </span>
          ) : null}
        </span>
      </MenuTrigger>
      <MenuPopup align="start" className="w-[min(16rem,var(--available-width))]">
        <MenuGroup>
          <MenuGroupLabel>{gt`Show threads on`}</MenuGroupLabel>
          <MenuCheckboxItem
            checked={scoped.length === 0}
            onCheckedChange={() => onSetEnvironmentScopeIds([])}
          >
            <MenuItemLabel>{gt`All environments`}</MenuItemLabel>
          </MenuCheckboxItem>
        </MenuGroup>
        <MenuSeparator />
        <MenuGroup>
          {environments.map((environment) => {
            const checked = environmentScopeIds.includes(environment.environmentId);
            return (
              <MenuCheckboxItem
                key={environment.environmentId}
                checked={checked}
                onCheckedChange={(next) =>
                  onSetEnvironmentScopeIds(
                    next
                      ? [...scoped.map((entry) => entry.environmentId), environment.environmentId]
                      : scoped
                          .map((entry) => entry.environmentId)
                          .filter((id) => id !== environment.environmentId),
                  )
                }
              >
                <span className="flex min-w-0 items-center gap-2">
                  <EnvironmentMachineIcon
                    aria-hidden
                    kind={environmentMachineById.get(environment.environmentId) ?? "server"}
                    className="size-3.5 shrink-0 text-muted-foreground"
                  />
                  <MenuItemLabel>{labelFor(environment)}</MenuItemLabel>
                </span>
              </MenuCheckboxItem>
            );
          })}
        </MenuGroup>
      </MenuPopup>
    </Menu>
  );
}

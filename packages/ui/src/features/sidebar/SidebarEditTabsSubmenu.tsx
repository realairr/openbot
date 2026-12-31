import { ChevronRight, DropdownMenu, Folder, SlidersHorizontal } from "@openbot/ui";
import { For, Show } from "solid-js";
import { MenuMark } from "../../components/MenuMark";
import { useText } from "../../text";
import { SIDEBAR_NO_LIST_FILTER, sidebarFolderTreeIds } from "./sidebar-list-filter";
import { useSidebarScope } from "./sidebar-scope";
import { sidebarFolderTabId } from "./sidebar-tabs";

export function SidebarEditTabsSubmenu() {
  const { filterFolders, listFilterCount, props, sidebarTabs } = useSidebarScope();
  const { t } = useText();
  const chosen = (id: string) => sidebarTabs.chosenTabIds().includes(id);
  return (
    <DropdownMenu.Sub>
      <DropdownMenu.SubTrigger>
        <SlidersHorizontal class="agent-context-icon size-4" aria-hidden="true" />
        <span>{t("sidebar.tabs.edit")}</span>
        <ChevronRight class="sidebar-filter-sub-chevron size-4" aria-hidden="true" />
      </DropdownMenu.SubTrigger>
      <DropdownMenu.Portal>
        <DropdownMenu.SubContent class="ui-action-menu sidebar-filter-menu-content" aria-label={t("sidebar.tabs.edit")}>
          <Show when={filterFolders().length > 0}>
            <For each={filterFolders()}>
              {(folder) => (
                <DropdownMenu.CheckboxItem
                  checked={chosen(sidebarFolderTabId(folder.id))}
                  closeOnSelect={false}
                  onChange={() => sidebarTabs.toggleTab(sidebarFolderTabId(folder.id))}
                >
                  <MenuMark on={chosen(sidebarFolderTabId(folder.id))} />
                  <Folder class="agent-context-icon size-4" aria-hidden="true" />
                  <span>
                    {folder.name ?? t(props.workspace === "chat" ? "agent.chat.section" : "sidebar.section.unassigned")}
                  </span>
                  <span class="ui-menu-trailing">
                    {listFilterCount({ ...SIDEBAR_NO_LIST_FILTER, folders: sidebarFolderTreeIds(folder) })}
                  </span>
                </DropdownMenu.CheckboxItem>
              )}
            </For>
          </Show>
        </DropdownMenu.SubContent>
      </DropdownMenu.Portal>
    </DropdownMenu.Sub>
  );
}
